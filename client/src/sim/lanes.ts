import { Path, type XZ } from './routes';
import { VEHICLES, type Obstacle, type VehicleKind } from './traffic';

/**
 * Traffic in the lanes behind the highways: motorbikes, electric rickshaws and now and then
 * a car, each on a walk of its own through the real street network, on the left. Only the
 * streets round the visitor have any: who gets too far away starts again somewhere nearer,
 * out of a side street. So the city is busy wherever one looks, for the price of one place.
 */

export interface LaneLine {
  pts: readonly number[];
  w: number;
}

export interface LaneVehicle {
  id: number;
  kind: VehicleKind;
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Metres ridden, for the wheels. */
  s: number;
  speed: number;
  braking: boolean;
  parked: boolean;
  /** 0 gone … 1 fully there. */
  fade: number;
}

interface Rider extends LaneVehicle {
  path: Path | null;
  stuck: number;
  push: number;
  /** Moved over for someone coming the other way, metres. */
  aside: number;
  pace: number;
}

const SHARE: readonly [VehicleKind, number][] = [
  ['bike', 0.62],
  ['tempo', 0.2],
  ['car', 0.14],
  ['microbus', 0.04],
];
const NEAR = 45;
const FAR = 230;
const GONE = 300;
const CELL = 60;

interface Node {
  x: number;
  z: number;
  links: { to: Node; w: number }[];
}

export class LaneSim {
  readonly vehicles: LaneVehicle[] = [];
  walker: Obstacle | null = null;
  rider: readonly Obstacle[] = [];
  busy = 1;
  private readonly riders: Rider[] = [];
  private readonly nodes = new Map<string, Node>();
  private readonly cells = new Map<string, Node[]>();
  private readonly p: [number, number] = [0, 0];
  private readonly q: [number, number] = [0, 0];
  private lastX = Infinity;
  private lastZ = 0;

