import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import { BOARDS, boardSkin, packBoards } from './aitabareBoards';
import { districtLots } from './aitabarePath';
import { Buckets, buildLot, Lot, pointInside, v } from './chowkKit';

describe('Aitabare Path district', () => {
  it('packs every board into the lower half of the atlas at a legible scale', () => {
    const { slots, scale } = packBoards();
    expect(slots.size).toBe(Object.keys(BOARDS).length);
    expect(scale).toBeGreaterThanOrEqual(60);
    for (const key of Object.keys(BOARDS) as (keyof typeof BOARDS)[]) {
      const [u, t, r, b] = boardSkin(key);
      expect(t).toBeGreaterThanOrEqual(0.5);
      expect(r).toBeLessThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(1);
      expect(r).toBeGreaterThan(u);
    }
  });

  it('builds every lot, with walk-in shops, and no two lots overlap', () => {
    const buckets = new Buckets();
    const col = new CollisionWorld();
    const lots = districtLots();
    let doors = 0;
    for (const { ring, spec } of lots) {
      const built = buildLot(spec, ring, buckets, col);
      expect(built.elevs.length).toBe(spec.faces.length);
      doors += built.doors.length;
    }
    expect(doors).toBeGreaterThan(40);
    const shapes = lots.map((l) => new Lot(l.ring).ring);
    shapes.forEach((a, i) =>
      shapes.forEach((b, j) => {
        if (j <= i) return;
        // Sample one lot's interior against the other's footprint.
        const cx = a.reduce((s, p) => s + p.x, 0) / a.length;
        const cz = a.reduce((s, p) => s + p.y, 0) / a.length;
        expect(
          pointInside(b, v(cx, cz)),
          `${lots[i]!.spec.name} inside ${lots[j]!.spec.name}`,
        ).toBe(false);
      }),
    );
  });
});
