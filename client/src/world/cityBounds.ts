import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { crownGeometry, trunkGeometry } from '../kit/streetKit';
import type { AreaRecord, BuildingRecord, Phase0Data, RoadRecord } from './phase0';

/**
 * How much of Itahari is modelled. The owner's limits (Dec 2026): Aitabare Path to the
 * north, Golden Chowk on the Koshi road to the south (the junction by RR Hotel), Itahari
 * Mall to the east and Pathibhara Mandir to the west, all on the highway axes. The
 * town ends on a rounded, slightly irregular line and thins into Terai fields: a few
 * small houses in the fringe, minor roads ending in the dust, the two highways running
 * on through the paddies between groves of trees.
 */
export const CITY_LIMITS = { north: -234, south: 338, east: 382, west: -252 } as const;
const SHAPE = 3.2; // superellipse exponent: rounded corners, straight-ish sides
/** Fringe width, as a fraction of the city radius, where small houses still stand. */
const FRINGE = 0.28;

/** 0 at the chowk, 1 on the city edge, >1 outside. */
export function cityDistance(x: number, z: number) {
  const u = x / (x >= 0 ? CITY_LIMITS.east : -CITY_LIMITS.west);
  const w = z / (z >= 0 ? CITY_LIMITS.south : -CITY_LIMITS.north);
  const d = (Math.abs(u) ** SHAPE + Math.abs(w) ** SHAPE) ** (1 / SHAPE);
  // Low-frequency wobble so the edge reads as a grown town, not a stencil.
  const a = Math.atan2(z, x);
  return d * (1 + 0.045 * Math.sin(3 * a + 0.7) + 0.03 * Math.sin(7 * a + 2.1) + 0.015 * Math.sin(13 * a));
}

function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function centroid(ring: readonly number[]): [number, number] {
  let x = 0,
    z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  const n = ring.length / 2;
  return [x / n, z / n];
}

export function keepBuilding(b: BuildingRecord) {
  const ring = b.polys[0]?.[0];
  if (!ring) return false;
  const d = cityDistance(...centroid(ring));
  if (d <= 1) return true;
  if (d > 1 + FRINGE || b.floors > 3 || b.lm) return false;
  // Thinning houses: about half survive just past the edge, none at the fringe's end.
  return hash(b.id) < 0.55 * (1 - (d - 1) / FRINGE);
}

/** Keep the parts of a polyline with cityDistance <= limit (edge points interpolated). */
export function clipPolyline(pts: readonly number[], limit: number): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  const inside = (i: number) => cityDistance(pts[i]!, pts[i + 1]!) <= limit;
  const edge = (i: number, j: number) => {
    let a = 0,
      b = 1;
    const ai = inside(i);
    for (let k = 0; k < 18; k++) {
      const m = (a + b) / 2;
      const x = pts[i]! + (pts[j]! - pts[i]!) * m,
        z = pts[i + 1]! + (pts[j + 1]! - pts[i + 1]!) * m;
      if ((cityDistance(x, z) <= limit) === ai) a = m;
      else b = m;
    }
    const m = (a + b) / 2;
    return [pts[i]! + (pts[j]! - pts[i]!) * m, pts[i + 1]! + (pts[j + 1]! - pts[i + 1]!) * m];
  };
  for (let i = 0; i < pts.length; i += 2) {
    const inNow = inside(i);
    if (i > 0 && inNow !== inside(i - 2)) {
      run.push(...edge(i - 2, i));
      if (!inNow) {
        runs.push(run);
        run = [];
      }
    }
    if (inNow) run.push(pts[i]!, pts[i + 1]!);
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length >= 4);
}

const HIGHWAYS = new Set(['trunk', 'primary']);

function clipRoads(roads: readonly RoadRecord[], minorLimit: number, highwayLimit: number) {
  return roads.flatMap((r) =>
    clipPolyline(r.pts, HIGHWAYS.has(r.cls) ? highwayLimit : minorLimit).map((pts) => ({ ...r, pts })),
  );
}

export interface TrimmedCity {
  data: Phase0Data;
  /** Roads inside the edge only: street life and clutter stay in town. */
  townRoads: RoadRecord[];
}

export function trimToCity(data: Phase0Data): TrimmedCity {
  const keepArea = (a: AreaRecord) => {
    const ring = a.polys[0]?.[0];
    return !!ring && cityDistance(...centroid(ring)) <= 1.15;
  };
  return {
    data: {
      ...data,
      buildings: data.buildings.filter(keepBuilding),
      roads: clipRoads(data.roads, 1.12, 2.6),
      areas: data.areas.filter(keepArea),
      landmarks: data.landmarks.filter((lm) => cityDistance(lm.x, lm.z) <= 1.04),
    },
    townRoads: clipRoads(data.roads, 1.0, 1.0),
  };
}

// ---------------------------------------------------------------- town ground and countryside

const EARTH = new THREE.Color('#B9AE8C');
const VERGE = new THREE.Color('#A3A070');
const FIELD = new THREE.Color('#7E8F4E');

