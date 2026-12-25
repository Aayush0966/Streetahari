import { asset } from './asset';
import * as THREE from 'three';
import type { BuildingRecord, Ring } from '../world/phase0';

/**
 * Facade textures for named buildings: one atlas image plus a JSON map, both written by
 * pipeline/facades/build_atlas.py. This module turns the map into a small float table
 * (one DataTexture) that the facade shader reads per pixel, so no geometry is rebuilt
 * and the buildings stay one mesh, one material, one draw call.
 *
 * Table layout (RGBA32F, 2 rows):
 *   row 0, 3 texels per section:  uv rect (u0, v0, u1, v1)
 *                                 (y0, y1, width_m, tile_h)   tile_h 0 = stretch
 *                                 (overlay, wall group, 0, 0) group 0 front, 1 left, 2 other
 *   row 1, 2 texels per building: (first section, section count, front.x, front.z)
 *                                 (front origin, front sign, left origin, left sign)
 * "origin"/"sign" turn the wall coordinate the geometry carries (aWallU: metres along
 * world x or north, as ExtrudeGeometry's side UVs give it) into metres from the wall's
 * left end as seen from the street.
 */

const FACADES_URL = '/textures/facades.json';
export const TEXTURED_CODE = 10; // aFacade.z = TEXTURED_CODE + table index
const FRONT_DOT = 0.7;

interface FacadeSection {
  uv: [number, number, number, number];
  h: number | null;
  anchor: 'bottom' | 'top';
  fill: boolean;
  tile_w: number | null;
  tile_h: number | null;
  overlay: boolean;
}

export interface FacadeWall {
  fit: boolean;
  sections: FacadeSection[];
}

export interface FacadeSet {
  front: [number, number]; // client (x, z) unit vector the front faces
  walls: Partial<Record<'front' | 'left' | 'other', FacadeWall>>;
}

export interface FacadeAtlasDoc {
  version: 1;
  atlas: string;
  size: number;
  sets: Record<string, FacadeSet>;
}

const GROUPS = ['front', 'left', 'other'] as const;
type Group = (typeof GROUPS)[number];

interface Edge {
  a: [number, number];
  b: [number, number];
  n: [number, number]; // outward normal (x, z)
}

export function insideRing(x: number, z: number, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]!;
    const zi = ring[i + 1]!;
    const xj = ring[j]!;
    const zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

function edgesOf(ring: Ring): Edge[] {
  const out: Edge[] = [];
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    const a: [number, number] = [ring[i * 2]!, ring[i * 2 + 1]!];
    const b: [number, number] = [ring[((i + 1) % n) * 2]!, ring[((i + 1) % n) * 2 + 1]!];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.5) continue;
    let nx = dz / len;
    let nz = -dx / len;
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    if (insideRing(mx + nx * 0.2, mz + nz * 0.2, ring)) {
      nx = -nx;
      nz = -nz;
    }
    out.push({ a, b, n: [nx, nz] });
  }
  return out;
}

/** The wall coordinate ExtrudeGeometry gives this edge: world x, or north (= -z). */
function wallAxis(e: Edge): { axis: [number, number]; u: (p: [number, number]) => number } {
  const dx = Math.abs(e.b[0] - e.a[0]);
  const dNorth = Math.abs(e.b[1] - e.a[1]);
  return dNorth < dx ? { axis: [1, 0], u: (p) => p[0] } : { axis: [0, -1], u: (p) => -p[1] };
}

function groupOf(n: [number, number], front: [number, number]): Group {
  const left: [number, number] = [-front[1], front[0]];
  if (n[0] * front[0] + n[1] * front[1] > FRONT_DOT) return 'front';
  if (n[0] * left[0] + n[1] * left[1] > FRONT_DOT) return 'left';
  return 'other';
}

interface Span {
  origin: number;
  sign: number;
  length: number;
}

/** Where a wall group starts, which way it runs and how long it is, over all buildings. */
function groupSpan(buildings: BuildingRecord[], set: FacadeSet, group: Group): Span {
  let lo = Infinity;
  let hi = -Infinity;
  let sign = 1;
  for (const b of buildings) {
    for (const rings of b.polys) {
      for (const e of edgesOf(rings[0]!)) {
        if (groupOf(e.n, set.front) !== group) continue;
        const { axis, u } = wallAxis(e);
        // The viewer facing this wall has its right-hand side along (n.z, -n.x).
        const right = [e.n[1], -e.n[0]];
        sign = axis[0] * right[0]! + axis[1] * right[1]! >= 0 ? 1 : -1;
        lo = Math.min(lo, u(e.a), u(e.b));
        hi = Math.max(hi, u(e.a), u(e.b));
      }
    }
  }
  if (!Number.isFinite(lo)) return { origin: 0, sign: 1, length: 1 };
  return { origin: sign > 0 ? lo : hi, sign, length: Math.max(1, hi - lo) };
}

