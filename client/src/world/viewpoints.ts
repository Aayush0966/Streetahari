import { inTown } from './cityBounds';
import type { CollisionWorld } from './collision';
import type { LandmarkRecord, RoadRecord } from './phase0';

/** Places to stand: points along the edge of every street, for landing and visiting. */
export class Viewpoints {
  /** Standing points with the direction of their street. */
  private readonly spots: { x: number; z: number; dx: number; dz: number }[] = [];

  constructor(
    roads: readonly RoadRecord[],
    private readonly collider: CollisionWorld,
  ) {
    for (const r of roads) {
      if (r.w < 3) continue;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i]!;
        const az = r.pts[i + 1]!;
        const len = Math.hypot(r.pts[i + 2]! - ax, r.pts[i + 3]! - az);
        const dx = (r.pts[i + 2]! - ax) / (len || 1);
        const dz = (r.pts[i + 3]! - az) / (len || 1);
        for (let t = 0; t < len; t += 4)
          for (const side of [-1, 1]) {
            const o = side * (r.w / 2 - 0.4);
            const x = ax + dx * t - dz * o;
            const z = az + dz * t + dx * o;
            if (inTown(x, z) && !collider.insideSolid(x, z)) this.spots.push({ x, z, dx, dz });
          }
      }
    }
  }

  /** The street spot closest to (x, z), or null when no street is near. */
  nearest(x: number, z: number, within = 70) {
    let best: (typeof this.spots)[number] | null = null;
    let d = within;
    for (const s of this.spots) {
      const e = Math.hypot(s.x - x, s.z - z);
      if (e < d) {
        d = e;
        best = s;
      }
    }
    return best;
  }

  /** The direction of the street at (x, z), of the two the one nearer to `facing`. */
  along(x: number, z: number, facing: { x: number; z: number }) {
    const spot = this.nearest(x, z, 14);
    if (!spot) return null;
    const sign = spot.dx * facing.x + spot.dz * facing.z < 0 ? -1 : 1;
    return { x: spot.dx * sign, z: spot.dz * sign };
  }

  /** A street spot with a clear view of a landmark, a comfortable distance away. */
  facing(lm: Pick<LandmarkRecord, 'x' | 'z' | 'top'>) {
    const ideal = 20 + Math.min(20, lm.top * 0.6);
    const near = this.spots
      .map((s) => ({ s, d: Math.abs(Math.hypot(s.x - lm.x, s.z - lm.z) - ideal) }))
      .filter((c) => c.d < ideal * 0.75)
      .sort((a, b) => a.d - b.d)
      .slice(0, 160);
    const to = { x: lm.x, y: Math.max(2.5, lm.top * 0.7), z: lm.z };
    const open = near.find(({ s }) => !this.collider.hidesLabel({ ...s, y: 1.7 }, to));
    return (open ?? near[0])?.s ?? null;
  }
}
