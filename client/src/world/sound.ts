import { BikeSound, type BikeVoice } from './bikeSound';
import type { Pulse } from './rhythm';
import { CLIPS, loadClips, type Clip } from './soundClips';

/**
 * Itahari as one likes to hear it: by day birds, a vehicle that drifts past and now and then a
 * horn some streets away; after dark crickets, a dog every few minutes and hardly a horn. All of
 * it is real (soundClips.ts), soft, and never a crowd or a drone. It is fullest in the street and
 * thins out with height, up to the clouds, so that there is something to hear from the air too.
 * Rain is heard while it rains. Silent until the visitor first touches the page.
 */
export interface Ears {
  /** Metres above the ground. */
  height: number;
  night: number;
  pulse: Pulse;
  rain: number;
  /** How green the place is, 0 bazaar … 1 fields and trees. */
  green?: number;
  /** How close to the bazaar, 0 edge of town … 1 chowk. */
  bazaar?: number;
}

const LOUDNESS = 0.6;
/** Just loud enough to be noticed on a phone: about -28 LUFS in the street, -34 where one lands. */
const TOWN = 1.6;
/** Heard whole from up to a first floor, and not at all from the clouds (metres). */
const [ROOF, CLOUDS] = [10, 1400];
/** Each time as far away takes as much off it, as it does to the ear. */
export const nearness = (height: number) =>
  Math.max(0, Math.min(1, Math.log(CLOUDS / Math.max(1, height)) / Math.log(CLOUDS / ROOF)));

type Bed = 'birds' | 'insects';

