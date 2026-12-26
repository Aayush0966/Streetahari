import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLIPS } from './soundClips';
import { CitySound, nearness, type Ears } from './sound';

let gainTargets: number[] = [];
let bursts: { at: number; from: number; length: number | undefined }[] = [];
let loops: { from: number; to: number }[] = [];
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
  suspend = () => ((this.state = 'suspended'), Promise.resolve());
  close = () => Promise.resolve();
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
    loopStart: 0,
    loopEnd: 0,
    start(at: number, from: number, length?: number) {
      if (!this.loop) bursts.push({ at, from, length });
      else if (this.loopEnd) loops.push({ from: this.loopStart, to: this.loopEnd });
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

let page: { hidden: boolean; seen: () => void };
const settled = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

/** Everything that comes and goes in some minutes, by what it is. */
async function listen(minutes: number, e: Ears) {
  const sound = new CitySound(false);
  sound.start();
  sound.update(0, e);
  await settled();
  for (; clock < minutes * 60; clock += 0.2) sound.update(0.2, e);
  const of = (name: string) =>
    bursts.filter((b) =>
      Object.entries(CLIPS).some(
        ([clip, [at, long]]) =>
          clip.startsWith(name) && b.from >= at - 1e-6 && b.from < at + long - 1e-6,
      ),
    );
  return { cars: of('pass'), horns: of('horn'), dogs: of('dog'), all: bursts };
}

describe('the sound of the town', () => {
  beforeEach(() => {
    gainTargets = [];
    bursts = [];
    loops = [];
    clock = 0;
    page = { hidden: false, seen: () => {} };
    vi.stubGlobal('AudioContext', Studio);
    vi.stubGlobal('OfflineAudioContext', Studio);
    vi.stubGlobal('document', {
      get hidden() {
        return page.hidden;
      },
      addEventListener: (_: string, seen: () => void) => (page.seen = seen),
      removeEventListener: () => {},
    });
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is birds, passing vehicles and now and then a horn by day, and no dog', async () => {
    const { cars, horns, dogs, all } = await listen(20, ears({}));
    expect(cars.length + horns.length).toBe(all.length);
    expect(dogs).toHaveLength(0);
    // A few vehicles and a horn or two in a minute.
    expect(cars.length / 20).toBeGreaterThan(1.2);
    expect(cars.length / 20).toBeLessThan(5);
    expect(horns.length / 20).toBeGreaterThan(0.6);
    expect(horns.length / 20).toBeLessThan(3.5);
    // Birds and insects go round for as long as they last.
    const [birds, insects] = [CLIPS.birds, CLIPS.insects].map(([at, long]) => ({
      from: at,
      to: at + long,
    }));
    expect(loops).toEqual([birds, birds, insects, insects]);
  });

  it('is insects by night, sometimes a dog and hardly a horn', async () => {
    const { cars, horns, dogs } = await listen(30, ears({ night: 1, pulse: asleep }));
    // Two or three barks at a time, minutes apart.
    expect(dogs.length).toBeGreaterThan(12);
    expect(dogs.length).toBeLessThan(75);
    expect(horns.length).toBeLessThan(24);
    expect(cars.length).toBeLessThan(45);
  });

  it('is heard from the air too, less the higher one is, up to the clouds', () => {
    const heights = [1.7, 10, 30, 116, 460, 1000, 1400, 9000].map(nearness);
    expect(heights[0]).toBe(1);
    expect(heights[1]).toBe(1);
    expect(nearness(116)).toBeGreaterThan(0.4); // where the city opens
    expect(heights.slice(-2)).toEqual([0, 0]);
    for (let i = 1; i < heights.length; i++)
      expect(heights[i]).toBeLessThanOrEqual(heights[i - 1]!);
  });

  it('stops when nobody looks at the page', async () => {
    const sound = new CitySound(false);
    sound.start();
    sound.update(0, ears({}));
    await settled();
    page.hidden = true;
    page.seen();
    bursts = [];
    for (; clock < 120; clock += 0.2) sound.update(0.2, ears({}));
    expect(bursts).toHaveLength(0);
  });

  it('hisses only while it rains', () => {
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
