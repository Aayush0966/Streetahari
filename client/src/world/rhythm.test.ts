import { describe, expect, it } from 'vitest';
import { pulse } from './rhythm';

describe('pulse', () => {
  it('is busiest in the evening and nearly empty at night', () => {
    expect(pulse(17.5, 2).crowd).toBe(1);
    expect(pulse(2, 2).crowd).toBeLessThan(0.07);
    expect(pulse(2, 2).shops).toBe(0);
  });

  it('runs smoothly across midnight', () => {
    expect(pulse(23.999, 2).crowd).toBeCloseTo(pulse(0, 2).crowd, 2);
    expect(pulse(24.5, 2)).toEqual(pulse(0.5, 2));
  });

  it('has the vegetable market only in the morning', () => {
    expect(pulse(7, 2).market).toBe(1);
    expect(pulse(12, 2).market).toBe(0);
  });

  it('keeps pupils at home on Saturday', () => {
    expect(pulse(9.5, 1).pupils).toBe(1);
    expect(pulse(9.5, 6).pupils).toBe(0);
  });
});
