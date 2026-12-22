import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
import { atItahariMinutes, itahariClock, itahariMinutes, sunPosition } from './celestial';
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
import { CameraBlend } from './cameraBlend';
import { FlyKeys } from './FlyKeys';
import { LandmarkLabels } from './labels';
import type { LabelLang } from './names';
import { MissingCityDataError, loadPhase0, type LandmarkRecord, type Phase0Data } from './phase0';
import { applyGroundDetail, buildGroundAO } from './groundShading';
import { GroundPin } from './pin';
import { PostFx } from './postfx';
import { FrameWatch, startTier, TIERS, type Quality } from './quality';
import { buildRoadsMesh } from './roads';
import { buildFacadeClutter, buildStreetLife } from './streetLife';
import { TOUR_STAY, TOUR_STOPS, type TourState } from './tour';
import { Traffic } from './trafficView';
import { Viewpoints } from './viewpoints';
import { WalkControls } from './WalkControls';
import { Walkers } from './walkers';

export type CameraMode = 'orbit' | 'walk' | 'ride';

export type WorldStatus =
  /** `progress` runs 0..1 over the stages of loading. */
  | { state: 'loading'; progress: number }
  | {
      state: 'ready';
      buildings: number;
      roads: number;
      measuredHeights: number;
      landmarks: LandmarkRecord[];
      map: CityMap;
      /** The page was opened at a particular view (`?cam=`, `?place=`). */
      placed: boolean;
    }
  | { state: 'missing' }
  | { state: 'error'; message: string };

/** What the map draws: the modelled city's own streets, blocks and water. */
export type CityMap = Pick<Phase0Data, 'buildings' | 'roads' | 'areas' | 'landmarks'>;

/** Where the visitor is and which way they look, for the map, compass and place name. */
export interface ViewState {
  x: number;
  z: number;
  /** Degrees clockwise from north. */
  heading: number;
  /** Camera distance from the point in view (aerial view), or 0 on the ground. */
  range: number;
  /** Nearest landmark, when close enough to say "you are here". */
  near: string | null;
}

/** A spot picked on the ground from the air. */
export interface PickedSpot {
  x: number;
  z: number;
  near: string | null;
}

export interface WorldCallbacks {
  onStatus?: (status: WorldStatus) => void;
  onPointerLock?: (locked: boolean) => void;
  onFps?: (fps: number) => void;
  /** Labelled walk zone the player is in (e.g. 'zone.clothes' for an approximate shop). */
  onZone?: (zone: string | null) => void;
  /** Itahari clock shown in the HUD: "HH:MM", minutes past midnight, following real time? */
  onClock?: (clock: { label: string; minutes: number; live: boolean; night: number }) => void;
  /** The world changed mode itself (landing, taking off, hopping on). */
  onMode?: (mode: CameraMode) => void;
  onPick?: (spot: PickedSpot | null) => void;
  onTour?: (tour: TourState | null) => void;
  /** First touch, click or key: the opening move is over. */
  onTakeover?: () => void;
}

