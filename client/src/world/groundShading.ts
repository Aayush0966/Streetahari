import * as THREE from 'three';
import type { BuildingRecord } from './phase0';

/**
 * Ground detail and baked ambient occlusion for the flat layers (town earth, roads, the
 * paved junction), done in the shader from world position, so the ground needs no
 * texture files and costs no extra draw calls.
 *
 *  - AO: building footprints are drawn into a small canvas and blurred; the ground
 *    darkens where it meets a wall, like the soft contact shadow in the reference shots.
 *  - asphalt: dusty, sun-bleached grey with dust drifts, oil stains, potholes and
 *    puddles (owner's reference captures, chowk approaches after rain).
 *  - earth: forecourts and verges with mud patches, puddles and gravel speckle.
 * Detail fades out by distance (fwidth) so nothing shimmers.
 */

export const AO_HALF = 520; // metres covered around the chowk (same as the town ground)
const AO_SIZE = 1024;

export function buildGroundAO(buildings: BuildingRecord[]): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const sharp = document.createElement('canvas');
  sharp.width = sharp.height = AO_SIZE;
  const g = sharp.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, AO_SIZE, AO_SIZE);
  g.fillStyle = '#000';
  const s = AO_SIZE / (AO_HALF * 2);
  for (const b of buildings) {
    for (const rings of b.polys) {
      const r = rings[0]!;
      g.beginPath();
      for (let i = 0; i < r.length; i += 2) {
        const x = (r[i]! + AO_HALF) * s;
        const y = (r[i + 1]! + AO_HALF) * s;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    }
  }
  const soft = document.createElement('canvas');
  soft.width = soft.height = AO_SIZE;
  const sg = soft.getContext('2d')!;
  sg.filter = 'blur(3px)'; // ~3 m of falloff
  sg.drawImage(sharp, 0, 0);
  const tex = new THREE.CanvasTexture(soft);
  tex.flipY = false; // canvas row = +z, as the shader expects
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const NOISE = /* glsl */ `
float gHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x),
             mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
}
float gFbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * gNoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
`;

const DETAIL = /* glsl */ `
uniform sampler2D uGroundAO;
uniform float uHasAO;
varying vec2 vGroundW;
${NOISE}
vec3 groundDetail(vec3 base) {
  vec2 p = vGroundW;
  float px = length(fwidth(p));
  float fine = 1.0 - smoothstep(0.04, 0.25, px); // small details only up close
  vec3 c = base * (0.9 + 0.2 * gFbm(p * 0.06));
#if GROUND_KIND == 1
  c = mix(c, vec3(0.5, 0.49, 0.46), 0.3); // sun-bleached: paler than fresh asphalt
  float dust = smoothstep(0.5, 0.75, gFbm(p * 0.045 + 3.0));
  c = mix(c, vec3(0.66, 0.62, 0.54), dust * 0.32);
  float oil = smoothstep(0.7, 0.8, gFbm(p * 0.3 + 41.0));
  c *= 1.0 - oil * 0.3;
  float pothole = smoothstep(0.86, 0.9, gNoise(p * 0.32 + 9.0)) * smoothstep(0.45, 0.6, gFbm(p * 0.02 + 4.0));
  c = mix(c, c * 0.42, pothole);
  float puddle = smoothstep(0.72, 0.76, gFbm(p * 0.08 + 77.0)) * smoothstep(0.5, 0.65, gFbm(p * 0.015 + 8.0));
  c = mix(c, vec3(0.3, 0.34, 0.4), puddle * 0.8);
  c *= 0.96 + 0.08 * gNoise(p * 4.0) * fine; // aggregate
#else
  float mud = smoothstep(0.58, 0.75, gFbm(p * 0.07 + 5.0));
  c = mix(c, c * 0.68, mud * 0.6);
  float puddle = smoothstep(0.77, 0.81, gFbm(p * 0.11 + 23.0));
  c = mix(c, vec3(0.33, 0.36, 0.41), puddle * 0.75);
  c *= 0.93 + 0.12 * gNoise(p * 3.0) * fine; // gravel
#endif
  if (uHasAO > 0.5) {
    float ao = texture2D(uGroundAO, (p + ${AO_HALF.toFixed(1)}) / ${(AO_HALF * 2).toFixed(1)}).r;
    c *= mix(0.5, 1.0, ao);
  }
  return c;
}
`;

/** Patch a ground material: 'earth' for the town ground, 'asphalt' for roads. */
export function applyGroundDetail(
  material: THREE.MeshLambertMaterial,
  kind: 'earth' | 'asphalt',
  ao: THREE.Texture | null,
) {
  material.defines = { ...(material.defines ?? {}), GROUND_KIND: kind === 'asphalt' ? 1 : 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGroundAO = { value: ao };
    shader.uniforms.uHasAO = { value: ao ? 1 : 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGroundW;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundW = (modelMatrix * vec4(transformed, 1.0)).xz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${DETAIL}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = groundDetail(diffuseColor.rgb);',
      );
  };
  material.customProgramCacheKey = () => `itahari-ground-${kind}-${ao ? 'ao' : 'noao'}`;
  material.needsUpdate = true;
}
