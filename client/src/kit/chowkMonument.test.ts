import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildChowkMonument, MONUMENT_HEIGHT } from './chowkMonument';

describe('chowk monument', () => {
  const monument = buildChowkMonument();
  const box = new THREE.Box3().setFromObject(monument);

  it('stands on the ground, ~6.6 m across, with the pole as the tallest part', () => {
    expect(box.min.y).toBeCloseTo(0, 1);
    expect(box.max.y).toBeGreaterThan(10); // CCTV / floodlight pole
    expect(box.max.y).toBeLessThan(12);
  });

  it('puts the crossed brick beams near the stated height', () => {
    const noPole = new THREE.Box3();
    monument.updateMatrixWorld(true);
    for (const child of monument.children) {
      if (child.name !== 'cctv-pole') noPole.expandByObject(child);
    }
    expect(noPole.max.y).toBeGreaterThan(MONUMENT_HEIGHT - 0.8);
    expect(noPole.max.y).toBeLessThan(MONUMENT_HEIGHT + 0.8);
  });

  it('is baked into a few meshes (one per material) that cast shadows', () => {
    let meshes = 0;
    monument.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        meshes++;
        expect(o.castShadow).toBe(true);
      }
    });
    expect(meshes).toBeGreaterThan(5);
    expect(meshes).toBeLessThan(40); // ~200 parts before baking
  });
});
