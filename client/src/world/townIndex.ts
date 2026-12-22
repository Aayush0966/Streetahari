import type { BuildingRecord, Ring, RoadRecord } from './phase0';
import { pointInPolygon } from './collision';

const CELL = 24;
const key = (x: number, z: number) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Half the road's width. */
  half: number;
  cls: string;
}

export interface NearRoad {
  /** Closest point on the centre line. */
  x: number;
  z: number;
  /** Distance to the centre line. */
  d: number;
  half: number;
  /** Unit direction of the road there. */
  dx: number;
  dz: number;
  cls: string;
}

/** Fast answers to "is there a building here?" and "where is the nearest street?". */
export class TownIndex {
  private readonly rings = new Map<number, Ring[]>();
  private readonly segments = new Map<number, Segment[]>();

  constructor(buildings: readonly Pick<BuildingRecord, 'polys'>[], roads: readonly RoadRecord[]) {
    for (const b of buildings) for (const [outer] of b.polys) if (outer) this.addRing(outer);
    for (const r of roads)
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const [ax, az, bx, bz] = r.pts.slice(i, i + 4) as [number, number, number, number];
        const seg = { ax, az, bx, bz, half: r.w / 2, cls: r.cls };
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 2)));
        const seen = new Set<number>();
        for (let k = 0; k <= n; k++) {
          const c = key(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
          if (seen.has(c)) continue;
          seen.add(c);
          (this.segments.get(c) ?? this.segments.set(c, []).get(c)!).push(seg);
        }
      }
  }

  addRing(ring: Ring) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]!);
      x1 = Math.max(x1, ring[i]!);
      z0 = Math.min(z0, ring[i + 1]!);
      z1 = Math.max(z1, ring[i + 1]!);
    }
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
      for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
        const c = x * 4096 + z;
        (this.rings.get(c) ?? this.rings.set(c, []).get(c)!).push(ring);
      }
  }

  /** The footprint that covers (x, z), if any. */
  building(x: number, z: number): Ring | null {
    for (const ring of this.rings.get(key(x, z)) ?? []) if (pointInPolygon(ring, x, z)) return ring;
    return null;
  }

  road(x: number, z: number, within = 40): NearRoad | null {
    const reach = Math.ceil(within / CELL);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best: NearRoad | null = null;
    for (let i = -reach; i <= reach; i++)
      for (let j = -reach; j <= reach; j++)
        for (const s of this.segments.get((cx + i) * 4096 + cz + j) ?? []) {
          const ux = s.bx - s.ax;
          const uz = s.bz - s.az;
          const len2 = ux * ux + uz * uz || 1;
          const t = Math.min(1, Math.max(0, ((x - s.ax) * ux + (z - s.az) * uz) / len2));
          const px = s.ax + ux * t;
          const pz = s.az + uz * t;
          const d = Math.hypot(x - px, z - pz);
          if (d > within || (best && d - s.half >= best.d - best.half)) continue;
          const len = Math.sqrt(len2);
          best = { x: px, z: pz, d, half: s.half, dx: ux / len, dz: uz / len, cls: s.cls };
        }
    return best;
  }

  /** On a carriageway, or within `pad` metres of its edge. */
  onRoad(x: number, z: number, pad = 0) {
    const r = this.road(x, z, 14 + pad);
    return !!r && r.d < r.half + pad;
  }
}