/** Vertex tint for the town plane: dusty earth fading through scrub to the fields. */
export function townGroundColour(x: number, z: number, out = new THREE.Color()) {
  const d = cityDistance(x, z);
  if (d <= 0.97) return out.copy(EARTH);
  if (d <= 1.12) return out.copy(EARTH).lerp(VERGE, (d - 0.97) / 0.15);
  return out.copy(VERGE).lerp(FIELD, Math.min(1, (d - 1.12) / 0.14));
}

/** Patchwork of paddy, mustard and fallow plots on the plain outside town. */
export function fieldTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const rand = mulberry32(2611);
  g.fillStyle = '#7E8F4E';
  g.fillRect(0, 0, size, size);
  const tones = ['#7f9a4c', '#8fa356', '#6f8a43', '#a4a35a', '#93884f', '#7b9150', '#b8b062', '#6a8040'];
  // Long narrow plots in blocks, each block turned a little, as on the Terai.
  for (let by = -64; by < size + 64; by += 96)
    for (let bx = -64; bx < size + 64; bx += 128) {
      g.save();
      g.translate(bx + 64, by + 48);
      g.rotate((rand() - 0.5) * 0.35);
      const vertical = rand() < 0.5;
      for (let k = 0; k < 6; k++) {
        g.fillStyle = tones[Math.floor(rand() * tones.length)]!;
        if (vertical) g.fillRect(-64 + k * 22, -48, 21, 96);
        else g.fillRect(-64, -48 + k * 16, 128, 15);
      }
      g.strokeStyle = 'rgba(92, 84, 58, 0.55)';
      g.lineWidth = 1.5;
      g.strokeRect(-64, -48, 128, 96);
      g.restore();
    }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22); // ~360 m per repeat: plots of 30–60 m
  tex.anisotropy = 8;
  return tex;
}

/**
 * Groves and lone trees in the fields round town (bamboo clumps, mango and sal), denser
 * in the fringe and along the highways, never on a road.
 */
