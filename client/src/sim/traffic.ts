import type { Route } from './routes';
import { signalState } from './signals';

/**
 * Moving traffic: every vehicle follows one route, keeps its distance from whatever is on
 * the road ahead (Intelligent Driver Model), stops at the chowk's signals and gives way
 * inside the junction to whoever entered it first. Deterministic for a given seed.
 */

export type VehicleKind = 'bike' | 'tempo' | 'car' | 'microbus' | 'bus';

export const VEHICLES: Record<
  VehicleKind,
  { length: number; half: number; speed: number; share: number }
> = {
  bike: { length: 2, half: 0.42, speed: 10, share: 0.4 },
  tempo: { length: 2.9, half: 0.7, speed: 7.5, share: 0.25 },
  car: { length: 4.3, half: 0.9, speed: 10.5, share: 0.2 },
  microbus: { length: 5, half: 0.97, speed: 9.5, share: 0.09 },
  bus: { length: 10, half: 1.24, speed: 8.5, share: 0.06 },
};

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  route: Route;
  /** Centre of the vehicle, metres along its route. */
  s: number;
  speed: number;
  x: number;
  z: number;
  /** Unit heading. */
  dx: number;
  dz: number;
  /** Order of entry into the junction; Infinity until it passes the stop line. */
  entered: number;
  /** Seconds spent blocked inside the junction, and left to push on through. */
  stuck: number;
  push: number;
  braking: boolean;
  /** Waiting at the end of a road for room to come back in. */
  parked: boolean;
}

export interface Obstacle {
  x: number;
  z: number;
  r: number;
  /** Metres per second, for something that moves along with the traffic. */
  vx?: number;
  vz?: number;
}

const ACCEL = 2.2;
const BRAKE = 3.2;
const HEADWAY = 1.1; // seconds
const GAP = 1.4; // metres between bumpers at rest
const JUNCTION_SPEED = 6.5;
const KINDS = Object.keys(VEHICLES) as VehicleKind[];

export class TrafficSim {
  readonly vehicles: Vehicle[] = [];
  /** Someone on foot: vehicles stop for them. */
  walker: Obstacle | null = null;
  /** The visitor's motorbike, as a circle for each end: vehicles follow it and stop for it. */
  rider: readonly Obstacle[] = [];
  /** Share of the vehicles out on the road, 0–1; parked ones above it stay away. */
  busy = 1;
  private entries = 0;
  private readonly p: [number, number] = [0, 0];
  private readonly q: [number, number] = [0, 0];

  constructor(
    private readonly routes: readonly Route[],
    count: number,
    private readonly rand: () => number,
  ) {
    for (let i = 0; i < count; i++) {
      const kind = this.pickKind(i, count);
      const v: Vehicle = {
        id: i,
        kind,
        route: routes[0]!,
        s: 0,
        speed: VEHICLES[kind].speed * 0.8,
        x: 0,
        z: 0,
        dx: 1,
        dz: 0,
        entered: Infinity,
        stuck: 0,
        push: 0,
        braking: false,
        parked: true,
      };
      // Spread along the roads, clear of the junction and of each other.
      for (let k = 0; k < 40 && v.parked; k++) {
        const route = this.pickRoute(kind);
        const leaving = rand() < 0.5;
        const s = leaving
          ? route.clearAt + 8 + rand() * (route.path.length - route.clearAt - 20)
          : 8 + rand() * (route.stopAt - 20);
        if (this.roomAt(route, s, VEHICLES[kind].length)) this.place(v, route, s);
      }
      this.vehicles.push(v);
    }
  }

  /** Whether this vehicle is off the road at the present level of traffic. */
  resting(v: Vehicle) {
    // Spread the order over the kinds: ids run through them one after another.
    return ((v.id * 0.618034) % 1) >= this.busy;
  }

  private pickKind(i: number, count: number): VehicleKind {
    // Shares are filled exactly, so every load has buses and tempos.
    let at = (i + 0.5) / count;
    for (const k of KINDS) {
      if (at < VEHICLES[k].share) return k;
      at -= VEHICLES[k].share;
    }
    return 'bike';
  }

  private pickRoute(kind: VehicleKind): Route {
    for (;;) {
      const r = this.routes[Math.floor(this.rand() * this.routes.length)]!;
      // Buses keep to the median lanes, where there is room for them to turn.
      if (kind === 'bus' && (r.tight || (!r.free && (r.inLane > 0 || r.outLane > 0)))) continue;
      return r;
    }
  }

  place(v: Vehicle, route: Route, s: number) {
    v.route = route;
    v.s = s;
    v.entered = s > route.stopAt ? ++this.entries : Infinity;
    v.stuck = v.push = 0;
    v.speed = VEHICLES[v.kind].speed * 0.8;
    v.parked = false;
    this.pose(v);
  }

  private roomAt(route: Route, s: number, length: number, ignore?: Vehicle) {
    const [x, z] = route.path.at(s, this.p);
    if (this.rider.some((o) => Math.hypot(o.x - x, o.z - z) < length / 2 + 6)) return false;
    return this.vehicles.every(
      (o) =>
        o === ignore ||
        o.parked ||
        Math.hypot(o.x - x, o.z - z) > (length + VEHICLES[o.kind].length) / 2 + 4,
    );
  }

