import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CitySound, TREBLE, type Ears } from './sound';

/** Every pitch an oscillator was asked for, and every centre frequency a filter was set to. */
let pitches: number[] = [];

const param = (heard?: number[]) => {
  let value = 0;
  const set = (v: number) => {
    value = v;
    heard?.push(v);
  };
  return {
    get value() {
      return value;
    },
    set value(v: number) {
      set(v);
    },
    setValueAtTime: set,
    setTargetAtTime: set,
    exponentialRampToValueAtTime: set,
    linearRampToValueAtTime: set,
  };
};
const node = (more: object = {}) => ({
  connect: (to: unknown) => to,
  disconnect: () => {},
  start: () => {},
  stop: () => {},
  gain: param(),
  pan: param(),
  Q: param(),
  frequency: param(),
  ...more,
});

class Studio {
  state = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = node();
  createGain = () => node();
  createStereoPanner = () => node();
  // Filters count too: PR #28 only watched oscillators, so the insects loop at
  // 2.3 kHz and the rain hiss above 1.7 kHz slipped through unnoticed.
  createBiquadFilter = () => node({ frequency: param(pitches) });
  createDynamicsCompressor = () => node();
  createBufferSource = () => node();
  createOscillator = () => node({ frequency: param(pitches) });
  createBuffer = (_: number, n: number) => ({ getChannelData: () => new Float32Array(n) });
}

const ears = (more: Partial<Ears>): Ears => ({
  height: 2,
  hour: 7,
  night: 0,
  pulse: { traffic: 0.8, crowd: 0.6 } as Ears['pulse'],
  rain: 0,
  vehicle: { d: 8, pan: 0, tempo: true },
  temple: { d: 30, pan: 0 },
  festival: null,
  ...more,
});

describe('the sound of the city', () => {
  beforeEach(() => {
    pitches = [];
    vi.stubGlobal('AudioContext', Studio);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['at first light', {}],
    ['at midday', { hour: 12 }],
    ['at night', { hour: 22, night: 1 }],
    ['at Tihar', { hour: 19, night: 0.9, festival: 'tihar' }],
    ['from high above', { height: 600 }],
  ])('has no high beeps %s', (_, more) => {
    const sound = new CitySound(false);
    sound.start();
    const before = pitches.length;
    for (let i = 0; i < 1200; i++) sound.update(0.1, ears(more));
    expect(pitches.length).toBeGreaterThan(before);
    expect(Math.max(...pitches)).toBeLessThanOrEqual(TREBLE);
  });
});
