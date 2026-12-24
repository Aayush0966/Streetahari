import { describe, expect, it } from 'vitest';
import { engineBlend, engineLoop } from './bikeSound';

const RATE = 44100;

/** Strength of one frequency in a signal. */
function tone(x: Float32Array, freq: number) {
  let [re, im] = [0, 0];
  for (let i = 0; i < x.length; i++) {
    const a = (2 * Math.PI * freq * i) / RATE;
    re += x[i]! * Math.cos(a);
    im += x[i]! * Math.sin(a);
  }
  return Math.hypot(re, im) / x.length;
}

describe('the engine', () => {
  it.each([1400, 4000, 9200])('loops without a click at %i rpm', (rpm) => {
    const x = engineLoop(RATE, rpm);
    let step = 0;
    let peak = 0;
    for (let i = 1; i < x.length; i++) {
      step = Math.max(step, Math.abs(x[i]! - x[i - 1]!));
      peak = Math.max(peak, Math.abs(x[i]!));
    }
    expect(Math.abs(x[0]! - x.at(-1)!)).toBeLessThanOrEqual(step);
    expect(peak).toBeLessThan(1.6);
    expect(x.every(Number.isFinite)).toBe(true);
  });

  it('fires once every second turn', () => {
    const rpm = 6300;
    const x = engineLoop(RATE, rpm);
    const fires = rpm / 120;
    const beside = Math.max(tone(x, fires * 2.5), tone(x, fires * 3.5));
    expect(Math.max(tone(x, fires * 2), tone(x, fires * 3))).toBeGreaterThan(6 * beside);
  });

  it('keeps the same loudness from idle to the red line', () => {
    for (let rpm = 900; rpm < 11000; rpm += 100)
      expect(engineBlend(rpm).reduce((s, g) => s + g * g, 0)).toBeCloseTo(1, 5);
  });
});
