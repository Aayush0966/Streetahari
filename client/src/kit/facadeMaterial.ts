import * as THREE from 'three';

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
 */

export const ARCHETYPE_CODE = { house: 0, shop: 1, modern: 2, shed: 3, plain: 4 } as const;
export type Archetype = keyof typeof ARCHETYPE_CODE;

const VERTEX_DECLS = /* glsl */ `
attribute vec4 aFacade;
attribute float aWallU;
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
varying vec3 vFacadePos; // (u along wall, height, up-facing)
`;

const VERTEX_MAIN = /* glsl */ `
vFacade = aFacade;
vFacadePos = vec3(aWallU, position.y, normal.y);
`;

const FRAGMENT_DECLS = /* glsl */ `
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
varying vec3 vFacadePos;

float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// Signboard band colours seen at the chowk: red, blue, yellow, green, white.
vec3 signColour(float r) {
  if (r < 0.28) return vec3(0.72, 0.16, 0.14);
  if (r < 0.5) return vec3(0.15, 0.3, 0.62);
  if (r < 0.68) return vec3(0.9, 0.72, 0.18);
  if (r < 0.82) return vec3(0.16, 0.48, 0.3);
  return vec3(0.92, 0.91, 0.88);
}

vec3 facadeColour(vec3 wall, float px) {
  float u = vFacadePos.x;
  float h = vFacadePos.y;
  float H = vFacade.x;
  float fh = vFacade.y;
  float kind = vFacade.z;
  float seed = vFacade.w;

  if (vFacadePos.z > 0.5) {
    // Roof: concrete with a bit of staining.
    float n = fHash(floor(vec2(u, h) * 0.5) + seed);
    return wall * (0.92 + 0.08 * n);
  }
  if (kind > 3.5) return wall;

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
  // Grille balconies on some bays: a darker rail band at the foot of the window.
  if (r > 0.7 && fy > 0.06 && fy < 0.26 && bx > 0.12 && bx < 0.88) {
    float rail = mix(step(0.5, fract(u * 6.0)), 0.5, smoothstep(0.05, 0.12, px));
    return mix(col, vec3(0.18, 0.18, 0.2), rail * 0.7);
  }
  return col;
}

// Anti-aliasing: px is how many metres of wall one pixel covers. Derivatives are taken
// before any branching. Far away, windows and slabs blend into an average tone instead of
// shimmering.
vec3 facadeShade(vec3 wall) {
  float px = max(length(vec2(dFdx(vFacadePos.y), dFdy(vFacadePos.y))),
                 length(vec2(dFdx(vFacadePos.x), dFdy(vFacadePos.x))));
  vec3 detailed = facadeColour(wall, px);
  if (vFacadePos.z > 0.5 || vFacade.z > 3.5) return detailed;
  float kind = vFacade.z;
  vec3 average = kind > 1.5 && kind < 2.5
    ? mix(wall, vec3(0.3, 0.42, 0.52), 0.75)
    : wall * (kind > 2.5 ? 0.95 : 0.8);
  return mix(detailed, average, smoothstep(0.18, 0.6, px));
}
`;

export function createFacadeMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_DECLS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLS}`)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb = facadeShade(diffuseColor.rgb);',
      );
  };
  material.customProgramCacheKey = () => 'itahari-facade-v3';
  return material;
}
