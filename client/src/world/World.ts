import { orbitParent } from '../orbit';
import { asset } from '../kit/asset';
import { standStill } from '../kit/still';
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
import { buildLeftLanes } from '../kit/leftLanes';
import { buildMarket } from '../kit/market';
import { buildFringe } from './fringe';
import { palmPicture } from '../kit/palms';
import { buildTrees, leafPicture, TownTrees, treeSpots, type TreeSpot } from '../kit/trees';
import { buildSky, HORIZON, setSkyTime, SKY_MIST } from './sky';
import { atItahariMinutes, itahariClock, itahariMinutes, sunPosition } from './celestial';
import { daylightAt, NIGHT, type Daylight } from './daylight';
import { Mountains } from './mountains';
import { North } from './north';
import { FLAT, loadRegion } from './region';
import { buildSwifts } from './swifts';
import { NightLights } from './nightLights';
import { buildAreas, WATER_LEVEL } from './areas';
import { Khola } from './khola';
import { mainPond, Pokhari } from './pokhari';
import { cityDistance, clipPolyline, coreDistance, compounds, holdInTown, inTown, trimToCity } from './cityBounds'; // prettier-ignore
import { AIR } from './atmosphere';
import { castTown } from './cast';
import { CollisionWorld, pointInPolygon } from './collision';
import { nearFirst } from './drawOrder';
import { loadExtras } from './extras';
import { Festivals, FESTIVAL_TIME, FESTIVALS, type Festival } from './festivals';
import { Film, FILM_DAY, shots, type ShotId } from './film';
import { layerFixes, loadColours, loadFixes, type Fixes } from './fixes';
import { Growth } from './growth';
import { FIRST_YEAR, LAST_YEAR } from './growthYears';
import { Houses } from './houses';
import { buildLaneRoads, laneMaterial, unpaved } from './laneRoads';
import { loadPlaces } from './places';
import { Animals, loadAnimals } from './animals';
import { loadGreen, type Green } from './green';
import { buildStreams } from './streams';
import { Clutter, floorOf, loadProps, strew } from './clutter';
import { hangNames, Streetside } from './streetside';
import { Nameboards } from '../kit/nameboards';
import { buildGrounds } from '../kit/grounds';
import { cullFar } from '../kit/split';
import { plantGardens } from './gardens';
import { buildTownGround } from './townGround';
import { buildLand, buildOutskirts } from './outskirts';
import { TownIndex } from './townIndex';
import { BikeRide } from './bikeRide';
import { loadPeople } from '../kit/people';
import { ParkedVehicles, type Parked } from './parkedVehicles';
import { CameraBlend } from './cameraBlend';
import { FlyKeys } from './FlyKeys';
import { LandmarkLabels } from './labels';
import type { LabelLang } from './names';
import { shadowsFrom, softenShadowEdge } from './shadowEdge';
import { MissingCityDataError, loadPhase0, type LandmarkRecord, type Phase0Data } from './phase0';
import { BounceLight, SUN } from './bounce';
import { MovingShadows } from './movingShadows';
import { dressSurfaces, loadSurfaces } from './surfaces';
import { buildRoadMap, roadLines } from './roadMap';
import { applyGroundDetail, buildGroundAO } from './groundShading';
import { GroundPin } from './pin';
import { Pins, type Pin } from './pins';
import { pulse } from './rhythm';
import { PostFx } from './postfx';
import { readGpu, type Gpu } from './gpu';
import { Pace } from './pace';
import { FrameWatch, pixelRatio, startTier, TIERS, type Quality } from './quality';
import { buildRoadsMesh } from './roads';
import { buildFacadeClutter, buildStreetLife } from './streetLife';
import { TOUR_STAY, TOUR_STOPS, type TourState } from './tour';
import { Traffic } from './trafficView';
import { Viewpoints } from './viewpoints';
import { WalkControls } from './WalkControls';
import { CitySound } from './sound';
import { Townsfolk } from './townsfolk';
import { WEATHERS, WeatherShow, type Weather } from './weather';

export type CameraMode = 'orbit' | 'walk' | 'bike' | 'ride';

type LoadingStage = 'loading' | 'streets' | 'life' | 'light';
export type WorldStatus =
  /** `progress` runs 0..1 over the stages of loading. */
  | { state: 'loading'; stage: LoadingStage; progress: number }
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
  /** In town, where you can stand; the country round it is only a view. */
  town: boolean;
  /** An ordinary building stands here that people can describe (see fixes.ts). */
  building: string | null;
}

export interface FilmState {
  id: ShotId;
  index: number;
  total: number;
  playing: boolean;
}

export interface YearsState {
  year: number;
  playing: boolean;
  /** New buildings and added floors since the first year, up to this one. */
  built: number;
  raised: number;
}

export interface WorldCallbacks {
  onStatus?: (status: WorldStatus) => void;
  onPointerLock?: (locked: boolean) => void;
  onFps?: (fps: number) => void;
  /** It ran too slowly, so the picture quality is now this. */
  onQuality?: (quality: Quality) => void;
  /** Labelled walk zone the player is in (e.g. 'zone.clothes' for an approximate shop). */
  onZone?: (zone: string | null) => void;
  /** Itahari clock shown in the HUD: "HH:MM", minutes past midnight, following real time? */
  onClock?: (clock: { label: string; minutes: number; live: boolean; night: number }) => void;
  /** The world changed mode itself (landing, taking off, hopping on). */
  onMode?: (mode: CameraMode) => void;
  onPick?: (spot: PickedSpot | null) => void;
  onTour?: (tour: TourState | null) => void;
  onFilm?: (film: FilmState | null) => void;
  onYears?: (years: YearsState | null) => void;
  /** A story or photo standing in the city was chosen. */
  onPin?: (id: string) => void;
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

// From the air the haze only takes the far fields; the higher you rise, the further you see.
const airFog = (height: number) => [900 + height, 25000 + height * 11] as const;
const NEAR_PLANE = 0.3;
/** What lets a page make sound, on computers and on phones. */
const WAKES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;
/** From the air over Dharan or the hills, Walk and Bike start at the chowk again. */
const FAR_AWAY = 1.4;
const HOLD = 4; // metres the point in view sits below the hillside
/** Milliseconds a frame may spend on dressing the blocks one comes near. */
const BUILD_MS = 2.5;

// Golden hour (owner's reference captures: late afternoon, sun low in the west): the sun
// sits ~14° up, west-south-west, so a 37 m tower throws a ~150 m shadow. Used for
// `?pose=` comparisons; otherwise the sun and moon follow the real clock in Itahari.
const SUN_DIR = new THREE.Vector3(-0.94, 0.25, 0.34).normalize();
// Re-render shadows and the sky reflections once the light has turned this far (radians).
const SHADOW_TURN = 0.004;
const ENV_TURN = 0.035;
// Time-lapse: Itahari minutes per real second.
const SUN_DISTANCE = 900;
const SHADOW_MAP = 2048;
// Nearer than this (m) no vehicle comes or goes before the visitor's eyes.
const NOTICED = 190;
/** Moving about, the shadows are drawn again each time the view has gone this part of their reach. */
const SHADOW_STEPS = 16;
// The shadow frustum follows the view: tight near the street, wider from the air.
const SHADOW_SPANS = [120, 260, 560];
// Radius (m) round the chowk where the photo-survey kits model the street furniture.
const SURVEY_RADIUS = 305;
// Walks from the chowk start on the Koshi Highway, 70 m south, looking north at it.
const WALK_START = new THREE.Vector3(4, 0, 70);
/** On the south road, with the chowk and the hills ahead. */
const BIKE_START = new THREE.Vector3(12, 0, 150);
const FOV = 55;
const HOP_RANGE = 130; // metres someone on foot can point and go
const TAP_MS = 320;
const TAP_PX = 8;
// The aerial view the visit opens with, and the higher one it swoops in from.
// Low enough that the hills and the snow behind them stand over the roofs.
const HOME = { position: new THREE.Vector3(132, 116, 296), target: new THREE.Vector3(2, 22, -8) };
const HOME_FROM = new THREE.Vector3(300, 420, 760);
const STREET_VIEW = 4; // shared views from below this height are on foot
/** "You are here" reaches this far from a landmark. */
const NEAR = { ground: 55, air: 90 };
const compass = (dx: number, dz: number) => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
// Reserve the last part of the bar for nearby blocks and shader compilation.
const FIRST_VIEW = 0.74;
const LIGHTING = 0.86;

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
    position: new THREE.Vector3(
      c(n[0]!, -25000, 25000),
      c(n[1]!, 1.5, 13000),
      c(n[2]!, -40000, 14000),
    ),
    target: new THREE.Vector3(c(n[3]!, -25000, 25000), c(n[4]!, 0, 3000), c(n[5]!, -40000, 14000)),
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
  private folk: Townsfolk | null = null;
  private market: THREE.Group | null = null;
  private houses: Houses | null = null;
  private trees: TownTrees | null = null;
  private streetside: Streetside | null = null;
  private clutter: Clutter | null = null;
  private streams: THREE.Group | null = null;
  /** Seconds since something was built that has no shadow yet. */
  private unshaded = 0;
  private animals: Animals | null = null;
  private green: Green | null = null;
  private festivals: Festivals | null = null;
  private readonly weather = new WeatherShow();
  private readonly sound = new CitySound(false);
  private readonly pins: Pins;
  private listen = 0;
  private film: Film | null = null;
  /** Black cloth over the picture between shots of the film. */
  private readonly curtain = document.createElement('div');
  /** The last picture of a shot, melting away over the next one. */
  private readonly still = document.createElement('canvas');
  /** Film stock: extra pixels for as long as the machine keeps up. */
  private fineFilm = true;
  /** What the time, weather and festival were before the film or the years view. */
  private before: { time: number | null; weather: Weather; festival: Festival | null } | null =
    null;
  private makeGrowth: (() => Growth) | null = null;
  private growth: Growth | null = null;
  private years: { year: number; playing: boolean; hidden: THREE.Object3D[] } | null = null;
  /** Ground, roads, water and the country round the town: stays for the years view. */
  private readonly landscape = new Set<THREE.Object3D>();
  private quality: Quality = 'medium';
  /** The visitor's own choice stays; the city's may go down where it is too much. */
  private adapts = true;
  private readonly pace = new Pace();
  /** What draws the city, where the browser tells. */
  readonly gpu: Gpu | null;
  private readonly desktop: boolean;
  private watch: FrameWatch;
  private ready = false;
  private readonly orbitHost = orbitParent(
    window.parent !== window,
    location.search,
    document.referrer,
  );
  private awaitingOrbit = false;
  private arrivalComplete: (() => void) | null = null;
  private orbitExitSent = false;

