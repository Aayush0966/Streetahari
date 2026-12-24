import { mulberry32 } from '../kit/random';
import { cityDistance } from './cityBounds';
import type { CityExtras } from './extras';
import { Woods } from './north';

const REACH = 1150;
const CELL = 24;

/**
 * Gardens round the town: mango, litchi, bamboo and hedges between the plots that the land
 * (outskirts.ts) lays out, thick by the last houses and thinner towards the fields. The trees
 * the canopy map sees stand where they are; these fill in what is too small for it.
 */
export function buildFringe(
  extras: CityExtras,
  river: readonly (readonly number[])[],
  fine: boolean,
) {
  const rand = mulberry32(1207);
  const woods = new Woods(rand, fine ? 2600 : 1100, fine ? 190 : 80);
  woods.group.name = 'gardens round the town';
  // What must stay clear, in a grid: [x, z, metres].
  const clear = new Map<string, [number, number, number][]>();
  const keep = (x: number, z: number, r: number) => {
    if (Math.hypot(x, z) > REACH + 60) return;
    const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    (clear.get(k) ?? clear.set(k, []).get(k)!).push([x, z, r]);
  };
  for (const road of extras.roads) {
    const r = road.map((v) => v / 10);
    for (let i = 1; i + 3 < r.length; i += 2) {
      const [dx, dz] = [r[i + 2]! - r[i]!, r[i + 3]! - r[i + 1]!];
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 5));
      for (let k = 0; k <= n; k++)
        keep(r[i]! + (dx * k) / n, r[i + 1]! + (dz * k) / n, r[0]! / 2 + 3.5);
    }
  }
  const open = (x: number, z: number) => {
    const [cx, cz] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [a, b, r] of clear.get(`${cx + i},${cz + j}`) ?? [])
          if (Math.hypot(a - x, b - z) < r) return false;
    return !river.some(([a, b, l, r]) => Math.hypot(a! - x, b! - z) < Math.max(l!, r!) + 22);
  };
  const gap = fine ? 13 : 24;
  for (let u = -REACH; u < REACH; u += gap)
    for (let v = -REACH; v < REACH; v += gap) {
      const x = u + (rand() - 0.5) * gap * 1.6;
      const z = v + (rand() - 0.5) * gap * 1.6;
      const far = Math.hypot(x, z);
      if (far > REACH || cityDistance(x, z) < 1.04) continue;
      // Clumps and clearings, not an even sprinkle.
      const clump = 0.5 + 0.5 * Math.sin(x * 0.031 + 2 * Math.sin(z * 0.017)) * Math.cos(z * 0.027);
      if (rand() > (0.2 + 0.7 * clump * clump) * (1.15 - far / REACH) + 0.05) continue;
      if (!open(x, z)) continue;
      const cell = `${Math.floor(x / 290)},${Math.floor(z / 290)}`;
      const small = rand() < 0.48;
      const h = small ? 1.8 + rand() * 1.8 : 5 + rand() * 6.5;
      woods.bushy(cell, x, z, h, small ? 1 + rand() * 0.9 : 1.9 + h * 0.13 + rand() * 1.3);
    }
  return woods.build();
}
