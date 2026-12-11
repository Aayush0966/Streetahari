import { describe, expect, it } from 'vitest';
import {
  atItahariMinutes,
  itahariClock,
  itahariMinutes,
  moonPosition,
  sunPosition,
} from './celestial';
import { daylightAt } from './daylight';

describe('sun and moon over Itahari', () => {
  it('puts the winter-solstice noon sun due south at ~40° (90 − 26.7 − 23.4)', () => {
    const noon = new Date('2026-12-21T06:11:00Z'); // 11:56 in Itahari, solar noon
    const sun = sunPosition(noon);
    expect(sun.altitude).toBeGreaterThan(39);
    expect(sun.altitude).toBeLessThan(41);
    expect(Math.abs(sun.bearing - 180)).toBeLessThan(3);
    expect(itahariClock(noon)).toBe('11:56');
  });

  it('rises in the east-south-east at about 06:45 local in December', () => {
    const sunrise = sunPosition(new Date('2026-12-21T01:00:00Z')); // 06:45 NPT
    expect(Math.abs(sunrise.altitude)).toBeLessThan(0.5);
    expect(sunrise.bearing).toBeGreaterThan(110);
    expect(sunrise.bearing).toBeLessThan(120);
  });

  it('is night at local midnight, day at noon', () => {
    expect(daylightAt(new Date('2026-12-21T18:15:00Z')).night).toBe(1);
    expect(daylightAt(new Date('2026-12-21T06:15:00Z')).night).toBe(0);
  });

  it('reports a moon phase and converts Itahari clock minutes both ways', () => {
    const m = moonPosition(new Date('2026-12-12T12:00:00Z'));
    expect(m.fraction).toBeGreaterThanOrEqual(0);
    expect(m.fraction).toBeLessThanOrEqual(1);
    const t = atItahariMinutes(new Date('2026-12-12T12:00:00Z'), 19 * 60 + 30);
    expect(itahariMinutes(t)).toBe(19 * 60 + 30);
    expect(itahariClock(t)).toBe('19:30');
  });
});