  private pose(v: Vehicle) {
    const reach = VEHICLES[v.kind].length * 0.35;
    const [ax, az] = v.route.path.at(v.s - reach, this.p);
    const [bx, bz] = v.route.path.at(v.s + reach, this.q);
    v.x = (ax + bx) / 2;
    v.z = (az + bz) / 2;
    const len = Math.hypot(bx - ax, bz - az);
    if (len > 1e-3) {
      v.dx = (bx - ax) / len;
      v.dz = (bz - az) / len;
    }
  }

  /** Free road ahead of the front bumper, up to `look` metres, and the speed at its end. */
  private ahead(v: Vehicle, look: number): { gap: number; speed: number } {
    const me = VEHICLES[v.kind];
    const front = v.s + me.length / 2;
    let gap = look;
    let speed = Infinity;
    const probe = (x: number, z: number, r: number, vs: number) => {
      for (let d = 0; d < gap; d += 1.2) {
        const [px, pz] = v.route.path.at(front + d, this.p);
        if ((px - x) ** 2 + (pz - z) ** 2 < r * r) {
          gap = d;
          speed = vs;
          return;
        }
      }
    };
    const meet = ({ x, z, r, vx = 0, vz = 0 }: Obstacle) => {
      if (Math.hypot(x - v.x, z - v.z) < look + me.length / 2)
        probe(x, z, me.half + r + 0.4, Math.max(0, vx * v.dx + vz * v.dz));
    };
    if (this.walker) meet(this.walker);
    this.rider.forEach(meet);
    if (v.push > 0) return { gap, speed };
    for (const o of this.vehicles) {
      if (o === v || o.parked) continue;
      const rx = o.x - v.x;
      const rz = o.z - v.z;
      const it = VEHICLES[o.kind];
      if (rx * rx + rz * rz > (look + (me.length + it.length) / 2 + 1) ** 2) continue;
      const along = rx * v.dx + rz * v.dz;
      if (along < -it.length / 2) continue; // behind us
      const same = v.dx * o.dx + v.dz * o.dz;
      if (same > 0.5) {
        // Side by side and merging: whoever's nose is in front goes first.
        const lead = along + (it.length - me.length) / 2;
        if (lead < 0 || (lead === 0 && o.id > v.id)) continue;
      } else if (o.entered > v.entered) continue; // they came in after us and give way
      const reach = me.half + it.half + 0.3;
      const n = Math.max(1, Math.round(it.length / 1.8));
      for (let k = 0; k < n; k++) {
        const off = n === 1 ? 0 : (k / (n - 1) - 0.5) * (it.length - it.half);
        probe(o.x + o.dx * off, o.z + o.dz * off, reach, Math.max(0, same) * o.speed);
      }
    }
    return { gap, speed };
  }

  /** Advance by `dt` seconds; `time` is the signals' clock. */
  step(dt: number, time: number) {
    const { vehicle: lights, walk } = signalState(time);
    for (const v of this.vehicles) {
      const kind = VEHICLES[v.kind];
      if (v.parked) {
        if (this.resting(v)) continue;
        const route = this.pickRoute(v.kind);
        if (this.roomAt(route, kind.length / 2, kind.length)) this.place(v, route, kind.length / 2);
        continue;
      }
      const { route } = v;
      const inside = v.s > route.stopAt - 12 && v.s < route.clearAt;
      const wish = inside ? Math.min(kind.speed, JUNCTION_SPEED) : kind.speed;
      const { gap: road, speed: lead } = this.ahead(v, 6 + v.speed * 2.6);
      let gap = lead === Infinity ? Infinity : road;
      let leadSpeed = lead === Infinity ? wish : lead;
      const toLine = route.stopAt - (v.s + kind.length / 2);
      if (route.free) {
        // The left lane keeps moving on red, but gives way to people on either zebra.
        if (walk !== 'stop')
          for (const line of route.yields) {
            const left = line - (v.s + kind.length / 2);
            if (left > -0.8 && left < gap && left > (v.speed * v.speed) / (2 * 4.5)) {
              gap = Math.max(0, left);
              leadSpeed = 0;
            }
          }
      } else if (toLine > -0.8 && v.entered === Infinity) {
        const light = lights[route.from];
        const canStop = toLine > (v.speed * v.speed) / (2 * 4.5);
        if ((light === 'red' || (light === 'amber' && canStop)) && toLine < gap) {
          gap = Math.max(0, toLine);
          leadSpeed = 0;
        }
      }
      let a = ACCEL * (1 - (v.speed / wish) ** 4);
      if (gap < Infinity) {
        const want =
          GAP +
          Math.max(
            0,
            v.speed * HEADWAY + (v.speed * (v.speed - leadSpeed)) / (2 * Math.sqrt(ACCEL * BRAKE)),
          );
        a -= ACCEL * (want / Math.max(gap, 0.1)) ** 2;
      }
      a = Math.max(a, -9);
      v.braking = a < -0.6 || v.speed < 0.3;
      v.speed = Math.max(0, v.speed + a * dt);
      v.s += v.speed * dt;
      if (v.entered === Infinity && v.s + kind.length / 2 > route.stopAt + 0.8)
        v.entered = ++this.entries;
      // Failsafe: a knot in the middle of the junction works itself loose.
      const crossing = v.s > route.stopAt && v.s < route.clearAt + 10;
      v.stuck = crossing && v.speed < 0.25 ? v.stuck + dt : 0;
      if (v.stuck > 7) v.push = 2.5;
      v.push = Math.max(0, v.push - dt);
      if (v.s >= route.path.length - kind.length / 2) v.parked = true;
      this.pose(v);
    }
  }
}
