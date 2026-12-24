import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cityDistance } from './cityBounds';
import type { CityExtras } from './extras';
import { buildFringe } from './fringe';

const extras = JSON.parse(
  readFileSync(new URL('../../public/tiles/extras.json', import.meta.url)).toString(),
) as CityExtras;

const spots = (fine: boolean) => {
  const out: THREE.Vector3[] = [];
  const m = new THREE.Matrix4();
  buildFringe(extras, [[1300, 0, 20, 20]], fine).group.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || o.instanceColor) return; // trunks have no tint
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, m);
      out.push(new THREE.Vector3().setFromMatrixPosition(m));
    }
  });
  return out;
};

describe('gardens round the town', () => {
  const trees = spots(true);

  it('stand outside the town, off the roads and out of the river', () => {
    expect(trees.length).toBeGreaterThan(2000);
    for (const t of trees) {
      expect(cityDistance(t.x, t.z)).toBeGreaterThan(1);
      expect(Math.hypot(t.x - 1300, t.z)).toBeGreaterThan(40);
    }
    const highway = extras.roads
      .filter((r) => r[0]! > 80)
      .flatMap((r) => {
        const at: [number, number][] = [];
        for (let i = 1; i < r.length; i += 2) at.push([r[i]! / 10, r[i + 1]! / 10]);
        return at;
      })
      .filter(([x, z]) => Math.hypot(x, z) < 1600);
    expect(highway.length).toBeGreaterThan(5);
    for (const [x, z] of highway)
      expect(trees.some((t) => Math.hypot(t.x - x, t.z - z) < 4)).toBe(false);
  });

  it('are fewer on a phone', () => {
    expect(spots(false).length).toBeLessThan(trees.length / 2);
  });
});
