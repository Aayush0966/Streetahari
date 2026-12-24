import { describe, expect, it } from 'vitest';
import { cityDistance, coreDistance, clipPolyline, compounds, keepBuilding } from './cityBounds';
import type { BuildingRecord } from './phase0';

const square = (id: string, x: number, z: number, floors = 2): BuildingRecord => ({
  id,
  seed: 1,
  floors,
  h: floors * 3,
  hs: 'gob25d',
  polys: [[[x - 4, z - 4, x + 4, z - 4, x + 4, z + 4, x - 4, z + 4]]],
});

describe('city limits', () => {
  it('keeps the four places the owner named inside the surveyed middle', () => {
    expect(coreDistance(-96, -205)).toBeLessThan(1); // Purwanchal Cafe, Aitabare Path
    expect(coreDistance(48, 302)).toBeLessThan(1); // Golden Chowk
    expect(coreDistance(330, 150)).toBeLessThan(1); // Itahari Mall
    expect(coreDistance(-209, 33)).toBeLessThan(1); // Pathibhara Mandir
    expect(coreDistance(0, -420)).toBeGreaterThan(1.2);
    expect(coreDistance(480, 0)).toBeGreaterThan(1.2);
  });

  it('reaches about a kilometre out, short of Budhi Khola', () => {
    for (const [x, z] of [[900, 0], [-900, 0], [0, -880], [0, 880], [640, 760]] as const)
      expect(cityDistance(x, z)).toBeLessThan(1); // prettier-ignore
    expect(cityDistance(1200, 0)).toBeGreaterThan(1);
    expect(cityDistance(1064, 650)).toBeGreaterThan(1);
  });

  it('drops tall buildings outside and thins small ones in the fringe', () => {
    expect(keepBuilding(square('a', 10, 10, 6))).toBe(true);
    expect(keepBuilding(square('b', 0, -1300, 2))).toBe(false);
    expect(keepBuilding(square('c', 0, -1010, 5))).toBe(false);
    const fringe = Array.from({ length: 200 }, (_, i) => keepBuilding(square(`f${i}`, 0, -985, 2)));
    const kept = fringe.filter(Boolean).length;
    expect(kept).toBeGreaterThan(10);
    expect(kept).toBeLessThan(150);
  });

  it('clips a road where it leaves town, interpolating the end point', () => {
    const runs = clipPolyline([0, 0, 0, -700, 0, -1600], 1);
    expect(runs).toHaveLength(1);
    const run = runs[0]!;
    const endZ = run.at(-1)!;
    expect(cityDistance(0, endZ)).toBeCloseTo(1, 2);
    expect(clipPolyline([0, -1300, 0, -1600], 1)).toHaveLength(0);
  });

  it('reads a landmark slab over several real buildings as their compound', () => {
    const yard: BuildingRecord = {
      ...square('yard', 0, 0, 1),
      lm: 'school',
      polys: [[[-30, -30, 30, -30, 30, 30, -30, 30]]],
    };
    const blocks = [square('a', -20, 0), square('b', 20, 0), square('c', 0, 20)];
    const found = compounds([yard, ...blocks, square('d', 60, 0)]);
    expect([...found.get('yard')!]).toEqual(['a', 'b', 'c']);
    expect(compounds([{ ...yard, polys: blocks[0]!.polys }, ...blocks]).size).toBe(0);
  });
});
