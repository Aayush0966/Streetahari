import { describe, expect, it } from 'vitest';
import type { CityExtras } from './extras';
import { countGrowth, Growth } from './growth';
import type { BuildingRecord } from './phase0';

const extras = {
  built: { a: 2017, b: 2019, gone: 2018 },
  raised: { c: [2020, 3] },
} as unknown as CityExtras;

describe('growth', () => {
  it('adds up the years, only for buildings on the map', () => {
    const c = countGrowth(extras, new Set(['a', 'b', 'c']));
    expect(c.built).toEqual([0, 1, 1, 2, 2, 2, 2, 2]);
    expect(c.raised).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
  });

  it('gives every vertex its height, year and floor added', () => {
    const b = (id: string) =>
      ({ id, h: 9, polys: [[[0, 0, 10, 0, 10, 8, 0, 8]]] }) as unknown as BuildingRecord;
    const { mesh } = new Growth([b('a'), b('c')], extras);
    const info = mesh.geometry.getAttribute('aInfo');
    expect([info.getX(0), info.getY(0), info.getZ(0), info.getW(0)]).toEqual([9, 2017, 0, 0]);
    const last = info.count - 1;
    expect([info.getY(last), info.getZ(last), info.getW(last)]).toEqual([0, 2020, 3]);
    expect(mesh.geometry.getAttribute('position').count).toBe(info.count);
  });
});
