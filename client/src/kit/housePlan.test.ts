import { describe, expect, it } from 'vitest';
import { TownIndex } from '../world/townIndex';
import type { BuildingRecord, RoadRecord } from '../world/phase0';
import { runs } from './houseDetails';
import { boxAround, planHouse, storeys } from './housePlan';

const box = (x: number, z: number, w: number, d: number) => [
  x,
  z,
  x + w,
  z,
  x + w,
  z + d,
  x,
  z + d,
];
const house = (over: Partial<BuildingRecord> = {}): BuildingRecord => ({
  id: 'a',
  seed: 7,
  floors: 3,
  h: 9.6,
  hs: 'measured',
  a: 'house',
  polys: [[box(0, 0, 10, 8)]],
  ...over,
});
const road = { id: 'r', w: 6, cls: 'residential', pts: [-30, 14, 40, 14] } as unknown as RoadRecord;

describe('planHouse', () => {
  it('is the same house every time', () => {
    expect(planHouse(house())).toEqual(planHouse(house()));
  });

  it('puts the front door towards the street and no windows in a shared wall', () => {
    const a = house();
    const b = house({ id: 'b', polys: [[box(10.1, 0, 10, 8)]] });
    const plan = planHouse(a, { town: new TownIndex([a, b], [road]) });
    const door = plan.walls.find((w) => w.door >= 0)!;
    expect(door.nz).toBeCloseTo(1); // the road runs along the south side
    const shared = plan.walls.find((w) => w.nx > 0.9)!;
    expect(shared.role).toBe('touching');
    expect(shared.windows).toBe(0);
  });

  it('does what someone who knows the building says', () => {
    const plan = planHouse(house(), { fix: { wall: '#D9A441', floors: 2, roof: 'red' } });
    expect(plan).toMatchObject({ wall: '#D9A441', floors: 2, tin: 'red' });
    expect(planHouse(house(), { tin: 'blue', fix: { roof: 'flat' } }).tin).toBeNull();
  });

  it('fits whole storeys under the measured height', () => {
    for (const h of [2.4, 3.2, 6.5, 9.9, 21, 36]) {
      const s = storeys(h);
      expect(s.floors).toBeGreaterThanOrEqual(1);
      expect(s.floors * s.storey).toBeLessThanOrEqual(h + 0.01);
    }
  });
});

describe('boxAround', () => {
  it('finds the long axis of a turned rectangle', () => {
    const [c, s] = [Math.cos(0.5), Math.sin(0.5)];
    const turned = [-6, -2, 6, -2, 6, 2, -6, 2].map((_, i, p) =>
      i % 2 ? p[i - 1]! * s + p[i]! * c : p[i]! * c - p[i + 1]! * s,
    );
    const b = boxAround(turned);
    expect(b.long).toBeCloseTo(12);
    expect(b.across).toBeCloseTo(4);
    expect(b.fill).toBeCloseTo(1);
    expect(Math.abs(b.tx * c + b.tz * s)).toBeCloseTo(1);
  });
});

it('joins neighbouring balcony bays into one', () => {
  expect(runs(0b1101110, 7)).toEqual([
    { from: 1, n: 3 },
    { from: 5, n: 2 },
  ]);
});
