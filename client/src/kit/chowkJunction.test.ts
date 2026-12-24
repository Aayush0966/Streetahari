import { describe, expect, it } from 'vitest';
import { CROSSINGS } from './chowkJunction';

const CENTRE = [0.1, 8.7] as const; // the monument
const mid = (a: readonly number[], b: readonly number[]) => [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
const dist = (p: readonly number[]) => Math.hypot(p[0]! - CENTRE[0], p[1]! - CENTRE[1]);

describe('proposed junction layout', () => {
  it('has one crossing per approach', () => {
    expect(CROSSINGS.map((c) => c.approach).sort()).toEqual(['east', 'north', 'south', 'west']);
  });

  for (const c of CROSSINGS) {
    const centre = mid(c.a, c.b);
    // Inbound traffic heads from the far end of the approach towards the monument.
    const away = [centre[0]! - CENTRE[0], centre[1]! - CENTRE[1]];
    const n = Math.hypot(away[0]!, away[1]!);
    const inbound = [-away[0]! / n, -away[1]! / n];
    const left = [inbound[1]!, -inbound[0]!]; // driver's left, x east / z south

    it(`${c.approach}: stop line is upstream of the crossing, on the left-hand inbound lanes`, () => {
      const stop = mid(c.stop.from, c.stop.to);
      expect(dist(stop)).toBeGreaterThan(dist(centre) + 1);
      // Its kerb end; beyond that is the left-turn lane, which does not wait for the lights.
      const side = (p: readonly number[]) => (p[0]! - centre[0]!) * left[0]! + (p[1]! - centre[1]!) * left[1]!;
      expect(Math.max(side(c.stop.from), side(c.stop.to))).toBeGreaterThan(1);
    });

    it(`${c.approach}: vehicle heads face oncoming traffic`, () => {
      for (const h of c.heads) expect(h.facing[0] * inbound[0]! + h.facing[1] * inbound[1]!).toBeLessThan(-0.9);
    });

    it(`${c.approach}: refuges sit inside the crossing`, () => {
      const length = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]);
      for (const [s0, s1] of c.refuges) {
        expect(s0).toBeGreaterThan(2);
        expect(s1).toBeLessThan(length - 2);
        expect(s1 - s0).toBeGreaterThanOrEqual(1.8);
      }
    });
  }
});