  /** Only an embedded, operator-controlled zoom may fly out of the city. */
  private watchRange() {
    const host = this.orbitHost;
    if (!host) return;
    // Labels and photo pins are accessible buttons in a layer above the canvas.
    // Keep their clicks, but let the same camera handle wheel/trackpad zoom.
    const canvas = this.renderer.domElement;
    this.container.addEventListener(
      'wheel',
      (event) => {
        if (event.target === canvas || !this.orbit.enabled || this.awaitingOrbit) return;
        event.preventDefault();
        canvas.dispatchEvent(new WheelEvent('wheel', event));
      },
      { passive: false, signal: this.abort.signal },
    );
    // A single touch still taps the label. If a second finger arrives,
    // transfer any label contacts to OrbitControls for the pinch.
    this.container.style.touchAction = 'none';
    let first: PointerEvent | null = null;
    this.container.addEventListener(
      'pointerdown',
      (event) => {
        if (
          !event.isTrusted ||
          event.pointerType !== 'touch' ||
          !this.orbit.enabled ||
          this.awaitingOrbit
        )
          return;
        if (event.isPrimary) {
          first = event.target === canvas ? null : event;
          return;
        }
        for (const point of [first, event]) {
          if (!point || point.target === canvas) continue;
          canvas.setPointerCapture(point.pointerId);
          canvas.dispatchEvent(new PointerEvent('pointerdown', point));
        }
        first = null;
      },
      { capture: true, signal: this.abort.signal },
    );
    let last = this.orbit.getDistance();
    this.orbit.addEventListener('change', () => {
      const range = this.orbit.getDistance();
      const outward = range > last + 0.01;
      last = range;
      if (
        !outward ||
        range < 10500 ||
        !this.ready ||
        this.awaitingOrbit ||
        this.orbitExitSent ||
        this.mode !== 'orbit' ||
        this.flight ||
        this.film ||
        this.years ||
        this.tour?.playing ||
        this.blend.active
      )
        return;
      this.orbitExitSent = true;
      window.parent.postMessage('itahari:leave', host);
    });
  }

  arriveFromSpace(done: () => void) {
    this.parkForOrbit(false);
    this.endFilm();
    this.endYears();
    this.endTour();
    this.clearPick();
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.blend.stop();
    this.camera.position.set(0, 2200, 450);
    this.orbit.target.set(0, 0, 0);
    this.orbit.update();
    this.orbitExitSent = false;
    this.watch.reset();
    this.startFlight(HOME.position, HOME.target, 5.2);
    this.opening = true;
    this.arrivalComplete = done;
  }

