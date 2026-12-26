import * as THREE from 'three';
import { dress, type Crowd, type Look } from '../kit/people';
import { vehicleLamps } from '../kit/coachwork';
import { COLOURS, fleet, MODELS, SEATS, type Level, type Model } from '../kit/vehicles';
import { mulberry32 } from '../kit/random';
import { cycleLength, signalState } from '../sim/signals';
import { buildRoutes, type RoadLine, type Route } from '../sim/routes';
import {
  TrafficSim,
  VEHICLES,
  type Obstacle,
  type Vehicle,
  type VehicleKind,
} from '../sim/traffic';
import { BikeRules } from '../sim/bikeRules';
import { LaneSim, type LaneLine, type LaneVehicle } from '../sim/lanes';
import { headlight, lightMap } from './lightMaps';
import type { Steps } from './steps';

/**
 * Draws the moving traffic (sim/traffic.ts): the models of kit/vehicles.ts, in full close by
 * and plain far off, their wheels turning with the road, a soft contact shadow under each,
 * and head and tail lamps with a pool of light on the road after dark.
 */

const COUNT = 132;
/** In the lanes round the visitor. */
const IN_LANES = 38;
/** Nothing on the road is drawn beyond this (m). */
const SIGHT = 900;
/** And from here on only plain, without lamps' pools or a shadow of its own. */
const SHADED = 260;
/** Drawn in full up to here (m), further on a sharper setting. */
const NEAR = 42;

/** The last metres of a highway, out in the fields: there vehicles come out of the haze. */
const HAZE = 30;

/** Metres of road covered on either side of the chowk when riding along. */
const RIDE_IN = 170;
const RIDE_OUT = 190;