export class CitySound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  /** Everything of the town goes through here, so that all of it stays behind on the ground. */
  private street!: GainNode;
  private hiss!: GainNode;
  private clips: AudioBuffer | null = null;
  private asked = false;
  private noise!: AudioBuffer;
  /** Send to the soft echo of the open air. */
  private space!: GainNode;
  /** Seconds until each is heard again. */
  private next = { pass: 2, horn: 14, dog: 25 };
  /** What goes on all the time, one loop each, turned up and down with the hour. */
  private beds: Record<Bed, GainNode> | null = null;
  private quiet: boolean;
  private bike: BikeSound | null = null;
  private riding = false;

  constructor(muted: boolean) {
    this.quiet = muted;
  }

  get muted() {
    return this.quiet;
  }

  mute(on: boolean) {
    this.quiet = on;
    if (!on) this.start();
    if (this.ctx)
      this.out.gain.setTargetAtTime(on ? 0 : LOUDNESS, this.ctx.currentTime, on ? 0.15 : 0.8);
  }

  /** Browsers only allow sound after a touch, click or key. */
  start() {
    if (this.quiet || document.hidden) return;
    if (this.ctx) {
      // Suspended before the first touch; iPhones also interrupt it for a call.
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    document.addEventListener('visibilitychange', this.look);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(LOUDNESS, ctx.currentTime, 1.4);
    const limit = ctx.createDynamicsCompressor();
    // The top of everything is rounded off a little: easier on the ears for an hour.
    const warm = ctx.createBiquadFilter();
    warm.type = 'highshelf';
    warm.frequency.value = 3200;
    warm.gain.value = -7;
    this.out.connect(warm).connect(limit).connect(ctx.destination);

    this.street = ctx.createGain();
    this.street.gain.value = 0;
    this.street.connect(this.out);

    const seconds = 4;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // An echo without walls: it only sounds after a note, and dies away over two seconds.
    const tail = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.2), ctx.sampleRate);
    for (const side of [0, 1]) {
      const d = tail.getChannelData(side);
      let soft = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        soft += (Math.random() * 2 - 1 - soft) * (0.35 - 0.28 * t);
        d[i] = soft * (1 - t) ** 3;
      }
    }
    const echo = ctx.createConvolver();
    echo.buffer = tail;
    this.space = ctx.createGain();
    this.space.gain.value = 0.55;
    this.space.connect(echo).connect(this.street);

    // Only rain is made of noise. Distant traffic made of it sounded like wind.
    const rain = this.filteredNoise('highpass', 1700, 0.3);
    this.hiss = rain.gain;
    rain.src.loop = true;
    rain.src.start(0, Math.random() * seconds);
  }

  /** The city does not go on in a tab nobody looks at. */
  private look = () => {
    if (document.hidden) void this.ctx?.suspend().catch(() => {});
    else this.start();
  };

  private filteredNoise(type: BiquadFilterType, freq: number, q: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.street);
    return { src, gain };
  }

  private glide(g: GainNode, to: number, seconds: number) {
    g.gain.setTargetAtTime(to, this.ctx!.currentTime, seconds);
  }

  /** One recording heard twice, half a round apart: it fills the air and hides that it repeats. */
  private bed(clip: Bed) {
    const ctx = this.ctx!;
    const [at, long] = CLIPS[clip];
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.street);
    for (const [pan, rate, from] of [
      [-0.55, 1, 0],
      [0.55, 0.94, 0.5],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = this.clips;
      src.loop = true;
      src.loopStart = at;
      src.loopEnd = at + long;
      src.playbackRate.value = rate;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      src.connect(p).connect(gain);
      src.start(0, at + long * ((from + Math.random() * 0.4) % 1));
    }
    return gain;
  }

  /** A recording, or a passage of a long one that comes and goes softly, and may drift from `pan` to a side. */
  private play(
    clip: Clip,
    { gain = 0.2, pan = 0, drift = 0, rate = 1, wait = 0, dull = 0, far = 0, length = 0, fade = 0.01 }, // prettier-ignore
  ) {
    const ctx = this.ctx!;
    if (!this.clips) return;
    const [at, whole] = CLIPS[clip];
    const long = Math.min(length || whole, whole);
    const from = at + Math.random() * (whole - long);
    const t = ctx.currentTime + wait;
    const lasts = long / rate;
    const src = ctx.createBufferSource();
    src.buffer = this.clips;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + fade);
    g.gain.setValueAtTime(gain, t + lasts - fade);
    g.gain.linearRampToValueAtTime(0, t + lasts);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(pan, t);
    p.pan.linearRampToValueAtTime(pan + drift, t + lasts);
    if (dull) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = dull;
      src.connect(f).connect(g);
    } else src.connect(g);
    g.connect(p).connect(this.street);
    if (far) {
      const send = ctx.createGain();
      send.gain.value = far;
      p.connect(send).connect(this.space);
    }
    src.start(t, from, long);
    src.onended = () => p.disconnect();
  }

  /** One dog, a street or two away: a few barks and it is content. */
  private dog() {
    const bark = (['dog1', 'dog2', 'dog3'] as const)[Math.floor(Math.random() * 3)]!;
    const [pan, rate] = [Math.random() * 1.4 - 0.7, 0.78 + Math.random() * 0.2];
    let wait = 0;
    for (let k = 0, n = 2 + Math.floor(Math.random() * 2); k < n; k++) {
      this.play(bark, { gain: 0.1 + Math.random() * 0.04, pan, rate, wait, dull: 1100, far: 1 });
      wait += 0.45 + Math.random() * 0.6;
    }
  }

  /** Someone lets a corner know they are coming: a tap or two, some streets away. */
  private horn() {
    const [clip, low] =
      Math.random() < 0.6 ? (['horn1', 0.82] as const) : (['horn2', 0.7] as const);
    const [pan, rate] = [Math.random() * 1.6 - 0.8, low + Math.random() * 0.14];
    const gain = 0.07 + Math.random() * 0.05;
    this.play(clip, { gain, pan, rate, dull: 1300, far: 1 });
    if (Math.random() < 0.5)
      this.play(clip, { gain: gain * 0.8, pan, rate, wait: 0.5 / rate, dull: 1300, far: 1 });
  }

  /** A vehicle comes from one side and is gone on the other. */
  private pass(traffic: number) {
    const side = Math.random() < 0.5 ? -0.8 : 0.8;
    this.play(Math.random() < 0.5 ? 'pass1' : 'pass2', {
      gain: (0.12 + 0.16 * traffic) * (0.7 + Math.random() * 0.3),
      pan: side,
      drift: -2 * side,
      rate: 0.9 + Math.random() * 0.2,
      length: 9 + Math.random() * 4,
      fade: 4,
      dull: 1400 + Math.random() * 800,
      far: 0.25,
    });
  }

  update(dt: number, e: Ears) {
    const ctx = this.ctx;
    if (!ctx || this.quiet || ctx.state !== 'running') return;
    if (!this.asked) {
      this.asked = true;
      loadClips().then(
        (clips) => (this.clips = clips),
        () => {}, // the rain and the motorbike still sound
      );
    }
    const near = nearness(e.height);
    this.glide(this.street, near * TOWN, 0.5);
    this.glide(this.hiss, 0.022 * e.rain, 1);
    if (!this.clips) return;
    this.beds ??= { birds: this.bed('birds'), insects: this.bed('insects') };
    const { night, green = 0, bazaar = 0.5 } = e;
    const traffic = e.pulse.traffic * (0.6 + 0.4 * bazaar);
    // Both keep still in the rain. Birds are for the early hours, before the streets are busy.
    const dry = 1 - 0.85 * e.rain;
    const calm = 1 - 0.35 * e.pulse.traffic;
    // Neither is ever quite as loud as a moment ago.
    const breath = 0.85 + 0.15 * Math.sin(ctx.currentTime / 7);
    this.glide(this.beds.birds, 0.62 * breath * (1 - night) * calm * (0.8 + 0.2 * green) * dry, 2);
    this.glide(this.beds.insects, 0.5 * breath * night * (0.8 + 0.2 * green) * dry, 2);
    if (!near) return;
    const soon = (key: keyof typeof this.next, wait: number, play: () => void) => {
      this.next[key] -= dt;
      if (this.next[key] > 0) return;
      this.next[key] = wait * (0.7 + Math.random() * 0.8);
      play();
    };
    soon('pass', 17 / (0.15 + traffic), () => this.pass(traffic));
    soon('horn', 38 / (0.12 + traffic), () => this.horn());
    if (night > 0.5) soon('dog', 130, () => this.dog());
  }

  /** The visitor's motorbike, every frame while they ride; null when they get off. */
  ride(dt: number, voice: BikeVoice | null) {
    const ctx = this.ctx;
    if (!voice) {
      if (this.riding) this.bike?.stop();
      this.riding = false;
      return;
    }
    if (!ctx || this.quiet || ctx.state !== 'running') return;
    this.bike ??= new BikeSound(ctx, this.out, this.noise);
    if (!this.riding) this.bike.start();
    this.riding = true;
    this.bike.update(dt, voice);
  }

  dispose() {
    document.removeEventListener('visibilitychange', this.look);
    this.bike?.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }
}
