import * as THREE from 'three';
import { cityDistance, townGroundColour } from './cityBounds';
import type { Ring } from './phase0';

const HALF = 1260;
const STEP = 20;

/**
 * The dusty earth under the town, fading through scrub into the fields along its edge. Where
 * it hides the land below it (outskirts.ts) entirely it is solid and drawn first, so that the
 * costly land is only worked out where it shows; the rim, and the paddies inside the city,
 * are see-through.
 */
export function buildTownGround(fields: readonly Ring[] = []): THREE.Group {
  const n = (HALF * 2) / STEP;
  const pos = new Float32Array((n + 1) ** 2 * 3);
  const rgba = new Float32Array((n + 1) ** 2 * 4);
  const up = new Int8Array((n + 1) ** 2 * 4);
  const tint = new THREE.Color();
  for (let j = 0, k = 0; j <= n; j++)
    for (let i = 0; i <= n; i++, k++) {
      const x = -HALF + i * STEP;
      const z = -HALF + j * STEP;
      pos.set([x, 0, z], k * 3);
      up[k * 4 + 1] = 127;
      townGroundColour(x, z, tint).toArray(rgba, k * 4);
      rgba[k * 4 + 3] = THREE.MathUtils.clamp((1.1 - cityDistance(x, z)) / 0.09, 0, 1);
    }
  // Squares a field may reach into, with room for the soft edge of its mask.
  const wet = new Set<number>();
  for (const ring of fields) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      z0 = Math.min(z0, ring[i + 1]!);
      z1 = Math.max(z1, ring[i + 1]!);
    }
    const cell = (v: number) => Math.max(0, Math.min(n - 1, Math.floor((v + HALF) / STEP)));
    for (let j = cell(z0 - 8); j <= cell(z1 + 8); j++)
      for (let i = cell(x0 - 8); i <= cell(x1 + 8); i++) wet.add(j * n + i);
  }
  const solid: number[] = [];
  const rim: number[] = [];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      const quad = [a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2];
      const alphas = [a, a + 1, a + n + 1, a + n + 2].map((v) => rgba[v * 4 + 3]!);
      if (alphas.every((v) => v === 0)) continue;
      const whole = alphas.every((v) => v === 1) && !wet.has(j * n + i);
      (whole ? solid : rim).push(...quad);
    }
  const group = new THREE.Group();
  group.name = 'town-ground';
  for (const [index, transparent] of [
    [solid, false],
    [rim, true],
  ] as const) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(up, 4, true));
    geo.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
    geo.setIndex(index as number[]);
    const mesh = new THREE.Mesh(
      // Flat layers: fields at y = -0.05, town at 0, roads just above with a polygon
      // offset. All planes are subdivided: depth interpolated across one huge
      // triangle is too imprecise near the walk camera, and the fields below show
      // through. Offsets use constant units only; a slope factor pushes near,
      // grazing pixels past the near plane.
      geo,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        transparent,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.receiveShadow = true;
    mesh.name = transparent ? 'town rim' : 'town floor';
    group.add(mesh);
  }
  return group;
}
