import { describe, expect, it } from 'vitest';
import { WALL_PAINTS, paintFor } from './palette';

describe('paintFor', () => {
  it('is deterministic per seed', () => {
    expect(paintFor(82731)).toEqual(paintFor(82731));
  });

  it('only uses palette colours, and uses a spread of them', () => {
    const walls = new Set<string>();
    for (let seed = 0; seed < 2000; seed++) walls.add(paintFor(seed).wall);
    const allowed = new Set<string>(WALL_PAINTS.map(([c]) => c));
    for (const w of walls) expect(allowed.has(w)).toBe(true);
    expect(walls.size).toBeGreaterThan(8);
  });
});
