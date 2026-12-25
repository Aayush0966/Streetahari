import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIPS } from './soundClips';
import { CitySound, TREBLE, type Ears } from './sound';

/** Every pitch an oscillator was asked for. */
let pitches: number[] = [];
let gainTargets: number[] = [];
let bursts: { at: number; from: number; length: number | undefined }[] = [];
let clock = 0;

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
  get currentTime() {
    return clock;
  }
  resume = () => Promise.resolve();
  decodeAudioData = () => Promise.resolve({});
  sampleRate = 8000;
  destination = node();
  createGain = () => node({ gain: param(gainTargets) });
  createStereoPanner = () => node();
  createBiquadFilter = () => node();
  createDynamicsCompressor = () => node();
  createBufferSource = () => ({
    ...node({ playbackRate: param() }),
    loop: false,
    start(at: number, from: number, length?: number) {
      if (!this.loop) bursts.push({ at, from, length });
    },
  });
  createConvolver = () => node();
  createOscillator = () => node({ frequency: param(pitches) });
  createBuffer = (_: number, n: number) => ({
    duration: n / this.sampleRate,
    getChannelData: () => new Float32Array(n),
    copyToChannel: () => {},
  });
}

const ears = (more: Partial<Ears>): Ears => ({
  height: 2,
  hour: 7,
  night: 0,
  pulse: { traffic: 0.8, crowd: 0.6 } as Ears['pulse'],
  rain: 0,
  vehicles: [{ id: 1, kind: 'tempo', d: 8, pan: 0, speed: 7, away: -7 }],
  temple: { d: 30, pan: 0 },
  festival: null,
  ...more,
});

describe('the sound of the city', () => {
  beforeEach(() => {
    pitches = [];
    gainTargets = [];
    bursts = [];
    clock = 0;
    vi.stubGlobal('AudioContext', Studio);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('leaves dry streets quiet between events, even at rush hour', () => {
    const sound = new CitySound(false);
    sound.start();
    const street = ears({ height: 1.7, vehicles: [], temple: null, green: 1 });
    gainTargets.length = 0;
    sound.update(0.2, street);
    expect(Math.max(...gainTargets)).toBe(0);

    sound.update(0.2, { ...street, rain: 1 });
    expect(Math.max(...gainTargets)).toBeGreaterThan(0);
    gainTargets.length = 0;
    sound.update(0.2, street);
    expect(Math.max(...gainTargets)).toBe(0);
  });

  /** Listens for a while, with the recordings there. */
  const listen = async (seconds: number, e: Ears) => {
    const sound = new CitySound(false);
    sound.start();
    sound.update(0, e);
    for (let i = 0; i < 9; i++) await Promise.resolve();
    for (; clock < seconds; clock += 0.2) sound.update(0.2, e);
    return sound;
  };
  const within = (from: number, [at, long]: readonly [number, number]) =>
    from >= at - 1e-6 && from < at + long;

  it.each([
    ['the insects of the night', 'night', { hour: 23, night: 1, pulse: { traffic: 0, crowd: 0 } }],
    ['the voices of the bazaar', 'voices', { hour: 13, bazaar: 1 }],
  ] as const)('lets %s come and go, never on and on', async (_, clip, more) => {
    await listen(600, ears({ vehicles: [], temple: null, ...more } as Partial<Ears>));
    const heard = bursts.filter((b) => within(b.from, CLIPS[clip]));
    expect(heard.length).toBeGreaterThan(20);
    let silent = 0;
    heard.forEach((b, i) => {
      expect(b.length).toBeLessThanOrEqual(10);
      const next = heard[i + 1];
      if (next) silent += Math.max(0, next.at - b.at - b.length! / 0.72);
    });
    expect(silent).toBeGreaterThan(30);
  });

  it.each([
    ['at night in the street', { hour: 23, night: 1, pulse: { traffic: 0.05, crowd: 0.02 } }],
    ['at noon from the air', { hour: 12, height: 400 }],
  ])('always has something to hear %s', async (_, more) => {
    await listen(300, ears({ vehicles: [], temple: null, ...more } as Partial<Ears>));
    const times = bursts.map((b) => b.at).sort((a, b) => a - b);
    const waits = times.map((t, i) => t - (times[i - 1] ?? 0));
    expect(Math.max(...waits)).toBeLessThan(25);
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
