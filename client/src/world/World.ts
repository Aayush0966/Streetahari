import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildCentralPlaza, loadPlazaDetails, plazaFootprint } from '../kit/centralPlaza';
import { buildJunction } from '../kit/chowkJunction';
import { loadChowkRows } from '../kit/chowkKit';
import { buildChowkMonument, MONUMENT_HEIGHT } from '../kit/chowkMonument';
import { buildChowkRows, getSurveyDynamicSigns } from '../kit/chowkRows';
import { createFacadeAtlas, loadFacadeDoc, type FacadeAtlas } from '../kit/facadeAtlas';
import { buildQfxStreetRow, loadStreetRow } from '../kit/qfxStreetRow';
import { buildRoofProps } from '../kit/roofProps';
import { buildSky, HORIZON } from './sky';
import { buildAreas } from './areas';
import { buildBuildingsMesh } from './buildings';
import { CollisionWorld } from './collision';
import { LandmarkLabels, type LabelLang } from './labels';
import { MissingCityDataError, loadPhase0, type LandmarkRecord } from './phase0';
import { buildRoadsMesh } from './roads';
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
  /** Labelled walk zone the player is in (e.g. 'zone.clothes' for an approximate shop). */
  onZone?: (zone: string | null) => void;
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
  private plazaTexture: THREE.Texture | null = null;
  private plazaView: { target: THREE.Vector3; orbit: THREE.Vector3; street: THREE.Vector3 } | null =
    null;
  private streetRowTexture: THREE.Texture | null = null;
  private readonly rowTarget = new THREE.Vector3(86, 9, 2);
  private facadeAtlas: FacadeAtlas | null = null;
  private rowsTexture: THREE.Texture | null = null;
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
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
    this.walk.onZoneChange((zone) => this.callbacks.onZone?.(zone));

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

  private buildEnvironment() {
    this.scene.background = HORIZON;
    this.scene.fog = new THREE.Fog(HORIZON, 600, 3000);
    this.scene.add(buildSky());

    this.scene.add(new THREE.HemisphereLight('#DDE7F2', '#8A8466', 1.5));

    // Afternoon sun from the west-south-west.
    const sun = new THREE.DirectionalLight('#FFE6C2', 2.8);
    sun.position.set(-420, 260, 220);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -AREA_HALF * 1.2;
    cam.right = cam.top = AREA_HALF * 1.2;
    cam.near = 10;
    cam.far = 1500;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    this.scene.add(sun, sun.target);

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
      const plazaSet = facadeDoc?.sets.central_plaza;
      const footprint = plazaFootprint(
        data.buildings.filter((b) => b.lm === 'central_plaza'),
        plazaSet?.front ?? [-0.2924, 0.9563],
      );
      const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const [detail, atlas, streetRow, rowsTexture] = await Promise.all([
        footprint
          ? loadPlazaDetails(anisotropy).catch((err: unknown) => {
              console.warn('QFX detail sheet failed to load', err);
              return null;
            })
          : null,
        facadeDoc
          ? createFacadeAtlas(facadeDoc, data.buildings, anisotropy).catch((err: unknown) => {
              console.warn('facade atlas not loaded; procedural facades only', err);
              return null;
            })
          : null,
        footprint
          ? loadStreetRow(anisotropy).catch((err: unknown) => {
              console.warn('QFX row detail sheet failed to load', err);
              return null;
            })
          : null,
        loadChowkRows(anisotropy, getSurveyDynamicSigns()).catch((err: unknown) => {
          console.warn('Chowk row sheet failed to load; those lots stay procedural', err);
          return null;
        }),
      ]);
      if (this.abort.signal.aborted) {
        detail?.dispose();
        streetRow?.dispose();
        rowsTexture?.dispose();
        atlas?.texture.dispose();
        atlas?.table.dispose();
        return;
      }
      this.facadeAtlas = atlas;
      this.plazaTexture = detail;
      this.streetRowTexture = streetRow;
      this.rowsTexture = rowsTexture;
      const collider = this.collider;
      let ordinaryBuildings = data.buildings;
      if (footprint && detail) {
        const plaza = buildCentralPlaza(footprint, detail, atlas?.texture, plazaSet, collider);
        this.scene.add(plaza);
        ordinaryBuildings = data.buildings.filter((b) => b.lm !== 'central_plaza');
        if (streetRow) {
          const row = buildQfxStreetRow(ordinaryBuildings, footprint, streetRow, collider);
          this.scene.add(row.group);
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
        this.scene.add(rows.group);
        this.entrances.push(...rows.entrances);
        ordinaryBuildings = ordinaryBuildings.filter((b) => !rows.replaced.has(b.id));
      }
      for (const b of ordinaryBuildings)
        for (const rings of b.polys) for (const ring of rings) collider.addRing(ring, 0, b.h);
      this.junction = buildJunction(collider);
      this.scene.add(this.junction.group);
      this.scene.add(
        buildRoadsMesh(data.roads),
        ...buildAreas(data.areas),
        buildBuildingsMesh(ordinaryBuildings, atlas),
        buildRoofProps(ordinaryBuildings),
      );
      this.disposeObject(this.placeholder);
      for (const lm of data.landmarks) {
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
      this.labels.set(data.landmarks, this.lang);
      this.walk.setCollider(collider);
      const place = new URLSearchParams(location.search).get('place');
      if (place === 'chowk') {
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
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.junction?.update(this.timer.getElapsed());
    if (this.mode === 'walk') this.walk.update(dt);
    else {
      if (this.flight) this.stepFlight(dt);
      this.orbit.update();
    }
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera, this.mode === 'walk', this.collider);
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
    this.plazaTexture?.dispose();
    this.streetRowTexture?.dispose();
    this.rowsTexture?.dispose();
    this.facadeAtlas?.texture.dispose();
    this.facadeAtlas?.table.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