  /** Keep the first frame while Orbit is still approaching Earth. */
  parkForOrbit(parked: boolean) {
    this.awaitingOrbit = parked;
    if (parked) this.arrivalComplete = null;
  }
  /** The flight that opens the city, down to HOME. */
  private opening = false;
  /** Slow opening spin until the visitor takes over. */
  private idle = false;
  private tour: (TourState & { ids: TourState['id'][]; stay: number }) | null = null;
  private readonly look = { yaw: 0, pitch: 0, rest: 0 };
  private readonly rideDir = new THREE.Vector2(1, 0);
  private bike: BikeRide | null = null;
  private bounce: BounceLight | null = null;
  private movers: MovingShadows | null = null;
  private readonly bounceDir = new THREE.Vector3();
  private bounceSun = -1;
  private settleLight = false;
  private roadMap: THREE.Texture | null = null;
  private surfaces: { dispose: () => void } | null = null;
  private parked: ParkedVehicles | null = null;
  private town: TownIndex | null = null;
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
  private north: North | null = null;
  private khola: Khola | null = null;
  private fringe: ReturnType<typeof buildFringe> | null = null;
  private pokhari: Pokhari | null = null;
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
  private envVeil = 0;
  private daylight: Daylight | null = null;
  /** Fixed Itahari time of day (minutes past midnight), or null to follow the real clock. */
  private timeOverride: number | null = null;
  private clockSeconds = Infinity;
  private clockKey = '';
  private weekday = 0;
  private shadowSpan = 0;
  private readonly focus = new THREE.Vector3();
  private rowsTexture: THREE.Texture | null = null;
  private aitabareTexture: THREE.Texture | null = null;
  private bazaarTexture: THREE.Texture | null = null;
  private rowsController: ReturnType<typeof buildChowkRows> | null = null;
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
    this.gpu = readGpu(this.renderer.getContext());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Asking a shader for its errors makes the browser wait for it.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setOpaqueSort(nearFirst as (a: THREE.RenderItem, b: THREE.RenderItem) => number);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, NEAR_PLANE, 90000);
    this.camera.position.copy(HOME_FROM);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.maxPolarAngle = Math.PI * 0.47;
    this.orbit.minDistance = 15;
    this.orbit.maxDistance = 13000;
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
    this.pins = new Pins(container, (id) => this.callbacks.onPin?.(id));
    this.curtain.className = 'curtain';
    this.still.className = 'still';
    container.append(this.still, this.curtain);
    // A finger only counts for the browser once it is lifted.
    for (const e of WAKES) window.addEventListener(e, this.wakeSound, true);
    this.orbit.addEventListener('start', () => this.takeOver());
    this.watchRange();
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
    if (this.weather.kind !== 'clear') url.searchParams.set('weather', this.weather.kind);
    if (this.festivals?.now) url.searchParams.set('festival', this.festivals.now);
    return url.toString();
  }

  // ------------------------------------------------------------------------ weather, festivals

  setWeather(kind: Weather, settle = false) {
    this.weather.set(kind, settle || prefersReducedMotion());
    this.clockSeconds = Infinity;
  }

  /** Bring out a festival, at the hour it is at its best, or pack it away. */
  setFestival(festival: Festival | null, settle = false) {
    this.festivals?.set(festival, settle || prefersReducedMotion());
    if (festival) this.setTimeOfDay(this.festivalTime(festival), !settle);
    // Chhath is kept at the river, out of sight of the chowk.
    const river = this.landmarks.get('budhi_khola');
    if (festival === 'chhath' && river) this.flyTo(river.id);
  }

  setMuted(on: boolean) {
    this.sound.mute(on);
  }

  private wakeSound = () => this.sound.start();

  // ------------------------------------------------------------------------ the film

  /** Sit back: a day in Itahari in a handful of shots. */
  startFilm() {
    if (!this.ready || this.film) return;
    this.endYears();
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.takeOver();
    this.endTour();
    this.clearPick();
    this.blend.stop();
    this.remember();
    this.film = new Film(
      shots({
        river: this.khola?.heart ?? null,
        hills: !!this.north,
      }),
    );
    this.orbit.enabled = this.keys.enabled = false;
    this.applyTier();
    this.startShot();
  }

  private remember() {
    this.before ??= {
      time: this.timeGlide?.live ? null : this.timeOverride,
      weather: this.weather.kind,
      festival: this.festivals?.now ?? null,
    };
  }

  /** Put the clock, weather and festival back as they were. */
  private restore() {
    const b = this.before;
    this.before = null;
    if (!b) return;
    this.setWeather(b.weather, true);
    this.festivals?.set(b.festival, true);
    this.setTimeOfDay(b.time);
  }

  private startShot() {
    const { shot, at, list, playing } = this.film!;
    this.setWeather(shot.weather ?? 'clear', true);
    this.festivals?.set(shot.festival ?? null, true);
    this.folk?.settle();
    this.watch.reset();
    this.callbacks.onFilm?.({ id: shot.id, index: at, total: list.length, playing });
  }

  filmStep(by: number) {
    if (!this.film) return;
    this.keepStill();
    if (this.film.go(by)) this.startShot();
    else this.endFilm();
  }

  filmPlay(playing: boolean) {
    if (!this.film) return;
    this.film.playing = playing;
    const { shot, at, list } = this.film;
    this.callbacks.onFilm?.({ id: shot.id, index: at, total: list.length, playing });
  }

  endFilm() {
    if (!this.film) return;
    this.film = null;
    this.curtain.style.opacity = this.still.style.opacity = '0';
    this.applyTier();
    this.orbit.enabled = this.keys.enabled = true;
    this.camera.fov = 55;
    this.camera.updateProjectionMatrix();
    this.restore();
    this.orbit.target.copy(HOME.target);
    this.camera.position.copy(HOME.position);
    this.orbit.update();
    this.watch.reset();
    this.callbacks.onFilm?.(null);
  }

  private updateFilm(dt: number) {
    const film = this.film!;
    // The picture on screen is needed for the change-over, before the next shot is set up.
    if (film.ending(dt)) this.keepStill();
    const change = film.step(dt);
    if (change === 'end') {
      this.endFilm();
      return;
    }
    if (change === 'next') this.startShot();
    this.camera.position.copy(film.position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(film.target);
    this.camera.fov = film.fov;
    this.camera.updateProjectionMatrix();
    this.orbit.target.copy(film.target);
    this.timeOverride = film.hour * 60;
    this.clockSeconds = Infinity;
    this.curtain.style.opacity = String(1 - film.light);
    this.still.style.opacity = String(film.before);
  }

  /** Copy the picture as it stands; the canvas itself is cleared after every frame. */
  private keepStill() {
    const { still } = this;
    const from = this.renderer.domElement;
    this.draw();
    if (still.width !== from.width || still.height !== from.height)
      [still.width, still.height] = [from.width, from.height];
    still.getContext('2d')?.drawImage(from, 0, 0);
  }

  // ------------------------------------------------------------------------ through the years

  /** Show every mapped building as a plain model that grows from 2016 to 2023. */
  startYears() {
    if (!this.ready || this.years || !this.makeGrowth) return;
    this.endFilm();
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.takeOver();
    this.endTour();
    this.clearPick();
    if (!this.growth) {
      this.growth = this.makeGrowth();
      this.landscape.add(this.growth.mesh);
      this.scene.add(this.growth.mesh);
    }
    this.remember();
    this.setWeather('clear', true);
    this.festivals?.set(null, true);
    this.setTimeOfDay(9 * 60 + 20);
    const hidden = this.scene.children.filter((o) => o.visible && !this.landscape.has(o));
    for (const o of hidden) o.visible = false;
    this.growth.mesh.visible = true;
    this.years = { year: FIRST_YEAR, playing: true, hidden };
    this.setYear(FIRST_YEAR, true);
    this.startFlight(new THREE.Vector3(330, 400, 560), new THREE.Vector3(10, 0, 40), 2.4);
  }

  setYear(year: number, playing = false) {
    if (!this.years || !this.growth) return;
    const y = THREE.MathUtils.clamp(year, FIRST_YEAR, LAST_YEAR);
    this.years.year = this.growth.year.value = y;
    this.years.playing = playing && y < LAST_YEAR;
    this.renderer.shadowMap.needsUpdate = true;
    // A year counts once it is over: the estimates are one a year.
    const k = Math.floor(y + 1e-6) - FIRST_YEAR;
    this.callbacks.onYears?.({
      year: y,
      playing: this.years.playing,
      built: this.growth.count.built[k] ?? 0,
      raised: this.growth.count.raised[k] ?? 0,
    });
  }

  endYears() {
    if (!this.years) return;
    for (const o of this.years.hidden) o.visible = true;
    this.growth!.mesh.visible = false;
    this.years = null;
    this.renderer.shadowMap.needsUpdate = true;
    this.restore();
    this.callbacks.onYears?.(null);
  }

  // ------------------------------------------------------------------------ what people add

  /** Rebuild the houses the way people who know them say they look. */
  setFixes(fixes: Fixes) {
    if (fixes === this.fixes) return;
    this.fixes = fixes;
    if (!this.houses) return;
    this.houses.build(layerFixes(this.sharedFixes, fixes));
    this.dress();
    standStill(this.houses.group);
    this.renderer.shadowMap.needsUpdate = true;
  }
  /** Give whatever is new in the city its surfaces and its share of the bounced light. */
  private dress(part: THREE.Object3D = this.scene) {
    if (!this.bounce) return;
    dressSurfaces(this.scene, part);
    this.bounce.adopt(part);
  }
  private fixes: Fixes = {};
  private sharedFixes: Fixes = {};

  /** How a building is drawn now, to start a correction from. */
  describe(id: string) {
    const plan = this.houses?.plans.get(id);
    if (!plan) return null;
    const front = plan.walls.find((w) => w.role === 'street') ?? plan.walls[0];
    return {
      wall: plan.wall,
      finish: front?.finish ?? 'paint',
      floors: plan.floors,
      kind: plan.kind,
      roof: plan.tin ?? ('flat' as const),
    };
  }

  highlight(id: string | null) {
    this.houses?.highlight(id);
  }

  setPins(pins: readonly Pin[]) {
    this.pins.set(pins);
  }

  /** The current frame as a PNG (the canvas is copied straight after drawing it). */
  snapshot(): Promise<Blob | null> {
    this.draw();
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }

  // ------------------------------------------------------------------------ getting around

  /** Go to a landmark: circle it from the air, or stand in the street looking at it. */
  flyTo(id: string) {
    const lm = this.landmarks.get(id);
    if (!lm) return;
    this.endTour();
    this.clearPick();
    // The far places are for looking at from the air.
    if (lm.view && this.mode !== 'orbit') this.setMode('orbit');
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
    if (lm.view) {
      const { back, up, from } = lm.view;
      const at = new THREE.Vector3(lm.x, lm.y ?? 0, lm.z);
      const a = THREE.MathUtils.degToRad(from);
      this.startFlight(
        new THREE.Vector3(at.x + Math.sin(a) * back, at.y + up, at.z - Math.cos(a) * back),
        at,
      );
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
    this.opening = false;
    this.flight = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.orbit.target.clone(),
      toPos: toPos.clone(),
      toTarget: toTarget.clone(),
      t: 0,
      seconds:
        seconds ??
        (far > 4000
          ? THREE.MathUtils.clamp(3.5 + far / 9000, 4, 8)
          : THREE.MathUtils.clamp(0.9 + far / 420, 1.1, 2.8)),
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
    [x, z] = holdInTown(x, z);
    const forward = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    // Look down the street, whichever way is closer to how the visitor was looking.
    const way = this.viewpoints?.along(x, z, forward) ?? forward;
    let towards = { x: x + way.x * 20, z: z + way.z * 20 };
    let height = 1.7;
    const street = this.viewpoints?.nearest(x, z);
    if (street && this.collider.insideSolid(x, z)) {
      towards = { x, z };
      height = 4;
      ({ x, z } = street);
    }
    // Never nose to a wall: if there is no room to look that way, look down the street.
    const room = this.sight(x, z, towards.x - x, towards.z - z);
    if (room < 9) {
      const views = [
        [forward.x, forward.z],
        ...(street
          ? [
              [street.dx, street.dz],
              [-street.dx, -street.dz],
            ]
          : []),
      ] as [number, number][];
      // Far from any street, any open side will do.
      if (!street)
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) views.push([Math.cos(a), Math.sin(a)]);
      const [ox, oz] = street ? [street.x, street.z] : this.collider.freeSpot(x, z);
      const from = { x: ox, z: oz };
      const best = views
        .map(([dx, dz]) => ({ dx, dz, d: this.sight(ox, oz, dx, dz) }))
        .sort((a, b) => b.d - a.d)[0]!;
      if (best.d > room) {
        ({ x, z } = from);
        towards = { x: x + best.dx * 20, z: z + best.dz * 20 };
        height = 2.2;
      }
    }
    this.enterWalk(x, z, towards, height);
  }

  /** Metres of clear view from (x, z) towards (dx, dz), up to 40. */
  private sight(x: number, z: number, dx: number, dz: number) {
    const len = Math.hypot(dx, dz) || 1;
    let d = 0;
    while (d < 40 && !this.collider.insideSolid(x + (dx / len) * d, z + (dz / len) * d, 1)) d++;
    return d;
  }

  /** Get on the motorbike at the road nearest (x, z). */
  private mount(
    x: number,
    z: number,
    facing: { x: number; z: number } = this.camera.getWorldDirection(new THREE.Vector3()),
  ) {
    if (!this.bike) return;
    [x, z] = holdInTown(x, z, 0.99);
    const from = this.camera.position.clone();
    this.leaveView();
    if (this.mode === 'bike') this.clearPick();
    else this.switchMode('bike');
    Object.assign(this.look, { yaw: 0, pitch: 0, rest: 0 });
    this.bike.mount(x, z, facing, (px, pz) => this.town?.road(px, pz, 120) ?? null);
    const far = from.distanceTo(this.camera.position);
    this.moveIn(THREE.MathUtils.clamp(0.9 + far / 260, 1, 2.6));
  }

  /** Go to a spot on the map in whichever way the visitor is travelling. */
  travel(x: number, z: number) {
    if (this.mode === 'bike') {
      this.mount(x, z);
      return;
    }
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
    this.endYears();
    if (this.mode === 'ride') this.traffic?.leave();
    if (this.mode === 'bike') {
      this.bike?.dismount();
      this.sound.ride(0, null);
      this.camera.fov = FOV;
      this.camera.updateProjectionMatrix();
    }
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
      const { x, z } =
        this.mode === 'ride'
          ? this.camera.position
          : this.mode === 'bike'
            ? this.bike!.bike
            : this.orbit.target;
      const near = this.nearest(x, z, 22);
      const plaza = this.plazaView;
      const away = cityDistance(x, z) > FAR_AWAY;
      if (this.mode === 'orbit' && plaza && this.orbit.target.distanceTo(this.rowTarget) < 1)
        this.enterWalk(plaza.street.x, plaza.street.z, this.rowTarget, this.rowTarget.y);
      else if (this.mode === 'orbit' && (near === 'chowk' || away || !this.ready))
        this.enterWalk(WALK_START.x, WALK_START.z, { x: 0, z: 0 });
      else if (this.mode === 'orbit' && near) this.visit(this.landmarks.get(near)!);
      else this.landAt(x, z);
    } else if (mode === 'bike') {
      // The bike waits on the road nearest to wherever the view is.
      const { x, z } = this.mode === 'orbit' ? this.orbit.target : this.camera.position;
      const chowk = Math.hypot(x, z) < 60 || cityDistance(x, z) > FAR_AWAY;
      if (this.mode === 'orbit' && chowk) this.mount(BIKE_START.x, BIKE_START.z, { x: 0, z: -1 });
      else this.mount(x, z);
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
    if (this.film) this.endFilm();
    if (this.idle) {
      this.idle = false;
      this.callbacks.onTakeover?.();
    }
    if (this.tour?.playing) {
      this.tour.playing = false;
      this.reportTour();
    }
  }

  private festivalTime(festival: Festival) {
    return festival === 'chhath' ? this.sunTimes().sunset : FESTIVAL_TIME[festival];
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

  /** The on-screen stick and buttons of the street view. */
  stick(forward: number, right: number, run: boolean) {
    if (this.mode === 'bike') this.bike?.setStick(forward, right);
    else this.walk.setStick(forward, right, run);
  }

  /** The motorbike's horn, for as long as it is held. */
  horn(on: boolean) {
    this.bike?.horn(on);
  }

  /** From behind the motorbike to the rider's own eyes and back. */
  changeBikeView() {
    this.bike?.changeView();
  }

  /** What the speedometer shows, or null off the motorbike. */
  rideState() {
    return this.mode === 'bike' ? (this.bike?.state() ?? null) : null;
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
    const { x, z } = air
      ? this.orbit.target
      : this.mode === 'bike'
        ? this.bike!.bike
        : this.camera.position;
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
      if (p.y <= 0.05) return { x: p.x, y: 0, z: p.z, wall: false };
      if (p.y < 45 && this.collider.insideSolid(p.x, p.z, p.y - 0.4))
        return { x: p.x, y: p.y, z: p.z, wall: true };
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
    if ((this.mode !== 'ride' && this.mode !== 'bike') || !(e.buttons & 1) || !this.tap) return;
    // Look around from the seat; it swings back to the road after a moment.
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
      else if (double && inTown(hit.x, hit.z)) this.landAt(hit.x, hit.z);
      else this.pick(hit.x, hit.z, hit.y);
    } else if (this.mode === 'walk') {
      if (double) this.hopTo(down.x, down.y);
      // A second click may follow: then it is "go there", not "hold the mouse".
      else if (e.pointerType === 'mouse')
        this.lockLater = window.setTimeout(() => this.walk.lock(), TAP_MS);
    }
  };

  /** Mark a spot on the ground, a wall or a roof, and offer to go there. */
  private pick(x: number, z: number, y = 0) {
    this.pin.show(x, z, y);
    const building = this.houses?.at(x, z)?.id ?? null;
    this.houses?.highlight(building);
    this.callbacks.onPick?.({ x, z, near: this.nearest(x, z, 45), town: inTown(x, z), building }); // prettier-ignore
  }

  clearPick() {
    if (!this.pin.group.visible) return;
    this.pin.hide();
    this.houses?.highlight(null);
    this.callbacks.onPick?.(null);
  }

  /** On foot: go to the spot pointed at. */
  private hopTo(clientX: number, clientY: number) {
    const box = this.renderer.domElement.getBoundingClientRect();
    const hit = this.walk.isLocked
      ? this.pickGround(box.left + box.width / 2, box.top + box.height / 2, HOP_RANGE)
      : this.pickGround(clientX, clientY, HOP_RANGE);
    if (!hit) return;
    this.clearPick();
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
    this.endYears();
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

  /** `chosen`: by the visitor, and not to be changed again. */
  setQuality(quality: Quality, chosen: boolean) {
    this.adapts = !chosen;
    if (quality === this.quality) return;
    this.quality = quality;
    this.watch = this.newWatch();
    this.applyTier();
  }

  private newWatch() {
    // Two WebGL contexts share the GPU on approach. Start without postprocessing,
    // then let the existing frame monitor increase detail as headroom returns.
    const start = startTier(this.quality, this.desktop);
    if (this.orbitHost && this.adapts) return new FrameWatch(5, start);
    return new FrameWatch(start, start);
  }

  /**
   * The watch wants another tier. Drawing without effects takes other shaders for everything in
   * the city. A machine that is too slow already must not stop for them, so they are made on
   * the side and the picture changes over when they are ready.
   */
  private async changeTier(before: number) {
    // Below the effects there is only one thing left to be, on a computer: Low.
    const low = startTier('low', this.desktop);
    if (this.desktop && this.watch.tier > before && !TIERS[this.watch.tier]!.samples)
      this.watch.tier = Math.max(low, this.watch.tier);
    if (this.watch.tier >= low && before < low && this.quality !== 'low') {
      this.quality = 'low';
      this.callbacks.onQuality?.('low');
    }
    if (TIERS[before]!.samples && !TIERS[this.watch.tier]!.samples) {
      this.changing = true;
      this.renderer.setRenderTarget(null);
      this.renderer.compile(this.scene, this.camera);
      await this.compiled(12);
      this.changing = false;
      if (this.abort.signal.aborted) return;
      this.watch.reset();
    }
    this.applyTier();
  }
  private changing = false;

  private applyTier() {
    const tier = TIERS[this.watch.tier]!;
    const { clientWidth: w, clientHeight: h } = this.container;
    let ratio = pixelRatio(tier, window.devicePixelRatio, w, h);
    // The film is drawn 4K wide where the machine can: finer than the screen is still
    // sharper on it. Phones get their own full resolution.
    if (this.film && this.fineFilm && tier.samples)
      ratio = Math.max(ratio, Math.min(3840 / Math.max(1, w), 2.5));
    this.renderer.setPixelRatio(ratio);
    // The old effects go after the new ones have drawn, so that both can share their shaders.
    this.spentFx?.dispose();
    this.spentFx = this.fx;
    this.fx = tier.samples
      ? new PostFx(
          this.renderer,
          this.scene,
          this.camera,
          () => ({
            dir: AIR.sunDir.value,
            colour: this.sun.color,
            power: Math.min(1, this.sun.intensity / 3) * AIR.sunPower.value,
          }),
          tier,
          Math.max(1, w),
          Math.max(1, h),
        )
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
    this.pins.setVisible(on);
  }

  private draw() {
    if (this.fx) this.fx.render();
    else this.renderer.render(this.scene, this.camera);
    this.spentFx?.dispose();
    this.spentFx = null;
  }
  private spentFx: PostFx | null = null;

  private buildEnvironment() {
    this.scene.background = HORIZON.clone();
    // Dusty air: the town softens a little, the far fields fade into the haze.
    this.scene.fog = new THREE.Fog(HORIZON, ...airFog(HOME.position.y));
    const sky = buildSky(SUN_DIR, 5000, this.windTime);
    this.sky = sky;
    this.scene.add(sky, this.mountains.group, this.swifts.mesh, this.weather.rain);
    // Image-based light from the same sky: glass and painted walls pick up its
    // reflections and the soft blue-to-dust gradient, as in the reference captures.
    // Made in lightUp(), and again as the sky changes through the day (refreshEnvironment).
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envGround = new THREE.MeshBasicMaterial({ color: '#8f8574' }); // dusty ground bounce
    this.skyScene.add(
      sky.clone(),
      new THREE.Mesh(
        new THREE.CircleGeometry(4000, 32).rotateX(-Math.PI / 2).translate(0, -40, 0),
        this.envGround,
      ),
    );
    this.scene.environmentIntensity = 0.9; // shaded walls stay bright in the captures

    // Warm bounce from the dusty ground, cool fill from the sky.
    this.hemi = new THREE.HemisphereLight('#C9D9EC', '#A48D66', 1.5);
    this.scene.add(this.hemi);

    const sun = new THREE.DirectionalLight('#FFC88E', 3.4);
    sun.castShadow = true;
    softenShadowEdge();
    sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = SUN_DISTANCE * 2;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.35;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.updateSun();

    // The real land round the town, from the satellite (outskirts.ts).
    const land = buildLand();
    this.scene.add(land);

    const town = buildTownGround();
    this.scene.add(town);
    for (const o of [sky, this.mountains.group, this.weather.rain, this.hemi, sun, sun.target])
      this.landscape.add(o);
    for (const o of [land, town, this.pin.group]) this.landscape.add(o);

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
    const report = (stage: LoadingStage, progress: number) =>
      this.callbacks.onStatus?.({ state: 'loading', stage, progress });
    let lastPaint = performance.now();
    const progress = async (p: number, stage: LoadingStage = 'streets') => {
      // Give the loader regular chances to paint without waiting an extra frame
      // for every small step. Orbit needs every pause for its flight.
      if (this.orbitHost || performance.now() - lastPaint >= 32 || stage !== 'streets') {
        report(stage, p);
        await breathe();
        lastPaint = performance.now();
      }
      return this.abort.signal.aborted;
    };
    report('loading', 0.08);
    try {
      const anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      const rowSigns = [...getSurveyDynamicSigns(), ...sangitSigns];
      const extrasRequest = loadExtras(this.abort.signal);
      const placesRequest = loadPlaces(this.abort.signal);
      const greenRequest = loadGreen();
      const animalsRequest = loadAnimals(this.abort.signal);
      const propsRequest = loadProps(this.abort.signal);
      const peopleRequest = loadPeople(this.abort.signal, anisotropy).catch((err: unknown) => {
        console.warn('the people are not loaded; the streets stay empty', err);
        return null;
      });
      const picture = (file: string) =>
        new THREE.TextureLoader().loadAsync(asset(`/textures/${file}.webp`));
      const northRequest = Promise.all([
        loadRegion(this.abort.signal),
        picture('region'),
        picture('himalaya'),
      ]).catch((err: unknown) => {
        console.warn('the north is not loaded; the city opens without it', err);
        return null;
      });
      // What the drone photo shows, then what people who know the buildings say.
      const fixesRequest = Promise.all([
        loadColours(this.abort.signal),
        loadFixes(this.abort.signal),
      ]).then((layers) => layerFixes(...layers));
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
      if (await progress(0.24)) return;
      this.lightUp();
      // Only the town inside the owner's limits is modelled; see cityBounds.ts.
      const { data, townRoads, coreRoads } = trimToCity(result.data);
      const leaves = [leafPicture.load(), palmPicture.load()];
      const [real, green] = await Promise.all([placesRequest, greenRequest, ...leaves]);
      this.green = green;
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
      collider.hold = (x, z) => holdInTown(x, z);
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
      if (await progress(0.32)) return;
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
      if (await progress(0.37)) return;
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
      if (await progress(0.42)) return;
      this.junction = buildJunction(collider);
      this.scene.add(this.junction.group);
      const leftLanes = buildLeftLanes();
      this.scene.add(leftLanes.group);
      for (const p of leftLanes.posts) collider.addCircle(p.x, p.z, 0.08, 0, 3, 6);
      pendingAsphalt.push(leftLanes.surface);
      // Baked ground AO + dust, potholes, puddles on the flat layers.
      const yardKinds = new Set(['school', 'pitch', 'buses', 'depot', 'hospital']);
      const groundAO = buildGroundAO(
        data.buildings,
        real.fields,
        real.grounds.filter((g) => yardKinds.has(g.k)).map((g) => g.ring),
        green,
      );
      if (await progress(0.44)) return;
      const paved = data.roads.filter((r) => !unpaved(r));
      this.roadMap = buildRoadMap(roadLines(paved, [{ x: 0, z: 0, r: 58 }]));
      // The surveyed middle and the highways in detail, the lanes round them in tiles.
      const wide = new Set(['trunk', 'primary']);
      const roads = buildRoadsMesh([...coreRoads.filter((r) => !wide.has(r.cls)), ...data.roads.filter((r) => wide.has(r.cls))]); // prettier-ignore
      const laneLook = { asphalt: laneMaterial(), earth: laneMaterial() };
      applyGroundDetail(laneLook.asphalt, 'road', groundAO);
      applyGroundDetail(laneLook.earth, 'track', groundAO);
      const outer = data.roads
        .filter((r) => !wide.has(r.cls))
        .flatMap((r) => clipPolyline(r.pts, 1, (x, z) => 2 - coreDistance(x, z)).map((pts) => ({ ...r, pts }))); // prettier-ignore
      if (await progress(0.46)) return;
      const lanes = buildLaneRoads(outer, laneLook);
      const pond = mainPond(data);
      if (pond) {
        const pavilion = data.landmarks.find((lm) => lm.id === 'mechikali_pokhari') ?? null;
        const solid = (x: number, z: number) => collider.insideSolid(x, z);
        this.pokhari = new Pokhari(pond, WATER_LEVEL, solid, pavilion);
        this.scene.add(this.pokhari.group);
        this.extraLamps.push(...this.pokhari.lamps);
      }
      const lamps = this.desktop ? this.pokhari?.lamps : [];
      const areas = buildAreas(data.areas, this.windTime, lamps);
      applyGroundDetail(roads.material as THREE.MeshLambertMaterial, 'road', groundAO);
      for (const a of areas) {
        if (a.name === 'junction' && a instanceof THREE.Mesh) {
          applyGroundDetail(a.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
        }
      }
      // The survey's photographed carriageways and aprons get the same asphalt detail.
      const surveyRoads = this.scene.getObjectByName('Gol Chowk carriageways and service aprons');
      if (surveyRoads instanceof THREE.Mesh) {
        applyGroundDetail(surveyRoads.material as THREE.MeshLambertMaterial, 'road', groundAO);
      }
      for (const m of pendingAsphalt)
        applyGroundDetail(m.material as THREE.MeshLambertMaterial, 'asphalt', groundAO);
      // The ground again, now that the fields inside the city are known.
      const bare = this.scene.getObjectByName('town-ground');
      if (bare) {
        this.landscape.delete(bare);
        this.disposeObject(bare);
      }
      const town = buildTownGround(real.fields);
      for (const m of town.children as THREE.Mesh[])
        applyGroundDetail(m.material as THREE.MeshLambertMaterial, 'earth', groundAO);
      this.landscape.add(town);
      this.scene.add(town);
      this.groundAO = groundAO;
      this.prepare();
      if (await progress(0.48)) return;
      const extras = await extrasRequest;
      this.sharedFixes = await fixesRequest;
      const index = new TownIndex([...data.buildings, ...lotFootprints], data.roads);
      this.town = index;
      // The ordinary houses: planned from footprint, height, neighbours and roof colour.
      this.houses = new Houses(
        { records: ordinaryBuildings, atlas, town: index, roofs: extras.roofs, collider, groundAO },
        layerFixes(this.sharedFixes, this.fixes),
      );
      if (await progress(0.5)) return;
      // Trees where the canopy map sees them, off the paved chowk and out of the shops.
      const ponds = data.areas.filter((a) => a.kind === 'water').flatMap((a) => a.polys.map((p) => p[0]!)); // prettier-ignore
      const dry = (t: TreeSpot) => !ponds.some((ring) => pointInPolygon(ring, t.x, t.z));
      const trees = treeSpots(extras.trees).filter(
        (t) =>
          dry(t) &&
          !index.building(t.x, t.z) &&
          !index.onRoad(t.x, t.z, Math.hypot(t.x, t.z) < SURVEY_RADIUS ? 5 : 0.3) &&
          !collider.insideSolid(t.x, t.z),
      );
      for (const t of trees) if (t.h > 3) collider.addCircle(t.x, t.z, 0.3, 0, 3, 6);
      for (const { tree } of this.houses.yards.values()) if (tree) trees.push(tree);
      const streams = buildStreams(real.streams, index, this.windTime);
      this.streams = streams.group;
      this.landscape.add(streams.group);
      this.scene.add(streams.group);
      const boards = new Nameboards();
      const grounds = buildGrounds(real.grounds, index, collider, boards);
      this.scene.add(grounds.group);
      if (await progress(0.52)) return;
      const inTraffic = Traffic.lanes(data.roads);
      this.streetside = new Streetside({
        lanes: outer,
        highways: data.roads.filter((r) => wide.has(r.cls)),
        plans: this.houses.plans.values(),
        town: index,
        collider,
        inTraffic,
      });
      this.extraLamps.push(...this.streetside.lamps);
      this.scene.add(this.streetside.group);
      if (await progress(0.54)) return;
      const names = real.places.filter((p) => coreDistance(p.x, p.z) > 0.8);
      hangNames(boards, names, this.houses.plans.values());
      this.scene.add(boards.build());
      const free = (t: TreeSpot) => !index.building(t.x, t.z) && !index.onRoad(t.x, t.z, 0.6) && !collider.insideSolid(t.x, t.z); // prettier-ignore
      trees.push(...streams.trees.filter(free));
      trees.push(...plantGardens({ green, town: index, collider, real, known: trees }));
      this.trees = new TownTrees(trees.filter(dry));
      const country = [
        roads,
        lanes,
        ...areas,
        buildTrees(treeSpots(extras.farTrees)),
        buildOutskirts(extras, data.roads),
      ];
      for (const o of country) this.landscape.add(o);
      this.scene.add(...country, this.houses.group, this.trees.group);
      if (await progress(0.56)) return;
      // The forest, Dharan, Bhedetar and the ranges behind them.
      const [region, ground, strip] = (await northRequest) ?? [];
      if (region && ground && strip) {
        this.north = new North(region, ground, this.desktop);
        this.mountains.set(region, strip);
        this.landscape.add(this.north.group);
        this.scene.add(this.north.group);
        const { khola, bridge } = region.doc;
        this.khola = new Khola(khola, bridge, this.windTime, this.desktop);
        this.landscape.add(this.khola.group);
        this.scene.add(this.khola.group);
        this.extraLamps.push(...this.khola.lamps);
        this.fringe = buildFringe(extras, khola, this.desktop);
        this.landscape.add(this.fringe.group);
        this.scene.add(this.fringe.group);
      }
      if (await progress(0.58)) return;
      const slabs = compounds(result.data.buildings);
      const mapped = result.data.buildings.filter((b) => !slabs.has(b.id));
      this.makeGrowth = () => new Growth(mapped, extras);
      // A few dressed blocks, so that the shaders of balconies, tanks and wires are made now
      // and not when the visitor comes to the first of them.
      this.houses.finish = this.streetside.finish = (block) => this.dress(block);
      const middle = new THREE.Vector3(0, 2, 0);
      const soon = () => ({ until: performance.now() + 60 });
      this.houses.update(middle, false, Infinity, 90, soon());
      if (await progress(0.59)) return;
      this.streetside.update(middle, 420, soon());
      this.prepare();
      if (await progress(0.6, 'life')) return;
      this.disposeObject(this.placeholder);
      // Street clutter and life round the chowk (instanced; see streetLife.ts).
      const chowk = data.landmarks.find((lm) => lm.monument === 'itahari_chowk');
      const centre = chowk ? { x: chowk.x, z: chowk.z } : { x: 0, z: 0 };
      // Inside ~165 m the photo-survey kits own the street furniture and shop signs.
      const life = buildStreetLife(
        coreRoads,
        data.buildings,
        centre,
        2024,
        SURVEY_RADIUS,
        this.rowsController?.turnLane,
        inTraffic,
      );
      const lanesOnly = data.roads.filter((r) => !wide.has(r.cls) && r.w >= 3);
      this.traffic = Traffic.create(data.roads, lanesOnly);
      if (this.traffic) {
        this.scene.add(this.traffic.group);
        this.traffic.surface = (x, z) => this.khola?.surface(x, z) ?? 0;
        this.traffic.seen = (x, z) => this.notices(x, z);
      }
      this.bike = new BikeRide(
        this.camera,
        collider,
        () => this.vehicles(),
        this.traffic?.rules() ?? null,
      );
      this.bike.park(life.vehicles);
      const standing: Parked[] = [...life.vehicles, ...this.streetside.parked, ...grounds.vehicles];
      this.scene.traverse((o) => standing.push(...((o.userData.vehicles ?? []) as Parked[])));
      this.parked = new ParkedVehicles(standing);
      if (await progress(0.64, 'life')) return;
      const props = await propsRequest;
      if (props) {
        const paving: THREE.Mesh[] = [];
        this.scene.traverse((o) => {
          if (o instanceof THREE.Mesh && /footways|service aprons|lane asphalt/.test(o.name))
            paving.push(o);
        });
        const { stalls } = this.streetside;
        this.clutter = new Clutter(
          props,
          strew({
            roads: data.roads.filter((r) => r.w >= 3 && !unpaved(r)),
            town: index,
            collider,
            inTraffic,
            taken: [...standing, ...stalls],
            floor: floorOf(paving),
          }),
        );
        this.clutter.finish = (block) => this.dress(block);
        this.scene.add(this.clutter.group);
      }
      const models = await animalsRequest;
      if (models && green) {
        const highways = data.roads.filter((r) => wide.has(r.cls));
        const { stalls } = this.streetside;
        this.animals = new Animals(models, { highways, stalls, green, town: index, collider, inTraffic }, this.windTime); // prettier-ignore
        this.scene.add(this.animals.group);
      }
      this.scene.add(this.parked.group);
      if (pond) this.bike.parked.addRing([...pond], 0, 3);
      this.scene.add(this.bike.group);
      if (await progress(0.68, 'life')) return;
      // Everybody on foot: from the surveyed streets, the pavements, the lanes and the shops.
      const spots = [...life.people, ...grounds.people];
      this.scene.traverse((o) => {
        for (const p of (o.userData.people ?? []) as typeof spots) spots.push({ ...p, reach: 0 });
      });
      const cast = castTown({
        roads: townRoads,
        plans: this.houses.plans.values(),
        collider,
        spots,
        inTraffic,
        market: data.landmarks.find((lm) => lm.id === 'rct_market') ?? null,
      });
      this.market = buildMarket(cast.stalls);
      this.festivals = new Festivals(
        () => this.houses?.plans.values() ?? [],
        this.khola?.banks ?? [],
        cast.people
          .filter((p) => p.role === 'crowd' && !p.reach)
          .filter((_, i) => i % 5 === 0)
          .slice(0, 26)
          .map((p) => [p.x, p.z]),
      );
      this.festivals.finish = (part) => this.dress(part);
      this.folk = new Townsfolk([...cast.people, ...this.festivals.people], await peopleRequest);
      this.scene.add(this.folk.crowd.group, this.market, this.festivals.group);
      this.scene.add(
        life.group,
        // Flex banners, hanging boards and AC units over the shopfronts (captures).
        buildFacadeClutter(data.buildings, coreRoads, centre, handBuilt, SURVEY_RADIUS, surveyed),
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
      const places = [...data.landmarks, ...(this.north?.places ?? [])];
      this.landmarks = new Map(places.map((lm) => [lm.id, lm]));
      if (await progress(0.71, 'life')) return;
      this.prepareNight();
      this.bounce?.setTown(data.buildings, (id) => this.houses?.plans.get(id)?.wall);
      this.dress();
      this.settle();
      this.renderer.shadowMap.needsUpdate = true;
      this.labels.set(places, this.lang);
      this.walk.setCollider(collider);
      this.viewpoints = new Viewpoints(townRoads, collider);
      const params = new URLSearchParams(location.search);
      // Photo-comparison poses are a development tool (script/compare_pose.py).
      const pose = import.meta.env.DEV ? params.get('pose') : null;
      // `?time=18:30`: open at that Itahari time of day instead of the live clock.
      const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(params.get('time') ?? '');
      if (time) this.setTimeOfDay(Number(time[1]) * 60 + Number(time[2]));
      const weather = WEATHERS.find((w) => w === params.get('weather'));
      if (weather) this.setWeather(weather, true);
      const festival = FESTIVALS.find((f) => f === params.get('festival'));
      if (festival) this.festivals.set(festival, true);
      if (festival && !time) this.setTimeOfDay(this.festivalTime(festival));
      const cam = parseCam(params.get('cam'));
      const place = params.get('place') ?? (festival === 'chhath' ? 'budhi_khola' : null);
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
          this.opening = true;
          this.idle = true;
        }
        this.orbit.update();
      }
      if (await progress(FIRST_VIEW, 'life')) return;
      await this.furnishFirstView((part) =>
        report('life', FIRST_VIEW + (LIGHTING - FIRST_VIEW) * part),
      );
      if (this.abort.signal.aborted) return;
      // Draw once behind the loading screen, so shaders are compiled before it lifts.
      if (await progress(LIGHTING, 'light')) return;
      await this.warmUp((part) => report('light', LIGHTING + (0.99 - LIGHTING) * part));
      if (this.abort.signal.aborted) return;
      this.ready = true;
      // A fast refresh may otherwise skip this draw and uncover an empty canvas.
      this.frame(performance.now(), true);
      await breathe();
      if (this.abort.signal.aborted) return;
      this.watch.reset();
      this.callbacks.onStatus?.({
        state: 'ready',
        map: data,
        placed,
        buildings: data.buildings.length,
        roads: data.roads.length,
        measuredHeights: data.buildings.filter((b) => MEASURED.has(b.hs)).length,
        landmarks: places,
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

  /** Dress the blocks round `eye`, for so many milliseconds. True when something new stands. */
  private furnish(eye: THREE.Vector3, street: boolean, ms: number) {
    const tier = TIERS[this.watch.tier]!;
    const budget = { until: performance.now() + ms };
    return [
      this.houses?.update(eye, street, tier.walkBuildings, tier.details, budget),
      this.streetside?.update(eye, tier.details * 1.7, budget),
      this.clutter?.update(eye, tier.details * 0.5, budget),
    ].includes(true);
  }

  /** Everything round the first view, so that nothing appears after the loading screen lifts. */
  private async furnishFirstView(progress: (part: number) => void) {
    const eye = this.opening ? HOME.position : this.camera.position;
    const left = () =>
      (this.houses?.pending ?? 0) + (this.streetside?.pending ?? 0) + (this.clutter?.pending ?? 0);
    const until = performance.now() + 8000;
    for (let all = 0; performance.now() < until && !this.abort.signal.aborted;) {
      this.furnish(eye, this.mode !== 'orbit', this.orbitHost ? 8 : 60);
      if (!left()) return;
      all = Math.max(all, left());
      progress(1 - left() / all);
      await breathe();
    }
  }

  /** Let the graphics driver compile the city's shaders side by side where it can. */
  private async warmUp(progress: (part: number) => void) {
    this.bike?.prepare(this.renderer);
    this.dress();
    this.renderer.setRenderTarget(this.fx?.target ?? null); // shaders differ by target
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    if (this.folk && this.traffic)
      this.movers?.prepare(this.renderer, this.folk.crowd.bodies, this.traffic.bodies);
    // Avoid submitting every texture upload with the city's first draw while
    // the planet is still animating on the same graphics queue.
    if (this.orbitHost) {
      const maps = new Set<THREE.Texture>();
      this.scene.traverseVisible((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        const materials = Array.isArray(node.material) ? node.material : [node.material];
        for (const material of materials) {
          const map = material.map;
          if (map?.image && !map.isRenderTargetTexture) maps.add(map);
        }
      });
      let start = performance.now();
      for (const map of maps) {
        this.renderer.initTexture(map);
        if (performance.now() - start < 5) continue;
        await breathe();
        if (this.abort.signal.aborted) return;
        start = performance.now();
      }
    }
    await this.compiled(12, progress);
  }

  /** Wait until the graphics card has made every shader it was given, `most` seconds at most. */
  private async compiled(most: number, progress?: (part: number) => void) {
    const until = performance.now() + most * 1000;
    this.renderer.getContext().flush();
    for (;;) {
      const all = (this.renderer.info.programs ?? []) as unknown as { isReady(): boolean }[];
      const ready = all.filter((p) => p.isReady()).length;
      if (ready === all.length || performance.now() > until || this.abort.signal.aborted) return;
      progress?.(ready / all.length);
      await new Promise((done) => setTimeout(done, 40));
    }
  }

  /**
   * Hand the graphics card the shaders of what has been built since the last call. It makes
   * them while the processor goes on building the rest.
   */
  private prepare() {
    this.dress();
    this.renderer.setRenderTarget(this.fx?.target ?? null);
    for (const o of this.scene.children) {
      if (this.prepared.has(o) || o instanceof THREE.Light) continue;
      this.prepared.add(o);
      this.renderer.compile(o, this.camera, this.scene);
    }
    this.renderer.setRenderTarget(null);
    this.renderer.getContext().flush();
  }
  private readonly prepared = new WeakSet<THREE.Object3D>();

  /**
   * Light that bounces between the houses, and real plaster, concrete and asphalt. Phones and
   * Low keep the plain look; `?light=old` or `?light=new` decides it by hand.
   */
  private lightUp() {
    const light = new URLSearchParams(location.search).get('light');
    if (light === 'new' || (light !== 'old' && TIERS[this.watch.tier]!.samples > 0)) {
      this.movers = new MovingShadows();
      this.bounce = new BounceLight(this.renderer);
      this.surfaces = loadSurfaces(this.renderer);
    }
    this.refreshEnvironment();
  }

  /** Tell three.js which parts of the city never move, which is nearly all of it. */
  private settle() {
    const moving = new Set<THREE.Object3D | undefined>([
      this.sky,
      this.mountains.group,
      this.swifts.mesh,
      this.weather.rain,
      this.pin.group,
      this.pokhari?.group,
      this.khola?.group,
      this.bike?.group,
      this.traffic?.group,
      this.folk?.crowd.group,
      this.animals?.group,
      this.festivals?.group,
      this.market ?? undefined,
      this.sun.target,
    ]);
    for (const o of this.scene.children)
      if (!moving.has(o) && !(o instanceof THREE.Light)) standStill(o);
  }

  /** Where the visitor is: from the air, the place in the middle of the view. */
  private lookedAt() {
    return this.mode === 'orbit' && (!this.film || this.camera.position.y > 40)
      ? this.orbit.target
      : this.camera.position;
  }

  private frame(time: number, first = false) {
    if (!first && this.quality !== 'high' && !this.pace.due(time)) return;
    this.timer.update(time);
    if (this.awaitingOrbit) return;
    const frameSeconds = this.timer.getDelta();
    const dt = THREE.MathUtils.clamp(frameSeconds, 0, 0.1); // the first can come out below 0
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
    this.windTime.value = AIR.time.value = elapsed;
    this.swifts.update(elapsed, NIGHT.value);
    this.junction?.update(elapsed);
    const onFoot = this.mode === 'walk' && !this.blend.active ? this.camera.position : null;
    const now = pulse(AIR.hour.value, this.weekday);
    const riding = this.mode === 'bike' ? this.bike : null;
    this.traffic?.update(
      dt,
      elapsed,
      NIGHT.value,
      onFoot,
      now.traffic,
      riding?.obstacles(),
      this.camera.position,
      TIERS[this.watch.tier]!.shade > 10 ? 1.5 : 1,
      this.lookedAt(),
    );
    if (this.folk) this.folk.rider = riding?.bike ?? null;
    this.blend.restore();
    if (this.posed) {
      // Hold the photo pose: no walking, no orbit damping.
    } else if (this.film) this.updateFilm(dt);
    else if (this.mode === 'walk') this.walk.update(dt);
    else if (riding) {
      riding.update(dt, elapsed);
      this.restLook(dt);
      riding.look(this.look, dt);
    } else if (this.mode === 'ride') this.updateRide(dt, elapsed);
    else {
      if (this.flight) this.stepFlight(dt);
      else if (this.tour?.playing) {
        this.keys.nudge(0.1 * dt, 1);
        this.tour.stay += dt;
        if (this.tour.stay > TOUR_STAY) this.tourStep(1);
      } else if (this.idle) this.keys.nudge(0.035 * dt, 1);
      this.keys.update(dt);
      this.orbit.update();
      this.overGround(dt);
    }
    this.blend.apply(dt);
    this.pin.update(this.camera, elapsed);
    this.rowsController?.update(elapsed, this.camera.position);
    const tier = TIERS[this.watch.tier]!;
    const eye = this.camera.position;
    this.north?.update(dt, eye);
    this.khola?.update(dt, eye);
    this.fringe?.update(eye);
    this.parked?.update(eye);
    this.animals?.update(eye);
    this.pokhari?.update(dt, eye);
    this.sky.position.copy(eye);
    this.setNearPlane();
    const low = !!this.film && eye.y < 14;
    const street = low || (this.mode !== 'orbit' && !this.blend.active);
    // What was made ready where the opening flight ends stays there until it arrives.
    const from = this.opening && this.flight ? HOME.position : eye;
    const built = this.furnish(from, street, this.film || this.settleLight ? 60 : BUILD_MS);
    // New things cast their shadows twice a second, not with every block that comes in.
    this.unshaded = built || this.unshaded > 0 ? this.unshaded + dt : 0;
    if (this.unshaded > 0.5 || (this.unshaded > 0 && !built)) {
      this.renderer.shadowMap.needsUpdate = true;
      this.unshaded = 0;
    }
    if (this.streams) cullFar(this.streams, eye);
    this.trees?.update(eye, tier.details * 0.6);
    if (this.years) {
      if (this.years.playing) this.setYear(this.years.year + dt * 0.62, true);
    } else {
      if (this.market) this.market.visible = now.market > 0.3;
      const goods = this.market?.getObjectByName('vegetables') as THREE.InstancedMesh | undefined;
      if (goods?.boundingSphere)
        goods.visible = goods.boundingSphere.distanceToPoint(eye) < tier.details;
      this.festivals?.update(dt, NIGHT.value);
      this.folk?.update(
        dt,
        elapsed,
        eye,
        tier.details * 1.15,
        { ...now, holi: AIR.holi.value, chhath: this.festivals?.level.chhath.value ?? 0 },
        this.weather.now.rain,
        tier.shade > 10 ? 1.5 : 1,
        (crowd) => this.traffic?.seat(crowd, eye, tier.details),
      );
    }
    if (this.weather.update(dt, eye)) this.clockSeconds = Infinity;
    const fog = this.scene.fog as THREE.Fog;
    const [near, far] = this.weather.haze(street ? tier.walkFog : airFog(eye.y), street);
    const ease = this.film ? 1 : 1 - Math.exp(-3 * dt);
    fog.near += (near - fog.near) * ease;
    fog.far += (far - fog.far) * ease;
    this.updateClock(frameSeconds);
    const seen = this.lookedAt();
    this.bounce?.follow(seen.x, seen.z);
    this.bounce?.update(this.settleLight);
    this.settleLight = false;
    this.mountains.update(this.camera);
    this.updateSun();
    if (this.movers && this.folk)
      this.movers.draw(
        this.renderer,
        this.camera,
        this.keyDir,
        tier.shade ? THREE.MathUtils.smoothstep(this.sun.intensity, 0.1, 1) : 0,
        this.folk.crowd.group.visible ? this.folk.crowd.bodies : [],
        this.traffic?.group.visible ? this.traffic.bodies : [],
      );
    if (riding) {
      riding.dress(this.renderer, dt, {
        night: NIGHT.value,
        dir: this.keyDir,
        power: Math.min(1, this.sun.intensity / 2.2),
        beam: !!this.fx,
      });
      if (this.fx) {
        this.fx.lens.lampAt.value.copy(riding.lampAt);
        this.fx.lens.lampDir.value.copy(riding.lampDir);
      }
      this.sound.ride(dt, riding.voice(this.weather.now.rain));
    }
    if (this.fx) {
      const { focus, aperture } = this.fx.lens;
      aperture.value = this.film?.shot.aperture ?? 0;
      focus.value = eye.distanceTo(this.orbit.target);
      this.fx.lens.lampOn.value = riding ? THREE.MathUtils.smoothstep(NIGHT.value, 0.15, 0.6) : 0;
      this.fx.update(this.daylight?.night ?? 0, this.film?.shot ?? null, elapsed);
    }
    this.draw();
    if (!this.film) {
      this.labels.render(this.camera, this.mode !== 'orbit', this.collider);
      this.pins.render(this.camera, this.mode !== 'orbit', this.collider);
    }
    if (this.arrivalComplete && !this.flight) {
      this.arrivalComplete();
      this.arrivalComplete = null;
    }
    this.hear(frameSeconds, now);
    if (this.adapts && !this.changing && document.visibilityState === 'visible') {
      const { tier: before } = this.watch;
      const change = this.watch.frame(frameSeconds);
      // In the film the extra pixels go first.
      if (change !== null && change > before && this.film && this.fineFilm) {
        this.fineFilm = false;
        this.watch = new FrameWatch(before, before);
        this.applyTier();
      } else if (change !== null) void this.changeTier(before);
    }
  }

  /** Whether a vehicle that comes or goes at (x, z) would be noticed: in view, and not far off. */
  private notices(x: number, z: number) {
    const { x: ex, y: ey, z: ez } = this.camera.position;
    if (Math.hypot(x - ex, ey, z - ez) > NOTICED) return false;
    const p = this.spot.set(x, 1, z).applyMatrix4(this.camera.matrixWorldInverse);
    if (p.z > 6) return false; // behind
    const wide = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.aspect;
    return Math.abs(p.x) < Math.max(0, -p.z) * wide + 8;
  }
  private readonly spot = new THREE.Vector3();

  /** In the hills the view rides over the ground instead of the plain's level. */
  private overGround(dt: number) {
    if (!this.north || this.flight) return;
    const { target } = this.orbit;
    const eye = this.camera.position;
    const lift = Math.max(0, this.north.height(target.x, target.z) - HOLD) - target.y;
    if (target.z < -FLAT || target.y > 60) {
      const by = lift * (1 - Math.exp(-4 * dt));
      target.y += by;
      eye.y += by;
    }
    // Over the country the view stays clear of the hillsides and the tree tops.
    if (cityDistance(eye.x, eye.z) > 1.2) eye.y = Math.max(eye.y, this.north.above(eye.x, eye.z));
  }

  /** From high up nothing is close: a further near plane keeps far hills from flickering. */
  private setNearPlane() {
    const { x, y, z } = this.camera.position;
    const above = y - (this.north?.height(x, z) ?? 0) - 30;
    const near = THREE.MathUtils.clamp(above * 0.012, NEAR_PLANE, 24);
    if (Math.abs(near - this.camera.near) < this.camera.near * 0.08) return;
    this.camera.near = near;
    this.camera.updateProjectionMatrix();
  }

  /** Tell the sound what is around the visitor, a few times a second. */
  private hear(dt: number, now: ReturnType<typeof pulse>) {
    this.listen += dt;
    if (this.listen < 0.2) return;
    const eye = this.camera.position;
    this.sound.update(this.listen, {
      height: eye.y,
      night: NIGHT.value,
      pulse: now,
      rain: this.weather.now.rain,
      green: this.green?.near(eye.x, eye.z) ?? 0,
      bazaar: Math.max(0, 1 - cityDistance(eye.x, eye.z)),
    });
    this.listen = 0;
  }

  /** A dragged view swings back to the road after a moment. */
  private restLook(dt: number) {
    this.look.rest = Math.max(0, this.look.rest - dt);
    if (this.look.rest > 0 || this.tap) return;
    this.look.yaw *= Math.exp(-2 * dt);
    this.look.pitch *= Math.exp(-2 * dt);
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
    this.restLook(dt);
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
    const low = !!this.film && this.camera.position.y < 30;
    const street = low || this.mode !== 'orbit';
    if (low) this.focus.copy(this.camera.position).lerp(this.orbit.target, 0.6).setY(0);
    else if (street) this.focus.copy(this.camera.position).setY(0);
    else this.focus.copy(this.orbit.target).setY(0);
    const dist = this.camera.position.distanceTo(this.orbit.target);
    const want = street
      ? SHADOW_SPANS[0]!
      : (SHADOW_SPANS.find((s) => s >= dist * 0.9) ?? SHADOW_SPANS[SHADOW_SPANS.length - 1]!);
    this.sun.shadow.intensity = street ? 1 : shadowsFrom(dist);
    const cam = this.sun.shadow.camera;
    const spanChanged = want !== this.shadowSpan;
    if (spanChanged) {
      this.shadowSpan = want;
      cam.left = cam.bottom = -want;
      cam.right = cam.top = want;
      cam.updateProjectionMatrix();
    }
    const step = want / SHADOW_STEPS;
    this.focus.x = Math.round(this.focus.x / step) * step;
    this.focus.z = Math.round(this.focus.z / step) * step;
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
        if (mat.userData.wasMatt) continue; // given its shine by dressSurfaces, not a lamp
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
    this.clockSeconds += seconds;
    // Live, the sun moves a quarter of a degree a minute: once a second is plenty.
    if (this.clockSeconds < 1) return;
    this.clockSeconds = 0;
    const now = this.film ? FILM_DAY : new Date();
    const when = this.timeOverride === null ? now : atItahariMinutes(now, this.timeOverride);
    AIR.hour.value = (this.timeOverride ?? itahariMinutes(now)) / 60;
    this.weekday = new Date(when.valueOf() + 345 * 60000).getUTCDay();
    this.applyDaylight(this.weather.tint(daylightAt(when)));
    const label = itahariClock(when);
    const key = `${label}${this.timeOverride === null}`;
    if (key !== this.clockKey) {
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
    AIR.sunDir.value.copy(L.keyDir);
    const { rain, fog } = this.weather.now;
    const veil = Math.max(rain * 0.96, fog);
    AIR.sunPower.value =
      THREE.MathUtils.smoothstep(L.sun.altitude, 0, 12) * (1 - Math.min(1, veil * 1.1));
    SKY_MIST.value = fog * 0.98;
    AIR.skyTop.value.copy(L.skyTop);
    AIR.skyLow.value.copy(L.horizon);
    setSkyTime(this.sky, L);
    (this.scene.background as THREE.Color).copy(L.horizon);
    (this.scene.fog as THREE.Fog).color.copy(L.horizon);
    this.hemi.color.copy(L.hemiSky);
    this.hemi.groundColor.copy(L.hemiGround);
    this.hemi.intensity = L.hemiIntensity;
    this.sun.color.copy(L.keyColour);
    this.sun.intensity = L.keyIntensity * (this.bounce ? SUN : 1);
    this.sun.castShadow = L.keyIntensity > 0.03;
    // The film response of a real camera: soft in the highlights, calm in loud colours.
    if (this.bounce) this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = L.exposure * (this.bounce ? 1.32 : 1);
    this.scene.environmentIntensity = L.envIntensity;
    if (this.bounce) {
      const turned =
        this.bounceDir.angleTo(L.keyDir) > 0.02 || Math.abs(this.bounceSun - L.keyIntensity) > 0.05;
      if (turned) {
        this.settleLight = this.bounceDir.angleTo(L.keyDir) > 0.2;
        this.bounceDir.copy(L.keyDir);
        this.bounceSun = L.keyIntensity;
        this.bounce.set(L, THREE.MathUtils.smoothstep(L.sun.altitude, -4, 10));
      }
    }
    NIGHT.value = L.lamps;
    for (const g of this.glowing) g.mat.emissiveIntensity = g.base * (1 + 0.9 * L.lamps);
    this.nightLights?.update(L.lamps);
    this.mountains.update(this.camera, L, veil);
    if (this.keyDir.angleTo(L.keyDir) > SHADOW_TURN) {
      this.keyDir.copy(L.keyDir);
      this.sun.target.position.set(Infinity, 0, 0); // force updateSun to re-aim and re-render
    }
    if (
      this.envDir.angleTo(L.sunDir) > ENV_TURN ||
      Math.abs(this.envNight - L.night) > 0.05 ||
      Math.abs(this.envVeil - veil) > 0.2
    ) {
      this.envDir.copy(L.sunDir);
      this.envVeil = veil;
      this.envNight = L.night;
      this.envGround.color.set('#8f8574').multiplyScalar(0.15 + 0.85 * (1 - L.night));
      this.refreshEnvironment();
    }
  }

  private refreshEnvironment() {
    if (!this.pmrem) return;
    const old = this.envMap;
    // The plain look was tuned without the sky in its reflections, which lies far beyond 100 m.
    const far = this.bounce ? 9000 : 100;
    this.envMap = this.pmrem.fromScene(this.skyScene, 0.02, 0.1, far, { size: 128 }).texture;
    this.scene.environment = this.envMap;
    old?.dispose();
  }

  private stepFlight(dt: number) {
    const f = this.flight!;
    f.t = Math.min(1, f.t + dt / f.seconds);
    if (this.arrivalComplete) {
      // Carry speed through the cloud break and brake as the chowk fills the frame.
      const k = 1 - (1 - f.t) ** 1.85;
      this.orbit.target.lerpVectors(f.fromTarget, f.toTarget, k);
      this.camera.position.lerpVectors(f.fromPos, f.toPos, k);
      if (f.t >= 1) this.flight = null;
      return;
    }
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
    const tier = TIERS[this.watch.tier]!;
    // The film has a sharpness of its own (applyTier).
    if (!this.film) this.renderer.setPixelRatio(pixelRatio(tier, window.devicePixelRatio, w, h));
    this.renderer.setSize(w, h, false);
    this.fx?.setSize(w, h);
    this.labels.setSize(w, h);
    this.pins.setSize(w, h);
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
    this.bike?.dispose();
    const dom = this.renderer.domElement;
    window.clearTimeout(this.lockLater);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
    for (const e of WAKES) window.removeEventListener(e, this.wakeSound, true);
    this.sound.dispose();
    this.pins.dispose();
    this.curtain.remove();
    this.still.remove();
    this.labels.dispose();
    this.disposeObject(this.scene);
    this.bounce?.dispose();
    this.movers?.dispose();
    this.folk?.crowd.dispose();
    this.surfaces?.dispose();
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
    this.clutter?.dispose();
    this.roadMap?.dispose();
    this.envMap?.dispose();
    this.pmrem?.dispose();
    this.envGround.dispose();
    this.mountains.dispose();
    this.north?.dispose();
    this.nightLights?.dispose();
    this.sun.shadow.dispose();
    this.fx?.dispose();
    this.spentFx?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
