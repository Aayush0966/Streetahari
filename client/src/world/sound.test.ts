import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CitySound, TREBLE, type Ears } from './sound';

/** Every pitch an oscillator was asked for. */
let pitches: number[] = [];
let gainTargets: number[] = [];
let bursts: (number | undefined)[] = [];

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
  createGain = () => node({ gain: param(gainTargets) });
  createStereoPanner = () => node();
  createBiquadFilter = () => node();
  createDynamicsCompressor = () => node();
  createBufferSource = () => ({
    ...node(),
    loop: false,
    start(_time: number, _offset: number, duration?: number) {
      if (!this.loop) bursts.push(duration);
    },
  });
  createConvolver = () => node();
  createOscillator = () => node({ frequency: param(pitches) });
  createBuffer = (_: number, n: number) => ({
    duration: n / this.sampleRate,
    getChannelData: () => new Float32Array(n),
  });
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
    gainTargets = [];
    bursts = [];
    vi.stubGlobal('AudioContext', Studio);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leaves dry streets quiet between events, even at rush hour', () => {
    const sound = new CitySound(false);
    sound.start();
    const street = ears({ height: 1.7, vehicle: null, temple: null, green: 1 });
    gainTargets.length = 0;
    sound.update(0.2, street);
    expect(Math.max(...gainTargets)).toBe(0);

    sound.update(0.2, { ...street, rain: 1 });
    expect(Math.max(...gainTargets)).toBeGreaterThan(0);
    gainTargets.length = 0;
    sound.update(0.2, street);
    expect(Math.max(...gainTargets)).toBe(0);
  });

  it('plays night insects in short bursts with gaps', () => {
    const sound = new CitySound(false);
    sound.start();
    const night = ears({ hour: 23, night: 1, vehicle: null, temple: null });
    let last = -Infinity;
    for (let i = 0; i < 150; i++) {
      const before = bursts.length;
      sound.update(0.2, night);
      if (bursts.length > before) {
        expect((i - last) * 0.2).toBeGreaterThan(2);
        last = i;
      }
    }
    expect(bursts.length).toBeGreaterThan(1);
    for (const duration of bursts) {
      expect(duration).toBeGreaterThan(0);
      expect(duration).toBeLessThan(2);
    }
  });

  it.each([
    ['at first light', {}],
    ['at midday', { hour: 12 }],
    ['in the fields', { hour: 8, green: 1 }],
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
