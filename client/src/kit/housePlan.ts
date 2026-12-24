import type { BuildingRecord, Ring } from '../world/phase0';
import type { TownIndex } from '../world/townIndex';
import { paintFor } from './palette';
import { mulberry32, pickWeighted } from './random';

/**
 * What an ordinary building looks like, worked out from what is known about it: its
 * footprint and measured height, which walls face the street, which touch a neighbour, and
 * the colour of its roof from the satellite. The rest (window style, paint, balconies) is
 * the usual Terai mix, drawn from the building's seed, until someone who knows the house
 * says otherwise (world/fixes.ts).
 *
 * The plan is the single source for both the wall shader (facadeMaterial.ts) and the real
 * geometry in front of it (houseDetails.ts), so sunshades sit over the painted windows.
 */

/** What a wall is made of; the numbers are shared with the wall shader. */
export const FINISH = { paint: 0, brick: 1, concrete: 2, frame: 3, plaster: 4, tile: 5 } as const;
export type Finish = keyof typeof FINISH;

/** Window shapes, metres: width, height, sill above the floor, panes across. */
export const WINDOWS = [
  { w: 1.25, h: 1.25, sill: 0.95, panes: 2 },
  { w: 1.8, h: 1.35, sill: 0.9, panes: 3 },
  { w: 0.95, h: 1.2, sill: 1.0, panes: 2 },
  { w: 1.55, h: 1.75, sill: 0.65, panes: 2 },
] as const;
export const DOOR = { w: 1.05, h: 2.15 } as const;

export type WallRole = 'street' | 'side' | 'touching';

export interface Wall {
  ax: number;
  az: number;
  /** Unit vector from a to b, and the outward normal. */
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  len: number;
  role: WallRole;
  bays: number;
  /** Bit i set: bay i has windows (the same on every floor, as most houses do). */
  windows: number;
  /** Bit i set: bay i has a balcony on the upper floors. */
  balcony: number;
  /** Bay with the front door, or -1. */
  door: number;
  finish: Finish;
  colour: string;
}

export interface HousePlan {
  id: string;
  /** Landmark this building is, if any. */
  landmark?: string;
  seed: number;
  kind: NonNullable<BuildingRecord['a']>;
  h: number;
  floors: number;
  /** Height of one storey; whole storeys fit under the parapet. */
  storey: number;
  wall: string;
  trim: string;
  roof: string;
  /** Paint colour of the lower metre of the wall, common on older houses. */
  dado: boolean;
  window: number;
  walls: Wall[];
  /** Concrete frame of the next storey standing open on the roof. */
  unfinished: boolean;
  /** Metal roof colour measured from the satellite. */
  tin: Tin | null;
  /** Pitched metal roof over a plain rectangular house, or null for a flat one. */
  gable: { colour: string; box: Box } | null;
}

/** Best-fitting rectangle: centre, long axis, and full sizes along and across it. */
export interface Box {
  x: number;
  z: number;
  tx: number;
  tz: number;
  long: number;
  across: number;
  /** Share of the rectangle the footprint fills. */
  fill: number;
}

export function boxAround(ring: Ring): Box {
  let best: Box | null = null;
  const area = Math.abs(signedArea(ring));
  for (const { tx, tz, len } of ringWalls(ring)) {
    if (len < 1) continue;
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      const u = ring[i]! * tx + ring[i + 1]! * tz;
      const v = -ring[i]! * tz + ring[i + 1]! * tx;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const w = u1 - u0;
    const d = v1 - v0;
    if (best && w * d >= best.long * best.across) continue;
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    const turn = d > w;
    best = {
      x: tx * cu - tz * cv,
      z: tz * cu + tx * cv,
      tx: turn ? -tz : tx,
      tz: turn ? tx : tz,
      long: Math.max(w, d),
      across: Math.min(w, d),
      fill: area / Math.max(1, w * d),
    };
  }
  return best ?? { x: ring[0]!, z: ring[1]!, tx: 1, tz: 0, long: 1, across: 1, fill: 0 };
}

/** Corrections by someone who knows the building; see world/fixes.ts. */
export interface HouseFix {
  wall?: string;
  finish?: Finish;
  floors?: number;
  kind?: 'house' | 'shop' | 'modern' | 'shed';
  roof?: 'flat' | Tin;
}

const FINISHES: readonly (readonly [Finish, number])[] = [
  ['paint', 72],
  ['frame', 5],
  ['brick', 3],
  ['plaster', 14],
  ['concrete', 6],
];
const TRIMS = ['#F3F0E8', '#F3F0E8', '#F3F0E8', '#D9CDB4', '#8C4A32', '#5B6E7A', '#C9B27A'];
export const RAW = { brick: '#A8705A', concrete: '#A9A59B', plaster: '#B7B0A2' };
const OLD_TIN = ['#8C6A4E', '#7E8A90'] as const;
const TIN = { blue: '#4F80A8', red: '#A65A52', green: '#5C8576' } as const;
export type Tin = keyof typeof TIN;
/** Roofs too small for the satellite, in the share the drone photo shows. */
const ROOFS: readonly (readonly ['flat' | Tin, number])[] = [
  ['flat', 77],
  ['blue', 13],
  ['green', 6],
  ['red', 4],
];