/** Section height ranges (metres above ground) for one wall group of a building H tall. */
export function resolveSections(wall: FacadeWall, H: number, wallLength: number) {
  const out: { s: FacadeSection; y0: number; y1: number; width: number; tileH: number }[] = [];
  if (wall.fit) {
    const total = wall.sections.reduce((t, s) => t + (s.h ?? 0), 0) || 1;
    let y = 0;
    for (const s of wall.sections) {
      const h = ((s.h ?? 0) / total) * H;
      out.push({ s, y0: y, y1: y + h, width: wallLength, tileH: 0 });
      y += h;
    }
    return out;
  }
  let bottom = 0;
  let top = H;
  for (const s of wall.sections) {
    if (s.fill || s.h == null) continue;
    const width = s.tile_w ?? wallLength;
    if (s.anchor === 'top') {
      out.push({ s, y0: Math.max(0, top - s.h), y1: top, width, tileH: s.tile_h ?? 0 });
      top -= s.h;
    } else {
      out.push({ s, y0: bottom, y1: Math.min(H, bottom + s.h), width, tileH: s.tile_h ?? 0 });
      bottom += s.h;
    }
  }
  for (const s of wall.sections) {
    if (!s.fill) continue;
    out.push({
      s,
      y0: bottom,
      y1: Math.max(bottom, top),
      width: s.tile_w ?? 3,
      tileH: s.tile_h ?? 3,
    });
  }
  return out;
}

export interface FacadeTable {
  /** building id → table index (aFacade.z = TEXTURED_CODE + index) */
  index: Map<string, number>;
  data: Float32Array;
  width: number;
  sections: number;
}

export function buildFacadeTable(buildings: BuildingRecord[], doc: FacadeAtlasDoc): FacadeTable {
  const textured = buildings.filter((b) => b.lm && doc.sets[b.lm]);
  const bySet = new Map<string, BuildingRecord[]>();
  for (const b of textured) bySet.set(b.lm!, [...(bySet.get(b.lm!) ?? []), b]);
  const spans = new Map<string, Record<Group, Span>>();
  for (const [name, members] of bySet) {
    const set = doc.sets[name]!;
    spans.set(name, {
      front: groupSpan(members, set, 'front'),
      left: groupSpan(members, set, 'left'),
      other: groupSpan(members, set, 'other'),
    });
  }

  const sections: number[][] = [];
  const rows: number[][] = [];
  const index = new Map<string, number>();
  for (const b of textured) {
    const set = doc.sets[b.lm!]!;
    const span = spans.get(b.lm!)!;
    const first = sections.length;
    GROUPS.forEach((group, g) => {
      const wall = set.walls[group];
      if (!wall) return;
      for (const r of resolveSections(wall, b.h, span[group].length)) {
        sections.push([...r.s.uv], [r.y0, r.y1, r.width, r.tileH], [r.s.overlay ? 1 : 0, g, 0, 0]);
      }
    });
    index.set(b.id, rows.length / 2);
    rows.push(
      [first / 3, (sections.length - first) / 3, set.front[0], set.front[1]],
      [span.front.origin, span.front.sign, span.left.origin, span.left.sign],
    );
  }
  const width = Math.max(1, sections.length, rows.length);
  const data = new Float32Array(width * 2 * 4);
  sections.forEach((t, i) => data.set(t, i * 4));
  rows.forEach((t, i) => data.set(t, (width + i) * 4));
  return { index, data, width, sections: sections.length / 3 };
}

export interface FacadeAtlas {
  texture: THREE.Texture;
  table: THREE.DataTexture;
  index: Map<string, number>;
}

/** Load the atlas + map; resolves to null (procedural facades only) if they're missing. */
export async function loadFacadeDoc(url = FACADES_URL): Promise<FacadeAtlasDoc | null> {
  try {
    const res = await fetch(asset(url));
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null;
    const doc = (await res.json()) as FacadeAtlasDoc;
    return doc.version === 1 ? doc : null;
  } catch {
    return null;
  }
}

export async function createFacadeAtlas(
  doc: FacadeAtlasDoc,
  buildings: BuildingRecord[],
  maxAnisotropy = 1,
  url = FACADES_URL,
): Promise<FacadeAtlas | null> {
  const table = buildFacadeTable(buildings, doc);
  if (!table.index.size) return null;
  const texture = await new THREE.TextureLoader().loadAsync(
    asset(new URL(doc.atlas, new URL(url, location.href)).pathname),
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false; // uv v runs down the image, as the JSON rects do
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  const data = new THREE.DataTexture(table.data, table.width, 2, THREE.RGBAFormat, THREE.FloatType);
  data.magFilter = THREE.NearestFilter;
  data.minFilter = THREE.NearestFilter;
  data.needsUpdate = true;
  return { texture, table: data, index: table.index };
}
