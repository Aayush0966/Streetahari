import * as THREE from 'three';
import type { RoadRecord } from './phase0';

/**
 * The lanes beyond the surveyed middle of town (roads.ts): asphalt with a drain along both
 * sides, and earth tracks with two wheel ruts, in tiles so that only those in view are drawn.
 */

const TILE = 320;
const EARTHEN = new Set(['track', 'path', 'footway']);
const DRAINED = new Set(['residential', 'unclassified', 'tertiary', 'living_street', 'secondary']);
const RANK: Record<string, number> = { secondary: 4, tertiary: 4, residential: 3, unclassified: 3, living_street: 3, service: 2, pedestrian: 2 }; // prettier-ignore

/** Earth or gravel: as mapped, or by what kind of road it is. */
export function unpaved(r: Pick<RoadRecord, 'cls' | 's'>) {
  return r.s ? r.s === 'earth' : EARTHEN.has(r.cls);
}

class Strip {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly index: number[] = [];
  private readonly c = new THREE.Color();

  /** A band from `from` to `to` metres right of the line, with mitred corners. */
  band(line: readonly number[], from: number, to: number, y: number, colour: string) {
    this.c.set(colour);
    const n = line.length / 2;
    const base = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const dir = (a: number, b: number) => {
        const dx = line[b * 2]! - line[a * 2]!;
        const dz = line[b * 2 + 1]! - line[a * 2 + 1]!;
        const l = Math.hypot(dx, dz) || 1;
        return [dx / l, dz / l] as const;
      };
      const [ax, az] = i ? dir(i - 1, i) : dir(0, 1);
      const [bx, bz] = i < n - 1 ? dir(i, i + 1) : [ax, az];
      let mx = -(az + bz);
      let mz = ax + bx;
      const l = Math.hypot(mx, mz) || 1;
      mx /= l;
      mz /= l;
      const k = 1 / Math.max(0.5, mx * -az + mz * ax);
      for (const o of [from, to]) {
        this.pos.push(line[i * 2]! + mx * o * k, y, line[i * 2 + 1]! + mz * o * k);
        this.col.push(this.c.r, this.c.g, this.c.b);
      }
      if (i) {
        const v = base + i * 2;
        this.index.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
  }

  /** A round end, so that lanes meet without a gap. */
  cap(x: number, z: number, r: number, y: number, colour: string) {
    this.c.set(colour);
    const base = this.pos.length / 3;
    const n = 9;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      this.pos.push(k === n ? x : x + Math.cos(a) * r, y, k === n ? z : z + Math.sin(a) * r);
      this.col.push(this.c.r, this.c.g, this.c.b);
      if (k < n) this.index.push(base + n, base + ((k + 1) % n), base + k);
    }
  }

  mesh(material: THREE.Material, name: string) {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const up = new Int8Array((this.pos.length / 3) * 4);
    for (let i = 1; i < up.length; i += 4) up[i] = 127;
    g.setAttribute('normal', new THREE.BufferAttribute(up, 4, true));
    g.setIndex(this.index);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Pieces of at most `most` metres, so a long lane does not belong to one tile. */
function pieces(pts: readonly number[], most: number) {
  const out: number[][] = [];
  let run = [pts[0]!, pts[1]!];
  let left = most;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    let [ax, az] = [pts[i]!, pts[i + 1]!];
    const [bx, bz] = [pts[i + 2]!, pts[i + 3]!];
    let len = Math.hypot(bx - ax, bz - az);
    while (len > left) {
      ax += ((bx - ax) * left) / len;
      az += ((bz - az) * left) / len;
      len -= left;
      run.push(ax, az);
      out.push(run);
      run = [ax, az];
      left = most;
    }
    if (len > 1e-3) {
      run.push(bx, bz);
      left -= len;
    }
  }
  if (run.length >= 4) out.push(run);
  return out;
}

export function buildLaneRoads(
  roads: readonly RoadRecord[],
  materials: { asphalt: THREE.Material; earth: THREE.Material },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'lanes';
  const tiles = new Map<string, { asphalt: Strip; earth: Strip }>();
  for (const r of roads) {
    const dirt = unpaved(r);
    const y = 0.02 + (dirt ? 0 : (RANK[r.cls] ?? 1) * 0.005);
    const half = r.w / 2;
    for (const line of pieces(r.pts, 160)) {
      const mid = Math.floor(line.length / 4) * 2;
      const key = `${Math.floor(line[mid]! / TILE)},${Math.floor(line[mid + 1]! / TILE)}`;
      const tile =
        tiles.get(key) ?? tiles.set(key, { asphalt: new Strip(), earth: new Strip() }).get(key)!;
      if (dirt) {
        const c = r.cls === 'path' || r.cls === 'footway' ? '#A6926F' : '#A08C6C';
        tile.earth.band(line, -half, half, y, c);
        if (r.w > 2.6)
          for (const o of [-0.78, 0.78])
            tile.earth.band(line, o - 0.2, o + 0.2, y + 0.002, '#B5A27F');
        for (const i of [0, line.length - 2])
          tile.earth.cap(line[i]!, line[i + 1]!, half, y - 0.001, c);
      } else {
        const c = r.cls === 'service' ? '#918A7E' : '#8A847A';
        tile.asphalt.band(line, -half, half, y, c);
        for (const i of [0, line.length - 2])
          tile.asphalt.cap(line[i]!, line[i + 1]!, half, y - 0.001, c);
        if (DRAINED.has(r.cls) && r.w >= 4)
          for (const s of [-1, 1]) {
            const [a, b] = [s * (half - 0.34), s * (half - 0.04)];
            tile.asphalt.band(line, Math.min(a, b), Math.max(a, b), y + 0.002, '#9B9589');
            const [e, f] = [s * (half - 0.4), s * (half - 0.33)];
            tile.asphalt.band(line, Math.min(e, f), Math.max(e, f), y + 0.003, '#605F59');
          }
      }
    }
  }
  for (const { asphalt, earth } of tiles.values())
    for (const m of [
      earth.mesh(materials.earth, 'earth lanes'),
      asphalt.mesh(materials.asphalt, 'asphalt lanes'),
    ])
      if (m) group.add(m);
  return group;
}

/** Drawn over the ground layers, like the highways. */
export const laneMaterial = () =>
  new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -4,
  });

/** Loose triangles, three corners each with a colour: grass and other thin things. */
export function ribbonMesh(pos: readonly number[], col: readonly number[], name: string) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const up = new Int8Array((pos.length / 3) * 4);
  for (let i = 1; i < up.length; i += 4) up[i] = 127;
  g.setAttribute('normal', new THREE.BufferAttribute(up, 4, true));
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}
