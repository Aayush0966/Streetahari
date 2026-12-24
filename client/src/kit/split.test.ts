import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cullFar, splitMesh } from './split';

describe('a mesh cut into blocks', () => {
  const plane = new THREE.PlaneGeometry(400, 400, 20, 20).rotateX(-Math.PI / 2);
  const area = (g: THREE.BufferGeometry) => {
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let sum = 0;
    for (let i = 0; i < g.index!.count; i += 3) {
      const p = g.getAttribute('position');
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, g.index!.getX(i + k)));
      sum += new THREE.Triangle(a, b, c).getArea();
    }
    return sum;
  };
  const group = splitMesh(new THREE.Mesh(plane.clone()), 100, 120);

  it('keeps every triangle', () => {
    expect(group.children.length).toBeGreaterThanOrEqual(16);
    const sum = group.children.reduce((s, o) => s + area((o as THREE.Mesh).geometry), 0);
    expect(sum).toBeCloseTo(160000, 0);
  });

  it('hides the far blocks', () => {
    const all = new THREE.Group().add(group);
    cullFar(all, new THREE.Vector3(-200, 2, -200));
    const seen = group.children.filter((o) => o.visible);
    expect(seen.length).toBeGreaterThan(2);
    expect(seen.length).toBeLessThan(group.children.length / 2);
  });
});
