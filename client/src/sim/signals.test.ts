import { describe, expect, it } from 'vitest';
import { APPROACHES, cycleLength, DEMO_TIMING, signalState } from './signals';

describe('chowk signal plan', () => {
  const cycle = cycleLength();
  const samples = Array.from({ length: Math.ceil((cycle * 2) / 0.05) }, (_, i) => i * 0.05);

  it('never shows walk or clear while any vehicle signal is green or amber', () => {
    for (const t of samples) {
      const s = signalState(t);
      const moving = APPROACHES.some((a) => s.vehicle[a] !== 'red');
      if (moving) expect(s.walk, `t=${t.toFixed(2)} ${s.phase}`).toBe('stop');
    }
  });

  it('gives right of way to at most one approach at a time', () => {
    for (const t of samples) {
      const s = signalState(t);
      expect(APPROACHES.filter((a) => s.vehicle[a] !== 'red').length).toBeLessThanOrEqual(1);
    }
  });

  it('passes through amber and an all-red clearance between conflicting movements', () => {
    let last = '';
    const order: string[] = [];
    for (const t of samples) {
      const s = signalState(t);
      const key =
        APPROACHES.map((a) => `${a}:${s.vehicle[a]}`)
          .filter((k) => !k.endsWith(':red'))
          .join(',') || `none:${s.walk}`;
      if (key !== last) order.push(key);
      last = key;
    }
    for (let i = 1; i < order.length; i++) {
      const prev = order[i - 1]!,
        next = order[i]!;
      // Green is always followed by amber of the same approach.
      if (prev.endsWith(':green')) expect(next).toBe(prev.replace(':green', ':amber'));
      // Amber and the pedestrian clearance always fall to all-red (no walk).
      if (prev.endsWith(':amber') || prev === 'none:clear') expect(next).toBe('none:stop');
      // A new green or walk only ever starts from all-red.
      if (next.endsWith(':green') || next === 'none:walk') expect(prev).toBe('none:stop');
    }
  });

  it('serves every approach and the pedestrians once per cycle', () => {
    const seen = new Set<string>();
    for (let t = 0; t < cycle; t += 0.05) {
      const s = signalState(t);
      for (const a of APPROACHES) if (s.vehicle[a] === 'green') seen.add(a);
      if (s.walk === 'walk') seen.add('walk');
    }
    expect([...seen].sort()).toEqual([...APPROACHES, 'walk'].sort());
    expect(cycle).toBe(
      4 * (DEMO_TIMING.green + DEMO_TIMING.amber + DEMO_TIMING.allRed) +
        DEMO_TIMING.walk +
        DEMO_TIMING.clear +
        DEMO_TIMING.allRed,
    );
  });
});
