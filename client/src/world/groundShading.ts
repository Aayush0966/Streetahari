import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from './atmosphere';
import type { Green } from './green';
import type { BuildingRecord, Ring } from './phase0';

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

const AO_HALF = 1060; // metres covered around the chowk
const AO_SIZE = 2048;

/**
 * One picture of the ground from above. Red: dark under the buildings and beside them.
 * Green: dark where there are fields, so the land under the town shows. Blue: how much grows
 * there, from the satellite; nothing on school yards and playgrounds, trodden bare.
 */
export function buildGroundAO(
  buildings: readonly BuildingRecord[],
  fields: readonly Ring[] = [],
  bare: readonly Ring[] = [],
  green: Green | null = null,
): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const sharp = document.createElement('canvas');
  sharp.width = sharp.height = AO_SIZE;
  const g = sharp.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, AO_SIZE, AO_SIZE);
  const s = AO_SIZE / (AO_HALF * 2);
  const fill = (r: Ring) => {
    g.beginPath();
    for (let i = 0; i < r.length; i += 2) {
      const x = (r[i]! + AO_HALF) * s;
      const y = (r[i + 1]! + AO_HALF) * s;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
  };
  g.globalCompositeOperation = 'multiply';
  const leaves = green?.picture();
  if (leaves) g.drawImage(leaves, 0, 0, AO_SIZE, AO_SIZE);
  g.fillStyle = '#0ff';
  for (const b of buildings) for (const [outer] of b.polys) fill(outer!);
  g.fillStyle = '#f0f';
  fields.forEach(fill);
  g.fillStyle = '#ff0';
  bare.forEach(fill);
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

/** Shared with the reflections in lens.ts, so puddles are in the same places. */
export const GROUND_NOISE = /* glsl */ `
float gHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x),
             mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
}
/** Noise that stays even far from the origin, for the finest detail. */
float gCell(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float gGrit(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gCell(i), gCell(i + vec2(1, 0)), u.x),
             mix(gCell(i + vec2(0, 1)), gCell(i + vec2(1, 1)), u.x), u.y);
}
float gFbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * gNoise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
/** 0 dry … 1 standing water; the whole surface shines a little when wet. */
float gPuddle(vec2 p, float wet) {
  float low = gFbm(p * 0.13 + 23.0) * 0.75 + gNoise(p * 0.7) * 0.25;
  return smoothstep(0.74 - 0.27 * wet, 0.79 - 0.27 * wet, low) * smoothstep(0.05, 0.35, wet);
}
/** Slope of the rings that raindrops make on standing water. */
vec2 gRings(vec2 p, float t) {
  vec2 s = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (2.6 + float(k) * 1.3) + float(k) * 7.3;
    vec2 c = floor(q);
    float h = gHash(c);
    float age = fract(t * 1.3 + h);
    vec2 d = fract(q) - 0.5 - (vec2(gHash(c + 3.1), gHash(c + 5.7)) - 0.5) * 0.5;
    float r = length(d);
    s += normalize(d + 1e-4) * sin((r - age * 0.45) * 60.0) * smoothstep(0.09, 0.0, abs(r - age * 0.45)) * (1.0 - age);
  }
  return s;
}
`;

const DETAIL = /* glsl */ `
uniform sampler2D uGroundAO;
uniform float uHasAO;
varying vec2 vGroundW;
float gWater = 0.0;
float gField = 0.0;
${AIR_GLSL}
${GROUND_NOISE}
vec3 groundDetail(vec3 base) {
  vec2 p = vGroundW;
  float px = length(fwidth(p));
  float fine = 1.0 - smoothstep(0.04, 0.25, px); // small details only up close
  vec3 c = base * (0.9 + 0.2 * gFbm(p * 0.06));
#if GROUND_KIND == 1
  c = mix(c, vec3(0.50, 0.48, 0.44), 0.30); // sun-bleached dusty tarmac
  // Subtle stepped asphalt repair tone variations
  float patchCell = gNoise(floor(p * 0.14 + 17.0));
  float patchMask = smoothstep(0.64, 0.70, patchCell) * smoothstep(0.45, 0.58, gFbm(p * 0.05 + 3.0));
  c = mix(c, c * 0.82 + vec3(0.02), patchMask * 0.32);
  // Gentle dusty shoulder drift
  float dust = smoothstep(0.48, 0.70, gFbm(p * 0.055 + 3.0));
  c = mix(c, vec3(0.64, 0.60, 0.52), dust * 0.28);
  // Subtle hairline tar cracks & tire wear
  vec2 kp = p * 0.9 + gNoise(p * 5.0) * 0.4;
  float crack = (1.0 - smoothstep(0.0, 0.01, abs(gNoise(kp + 12.0) - 0.5))) * fine * smoothstep(0.55, 0.7, gFbm(p * 0.12 + 9.0));
  c *= 1.0 - crack * 0.3;
  float oil = smoothstep(0.62, 0.70, gFbm(p * 0.28 + 41.0));
  c *= 1.0 - oil * 0.12;
  // Rare shallow surface wear (kept light so road stays natural)
  float holeN = gNoise(p * 0.38 + 9.0);
  float zoneN = smoothstep(0.52, 0.64, gFbm(p * 0.035 + 4.0));
  float pothole = smoothstep(0.70, 0.76, holeN) * zoneN;
  c = mix(c, c * 0.76, pothole * 0.40);
  // Subtle occasional damp spots near depressions
  float puddleF = gFbm(p * 0.09 + 77.0);
  float damp = smoothstep(0.60, 0.65, puddleF) * smoothstep(0.50, 0.60, gFbm(p * 0.02 + 8.0));
  c = mix(c, c * 0.84, damp * 0.30);
  c *= 0.96 + 0.09 * gNoise(p * 5.5) * fine; // fine aggregate grit
#else
  float mud = smoothstep(0.48, 0.64, gFbm(p * 0.08 + 5.0));
  c = mix(c, c * vec3(0.8, 0.76, 0.7), mud * 0.7); // trodden, darker soil
  float brickSpeck = smoothstep(0.68, 0.76, gNoise(p * 1.9 + 31.0)) * fine;
  c = mix(c, vec3(0.64, 0.40, 0.31), brickSpeck * 0.4); // crushed brick dust on earth verges
  float bare = smoothstep(0.5, 0.68, gFbm(p * 0.11 + 23.0));
  c = mix(c, vec3(0.60, 0.53, 0.42), bare * 0.45); // swept, pale and dusty
  c *= 0.90 + 0.18 * gNoise(p * 4.0) * fine; // rough gravel
#endif
#if GROUND_KIND == 2
  // Lawn and scrub: clumps of two greens over bare earth.
  float blade = gNoise(p * vec2(23.0, 9.0) + gNoise(p * 3.0) * 4.0);
  vec3 lawn = mix(vec3(0.16, 0.24, 0.06), vec3(0.34, 0.4, 0.13), gFbm(p * 0.7 + 3.0));
  lawn *= 0.75 + 0.5 * mix(0.5, blade, fine);
  c = mix(c, lawn, smoothstep(0.3, 0.52, gFbm(p * 0.45 + 60.0)) * 0.92);
#endif
#if GROUND_KIND == 0 && !defined(TRACK)
  // Grass takes the open ground that nobody sweeps or parks on, away from walls and shops.
  if (uHasAO > 0.5) {
    vec3 plan = texture2D(uGroundAO, (p + ${AO_HALF.toFixed(1)}) / ${(AO_HALF * 2).toFixed(1)}).rgb;
    float free = smoothstep(0.86, 0.99, plan.r);
    gField = 1.0 - plan.g;
    float grows = clamp(plan.b * 1.05 + 0.4 * (gFbm(p * 0.09) - 0.5), 0.0, 1.0);
    c = mix(c * vec3(1.04, 1.0, 0.92), c * vec3(0.8, 0.82, 0.72), grows); // damper soil under the gardens
    float tuft = 0.65 * gFbm(p * 0.045 + 60.0) + 0.35 * gFbm(p * 0.5);
    vec3 lawn = mix(vec3(0.11, 0.19, 0.04), vec3(0.24, 0.32, 0.085), gFbm(p * 0.3 + 3.0));
    lawn *= 0.8 + 0.4 * mix(0.5, gNoise(p * vec2(19.0, 8.0)), fine);
    c = mix(c, lawn, free * smoothstep(0.0, 0.13, tuft - mix(0.66, 0.27, grows)) * smoothstep(70.0, 170.0, length(p)) * 0.9);
  }
#endif
#ifdef SURFACE
  // The surface library brings its own stones.
#elif GROUND_KIND == 1
  // Up close: chips of stone bound in tar, lit from the sun's side, with a few loose ones.
  float near = 1.0 - smoothstep(0.003, 0.022, px);
  if (near > 0.01) {
    vec2 sunward = normalize(uSunDir.xz + 1e-4) * 0.35;
    float chips = gGrit(p * 95.0);
    float lit = chips - gGrit(p * 95.0 + sunward);
    float coarse = gGrit(p * 38.0);
    c *= 1.0 + near * (lit * 0.42 + (coarse - 0.5) * 0.2 + (gGrit(p * 11.0) - 0.5) * 0.1);
    c = mix(c, c * 1.5 + 0.015, near * smoothstep(0.8, 0.93, chips) * 0.55); // pale quartz
    c *= 1.0 - near * 0.4 * smoothstep(0.24, 0.1, chips); // pits
    vec2 cell = floor(p * 13.0);
    float loose = step(0.955, gCell(cell));
    vec2 at = fract(p * 13.0) - 0.5 - (vec2(gCell(cell + 7.0), gCell(cell + 19.0)) - 0.5) * 0.6;
    float size = 0.09 + 0.1 * gCell(cell + 31.0);
    c *= 1.0 - 0.45 * near * loose * smoothstep(size * 1.7, size * 0.7, length(at + sunward * 0.2));
    c = mix(c, vec3(0.34, 0.32, 0.29), near * loose * smoothstep(size, size * 0.8, length(at)) * 0.8);
  }
#else
  // Up close: stones, grit and wheel-polished chips, each with its own small shadow.
  float close = 1.0 - smoothstep(0.004, 0.03, px);
  if (close > 0.01) {
    vec2 cell = floor(p * 17.0);
    vec2 at = fract(p * 17.0) - 0.5 - (vec2(gHash(cell), gHash(cell + 9.0)) - 0.5) * 0.6;
    float size = gHash(cell + 4.0);
    float stone = smoothstep(0.26, 0.2, length(at) / (0.4 + size)) * step(0.55, size);
    float under = smoothstep(0.36, 0.2, length(at - vec2(0.09)) / (0.4 + size)) * step(0.55, size);
    c *= 1.0 - 0.3 * under * close * (1.0 - stone);
    c = mix(c, c * (0.8 + 0.75 * gHash(cell + 2.0)), stone * close);
    c *= 1.0 + (gGrit(p * 90.0) - 0.5) * 0.28 * close;
  }
#endif
  // Coloured powder trodden into the ground at Holi.
  if (uHoli > 0.01) {
    float splash = gFbm(p * 0.55 + 90.0);
    float hue = gHash(floor(p * 0.21 + gNoise(p * 0.4) * 1.5));
    vec3 dye = clamp(abs(fract(hue + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
    c = mix(c, dye * 0.62 + 0.06, smoothstep(0.5, 0.68, splash) * uHoli * (0.45 + 0.4 * gNoise(p * 6.0)));
  }
  gWater = gPuddle(p, uWet);
  c *= mix(1.0, 0.56, uWet * (0.75 + 0.25 * gFbm(p * 0.3)));
  c = mix(c, c * 0.45, gWater);
  if (uHasAO > 0.5) {
    float ao = texture2D(uGroundAO, (p + ${AO_HALF.toFixed(1)}) / ${(AO_HALF * 2).toFixed(1)}).r;
    c *= mix(0.5, 1.0, ao);
  }
  return c;
}
`;

/** 'earth' for the town, 'track' for earth lanes, 'asphalt' for roads, 'grass' for gardens. */
export function applyGroundDetail(
  material: THREE.MeshLambertMaterial,
  kind: 'earth' | 'track' | 'asphalt' | 'grass',
  ao: THREE.Texture | null,
) {
  material.defines = {
    ...(material.defines ?? {}),
    GROUND_KIND: kind === 'asphalt' ? 1 : kind === 'grass' ? 2 : 0,
    ...(kind === 'track' ? { TRACK: '' } : {}),
  };
  material.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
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
        '#include <color_fragment>\ndiffuseColor.rgb = groundDetail(diffuseColor.rgb);\ndiffuseColor.a *= 1.0 - smoothstep(0.25, 0.75, gField);',
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        if (uWet > 0.01) {
          // Wet ground mirrors the sky, most of all at a grazing angle.
          vec3 look = normalize(vec3(vGroundW.x, 0.0, vGroundW.y) - cameraPosition);
          vec3 up = vec3(0.0, 1.0, 0.0);
          up.xz += gRings(vGroundW, uTime) * 0.14 * uRain * (1.0 - smoothstep(0.02, 0.08, length(fwidth(vGroundW))));
          up.xz += (vec2(gNoise(vGroundW * 9.0), gNoise(vGroundW * 9.0 + 40.0)) - 0.5) * 0.12 * (1.0 - gWater);
          vec3 back = reflect(look, normalize(up));
          float glance = 0.02 + 0.98 * pow(1.0 - clamp(-look.y, 0.0, 1.0), 5.0);
          outgoingLight = mix(outgoingLight, airSky(back), glance * uWet * mix(0.3, 0.95, gWater));
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => `itahari-ground-v6-${kind}-${ao ? 'ao' : 'noao'}`;
  material.needsUpdate = true;
}
