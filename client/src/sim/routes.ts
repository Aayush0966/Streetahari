import type { Approach } from './signals';

/**
 * Lanes through Itahari Chowk for the moving traffic: each of the four highway arms is
 * chained outwards from the mapped roads, offset into left-hand lanes that fit between the
 * modelled medians, and joined across the junction by a curve that circulates clockwise
 * round the island (Nepal drives on the left). Left turns have a lane of their own that
 * never enters the junction. Pure geometry in (x, z) metres.
 */

export type XZ = readonly [number, number];
export interface RoadLine {
  cls: string;
  pts: number[];
}

/** A smooth path resampled every metre, so `at(s)` is one array lookup. */
export class Path {
  readonly length: number;
  private readonly xz: Float32Array;

  constructor(points: readonly XZ[], smoothing = 3) {
    let pts = resample(points, 1);
    for (let k = 0; k < smoothing; k++) pts = soften(pts, 3);
    pts = resample(pts, 1);
    this.xz = new Float32Array(pts.length * 2);
    pts.forEach((p, i) => this.xz.set(p, i * 2));
    this.length = pts.length - 1;
  }

  /** Position `s` metres along, written to `out` as [x, z]. */
  at(s: number, out: [number, number]): [number, number] {
    const c = Math.max(0, Math.min(this.length - 1e-4, s));
    const i = Math.floor(c);
    const t = c - i;
    const a = this.xz;
    out[0] = a[i * 2]! + (a[i * 2 + 2]! - a[i * 2]!) * t;
    out[1] = a[i * 2 + 1]! + (a[i * 2 + 3]! - a[i * 2 + 1]!) * t;
    return out;
  }

  /** Arc length of the point on the path nearest to (x, z), looking no further than `within`. */
  nearest(x: number, z: number, within = Infinity) {
    let best = Infinity;
    let at = 0;
    for (let i = 0; i <= Math.min(this.length, within); i++) {
      const d = (this.xz[i * 2]! - x) ** 2 + (this.xz[i * 2 + 1]! - z) ** 2;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    return at;
  }
}

function resample(points: readonly XZ[], step: number): XZ[] {
  const out: XZ[] = [points[0]!];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const len = Math.hypot(bx - ax, bz - az);
    let d = step - carry;
    for (; d <= len; d += step) out.push([ax + ((bx - ax) * d) / len, az + ((bz - az) * d) / len]);
    carry = len - (d - step);
  }
  return out;
}

function soften(pts: readonly XZ[], radius: number): XZ[] {
  return pts.map((p, i) => {
    const r = Math.min(radius, i, pts.length - 1 - i);
    if (r === 0) return p;
    let x = 0;
    let z = 0;
    for (let k = -r; k <= r; k++) {
      x += pts[i + k]![0];
      z += pts[i + k]![1];
    }
    return [x / (2 * r + 1), z / (2 * r + 1)];
  });
}

