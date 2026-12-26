import { Path, type XZ } from './routes';
import { VEHICLES, type Obstacle, type VehicleKind } from './traffic';

/**
 * Traffic in the lanes behind the highways: motorbikes, electric rickshaws and now and then
 * a car, each on a walk of its own through the real street network, on the left. Only the
 * streets round the visitor have any: who gets too far away starts again somewhere nearer,
 * out of sight. So the city is busy wherever one looks, for the price of one place. Nobody
 * comes or goes before the visitor's eyes: a ride goes on, never into a dead end, until it is
 * far away or behind them.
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
  /** The corners it goes by, the last two of them as part of the network. */
  line: XZ[];
  from: Node | null;
  to: Node | null;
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
/** Cars and minibuses need a lane this wide. */
const WIDE = 4.5;
/** The way is worked out this far, and further when less than MORE of it is left. */
const AHEAD = 420;
const MORE = 60;

interface Node {
  x: number;
  z: number;
  links: { to: Node; w: number }[];
  /** Whether one can ride on from here for ever, and with something wide. */
  through: boolean;
  throughWide: boolean;
}

export class LaneSim {
  readonly vehicles: LaneVehicle[] = [];
  walker: Obstacle | null = null;
  rider: readonly Obstacle[] = [];
  busy = 1;
  /** Whether the visitor would notice something come or go at (x, z). */
  seen: (x: number, z: number) => boolean = () => false;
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
    this.prune('through', 0);
    this.prune('throughWide', WIDE);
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
        line: [],
        from: null,
        to: null,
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
    return this.nodes.get(k) ?? (this.nodes.set(k, { x, z, links: [], through: true, throughWide: true }).get(k)!);
  }

  /** Take away the dead ends, and what is a dead end without them. */
  private prune(way: 'through' | 'throughWide', width: number) {
    const open = (n: Node) =>
      new Set(n.links.filter((l) => l.to[way] && l.w >= width).map((l) => l.to)).size;
    const check = [...this.nodes.values()];
    for (let n = check.pop(); n; n = check.pop()) {
      if (!n[way] || open(n) > 1) continue;
      n[way] = false;
      for (const l of n.links) if (l.to[way]) check.push(l.to);
    }
  }

  /** Whether this one stays at home at the present hour. */
  private resting(v: Rider) {
    return ((v.id * 0.618034) % 1) >= this.busy;
  }

  /** Set out from a corner at a fitting distance; false where there is none just now. */
  private ride(v: Rider, x: number, z: number, near: number): boolean {
    const reach = Math.ceil(FAR / CELL);
    const cx = Math.floor(x / CELL) + Math.floor((this.rand() * 2 - 1) * reach);
    const cz = Math.floor(z / CELL) + Math.floor((this.rand() * 2 - 1) * reach);
    const list = this.cells.get(`${cx},${cz}`);
    if (!list) return false;
    const at = list[Math.floor(this.rand() * list.length)]!;
    const d = Math.hypot(at.x - x, at.z - z);
    if (d < near || d > FAR || !at[wayOf(v)] || (near > 12 && this.seen(at.x, at.z))) return false;
    v.line = [[at.x, at.z]];
    v.from = null;
    v.to = at;
    this.goOn(v);
    return true;
  }

  /** Choose the next few hundred metres, at every corner rather straight on than round it. */
  private goOn(v: Rider) {
    const way = wayOf(v);
    const width = way === 'throughWide' ? WIDE : 0;
    let at = v.to!;
    let [dx, dz] = [0, 0];
    if (v.from) {
      const len = Math.hypot(at.x - v.from.x, at.z - v.from.z) || 1;
      [dx, dz] = [(at.x - v.from.x) / len, (at.z - v.from.z) / len];
    }
    for (let long = 0; long < AHEAD;) {
      let next: Node | null = null;
      let best = -Infinity;
      for (const l of at.links) {
        if (l.to === v.from || !l.to[way] || l.w < width) continue;
        const len = Math.hypot(l.to.x - at.x, l.to.z - at.z) || 1;
        const on = v.from ? ((l.to.x - at.x) * dx + (l.to.z - at.z) * dz) / len : 0;
        // Doubling back only where there is nothing else.
        const k = (on < -0.5 ? -9 : 0.35) + this.rand() + on * 0.55;
        if (k > best) [best, next] = [k, l.to];
      }
      if (!next) break;
      const len = Math.hypot(next.x - at.x, next.z - at.z) || 1;
      [dx, dz] = [(next.x - at.x) / len, (next.z - at.z) / len];
      v.from = at;
      v.to = at = next;
      v.line.push([at.x, at.z]);
      long += len;
    }
    v.path = new Path(left(v.line, way === 'throughWide' ? 0.75 : 1.1), 4);
  }

  /** Nearly there: the way goes on. What lies well behind is forgotten. */
  private extend(v: Rider) {
    const old = v.path!;
    let back = 0;
    let keep = v.line.length - 1;
    const behind = old.length - v.s + 30;
    while (keep > 0 && back < behind) {
      const [a, b] = [v.line[keep]!, v.line[--keep]!];
      back += Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
    v.line = v.line.slice(keep);
    const [x, z] = old.at(v.s, this.p);
    this.goOn(v);
    // The same spot on the new way, which begins with the last stretch of the old one.
    v.s = v.path!.nearest(x, z, back + 20);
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
        let out = false;
        for (let k = 0; k < (jumped ? 8 : 4) && !out; k++) out = this.ride(v, x, z, jumped ? 12 : NEAR);
        if (!out) continue;
        v.s = jumped ? this.rand() * AHEAD * 0.5 + 2 : 2;
        v.speed = v.pace * 0.7;
        v.fade = v.stuck = v.push = v.aside = 0;
        this.pose(v);
        if (this.taken(v)) v.path = null;
        v.parked = !v.path;
        continue;
      }
      if (v.path.length - v.s < MORE) this.extend(v);
      const away = Math.hypot(v.x - x, v.z - z);
      const leaving = away > GONE || (this.resting(v) && !this.seen(v.x, v.z));
      v.fade = Math.min(1, Math.max(0, v.fade + (leaving ? -dt : dt) / 0.9));
      if (leaving && v.fade === 0) {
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

const wayOf = (v: LaneVehicle) =>
  v.kind === 'car' || v.kind === 'microbus' ? 'throughWide' : 'through';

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
