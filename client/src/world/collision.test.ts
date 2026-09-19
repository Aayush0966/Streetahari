import { describe, expect, it } from 'vitest';
import { CollisionWorld, PLAYER_RADIUS } from './collision';

// A 10 x 10 m room with a 1.4 m doorway in its south wall (z = 0), x from 0 to 10.
function room() {
  const w = new CollisionWorld();
  w.addWall(0, 0, 4.3, 0, 0, 3);
  w.addWall(5.7, 0, 10, 0, 0, 3);
  w.addWall(10, 0, 10, -10, 0, 3);
  w.addWall(10, -10, 0, -10, 0, 3);
  w.addWall(0, -10, 0, 0, 0, 3);
  return w;
}

function walk(w: CollisionWorld, x: number, z: number, dx: number, dz: number, steps = 60) {
  let feet = w.floorAt(x, z, 0);
  for (let i = 0; i < steps; i++) {
    [x, z] = w.move(x, z, dx / steps, dz / steps, feet);
    feet = w.floorAt(x, z, feet);
  }
  return { x, z, feet };
}

describe('walk collision', () => {
  it('stops at a solid wall instead of passing through it', () => {
    const end = walk(room(), 2, 3, 0, -6);
    expect(end.z).toBeGreaterThanOrEqual(PLAYER_RADIUS - 1e-3);
  });

  it('slides along a wall when walking into it at an angle', () => {
    const end = walk(room(), 1, 2, 2, -4);
    expect(end.z).toBeGreaterThan(0);
    expect(end.x).toBeGreaterThan(2.9);
  });

  it('walks in and back out through the doorway without snagging on the jambs', () => {
    const w = room();
    const inside = walk(w, 5, 3, 0, -6);
    expect(inside.z).toBeCloseTo(-3, 1);
    const out = walk(w, inside.x, inside.z, 0, 6);
    expect(out.z).toBeCloseTo(3, 1);
  });

  it('cannot squeeze through a gap narrower than the walker', () => {
    const w = new CollisionWorld();
    w.addWall(0, 0, 4.8, 0, 0, 3);
    w.addWall(5.2, 0, 10, 0, 0, 3);
    const end = walk(w, 5, 3, 0, -6);
    expect(end.z).toBeGreaterThan(0);
  });

  it('climbs kerbs and stair risers but not a waist-high ledge', () => {
    const w = new CollisionWorld();
    w.addFloor([0, 0, 10, 0, 10, -2, 0, -2], 0.2); // kerb
    w.addFloor([0, -2, 10, -2, 10, -3, 0, -3], 0.35); // step
    w.addFloor([0, -3, 10, -3, 10, -6, 0, -6], 0.5); // landing
    w.addFloor([0, -6, 10, -6, 10, -8, 0, -8], 1.4); // too high
    w.addRing([0, -6, 10, -6, 10, -8, 0, -8], 0, 1.4);
    const end = walk(w, 5, 2, 0, -9);
    expect(end.feet).toBeCloseTo(0.5);
    expect(end.z).toBeGreaterThan(-6);
  });

  it('ignores walls that are entirely overhead or ankle-high', () => {
    const w = new CollisionWorld();
    w.addWall(0, 0, 10, 0, 2.6, 6); // a balcony slab overhead
    w.addWall(0, -2, 10, -2, 0, 0.15); // a painted kerb edge
    const end = walk(w, 5, 2, 0, -5);
    expect(end.z).toBeCloseTo(-3, 1);
  });

  it('finds open ground for a walker placed inside a building', () => {
    const w = new CollisionWorld();
    w.addRing([0, 0, 8, 0, 8, -8, 0, -8], 0, 9);
    expect(w.insideSolid(4, -4)).toBe(true);
    const [x, z] = w.freeSpot(4, -4);
    expect(w.insideSolid(x, z)).toBe(false);
  });

  it('reports labelled zones', () => {
    const w = new CollisionWorld();
    w.addZone([0, 0, 4, 0, 4, -4, 0, -4], 'interior.approx');
    expect(w.zoneAt(2, -2)).toBe('interior.approx');
    expect(w.zoneAt(6, -2)).toBeNull();
  });
});
