import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildSangitChowk, SANGIT_FLAG_TOP, SANGIT_RADIUS } from './sangitChowk';

describe('Sangit Chowk island', () => {
  const island = buildSangitChowk();
  const box = new THREE.Box3().setFromObject(island);

  it('stands on the ground, the flagpole its tallest part', () => {
    expect(box.min.y).toBeCloseTo(0, 2);
    expect(box.max.y).toBeGreaterThan(SANGIT_FLAG_TOP - 0.1);
    expect(box.max.y).toBeLessThan(SANGIT_FLAG_TOP + 0.3);
  });

  it('keeps to a small island, the flag flying within a metre and a half of it', () => {
    expect(box.max.x).toBeLessThan(SANGIT_RADIUS + 1.5);
    expect(box.min.x).toBeGreaterThan(-SANGIT_RADIUS - 0.2);
    expect(box.min.z).toBeGreaterThan(-SANGIT_RADIUS - 1.5);
    expect(box.max.z).toBeLessThan(SANGIT_RADIUS + 0.2);
  });

  it('bakes into one mesh per colour and stays light', () => {
    let meshes = 0,
      triangles = 0;
    island.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      expect(o.castShadow).toBe(true);
      triangles += o.geometry.getAttribute('position').count / 3;
    });
    expect(meshes).toBeGreaterThan(8);
    expect(meshes).toBeLessThan(20);
    expect(triangles).toBeLessThan(25_000);
  });
});