  constructor(
    lanes: readonly LaneLine[],
    count: number,
    firstId: number,
    private readonly rand: () => number,
  ) {
    for (const { pts, w } of lanes) {
      let last: Node | null = null;
      for (let i = 0; i < pts.length; i += 2) {
        const n = this.node(pts[i]!, pts[i + 1]!);
        if (last && last !== n) {
          last.links.push({ to: n, w });
          n.links.push({ to: last, w });
        }
        last = n;
      }
    }
    for (const n of this.nodes.values()) {
      const k = `${Math.floor(n.x / CELL)},${Math.floor(n.z / CELL)}`;
      (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(n);
    }
    for (let i = 0; i < count; i++) {
      let share = (i * 0.618034 + 0.31) % 1;
      const kind = (SHARE.find(([, p]) => (share -= p) < 0) ?? SHARE[0]!)[0];
      this.riders.push({
        id: firstId + i,
        kind,
        x: 0,
        z: 0,
        dx: 1,
        dz: 0,
        s: 0,
        speed: 0,
        braking: false,
        parked: true,
        fade: 0,
        path: null,
        stuck: 0,
        push: 0,
        aside: 0,
        pace: VEHICLES[kind].speed * (0.48 + rand() * 0.2),
      });
    }
    this.vehicles = this.riders;
  }

  private node(x: number, z: number) {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`;
    return this.nodes.get(k) ?? this.nodes.set(k, { x, z, links: [] }).get(k)!;
  }

  /** Whether this one stays at home at the present hour. */
  private resting(v: Rider) {
    return ((v.id * 0.618034) % 1) >= this.busy;
  }

  /** A ride of some 400 metres from a corner at a fitting distance, or null. */
  private ride(kind: VehicleKind, x: number, z: number, near: number): Path | null {
    const reach = Math.ceil(FAR / CELL);
    const cx = Math.floor(x / CELL) + Math.floor((this.rand() * 2 - 1) * reach);
    const cz = Math.floor(z / CELL) + Math.floor((this.rand() * 2 - 1) * reach);
    const list = this.cells.get(`${cx},${cz}`);
    if (!list) return null;
    let at = list[Math.floor(this.rand() * list.length)]!;
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < near || d > FAR || !at.links.length) return null;
    const big = kind === 'car' || kind === 'microbus';
    const line: XZ[] = [[at.x, at.z]];
    let from: Node | null = null;
    let [dx, dz] = [0, 0];
    let long = 0;
    while (long < 420) {
      const ways: { to: Node; w: number; k: number }[] = at.links
        .filter((l) => l.to !== from && (!big || l.w >= 4.5))
        .map((l) => {
          const len = Math.hypot(l.to.x - at.x, l.to.z - at.z) || 1;
          const on = ((l.to.x - at.x) * dx + (l.to.z - at.z) * dz) / len;
          return { ...l, k: long && on < -0.5 ? 0 : 0.35 + this.rand() + on * 0.55 };
        })
        .filter((l) => l.k > 0);
      if (!ways.length) break;
      const next = ways.reduce((a, b) => (b.k > a.k ? b : a));
      const len = Math.hypot(next.to.x - at.x, next.to.z - at.z) || 1;
      [dx, dz] = [(next.to.x - at.x) / len, (next.to.z - at.z) / len];
      from = at;
      at = next.to;
      line.push([at.x, at.z]);
      long += len;
    }
    if (long < 60) return null;
    const off = big ? 0.75 : 1.1;
    return new Path(left(line, off), 4);
  }

  /** Free road ahead, up to `look` metres. */
  private ahead(v: Rider, look: number) {
    const me = VEHICLES[v.kind];
    const front = v.s + me.length / 2;
    let gap = look;
    const probe = (x: number, z: number, r: number) => {
      for (let d = 0; d < gap; d += 0.9) {
        const [px, pz] = v.path!.at(front + d, this.p);
        if ((px - x) ** 2 + (pz - z) ** 2 < r * r) gap = d;
      }
    };
    if (this.walker && Math.hypot(this.walker.x - v.x, this.walker.z - v.z) < look + 3)
      probe(this.walker.x, this.walker.z, me.half + this.walker.r + 0.35);
    for (const o of this.rider)
      if (Math.hypot(o.x - v.x, o.z - v.z) < look + 3) probe(o.x, o.z, me.half + o.r + 0.35);
    v.aside *= 0.94;
    for (const o of this.riders) {
      if (o === v || o.parked) continue;
      const [rx, rz] = [o.x - v.x, o.z - v.z];
      const it = VEHICLES[o.kind];
      if (Math.abs(rx) + Math.abs(rz) > look + 8) continue;
      const along = rx * v.dx + rz * v.dz;
      if (along < 0) continue;
      const same = v.dx * o.dx + v.dz * o.dz;
      if (same < -0.5) {
        // Someone coming: both keep to their own side a little more.
        if (along < 16) v.aside = Math.min(0.5, v.aside + 0.05);
        continue;
      }
      if (v.push > 0 || (same < 0.5 && o.id > v.id)) continue;
      probe(o.x, o.z, me.half + it.half + 0.25 + (same > 0.5 ? it.length * 0.3 : 0.4));
    }
    return gap;
  }

  /** `x`, `z`: where the visitor is, or looks at. */
  step(dt: number, x: number, z: number) {
    // After a jump across the city the streets there are busy at once, not from the corners.
    const jumped = Math.hypot(x - this.lastX, z - this.lastZ) > 200;
    this.lastX = x;
    this.lastZ = z;
    let starts = jumped ? 60 : 2;
    for (const v of this.riders) {
      if (jumped && Math.hypot(v.x - x, v.z - z) > FAR) v.path = null;
      if (!v.path) {
        v.parked = true;
        if (this.resting(v) || starts-- <= 0) continue;
        let path: Path | null = null;
        for (let k = 0; k < (jumped ? 8 : 2) && !path; k++)
          path = this.ride(v.kind, x, z, jumped ? 12 : NEAR);
        if (!path) continue;
        v.path = path;
        v.s = jumped ? this.rand() * path.length * 0.5 + 2 : 2;
        v.speed = v.pace * 0.7;
        v.fade = v.stuck = v.push = v.aside = 0;
        this.pose(v);
        if (this.taken(v)) v.path = null;
        v.parked = !v.path;
        continue;
      }
      const left2 = v.path.length - v.s;
      const away = Math.hypot(v.x - x, v.z - z);
      const leaving = left2 < 7 || away > GONE || this.resting(v);
      v.fade = Math.min(1, Math.max(0, v.fade + (leaving ? -dt : dt) / 0.9));
      if ((leaving && v.fade === 0) || left2 < 1) {
        v.path = null;
        v.parked = true;
        continue;
      }
      const [ax, az] = v.path.at(v.s + 7, this.p);
      const [bx, bz] = v.path.at(v.s + 9, this.q);
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const bend = 1 - ((bx - ax) * v.dx + (bz - az) * v.dz) / l;
      const wish = Math.max(2, v.pace * (1 - Math.min(0.62, bend * 1.6)));
      const look = 4 + v.speed * 1.8;
      const gap = this.ahead(v, look);
      let a = 1.8 * (1 - (v.speed / wish) ** 3);
      if (gap < look) a -= 1.8 * ((1.1 + v.speed * 1.0) / Math.max(0.15, gap)) ** 2;
      a = Math.max(-8, a);
      v.braking = a < -0.7 || v.speed < 0.2;
      v.speed = Math.max(0, v.speed + a * dt);
      v.stuck = v.speed < 0.2 ? v.stuck + dt : 0;
      if (v.stuck > 5) v.push = 2.5;
      v.push = Math.max(0, v.push - dt);
      v.s += v.speed * dt;
      this.pose(v);
    }
  }

  private taken(v: Rider) {
    return (
      this.riders.some((o) => o !== v && !o.parked && Math.hypot(o.x - v.x, o.z - v.z) < 7) ||
      this.rider.some((o) => Math.hypot(o.x - v.x, o.z - v.z) < 10)
    );
  }

  private pose(v: Rider) {
    const reach = VEHICLES[v.kind].length * 0.35;
    const [ax, az] = v.path!.at(v.s - reach, this.p);
    const [bx, bz] = v.path!.at(v.s + reach, this.q);
    const l = Math.hypot(bx - ax, bz - az);
    if (l > 1e-3) {
      v.dx = (bx - ax) / l;
      v.dz = (bz - az) / l;
    }
    v.x = (ax + bx) / 2 + v.dz * v.aside;
    v.z = (az + bz) / 2 - v.dx * v.aside;
  }
}

/** The line moved `by` metres to the left of travel, a point every few metres. */
function left(line: readonly XZ[], by: number): XZ[] {
  const fine: XZ[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
    for (let k = 0; k < n; k++)
      fine.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  fine.push(line.at(-1)!);
  return fine.map((p, i) => {
    const a = fine[Math.max(0, i - 1)]!;
    const b = fine[Math.min(fine.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / l) * by, p[1] - ((b[0] - a[0]) / l) * by];
  });
}
