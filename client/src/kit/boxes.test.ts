import * as THREE from 'three';
import { expect, it } from 'vitest';
import { plainBox } from './boxes';

it('makes the very box three.js would', () => {
  const fast = plainBox(4, 1, -2, 3, 0.5, 7);
  const slow = new THREE.BoxGeometry(3, 0.5, 7).translate(4, 1, -2).toNonIndexed();
  for (const name of ['position', 'normal', 'uv']) {
    const [a, b] = [fast, slow].map((g) => [...g.getAttribute(name).array]);
    expect(a).toHaveLength(b!.length);
    a!.forEach((v, i) => expect(v).toBeCloseTo(b![i]!, 5));
  }
});
