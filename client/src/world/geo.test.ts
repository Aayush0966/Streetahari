import { describe, expect, it } from 'vitest';
import { ORIGIN, localToLonLat, lonLatToLocal } from './geo';

describe('geo', () => {
  it('maps the origin to 0,0', () => {
    const p = lonLatToLocal(ORIGIN.lon, ORIGIN.lat);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(0);
  });

  it('puts north at -z and east at +x', () => {
    expect(lonLatToLocal(ORIGIN.lon, ORIGIN.lat + 0.01).z).toBeLessThan(0);
    expect(lonLatToLocal(ORIGIN.lon + 0.01, ORIGIN.lat).x).toBeGreaterThan(0);
  });

  it('round-trips', () => {
    const { x, z } = lonLatToLocal(87.28, 26.67);
    const back = localToLonLat(x, z);
    expect(back.lon).toBeCloseTo(87.28, 9);
    expect(back.lat).toBeCloseTo(26.67, 9);
  });
});
