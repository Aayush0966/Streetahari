import * as THREE from 'three';
import { NIGHT } from '../world/daylight';
import type { FacadeAtlas } from './facadeAtlas';

/**
 * Procedural facades for the merged building mesh (plan §8, kit v1).
 *
 * Every wall vertex carries:
 *   aFacade = (building height m, floor height m, archetype code, seed 0–1)
 *   aWallU  = distance along the wall in metres (from ExtrudeGeometry's side UVs)
 * and the fragment shader paints, on top of the wall colour:
 *   - floor slab bands every floor, a solid parapet in the top metre and grime at the foot
 *   - windows in bays of ~3 m (some bays blank, a few with darker panes)
 *   - shop:   rolling shutters on the ground floor under a coloured signboard band
 *   - modern: glazed bays with mullions (Hotel Verandah, Gorakha Hotel)
 *   - shed:   bare walls with the odd small window
 *   - plain:  nothing (pavilions, shrines)
 * Roofs (faces pointing up) keep their concrete colour with a little mottling.
 *
 * Named buildings with a facade set (kit/facadeAtlas.ts) sample the facade atlas instead:
 * aFacade.z = 10 + their row in a small float table that says which atlas region covers
 * which height of their front, left and other walls. Sections flagged `overlay` get the
 * procedural windows and slabs drawn on top of the texture; the rest keep the painted
 * facade with grime at the foot. Everything else is unchanged and procedural.
 */

export const ARCHETYPE_CODE = { house: 0, shop: 1, modern: 2, shed: 3, plain: 4 } as const;
export type Archetype = keyof typeof ARCHETYPE_CODE;

const VERTEX_DECLS = /* glsl */ `
attribute vec4 aFacade;
attribute float aWallU;
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
varying vec3 vFacadePos; // (u along wall, height, up-facing)
varying vec2 vFacadeN; // wall normal (x, z), to tell front / left / other walls apart
`;

const VERTEX_MAIN = /* glsl */ `
vFacade = aFacade;
vFacadePos = vec3(aWallU, position.y, normal.y);
vFacadeN = normal.xz;
`;

