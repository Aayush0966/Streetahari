import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { buildCentralPlaza, loadPlazaDetails, plazaFootprint } from '../kit/centralPlaza';
import { buildJunction } from '../kit/chowkJunction';
import { loadAitabareBoards } from '../kit/aitabareBoards';
import { buildAitabare } from '../kit/aitabarePath';
import { loadChowkRows } from '../kit/chowkKit';
import { buildChowkMonument, MONUMENT_HEIGHT } from '../kit/chowkMonument';
import { buildChowkRows, getSurveyDynamicSigns } from '../kit/chowkRows';
import { buildPoliceStation } from '../kit/policeStation';
import { buildBishalBazaar, loadBazaarBoards } from '../kit/bishalBazaar';
import { buildRadhaKrishnaMandir } from '../kit/radhaKrishnaMandir';
import { buildDistrictFrontages, sangitSigns } from '../kit/districtFrontages';
import { buildSangitChowk, SANGIT_FLAG_TOP, SANGIT_RADIUS } from '../kit/sangitChowk';
import { createFacadeAtlas, loadFacadeDoc, type FacadeAtlas } from '../kit/facadeAtlas';
import { buildQfxStreetRow, loadStreetRow } from '../kit/qfxStreetRow';
import { buildRoofProps } from '../kit/roofProps';
import { buildSky, HORIZON, setSkyTime } from './sky';
import { atItahariMinutes, itahariClock, itahariMinutes } from './celestial';
import { daylightAt, NIGHT, type Daylight } from './daylight';
import { Mountains } from './mountains';
import { buildSwifts } from './swifts';
import { NightLights } from './nightLights';
import { buildAreas } from './areas';
import {
  cityDistance as cityDistanceAt,
  countrysideTrees,
  fieldTexture,
  townTrees,
  townGroundColour,
  trimToCity,
} from './cityBounds';
import { buildBuildingBlocks } from './buildings';
import { CollisionWorld, pointInPolygon } from './collision';
import { LandmarkLabels, type LabelLang } from './labels';
import { MissingCityDataError, loadPhase0, type LandmarkRecord } from './phase0';
import { applyGroundDetail, buildGroundAO } from './groundShading';
import { buildRoadsMesh } from './roads';
import { buildFacadeClutter, buildStreetLife } from './streetLife';
import { WalkControls } from './WalkControls';

export type CameraMode = 'orbit' | 'walk';

export type WorldStatus =
  | { state: 'loading' }
  | {
      state: 'ready';
      buildings: number;
      roads: number;
      measuredHeights: number;
      landmarks: LandmarkRecord[];
    }
  | { state: 'missing' }
  | { state: 'error'; message: string };

export interface WorldCallbacks {
  onStatus?: (status: WorldStatus) => void;
  onPointerLock?: (locked: boolean) => void;
  onFps?: (fps: number) => void;
  /** Labelled walk zone the player is in (e.g. 'zone.clothes' for an approximate shop). */
  onZone?: (zone: string | null) => void;
  /** Itahari clock shown in the HUD: "HH:MM", minutes past midnight, following real time? */
  onClock?: (clock: { label: string; minutes: number; live: boolean; night: number }) => void;
}

interface Flight {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
}

const FLIGHT_SECONDS = 1.6;
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Height sources that come from measurement rather than a guess (see 04_merge_buildings.py).
const MEASURED = new Set(['gob25d', 'gob25d_low', 'mapped_height']);

const AREA_HALF = 520; // metres; Phase 0 data covers ±500 m around the chowk

// Golden hour (owner's reference captures: late afternoon, sun low in the west): the sun
// sits ~14° up, west-south-west, so a 37 m tower throws a ~150 m shadow. Used for
// `?pose=` comparisons; otherwise the sun and moon follow the real clock in Itahari.
const SUN_DIR = new THREE.Vector3(-0.94, 0.25, 0.34).normalize();
// Re-render shadows and the sky reflections once the light has turned this far (radians).
const SHADOW_TURN = 0.004;
const ENV_TURN = 0.035;
// Time-lapse: Itahari minutes per real second.
const TIMELAPSE_RATE = 12;
const SUN_DISTANCE = 900;
const SHADOW_MAP = 2048;
const SHADOW_FOCUS_STEP = 4;
// The shadow frustum follows the view: tight near the street, wider from the air.
const SHADOW_SPANS = [120, 260, 560];
// Radius (m) round the chowk where the photo-survey kits model the street furniture.
const SURVEY_RADIUS = 305;
// Walks from the chowk start on the Koshi Highway, 70 m south, looking north at it.
const WALK_START = new THREE.Vector3(4, 0, 70);
const WALK_BUILDING_DISTANCE = 430;

/** `?cam=px,py,pz,tx,ty,tz` from a shared link, checked and kept inside the world. */
function parseCam(spec: string | null) {
  if (!spec || spec.length > 120) return null;
  const n = spec.split(',').map(Number);
  if (n.length !== 6 || !n.every(Number.isFinite)) return null;
  const c = (v: number, lo: number, hi: number) => THREE.MathUtils.clamp(v, lo, hi);
  return {
    position: new THREE.Vector3(c(n[0]!, -3000, 3000), c(n[1]!, 1.5, 2000), c(n[2]!, -3000, 3000)),
    target: new THREE.Vector3(c(n[3]!, -3000, 3000), c(n[4]!, 0, 500), c(n[5]!, -3000, 3000)),
  };
}

