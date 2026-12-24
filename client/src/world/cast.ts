import type { HousePlan } from '../kit/housePlan';
import type { Stall } from '../kit/market';
import { dress, type Kind } from '../kit/people';
import { mulberry32 } from '../kit/random';
import { cityDistance } from './cityBounds';
import type { CollisionWorld } from './collision';
import type { RoadRecord } from './phase0';
import type { Spot } from './streetLife';
import type { Person, Role } from './townsfolk';

/** Decides who is out in town and where, once, when the city loads. */

const MAIN = new Set(['trunk', 'primary']);

export function castTown(o: {
  roads: readonly RoadRecord[];
  plans: Iterable<HousePlan>;
  collider: CollisionWorld;
  /** People the highway pavements and the surveyed streets already have. */
  spots: readonly Spot[];
  inTraffic: ((x: number, z: number) => boolean) | null;
  /** A real market building: sellers sit along the pavement nearest to it. */
  market: { x: number; z: number } | null;
}) {
  const rand = mulberry32(90210);
  const people: Person[] = [];
  const add = (
    p: Omit<Person, 'look' | 'shy' | 'role'>,
    role: Role,
    kind?: Kind,
    shy = rand() * 0.92,
  ) => people.push({ ...p, role, look: dress(rand, kind), shy });
  for (const s of o.spots) add(s, 'crowd');

  const open = (x: number, z: number) => !o.collider.insideSolid(x, z) && !o.inTraffic?.(x, z);
  const reach = (x: number, z: number, dx: number, dz: number, most: number) => {
    let r = 0;
    while (r < most && open(x + dx * (r + 1), z + dz * (r + 1)) && open(x - dx * (r + 1), z - dz * (r + 1)))
      r++; // prettier-ignore
    return r;
  };

  // Neighbours strolling and children going to and from school, along the edge of the lanes
  // and the pavements of the highways.
  for (const r of o.roads) {
    const main = MAIN.has(r.cls);
    if (r.w < 3) continue;
    let left = 4 + rand() * 10;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i]!;
      const az = r.pts[i + 1]!;
      const len = Math.hypot(r.pts[i + 2]! - ax, r.pts[i + 3]! - az);
      const dx = (r.pts[i + 2]! - ax) / (len || 1);
      const dz = (r.pts[i + 3]! - az) / (len || 1);
      for (; left < len; left += main ? 4 + rand() * 9 : 7 + rand() * 15) {
        const side = rand() < 0.5 ? -1 : 1;
        const off = side * (main ? r.w / 2 + 1.1 + rand() * 1.8 : r.w / 2 - 0.55);
        const x = ax + dx * left - dz * off;
        const z = az + dz * left + dx * off;
        if (cityDistance(x, z) > 1 || !open(x, z)) continue;
        const go = reach(x, z, dx, dz, 14);
        if (rand() < (main ? 0.12 : 0.22)) {
          // A few children together, one behind the other.
          for (let k = 0; k < 2 + Math.floor(rand() * 2); k++)
            add({ x: x + dx * k * 0.9, z: z + dz * k * 0.9, dx, dz, reach: Math.max(0, go - 2) }, 'pupils', 'pupil', 0.1 + rand() * 0.6); // prettier-ignore
        } else if (go >= 3) add({ x, z, dx, dz, reach: go }, 'crowd');
        else add({ x, z, dx: -dz * side, dz: dx * side, reach: 0 }, 'crowd');
      }
      left -= len;
    }
  }

  // Shopkeepers in front of their shutters, now and then with a customer.
  for (const plan of o.plans) {
    if (plan.kind !== 'shop') continue;
    for (const w of plan.walls) {
      if (w.role !== 'street' || !w.bays) continue;
      for (let bay = 0; bay < w.bays; bay += 1 + Math.floor(rand() * 3)) {
        if (rand() < 0.45) continue;
        const along = ((bay + 0.5) * w.len) / w.bays + (rand() - 0.5) * 0.8;
        const at = (out: number, by = 0) => ({
          x: w.ax + w.tx * (along + by) + w.nx * out,
          z: w.az + w.tz * (along + by) + w.nz * out,
        });
        const keeper = at(0.62);
        if (!open(keeper.x, keeper.z)) continue;
        add({ ...keeper, dx: w.nx, dz: w.nz, reach: 0 }, 'shops', undefined, 0.2 + rand() * 0.6);
        const buyer = at(1.5, 0.3);
        if (rand() < 0.3 && open(buyer.x, buyer.z))
          add({ ...buyer, dx: -w.nx, dz: -w.nz, reach: 0 }, 'crowd', undefined, 0.35 + rand() * 0.6); // prettier-ignore
      }
    }
  }

  const stalls = o.market ? findStalls(o.roads, o.market, open) : [];
  for (const s of stalls) {
    const at = (out: number, by: number) => ({
      x: s.x + s.dx * out + s.dz * by,
      z: s.z + s.dz * out - s.dx * by,
    });
    // Sellers sit on a low stool behind the heaps.
    people.push({
      ...at(-0.1, 0),
      clip: 'sit',
      dx: s.dx,
      dz: s.dz,
      reach: 0,
      role: 'market',
      look: dress(rand, rand() < 0.6 ? 'sari' : 'man'),
      shy: 0.35,
    });
    for (let k = 0; k < 1 + Math.floor(rand() * 2); k++) {
      const p = at(1.75 + rand() * 0.5, (rand() - 0.5) * 1.8);
      if (open(p.x, p.z)) add({ ...p, dx: -s.dx, dz: -s.dz, reach: 0 }, 'market', undefined, 0.5 + rand() * 0.45); // prettier-ignore
    }
  }
  return { people, stalls };
}

/** Free pavement for a seller's cloth, nearest the market first. */
function findStalls(
  roads: readonly RoadRecord[],
  market: { x: number; z: number },
  open: (x: number, z: number) => boolean,
): Stall[] {
  const found: (Stall & { d: number })[] = [];
  for (const r of roads) {
    if (r.w < 5) continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i]!;
      const az = r.pts[i + 1]!;
      const len = Math.hypot(r.pts[i + 2]! - ax, r.pts[i + 3]! - az);
      const dx = (r.pts[i + 2]! - ax) / (len || 1);
      const dz = (r.pts[i + 3]! - az) / (len || 1);
      for (let t = 0; t < len; t += 2.5)
        for (const side of [-1, 1]) {
          const nx = -dz * side;
          const nz = dx * side;
          const x = ax + dx * t + nx * (r.w / 2 + 3.1);
          const z = az + dz * t + nz * (r.w / 2 + 3.1);
          const d = Math.hypot(x - market.x, z - market.z);
          if (d > 75) continue;
          // Room for the cloth, the seller behind and buyers in front.
          const clear = [-0.7, 0, 0.8, 1.6].every(
            (o) =>
              open(x - nx * o + dx * 0.9, z - nz * o + dz * 0.9) &&
              open(x - nx * o - dx * 0.9, z - nz * o - dz * 0.9),
          );
          if (clear) found.push({ x, z, dx: -nx, dz: -nz, d });
        }
    }
  }
  found.sort((a, b) => a.d - b.d);
  const out: Stall[] = [];
  for (const s of found) {
    if (out.length >= 14) break;
    if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 2.6)) out.push(s);
  }
  return out;
}
