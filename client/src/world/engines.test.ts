import { describe, expect, it } from 'vitest';
import { Engines, HEARD, type Passing } from './engines';

const make = () => {
  const gains: { target: number }[] = [];
  const rates: { target: number }[] = [];
  let stopped = 0;
  const param = (keep?: { target: number }[]) => {
    const p = { value: 0, target: 0, setTargetAtTime: (v: number) => void (p.target = v) };
    keep?.push(p);
    return p;
  };
  const node = (more: object) => ({ connect: (to: unknown) => to, disconnect: () => {}, ...more });
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    createBuffer: () => ({ copyToChannel: () => {} }),
    createGain: () => node({ gain: param(gains) }),
    createStereoPanner: () => node({ pan: param() }),
    createBiquadFilter: () => node({ frequency: param() }),
    createBufferSource: () =>
      node({ playbackRate: param(rates), start: () => {}, stop: () => void stopped++ }),
  };
  const engines = new Engines(ctx as unknown as BaseAudioContext, node({}) as unknown as AudioNode);
  return { engines, gains, rates, stopped: () => stopped };
};
const car = (more: Partial<Passing>): Passing => ({
  id: 1,
  kind: 'car',
  d: 30,
  pan: 0,
  speed: 10,
  away: -10,
  ...more,
});

describe('the engines of the traffic', () => {
  it('grow as a car comes, fall in pitch as it passes, and end when it is gone', () => {
    const { engines, gains, rates, stopped } = make();
    engines.update([car({})], 1); // works out how a car sounds
    engines.update([car({})], 1);
    const [far, coming] = [gains[0]!.target, rates[0]!.target];
    engines.update([car({ d: 5 })], 1);
    expect(gains[0]!.target).toBeGreaterThan(4 * far);
    engines.update([car({ d: 30, away: 10 })], 1);
    expect(rates[0]!.target).toBeLessThan(coming);
    engines.update([], 1);
    expect(gains[0]!.target).toBe(0);
    expect(stopped()).toBe(1);
  });

  it('are only those of the nearest few', () => {
    const { engines, gains } = make();
    const near = Array.from({ length: 9 }, (_, id) => car({ id }));
    for (let i = 0; i < 5; i++) engines.update(near, 1);
    expect(gains.length).toBe(HEARD);
  });
});
