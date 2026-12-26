import { describe, expect, it } from 'vitest';
import { headlight, lamplight, lightMap } from './lightMaps';

describe('light on the road', () => {
  it('leaves no bright edge where either picture ends', () => {
    for (const light of [headlight, lamplight]) {
      const map = lightMap(light);
      const { width, height, data } = map.image;
      for (let i = 0; i < width; i++) {
        const alpha = (x: number, y: number) => data![(y * width + x) * 4 + 3];
        expect([alpha(0, i), alpha(width - 1, i), alpha(i, 0), alpha(i, height - 1)]).toEqual([
          0, 0, 0, 0,
        ]);
      }
      map.dispose();
    }
  });

  it('softens from the foot of the pole in every direction', () => {
    expect(lamplight(0.5, 0.5)).toBe(1);
    expect(lamplight(0.75, 0.5)).toBeCloseTo(lamplight(0.5, 0.25));
    expect(lamplight(0.95, 0.5)).toBeLessThan(0.01);
  });

  it('throws the beam forward and spreads it across the lane as it fades', () => {
    expect(headlight(0.2, 0.5)).toBeGreaterThan(headlight(0.7, 0.5));
    expect(headlight(0.2, 0.75)).toBe(0);
    expect(headlight(0.7, 0.75)).toBeGreaterThan(0);
    expect(headlight(0.7, 0.75)).toBeCloseTo(headlight(0.7, 0.25));
  });
});
