import { describe, expect, it } from 'vitest';
import { declutter } from './declutter';

const tag = (x: number, y: number, rank: number, w = 100) => ({ x, y, w, h: 24, rank });

describe('name tags', () => {
  it('shows every tag when there is room', () => {
    expect(declutter([tag(0, 0, 1), tag(200, 0, 2), tag(0, 60, 3)])).toEqual([true, true, true]);
  });

  it('keeps the more important of two that overlap, whatever their order', () => {
    expect(declutter([tag(0, 0, 5), tag(40, 10, 1)])).toEqual([false, true]);
    expect(declutter([tag(40, 10, 1), tag(0, 0, 5)])).toEqual([true, false]);
  });

  it('lets a tag stay when only a hidden one was in its way', () => {
    expect(declutter([tag(0, 0, 1), tag(80, 0, 2), tag(160, 0, 3)])).toEqual([true, false, true]);
  });

  it('keeps names out from under the controls', () => {
    const header = { left: 150, top: 0, right: 400, bottom: 60 };
    expect(declutter([tag(180, 50, 1), tag(60, 50, 2), tag(200, 120, 3)], [header])).toEqual([
      false,
      true,
      true,
    ]);
  });
});
