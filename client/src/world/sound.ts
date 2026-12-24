import { BikeSound, type BikeVoice } from './bikeSound';
import type { Pulse } from './rhythm';

/**
 * The city's sound, made on the spot with Web Audio (no recordings to download): a soft bed
 * of distant traffic and voices, horns and a tempo's putter from the vehicles nearby, birds
 * in the morning, crickets at night, a temple bell now and then, and rain. Kept low, and
 * silent until the visitor first touches the page.
 */
export interface Ears {
  /** Metres above the ground. */
  height: number;
  hour: number;
  night: number;
  pulse: Pulse;
  rain: number;
  /** Nearest vehicle: distance and side (−1 left … 1 right), and whether it is a tempo. */
  vehicle: { d: number; pan: number; tempo: boolean } | null;
  /** Nearest temple. */
  temple: { d: number; pan: number } | null;
  festival: string | null;
}

const LOUDNESS = 0.5;

export class CitySound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private bed!: GainNode;
  private hiss!: GainNode;
  private hum!: GainNode;
  private putter!: { gain: GainNode; pan: StereoPannerNode; osc: OscillatorNode };
  private crickets!: GainNode;
  private noise!: AudioBuffer;
  private next = { horn: 4, bird: 2, bell: 9, pop: 3 };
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
    if (this.ctx) this.out.gain.setTargetAtTime(on ? 0 : LOUDNESS, this.ctx.currentTime, 0.15);
  }

  /** Browsers only allow sound after a touch, click or key. */
  start() {
    if (this.quiet) return;
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    const ctx = (this.ctx = new AudioContext());
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(LOUDNESS, ctx.currentTime, 1.4);
    const limit = ctx.createDynamicsCompressor();
    this.out.connect(limit).connect(ctx.destination);

    const seconds = 4;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(this.out);
      src.start(0, Math.random() * seconds);
      return g;
    };
    this.bed = loop('lowpass', 260, 0.4); // engines, far off
    this.hum = loop('bandpass', 520, 0.9); // a street full of voices
    this.hiss = loop('highpass', 1700, 0.3); // rain
    // Crickets: a high tone chopped fast.
    this.crickets = ctx.createGain();
    this.crickets.gain.value = 0;
    const tone = ctx.createOscillator();
    tone.frequency.value = 4300;
    const chop = ctx.createOscillator();
    chop.type = 'square';
    chop.frequency.value = 17;
    const chopped = ctx.createGain();
    chopped.gain.value = 0.5;
    const depth = ctx.createGain();
    depth.gain.value = 0.5;
    chop.connect(depth).connect(chopped.gain);
    tone.connect(chopped).connect(this.crickets).connect(this.out);
    tone.start();
    chop.start();
    // The tempo's two-stroke putter.
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 31;
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 340;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    osc.connect(body).connect(gain).connect(pan).connect(this.out);
    osc.start();
    this.putter = { gain, pan, osc };
  }

  private glide(g: GainNode, to: number, seconds = 0.6) {
    g.gain.setTargetAtTime(to, this.ctx!.currentTime, seconds);
  }

  /** One soft note through its own envelope. */
  private note(
    freq: number,
    {
      type = 'sine' as OscillatorType,
      gain = 0.1,
      attack = 0.01,
      length = 0.3,
      pan = 0,
      to = freq,
      wait = 0,
    },
  ) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + wait;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    o.connect(g).connect(p).connect(this.out);
    o.start(t);
    o.stop(t + length + 0.05);
    o.onended = () => p.disconnect();
  }

  private horn(near: number, pan: number, big: boolean) {
    const base = big ? 235 : 390 + Math.random() * 90;
    const gain = 0.035 * near;
    const taps = Math.random() < 0.55 ? 2 : 1;
    for (let k = 0; k < taps; k++)
      for (const m of [1, 1.26])
        this.note(base * m, {
          type: 'square',
          gain,
          length: 0.16 + 0.12 * Math.random(),
          pan,
          wait: k * 0.24,
        });
  }

  private bell(near: number, pan: number) {
    // Brass: inharmonic partials that die at their own pace.
    const f = 590 + Math.random() * 25;
    for (const [m, g, l] of [
      [1, 1, 3.2],
      [2.01, 0.55, 2.3],
      [2.76, 0.42, 1.7],
      [5.4, 0.2, 0.8],
    ] as const)
      // prettier-ignore
      this.note(f * m, { gain: 0.05 * near * g, length: l, attack: 0.004, pan });
  }

  private bird(level: number) {
    const pan = Math.random() * 1.6 - 0.8;
    const f = 2300 + Math.random() * 1700;
    const n = 2 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++)
      this.note(f * (1 + 0.1 * Math.random()), {
        gain: 0.014 * level,
        length: 0.09 + Math.random() * 0.07,
        to: f * (0.75 + Math.random() * 0.55),
        pan,
        wait: k * (0.12 + Math.random() * 0.05),
      });
  }

  update(dt: number, e: Ears) {
    const ctx = this.ctx;
    if (!ctx || this.quiet || ctx.state !== 'running') return;
    const near = Math.exp(-e.height / 70); // from high up the street is a murmur
    const air = 0.4 + 0.6 * near;
    this.glide(this.bed, 0.16 * e.pulse.traffic * air);
    this.glide(this.hum, 0.02 * e.pulse.crowd * near);
    this.glide(this.hiss, 0.085 * e.rain * (0.45 + 0.55 * near), 1);
    this.glide(this.crickets, 0.0045 * e.night * (1 - e.rain) * (1 - 0.6 * e.pulse.crowd));
    const v = e.vehicle;
    const close = v ? Math.exp(-v.d / 9) : 0;
    this.glide(this.putter.gain, v?.tempo ? 0.11 * close : 0, 0.15);
    if (v) {
      this.putter.pan.pan.setTargetAtTime(v.pan * 0.8, ctx.currentTime, 0.1);
      this.putter.osc.frequency.setTargetAtTime(27 + 7 * close, ctx.currentTime, 0.3);
    }
    const soon = (key: keyof typeof this.next, wait: number, play: () => void) => {
      this.next[key] -= dt;
      if (this.next[key] > 0) return;
      this.next[key] = wait * (0.6 + Math.random() * 0.9);
      play();
    };
    if (v && v.d < 60)
      soon('horn', 9 / Math.max(0.25, e.pulse.traffic), () =>
        this.horn(
          0.25 + 0.75 * Math.exp(-v.d / 22) * near,
          v.pan,
          !v.tempo && Math.random() < 0.25,
        ),
      );
    const dawn = e.hour > 5 && e.hour < 9 ? 1 : e.hour > 16 && e.hour < 18.3 ? 0.6 : 0.3;
    if (e.night < 0.5 && e.rain < 0.3)
      soon('bird', 5 / dawn, () => this.bird(dawn * (0.4 + 0.6 * air)));
    // Bells at the hours of worship, now and then in between.
    const aarti = (e.hour > 5.5 && e.hour < 8) || (e.hour > 17.5 && e.hour < 19.5);
    if (e.temple && e.temple.d < 170 && e.night < 0.95)
      soon('bell', aarti ? 6 : 26, () =>
        this.bell(Math.exp(-e.temple!.d / 60) * (0.5 + 0.5 * near), e.temple!.pan),
      );
    if (e.festival === 'tihar' && e.night > 0.4)
      soon('pop', 4, () => {
        const ring = 700 + Math.random() * 500;
        this.note(ring, { gain: 0.006, length: 0.5, to: ring * 1.8, pan: Math.random() * 2 - 1 });
      });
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
    this.bike?.dispose();
    void this.ctx?.close();
    this.ctx = null;
  }
}
