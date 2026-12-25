import { describe, expect, it } from 'vitest';
import { drawRoadMap, ROAD_MAP, roadLines } from './roadMap';

const read = (map: Uint8Array, x: number, z: number) => {
  const { half, size, from, to } = ROAD_MAP;
  const at = (v: number) => Math.floor(((v + half) / (2 * half)) * size);
  const o = (at(z) * size + at(x)) * 2;
  return { edge: (map[o]! / 255) * (to - from) + from, half: map[o + 1]! / 16 };
};

describe('road map', () => {
  const map = drawRoadMap(
    roadLines([{ pts: [100, 0, 200, 0], w: 8 }], [{ x: -100, z: -100, r: 20 }]),
  );

  it('says how far the edge of the tarmac is, on both sides of it', () => {
    expect(Math.abs(read(map, 150, 0).edge - 4)).toBeLessThan(0.8);
    expect(Math.abs(read(map, 150, 6).edge + 2)).toBeLessThan(0.8);
    expect(read(map, 150, 40).edge).toBe(ROAD_MAP.from);
  });

  it('gives a road its lanes and a square none', () => {
    expect(read(map, 150, 1).half).toBe(4);
    expect(read(map, -100, -100).edge).toBeCloseTo(ROAD_MAP.to);
    expect(read(map, -100, -100).half).toBe(0);
  });
});
