import { describe, expect, it } from 'vitest';
import type { RoadRecord } from './phase0';
import { TownIndex } from './townIndex';

const road = (pts: number[], w = 6) =>
  ({ id: 'r', w, cls: 'residential', pts }) as unknown as RoadRecord;

describe('TownIndex', () => {
  const town = new TownIndex(
    [{ polys: [[[100, 100, 112, 100, 112, 108, 100, 108]]] }],
    [road([0, 0, 200, 0]), road([0, 90, 200, 90], 4)],
  );

  it('knows where the buildings are', () => {
    expect(town.building(106, 104)).not.toBeNull();
    expect(town.building(98, 104)).toBeNull();
  });

  it('finds the nearest street and its direction', () => {
    const near = town.road(106, 97, 30)!;
    expect(near.d).toBeCloseTo(7);
    expect(near.half).toBe(2);
    expect(Math.abs(near.dx)).toBeCloseTo(1);
    expect(town.road(106, 45, 5)).toBeNull();
  });
});
