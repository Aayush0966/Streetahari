import { describe, expect, it } from 'vitest';
import type { BuildingRecord } from '../world/phase0';
import { buildFacadeTable, resolveSections, type FacadeAtlasDoc } from './facadeAtlas';

// A 20 m (east-west) × 10 m box whose front faces south (+z in client coordinates).
const box = [0, 0, 20, 0, 20, -10, 0, -10];
const building = (over: Partial<BuildingRecord> = {}): BuildingRecord => ({
  id: 'b1',
  seed: 1,
  floors: 10,
  h: 36,
  hs: 'landmark',
  polys: [[box]],
  lm: 'plaza',
  ...over,
});

const doc: FacadeAtlasDoc = {
  version: 1,
  atlas: 'facades.webp',
  size: 2048,
  sets: {
    plaza: {
      front: [0, 1], // faces south
      walls: {
        front: {
          fit: true,
          sections: [
            {
              uv: [0, 0, 0.5, 0.1],
              h: 4,
              anchor: 'bottom',
              fill: false,
              tile_w: null,
              tile_h: null,
              overlay: false,
            },
            {
              uv: [0, 0.1, 0.5, 0.5],
              h: 14,
              anchor: 'bottom',
              fill: false,
              tile_w: null,
              tile_h: null,
              overlay: false,
            },
          ],
        },
        left: {
          fit: false,
          sections: [
            {
              uv: [0.5, 0, 0.6, 0.1],
              h: null,
              anchor: 'bottom',
              fill: true,
              tile_w: 6,
              tile_h: 3.5,
              overlay: true,
            },
            {
              uv: [0.5, 0.1, 1, 0.2],
              h: 3.5,
              anchor: 'top',
              fill: false,
              tile_w: null,
              tile_h: null,
              overlay: false,
            },
          ],
        },
      },
    },
  },
};

describe('resolveSections', () => {
  it('scales a fitted wall to the building height and stretches it across the wall', () => {
    const r = resolveSections(doc.sets.plaza!.walls.front!, 36, 20);
    expect(r.map((s) => [s.y0, s.y1])).toEqual([
      [0, 8],
      [8, 36],
    ]);
    expect(r.every((s) => s.width === 20 && s.tileH === 0)).toBe(true);
  });

  it('anchors top sections under the roof and tiles the fill below', () => {
    const r = resolveSections(doc.sets.plaza!.walls.left!, 36, 10);
    const top = r.find((s) => s.s.anchor === 'top')!;
    const fill = r.find((s) => s.s.fill)!;
    expect([top.y0, top.y1]).toEqual([32.5, 36]);
    expect([fill.y0, fill.y1, fill.width, fill.tileH]).toEqual([0, 32.5, 6, 3.5]);
  });
});

describe('buildFacadeTable', () => {
  const others = building({ id: 'b2', lm: undefined });
  const table = buildFacadeTable([building(), others], doc);
  const texel = (x: number, y: number) =>
    Array.from(table.data.slice((y * table.width + x) * 4, (y * table.width + x) * 4 + 4));

  it('indexes only buildings whose landmark has a facade set', () => {
    expect([...table.index]).toEqual([['b1', 0]]);
    expect(table.sections).toBe(4);
  });

  it('stores the front direction and where the front wall starts, seen from the street', () => {
    const [first, count, fx, fz] = texel(0, 1);
    expect([first, count, fx, fz]).toEqual([0, 4, 0, 1]);
    const [frontOrigin, frontSign] = texel(1, 1);
    // Facing a south front, the viewer's left is the west end (x = 0) and u = x grows rightwards.
    expect([frontOrigin, frontSign]).toEqual([0, 1]);
  });

  it('writes the section rects, heights and wall groups', () => {
    expect(texel(0, 0)).toEqual([0, 0, 0.5, expect.closeTo(0.1, 5)]);
    expect(texel(1, 0)).toEqual([0, 8, 20, 0]); // y0, y1, stretch across 20 m
    expect(texel(2, 0)).toEqual([0, 0, 0, 0]); // no overlay, front group
    const leftFill = texel(3 * 2 + 2, 0);
    expect(leftFill[1]).toBe(1); // left group
  });
});
