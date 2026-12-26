import { describe, expect, it } from 'vitest';
import { FrameWatch, pixelRatio, startTier, TIERS } from './quality';

const run = (w: FrameWatch, fps: number, seconds: number) => {
  const changes: number[] = [];
  for (let t = 0; t < seconds; t += 1 / fps) {
    const next = w.frame(1 / fps);
    if (next !== null) changes.push(next);
  }
  return changes;
};

describe('automatic quality', () => {
  it('steps down while frames are slow and stops at the last tier', () => {
    const w = new FrameWatch(0);
    expect(run(w, 30, 13)).toEqual([1, 2, 3]);
    run(w, 5, 60);
    expect(w.tier).toBe(TIERS.length - 1);
  });

  it('ignores a single hitch', () => {
    const w = new FrameWatch(0);
    run(w, 60, 1);
    expect(w.frame(1.5)).toBeNull();
    expect(w.tier).toBe(0);
  });

  it('climbs back when smooth, but never to a tier that was too slow', () => {
    const w = new FrameWatch(3);
    run(w, 60, 60);
    expect(w.tier).toBe(0);
    w.reset();
    run(w, 30, 4.4);
    expect(w.tier).toBe(1);
    run(w, 60, 60);
    expect(w.tier).toBe(1);
  });

  it('does not mind another program being busy for a moment', () => {
    const w = new FrameWatch(2, 2);
    for (let k = 0; k < 5; k++) {
      expect(run(w, 30, 2)).toEqual([]);
      expect(run(w, 60, 4)).toEqual([]);
    }
  });

  it('opens at Medium, without effects on phones, and Low is less than that', () => {
    expect(TIERS[startTier('medium', true)]!.samples).toBe(4);
    expect(TIERS[startTier('medium', false)]!.samples).toBe(0);
    for (const desktop of [true, false]) {
      expect(startTier('high', desktop)).toBe(0);
      expect(startTier('low', desktop)).toBeGreaterThan(startTier('medium', desktop));
    }
  });

  it('draws every pixel of an ordinary laptop, and no more than it can on a 4K one', () => {
    const medium = TIERS[startTier('medium', true)]!;
    expect(pixelRatio(medium, 1, 1920, 1080)).toBe(1);
    expect(pixelRatio(medium, 1.25, 1536, 960)).toBe(1.25);
    const uhd = pixelRatio(medium, 1.5, 2560, 1440);
    expect(2560 * 1440 * uhd * uhd).toBeLessThan(3.75e6);
    expect(uhd).toBeGreaterThan(0.98);
  });
});
