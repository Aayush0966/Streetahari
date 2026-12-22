import { describe, expect, it } from 'vitest';
import { cityDistance, clipPolyline, compounds, keepBuilding } from './cityBounds';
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
  it('keeps the four places the owner named inside the town', () => {
    expect(cityDistance(-96, -205)).toBeLessThan(1); // Purwanchal Cafe, Aitabare Path
    expect(cityDistance(48, 302)).toBeLessThan(1); // Golden Chowk
    expect(cityDistance(330, 150)).toBeLessThan(1); // Itahari Mall
    expect(cityDistance(-209, 33)).toBeLessThan(1); // Pathibhara Mandir
    expect(cityDistance(0, -420)).toBeGreaterThan(1.2);
    expect(cityDistance(480, 0)).toBeGreaterThan(1.2);
  });

  it('drops tall buildings outside and thins small ones in the fringe', () => {
    expect(keepBuilding(square('a', 10, 10, 6))).toBe(true);
    expect(keepBuilding(square('b', 0, -480, 2))).toBe(false);
    expect(keepBuilding(square('c', 0, -270, 5))).toBe(false);
    const fringe = Array.from({ length: 200 }, (_, i) => keepBuilding(square(`f${i}`, 0, -255, 2)));
    const kept = fringe.filter(Boolean).length;
    expect(kept).toBeGreaterThan(10);
    expect(kept).toBeLessThan(150);
  });

  it('clips a road where it leaves town, interpolating the end point', () => {
    const runs = clipPolyline([0, 0, 0, -300, 0, -600], 1);
    expect(runs).toHaveLength(1);
    const run = runs[0]!;
    const endZ = run.at(-1)!;
    expect(cityDistance(0, endZ)).toBeCloseTo(1, 2);
    expect(clipPolyline([0, -500, 0, -600], 1)).toHaveLength(0);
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
