import type { Route } from './routes';
import { signalState, type Approach } from './signals';

/** What a rider hears about their riding. */
export type RideNote = 'wrongSide' | 'redLight' | 'edge';

interface LanePoint {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

interface StopLine extends LanePoint {
  from: Approach;
}

const CELL = 6;
const key = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

/** The country round the mapped town, where the roads fade into the fields. */
const EDGE = { x0: -500, x1: 665, z0: -515, z1: 492 } as const;

/** How far beyond the ridable town (x, z) is; 0 inside it. */
export function beyondTown(x: number, z: number) {
  return Math.max(0, EDGE.x0 - x, x - EDGE.x1, EDGE.z0 - z, z - EDGE.z1);
}

/** Keep left, and stop at red: knows the lanes of the four main roads. */
export class BikeRules {
  private readonly lanes = new Map<number, LanePoint[]>();
  private readonly lines: StopLine[] = [];
  private wrong = 0;
  private readonly before: number[] = [];

  constructor(routes: readonly Route[]) {
    for (const r of routes) {
      const end = r.free ? r.path.length : r.stopAt;
      this.add(r, 0, end);
      if (!r.free) this.add(r, r.clearAt, r.path.length);
      if (r.free) continue;
      const line = { from: r.from, ...this.at(r, r.stopAt) };
      if (!this.lines.some((l) => l.from === r.from && Math.hypot(l.x - line.x, l.z - line.z) < 1))
        this.lines.push(line);
    }
  }

  private at(r: Route, s: number): LanePoint {
    const [ax, az] = r.path.at(s - 1, [0, 0]);
    const [bx, bz] = r.path.at(s + 1, [0, 0]);
    const len = Math.hypot(bx - ax, bz - az) || 1;
    return { x: (ax + bx) / 2, z: (az + bz) / 2, dx: (bx - ax) / len, dz: (bz - az) / len };
  }

  private add(r: Route, from: number, to: number) {
    for (let s = from + 1; s < to - 1; s += 2.5) {
      const p = this.at(r, s);
      const k = key(p.x, p.z);
      (this.lanes.get(k) ?? this.lanes.set(k, []).get(k)!).push(p);
    }
  }

  /** The nearest traffic lane within `within` metres, rather one that runs along `facing`. */
  lane(
    x: number,
    z: number,
    within: number,
    facing: { x: number; z: number } | null = null,
  ): LanePoint | null {
    let best: LanePoint | null = null;
    let least = within;
    const n = Math.ceil(within / CELL);
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++)
        for (const p of this.lanes.get(key(x + i * CELL, z + j * CELL)) ?? []) {
          const against = !!facing && facing.x * p.dx + facing.z * p.dz < 0;
          const d = Math.hypot(p.x - x, p.z - z) + (against ? within / 2 : 0);
          if (d < least) {
            least = d;
            best = p;
          }
        }
    return best;
  }

  /** Watch one step of riding; `time` is the signals' clock. */
  watch(
    dt: number,
    time: number,
    at: { x: number; z: number; dx: number; dz: number; speed: number },
  ): RideNote | null {
    let note: RideNote | null = null;
    const lights = signalState(time).vehicle;
    this.lines.forEach((l, i) => {
      const along = (at.x - l.x) * l.dx + (at.z - l.z) * l.dz;
      const side = Math.abs((at.z - l.z) * l.dx - (at.x - l.x) * l.dz);
      const was = this.before[i];
      this.before[i] = along;
      const over = was !== undefined && was <= 1 && was > -6 && along > 1 && along < 7;
      if (over && side < 2.2 && at.dx * l.dx + at.dz * l.dz > 0.5 && lights[l.from] === 'red')
        note = 'redLight';
    });
    if (note) return note;
    if (beyondTown(at.x, at.z) > 0) return 'edge';
    const lane = at.speed > 2.5 ? this.lane(at.x, at.z, 2.4) : null;
    const against = !!lane && lane.dx * at.dx + lane.dz * at.dz < -0.75;
    this.wrong = against ? this.wrong + dt : 0;
    return this.wrong > 0.9 ? 'wrongSide' : null;
  }
}