const FRAGMENT_DECLS = /* glsl */ `
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
varying vec3 vFacadePos;
varying vec2 vFacadeN;

float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// Signboard band colours seen at the chowk: red, blue, yellow, green, white.
vec3 signColour(float r) {
  if (r < 0.28) return vec3(0.72, 0.16, 0.14);
  if (r < 0.5) return vec3(0.15, 0.3, 0.62);
  if (r < 0.68) return vec3(0.9, 0.72, 0.18);
  if (r < 0.82) return vec3(0.16, 0.48, 0.3);
  return vec3(0.92, 0.91, 0.88);
}

float fNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1, 0)), w.x), mix(fHash(i + vec2(0, 1)), fHash(i + vec2(1, 1)), w.x), w.y);
}

// Monsoon weathering on painted walls: blotchy faded paint, rain streaks from the roof
// edge, rising damp at the foot. Fine streaks fade out with distance (px = metres/pixel).
vec3 weather(vec3 c, float u, float h, float H, float seed, float px) {
  float fine = 1.0 - smoothstep(0.08, 0.35, px);
  c *= 0.9 + 0.16 * fNoise(vec2(u, h) * 0.3 + seed * 31.0);   // blotches, ~3 m
  c *= 0.96 + 0.06 * fNoise(vec2(u, h) * 1.4 + seed * 7.0);   // smaller stains
  float col = floor(u / 0.45);
  float len = H * (0.12 + 0.55 * fHash(vec2(col + 3.0, seed * 5.0)));
  float streak = step(0.58, fHash(vec2(col, seed * 17.0))) * (1.0 - smoothstep(0.0, len, H - h));
  c *= 1.0 - 0.2 * streak * mix(0.5, 1.0, fine);
  float dampTop = 0.9 + 0.7 * fNoise(vec2(u * 0.6, seed * 3.0));
  c *= 1.0 - 0.2 * (1.0 - smoothstep(0.1, dampTop, h));      // rising damp
  return c;
}

vec3 facadeColour(vec3 wall, float px, float kind) {
  float u = vFacadePos.x;
  float h = vFacadePos.y;
  float H = vFacade.x;
  float fh = vFacade.y;
  float seed = vFacade.w;

  if (vFacadePos.z > 0.5) {
    // Roof: concrete with a bit of staining.
    float n = fHash(floor(vec2(u, h) * 0.5) + seed);
    return wall * (0.92 + 0.08 * n);
  }
  if (kind > 3.5) return wall;

  wall = weather(wall, u, h, H, seed, px);
  vec3 col = wall * mix(0.8, 1.0, smoothstep(0.0, 0.9, h)); // grime at the foot
  bool parapet = h > H - 1.0 && H > 4.0;
  float fl = floor(h / fh);
  float fy = fract(h / fh);
  float bayW = kind > 1.5 && kind < 2.5 ? 1.6 : mix(2.7, 3.5, seed);
  float bayId = floor(u / bayW);
  float bx = fract(u / bayW);
  float r = fHash(vec2(bayId + seed * 37.0, fl));

  vec3 glass = mix(vec3(0.16, 0.19, 0.22), vec3(0.32, 0.4, 0.46), smoothstep(0.3, 0.8, fy));
  vec3 frame = vec3(0.86, 0.86, 0.84);

  if (kind > 2.5) {
    // Shed: plain walls, one small window in some bays.
    if (fl < 1.0 && r > 0.6 && bx > 0.4 && bx < 0.6 && fy > 0.4 && fy < 0.7) return glass;
    return col;
  }

  if (fy < 0.06 && fl > 0.0 && !parapet) return wall * 0.84; // floor slab band
  if (fy > 0.92 && !parapet) col *= 0.86; // shade under the slab / balcony above
  if (parapet) return h > H - 0.12 ? wall * 0.9 : col;

  if (kind > 1.5) {
    // Modern: continuous glazing between thin mullions, a solid band at each slab.
    if (fl < 1.0) {
      if (fy < 0.82 && bx > 0.04) return mix(glass, vec3(0.45, 0.5, 0.52), 0.25);
      return signColour(fHash(vec2(seed * 91.0, 3.0)));
    }
    if (fy > 0.12 && bx > 0.05) {
      vec3 tint = mix(vec3(0.24, 0.36, 0.48), vec3(0.42, 0.56, 0.66), smoothstep(0.1, 1.0, fy));
      return tint * (0.85 + 0.15 * r);
    }
    return wall * 0.92;
  }

  if (kind > 0.5 && fl < 1.0) {
    // Shop: rolling shutter under a signboard band.
    if (fy > 0.8 && fy < 0.97) return signColour(fHash(vec2(bayId, seed * 13.0)));
    if (bx > 0.06 && bx < 0.94 && fy < 0.78) {
      // Shutter ribs every ~11 cm, faded out once they get smaller than a pixel.
      float rib = mix(0.9 + 0.1 * step(0.5, fract(h * 9.0)), 0.95, smoothstep(0.03, 0.08, px));
      vec3 shutter = r > 0.35 ? vec3(0.55, 0.57, 0.6) : vec3(0.22, 0.24, 0.26); // closed / open
      return shutter * rib;
    }
    return col * 0.95;
  }

  // House windows (and shop upper floors).
  bool blank = r < 0.12;
  if (!blank && fy > 0.3 && fy < 0.8 && bx > 0.24 && bx < 0.76) {
    bool edge = fy < 0.33 || fy > 0.77 || bx < 0.27 || bx > 0.73;
    return edge ? frame : glass * (r > 0.85 ? 0.7 : 1.0);
  }
  // Drips from the sill under each window.
  if (!blank && fy > 0.06 && fy < 0.3 && bx > 0.3 && bx < 0.7) {
    float drip = step(0.5, fHash(vec2(floor(u / 0.18), fl + seed)));
    col *= 1.0 - 0.12 * drip * (fy - 0.06) / 0.24 * (1.0 - smoothstep(0.05, 0.2, px));
  }
  // Grille balconies on some bays: a darker rail band at the foot of the window.
  if (r > 0.7 && fy > 0.06 && fy < 0.26 && bx > 0.12 && bx < 0.88) {
    float rail = mix(step(0.5, fract(u * 6.0)), 0.5, smoothstep(0.05, 0.12, px));
    return mix(col, vec3(0.18, 0.18, 0.2), rail * 0.7);
  }
  return col;
}

// Night: lit rooms behind some windows, open shops and their sign bands (daylight.ts).
uniform float uNight;
vec3 facadeGlow() {
  if (uNight < 0.01 || vFacadePos.z > 0.5 || vFacade.z > 2.5) return vec3(0.0);
  float kind = vFacade.z;
  float u = vFacadePos.x;
  float h = vFacadePos.y;
  float H = vFacade.x;
  float fh = vFacade.y;
  float seed = vFacade.w;
  if (h > H - 1.0 && H > 4.0) return vec3(0.0);
  float fl = floor(h / fh);
  float fy = fract(h / fh);
  float bayW = kind > 1.5 ? 1.6 : mix(2.7, 3.5, seed);
  float bayId = floor(u / bayW);
  float bx = fract(u / bayW);
  float r = fHash(vec2(bayId + seed * 37.0, fl));
  float on = step(0.42, fHash(vec2(bayId * 1.7 + seed * 11.0, fl + 5.0)));
  // Mostly warm bulbs, a few cool tube lights.
  vec3 lamp = mix(vec3(1.0, 0.68, 0.38), vec3(0.8, 0.88, 1.0), step(0.78, fHash(vec2(bayId, fl + seed))));
  if (kind > 1.5) {
    if (fl < 1.0) return fy < 0.82 && bx > 0.04 ? lamp * 1.1 : vec3(0.0);
    return fy > 0.12 && bx > 0.05 ? lamp * on * 0.7 : vec3(0.0);
  }
  if (kind > 0.5 && fl < 1.0) {
    if (fy > 0.8 && fy < 0.97) return signColour(fHash(vec2(bayId, seed * 13.0))) * 0.45;
    return bx > 0.06 && bx < 0.94 && fy < 0.78 && r <= 0.35 ? lamp * 1.2 : vec3(0.0);
  }
  if (r >= 0.12 && fy > 0.33 && fy < 0.77 && bx > 0.27 && bx < 0.73) return lamp * on * 0.75;
  return vec3(0.0);
}

// Anti-aliasing: px is how many metres of wall one pixel covers. Derivatives are taken
// before any branching. Far away, windows and slabs blend into an average tone instead of
// shimmering.
#ifdef FACADE_ATLAS
uniform sampler2D uFacadeAtlas;
uniform highp sampler2D uFacadeTable;

vec4 facadeTable(int x, int y) { return texelFetch(uFacadeTable, ivec2(x, y), 0); }

// Painted / photographed facade from the atlas (see kit/facadeAtlas.ts for the table).
vec3 texturedFacade(vec3 wall, float px, vec2 dU, vec2 dH) {
  float u = vFacadePos.x;
  float h = vFacadePos.y;
  int b = int(vFacade.z - 10.0 + 0.5);
  vec4 b0 = facadeTable(b * 2, 1);
  vec4 b1 = facadeTable(b * 2 + 1, 1);
  vec2 front = b0.zw;
  vec2 left = vec2(-front.y, front.x);
  vec2 n = normalize(vFacadeN);
  float group = dot(n, front) > 0.7 ? 0.0 : (dot(n, left) > 0.7 ? 1.0 : 2.0);
  float sgn = group < 0.5 ? b1.y : (group < 1.5 ? b1.w : 1.0);
  float org = group < 0.5 ? b1.x : (group < 1.5 ? b1.z : 0.0);
  float lu = (u - org) * sgn; // metres from the wall's left end, seen from outside
  int first = int(b0.x + 0.5);
  int count = int(b0.y + 0.5);
  for (int i = 0; i < 64; i++) {
    if (i >= count) break;
    int s = first + i;
    vec4 opt = facadeTable(s * 3 + 2, 0);
    if (abs(opt.y - group) > 0.5) continue;
    vec4 geo = facadeTable(s * 3 + 1, 0); // y0, y1, width, tile height
    if (h < geo.x || h > geo.y) continue;
    vec4 rect = facadeTable(s * 3, 0);
    vec2 size = rect.zw - rect.xy;
    float su;
    float sv;
    float dv;
    if (geo.w > 0.0) {
      su = fract(lu / geo.z);
      sv = fract((h - geo.x) / geo.w);
      dv = 1.0 / geo.w;
    } else {
      su = clamp(lu / geo.z, 0.0, 1.0);
      sv = clamp((h - geo.x) / max(geo.y - geo.x, 0.01), 0.0, 1.0);
      dv = 1.0 / max(geo.y - geo.x, 0.01);
    }
    float du = sgn / geo.z;
    // Atlas v runs down the image: the tile's bottom edge is rect.w.
    vec2 uv = vec2(rect.x + su * size.x, rect.w - sv * size.y);
    vec2 gx = vec2(dU.x * du * size.x, -dH.x * dv * size.y);
    vec2 gy = vec2(dU.y * du * size.x, -dH.y * dv * size.y);
    vec3 tex = textureGrad(uFacadeAtlas, uv, gx, gy).rgb;
    if (opt.x > 0.5) {
      // Procedural windows / slabs / grime on top of the textured wall, faded with distance.
      vec3 detailed = facadeColour(tex, px, 0.0);
      return mix(detailed, tex * 0.8, smoothstep(0.18, 0.6, px));
    }
    return tex * mix(0.82, 1.0, smoothstep(0.0, 0.9, h)); // grime at the foot
  }
  return facadeColour(wall, px, 0.0);
}
#endif

// Baked ambient occlusion where a wall meets the ground (and the dusty forecourt).
float wallContactAO(float h) { return mix(0.62, 1.0, smoothstep(0.0, 1.8, h)); }

vec3 facadeShadeInner(vec3 wall) {
  vec2 dU = vec2(dFdx(vFacadePos.x), dFdy(vFacadePos.x));
  vec2 dH = vec2(dFdx(vFacadePos.y), dFdy(vFacadePos.y));
  float px = max(length(dH), length(dU));
#ifdef FACADE_ATLAS
  if (vFacade.z > 9.5) {
    if (vFacadePos.z > 0.5) return facadeColour(wall, px, 0.0); // roof
    return texturedFacade(wall, px, dU, dH);
  }
#endif
  vec3 detailed = facadeColour(wall, px, vFacade.z);
  if (vFacadePos.z > 0.5 || vFacade.z > 3.5) return detailed;
  float kind = vFacade.z;
  vec3 average = kind > 1.5 && kind < 2.5
    ? mix(wall, vec3(0.3, 0.42, 0.52), 0.75)
    : wall * (kind > 2.5 ? 0.95 : 0.8);
  return mix(detailed, average, smoothstep(0.18, 0.6, px));
}

vec3 facadeShade(vec3 wall) {
  return facadeShadeInner(wall) * (vFacadePos.z > 0.5 ? 1.0 : wallContactAO(vFacadePos.y));
}
`;

export function createFacadeMaterial(atlas?: FacadeAtlas | null): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (atlas) material.defines = { FACADE_ATLAS: '' };
  material.onBeforeCompile = (shader) => {
    if (atlas) {
      shader.uniforms.uFacadeAtlas = { value: atlas.texture };
      shader.uniforms.uFacadeTable = { value: atlas.table };
    }
    shader.uniforms.uNight = NIGHT;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLS}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = facadeShade(diffuseColor.rgb);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += facadeGlow() * uNight;',
      );
  };
  material.customProgramCacheKey = () => (atlas ? 'itahari-facade-v7-atlas' : 'itahari-facade-v7');
  return material;
}
