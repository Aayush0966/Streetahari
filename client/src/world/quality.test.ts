import { describe, expect, it } from 'vitest';
import { FrameWatch, startTier, TIERS } from './quality';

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
    expect(run(w, 30, 7)).toEqual([1, 2, 3]);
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
    run(w, 30, 2.2);
    expect(w.tier).toBe(1);
    run(w, 60, 60);
    expect(w.tier).toBe(1);
  });

  it('keeps phones out of the tiers with effects', () => {
    const start = startTier('auto', false);
    const w = new FrameWatch(start, start);
    run(w, 60, 60);
    expect(TIERS[w.tier]!.samples).toBe(0);
  });

  it('starts computers at Medium and lets them climb to the best', () => {
    const w = new FrameWatch(startTier('auto', true));
    expect(w.tier).toBe(startTier('medium', true));
    run(w, 60, 60);
    expect(w.tier).toBe(0);
  });

  it('starts phones without effects and honours a fixed choice', () => {
    expect(TIERS[startTier('auto', false)]!.samples).toBe(0);
    expect(TIERS[startTier('high', false)]!.shade).toBeGreaterThan(0);
    expect(startTier('high', true)).toBe(0);
    expect(startTier('low', true)).toBeGreaterThan(startTier('medium', true));
  });
});
