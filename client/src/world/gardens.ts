import { mulberry32 } from '../kit/random';
import type { TreeSpot } from '../kit/trees';
import { cityDistance, coreDistance } from './cityBounds';
import { pointInPolygon, type CollisionWorld } from './collision';
import type { Green } from './green';
import type { CityPlaces } from './places';
import type { TownIndex } from './townIndex';
import type { Steps } from './steps';

/**
 * Trees of the gardens between the houses. The canopy map only knows the tall ones; the rest
 * are put where the satellite sees green, in the open and off the lanes: mango, guava and
 * litchi, with betel-nut palms and bananas by the walls, as round every house of the Terai.
 */
export function* gardenSteps(o: {
  green: Green | null;
  town: TownIndex;
  collider: CollisionWorld;
  real: CityPlaces;
  /** Those the canopy map sees. */
  known: readonly TreeSpot[];
}): Steps<TreeSpot[]> {
  const rand = mulberry32(3303);
  const out: TreeSpot[] = [];
  const open = o.real.grounds.filter(
    (g) => g.k === 'pitch' || g.k === 'stadium' || g.k === 'buses',
  );
  const cells = new Map<string, TreeSpot[]>();
  const key = (x: number, z: number) => `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
  const file = (t: TreeSpot) => {
    const k = key(t.x, t.z);
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(t);
  };
  o.known.forEach(file);
  const room = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const t of cells.get(key(x + i * 10, z + j * 10)) ?? [])
          if (Math.hypot(t.x - x, t.z - z) < (t.r + r) * 0.62) return false;
    return true;
  };
  const gap = 9;
  for (let u = -1040; u < 1040; u += gap) {
    yield;
    for (let v = -1040; v < 1040; v += gap) {
      const x = u + rand() * gap;
      const z = v + rand() * gap;
      const [lot, luck, kind, size] = [rand(), rand(), rand(), rand()];
      if (cityDistance(x, z) > 1.05 || coreDistance(x, z) < 0.42) continue;
      const green = o.green ? o.green.at(x, z) : 0.35;
      if (lot > 0.06 + green * 0.72) continue;
      const field = o.real.fields.some((r) => pointInPolygon(r, x, z));
      if (field && luck > 0.05) continue; // a lone tree on a bund
      if (open.some((g) => pointInPolygon(g.ring, x, z))) continue;
      const t: TreeSpot =
        kind < 0.24
          ? { x, z, h: 7 + size * 5.5, r: 1.3, kind: 'palm' }
          : kind < 0.42
            ? { x, z, h: 2.4 + size * 1.3, r: 1.2, kind: 'banana' }
            : { x, z, h: 3.4 + size * size * 7, r: 1.4 + size * 2.4 + luck * 0.6 };
      if (o.town.building(x, z) || o.collider.insideSolid(x, z)) continue;
      const wall = Math.min(1.1, t.r * 0.6);
      if ([[wall, 0], [-wall, 0], [0, wall], [0, -wall]].some(([a, b]) => o.town.building(x + a!, z + b!))) continue; // prettier-ignore
      if (o.town.onRoad(x, z, 0.9) || !room(x, z, t.r)) continue;
      out.push(t);
      file(t);
    }
  }
  return out;
}