export function countrysideTrees(roads: readonly RoadRecord[]): THREE.Group {
  const rand = mulberry32(4417);
  const group = new THREE.Group();
  group.name = 'countryside trees';
  const roadPts: [number, number, number][] = [];
  for (const r of roads)
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const len = Math.hypot(r.pts[i + 2]! - r.pts[i]!, r.pts[i + 3]! - r.pts[i + 1]!);
      for (let t = 0; t <= len; t += 6) {
        const k = len ? t / len : 0;
        roadPts.push([
          r.pts[i]! + (r.pts[i + 2]! - r.pts[i]!) * k,
          r.pts[i + 1]! + (r.pts[i + 3]! - r.pts[i + 1]!) * k,
          r.w / 2 + 4,
        ]);
      }
    }
  const cell = new Map<string, [number, number, number][]>();
  for (const p of roadPts) {
    const key = `${Math.floor(p[0] / 40)},${Math.floor(p[1] / 40)}`;
    (cell.get(key) ?? cell.set(key, []).get(key)!).push(p);
  }
  const onRoad = (x: number, z: number) => {
    const cx = Math.floor(x / 40),
      cz = Math.floor(z / 40);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [px, pz, r] of cell.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(px - x, pz - z) < r) return true;
    return false;
  };
  const spots: { x: number; z: number; s: number; tint: THREE.Color }[] = [];
  const greens = ['#4d7a35', '#3f6e30', '#5b8a3c', '#6b8f3e', '#456f2f', '#557d33'];
  // Grove centres scattered over the plain, more of them near town.
  for (let n = 0; n < 260; n++) {
    const a = rand() * Math.PI * 2,
      R = 300 + rand() ** 1.6 * 1300;
    const gx = Math.cos(a) * R,
      gz = Math.sin(a) * R;
    if (cityDistance(gx, gz) < 1.08) continue;
    const count = 3 + Math.floor(rand() * 12);
    for (let k = 0; k < count; k++) {
      const x = gx + (rand() - 0.5) * 34,
        z = gz + (rand() - 0.5) * 34;
      if (cityDistance(x, z) < 1.06 || onRoad(x, z)) continue;
      spots.push({ x, z, s: 1.4 + rand() * 1.8, tint: new THREE.Color(greens[Math.floor(rand() * greens.length)]!) });
    }
  }
  const trunk = trunkGeometry(),
    crown = crownGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const trunks = new THREE.InstancedMesh(trunk, mat, spots.length);
  const crowns = new THREE.InstancedMesh(crown, mat, spots.length);
  const m = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  spots.forEach((p, i) => {
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, p.tint);
    trunks.setColorAt(i, new THREE.Color('#8a7a62')); // no whitewash out in the fields
  });
  for (const mesh of [trunks, crowns]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/**
 * Trees in the yards and gaps between houses: the aerial photos show a town full of
 * mango, neem and banana trees. Never on a road, never inside or against a building,
 * and kept out of the photo-surveyed street fronts round the chowk.
 */
export function townTrees(
  buildings: readonly Pick<BuildingRecord, 'polys'>[],
  roads: readonly RoadRecord[],
  keepClear: (x: number, z: number) => boolean,
): THREE.Group {
  const rand = mulberry32(9071);
  const CELL = 24;
  const grid = new Map<string, { ring: number[]; minX: number; maxX: number; minZ: number; maxZ: number }[]>();
  for (const b of buildings) {
    const ring = b.polys[0]?.[0];
    if (!ring) continue;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      minX = Math.min(minX, ring[i]!); maxX = Math.max(maxX, ring[i]!);
      minZ = Math.min(minZ, ring[i + 1]!); maxZ = Math.max(maxZ, ring[i + 1]!);
    }
    const e = { ring, minX: minX - 2.5, maxX: maxX + 2.5, minZ: minZ - 2.5, maxZ: maxZ + 2.5 };
    for (let gx = Math.floor(e.minX / CELL); gx <= Math.floor(e.maxX / CELL); gx++)
      for (let gz = Math.floor(e.minZ / CELL); gz <= Math.floor(e.maxZ / CELL); gz++) {
        const k = `${gx},${gz}`;
        (grid.get(k) ?? grid.set(k, []).get(k)!).push(e);
      }
  }
  const nearBuilding = (x: number, z: number) =>
    (grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) ?? []).some(
      (e) => x > e.minX && x < e.maxX && z > e.minZ && z < e.maxZ,
    );
  const roadCells = new Map<string, [number, number, number][]>();
  for (const r of roads)
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const len = Math.hypot(r.pts[i + 2]! - r.pts[i]!, r.pts[i + 3]! - r.pts[i + 1]!);
      for (let t = 0; t <= len; t += 4) {
        const k = len ? t / len : 0;
        const x = r.pts[i]! + (r.pts[i + 2]! - r.pts[i]!) * k,
          z = r.pts[i + 1]! + (r.pts[i + 3]! - r.pts[i + 1]!) * k;
        const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
        (roadCells.get(key) ?? roadCells.set(key, []).get(key)!).push([x, z, r.w / 2 + 3.5]);
      }
    }
  const onRoad = (x: number, z: number) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const [px, pz, w] of roadCells.get(`${cx + i},${cz + j}`) ?? []) if (Math.hypot(px - x, pz - z) < w) return true;
    return false;
  };
  const spots: { x: number; z: number; s: number; tint: THREE.Color }[] = [];
  const greens = ['#4f7f36', '#5b8a3c', '#3f6e30', '#6b9142', '#557d33', '#4a7a3a'];
  for (let n = 0; n < 9000 && spots.length < 900; n++) {
    const x = CITY_LIMITS.west + rand() * (CITY_LIMITS.east - CITY_LIMITS.west);
    const z = CITY_LIMITS.north + rand() * (CITY_LIMITS.south - CITY_LIMITS.north);
    const d = cityDistance(x, z);
    if (d > 1.06 || keepClear(x, z) || nearBuilding(x, z) || onRoad(x, z)) continue;
    spots.push({ x, z, s: 0.9 + rand() * 0.9, tint: new THREE.Color(greens[Math.floor(rand() * greens.length)]!) });
  }
  const trunk = trunkGeometry(), crown = crownGeometry();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const trunks = new THREE.InstancedMesh(trunk, mat, spots.length);
  const crowns = new THREE.InstancedMesh(crown, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach((p, i) => {
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(p.s, p.s * (0.9 + rand() * 0.4), p.s));
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, p.tint);
    trunks.setColorAt(i, new THREE.Color('#8a7a62'));
  });
  const group = new THREE.Group();
  group.name = 'town trees';
  for (const mesh of [trunks, crowns]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}

/**
 * The Siwalik and Mahabharat ridges behind Dharan, on the northern horizon. Drawn as two
 * hazy silhouettes on an arc inside the far plane, scaled to the angle the real hills
 * (15–30 km away, 1–2.5 km high) subtend from town. Fog is off so they show from the street.
 */
export function northernHills(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'northern hills';
  const ridge = (radius: number, height: number, colour: string, seed: number) => {
    const rand = mulberry32(seed);
    const n = 220, a0 = -Math.PI / 2 - 1.25, a1 = -Math.PI / 2 + 1.25;
    const peaks = Array.from({ length: 9 }, () => [rand(), rand()] as const);
    const pos: number[] = [], col: number[] = [];
    const base = new THREE.Color(colour), top = base.clone().multiplyScalar(0.88), haze = new THREE.Color('#c9cdd0');
    for (let i = 0; i <= n; i++) {
      const k = i / n, a = a0 + (a1 - a0) * k;
      let h = 0.35;
      for (const [p, w] of peaks) h += (0.25 + w * 0.5) * Math.exp(-(((k - p) * 7) ** 2));
      h += 0.06 * Math.sin(k * 61 + seed) + 0.04 * Math.sin(k * 137);
      // Lower at the ends, where the range falls away east and west.
      h *= Math.sin(Math.PI * k) ** 0.5;
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      pos.push(x, -20, z, x, h * height, z);
      const foot = base.clone().lerp(haze, 0.45);
      col.push(foot.r, foot.g, foot.b, top.r, top.g, top.b);
    }
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    mesh.renderOrder = -1;
    return mesh;
  };
  group.add(ridge(5600, 560, '#8d9cb0', 7), ridge(5200, 300, '#7f9198', 3));
  return group;
}