/** Height of one storey so that whole ones fit under a parapet of about 0.9 m. */
export function storeys(h: number, floors?: number) {
  if (h < 4.6) return { floors: 1, storey: h };
  const n = Math.max(1, floors ?? Math.round((h - 0.9) / 3.1));
  return { floors: n, storey: Math.min(4.2, Math.max(2.5, (h - 0.9) / n)) };
}

function signedArea(ring: Ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
    a += ring[j]! * -ring[i + 1]! - ring[i]! * -ring[j + 1]!;
  return a / 2;
}

/** Walls of a ring in order, each running left to right seen from outside. */
export function ringWalls(ring: Ring, hole = false) {
  const n = ring.length / 2;
  const ccw = signedArea(ring) > 0 !== hole;
  const out: Pick<Wall, 'ax' | 'az' | 'tx' | 'tz' | 'nx' | 'nz' | 'len'>[] = [];
  for (let k = 0; k < n; k++) {
    const i = ccw ? k : n - 1 - k;
    const j = ccw ? (i + 1) % n : (i - 1 + n) % n;
    const ax = ring[i * 2]!;
    const az = ring[i * 2 + 1]!;
    const dx = ring[j * 2]! - ax;
    const dz = ring[j * 2 + 1]! - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.02) continue;
    // Counter-clockwise in (east, north): outside is on the right of a → b.
    out.push({ ax, az, tx: dx / len, tz: dz / len, nx: -dz / len, nz: dx / len, len });
  }
  return out;
}

const mask = (n: number, on: (i: number) => boolean) => {
  let bits = 0;
  for (let i = 0; i < n; i++) if (on(i)) bits |= 1 << i;
  return bits;
};

export interface PlanContext {
  town?: TownIndex;
  tin?: Tin;
  fix?: HouseFix;
}

/** No opening where the house next door stands right in front of it, no balcony into it. */
function clearOf(town: TownIndex, w: Wall) {
  for (let i = 0; i < w.bays; i++) {
    const along = ((i + 0.5) / w.bays) * w.len;
    const built = (out: number) =>
      [-0.7, 0, 0.7].some((d) =>
        town.building(
          w.ax + w.tx * (along + d) + w.nx * out,
          w.az + w.tz * (along + d) + w.nz * out,
        ),
      );
    const near = built(0.3) || built(0.6);
    if (near) {
      w.windows &= ~(1 << i);
      if (w.door === i) w.door = -1;
    }
    if (near || built(1.2)) w.balcony &= ~(1 << i);
  }
}

