import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from '../world/atmosphere';
import { NIGHT } from '../world/daylight';
import type { FacadeAtlas } from './facadeAtlas';
import { DOOR, WINDOWS } from './housePlan';

/**
 * Walls of the ordinary buildings, drawn per pixel from their house plan (housePlan.ts).
 *
 * Every wall vertex carries:
 *   aFacade = (building height m, storey height m, archetype code, seed 0–1)
 *   aWallU  = metres along the wall, from its left end as seen from outside
 *   aWall   = (wall length, bays + 16·(door bay + 1), window bits, balcony bits)
 *   aLook   = (finish + 8·window style, dado, faces the street, 0)
 *   aTrim   = colour of window surrounds and copings
 * and the fragment shader builds the wall up from what it is made of (paint, render, brick,
 * concrete frame), then opens it: windows and doors are set back into the wall and show
 * their reveals as you move past, panes reflect the sky, and open shops have a room with
 * stocked shelves behind the shutter line. All of that costs no geometry. What sticks out
 * (balconies, sunshades, stairs) is real, near the visitor: see houseDetails.ts.
 *
 * Named buildings with a facade set (kit/facadeAtlas.ts) sample the facade atlas instead:
 * aFacade.z = 10 + their row in a small float table that says which atlas region covers
 * which height of their front, left and other walls. Sections flagged `overlay` get plain
 * procedural windows and slabs drawn on top of the texture.
 */

export const ARCHETYPE_CODE = { house: 0, shop: 1, modern: 2, shed: 3, plain: 4 } as const;

const VERTEX_DECLS = /* glsl */ `
attribute vec4 aFacade;
attribute float aWallU;
attribute vec4 aWall;
attribute vec4 aLook;
attribute vec3 aTrim;
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
flat varying vec4 vWall;
flat varying vec4 vLook;
flat varying vec3 vTrim;
varying vec3 vFacadePos; // (u along wall, height, up-facing)
varying vec2 vFacadeN; // wall normal (x, z), to tell front / left / other walls apart
varying vec3 vAt;
`;

const VERTEX_MAIN = /* glsl */ `
vFacade = aFacade;
vWall = aWall;
vLook = aLook;
vTrim = aTrim;
vFacadePos = vec3(aWallU, position.y, normal.y);
vFacadeN = normal.xz;
vAt = position;
`;

const f = (n: number) => n.toFixed(3);
const windowTable = WINDOWS.map(
  (w, i) => `if (style == ${i}) return vec4(${f(w.w)}, ${f(w.h)}, ${f(w.sill)}, ${f(w.panes)});`,
).join('\n  ');

