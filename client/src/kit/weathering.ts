import * as THREE from 'three';

/**
 * World-space weathering for the hand-modelled chowk frontages (chowkKit, qfxStreetRow,
 * centralPlaza): their walls are flat vertex colours, which is what makes them read as a
 * clean 3D model next to a photo. This patch adds, without UVs or geometry changes:
 *
 *   - plaster / concrete grain and blotchy, sun-faded paint (triplanar value noise)
 *   - rain streaks running down vertical walls, darker under every slab line (~3 m)
 *   - rising damp and splash grime in the bottom metre
 *   - hairline cracks and a few patched spots
 *   - dust settling on up-facing surfaces (ledges, slabs, parapet tops)
 *
 * All of it fades with distance (fwidth) so far walls don't shimmer. One shader variant
 * per material: no draw calls are added.
 */

const CHUNK = /* glsl */ `
varying vec3 vWxPos;
varying vec3 vWxNormal;
float wxHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float wxNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wxHash(i), wxHash(i + vec3(1,0,0)), f.x), mix(wxHash(i + vec3(0,1,0)), wxHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wxHash(i + vec3(0,0,1)), wxHash(i + vec3(1,0,1)), f.x), mix(wxHash(i + vec3(0,1,1)), wxHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float wxFbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * wxNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
vec3 weatherWall(vec3 c) {
  vec3 p = vWxPos;
  vec3 n = normalize(vWxNormal);
  float px = length(fwidth(p));
  float fine = 1.0 - smoothstep(0.03, 0.25, px);
  float mid = 1.0 - smoothstep(0.15, 0.9, px);
  // Along-wall coordinate for vertical faces.
  float along = abs(n.x) > abs(n.z) ? p.z : p.x;
  float up = n.y;
  if (up > 0.6) {
    // Ledges, slabs and parapet tops: dust and dark wet patches.
    c *= 0.86 + 0.18 * wxFbm(p * 0.7);
    c = mix(c, vec3(0.62, 0.57, 0.5), 0.22 * fine);
    return c;
  }
  // Blotchy, faded paint and patched plaster.
  c *= 0.88 + 0.2 * wxFbm(p * 0.35 + 3.0);
  c *= 0.95 + 0.08 * wxFbm(p * 2.2) * mid;
  float patchy = smoothstep(0.72, 0.76, wxFbm(p * 0.6 + 11.0));
  c = mix(c, c * vec3(1.08, 1.06, 1.02), patchy * 0.6 * mid);
  // Rain streaks: vertical columns that fade downwards from each slab line (~every 3 m).
  float col = floor(along / 0.35);
  float rnd = wxHash(vec3(col, floor(p.y / 3.0), 7.0));
  float fromSlab = fract(p.y / 3.0); // 1 just under a slab, 0 just above the next one
  float streak = step(0.62, rnd) * smoothstep(0.15 + 0.5 * wxHash(vec3(col, 3.0, 1.0)), 1.0, fromSlab);
  c *= 1.0 - 0.18 * streak * mix(0.4, 1.0, mid);
  c *= 1.0 - 0.1 * smoothstep(0.86, 1.0, fromSlab); // dark band under each slab edge
  // Rising damp and splash grime at the foot.
  float damp = 1.0 - smoothstep(0.0, 0.7 + 0.6 * wxNoise(vec3(along * 0.8, 0.0, 3.0)), p.y);
  c *= 1.0 - 0.3 * damp;
  // Hairline cracks.
  float crack = smoothstep(0.985, 1.0, 1.0 - abs(wxNoise(vec3(along * 1.7, p.y * 1.7, 5.0)) - 0.5) * 2.0);
  c *= 1.0 - 0.35 * crack * fine * step(0.55, wxNoise(p * 0.4 + 9.0));
  return c;
}
`;

const VERTEX_DECL = 'varying vec3 vWxPos;\nvarying vec3 vWxNormal;';
const VERTEX_MAIN = `
#ifdef USE_INSTANCING
  vec4 wxWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
  vWxNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
#else
  vec4 wxWorld = modelMatrix * vec4(transformed, 1.0);
  vWxNormal = normalize(mat3(modelMatrix) * objectNormal);
#endif
  vWxPos = wxWorld.xyz;
`;

/** Patch a Lambert / Standard / Physical material to weather its diffuse colour. */
export function applyWeathering<T extends THREE.Material>(material: T, key = 'wall'): T {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous?.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CHUNK}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = weatherWall(diffuseColor.rgb);',
      );
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|weather-${key}`;
  material.needsUpdate = true;
  return material;
}
