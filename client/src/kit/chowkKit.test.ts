import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import { Buckets, buildLot, clipPolygon, Lot, type LotSpec, v } from './chowkKit';

// A 12 x 15 m lot whose street wall (z = 0) faces south (+z), like a shophouse.
const ring = [0, 0, 12, 0, 12, -15, 0, -15];
const spec: LotSpec = {
  id: 'test',
  name: 'test shophouse',
  ground: 3.6,
  levels: [3],
  wall: '#cccccc',
  faces: [
    {
      dir: [0, 1],
      recess: 1.2,
      pier: '#888888',
      bays: [
        { w: 4, kind: 'shutter' },
        { w: 4, kind: 'open', room: 'goods', steps: 1 },
        { w: 4, kind: 'shutter' },
      ],
      floors: [{ kind: 'balcony', rail: '#333333' }],
    },
  ],
};

function walk(col: CollisionWorld, x: number, z: number, dz: number) {
  let feet = col.floorAt(x, z, 0);
  for (let i = 0; i < 200; i++) {
    [x, z] = col.move(x, z, 0, dz / 200, feet);
    feet = col.floorAt(x, z, feet);
  }
  return { x, z, feet, zone: col.zoneAt(x, z) };
}

describe('chowk building kit', () => {
  it('clips a polygon to a half-plane', () => {
    const square = [v(0, 0), v(4, 0), v(4, 4), v(0, 4)];
    const left = clipPolygon(square, v(1, 0), 1);
    expect(Math.max(...left.map((p) => p.x))).toBeCloseTo(1);
    expect(left).toHaveLength(4);
  });

  it('winds lots so the street wall faces out', () => {
    const lot = new Lot(ring);
    const face = lot.face([0, 1]);
    expect(face.out.y).toBeCloseTo(1);
    expect(face.width).toBeCloseTo(12);
  });

  it('builds geometry and one walk-in room per open bay', () => {
    const buckets = new Buckets();
    const { doors, top } = buildLot(spec, ring, buckets, new CollisionWorld());
    expect(top).toBeCloseTo(6.6);
    expect(doors).toHaveLength(1);
    expect(doors[0]!.inward.y).toBeCloseTo(-1);
    expect(buckets.parts.masonry.length).toBeGreaterThan(10);
    expect(buckets.parts.inner.length).toBeGreaterThan(0);
  });

  it('lets the walker into the open shop and stops them at the shutters', () => {
    const col = new CollisionWorld();
    const { doors } = buildLot(spec, ring, new Buckets(), col);
    const door = doors[0]!.at;
    const inside = walk(col, door.x, 4, -7);
    expect(inside.zone).toBe('zone.goods');
    expect(inside.feet).toBeCloseTo(0.37);
    const out = walk(col, inside.x, inside.z, 9);
    expect(out.zone).toBeNull();
    expect(out.z).toBeGreaterThan(3);
    const shutter = walk(col, 2, 4, -7);
    expect(shutter.z).toBeGreaterThan(-1.3); // shutters sit at the back of the 1.2 m arcade
    expect(col.insideSolid(shutter.x, shutter.z)).toBe(false);
  });
});
