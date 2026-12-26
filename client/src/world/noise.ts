import * as THREE from 'three';

/**
 * Smooth noise for the ground, ready made. Working it out in the shader took a hundred rounds
 * of arithmetic for every pixel of road and earth, which is what made good laptops with
 * built-in graphics stutter. Now it is one look at a small picture: red holds one random value
 * per cell, green the sum of four octaves (drawn finely enough to be read as it is).
 */

/** Cells along each side before the first repeats; the sum repeats after `REPEAT`. */
const SIZE = 1024;
const REPEAT = 32;

/** The values: `cells` one per texel, `sum` between 0 and 0.94 with 0.47 in the middle. */
export function makeNoise(size = SIZE, repeat = REPEAT) {
  const out = new Uint8Array(size * size * 2);
  let seed = 90210;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return ((seed >>> 8) & 0xffff) / 0xffff;
  };
  for (let i = 0; i < size * size; i++) out[i * 2] = Math.round(rand() * 255);
  const sum = new Float32Array(size * size);
  let amount = 0.5;
  for (let cells = repeat, k = 0; k < 4; k++, cells *= 2, amount /= 2) {
    const at = new Float32Array(cells * cells).map(rand);
    // Where along each side the cell begins, and how far on to the next.
    const from = new Uint16Array(size);
    const on = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const t = (i / size) * cells;
      from[i] = Math.floor(t);
      const f = t - from[i]!;
      on[i] = f * f * (3 - 2 * f);
    }
    // First every row of cells drawn out to its full width, then down between the rows.
    const rows = new Float32Array(cells * size);
    for (let y = 0; y < cells; y++)
      for (let x = 0; x < size; x++) {
        const a = at[y * cells + from[x]!]!;
        const b = at[y * cells + ((from[x]! + 1) % cells)]!;
        rows[y * size + x] = amount * (a + (b - a) * on[x]!);
      }
    for (let y = 0; y < size; y++) {
      const a = from[y]! * size;
      const b = ((from[y]! + 1) % cells) * size;
      const v = on[y]!;
      for (let x = 0; x < size; x++)
        sum[y * size + x]! += rows[a + x]! + (rows[b + x]! - rows[a + x]!) * v;
    }
  }
  for (let i = 0; i < size * size; i++) out[i * 2 + 1] = Math.round(sum[i]! * 255);
  return out;
}

const uNoise = { value: null as THREE.DataTexture | null };

/** For the `uniforms` of a shader with NOISE_GLSL in it. */
export function noiseUniform() {
  if (!uNoise.value) {
    const tex = new THREE.DataTexture(makeNoise(), SIZE, SIZE, THREE.RGFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    uNoise.value = tex;
  }
  return uNoise;
}

/** gNoise: 0–1, smooth from cell to cell. gFbm: four octaves of it. */
export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoise;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${SIZE.toFixed(1)}, 0.0).r;
}
float gFbm(vec2 p) {
  #ifdef NOISE_SHARP
    return textureLod(uNoise, p / ${REPEAT.toFixed(1)} + ${(0.5 / SIZE).toFixed(6)}, 0.0).g;
  #else
    return texture2D(uNoise, p / ${REPEAT.toFixed(1)} + ${(0.5 / SIZE).toFixed(6)}).g;
  #endif
}`;