/** Radial falloff for the shadows and halos. */
function falloff(stops = [0, 1, 0.45, 0.6, 1, 0]) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (let i = 0; i < stops.length; i += 2)
    grad.addColorStop(stops[i]!, `rgba(255,255,255,${stops[i + 1]})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export interface RidePose {
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
}

export class Traffic {
  readonly group = new THREE.Group();
  private readonly fleets = new Map<Model, Record<Level, ReturnType<typeof fleet>>>();
  /** Everything that casts a shadow. */
  readonly bodies: THREE.InstancedMesh[] = [];
  /** What each vehicle looks like, and who is aboard: nobody on some of the seats. */
  private readonly looks: { model: Model; colour: THREE.Color; aboard: (Look | null)[] }[] = [];
  private readonly at: THREE.Matrix4[] = [];
  private readonly steer: number[] = [];
  private readonly shadows: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly lamps: THREE.Points;
  private readonly texture = falloff();
  private readonly beam = lightMap(headlight);
  /** Round a lamp: bright at its heart, a faint haze further out. */
  private readonly halo = falloff([0, 0.9, 0.1, 0.42, 0.28, 0.13, 0.6, 0.03, 1, 0]);
  private readonly shown: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly seatAt = new THREE.Matrix4();
  private readonly tail = new THREE.Color();
  private riding: Vehicle | null = null;

  /** How high the road lies at (x, z): over the bridge it climbs. */
  surface: (x: number, z: number) => number = () => 0;
  /** Whether the visitor would notice something come or go at (x, z). */
  seen: (x: number, z: number) => boolean = () => false;

  /** Those of the highways, then those of the lanes. */
  private readonly all: readonly (Vehicle | LaneVehicle)[];

  private constructor(
    private readonly sim: TrafficSim,
    private readonly routes: readonly Route[],
    private readonly lanes: LaneSim,
  ) {
    this.all = [...sim.vehicles, ...lanes.vehicles];
    this.group.name = 'moving traffic';
    const add = (mesh: THREE.InstancedMesh, name: string) => {
      mesh.name = name;
      mesh.frustumCulled = false; // instances roam the whole city
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    };
    const rand = mulberry32(7731);
    const nth: Partial<Record<VehicleKind, number>> = {};
    for (const v of this.all) {
      const k = (nth[v.kind] = (nth[v.kind] ?? -1) + 1);
      const model = MODELS[v.kind][k % MODELS[v.kind].length]!;
      const colour = new THREE.Color(COLOURS[model][k % COLOURS[model].length]);
      const someone = () => dress(rand, rand() < 0.5 ? 'kurta' : rand() < 0.4 ? 'sari' : 'man');
      const aboard =
        v.kind === 'bike'
          ? [dress(rand, 'man'), rand() < 0.35 ? dress(rand, rand() < 0.5 ? 'kurta' : 'man') : null]
          : (SEATS[model] ?? []).map((_, i) =>
              i === 0 ? dress(rand, 'man') : rand() < 0.7 ? someone() : null,
            );
      this.looks[v.id] = { model, colour, aboard };
      this.at[v.id] = new THREE.Matrix4().makeScale(0, 0, 0);
    }
    for (const model of new Set(this.looks.map((l) => l.model))) {
      const most = this.looks.filter((l) => l.model === model).length;
      const pair = { near: fleet(model, 'near', most), far: fleet(model, 'far', most) };
      this.fleets.set(model, pair);
      for (const [level, { mesh }] of Object.entries(pair)) {
        add(mesh, `moving ${model}s ${level}`);
        mesh.userData.plain = level === 'far';
        this.bodies.push(mesh);
      }
    }

    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const n = this.all.length;
    this.shadows = add(
      new THREE.InstancedMesh(
        flat,
        new THREE.MeshBasicMaterial({
          map: this.texture,
          color: '#000000',
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetUnits: -10,
        }),
        n,
      ),
      'vehicle contact shadows',
    );
    this.beams = add(
      new THREE.InstancedMesh(
        flat,
        new THREE.MeshBasicMaterial({
          map: this.beam,
          color: '#ffe1b5',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          polygonOffset: true,
          polygonOffsetUnits: -12,
        }),
        n,
      ),
      'headlight pools',
    );
    this.shadows.renderOrder = 1;
    this.beams.renderOrder = 2;

    // Two lamps ahead and one glow behind each vehicle.
    const lampGeo = new THREE.BufferGeometry();
    for (const [name, size] of [
      ['position', 3],
      ['color', 3],
    ] as const)
      lampGeo.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(n * 3 * size), size).setUsage(
          THREE.DynamicDrawUsage,
        ),
      );
    this.lamps = new THREE.Points(
      lampGeo,
      new THREE.PointsMaterial({
        size: 1.9,
        map: this.halo,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.lamps.name = 'vehicle lamps';
    this.lamps.frustumCulled = false;
    this.lamps.renderOrder = 3;
    this.group.add(this.lamps);
  }

  /** Null when the mapped roads don't fit the junction plan: the streets then stay still. */
  static *steps(
    roads: readonly RoadLine[],
    lanes: readonly LaneLine[] = [],
  ): Steps<Traffic | null> {
    const routes = buildRoutes(roads);
    if (!routes) return null;
    const sim = new TrafficSim(routes, COUNT, mulberry32(20260));
    for (let t = -20; t < 0; t += 0.1) {
      yield;
      sim.step(0.1, t + cycleLength()); // queues already formed
    }
    yield;
    return new Traffic(sim, routes, new LaneSim(lanes, IN_LANES, COUNT, mulberry32(515)));
  }

  /** Whether (x, z) lies in the path of moving vehicles. */
  static lanes(roads: readonly RoadLine[]): ((x: number, z: number) => boolean) | null {
    const routes = buildRoutes(roads);
    if (!routes) return null;
    const cells = new Set<string>();
    const p: [number, number] = [0, 0];
    for (const r of routes)
      for (let s = 0; s <= r.path.length; s++) {
        const [x, z] = r.path.at(s, p);
        for (let i = -2; i <= 2; i++)
          for (let j = -2; j <= 2; j++) cells.add(`${Math.round(x) + i},${Math.round(z) + j}`);
      }
    return (x, z) => cells.has(`${Math.round(x)},${Math.round(z)}`);
  }

  /** `busy` 0–1: how much of the traffic is out at this hour. */
  update(
    dt: number,
    time: number,
    night: number,
    walker: { x: number; z: number } | null,
    busy = 1,
    rider: readonly Obstacle[] = [],
    eye: THREE.Vector3 | null = null,
    sharp = 1,
    /** What the visitor looks at: the lanes there are busy. */
    about: { x: number; z: number } = eye ?? { x: 0, z: 0 },
  ) {
    this.sim.busy = this.lanes.busy = busy;
    this.lanes.seen = this.seen;
    this.sim.rider = this.lanes.rider = rider;
    this.sim.walker = this.lanes.walker = walker ? { ...walker, r: 0.35 } : null;
    for (let left = dt; left > 1e-4; left -= 0.05) {
      const h = Math.min(0.05, left);
      this.sim.step(h, time);
      this.lanes.step(h, about.x, about.z);
    }
    const on = THREE.MathUtils.smoothstep(night, 0.15, 0.6);
    vehicleLamps.uLampsOn.value = on;
    for (const pair of this.fleets.values()) pair.near.mesh.count = pair.far.mesh.count = 0;
    const lampPos = this.lamps.geometry.getAttribute('position') as THREE.BufferAttribute;
    const lampCol = this.lamps.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (const v of this.all) {
      const { length, half } = VEHICLES[v.kind];
      const i = v.id;
      const { model, colour } = this.looks[i]!;
      // They come and go at the road ends, out in the fields, or where nobody looks.
      const far = eye ? Math.hypot(v.x - eye.x, eye.y, v.z - eye.z) : 0;
      let size: number;
      if ('fade' in v) size = this.shown[i] = v.parked ? 0 : v.fade;
      else {
        const edge = Math.min(v.s, v.route.path.length - v.s) - length / 2;
        const out = v === this.riding || !this.sim.resting(v) || this.seen(v.x, v.z);
        const shown = (this.shown[i] = THREE.MathUtils.clamp(
          (this.shown[i] ?? +out) + (out ? dt : -dt) / 0.8,
          0,
          1,
        ));
        if (shown === 0) v.parked = true;
        size = v.parked ? 0 : THREE.MathUtils.clamp(edge / HAZE, 0, 1) * shown;
      }
      if (far > SIGHT) size = 0;
      const round = far < SHADED ? size : 0;
      const front = this.surface(v.x + v.dx * length * 0.4, v.z + v.dz * length * 0.4);
      const back = this.surface(v.x - v.dx * length * 0.4, v.z - v.dz * length * 0.4);
      const road = (front + back) / 2;
      const rise = (front - back) / (length * 0.8);
      const flat = 1 / Math.hypot(1, rise);
      const climb = rise * flat;
      // Columns: local x along the heading and up the slope, y up from the road, z to its right.
      const frame = (sx: number, sy: number, sz: number, y: number, fwd: number) =>
        this.m.set(
          v.dx * flat * sx, -v.dx * climb * sy, -v.dz * sz, v.x + v.dx * fwd,
          climb * sx, flat * sy, 0, road + y + rise * fwd,
          v.dz * flat * sx, -v.dz * climb * sy, v.dx * sz, v.z + v.dz * fwd,
          0, 0, 0, 1,
        ); // prettier-ignore
      const put = (
        mesh: THREE.InstancedMesh,
        at: number,
        sx: number,
        sy: number,
        sz: number,
        y: number,
        fwd: number,
      ) => mesh.setMatrixAt(at, frame(sx, sy, sz, y, fwd));
      const was = this.at[i]!;
      if (size > 0) {
        // How far the front wheels are turned: the bend of the road just covered.
        const moved = Math.hypot(v.x - was.elements[12], v.z - was.elements[14]);
        if (moved > 0.004 && moved < 2) {
          const { 0: ox, 2: oz } = was.elements;
          const bend = Math.atan2(ox * v.dz - oz * v.dx, ox * v.dx + oz * v.dz) / moved;
          const to = THREE.MathUtils.clamp(Math.atan(bend * length * 0.6), -0.45, 0.45);
          this.steer[i] = THREE.MathUtils.lerp(this.steer[i] ?? 0, to, Math.min(1, moved * 0.4));
        }
        const { mesh, drive } = this.fleets.get(model)![far < NEAR * sharp ? 'near' : 'far'];
        const k = mesh.count++;
        put(mesh, k, 1, 1, 1, 0.07, 0);
        mesh.setColorAt(k, colour);
        drive.setXYZW(k, v.s, this.steer[i] ?? 0, v.braking ? 1 : 0, 1 - size);
      }
      was.copy(frame(1, 1, 1, 0.07, 0));
      put(this.shadows, i, (length + 1.1) * round, 1, (half * 2 + 1.1) * round, 0.09, 0);
      put(this.beams, i, 14 * size, 1, (half * 2 + 4) * size, 0.1, length / 2 + 6.6 * size);
      const y = (v.kind === 'bus' ? 0.95 : 0.85) + road;
      const spread = v.kind === 'bike' || v.kind === 'tempo' ? 0 : half * 0.72;
      for (const [j, side] of [
        [0, 1],
        [1, -1],
      ] as const) {
        lampPos.setXYZ(
          i * 3 + j,
          v.x + v.dx * (length / 2 + 0.12) - v.dz * spread * side,
          size > 0.5 ? y + rise * length * 0.5 : -50,
          v.z + v.dz * (length / 2 + 0.12) + v.dx * spread * side,
        );
        lampCol.setXYZ(i * 3 + j, 1, 0.9, 0.72);
      }
      lampPos.setXYZ(
        i * 3 + 2,
        v.x - v.dx * (length / 2 + 0.12),
        size > 0.5 ? y - rise * length * 0.5 : -50,
        v.z - v.dz * (length / 2 + 0.12),
      );
      this.tail.setRGB(1, 0.07, 0.04).multiplyScalar(v.braking ? 1 : 0.4);
      lampCol.setXYZ(i * 3 + 2, this.tail.r, this.tail.g, this.tail.b);
    }
    for (const pair of this.fleets.values())
      for (const { mesh, drive } of [pair.near, pair.far]) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
        drive.needsUpdate = true;
      }
    this.shadows.instanceMatrix.needsUpdate = this.beams.instanceMatrix.needsUpdate = true;
    lampPos.needsUpdate = lampCol.needsUpdate = true;
    (this.lamps.material as THREE.PointsMaterial).opacity = on;
    (this.beams.material as THREE.MeshBasicMaterial).opacity = 0.22 * on;
    (this.shadows.material as THREE.MeshBasicMaterial).opacity = 0.55 - 0.25 * night;
    this.lamps.visible = this.beams.visible = on > 0.01;
  }

  /** Seat the people on whatever is in sight. */
  seat(crowd: Crowd, eye: THREE.Vector3, range: number) {
    for (const v of this.all) {
      if (v.parked || this.shown[v.id]! < 0.5) continue;
      if (Math.hypot(v.x - eye.x, eye.y, v.z - eye.z) > range) continue;
      const { model, aboard } = this.looks[v.id]!;
      const at = this.at[v.id]!;
      aboard.forEach((look, i) => {
        if (!look) return;
        const seat = SEATS[model]?.[i];
        if (!seat) return crowd.place(look, at, i ? 'pillion' : 'ride', true);
        this.seatAt.makeRotationY(seat.yaw).setPosition(seat.x, seat.y, seat.z).premultiply(at);
        crowd.place(look, this.seatAt, 'seat');
      });
    }
  }

  // ------------------------------------------------------------------------ riding along

  /**
   * Hop on a tempo at the edge of town. Picks the road whose light will be green, or next
   * to turn green, by the time the tempo reaches it.
   */
  board(time: number): boolean {
    const v = this.riding ?? this.sim.vehicles.find((o) => o.kind === 'tempo');
    if (!v) return false;
    const last = v === this.riding ? v.route.to : null;
    let best: Route | null = null;
    let wait = Infinity;
    for (const route of this.routes) {
      if (route.from === last) continue; // see a different street this time
      const arrive = time + RIDE_IN / VEHICLES.tempo.speed;
      let t = 0;
      while (t < cycleLength() && signalState(arrive + t).vehicle[route.from] !== 'green') t += 0.5;
      const cost = t + ((route.path.length * 7 + route.outLane * 3 + time) % 5);
      if (cost < wait) {
        wait = cost;
        best = route;
      }
    }
    if (!best) return false;
    this.sim.place(v, best, Math.max(4, best.stopAt - RIDE_IN));
    this.riding = v;
    return true;
  }

  leave() {
    this.riding = null;
  }

  /** Where the ridden tempo is, or null when not riding. */
  ride(): RidePose | null {
    return this.riding;
  }

  /** The tempo has left town: time to board another. */
  rideOver(): boolean {
    const v = this.riding;
    return (
      !!v && (v.parked || v.s > Math.min(v.route.clearAt + RIDE_OUT, v.route.path.length - 12))
    );
  }

  /** The rules of these roads, for a visitor who rides among the traffic. */
  rules() {
    return new BikeRules(this.routes);
  }

  /** Positions for the map: x, z pairs of everything on the road. */
  *positions(): Generator<Vehicle | LaneVehicle> {
    for (const v of this.all) if (!v.parked) yield v;
  }

  dispose() {
    this.texture?.dispose();
    this.beam.dispose();
    this.halo?.dispose();
  }
}