/**
 * Owns the Three.js renderer, scene and cameras. React only mounts it, switches the
 * camera mode and listens for status. Phase 0: flat Terai ground, extruded buildings
 * and road ribbons from /tiles/phase0.json, an orbit view and a first-person walk.
 */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly orbit: OrbitControls;
  private readonly walk: WalkControls;
  private readonly resizeObserver: ResizeObserver;
  private readonly timer = new THREE.Timer();
  private fpsFrames = 0;
  private fpsSeconds = 0;
  private readonly abort = new AbortController();
  private mode: CameraMode = 'orbit';
  private placeholder = new THREE.Group();
  private readonly labels: LandmarkLabels;
  private landmarks = new Map<string, LandmarkRecord>();
  private flight: Flight | null = null;
  /** Set by `?pose=`: a fixed street-level camera for side-by-side checks against photos. */
  private posed = false;
  private poseFov = 55;
  private lang: LabelLang = 'ne';
  private plazaTexture: THREE.Texture | null = null;
  private plazaView: { target: THREE.Vector3; orbit: THREE.Vector3; street: THREE.Vector3 } | null =
    null;
  private streetRowTexture: THREE.Texture | null = null;
  private readonly rowTarget = new THREE.Vector3(86, 9, 2);
  private facadeAtlas: FacadeAtlas | null = null;
  private groundAO: THREE.Texture | null = null;
  /** Desktop only: ambient occlusion (GTAO) through an effect composer. */
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private envMap: THREE.Texture | null = null;
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private sky!: THREE.Mesh;
  private readonly skyScene = new THREE.Scene();
  private envGround!: THREE.MeshBasicMaterial;
  private pmrem: THREE.PMREMGenerator | null = null;
  private readonly mountains = new Mountains();
  private readonly swifts = buildSwifts();
  private readonly windTime = { value: 0 };
  private nightLights: NightLights | null = null;
  /** Street-lamp heads the hand-built kits add (not on instanced poles). */
  private readonly extraLamps: THREE.Vector3[] = [];
  /** Interior and sign materials that glow a little by day and brighter after dark. */
  private glowing: { mat: THREE.MeshStandardMaterial; base: number }[] = [];
  private readonly keyDir = SUN_DIR.clone();
  private readonly envDir = new THREE.Vector3();
  private envNight = -1;
  private daylight: Daylight | null = null;
  /** Fixed Itahari time of day (minutes past midnight), or null to follow the real clock. */
  private timeOverride: number | null = null;
  private timelapse = false;
  private clockSeconds = Infinity;
  private clockLabel = '';
  private shadowSpan = 0;
  private readonly focus = new THREE.Vector3();
  private rowsTexture: THREE.Texture | null = null;
  private aitabareTexture: THREE.Texture | null = null;
  private bazaarTexture: THREE.Texture | null = null;
  private rowsController: ReturnType<typeof buildChowkRows> | null = null;
  private buildingBlocks: THREE.Mesh[] = [];
  private junction: ReturnType<typeof buildJunction> | null = null;
  /** Walls, floors and interiors for walk mode; filled once the city has loaded. */
  readonly collider = new CollisionWorld();
  /** Walk-in entrances (door centre on the street side, direction into the room). */
  readonly entrances: { name: string; kind: string; at: THREE.Vector2; inward: THREE.Vector2 }[] =
    [];

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: WorldCallbacks = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);
    this.camera.position.set(190, 170, 270);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.47;
    this.orbit.minDistance = 15;
    this.orbit.maxDistance = 1800;
    this.orbit.target.set(0, 0, 0);

    this.walk = new WalkControls(this.camera, this.renderer.domElement);
    this.walk.onLockChange((locked) => this.callbacks.onPointerLock?.(locked));
    this.walk.onZoneChange((zone) => this.callbacks.onZone?.(zone));

    this.labels = new LandmarkLabels(container, (id) => this.flyTo(id));
    this.orbit.addEventListener('start', () => (this.flight = null)); // user takes over

    void this.loadCity();
    this.buildEnvironment();
    this.setupPostProcessing();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.timer.connect(document);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  setLanguage(lang: LabelLang) {
    this.lang = lang;
    this.labels.setLanguage(lang);
  }

  /** Hold the sky at an Itahari time of day (minutes past midnight), or `null` for live. */
  setTimeOfDay(minutes: number | null) {
    this.timeOverride = minutes === null ? null : ((minutes % 1440) + 1440) % 1440;
    if (minutes === null) this.timelapse = false;
    this.clockSeconds = Infinity; // apply on the next frame
  }

  /** A link that reopens this view (and the held time of day, if any). */
  shareUrl() {
    const r = (n: number) => Math.round(n * 10) / 10;
    const target = this.orbit.target.clone();
    if (this.mode === 'walk') {
      const ahead = new THREE.Vector3();
      this.camera.getWorldDirection(ahead);
      target.copy(this.camera.position).addScaledVector(ahead, 20);
    }
    const p = this.camera.position;
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('cam', [p.x, p.y, p.z, target.x, target.y, target.z].map(r).join(','));
    if (this.timeOverride !== null) {
      const m = Math.floor(this.timeOverride);
      url.searchParams.set(
        'time',
        `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
      );
    }
    return url.toString();
  }

  /** The current frame as a PNG (the canvas is copied straight after drawing it). */
  snapshot(): Promise<Blob | null> {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }

  /** Run the day forward quickly from the current hour, or stop. */
  setTimelapse(on: boolean) {
    this.timelapse = on;
    if (on && this.timeOverride === null) this.timeOverride = itahariMinutes(new Date());
    this.clockSeconds = Infinity;
  }

  /**
   * Go to a landmark. Orbit view: fly the camera there and circle it. Walk view: stand
   * 25 m south of it, facing it.
   */
  flyTo(id: string) {
    const lm = this.landmarks.get(id);
    if (!lm) return;
    const plaza = id === 'central_plaza' ? this.plazaView : null;
    const target = plaza?.target ?? new THREE.Vector3(lm.x, 0, lm.z);
    if (this.mode === 'walk') {
      if (plaza) this.walk.enable(plaza.street.x, plaza.street.z, target, target.y);
      else this.walk.enable(lm.x, lm.z + 25, target);
      return;
    }
    // Keep the current viewing direction, at a distance that fits the landmark.
    const dir = this.camera.position.clone().sub(this.orbit.target).setY(0);
    if (dir.lengthSq() < 1) dir.set(1, 0, 1);
    dir.normalize();
    const dist = Math.max(70, lm.top * 4);
    const toPos =
      plaza?.orbit ??
      target
        .clone()
        .addScaledVector(dir, dist)
        .setY(Math.max(45, dist * 0.7));
    if (prefersReducedMotion()) {
      this.orbit.target.copy(target);
      this.camera.position.copy(toPos);
      return;
    }
    this.flight = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.orbit.target.clone(),
      toPos,
      toTarget: target,
      t: 0,
    };
  }

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.flight = null;
    if (this.gtao) this.gtao.enabled = mode === 'orbit' && this.landmarks.size > 0;
    const fog = this.scene.fog as THREE.Fog;
    fog.near = mode === 'walk' ? 120 : 250;
    fog.far = mode === 'walk' ? 290 : 2400;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);

    if (mode === 'walk') {
      // Stand where the orbit view was looking, facing the same way.
      this.orbit.enabled = false;
      const { x, z } = this.orbit.target;
      const plaza = this.plazaView;
      if (plaza && this.orbit.target.distanceTo(plaza.target) < 1) {
        this.walk.enable(plaza.street.x, plaza.street.z, plaza.target, plaza.target.y);
      } else if (plaza && this.orbit.target.distanceTo(this.rowTarget) < 1) {
        this.walk.enable(plaza.street.x, plaza.street.z, this.rowTarget, this.rowTarget.y);
      } else if (Math.hypot(x, z) < 20) {
        this.walk.enable(WALK_START.x, WALK_START.z, new THREE.Vector3(0, 0, 0));
      } else {
        this.walk.enable(x, z, new THREE.Vector3(x + forward.x, 0, z + forward.z));
      }
    } else {
      // Rise up behind where we were standing.
      this.walk.disable();
      const here = this.camera.position.clone().setY(0);
      forward.setY(0).normalize();
      this.orbit.target.copy(here);
      this.camera.position.copy(here).addScaledVector(forward, -120).setY(90);
      this.orbit.enabled = true;
      this.orbit.update();
    }
  }

  /**
   * Ambient occlusion: dark contact shadows in recesses, under balconies and slabs,
   * where walls meet the ground and between parked vehicles. Desktop only (pointer: fine
   * and not reduced data): phones keep the plain render for frame rate.
   */
  private setupPostProcessing() {
    const desktop =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-data: reduce)').matches;
    if (!desktop) return;
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const { clientWidth: w, clientHeight: h } = this.container;
    const gtao = new GTAOPass(this.scene, this.camera, Math.max(1, w), Math.max(1, h));
    gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.1 });
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      rings: 2,
      samples: 16,
    });
    gtao.blendIntensity = 0.85;
    gtao.enabled = false;
    composer.addPass(gtao);
    composer.addPass(new OutputPass()); // tone mapping + sRGB at the end of the chain
    this.composer = composer;
    this.gtao = gtao;
  }

  private buildEnvironment() {
    this.scene.background = HORIZON.clone();
    // Dusty air: buildings soften from ~250 m and fade into the haze by ~2.4 km.
    this.scene.fog = new THREE.Fog(HORIZON, 250, 2400);
    const sky = buildSky(SUN_DIR, 5000, this.windTime);
    this.sky = sky;
    this.scene.add(sky, this.mountains.group, this.swifts.mesh);
    // Image-based light from the same sky: glass and painted walls pick up its
    // reflections and the soft blue-to-dust gradient, as in the reference captures.
    // Rebuilt as the sky changes through the day (refreshEnvironment).
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envGround = new THREE.MeshBasicMaterial({ color: '#8f8574' }); // dusty ground bounce
    this.skyScene.add(
      sky.clone(),
      new THREE.Mesh(
        new THREE.CircleGeometry(4000, 32).rotateX(-Math.PI / 2).translate(0, -40, 0),
        this.envGround,
      ),
    );
    this.refreshEnvironment();
    this.scene.environmentIntensity = 0.9; // shaded walls stay bright in the captures

    // Warm bounce from the dusty ground, cool fill from the sky.
    this.hemi = new THREE.HemisphereLight('#C9D9EC', '#A48D66', 1.5);
    this.scene.add(this.hemi);

    const sun = new THREE.DirectionalLight('#FFC88E', 3.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = SUN_DISTANCE * 2;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.35;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.updateSun();

    // Terai fields round the town: a patchwork of paddy, mustard and fallow plots.
    const fields = fieldTexture();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000, 64, 64),
      new THREE.MeshLambertMaterial(fields ? { map: fields } : { color: '#7E8F4E' }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.scene.add(ground);

    // Built-up area: dusty earth under the town, fading through scrub into the fields
    // along the town edge (cityBounds.ts) instead of stopping on a square.
    const townGeo = new THREE.PlaneGeometry(AREA_HALF * 2, AREA_HALF * 2, 96, 96).rotateX(
      -Math.PI / 2,
    );
    const tp = townGeo.getAttribute('position');
    const rgba = new Float32Array(tp.count * 4);
    const tint = new THREE.Color();
    for (let i = 0; i < tp.count; i++) {
      townGroundColour(tp.getX(i), tp.getZ(i), tint).toArray(rgba, i * 4);
      const d = cityDistanceAt(tp.getX(i), tp.getZ(i));
      rgba[i * 4 + 3] = THREE.MathUtils.clamp((1.32 - d) / 0.22, 0, 1);
    }
    townGeo.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    const town = new THREE.Mesh(
      // Flat layers: fields at y = -0.05, town at 0, roads just above with a polygon
      // offset. Both planes are subdivided: depth interpolated across one huge
      // triangle is too imprecise near the walk camera, and the fields below show
      // through. Offsets use constant units only; a slope factor pushes near,
      // grazing pixels past the near plane.
      townGeo,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -2,
      }),
    );
    town.receiveShadow = true;
    town.name = 'town-ground';
    this.scene.add(town);

    // Shown until the city data loads (or if it is missing): the chowk crossroads.
    const road = new THREE.MeshLambertMaterial({ color: '#3B3B3B' });
    for (const [w, d] of [
      [1000, 12],
      [12, 1000],
    ] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), road);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.05;
      this.placeholder.add(m);
    }
    this.scene.add(this.placeholder);
  }

  private async loadCity() {
    this.callbacks.onStatus?.({ state: 'loading' });
    try {
      const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const rowSigns = [...getSurveyDynamicSigns(), ...sangitSigns];
      const cityRequest = loadPhase0(undefined, this.abort.signal).then(
        (data) => ({ data }),
        (error: unknown) => ({ error }),
      );
      const facadeRequest = Promise.all([cityRequest, loadFacadeDoc()]).then(
        async ([result, doc]) => {
          const atlas =
            'data' in result && doc && !this.abort.signal.aborted
              ? await createFacadeAtlas(doc, result.data.buildings, anisotropy).catch(
                  (err: unknown) => {
                    console.warn('facade atlas not loaded; procedural facades only', err);
                    return null;
                  },
                )
              : null;
          return { result, doc, atlas };
        },
      );
      const [
        { result, doc, atlas },
        plazaDetail,
        rowDetail,
        rowsTexture,
        aitabareTexture,
        bazaarTexture,
      ] = await Promise.all([
        facadeRequest,
        loadPlazaDetails(anisotropy).catch((err: unknown) => {
          console.warn('QFX detail sheet failed to load', err);
          return null;
        }),
        loadStreetRow(anisotropy).catch((err: unknown) => {
          console.warn('QFX row detail sheet failed to load', err);
          return null;
        }),
        loadChowkRows(anisotropy, rowSigns).catch((err: unknown) => {
          console.warn('Chowk row sheet failed to load; those lots stay procedural', err);
          return null;
        }),
        loadAitabareBoards(anisotropy).catch((err: unknown) => {
          console.warn('Aitabare board sheet failed to load; those lots stay procedural', err);
          return null;
        }),
        loadBazaarBoards(anisotropy).catch((err: unknown) => {
          console.warn('Bishal Bazaar board sheet failed to load; those lots stay procedural', err);
          return null;
        }),
      ]);
      if ('error' in result || this.abort.signal.aborted) {
        plazaDetail?.dispose();
        rowDetail?.dispose();
        rowsTexture?.dispose();
        aitabareTexture?.dispose();
        bazaarTexture?.dispose();
        atlas?.texture.dispose();
        atlas?.table.dispose();
        if ('error' in result) throw result.error;
        return;
      }
      // Only the town inside the owner's limits is modelled; see cityBounds.ts.
      const { data, townRoads } = trimToCity(result.data);
      // Facade textures are optional: without them every building stays procedural.
      const plazaSet = doc?.sets.central_plaza;
      const footprint = plazaFootprint(
        data.buildings.filter((b) => b.lm === 'central_plaza'),
        plazaSet?.front ?? [-0.2924, 0.9563],
      );
      const detail = footprint ? plazaDetail : null;
      const streetRow = footprint ? rowDetail : null;
      if (!footprint) {
        plazaDetail?.dispose();
        rowDetail?.dispose();
      }
      this.facadeAtlas = atlas;
      this.plazaTexture = detail;
      this.streetRowTexture = streetRow;
      this.rowsTexture = rowsTexture;
      this.aitabareTexture = aitabareTexture;
      this.bazaarTexture = bazaarTexture;
      const collider = this.collider;
      let ordinaryBuildings = data.buildings;
      // QFX Central Plaza and its street row carry their own painted signage.
      const surveyed = new Set<string>();
      const pendingAsphalt: THREE.Mesh[] = [];
      const lotFootprints: { polys: number[][][] }[] = [];
      const handBuilt = new Set(
        data.buildings.filter((b) => b.lm === 'central_plaza').map((b) => b.id),
      );
      if (footprint && detail) {
        const plaza = buildCentralPlaza(footprint, detail, atlas?.texture, plazaSet, collider);
        this.scene.add(plaza);
        ordinaryBuildings = data.buildings.filter((b) => b.lm !== 'central_plaza');
        if (streetRow) {
          const row = buildQfxStreetRow(ordinaryBuildings, footprint, streetRow, collider);
          this.scene.add(row.group);
          for (const id of row.replaced) handBuilt.add(id);
          ordinaryBuildings = ordinaryBuildings.filter((b) => !row.replaced.has(b.id));
        }
        const door = plaza.localToWorld(new THREE.Vector3(12.45, 0, -1.45));
        const inside = plaza.localToWorld(new THREE.Vector3(12.45, 0, -3));
        this.entrances.push({
          name: 'QFX Central Plaza lobby',
          kind: 'qfx',
          at: new THREE.Vector2(door.x, door.z),
          inward: new THREE.Vector2(inside.x - door.x, inside.z - door.z).normalize(),
        });
        this.plazaView = {
          target: plaza.localToWorld(new THREE.Vector3(12.5, 16, 0)),
          street: plaza.localToWorld(new THREE.Vector3(16, 0, 40)),
          orbit: plaza.localToWorld(new THREE.Vector3(39, 25, 46)),
        };
      }
      if (rowsTexture) {
        const rows = buildChowkRows(ordinaryBuildings, rowsTexture, collider, data.roads);
        this.rowsController = rows;
        this.scene.add(rows.group);
        this.entrances.push(...rows.entrances);
        for (const id of rows.replaced) surveyed.add(id);
        ordinaryBuildings = ordinaryBuildings.filter((b) => !rows.replaced.has(b.id));
        const districtShops = buildDistrictFrontages(
          ordinaryBuildings,
          rowsTexture,
          rowSigns,
          collider,
        );
        if (districtShops.meshes.length) this.scene.add(...districtShops.meshes);
        for (const id of districtShops.replaced) surveyed.add(id);
        ordinaryBuildings = ordinaryBuildings.filter((b) => !districtShops.replaced.has(b.id));
      }
      if (aitabareTexture) {
        // Aitabare Path, the Dharan-line corner row and the Gorkha mobile-shop lane.
        const district = buildAitabare(ordinaryBuildings, aitabareTexture, collider);
        this.scene.add(district.group);
        this.entrances.push(...district.entrances);
        for (const id of district.replaced) surveyed.add(id);
        ordinaryBuildings = ordinaryBuildings
          .filter((b) => !district.replaced.has(b.id) && district.reshaped.get(b.id) !== null)
          .map((b) => district.reshaped.get(b.id) ?? b);
        const pavement = district.group.getObjectByName('Aitabare carriageways');
        if (pavement instanceof THREE.Mesh) pendingAsphalt.push(pavement);
        for (const ring of district.footprints) lotFootprints.push({ polys: [[ring]] });
        // Area Police Office: barracks, name-panel gate and forecourt (landmark captures).
        const police = buildPoliceStation(ordinaryBuildings, aitabareTexture, collider);
        if (police) {
          this.scene.add(police.group);
          for (const id of police.replaced) surveyed.add(id);
          ordinaryBuildings = ordinaryBuildings.filter((b) => !police.replaced.has(b.id));
        }
      }
      const labelTops: Record<string, number> = {};
      if (bazaarTexture) {
        // Bishal Bazaar, the CG building and National Galli (owner's captures, Dec 2026).
        const bazaar = buildBishalBazaar(ordinaryBuildings, bazaarTexture, collider);
        this.scene.add(bazaar.group);
        for (const id of bazaar.replaced) surveyed.add(id);
        ordinaryBuildings = ordinaryBuildings.filter((b) => !bazaar.replaced.has(b.id));
        Object.assign(labelTops, bazaar.tops);
        this.extraLamps.push(...bazaar.lamps);
        // Shree Radha Krishna Shiva Mandir and the puja market in front (owner's captures).
        const mandir = buildRadhaKrishnaMandir(ordinaryBuildings, bazaarTexture, collider);
        if (mandir) {
          this.scene.add(mandir.group);
          for (const id of mandir.replaced) surveyed.add(id);
          ordinaryBuildings = ordinaryBuildings.filter((b) => !mandir.replaced.has(b.id));
          labelTops.radha_krishna_mandir = mandir.top;
          this.extraLamps.push(...mandir.lamps);
        }
      }
      for (const lm of data.landmarks)
        if (labelTops[lm.id]) lm.top = Math.max(lm.top, labelTops[lm.id]!);
      for (const b of ordinaryBuildings)
        for (const rings of b.polys) for (const ring of rings) collider.addRing(ring, 0, b.h);
      this.junction = buildJunction(collider);
      this.scene.add(this.junction.group);
      // Baked ground AO + dust, potholes, puddles on the flat layers.
      const groundAO = buildGroundAO(data.buildings);
      const roads = buildRoadsMesh(data.roads);
      const areas = buildAreas(data.areas, this.windTime);
      const ponds = data.areas.filter((a) => a.kind === 'water').flatMap((a) => a.polys);
      applyGroundDetail(roads.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
      for (const a of areas) {
        if (a.name === 'junction' && a instanceof THREE.Mesh) {
          applyGroundDetail(a.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
        }
      }
      // The survey's photographed carriageways and aprons get the same asphalt detail.
      const surveyRoads = this.scene.getObjectByName('Gol Chowk carriageways and service aprons');
      if (surveyRoads instanceof THREE.Mesh) {
        applyGroundDetail(surveyRoads.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
      }
      for (const m of pendingAsphalt)
        applyGroundDetail(m.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
      const town = this.scene.getObjectByName('town-ground') as THREE.Mesh | undefined;
      if (town) applyGroundDetail(town.material as THREE.MeshLambertMaterial, 'earth', groundAO);
      this.groundAO = groundAO;
      this.buildingBlocks = buildBuildingBlocks(ordinaryBuildings, atlas);
      this.scene.add(
        roads,
        ...areas,
        ...this.buildingBlocks,
        buildRoofProps(ordinaryBuildings),
        countrysideTrees(data.roads),
        // Yard trees, kept off the photo-surveyed street fronts round the chowk.
        townTrees(
          [...data.buildings, ...lotFootprints],
          data.roads,
          (x, z) =>
            Math.hypot(x, z) < SURVEY_RADIUS * 0.55 ||
            ponds.some(
              ([outer, ...holes]) =>
                outer &&
                pointInPolygon(outer, x, z) &&
                !holes.some((hole) => pointInPolygon(hole, x, z)),
            ),
        ),
      );
      this.disposeObject(this.placeholder);
      // Street clutter and life round the chowk (instanced; see streetLife.ts).
      const chowk = data.landmarks.find((lm) => lm.monument === 'itahari_chowk');
      const centre = chowk ? { x: chowk.x, z: chowk.z } : { x: 0, z: 0 };
      // Inside ~165 m the photo-survey kits own the street furniture and shop signs.
      this.scene.add(
        buildStreetLife(
          townRoads,
          data.buildings,
          centre,
          2024,
          SURVEY_RADIUS,
          this.rowsController?.turnLane,
        ).group,
        // Flex banners, hanging boards and AC units over the shopfronts (captures).
        buildFacadeClutter(data.buildings, townRoads, centre, handBuilt, SURVEY_RADIUS, surveyed),
      );
      for (const lm of data.landmarks) {
        if (lm.monument === 'sangit_chowk') {
          // Flag island at the centre of Sangit Chowk (landmark captures, Dec 2026).
          const island = buildSangitChowk();
          island.position.set(lm.x, 0, lm.z);
          this.scene.add(island);
          collider.addCircle(lm.x, lm.z, SANGIT_RADIUS + 0.05, 0, 1.4, 8);
          lm.top = Math.max(lm.top, SANGIT_FLAG_TOP);
          continue;
        }
        if (lm.monument !== 'itahari_chowk') continue;
        const monument = buildChowkMonument();
        monument.position.set(lm.x, 0, lm.z);
        // Level beam north–south: in photo 5 (looking east, Hotel Verandah behind) it
        // spans across the view. Orientation not otherwise confirmed.
        monument.rotation.y = Math.PI / 2;
        this.scene.add(monument);
        collider.addCircle(lm.x, lm.z, 3.35, 0, MONUMENT_HEIGHT, 20);
        lm.top = Math.max(lm.top, MONUMENT_HEIGHT);
      }
      this.landmarks = new Map(data.landmarks.map((lm) => [lm.id, lm]));
      this.prepareNight();
      this.renderer.shadowMap.needsUpdate = true;
      if (this.gtao) this.gtao.enabled = this.mode === 'orbit';
      this.labels.set(data.landmarks, this.lang);
      this.walk.setCollider(collider);
      const params = new URLSearchParams(location.search);
      const place = params.get('place');
      // Photo-comparison poses are a development tool (script/compare_pose.py).
      const pose = import.meta.env.DEV ? params.get('pose') : null;
      // `?time=18:30`: open at that Itahari time of day instead of the live clock.
      const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(params.get('time') ?? '');
      if (time) this.setTimeOfDay(Number(time[1]) * 60 + Number(time[2]));
      const cam = parseCam(params.get('cam'));
      if (cam) {
        // A shared view (shareUrl): camera position and the point it looks at.
        this.camera.position.copy(cam.position);
        this.orbit.target.copy(cam.target);
        this.orbit.update();
      } else if (pose) {
        this.applyPose(pose);
        // Later poses without reloading the city (compare_pose.py renders many frames).
        (window as unknown as { itahariPose?: (s: string) => void }).itahariPose = (s) =>
          this.applyPose(s);
      } else if (place === 'chowk') {
        // The whole junction: crossings, signals and the four approaches.
        this.camera.position.set(38, 78, 112);
        this.orbit.target.set(0, 0, 8);
        this.orbit.update();
      } else if (this.plazaView && streetRow && place === 'qfx_row') {
        this.camera.position.set(105, 41, 108);
        this.orbit.target.copy(this.rowTarget);
        this.orbit.update();
      } else if (this.plazaView && place === 'central_plaza') {
        this.camera.position.copy(this.plazaView.orbit);
        this.orbit.target.copy(this.plazaView.target);
        this.orbit.update();
      } else if (place && this.landmarks.has(place)) {
        this.flyTo(place);
      }
      this.callbacks.onStatus?.({
        state: 'ready',
        buildings: data.buildings.length,
        roads: data.roads.length,
        measuredHeights: data.buildings.filter((b) => MEASURED.has(b.hs)).length,
        landmarks: data.landmarks,
      });
    } catch (err) {
      if (this.abort.signal.aborted) return;
      if (err instanceof MissingCityDataError) {
        this.callbacks.onStatus?.({ state: 'missing' });
      } else {
        console.error(err);
        this.callbacks.onStatus?.({ state: 'error', message: String(err) });
      }
    }
  }

  private frame(time: number) {
    this.timer.update(time);
    const frameSeconds = this.timer.getDelta();
    const dt = Math.min(frameSeconds, 0.1);
    const elapsed = this.timer.getElapsed();
    if (frameSeconds > 0) {
      this.fpsFrames++;
      this.fpsSeconds += frameSeconds;
      if (this.fpsSeconds >= 0.5) {
        this.callbacks.onFps?.(Math.round(this.fpsFrames / this.fpsSeconds));
        this.fpsFrames = 0;
        this.fpsSeconds = 0;
      }
    }
    this.windTime.value = elapsed;
    this.swifts.update(elapsed, NIGHT.value);
    this.junction?.update(elapsed);
    if (this.posed) {
      // Hold the photo pose: no walking, no orbit damping.
    } else if (this.mode === 'walk') this.walk.update(dt);
    else {
      if (this.flight) this.stepFlight(dt);
      this.orbit.update();
    }
    this.rowsController?.update(elapsed, this.camera.position);
    for (const block of this.buildingBlocks) {
      block.visible =
        this.mode === 'orbit' ||
        block.geometry.boundingBox!.distanceToPoint(this.camera.position) < WALK_BUILDING_DISTANCE;
    }
    this.updateClock(frameSeconds);
    this.mountains.update(this.camera);
    this.updateSun();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.labels.render(this.camera, this.mode === 'walk', this.collider);
  }

  /**
   * `?pose=x,z,heading,pitch,fov[,eye]`: stand at scene (x, z) with the eye `eye` metres up
   * (default 2.5, the Street View camera), facing `heading` degrees clockwise from north,
   * `pitch` degrees up, with a vertical field of view `fov` (Street View's `y` value).
   * Used by `script/compare_pose.py` to render the same view as a reference frame; sets
   * `data-pose="ready"` on <html> once the first posed frame has drawn.
   */
  private applyPose(spec: string) {
    const [x, z, heading, pitch, fov, eye = 2.5] = spec.split(',').map(Number);
    if (![x, z, heading, pitch, fov, eye].every(Number.isFinite)) {
      console.warn(`Ignoring ?pose=${spec}: expected x,z,heading,pitch,fov[,eye]`);
      return;
    }
    document.documentElement.removeAttribute('data-pose');
    // Street View references are daytime: late-afternoon sun unless `?time=` says otherwise.
    if (!new URLSearchParams(location.search).has('time')) this.setTimeOfDay(15 * 60 + 45);
    this.setMode('walk');
    this.walk.disable();
    this.posed = true;
    const cam = this.camera;
    cam.position.set(x!, eye, z!);
    cam.rotation.order = 'YXZ';
    cam.rotation.set(THREE.MathUtils.degToRad(pitch!), -THREE.MathUtils.degToRad(heading!), 0);
    this.poseFov = fov!;
    this.resize();
    this.renderer.shadowMap.needsUpdate = true;
    // Two frames: the first uploads geometry and shadows, the second is the one to keep.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => document.documentElement.setAttribute('data-pose', 'ready')),
    );
  }

  /** Size the sun's shadow frustum to the view and refresh it when moving to a new area. */
  private updateSun() {
    if (!this.sun) return;
    if (this.mode === 'walk') this.focus.copy(this.camera.position).setY(0);
    else this.focus.copy(this.orbit.target).setY(0);
    const dist = this.camera.position.distanceTo(this.orbit.target);
    const want =
      this.mode === 'walk'
        ? SHADOW_SPANS[0]!
        : (SHADOW_SPANS.find((s) => s >= dist * 0.9) ?? SHADOW_SPANS[SHADOW_SPANS.length - 1]!);
    const cam = this.sun.shadow.camera;
    const spanChanged = want !== this.shadowSpan;
    if (spanChanged) {
      this.shadowSpan = want;
      cam.left = cam.bottom = -want;
      cam.right = cam.top = want;
      cam.updateProjectionMatrix();
    }
    this.focus.x = Math.round(this.focus.x / SHADOW_FOCUS_STEP) * SHADOW_FOCUS_STEP;
    this.focus.z = Math.round(this.focus.z / SHADOW_FOCUS_STEP) * SHADOW_FOCUS_STEP;
    if (!spanChanged && this.focus.equals(this.sun.target.position)) return;
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(this.keyDir, SUN_DISTANCE);
    this.sun.target.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Street lights on the poles, and the shop interiors and lit signs that already carry a
   * soft emissive: remembered so the night can turn them up.
   */
  private prepareNight() {
    this.nightLights = new NightLights(this.scene, this.extraLamps);
    this.scene.add(this.nightLights.group);
    const seen = new Set<THREE.Material>();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        if (seen.has(mat) || !(mat instanceof THREE.MeshStandardMaterial)) continue;
        seen.add(mat);
        if (mat.emissiveIntensity > 0 && mat.emissive.getHex() !== 0)
          this.glowing.push({ mat, base: mat.emissiveIntensity });
      }
    });
    this.clockSeconds = Infinity;
  }

  /** Move the sun and moon to the Itahari clock (live, held or time-lapse). */
  private updateClock(seconds: number) {
    if (this.timelapse && this.timeOverride !== null)
      this.timeOverride = (this.timeOverride + seconds * TIMELAPSE_RATE) % 1440;
    this.clockSeconds += seconds;
    // Live, the sun moves a quarter of a degree a minute: once a second is plenty.
    if (this.clockSeconds < (this.timelapse ? 0 : 1)) return;
    this.clockSeconds = 0;
    const now = new Date();
    const when = this.timeOverride === null ? now : atItahariMinutes(now, this.timeOverride);
    this.applyDaylight(daylightAt(when));
    const label = itahariClock(when);
    if (label !== this.clockLabel || this.timelapse) {
      this.clockLabel = label;
      this.callbacks.onClock?.({
        label,
        minutes: Math.floor(this.timeOverride ?? itahariMinutes(now)),
        live: this.timeOverride === null,
        night: this.daylight?.night ?? 0,
      });
    }
  }

  private applyDaylight(L: Daylight) {
    this.daylight = L;
    setSkyTime(this.sky, L);
    (this.scene.background as THREE.Color).copy(L.horizon);
    (this.scene.fog as THREE.Fog).color.copy(L.horizon);
    this.hemi.color.copy(L.hemiSky);
    this.hemi.groundColor.copy(L.hemiGround);
    this.hemi.intensity = L.hemiIntensity;
    this.sun.color.copy(L.keyColour);
    this.sun.intensity = L.keyIntensity;
    this.sun.castShadow = L.keyIntensity > 0.03;
    this.renderer.toneMappingExposure = L.exposure;
    this.scene.environmentIntensity = L.envIntensity;
    NIGHT.value = L.night;
    for (const g of this.glowing) g.mat.emissiveIntensity = g.base * (1 + 0.9 * L.night);
    this.nightLights?.update(L.night);
    this.mountains.update(this.camera, L);
    if (this.keyDir.angleTo(L.keyDir) > SHADOW_TURN) {
      this.keyDir.copy(L.keyDir);
      this.sun.target.position.set(Infinity, 0, 0); // force updateSun to re-aim and re-render
    }
    if (this.envDir.angleTo(L.sunDir) > ENV_TURN || Math.abs(this.envNight - L.night) > 0.05) {
      this.envDir.copy(L.sunDir);
      this.envNight = L.night;
      this.envGround.color.set('#8f8574').multiplyScalar(0.15 + 0.85 * (1 - L.night));
      this.refreshEnvironment();
    }
  }

  private refreshEnvironment() {
    if (!this.pmrem) return;
    const old = this.envMap;
    this.envMap = this.pmrem.fromScene(this.skyScene, 0.02, 0.1, 100, { size: 128 }).texture;
    this.scene.environment = this.envMap;
    old?.dispose();
  }

  private stepFlight(dt: number) {
    const f = this.flight!;
    f.t = Math.min(1, f.t + dt / FLIGHT_SECONDS);
    const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2; // ease in-out cubic
    this.orbit.target.lerpVectors(f.fromTarget, f.toTarget, k);
    this.camera.position.lerpVectors(f.fromPos, f.toPos, k);
    // Arc up a little mid-flight so long hops don't skim the rooftops.
    this.camera.position.y += Math.sin(Math.PI * k) * f.fromPos.distanceTo(f.toPos) * 0.15;
    if (f.t >= 1) this.flight = null;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    const aoScale = this.renderer.getPixelRatio() * 0.55;
    this.gtao?.setSize(Math.ceil(w * aoScale), Math.ceil(h * aoScale));
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    // Street View's `fov` (the `y` in its URLs) is vertical, like three.js's.
    if (this.posed) this.camera.fov = this.poseFov;
    this.camera.updateProjectionMatrix();
  }

  private disposeObject(root: THREE.Object3D) {
    root.removeFromParent();
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
      }
    });
  }

  dispose() {
    this.abort.abort();
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    this.resizeObserver.disconnect();
    this.orbit.dispose();
    this.walk.dispose();
    this.labels.dispose();
    this.disposeObject(this.scene);
    this.rowsController?.dispose();
    this.rowsController = null;
    this.plazaTexture?.dispose();
    this.streetRowTexture?.dispose();
    this.rowsTexture?.dispose();
    this.aitabareTexture?.dispose();
    this.bazaarTexture?.dispose();
    this.facadeAtlas?.texture.dispose();
    this.facadeAtlas?.table.dispose();
    this.groundAO?.dispose();
    this.envMap?.dispose();
    this.pmrem?.dispose();
    this.envGround.dispose();
    this.mountains.dispose();
    this.nightLights?.dispose();
    this.sun.shadow.dispose();
    this.gtao?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
