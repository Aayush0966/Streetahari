import * as THREE from 'three';

/** Bake a small falloff once for all the lamps in a draw call. The shader only samples the result. */
export function lightMap(intensity: (u: number, v: number) => number) {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const value = intensity(x / (size - 1), y / (size - 1));
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * value);
    }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Broad light below the pole, tighter round the bulb. Both the intensity and its slope go to zero at the rim. */
export function lamplight(u: number, v: number, falloff = 5) {
  const r2 = (2 * u - 1) ** 2 + (2 * v - 1) ** 2;
  return Math.max(0, 1 - r2) ** 2 / (1 + falloff * r2);
}

/** The near edge is at the front wheels. The beam spreads and softens along local +X. */
export function headlight(u: number, v: number) {
  const across = (2 * v - 1) / (0.28 + 0.72 * u);
  const reach = THREE.MathUtils.smoothstep(u, 0, 0.2) * (1 - THREE.MathUtils.smoothstep(u, 0.2, 1));
  return reach * Math.max(0, 1 - across * across) ** 2;
}