/** The planned houses: materials, openings with depth, shops with a room behind. */
const HOUSE = /* glsl */ `
vec3 gGlow = vec3(0.0);
#ifndef SURFACE
int gSurface = 0;
float gSurfaceOn = 1.0;
#endif
bool bit(float bits, int i) { return ((int(bits + 0.5) >> i) & 1) == 1; }
vec4 windowShape(int style) {
  ${windowTable}
  return vec4(1.25, 1.25, 0.95, 2.0);
}

vec3 brickwork(vec3 base, float u, float h, float seed, float px) {
#ifdef SURFACE
  // Real bricks from the surface library; here only the kiln's and the house's own colour.
  gSurface = 4;
  return base * (0.9 + 0.2 * fNoise(vec2(u, h) * 0.8 + seed * 13.0));
#endif
  gSurfaceOn = 0.35;
  vec2 b = vec2(u / 0.24, h / 0.082);
  b.x += 0.5 * mod(floor(b.y), 2.0);
  vec2 id = floor(b), q = fract(b);
  float tone = fHash(id + seed * 17.0);
  vec3 c = base * (0.76 + 0.42 * tone);
  c = mix(c, base * vec3(0.6, 0.48, 0.46), step(0.9, tone) * 0.7); // over-burnt bricks
  float mortar = max(1.0 - smoothstep(0.03, 0.06, q.x), 1.0 - smoothstep(0.1, 0.18, q.y));
  c = mix(c, vec3(0.6, 0.56, 0.5), mortar * 0.85);
  c *= 1.0 - 0.18 * smoothstep(0.8, 1.0, q.y); // each course shades the joint above it
  return mix(base * 0.94, c, 1.0 - smoothstep(0.012, 0.05, px));
}
vec3 concreteWork(vec3 base, float u, float h, float seed, float px) {
  gSurface = 1;
  vec3 c = base * (0.82 + 0.3 * fNoise(vec2(u, h) * 0.9 + seed * 9.0));
  c *= 0.94 + 0.1 * fNoise(vec2(u * 9.0, h * 9.0));
  float board = 1.0 - smoothstep(0.0, 0.03, abs(fract(h / 0.6) - 0.5) * 0.6);
  return c * (1.0 - 0.14 * board * (1.0 - smoothstep(0.02, 0.09, px)));
}
vec3 render(vec3 base, float u, float h, float seed, float px) {
  float fine = 1.0 - smoothstep(0.015, 0.07, px);
  vec3 c = base * (0.86 + 0.24 * fNoise(vec2(u, h) * 0.7 + seed * 5.0));
  c *= 0.96 + 0.08 * fNoise(vec2(u, h) * 28.0) * fine;
  // Hairline cracks, only here and there, only seen up close.
  vec2 k = vec2(u * 2.1, h * 1.7) + seed * 40.0;
  float crack = 1.0 - smoothstep(0.0, 0.012, abs(fNoise(k + fNoise(k * 6.0) * 0.35) - 0.5));
  return c * (1.0 - 0.22 * crack * fine * smoothstep(0.62, 0.75, fNoise(vec2(u, h) * 0.4 + seed * 11.0)));
}

/** Bare wall at (u, h): what it is built of and how the monsoon has treated it. */
vec3 wallSurface(int finish, vec3 wall, float u, float h, float y, float side, float px) {
  float H = vFacade.x, seed = vFacade.w;
  vec3 c;
  if (finish == 1) c = brickwork(wall, u, h, seed, px);
  else if (finish == 2) c = concreteWork(wall, u, h, seed, px);
  else if (finish == 3) {
    // Concrete frame with brick infill, the way most houses here are built and many stay.
    bool frame = side < 0.17 || y < 0.32 || h > H - 0.12;
    c = frame ? concreteWork(vec3(0.62, 0.59, 0.54), u, h, seed, px) : brickwork(wall, u, h, seed, px);
    if (!frame) c *= mix(0.72, 1.0, smoothstep(0.17, 0.24, side)); // infill sits back a little
  } else if (finish == 5 && h < vFacade.y) {
    vec2 q = fract(vec2(u / 0.6, h / 0.3));
    float joint = max(step(q.x, 0.012), step(q.y, 0.025)) * (1.0 - smoothstep(0.01, 0.05, px));
    c = wall * (0.9 + 0.16 * fNoise(vec2(u, h) * 3.0 + floor(vec2(u / 0.6, h / 0.3)) * 7.0));
    c = mix(c, wall * 0.5, joint);
  } else c = render(wall, u, h, seed, px);
  c = weather(c, u, h, H, seed, px);
  // Paint bleaches and gathers dust within a season or two of Terai sun.
  c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), 0.2) * 0.95 + vec3(0.035, 0.03, 0.022);
  // Splashed mud and rising damp above a rough cement plinth.
  c = mix(c, vec3(0.47, 0.42, 0.34) * (0.8 + 0.3 * fNoise(vec2(u, h) * 5.0)), 0.55 * (1.0 - smoothstep(0.05, 0.7, h)));
  if (h < 0.34) c = concreteWork(vec3(0.5, 0.47, 0.42), u, h, seed, px);
  return c;
}

vec3 reflected(vec3 V, vec3 N, float wobble) {
  vec3 R = reflect(-V, normalize(N + vec3(wobble, wobble * 0.6, -wobble)));
  vec3 sky = R.y > 0.0 ? airSky(R) : mix(uSkyLow, vec3(0.34, 0.31, 0.27), min(1.0, -R.y * 6.0)) * 0.75;
  // The street across the way fills the lower half of most reflections.
  sky = mix(sky, uSkyLow * 0.45, (1.0 - smoothstep(0.05, 0.4, R.y)) * 0.6);
  gGlow += vec3(1.0, 0.86, 0.66) * pow(max(dot(R, uSunDir), 0.0), 700.0) * uSunPower * 5.0;
  return sky;
}

vec3 curtain(float r) {
  if (r < 0.25) return vec3(0.72, 0.62, 0.5);
  if (r < 0.45) return vec3(0.55, 0.24, 0.2);
  if (r < 0.65) return vec3(0.28, 0.4, 0.48);
  if (r < 0.82) return vec3(0.78, 0.72, 0.66);
  return vec3(0.42, 0.5, 0.34);
}
vec3 lampColour(vec2 id) {
  // Mostly warm bulbs, a few cool tube lights.
  return mix(vec3(1.0, 0.66, 0.36), vec3(0.8, 0.88, 1.0), step(0.72, fHash(id * 1.3 + 2.0)));
}
/** Share of the lamps still on: bedrooms go dark towards midnight, kitchens light at dawn. */
float lampsOn() {
  float h = uHour < 12.0 ? uHour + 24.0 : uHour;
  return h < 28.5 ? mix(0.66, 0.1, smoothstep(21.0, 24.5, h)) : 0.42;
}

/** A pane seen at q (metres from its centre), with frame, curtains and whatever is lit. */
vec3 pane(vec2 q, vec2 half2, float panes, vec2 id, vec3 V, vec3 N, float facing, float px) {
  gSurfaceOn = 0.0;
  float seed = vFacade.w;
  vec3 frame = seed < 0.4 ? vec3(0.33, 0.2, 0.12) : (seed < 0.75 ? vec3(0.8, 0.79, 0.75) : vec3(0.35, 0.37, 0.39));
  vec2 edge = half2 - abs(q);
  float across = fract((q.x / half2.x * 0.5 + 0.5) * panes);
  float mull = min(across, 1.0 - across) * 2.0 * half2.x / panes;
  float line = max(px, 0.03);
  if (min(edge.x, edge.y) < 0.05 || mull < line || (half2.y > 0.6 && abs(q.y - half2.y * 0.42) < line * 0.8)) return frame;
  float r = fHash(id + 3.0);
  float drawn = r < 0.3 ? 1.1 : mix(0.15, 0.9, fract(r * 7.0));
  float folds = 0.82 + 0.18 * sin(q.x * 46.0 + r * 9.0);
  bool cloth = abs(q.x) > drawn * half2.x;
  vec3 tint = curtain(fHash(id + 8.0));
  vec3 room = cloth ? tint * folds * 0.55 : vec3(0.05, 0.05, 0.055);
  float lit = step(fHash(id * 1.7 + 5.0), lampsOn()) * uNight;
  vec3 lamp = lampColour(id);
  gGlow += lamp * lit * (cloth ? tint * folds * 0.95 : vec3(0.7) * (0.75 + 0.5 * q.y / half2.y));
  float fres = 0.16 + 0.74 * pow(1.0 - facing, 3.0);
  return mix(room, reflected(V, N, (fHash(id + 1.0) - 0.5) * 0.09), fres * (1.0 - 0.55 * float(cloth)));
}

/** Shelves of goods; what is on them depends on the shop. */
vec3 goods(vec2 p, float trade, float r) {
  if (trade < 0.3) { // clothes on hangers
    float i = floor(p.x / 0.11);
    float len = 0.7 + 0.3 * fHash(vec2(i, r * 9.0));
    float y = mod(p.y, 1.25);
    vec3 cloth = 0.18 + 0.5 * vec3(fHash(vec2(i, 1.0 + r)), fHash(vec2(i, 2.0 + r)), fHash(vec2(i, 3.0 + r)));
    return y > 1.1 - len && y < 1.1 ? cloth : vec3(0.42, 0.38, 0.33);
  }
  vec2 size = trade < 0.7 ? vec2(0.13, 0.4) : vec2(0.24, 0.46);
  vec2 id = floor(p / size), q = fract(p / size);
  if (q.y < 0.09) return vec3(0.5, 0.42, 0.3); // shelf board
  float tall = 0.45 + 0.5 * fHash(id + r * 13.0);
  if (q.y > tall || q.x < 0.08) return vec3(0.16, 0.14, 0.12);
  float k = fHash(id + r * 31.0);
  if (trade > 0.88) return vec3(0.75, 0.82, 0.8) * (0.7 + 0.3 * k); // medicines
  vec3 pack = vec3(k, fHash(id + 4.0 + r), fHash(id + 9.0 + r)) * vec3(1.0, 0.85, 0.7);
  return 0.12 + 0.55 * mix(vec3(dot(pack, vec3(0.33))), pack, 0.7);
}

/** Look into the shop: a box room behind the opening, lit from its ceiling. */
vec3 shopRoom(vec2 at, float wide, float high, vec3 v, vec2 id) {
  gSurfaceOn = 0.0;
  const float DEEP = 3.4;
  vec3 dir = vec3(-v.x, -v.y, v.z);
  float tb = DEEP / dir.z;
  float tx = ((dir.x > 0.0 ? wide * 0.5 : -wide * 0.5) - at.x) / (abs(dir.x) < 1e-4 ? 1e-4 : dir.x);
  float ty = ((dir.y > 0.0 ? high : 0.0) - at.y) / (abs(dir.y) < 1e-4 ? 1e-4 : dir.y);
  float t = min(tb, min(tx, ty));
  vec3 p = vec3(at, 0.0) + dir * t;
  float r = fHash(id + 21.0), trade = fHash(id + 33.0);
  vec3 c;
  if (t == ty) c = dir.y > 0.0
      ? (abs(p.z - 1.5) < 0.09 && abs(p.x) < 0.65 ? vec3(2.4) : vec3(0.72, 0.7, 0.66))
      : vec3(0.42, 0.38, 0.33) * (0.85 + 0.15 * step(0.5, fract(p.x * 1.6)) * step(0.5, fract(p.z * 1.6)));
  else if (t == tb) c = goods(p.xy, trade, r);
  else c = goods(vec2(p.z, p.y), trade, r + 0.3) * 0.85;
  // A counter across the shop, two thirds of its width.
  float tc = 1.1 / dir.z;
  vec3 k = vec3(at, 0.0) + dir * tc;
  if (tc < t && k.y < 0.95 && k.x < wide * (0.1 + 0.3 * r)) {
    c = k.y > 0.9 ? vec3(0.6, 0.55, 0.48) : mix(vec3(0.42, 0.28, 0.18), vec3(0.35, 0.45, 0.5), step(0.5, trade)) * (0.8 + 0.2 * step(0.06, fract(k.x * 2.0)));
    p = k;
  }
  float daylight = exp(-p.z * 0.55);
  gGlow += c * lampColour(id) * (0.06 + 0.9 * uNight) * mix(1.0, 0.7, p.z / DEEP);
  return c * mix(0.08, 0.62, daylight);
}

vec3 houseColour(vec3 wall, float px) {
  float u = vFacadePos.x, h = vFacadePos.y;
#ifdef SURFACE
  gPlaned = vFacadePos.z < 0.5;
  gPlane = vec2(u + vFacade.w * 9.0, h);
#endif
  float H = vFacade.x, storey = vFacade.y, kind = vFacade.z, seed = vFacade.w;
  if (vFacadePos.z > 0.5) {
    // Roof: screeded concrete with ponding stains, or corrugated metal.
    vec3 c = wall;
    if (vLook.z > 1.5) {
      float rib = sin(dot(vAt.xz, vec2(cos(seed * 6.0), sin(seed * 6.0))) * 40.0);
      return c * (0.92 + 0.08 * rib * (1.0 - smoothstep(0.02, 0.09, px))) * (1.0 - 0.25 * uWet);
    }
    c *= 0.84 + 0.26 * fNoise(vAt.xz * 0.8 + seed * 7.0);
    c = mix(c, c * vec3(0.55, 0.56, 0.52), smoothstep(0.55, 0.75, fNoise(vAt.xz * 0.35 + seed * 3.0)) * 0.7);
    vec3 up = reflect(normalize(vAt - cameraPosition), vec3(0.0, 1.0, 0.0));
    return mix(c * (1.0 - 0.35 * uWet), airSky(up), uWet * 0.35 * smoothstep(0.5, 0.7, fNoise(vAt.xz * 0.35 + seed * 3.0)));
  }
  if (kind > 3.5) return wall;
  bool modern = kind > 1.5 && kind < 2.5;
  vec3 average = modern ? mix(wall, mix(vec3(0.3, 0.42, 0.52), airSky(vec3(0.0, 0.4, 0.9)), 0.35), 0.75) : wall * (kind > 2.5 ? 0.95 : 0.82);
  float far = smoothstep(0.16, 0.5, px);
  if (far >= 1.0) {
    if (vLook.z > 0.5 || kind > 0.5) gGlow += vec3(1.0, 0.7, 0.42) * 0.1 * lampsOn() * uNight;
    return average * (1.0 - 0.2 * uWet);
  }

  vec3 N = normalize(vec3(vFacadeN.x, 0.0, vFacadeN.y));
  vec3 T = vec3(N.z, 0.0, -N.x);
  vec3 V = normalize(cameraPosition - vAt);
  // Never above 1, or pow(1.0 - v.z, …) has no answer when you face a wall squarely.
  vec3 v = vec3(dot(V, T), V.y, clamp(dot(V, N), 0.09, 1.0));
  vec3 s = vec3(dot(uSunDir, T), uSunDir.y, dot(uSunDir, N));
  float L = vWall.x;
  int code = int(vWall.y + 0.5);
  int bays = code & 15;
  int door = (code >> 4) - 1;
  int look = int(vLook.x + 0.5);
  int finish = look & 7;
  vec4 shape = windowShape(look >> 3);

  float floors = max(1.0, floor(H / storey + 0.01));
  float fl = min(floor(h / storey), floors - 1.0);
  float y = h - fl * storey;
  bool parapet = h > floors * storey;
  float bayW = bays > 0 ? L / float(bays) : L;
  int bay = bays > 0 ? clamp(int(u / bayW), 0, bays - 1) : 0;
  float bx = u - (float(bay) + 0.5) * bayW;
  float side = bayW * 0.5 - abs(bx);
  vec2 id = vec2(float(bay) + seed * 37.0, fl + floor(u * 0.001));
  float shade = 0.0;

  vec3 col = wallSurface(finish, wall, u, h, y, side, px);
  if (vLook.y > 0.5 && h > 0.34 && h < 1.15) col *= vTrim * 0.62; // two-tone lower wall
  if (parapet) {
    if (h > H - 0.09) col = mix(col, vTrim * 0.8, 0.7);
    return mix(col, average, far) * (1.0 - 0.25 * uWet);
  }
  if (fl > 0.0 && y < 0.14 && finish != 3) col = mix(col, vTrim * 0.86, 0.55); // slab edge
  col *= 1.0 - 0.3 * smoothstep(storey - 0.4, storey, y) * step(fl, floors - 1.5); // under the slab

  bool street = vLook.z > 0.5;
  if (modern && street) {
    // Glazed front between thin fins, a solid band at each slab.
    vec2 cell = vec2(mod(u, 1.55), y);
    if (y > 0.55 && y < storey - 0.12) {
      gSurfaceOn = 0.0;
      vec3 g = reflected(V, N, (fHash(floor(vec2(u / 1.55, h / storey)) + seed) - 0.5) * 0.05);
      float lit = step(fHash(floor(vec2(u / 1.55, h / storey)) * 1.7 + seed * 5.0), lampsOn()) * uNight;
      gGlow += lampColour(floor(vec2(u / 3.1, h / storey))) * lit * 0.55;
      vec3 tint = mix(vec3(0.1, 0.17, 0.22), g, 0.42 + 0.5 * pow(1.0 - v.z, 3.0));
      col = min(cell.x, 1.55 - cell.x) < 0.035 || abs(y - storey * 0.62) < 0.025 ? vec3(0.5, 0.52, 0.54) : tint;
    } else col = wall * 0.9;
    return mix(col, average, far) * (1.0 - 0.15 * uWet);
  }

  if (kind > 0.5 && kind < 1.5 && fl < 1.0 && street && bays > 0) {
    // Shop: a rolling shutter that goes up in the morning and comes down in the evening.
    float high = min(2.55, storey - 0.55);
    float wide = bayW - 0.34;
    if (abs(bx) < wide * 0.5 && y < high && y > 0.12) {
      float r1 = fHash(id + 40.0), r2 = fHash(id + 50.0);
      float opens = 6.4 + 3.2 * r1, shuts = 18.6 + 3.0 * r2;
      float up = r1 > 0.93 ? 0.0 : smoothstep(opens, opens + 0.12, uHour) * (1.0 - smoothstep(shuts, shuts + 0.12, uHour));
      const float SET = 0.14;
      vec2 c = vec2(bx, y - high * 0.5), hf = vec2(wide, high) * 0.5;
      vec2 q = c - v.xy / v.z * SET;
      vec2 d = abs(q) - hf;
      if (max(d.x, d.y) > 0.0) col = wall * (q.y > hf.y ? 0.4 : 0.66);
      else if (q.y + hf.y > high * up * 0.94) {
        gSurfaceOn = 0.25;
        // Slats every 9 cm; painted shutters in the usual blues, greens and greys.
        float rib = mix(0.8 + 0.28 * abs(fract(q.y * 11.0) - 0.5) * 2.0, 0.94, smoothstep(0.02, 0.06, px));
        vec3 paint = r2 < 0.55 ? vec3(0.52, 0.54, 0.56) : (r2 < 0.75 ? vec3(0.2, 0.36, 0.52) : (r2 < 0.9 ? vec3(0.22, 0.42, 0.32) : vec3(0.5, 0.2, 0.17)));
        col = paint * rib * (0.88 + 0.2 * fNoise(q * 3.0 + id));
        vec2 sq = q + s.xy / max(s.z, 0.02) * SET;
        if (max(abs(sq.x) - hf.x, abs(sq.y) - hf.y) > 0.0) shade = 1.0;
      } else col = shopRoom(vec2(q.x, q.y + hf.y), wide, high, v, id);
    }
    // The signboard above is real geometry (houseDetails.ts); shade the wall behind it.
    if (y > high + 0.02) col *= 0.75;
    return mix(col * mix(1.0, 0.55, shade * uSunPower), average, far) * (1.0 - 0.15 * uWet);
  }

  bool isDoor = fl < 1.0 && bay == door;
  bool onBalcony = fl > 0.0 && bit(vWall.w, bay);
  if (bays > 0 && bayW > 1.3 && (isDoor || bit(vWall.z, bay))) {
    vec3 open = vec3(min(shape.x, bayW - 0.45), min(shape.y, storey - shape.z - 0.45), shape.z);
    if (isDoor) open = vec3(${f(DOOR.w)}, min(${f(DOOR.h)}, storey - 0.4), 0.12);
    else if (onBalcony) open = vec3(min(1.45, bayW - 0.45), min(2.1, storey - 0.45), 0.14);
    vec2 hf = open.xy * 0.5;
    vec2 c = vec2(bx, y - open.z - hf.y);
    vec2 d = abs(c) - hf;
    float out2 = max(d.x, d.y);
    // Shadow of the concrete sunshade over the opening, on wall and window alike.
    float lip = hf.y + 0.14;
    if (s.z > 0.03 && c.y < lip) {
      float t = (lip - c.y) * s.z / max(s.y, 0.03);
      if (t < 0.46 && abs(c.x + s.x / s.z * t) < hf.x + 0.2) shade = 1.0;
    }
    if (out2 > 0.0) {
      if (out2 < 0.09 && finish != 1 && finish != 3) col = vTrim * (0.85 + 0.1 * fNoise(vec2(u, h) * 4.0));
      // Drips from the ends of the sill.
      if (c.y < -hf.y && !isDoor && !onBalcony) {
        float drip = exp(-10.0 * abs(abs(c.x) - hf.x)) * smoothstep(-hf.y - 1.0, -hf.y, c.y);
        col *= 1.0 - 0.3 * drip;
      }
    } else {
      float SET = isDoor ? 0.11 : 0.15;
      vec2 slope = v.xy / v.z;
      vec2 q = c - slope * SET;
      vec2 e = abs(q) - hf;
      if (max(e.x, e.y) > 0.0) {
        // The thickness of the wall: soffit, sill or jamb.
        col = (finish == 1 || finish == 3 ? vec3(0.6, 0.57, 0.52) : vTrim) * (q.y > hf.y ? 0.45 : (q.y < -hf.y ? 0.95 : 0.7));
      } else {
        if (isDoor) {
          gSurfaceOn = 0.2;
          vec3 leaf = seed < 0.5 ? vec3(0.36, 0.2, 0.11) : (seed < 0.75 ? vec3(0.22, 0.34, 0.42) : vec3(0.42, 0.42, 0.4));
          vec2 g = vec2(fract(q.x / hf.x), (q.y + hf.y) / (2.0 * hf.y));
          float panel = step(0.14, g.x) * step(g.x, 0.86) * step(0.06, fract(g.y * 3.0)) * step(fract(g.y * 3.0), 0.9);
          col = leaf * mix(0.72, 1.0, panel) * (0.9 + 0.2 * fNoise(vec2(q.x * 30.0, q.y * 2.0)));
          if (abs(q.x) < 0.012) col *= 0.4;
        } else {
          col = pane(q, hf, onBalcony ? 2.0 : shape.w, id, V, N, v.z, px);
          // Iron grille just proud of the panes, as on almost every window in town.
          if (seed > 0.22 && !onBalcony) {
            vec2 g = c - slope * 0.05;
            float bar = min(abs(fract(g.x / 0.13) - 0.5) * 0.13, abs(fract(g.y / 0.42 + 0.25) - 0.5) * 0.42);
            float w = 0.008;
            float cover = mix(1.0 - step(w, bar), 0.14, smoothstep(0.008, 0.035, px));
            col = mix(col, seed > 0.6 ? vec3(0.75, 0.74, 0.7) : vec3(0.16, 0.16, 0.18), cover);
            gGlow *= 1.0 - cover;
          }
        }
        vec2 sq = q + s.xy / max(s.z, 0.02) * SET;
        if (max(abs(sq.x) - hf.x, abs(sq.y) - hf.y) > 0.0) shade = 1.0;
      }
    }
  }
  col *= mix(1.0, 0.55, shade * uSunPower);
  return mix(col, average, far) * (1.0 - 0.22 * uWet);
}
`;
const FRAGMENT_DECLS = /* glsl */ `
${AIR_GLSL}
uniform float uNight; // lit rooms, open shops (daylight.ts)
flat varying vec4 vWall;
flat varying vec4 vLook;
flat varying vec3 vTrim;
varying vec3 vAt;
flat varying vec4 vFacade; // per building: flat, so hashes of it never flicker
varying vec3 vFacadePos;
varying vec2 vFacadeN;

float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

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

/** Plain windows and slabs over a tiled facade texture, and that building's roof. */
vec3 facadeColour(vec3 wall, float px) {
  float u = vFacadePos.x;
  float h = vFacadePos.y;
  float H = vFacade.x;
  float fh = vFacade.y;
  float seed = vFacade.w;
  if (vFacadePos.z > 0.5) {
    float n = fHash(floor(vec2(u, h) * 0.5) + seed);
    return wall * (0.92 + 0.08 * n);
  }
  wall = weather(wall, u, h, H, seed, px);
  vec3 col = wall * mix(0.8, 1.0, smoothstep(0.0, 0.9, h)); // grime at the foot
  bool parapet = h > H - 1.0 && H > 4.0;
  float fl = floor(h / fh);
  float fy = fract(h / fh);
  float bayW = mix(2.7, 3.5, seed);
  float bayId = floor(u / bayW);
  float bx = fract(u / bayW);
  float r = fHash(vec2(bayId + seed * 37.0, fl));
  if (fy < 0.06 && fl > 0.0 && !parapet) return wall * 0.84; // floor slab band
  if (fy > 0.92 && !parapet) col *= 0.86; // shade under the slab above
  if (parapet) return h > H - 0.12 ? wall * 0.9 : col;
  if (r >= 0.12 && fy > 0.3 && fy < 0.8 && bx > 0.24 && bx < 0.76) {
    bool edge = fy < 0.33 || fy > 0.77 || bx < 0.27 || bx > 0.73;
    vec3 glass = mix(vec3(0.16, 0.19, 0.22), airSky(vec3(0.0, fy, 0.5)), 0.35);
    return edge ? vec3(0.86, 0.86, 0.84) : glass * (r > 0.85 ? 0.7 : 1.0);
  }
  return col;
}

${HOUSE}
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
      vec3 detailed = facadeColour(tex, px);
      return mix(detailed, tex * 0.8, smoothstep(0.18, 0.6, px));
    }
    return tex * mix(0.82, 1.0, smoothstep(0.0, 0.9, h)); // grime at the foot
  }
  return facadeColour(wall, px);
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
    if (vFacadePos.z > 0.5) return facadeColour(wall, px); // roof
    return texturedFacade(wall, px, dU, dH);
  }
#endif
  return houseColour(wall, px);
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
    airUniforms(shader.uniforms);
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
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;',
      );
  };
  material.customProgramCacheKey = () => (atlas ? 'itahari-facade-v9-atlas' : 'itahari-facade-v9');
  return material;
}