export function planHouse(b: BuildingRecord, { town, tin, fix }: PlanContext = {}): HousePlan {
  const rand = mulberry32(b.seed ^ 0x2f6e2b1);
  const paint = paintFor(b.seed);
  const kind = fix?.kind ?? b.a ?? 'house';
  const h = fix?.floors ? fix.floors * 3.1 + 0.9 : b.h;
  const { floors, storey } = storeys(h, fix?.floors);
  const bare = paint.wall === '#A8583E' || paint.wall === '#B5B0A6';
  let finish: Finish = pickWeighted(rand, FINISHES);
  if (bare) finish = paint.wall === '#A8583E' ? (rand() < 0.5 ? 'brick' : 'frame') : 'concrete';
  if (b.paint || kind === 'modern' || kind === 'plain') finish = 'paint';
  if (fix?.wall) finish = 'paint';
  if (fix?.finish) finish = fix.finish;
  const wall =
    fix?.wall ??
    b.paint ??
    (finish === 'paint' || finish === 'tile'
      ? bare
        ? '#EDEAE2'
        : paint.wall
      : finish === 'plaster'
        ? RAW.plaster
        : finish === 'concrete'
          ? RAW.concrete
          : RAW.brick);
  // Side walls are often left as they were built: bare brick, or grey render. A colour that
  // was measured or given is the whole house's.
  const side = pickWeighted(rand, SIDES);
  const sideFinish: Finish = finish !== 'paint' || fix?.wall ? finish : side;
  const sideColour =
    sideFinish === 'paint'
      ? wall
      : sideFinish === 'plaster'
        ? RAW.plaster
        : sideFinish === 'concrete'
          ? RAW.concrete
          : RAW.brick;
  const guess = b.lm || b.paint || kind === 'modern' ? 'flat' : pickWeighted(rand, ROOFS);
  const roof = fix?.roof ?? tin ?? guess;
  const tinRoof = roof === 'flat' ? null : roof;
  const style = kind === 'modern' ? 3 : Math.floor(rand() * WINDOWS.length);

  const walls: Wall[] = [];
  let front: Wall | null = null;
  let frontScore = -Infinity;
  for (const rings of b.polys)
    rings.forEach((ring, ri) => {
      for (const e of ringWalls(ring, ri > 0)) {
        let role: WallRole = 'street';
        let score = e.len;
        if (town) {
          const mx = e.ax + e.tx * e.len * 0.5;
          const mz = e.az + e.tz * e.len * 0.5;
          const gap = [0.25, 0.5, 0.75].filter((t) =>
            town.building(
              e.ax + e.tx * e.len * t + e.nx * 0.9,
              e.az + e.tz * e.len * t + e.nz * 0.9,
            ),
          ).length;
          const road = town.road(mx + e.nx, mz + e.nz, 34);
          const towards = road
            ? ((road.x - mx) * e.nx + (road.z - mz) * e.nz) / Math.max(0.5, road.d)
            : -1;
          role = gap >= 2 ? 'touching' : towards > 0.6 ? 'street' : 'side';
          score =
            role === 'touching'
              ? -100
              : Math.min(e.len, 9) + towards * 8 - (road ? road.d : 40) * 0.5;
        }
        const bays = e.len < 1.7 ? 0 : Math.min(15, Math.max(1, Math.round(e.len / 3.1)));
        const w: Wall = {
          ...e,
          role,
          bays,
          windows: 0,
          balcony: 0,
          door: -1,
          finish,
          colour: wall,
        };
        if (role === 'side' || role === 'touching') {
          w.finish = role === 'touching' && finish === 'paint' ? 'plaster' : sideFinish;
          w.colour =
            role === 'touching' && finish === 'paint' && sideFinish === 'paint'
              ? RAW.plaster
              : sideColour;
        }
        walls.push(w);
        if (e.len > 2 && score > frontScore) {
          frontScore = score;
          front = w;
        }
      }
    });

  const box = boxAround(b.polys[0]![0]!);
  const old = kind === 'house' && floors === 1 && box.long * box.across < 130 && rand() < 0.5;
  const pitched = tinRoof
    ? TIN[tinRoof]
    : old && !b.lm && !b.paint
      ? OLD_TIN[+(rand() < 0.4)]
      : null;
  const gable =
    pitched &&
    kind !== 'shed' &&
    !b.roof &&
    b.polys.length === 1 &&
    box.fill > 0.84 &&
    box.across < 14
      ? { colour: pitched, box }
      : null;
  const main = front as Wall | null;
  const balconies = kind !== 'shed' && kind !== 'plain' && floors >= 2 && rand() < 0.62;
  const whole = rand() < 0.45; // the balcony runs the width of the house
  for (const w of walls) {
    const share = w.role === 'street' ? 0.95 : w.role === 'side' ? (w.len > 5 ? 0.5 : 0.3) : 0;
    w.windows = mask(w.bays, () => rand() < share);
    if (w === main && w.role !== 'touching') {
      if (!w.windows) w.windows = 1;
      w.door = kind === 'shop' || w.bays < 1 ? -1 : Math.floor(rand() * w.bays);
      if (balconies && w.len > 3.2) {
        const from = Math.floor(rand() * w.bays);
        const n = Math.max(1, Math.round(w.bays * 0.5));
        w.balcony = mask(w.bays, (i) => whole || (i >= from && i < from + n));
        w.windows |= w.balcony;
      }
    }
    if (town) clearOf(town, w);
  }
  return {
    id: b.id,
    ...(b.lm ? { landmark: b.lm } : {}),
    seed: b.seed,
    kind,
    h,
    floors,
    storey,
    wall,
    trim: TRIMS[Math.floor(rand() * TRIMS.length)]!,
    roof: tinRoof && kind !== 'shed' ? TIN[tinRoof] : paint.roof,
    dado: kind === 'house' && finish === 'paint' && floors <= 2 && rand() < 0.4,
    window: style,
    walls,
    unfinished:
      !tinRoof && !gable && !b.lm && !b.roof && kind === 'house' && floors >= 2 && rand() < 0.1,
    tin: tinRoof,
    gable,
  };
}

const SIDES: readonly (readonly [Finish, number])[] = [
  ['paint', 50],
  ['plaster', 30],
  ['brick', 11],
  ['concrete', 6],
];

/** The wall that faces the street, with its door. */
export function frontWall(plan: HousePlan) {
  return (
    plan.walls.find((w) => w.door >= 0) ??
    plan.walls.reduce<Wall | null>(
      (best, w) => (w.role === 'street' && (!best || w.len > best.len) ? w : best),
      null,
    )
  );
}
