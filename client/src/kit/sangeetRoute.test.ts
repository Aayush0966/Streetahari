import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '../world/collision';
import type { Phase0Data } from '../world/phase0';
import { buildChowkRows } from './chowkRows';
import { buildJunction } from './chowkJunction';

const data = JSON.parse(readFileSync(new URL('../../public/tiles/phase0.json', import.meta.url), 'utf8')) as Phase0Data;

describe('mapped route to Sangeet Chowk', () => {
  it('keeps the mapped connector walkable from the north exit to the destination', () => {
    const collision = new CollisionWorld();
    const rows = buildChowkRows(data.buildings, new THREE.Texture(), collision, data.roads);
    for (const b of data.buildings) {
      if (!rows.replaced.has(b.id)) for (const polygon of b.polys) for (const ring of polygon) collision.addRing(ring, 0, b.h);
    }
    buildJunction(collision);
    const waypoints = [[11.4, 20.9], [15.3, 15.7], [16.8, 9.4], [15.8, 2.9], [12.3, -2.6], [11.4, -14.9], [15.8, -20.4], [17.5, -25.3], [18.3, -29.7], [19.3, -50], [91.6, -55.7], [107.5, -57.9], [124.3, -62.5], [132.5, -65.9]];
    let [x, z] = waypoints[0]!;
    let feet = 0;
    for (const [tx, tz] of waypoints.slice(1)) {
      const steps = Math.ceil(Math.hypot(tx! - x!, tz! - z!) / 0.25);
      for (let i = 0; i < steps; i++) {
        const dx = (tx! - x!) / (steps - i), dz = (tz! - z!) / (steps - i);
        [x, z] = collision.move(x!, z!, dx, dz, feet);
        feet = collision.floorAt(x, z, feet);
      }
      expect(Math.hypot(x! - tx!, z! - tz!), `blocked near ${tx}, ${tz}; reached ${x}, ${z}`).toBeLessThan(1);
    }
  });
});
