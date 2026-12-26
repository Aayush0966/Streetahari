import * as THREE from 'three';

/**
 * Where the tarmac ends. A picture of the town from above that says, for every metre of ground,
 * how far it is to the nearest edge of a paved road: more than 0 on the road, less beside it.
 * The ground and road shaders read it to break the edge up, blow dust over it, and wear and
 * paint the lanes (groundShading.ts, surfaces.ts).
 */

export const ROAD_MAP = { half: 1060, size: 2048, from: -4, to: 8 } as const;
/** Half widths are kept in steps of 1/16 m. */
const WIDTH = 16;

interface Line {
  /** x, z, half width, for each point. */
  pts: readonly number[];
  /** A square rather than a road: paved, but nobody keeps to a lane. */
  open?: boolean;
}

/** Red: metres to the edge, from ROAD_MAP.from to .to. Green: half the width of that road. */
export function drawRoadMap(lines: readonly Line[]): Uint8Array {
  const { half: H, size: N, from, to } = ROAD_MAP;
  const cell = (2 * H) / N;
  const out = new Uint8Array(N * N * 2);
  const scale = 255 / (to - from);
  for (const { pts, open } of lines) {
    for (let k = 0; k + 5 < pts.length; k += 3) {
      const [ax, az, ar, bx, bz, br] = pts.slice(k, k + 6) as [number, number, number, number, number, number]; // prettier-ignore
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1e-9;
      const r = Math.max(ar, br) - from;
      const at = (v: number) => (v + H) / cell - 0.5;
      const j0 = Math.max(0, Math.ceil(at(Math.min(ax, bx) - r)));
      const j1 = Math.min(N - 1, Math.floor(at(Math.max(ax, bx) + r)));
      const i0 = Math.max(0, Math.ceil(at(Math.min(az, bz) - r)));
      const i1 = Math.min(N - 1, Math.floor(at(Math.max(az, bz) + r)));
      for (let i = i0; i <= i1; i++) {
        const z = (i + 0.5) * cell - H - az;
        for (let j = j0; j <= j1; j++) {
          const x = (j + 0.5) * cell - H - ax;
          const t = Math.min(1, Math.max(0, (x * dx + z * dz) / l2));
          const wide = ar + (br - ar) * t;
          const d = wide - Math.hypot(x - dx * t, z - dz * t);
          const v = Math.round((Math.min(to, d) - from) * scale);
          const o = (i * N + j) * 2;
          if (v <= out[o]!) continue;
          out[o] = v;
          out[o + 1] = open ? 0 : Math.min(255, Math.round(wide * WIDTH));
        }
      }
    }
  }
  return out;
}

export function roadLines(
  roads: readonly { pts: readonly number[]; w: number }[],
  squares: readonly { x: number; z: number; r: number }[] = [],
): Line[] {
  const lines: Line[] = roads.map(({ pts, w }) => {
    const line: number[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) line.push(pts[i]!, pts[i + 1]!, w / 2);
    return { pts: line };
  });
  for (const { x, z, r } of squares) lines.push({ pts: [x, z, r, x, z, r], open: true });
  return lines;
}

export const roadMapUniform = { value: null as THREE.Texture | null };

/** `bytes` from drawRoadMap, which a worker can do. */
export function buildRoadMap(bytes: Uint8Array): THREE.DataTexture {
  const { size } = ROAD_MAP;
  const tex = new THREE.DataTexture(bytes as Uint8Array<ArrayBuffer>, size, size, THREE.RGFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  roadMapUniform.value = tex;
  return tex;
}

/** `gRoadEdge(p)`: metres to the edge of the tarmac, and half the width of the road. */
export const ROAD_MAP_GLSL = /* glsl */ `
uniform sampler2D uRoadMap;
vec2 gRoadEdge(vec2 p) {
  vec2 uv = (p + ${ROAD_MAP.half.toFixed(1)}) / ${(ROAD_MAP.half * 2).toFixed(1)};
  if (min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)) < 0.004) return vec2(3.0, 0.0);
  vec2 s = texture2D(uRoadMap, uv).rg * 255.0;
  return vec2(s.r * ${((ROAD_MAP.to - ROAD_MAP.from) / 255).toFixed(6)} + ${ROAD_MAP.from.toFixed(1)}, s.g / ${WIDTH.toFixed(1)});
}`;
