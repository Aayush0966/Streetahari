import { describe, expect, it } from 'vitest';
import { makeNoise } from './noise';

describe('the noise picture', () => {
  const [size, repeat] = [256, 8];
  const n = makeNoise(size, repeat);
  const sum = (x: number, y: number) =>
    n[(((y + size) % size) * size + ((x + size) % size)) * 2 + 1]!;

  it('spreads its values evenly, the sum round 0.47', () => {
    let [one, all] = [0, 0];
    for (let i = 0; i < n.length; i += 2) {
      one += n[i]! / 255;
      all += n[i + 1]! / 255;
    }
    expect(one / (n.length / 2)).toBeCloseTo(0.5, 1);
    expect(all / (n.length / 2)).toBeCloseTo(0.47, 1);
  });

  it('has no seam where it repeats', () => {
    let [inside, seam] = [0, 0];
    for (let y = 0; y < size; y++) {
      inside = Math.max(inside, Math.abs(sum(100, y) - sum(101, y)));
      seam = Math.max(seam, Math.abs(sum(-1, y) - sum(0, y)));
    }
    expect(seam).toBeLessThan(inside * 2);
    expect(seam).toBeLessThan(40);
  });
});
