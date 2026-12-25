import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIPS } from './soundClips';
import { CitySound, onGround, type Ears } from './sound';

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
  createBuffer = (_: number, n: number) => ({
    duration: n / this.sampleRate,
    getChannelData: () => new Float32Array(n),
    copyToChannel: () => {},
  });
}

const ears = (more: Partial<Ears>): Ears => ({
  height: 1.7,
  night: 0,
  pulse: { traffic: 0.8, crowd: 0.7 } as Ears['pulse'],
  rain: 0,
  bazaar: 1,
  ...more,
});
const asleep = { traffic: 0.05, crowd: 0.02 } as Ears['pulse'];

/** Everything heard in some minutes, by what it is. */
async function listen(minutes: number, e: Ears) {
  const sound = new CitySound(false);
  sound.start();
  sound.update(0, e);
  for (let i = 0; i < 9; i++) await Promise.resolve();
  for (; clock < minutes * 60; clock += 0.2) sound.update(0.2, e);
  const of = (name: string) =>
    bursts.filter((b) =>
      Object.entries(CLIPS).some(
        ([clip, [at, long]]) =>
          clip.startsWith(name) && b.from >= at - 1e-6 && b.from < at + long - 1e-6,
      ),
    );
  return { insects: of('night'), dogs: of('dog'), voices: of('voices'), all: bursts };
}

describe('the sound of the town', () => {
  beforeEach(() => {
    gainTargets = [];
    bursts = [];
    clock = 0;
    vi.stubGlobal('AudioContext', Studio);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is only insects, sometimes a dog and sometimes people', async () => {
    const { insects, dogs, voices, all } = await listen(20, ears({}));
    expect(insects.length + dogs.length + voices.length).toBe(all.length);
    expect(insects.length).toBeGreaterThan(60);
    // Barks come one to three at a time, a minute or two apart; talk no more than now and then.
    expect(dogs.length).toBeGreaterThan(5);
    expect(dogs.length).toBeLessThan(65);
    expect(voices.length).toBeGreaterThan(10);
    expect(voices.length).toBeLessThan(40);
    for (const v of voices) expect(v.length).toBeLessThanOrEqual(6);
  });

  it('lets the bazaar sleep at night', async () => {
    const { insects, voices } = await listen(10, ears({ night: 1, pulse: asleep }));
    expect(voices).toHaveLength(0);
    expect(insects.length).toBeGreaterThan(30);
  });

  it('comes and goes, never on and on', async () => {
    const { insects } = await listen(10, ears({ night: 1, green: 1, pulse: asleep }));
    let silent = 0;
    insects.forEach((b, i) => {
      const next = insects[i + 1];
      if (next) silent += Math.max(0, next.at - b.at - b.length! / 0.78);
    });
    expect(silent).toBeGreaterThan(60);
  });

  it('stays on the ground: nothing is heard in the sky', async () => {
    expect(onGround(1.7)).toBe(1);
    expect(onGround(15)).toBeLessThan(1);
    expect(onGround(30)).toBe(0);
    const { all } = await listen(5, ears({ height: 60, night: 1, rain: 1 }));
    expect(all).toHaveLength(0);
  });

  it('has rain as its only steady sound, and only while it rains', () => {
    const sound = new CitySound(false);
    sound.start();
    const after = (e: Ears) => {
      gainTargets.length = 0;
      sound.update(0.2, e);
      return gainTargets.at(-1);
    };
    expect(after(ears({}))).toBe(0);
    expect(after(ears({ rain: 1 }))).toBeGreaterThan(0);
    expect(after(ears({}))).toBe(0);
  });
});