interface Flight {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
  seconds: number;
}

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
const HOP_RANGE = 130; // metres someone on foot can point and go
const TAP_MS = 320;
const TAP_PX = 8;
// The aerial view the visit opens with, and the higher one it swoops in from.
const HOME = { position: new THREE.Vector3(190, 150, 270), target: new THREE.Vector3(6, 0, 6) };
const HOME_FROM = new THREE.Vector3(420, 330, 560);
const STREET_VIEW = 4; // shared views from below this height are on foot
/** "You are here" reaches this far from a landmark. */
const NEAR = { ground: 55, air: 90 };
const compass = (dx: number, dz: number) => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
const breathe = () =>
  new Promise<void>((resolve) => {
    // Let the page paint between the heavy steps; hidden tabs have no animation frames.
    const id = window.setTimeout(resolve, 60);
    requestAnimationFrame(() => {
      window.clearTimeout(id);
      window.setTimeout(resolve);
    });
  });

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
  private readonly blend: CameraBlend;
  private readonly keys: FlyKeys;
  private readonly pin = new GroundPin();
  private viewpoints: Viewpoints | null = null;
  private traffic: Traffic | null = null;
  private walkers: Walkers | null = null;
  private quality: Quality = 'auto';
  private readonly desktop: boolean;
  private watch: FrameWatch;
  private ready = false;
  /** Slow opening spin until the visitor takes over. */
  private idle = false;
  private tour: (TourState & { ids: TourState['id'][]; stay: number }) | null = null;
  private readonly look = { yaw: 0, pitch: 0, rest: 0 };
  private readonly rideDir = new THREE.Vector2(1, 0);
  private tap: { id: number; x: number; y: number; t: number } | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;
  private lockLater = 0;
  private timeGlide: { from: number; by: number; t: number; live: boolean } | null = null;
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
  /** Effects (postfx.ts), on the quality tiers that have them. */
  private fx: PostFx | null = null;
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
  private clockKey = '';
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
    this.desktop =
      window.matchMedia('(pointer: fine)').matches &&
      !window.matchMedia('(prefers-reduced-data: reduce)').matches;
    this.watch = this.newWatch();
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);
    this.camera.position.copy(HOME_FROM);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.47;
    this.orbit.minDistance = 15;
    this.orbit.maxDistance = 1800;
    this.orbit.dampingFactor = 0.07;
    this.orbit.screenSpacePanning = false; // pan along the ground, like a map
    this.orbit.zoomToCursor = true;
    this.orbit.target.copy(HOME.target);
    this.orbit.update();
    this.blend = new CameraBlend(this.camera);
    this.keys = new FlyKeys(this.camera, this.orbit, () => this.takeOver());

    this.walk = new WalkControls(this.camera, this.renderer.domElement);
    this.walk.onLockChange((locked) => this.callbacks.onPointerLock?.(locked));
    this.walk.onZoneChange((zone) => this.callbacks.onZone?.(zone));

    this.labels = new LandmarkLabels(container, (id) => this.flyTo(id));
    this.orbit.addEventListener('start', () => this.takeOver());
    this.scene.add(this.pin.group);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);

    void this.loadCity();
    this.buildEnvironment();
    this.applyTier();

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
   * Hold the sky at an Itahari time of day (minutes past midnight), or `null` for live.
   * `glide` runs the sun there over a couple of seconds instead of cutting to it.
   */
  setTimeOfDay(minutes: number | null, glide = false) {
    this.timelapse = false;
    this.timeGlide = null;
    this.clockSeconds = Infinity; // apply on the next frame
    const now = itahariMinutes(new Date());
    const to = minutes === null ? now : ((minutes % 1440) + 1440) % 1440;
    if (!glide || prefersReducedMotion()) {
      this.timeOverride = minutes === null ? null : to;
      return;
    }
    const from = this.timeOverride ?? now;
    const by = ((to - from + 2160) % 1440) - 720; // the short way round the clock
    this.timeOverride = from;
    this.timeGlide = { from, by, t: 0, live: minutes === null };
  }

  /** A link that reopens this view (and the held time of day, if any). */
  shareUrl() {
    const r = (n: number) => Math.round(n * 10) / 10;
    const target = this.orbit.target.clone();
    if (this.mode !== 'orbit') {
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
    this.draw();
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }

  /** Run the day forward quickly from the current hour, or stop. */
  setTimelapse(on: boolean) {
    this.timeGlide = null;
    this.timelapse = on;
    if (on && this.timeOverride === null) this.timeOverride = itahariMinutes(new Date());
    this.clockSeconds = Infinity;
  }

  // ------------------------------------------------------------------------ getting around

  /** Go to a landmark: circle it from the air, or stand in the street looking at it. */
  flyTo(id: string) {
    const lm = this.landmarks.get(id);
    if (!lm) return;
    this.endTour();
    this.clearPick();
    if (this.mode === 'orbit') this.flyToLandmark(lm);
    else this.visit(lm);
  }

  private flyToLandmark(lm: LandmarkRecord) {
    this.takeOver();
    const plaza = lm.id === 'central_plaza' ? this.plazaView : null;
    if (plaza) {
      this.startFlight(plaza.orbit, plaza.target);
      return;
    }
    // Keep the current viewing direction, at a distance that fits the landmark.
    const target = new THREE.Vector3(lm.x, Math.min(8, lm.top * 0.3), lm.z);
    const dir = this.camera.position.clone().sub(this.orbit.target).setY(0);
    if (dir.lengthSq() < 1) dir.set(1, 0, 1);
    dir.normalize();
    const dist = Math.max(62, lm.top * 3.2);
    this.startFlight(
      target
        .clone()
        .addScaledVector(dir, dist)
        .setY(Math.max(42, dist * 0.66)),
      target,
    );
  }

  /** Stand on the street with a clear view of a landmark. */
  private visit(lm: LandmarkRecord) {
    const plaza = lm.id === 'central_plaza' ? this.plazaView : null;
    if (plaza) {
      this.enterWalk(plaza.street.x, plaza.street.z, plaza.target, plaza.target.y);
      return;
    }
    const spot = this.viewpoints?.facing(lm) ?? { x: lm.x, z: lm.z + 25 };
    this.enterWalk(spot.x, spot.z, lm, Math.max(1.7, lm.top * 0.35));
  }

  private startFlight(toPos: THREE.Vector3, toTarget: THREE.Vector3, seconds?: number) {
    if (prefersReducedMotion()) {
      this.orbit.target.copy(toTarget);
      this.camera.position.copy(toPos);
      return;
    }
    const far = this.orbit.target.distanceTo(toTarget) + this.camera.position.distanceTo(toPos);
    this.flight = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.orbit.target.clone(),
      toPos: toPos.clone(),
      toTarget: toTarget.clone(),
      t: 0,
      seconds: seconds ?? THREE.MathUtils.clamp(0.9 + far / 420, 1.1, 2.8),
    };
  }

  /** Back to the opening view over the chowk. */
  goHome() {
    this.endTour();
    this.clearPick();
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.blend.stop();
    this.startFlight(HOME.position, HOME.target);
  }

  /** Come down to the street at (x, z). A spot inside a building becomes the street outside. */
  landAt(x: number, z: number) {
    this.endTour();
    this.clearPick();
    const forward = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    // Look down the street, whichever way is closer to how the visitor was looking.
    const way = this.viewpoints?.along(x, z, forward) ?? forward;
    let towards = { x: x + way.x * 20, z: z + way.z * 20 };
    let height = 1.7;
    if (this.collider.insideSolid(x, z)) {
      const street = this.viewpoints?.nearest(x, z);
      if (street) {
        towards = { x, z };
        height = 4;
        ({ x, z } = street);
      }
    }
    this.enterWalk(x, z, towards, height);
  }

  /** Go to a spot on the map in whichever way the visitor is travelling. */
  travel(x: number, z: number) {
    if (this.mode !== 'orbit') {
      this.landAt(x, z);
      return;
    }
    this.endTour();
    this.clearPick();
    this.takeOver();
    const target = new THREE.Vector3(x, 0, z);
    const arm = this.camera.position.clone().sub(this.orbit.target);
    arm.setLength(THREE.MathUtils.clamp(arm.length(), 90, 260));
    if (arm.y < 40) arm.y = 40;
    this.startFlight(target.clone().add(arm), target);
  }

  private enterWalk(x: number, z: number, towards: { x: number; z: number }, lookHeight?: number) {
    const from = this.camera.position.clone();
    this.leaveView();
    this.switchMode('walk');
    this.walk.enable(x, z, new THREE.Vector3(towards.x, 0, towards.z), lookHeight);
    const far = from.distanceTo(this.camera.position);
    this.moveIn(THREE.MathUtils.clamp(0.9 + far / 260, 1, 2.6));
  }

  /** Remember the view on screen; place the camera anywhere, then `moveIn` glides there. */
  private leaveView() {
    this.takeOver();
    this.blend.capture();
  }

  private moveIn(seconds: number) {
    if (!prefersReducedMotion()) this.blend.start(seconds);
  }

  /** Switch the controls and tell the UI, without moving the camera. */
  private switchMode(mode: CameraMode) {
    if (mode === this.mode) return;
    if (this.mode === 'ride') this.traffic?.leave();
    this.mode = mode;
    this.flight = null;
    this.orbit.enabled = mode === 'orbit';
    this.keys.enabled = mode === 'orbit';
    if (mode !== 'walk') this.walk.disable();
    this.clearPick();
    this.watch.reset();
    this.callbacks.onMode?.(mode);
  }

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    if (mode !== 'orbit') this.endTour();
    if (mode === 'walk') {
      // Stand where the view was: under the point in view from the air, beside the tempo.
      const { x, z } = this.mode === 'ride' ? this.camera.position : this.orbit.target;
      const near = this.nearest(x, z, 22);
      const plaza = this.plazaView;
      if (this.mode === 'orbit' && plaza && this.orbit.target.distanceTo(this.rowTarget) < 1)
        this.enterWalk(plaza.street.x, plaza.street.z, this.rowTarget, this.rowTarget.y);
      else if (this.mode === 'orbit' && (near === 'chowk' || !this.ready))
        this.enterWalk(WALK_START.x, WALK_START.z, { x: 0, z: 0 });
      else if (this.mode === 'orbit' && near) this.visit(this.landmarks.get(near)!);
      else this.landAt(x, z);
    } else if (mode === 'ride') {
      if (!this.traffic?.board(this.timer.getElapsed())) return;
      this.leaveView();
      this.switchMode('ride');
      this.moveIn(2.2);
      Object.assign(this.look, { yaw: 0, pitch: 0, rest: 0 });
      const ride = this.traffic.ride()!;
      this.rideDir.set(ride.dx, ride.dz);
    } else {
      // Rise up behind where we were standing.
      const forward = this.camera.getWorldDirection(new THREE.Vector3());
      forward.setY(0).normalize();
      this.leaveView();
      const here = this.camera.position.clone().setY(0);
      this.switchMode('orbit');
      this.orbit.target.copy(here).addScaledVector(forward, 25);
      this.camera.position.copy(here).addScaledVector(forward, -95).setY(82);
      this.orbit.update();
      this.moveIn(1.9);
    }
  }

  /** The visitor touched something: stop any automatic camera move. */
  private takeOver() {
    this.flight = null;
    if (this.idle) {
      this.idle = false;
      this.callbacks.onTakeover?.();
    }
    if (this.tour?.playing) {
      this.tour.playing = false;
      this.reportTour();
    }
  }

  /** On-screen buttons: turn the view (radians) and move closer (< 1) or further. */
  nudge(turn: number, scale: number) {
    if (this.mode !== 'orbit') return;
    this.takeOver();
    this.keys.ease(turn, scale);
  }

  /** Itahari minutes at which the sun stands low in the east and west today, and at noon. */
  sunTimes() {
    const today = new Date();
    const low = (from: number, by: number) => {
      let m = from;
      while (m > 0 && m < 1440 && sunPosition(atItahariMinutes(today, m)).altitude > 4) m += by;
      return m;
    };
    return { sunrise: low(720, -3), noon: 720, sunset: low(720, 3), night: 20 * 60 };
  }

  /** Turn until north is up the screen. */
  faceNorth() {
    const h = THREE.MathUtils.degToRad(this.view().heading);
    this.nudge(h > Math.PI ? h - Math.PI * 2 : h, 1);
  }

  /** The on-screen stick and buttons of the street view. */
  stick(forward: number, right: number, run: boolean) {
    this.walk.setStick(forward, right, run);
  }

  jump() {
    this.walk.jump();
  }

  private nearest(x: number, z: number, within: number) {
    let best: string | null = null;
    let d = within;
    for (const lm of this.landmarks.values()) {
      // A junction is wide open: you are "at" it well before its middle.
      const e = Math.hypot(lm.x - x, lm.z - z) - (lm.kind === 'junction' ? 25 : 0);
      if (e < d) {
        d = e;
        best = lm.id;
      }
    }
    return best;
  }

  view(): ViewState {
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const air = this.mode === 'orbit';
    const { x, z } = air ? this.orbit.target : this.camera.position;
    return {
      x,
      z,
      heading: compass(dir.x, dir.z),
      range: air ? this.camera.position.distanceTo(this.orbit.target) : 0,
      near: this.nearest(x, z, air ? NEAR.air : NEAR.ground),
    };
  }

  /** Moving vehicles, for the map. */
  *vehicles() {
    if (this.traffic) yield* this.traffic.positions();
  }

  // ------------------------------------------------------------------------ pointing at things

  /** The first ground or wall under a screen point: marched through the collision world. */
  private pickGround(clientX: number, clientY: number, range = 1500) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const dir = new THREE.Vector3(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
      0.5,
    )
      .unproject(this.camera)
      .sub(this.camera.position)
      .normalize();
    const p = this.camera.position.clone();
    const step = 0.7;
    if (dir.y > -0.01 && p.y > 60) return null;
    for (let t = 0; t < range; t += step) {
      p.addScaledVector(dir, step);
      if (p.y <= 0.05) return { x: p.x, z: p.z, wall: false };
      if (p.y < 45 && this.collider.insideSolid(p.x, p.z, p.y))
        return { x: p.x, z: p.z, wall: true };
    }
    return null;
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary) {
      this.tap = null; // a second finger means pinch, not tap
      return;
    }
    this.tap = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    window.clearTimeout(this.lockLater);
    if (this.idle) this.takeOver();
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.mode !== 'ride' || !(e.buttons & 1) || !this.tap) return;
    // Look around from the tempo; it swings back to the road after a moment.
    this.look.yaw += e.movementX * 0.005;
    this.look.pitch = THREE.MathUtils.clamp(this.look.pitch + e.movementY * 0.003, -0.5, 0.35);
    this.look.rest = 2.5;
  };

  private onPointerUp = (e: PointerEvent) => {
    const down = this.tap;
    this.tap = null;
    const now = e.timeStamp; // when it happened, however long the frame before it took
    if (!down || down.id !== e.pointerId || !this.ready || e.type === 'pointercancel') return;
    if (now - down.t > 450 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_PX) return;
    const last = this.lastTap;
    const double =
      !!last && now - last.t < TAP_MS && Math.hypot(last.x - down.x, last.y - down.y) < 28;
    this.lastTap = double ? null : { x: down.x, y: down.y, t: now };
    if (this.mode === 'orbit') {
      const hit = this.pickGround(down.x, down.y);
      if (!hit) this.clearPick();
      else if (double) this.landAt(hit.x, hit.z);
      else this.pick(hit.x, hit.z);
    } else if (this.mode === 'walk') {
      if (double) this.hopTo(down.x, down.y);
      // A second click may follow: then it is "go there", not "hold the mouse".
      else if (e.pointerType === 'mouse')
        this.lockLater = window.setTimeout(() => this.walk.lock(), TAP_MS);
    }
  };

  /** Mark a spot on the ground and offer to go there. */
  private pick(x: number, z: number) {
    this.pin.show(x, z);
    this.callbacks.onPick?.({ x, z, near: this.nearest(x, z, 45) });
  }

  clearPick() {
    if (!this.pin.group.visible) return;
    this.pin.hide();
    this.callbacks.onPick?.(null);
  }

  /** On foot: go to the spot pointed at. */
  private hopTo(clientX: number, clientY: number) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const hit = this.walk.isLocked
      ? this.pickGround(box.left + box.width / 2, box.top + box.height / 2, HOP_RANGE)
      : this.pickGround(clientX, clientY, HOP_RANGE);
    if (!hit) return;
    const from = this.camera.position;
    const away = Math.hypot(hit.x - from.x, hit.z - from.z);
    // Stop short of a wall instead of in it.
    const k = hit.wall ? Math.max(0, away - 1.6) / (away || 1) : 1;
    const x = from.x + (hit.x - from.x) * k;
    const z = from.z + (hit.z - from.z) * k;
    this.leaveView();
    this.walk.hop(x, z);
    this.moveIn(THREE.MathUtils.clamp(0.35 + away / 45, 0.5, 2.2));
  }

  // ------------------------------------------------------------------------ guided tour

  startTour() {
    const ids = TOUR_STOPS.filter((id) => this.landmarks.has(id));
    if (!ids.length) return;
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.clearPick();
    this.takeOver();
    this.tour = { ids, id: ids[0]!, index: 0, total: ids.length, playing: true, stay: 0 };
    this.goToStop(0);
  }

  /** Move `by` stops forward or back; past the last one the tour ends. */
  tourStep(by: number) {
    if (!this.tour) return;
    const next = this.tour.index + by;
    if (next >= this.tour.total) {
      this.endTour();
      this.startFlight(HOME.position, HOME.target);
      return;
    }
    this.goToStop(Math.max(0, next));
  }

  tourPlay(playing: boolean) {
    if (!this.tour) return;
    this.tour.playing = playing;
    this.reportTour();
  }

  private goToStop(index: number) {
    const tour = this.tour!;
    tour.playing = false; // so that taking the camera does not count as an interruption
    tour.index = index;
    tour.id = tour.ids[index]!;
    tour.stay = 0;
    this.blend.stop();
    this.flyToLandmark(this.landmarks.get(tour.id)!);
    if (this.flight) this.flight.seconds = Math.max(2.4, this.flight.seconds);
    tour.playing = true;
    this.labels.setActive(tour.id);
    this.reportTour();
  }

  endTour() {
    if (!this.tour) return;
    this.tour = null;
    this.labels.setActive(null);
    this.callbacks.onTour?.(null);
  }

  private reportTour() {
    const t = this.tour;
    if (t)
      this.callbacks.onTour?.({ id: t.id, index: t.index, total: t.total, playing: t.playing });
  }

  // ------------------------------------------------------------------------ picture quality

  setQuality(quality: Quality) {
    if (quality === this.quality) return;
    this.quality = quality;
    this.watch = this.newWatch();
    this.applyTier();
  }

  private newWatch() {
    const start = startTier(this.quality, this.desktop);
    return new FrameWatch(start, this.desktop ? 0 : start);
  }

  private applyTier() {
    const tier = TIERS[this.watch.tier]!;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier.ratio));
    this.fx?.dispose();
    const { clientWidth: w, clientHeight: h } = this.container;
    this.fx = tier.samples
      ? new PostFx(this.renderer, this.scene, this.camera, tier, Math.max(1, w), Math.max(1, h))
      : null;
    const { shadow } = this.sun;
    if (shadow.mapSize.x !== tier.shadowMap) {
      shadow.mapSize.set(tier.shadowMap, tier.shadowMap);
      shadow.map?.dispose();
      shadow.map = null;
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.resize();
  }

  /** Clean picture: hide the name tags along with the rest of the interface. */
  setLabels(on: boolean) {
    this.labels.setVisible(on);
  }

  private draw() {
    if (this.fx) this.fx.render();
    else this.renderer.render(this.scene, this.camera);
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
    const progress = async (p: number) => {
      this.callbacks.onStatus?.({ state: 'loading', progress: p });
      await breathe();
      return this.abort.signal.aborted;
    };
    this.callbacks.onStatus?.({ state: 'loading', progress: 0.08 });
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
      if (await progress(0.4)) return;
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
      if (await progress(0.58)) return;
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
      if (await progress(0.7)) return;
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
      if (await progress(0.8)) return;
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
      if (await progress(0.92)) return;
      this.disposeObject(this.placeholder);
      // Street clutter and life round the chowk (instanced; see streetLife.ts).
      const chowk = data.landmarks.find((lm) => lm.monument === 'itahari_chowk');
      const centre = chowk ? { x: chowk.x, z: chowk.z } : { x: 0, z: 0 };
      // Inside ~165 m the photo-survey kits own the street furniture and shop signs.
      const life = buildStreetLife(
        townRoads,
        data.buildings,
        centre,
        2024,
        SURVEY_RADIUS,
        this.rowsController?.turnLane,
        Traffic.lanes(data.roads),
      );
      this.traffic = Traffic.create(data.roads);
      if (this.traffic) {
        this.walkers = new Walkers(life.strolls);
        this.scene.add(this.traffic.group, this.walkers.group);
      }
      this.scene.add(
        life.group,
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
      this.labels.set(data.landmarks, this.lang);
      this.walk.setCollider(collider);
      this.viewpoints = new Viewpoints(townRoads, collider);
      const params = new URLSearchParams(location.search);
      const place = params.get('place');
      // Photo-comparison poses are a development tool (script/compare_pose.py).
      const pose = import.meta.env.DEV ? params.get('pose') : null;
      // `?time=18:30`: open at that Itahari time of day instead of the live clock.
      const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(params.get('time') ?? '');
      if (time) this.setTimeOfDay(Number(time[1]) * 60 + Number(time[2]));
      const cam = parseCam(params.get('cam'));
      if (cam && cam.position.y < STREET_VIEW) {
        // Shared from the street: stand there.
        this.switchMode('walk');
        this.walk.enable(cam.position.x, cam.position.z, cam.target, cam.target.y);
      } else if (cam) {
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
      const placed = !!cam || !!pose || !!place;
      if (!placed) {
        if (prefersReducedMotion()) this.camera.position.copy(HOME.position);
        else {
          this.startFlight(HOME.position, HOME.target, 4.5);
          this.idle = true;
        }
        this.orbit.update();
      }
      // Draw once behind the loading screen, so shaders are compiled before it lifts.
      this.ready = true;
      this.frame(performance.now());
      if (await progress(1)) return;
      this.watch.reset();
      this.callbacks.onStatus?.({
        state: 'ready',
        map: data,
        placed,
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
    if (!this.ready) return; // the loading screen is still up
    this.windTime.value = elapsed;
    this.swifts.update(elapsed, NIGHT.value);
    this.junction?.update(elapsed);
    const onFoot = this.mode === 'walk' && !this.blend.active ? this.camera.position : null;
    this.traffic?.update(dt, elapsed, NIGHT.value, onFoot);
    this.walkers?.update(dt, elapsed);
    this.blend.restore();
    if (this.posed) {
      // Hold the photo pose: no walking, no orbit damping.
    } else if (this.mode === 'walk') this.walk.update(dt);
    else if (this.mode === 'ride') this.updateRide(dt, elapsed);
    else {
      if (this.flight) this.stepFlight(dt);
      else if (this.tour?.playing) {
        this.keys.nudge(0.1 * dt, 1);
        this.tour.stay += dt;
        if (this.tour.stay > TOUR_STAY) this.tourStep(1);
      } else if (this.idle) this.keys.nudge(0.035 * dt, 1);
      this.keys.update(dt);
      this.orbit.update();
    }
    this.blend.apply(dt);
    this.pin.update(this.camera, elapsed);
    this.rowsController?.update(elapsed, this.camera.position);
    const tier = TIERS[this.watch.tier]!;
    const street = this.mode !== 'orbit' && !this.blend.active;
    for (const block of this.buildingBlocks) {
      block.visible =
        !street ||
        block.geometry.boundingBox!.distanceToPoint(this.camera.position) < tier.walkBuildings;
    }
    const fog = this.scene.fog as THREE.Fog;
    const [near, far] = street ? tier.walkFog : [250, 2400];
    const ease = 1 - Math.exp(-3 * dt);
    fog.near += (near - fog.near) * ease;
    fog.far += (far - fog.far) * ease;
    this.updateClock(frameSeconds);
    this.mountains.update(this.camera);
    this.updateSun();
    this.fx?.update(NIGHT.value, this.mode === 'orbit');
    this.draw();
    this.labels.render(this.camera, this.mode !== 'orbit', this.collider);
    if (this.quality === 'auto' && document.visibilityState === 'visible') {
      if (this.watch.frame(frameSeconds) !== null) this.applyTier();
    }
  }

  /** Follow the tempo from just behind and above its canopy. */
  private updateRide(dt: number, time: number) {
    if (this.traffic?.rideOver()) {
      // Out of town: cut to another tempo coming in.
      this.traffic.board(time);
      const next = this.traffic.ride();
      if (next) this.rideDir.set(next.dx, next.dz);
      this.renderer.domElement.animate([{ filter: 'brightness(0)' }, { filter: 'brightness(1)' }], {
        duration: 900,
        easing: 'ease-out',
      });
    }
    const at = this.traffic?.ride();
    if (!at) return;
    const k = 1 - Math.exp(-3.2 * dt);
    this.rideDir.x += (at.dx - this.rideDir.x) * k;
    this.rideDir.y += (at.dz - this.rideDir.y) * k;
    this.rideDir.normalize();
    this.look.rest = Math.max(0, this.look.rest - dt);
    if (this.look.rest === 0 && !this.tap) {
      this.look.yaw *= Math.exp(-2 * dt);
      this.look.pitch *= Math.exp(-2 * dt);
    }
    const a = Math.atan2(this.rideDir.y, this.rideDir.x) - this.look.yaw;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    this.camera.position.set(at.x - dx * 5.6, 3.1 + this.look.pitch * 5, at.z - dz * 5.6);
    this.camera.lookAt(at.x + dx * 9, 1.75, at.z + dz * 9);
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
    this.blend.stop();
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
    const street = this.mode !== 'orbit';
    if (street) this.focus.copy(this.camera.position).setY(0);
    else this.focus.copy(this.orbit.target).setY(0);
    const dist = this.camera.position.distanceTo(this.orbit.target);
    const want = street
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
    if (this.timeGlide) {
      const g = this.timeGlide;
      g.t = Math.min(1, g.t + seconds / 2.2);
      const k = g.t * g.t * (3 - 2 * g.t);
      this.timeOverride = (((g.from + g.by * k) % 1440) + 1440) % 1440;
      this.clockSeconds = Infinity;
      if (g.t >= 1) {
        this.timeGlide = null;
        if (g.live) this.timeOverride = null;
      }
    }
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
    const key = `${label}${this.timeOverride === null}`;
    if (key !== this.clockKey || this.timelapse) {
      this.clockKey = key;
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
    f.t = Math.min(1, f.t + dt / f.seconds);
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
    this.fx?.setSize(w, h);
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
    this.keys.dispose();
    this.walk.dispose();
    this.pin.dispose();
    this.traffic?.dispose();
    const dom = this.renderer.domElement;
    window.clearTimeout(this.lockLater);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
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
    this.fx?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