/** Centripetal-ish Catmull–Rom through the points, sampled finely. */
function curve(points: readonly XZ[]): XZ[] {
  const out: XZ[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p0 = points[i - 1] ?? p1;
    const p3 = points[i + 2] ?? p2;
    for (let k = 0; k < 12; k++) {
      const t = k / 12;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b +
          (c - a) * t +
          (2 * a - 5 * b + 4 * c - d) * t ** 2 +
          (3 * b - a - 3 * c + d) * t ** 3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/** Shift a polyline sideways: positive is left of the direction of travel. */
function shift(pts: readonly XZ[], by: (p: XZ) => number): XZ[] {
  return pts.map((p, i) => {
    const left = by(p);
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / len) * left, p[1] - ((b[0] - a[0]) / len) * left];
  });
}

const HIGHWAYS = new Set(['trunk', 'primary']);
const key = (x: number, z: number) => `${x.toFixed(1)},${z.toFixed(1)}`;

/** Follow connected highway ways outwards from the vertex nearest `from`. */
function chain(roads: readonly RoadLine[], from: XZ, heading: XZ): XZ[] | null {
  const links = new Map<string, XZ[]>();
  let start: XZ | null = null;
  let best = 6; // the mapped vertex must be close to where the junction was surveyed
  for (const r of roads) {
    if (!HIGHWAYS.has(r.cls)) continue;
    for (let i = 0; i < r.pts.length; i += 2) {
      const p: XZ = [r.pts[i]!, r.pts[i + 1]!];
      const list = links.get(key(...p)) ?? [];
      if (i > 0) list.push([r.pts[i - 2]!, r.pts[i - 1]!]);
      if (i + 2 < r.pts.length) list.push([r.pts[i + 2]!, r.pts[i + 3]!]);
      links.set(key(...p), list);
      const d = Math.hypot(p[0] - from[0], p[1] - from[1]);
      if (d < best) {
        best = d;
        start = p;
      }
    }
  }
  if (!start) return null;
  const out: XZ[] = [start];
  const seen = new Set([key(...start)]);
  let dir = heading;
  for (;;) {
    const here = out[out.length - 1]!;
    let next: XZ | null = null;
    let along = 0.6;
    for (const n of links.get(key(...here)) ?? []) {
      if (seen.has(key(...n))) continue;
      const len = Math.hypot(n[0] - here[0], n[1] - here[1]) || 1;
      const dot = ((n[0] - here[0]) * dir[0] + (n[1] - here[1]) * dir[1]) / len;
      if (dot > along) {
        along = dot;
        next = n;
      }
    }
    if (!next) break;
    const len = Math.hypot(next[0] - here[0], next[1] - here[1]) || 1;
    dir = [(next[0] - here[0]) / len, (next[1] - here[1]) / len];
    out.push(next);
    seen.add(key(...next));
  }
  return out;
}

interface Arm {
  /** Metres from the chowk along the arm's own axis; the stop line sits at `stop`. */
  out: (p: XZ) => number;
  stop: number;
  heading: XZ;
  /** A mapped vertex just inside the junction where each carriageway starts. */
  inFrom: XZ;
  outFrom: XZ;
  /** Lane offsets to the left of travel: [median side, kerb side]. */
  inLanes: readonly number[];
  outLanes: readonly number[];
  /** Extra offset `r` metres out, where the road or its median changes shape. */
  inEase?: (r: number) => number;
  outEase?: (r: number) => number;
}

/** 0 before `a`, 1 after `b`, smooth between. */
const ramp = (r: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (r - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Beyond the surveyed stretch a fence and shrubs run down the middle of the road.
const fence = (r: number) => 1.5 * ramp(r, 286, 304);

// Lane offsets measured against the modelled medians, rails and turn-lane dividers.
const ARMS: Record<Approach, Arm> = {
  north: {
    out: ([, z]) => -z,
    stop: 44.4,
    heading: [0, -1],
    inFrom: [10, -30],
    outFrom: [-3, -30],
    inLanes: [-2.1, 2.1],
    outLanes: [-2.9, 0.6],
  },
  east: {
    out: ([x]) => x,
    stop: 53.6,
    heading: [0.97, 0.24],
    inFrom: [45, 25],
    outFrom: [45, 25],
    inLanes: [1.7, 4.4],
    outLanes: [1.7, 4.4],
    // The planted median ends in a nose that leans into the road at 172 m.
    outEase: (r) => fence(r) - 1.6 * (ramp(r, 148, 166) - ramp(r, 174, 200)),
    inEase: fence,
  },
  south: {
    out: ([, z]) => z,
    stop: 59,
    heading: [0.19, 0.98],
    inFrom: [-1, 48],
    outFrom: [-1, 48],
    inLanes: [1.6],
    outLanes: [1.8],
    inEase: fence,
    outEase: fence,
  },
  west: {
    out: ([x]) => -x,
    stop: 42.6,
    heading: [-1, 0],
    inFrom: [-32, -6],
    outFrom: [-32, -6],
    inLanes: [1.7, 4.3],
    outLanes: [1.7, 4.4],
  },
};

/** Points each straight or right-hand movement passes on its way round the island. */
const THROUGH: Record<string, readonly XZ[]> = {
  'north>south': [
    [9.6, -14],
    [8.6, 8],
    [6.2, 32],
  ],
  'north>west': [
    [9.4, -8],
    [9, 10],
    [3, 19.5],
    [-7, 18],
    [-20, 6],
  ],
  'east>west': [
    [28, 25],
    [8, 20],
    [-9, 17],
    [-25, 5],
  ],
  'east>north': [
    [28, 24.4],
    [6, 19.4],
    [-8.4, 14],
    [-9, 2],
    [-4.8, -16],
  ],
  'south>north': [
    [-3.4, 38],
    [-8.4, 18],
    [-8.4, 2],
    [-4, -17],
  ],
  'south>east': [
    [-6, 31],
    [-9, 11],
    [-4, -0.6],
    [8, -0.4],
    [21, 9],
  ],
  'west>east': [
    [-20, -5.4],
    [0, -2.6],
    [16, 5],
    [34, 17],
  ],
  'west>south': [
    [-18, -5],
    [2, -2.4],
    [10.6, 7],
    [9, 22],
    [5.4, 39],
  ],
};

interface LeftLane {
  from: Approach;
  to: Approach;
  /** Centre of the lane, from where it leaves the carriageway to where it joins the next. */
  via: readonly XZ[];
  /** How far out along each arm (metres) the kerb lane is left and joined again. */
  leave: number;
  join: number;
  /** Just before each zebra the lane runs over, where people have priority. */
  crossings: readonly XZ[];
  /** Round the corner and clear of the junction. */
  clear: XZ;
  /** Too tight a corner for a full-size bus. */
  tight?: boolean;
}

/**
 * Turning left at the chowk is only allowed from the separate lane on the left: the mapped
 * service roads behind the hedges and chevrons, joined round each corner by the roped-off
 * lane (LEFT_TURN_DIVIDERS in kit/chowkJunction.ts). Those lanes never wait for the lights,
 * only for people on the zebras. The south road has no service road, so there the lane
 * peels off the carriageway where its rope begins.
 */
export const LEFT_LANES: readonly LeftLane[] = [
  {
    from: 'north',
    to: 'east',
    leave: 246,
    join: 198,
    via: [
      [31, -226], [33.8, -208], [33.3, -199.5], [29.8, -163.5], [24.7, -104], [22.7, -88],
      [20.7, -68], [19.2, -50], [18.2, -40], [17.5, -28], [16.8, -16], [17.8, -9], [21, -3.4],
      [26.6, 0.6], [34, 4.6], [42, 9], [50, 11.9], [73.9, 15], [106, 22.9], [127.5, 29.5],
      [143.6, 34.9], [159, 41.6], [173.5, 49.8], [186, 55.6],
    ],
    crossings: [[18.6, -44]],
    clear: [58, 13],
  },
  {
    from: 'east',
    to: 'south',
    leave: 196,
    join: 122,
    via: [
      [174, 65.4], [160, 66], [147, 64.6], [118.9, 58.2], [90.7, 51.2], [58, 42.4],
      [48, 39.6], [40, 37.6], [31, 36], [25, 36.4], [19.6, 39.8], [15.8, 46], [13.4, 55],
      [13.1, 66], [13, 80], [13.1, 100],
    ],
    crossings: [[53, 41], [15.6, 47]],
    clear: [13.1, 64],
  },
  {
    from: 'south',
    to: 'west',
    leave: 100,
    join: 214,
    via: [
      [3.4, 88], [0.4, 79], [-1.8, 71], [-4.6, 60], [-5.8, 55], [-7.3, 49], [-9.6, 41],
      [-11.8, 35], [-14.2, 30], [-17.2, 25.2], [-22, 21.4], [-30, 17.2], [-38.5, 13.3],
      [-48.3, 10.6], [-55.2, 9], [-78.2, 3.8], [-90.8, -0.1], [-139, -14.7], [-150, -18.8],
      [-163, -25.5], [-178, -33.6],
    ],
    crossings: [[-4.3, 61], [-33, 15.9]],
    clear: [-48, 10.6],
  },
  {
    from: 'west',
    to: 'north',
    leave: 214,
    join: 262,
    via: [
      [-186, -56.3], [-172.4, -54.2], [-150, -48], [-118.9, -38.7], [-107.9, -35.4],
      [-73.1, -24.7], [-60, -20], [-47.9, -16.2], [-38.5, -14.8], [-28, -13.7],
      [-19.5, -13.4], [-12.6, -16.2], [-8.7, -22.6], [-8.4, -30], [-8.1, -40], [-7.7, -51],
      [-5.9, -75], [-3.2, -110], [-1.6, -144], [-0.3, -178], [3.5, -202], [8, -228],
    ],
    crossings: [[-44, -15.6], [-8.4, -34]],
    clear: [-7.9, -46],
    tight: true,
  },
];

export interface Route {
  from: Approach;
  to: Approach;
  /** 0 = median side, 1 = kerb side. */
  inLane: number;
  outLane: number;
  path: Path;
  /** Arc length of the stop line, and of the point where the junction has been cleared. */
  stopAt: number;
  clearAt: number;
  /** A left-turn lane: never waits for the lights, only for people crossing at `yields`. */
  free: boolean;
  yields: readonly number[];
  tight: boolean;
}

/** Every movement a vehicle may make, or null when the mapped roads don't fit the plan. */
export function buildRoutes(roads: readonly RoadLine[]): Route[] | null {
  const lanes = {} as Record<Approach, { in: XZ[][]; out: XZ[][] }>;
  for (const name of Object.keys(ARMS) as Approach[]) {
    const arm = ARMS[name];
    const inAxis = chain(roads, arm.inFrom, arm.heading);
    const outAxis = chain(roads, arm.outFrom, arm.heading);
    if (!inAxis || !outAxis) return null;
    const trim = (axis: XZ[]) => {
      const fine = resample(axis, 1).filter((p) => arm.out(p) >= arm.stop);
      return fine.length > 120 ? fine : null;
    };
    const near = trim(inAxis);
    const far = trim(outAxis);
    if (!near || !far) return null;
    lanes[name] = {
      in: arm.inLanes.map((o) =>
        shift([...near].reverse(), (p) => o + (arm.inEase?.(arm.out(p)) ?? 0)),
      ),
      out: arm.outLanes.map((o) => shift(far, (p) => o + (arm.outEase?.(arm.out(p)) ?? 0))),
    };
  }
  const routes: Route[] = [];
  for (const [move, via] of Object.entries(THROUGH)) {
    const [from, to] = move.split('>') as [Approach, Approach];
    const right = ['north>west', 'east>north', 'south>east', 'west>south'].includes(move);
    lanes[from].in.forEach((inbound, inLane) => {
      lanes[to].out.forEach((outbound, outLane) => {
        const single = lanes[from].in.length === 1;
        // Right turns leave from, and arrive in, the lane nearest the median.
        if (right && ((!single && inLane === 1) || outLane !== 0)) return;
        if (!right && lanes[to].out.length > 1 && !single && inLane !== outLane) return;
        const a = inbound[inbound.length - 1]!;
        const b = outbound[0]!;
        const across = curve([inbound[inbound.length - 8]!, a, ...via, b, outbound[7]!]);
        const path = new Path([...inbound.slice(0, -8), ...across, ...outbound.slice(8)]);
        routes.push({
          from,
          to,
          inLane,
          outLane,
          path,
          stopAt: path.nearest(...a),
          clearAt: path.nearest(...b),
          free: false,
          yields: [],
          tight: false,
        });
      });
    });
  }
  for (const { from, to, via, leave, join, crossings, clear, tight = false } of LEFT_LANES) {
    // The kerb lane as far as the turning lane, and from its end onwards.
    const inbound = lanes[from].in.at(-1)!.filter((p) => ARMS[from].out(p) > leave);
    const outbound = lanes[to].out.at(-1)!.filter((p) => ARMS[to].out(p) > join);
    if (inbound.length < 9 || outbound.length < 9) return null;
    const lane = curve([inbound[inbound.length - 8]!, inbound.at(-1)!, ...via, outbound[0]!, outbound[7]!]);
    const path = new Path([...inbound.slice(0, -8), ...lane, ...outbound.slice(8)]);
    const yields = crossings.map((p) => path.nearest(...p));
    routes.push({
      from,
      to,
      inLane: lanes[from].in.length - 1,
      outLane: lanes[to].out.length - 1,
      path,
      stopAt: yields[0]!,
      clearAt: path.nearest(...clear),
      free: true,
      yields,
      tight,
    });
  }
  return routes;
}
