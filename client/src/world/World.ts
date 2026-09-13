import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildChowkMonument, MONUMENT_HEIGHT } from '../kit/chowkMonument';
import { createFacadeAtlas, loadFacadeDoc, type FacadeAtlas } from '../kit/facadeAtlas';
import { buildRoofProps } from '../kit/roofProps';
import { buildSky, HORIZON } from './sky';
import { buildAreas } from './areas';
import { buildBuildingsMesh } from './buildings';
import { LandmarkLabels, type LabelLang } from './labels';
import { MissingCityDataError, loadPhase0, type LandmarkRecord } from './phase0';
import { applyGroundDetail, buildGroundAO } from './groundShading';
import { buildRoadsMesh } from './roads';
import { buildShopSigns, buildStreetLife } from './streetLife';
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
// sits ~14° up, west-south-west, so a 37 m tower throws a ~150 m shadow.
const SUN_DIR = new THREE.Vector3(-0.94, 0.25, 0.34).normalize();
const SUN_DISTANCE = 900;
const SHADOW_MAP = 4096;
// The shadow frustum follows the view: tight near the street, wider from the air.
const SHADOW_SPANS = [120, 260, 560];
// Walks from the chowk start on the Koshi Highway, 70 m south, looking north at it.
const WALK_START = new THREE.Vector3(9, 0, 70);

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
  private readonly abort = new AbortController();
  private mode: CameraMode = 'orbit';
  private placeholder = new THREE.Group();
  private readonly labels: LandmarkLabels;
  private landmarks = new Map<string, LandmarkRecord>();
  private flight: Flight | null = null;
  private lang: LabelLang = 'ne';
  private facadeAtlas: FacadeAtlas | null = null;
  private groundAO: THREE.Texture | null = null;
  private sun!: THREE.DirectionalLight;
  private shadowSpan = 0;
  private readonly focus = new THREE.Vector3();

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: WorldCallbacks = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 6000);
    this.camera.position.set(190, 170, 270);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.47;
    this.orbit.minDistance = 15;
    this.orbit.maxDistance = 1800;
    this.orbit.target.set(0, 0, 0);

    this.walk = new WalkControls(this.camera, this.renderer.domElement);
    this.walk.onLockChange((locked) => this.callbacks.onPointerLock?.(locked));

    this.labels = new LandmarkLabels(container, (id) => this.flyTo(id));
    this.scene.add(this.labels.group);
    this.orbit.addEventListener('start', () => (this.flight = null)); // user takes over

    this.buildEnvironment();
    void this.loadCity();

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

  /**
   * Go to a landmark. Orbit view: fly the camera there and circle it. Walk view: stand
   * 25 m south of it, facing it.
   */
  flyTo(id: string) {
    const lm = this.landmarks.get(id);
    if (!lm) return;
    const target = new THREE.Vector3(lm.x, 0, lm.z);
    if (this.mode === 'walk') {
      this.walk.enable(lm.x, lm.z + 25, target);
      return;
    }
    // Keep the current viewing direction, at a distance that fits the landmark.
    const dir = this.camera.position.clone().sub(this.orbit.target).setY(0);
    if (dir.lengthSq() < 1) dir.set(1, 0, 1);
    dir.normalize();
    const dist = Math.max(70, lm.top * 4);
    const toPos = target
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
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);

    if (mode === 'walk') {
      // Stand where the orbit view was looking, facing the same way.
      this.orbit.enabled = false;
      const { x, z } = this.orbit.target;
      if (Math.hypot(x, z) < 20) {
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

  private buildEnvironment() {
    this.scene.background = HORIZON;
    // Dusty air: buildings soften from ~250 m and fade into the haze by ~2.4 km.
    this.scene.fog = new THREE.Fog(HORIZON, 250, 2400);
    this.scene.add(buildSky(SUN_DIR));

    // Warm bounce from the dusty ground, cool fill from the sky.
    this.scene.add(new THREE.HemisphereLight('#C9D9EC', '#A48D66', 1.15));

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

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(8000, 8000, 64, 64),
      new THREE.MeshLambertMaterial({ color: '#7E8F4E' }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.scene.add(ground);

    // Built-up area: dusty earth under the city so it reads apart from the fields.
    const town = new THREE.Mesh(
      // Flat layers: fields at y = -0.05, town at 0, roads just above with a polygon
      // offset. Both planes are subdivided: depth interpolated across one huge
      // triangle is too imprecise near the walk camera, and the fields below show
      // through. Offsets use constant units only; a slope factor pushes near,
      // grazing pixels past the near plane.
      new THREE.PlaneGeometry(AREA_HALF * 2, AREA_HALF * 2, 36, 36),
      new THREE.MeshLambertMaterial({
        color: '#B9AE8C',
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -2,
      }),
    );
    town.rotation.x = -Math.PI / 2;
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
      const [data, facadeDoc] = await Promise.all([
        loadPhase0(undefined, this.abort.signal),
        loadFacadeDoc(),
      ]);
      if (this.abort.signal.aborted) return;
      // Facade textures are optional: without them every building stays procedural.
      const atlas = facadeDoc
        ? await createFacadeAtlas(
            facadeDoc,
            data.buildings,
            this.renderer.capabilities.getMaxAnisotropy(),
          ).catch((err: unknown) => {
            console.warn('facade atlas not loaded; procedural facades only', err);
            return null;
          })
        : null;
      if (this.abort.signal.aborted) {
        atlas?.texture.dispose();
        atlas?.table.dispose();
        return;
      }
      this.facadeAtlas = atlas;
      // Baked ground AO + dust, potholes, puddles on the flat layers.
      const groundAO = buildGroundAO(data.buildings);
      const roads = buildRoadsMesh(data.roads);
      const areas = buildAreas(data.areas);
      applyGroundDetail(roads.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
      for (const a of areas) {
        if (a.name === 'junction' && a instanceof THREE.Mesh) {
          applyGroundDetail(a.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
        }
      }
      const town = this.scene.getObjectByName('town-ground') as THREE.Mesh | undefined;
      if (town) applyGroundDetail(town.material as THREE.MeshLambertMaterial, 'earth', groundAO);
      this.groundAO = groundAO;
      this.scene.add(
        roads,
        ...areas,
        buildBuildingsMesh(data.buildings, atlas),
        buildRoofProps(data.buildings),
      );
      this.disposeObject(this.placeholder);
      // Street clutter and life round the chowk (instanced; see streetLife.ts).
      const chowk = data.landmarks.find((lm) => lm.monument === 'itahari_chowk');
      const centre = chowk ? { x: chowk.x, z: chowk.z } : { x: 0, z: 0 };
      this.scene.add(buildStreetLife(data.roads, data.buildings, centre).group);
      const signs = buildShopSigns(data.buildings, data.roads, centre);
      if (signs) this.scene.add(signs);
      for (const lm of data.landmarks) {
        if (lm.monument !== 'itahari_chowk') continue;
        const monument = buildChowkMonument();
        monument.position.set(lm.x, 0, lm.z);
        // Level beam north–south: in photo 5 (looking east, Hotel Verandah behind) it
        // spans across the view. Orientation not otherwise confirmed.
        monument.rotation.y = Math.PI / 2;
        this.scene.add(monument);
        lm.top = Math.max(lm.top, MONUMENT_HEIGHT);
      }
      this.landmarks = new Map(data.landmarks.map((lm) => [lm.id, lm]));
      this.labels.set(data.landmarks, this.lang);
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
    const dt = Math.min(this.timer.getDelta(), 0.1);
    if (this.mode === 'walk') this.walk.update(dt);
    else {
      if (this.flight) this.stepFlight(dt);
      this.orbit.update();
    }
    this.updateSun();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera, this.mode === 'walk');
  }

  /**
   * Keep the sun's shadow frustum on what the camera is looking at, sized to the view and
   * snapped to whole shadow texels so the shadows don't crawl as the camera moves.
   */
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
    if (want !== this.shadowSpan) {
      this.shadowSpan = want;
      cam.left = cam.bottom = -want;
      cam.right = cam.top = want;
      cam.updateProjectionMatrix();
    }
    const texel = (2 * this.shadowSpan) / SHADOW_MAP;
    this.focus.x = Math.round(this.focus.x / texel) * texel;
    this.focus.z = Math.round(this.focus.z / texel) * texel;
    this.sun.target.position.copy(this.focus);
    this.sun.position.copy(this.focus).addScaledVector(SUN_DIR, SUN_DISTANCE);
    this.sun.target.updateMatrixWorld();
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
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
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
    this.facadeAtlas?.texture.dispose();
    this.facadeAtlas?.table.dispose();
    this.groundAO?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
