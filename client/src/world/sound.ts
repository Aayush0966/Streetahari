import { BikeSound, type BikeVoice } from './bikeSound';
import type { Pulse } from './rhythm';

/**
 * The city's sound, made on the spot with Web Audio (no recordings to download): a soft bed
 * of distant traffic and voices, horns and a tempo's putter from the vehicles nearby, doves
 * in the morning, a rustle of insects at night, a temple bell now and then, and rain. Away from
 * the highways it grows calm: water runs in the canals, wind goes through the trees and the
 * paddy, a cuckoo calls over the fields. Notes ring out in a soft open space, so none sounds
 * close to the ear. Kept low, and silent until the visitor first touches the page.
 *
 * No pure tone goes above TREBLE: a bare high note sounds like an alarm, not like a town.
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
  /** Nearest running water. */
  water?: { d: number; pan: number } | null;
  /** How green the place is, 0 bazaar … 1 fields and trees. */
  green?: number;
}

const LOUDNESS = 0.5;
/** Highest note any oscillator here may play (Hz). */
export const TREBLE = 1200;

export class CitySound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private bed!: GainNode;
  private hiss!: GainNode;
  private hum!: GainNode;
  private putter!: { gain: GainNode; pan: StereoPannerNode; osc: OscillatorNode };
  private crickets!: GainNode;
  private rustle!: GainNode;
  private noise!: AudioBuffer;
  private water!: { gain: GainNode; pan: StereoPannerNode };
  private leaves!: GainNode;
  private pass!: { gain: GainNode; pan: StereoPannerNode };
  /** Send to the soft echo of the open air. */
  private space!: GainNode;
  private next = { horn: 6, bird: 2, bell: 9, pop: 3, cuckoo: 7 };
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
    // The top of everything is rounded off a little: easier on the ears for an hour.
    const warm = ctx.createBiquadFilter();
    warm.type = 'highshelf';
    warm.frequency.value = 3200;
    warm.gain.value = -7;
    this.out.connect(warm).connect(limit).connect(ctx.destination);

    const seconds = 4;
    this.noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // An echo without walls: noise that dies away over two seconds, duller as it goes.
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
    this.space.connect(echo).connect(this.out);

    const loop = (
      type: BiquadFilterType,
      freq: number,
      q: number,
      to: AudioNode = this.out,
      /** Slow swell of the pitch of the filter: [per second, Hz]. */
      sway?: [number, number],
    ) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      if (sway) {
        const slow = ctx.createOscillator();
        slow.frequency.value = sway[0];
        const deep = ctx.createGain();
        deep.gain.value = sway[1];
        slow.connect(deep).connect(f.frequency);
        slow.start();
      }
      src.connect(f).connect(g).connect(to);
      src.start(0, Math.random() * seconds);
      return g;
    };
    this.bed = loop('lowpass', 260, 0.4); // engines, far off
    this.hum = loop('bandpass', 520, 0.9); // a street full of voices
    this.hiss = loop('highpass', 1700, 0.3); // rain
    // Insects in the grass: a breath of noise, never a note, that slowly swells and sinks.
    this.crickets = loop('bandpass', 2300, 1.1);
    const swell = ctx.createOscillator();
    swell.frequency.value = 2.6;
    this.rustle = ctx.createGain();
    this.rustle.gain.value = 0;
    swell.connect(this.rustle).connect(this.crickets.gain);
    swell.start();
    // Wind in the leaves, coming and going; water over stones; someone riding past.
    this.leaves = loop('bandpass', 560, 0.5, this.out, [0.09, 260]);
    const side = () => {
      const p = ctx.createStereoPanner();
      p.connect(this.out);
      return p;
    };
    const stream = side();
    this.water = { gain: ctx.createGain(), pan: stream };
    this.water.gain.gain.value = 0;
    this.water.gain.connect(stream);
    loop('lowpass', 480, 0.6, this.water.gain, [0.31, 120]).gain.value = 0.75;
    loop('bandpass', 1050, 1.6, this.water.gain, [0.83, 240]).gain.value = 0.4;
    const past = side();
    this.pass = { gain: loop('bandpass', 300, 0.7, past), pan: past };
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

  /** One soft note through its own envelope; `dull` takes the edge off above that pitch. */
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
      dull = 0,
      far = false,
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
    if (dull) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = dull;
      o.connect(f).connect(g);
    } else o.connect(g);
    g.connect(p).connect(this.out);
    if (far) p.connect(this.space);
    o.start(t);
    o.stop(t + length + 0.05);
    o.onended = () => p.disconnect();
  }

  private horn(near: number, pan: number, big: boolean) {
    const base = big ? 235 : 390 + Math.random() * 90;
    const gain = 0.022 * near;
    const taps = Math.random() < 0.55 ? 2 : 1;
    for (let k = 0; k < taps; k++)
      for (const m of [1, 1.26])
        this.note(base * m, {
          type: 'square',
          gain,
          attack: 0.04,
          dull: 900,
          far: true,
          length: 0.16 + 0.12 * Math.random(),
          pan,
          wait: k * 0.24,
        });
  }

  private bell(near: number, pan: number) {
    // Brass: inharmonic partials that die at their own pace.
    const f = 410 + Math.random() * 15;
    for (const [m, g, l] of [
      [1, 1, 3.2],
      [2.01, 0.55, 2.3],
      [2.76, 0.42, 1.7],
    ] as const)
      // prettier-ignore
      this.note(f * m, { gain: 0.05 * near * g, length: l * 1.3, attack: 0.006, pan, far: true });
  }

  /** A spotted dove, common on Itahari's wires: low, round, three or four coos. */
  private dove(level: number) {
    const pan = Math.random() * 1.6 - 0.8;
    const f = 500 + Math.random() * 90;
    const n = 3 + Math.floor(Math.random() * 2);
    for (let k = 0; k < n; k++)
      this.note(f * (k === 1 ? 1.12 : 1), {
        gain: 0.012 * level,
        attack: 0.09,
        length: k === 1 ? 0.42 : 0.26,
        to: f * 0.94,
        far: true,
        pan,
        wait: k * 0.38,
      });
  }

  /** A cuckoo somewhere over the fields: two falling notes, mostly echo. */
  private cuckoo(level: number) {
    const pan = Math.random() * 1.8 - 0.9;
    const f = 640 + Math.random() * 40;
    for (let k = 0; k < 2 + Math.floor(Math.random() * 2); k++)
      for (const [m, at] of [
        [1, 0],
        [0.8, 0.36],
      ] as const)
        this.note(f * m, {
          gain: 0.008 * level,
          attack: 0.05,
          length: 0.3,
          pan,
          far: true,
          wait: k * 1.5 + at,
        });
  }

  update(dt: number, e: Ears) {
    const ctx = this.ctx;
    if (!ctx || this.quiet || ctx.state !== 'running') return;
    const near = Math.exp(-e.height / 70); // from high up the street is a murmur
    const air = 0.4 + 0.6 * near;
    const green = e.green ?? 0;
    this.glide(this.bed, 0.13 * e.pulse.traffic * air * (1 - 0.6 * green), 1.2);
    this.glide(this.hum, 0.02 * e.pulse.crowd * near * (1 - 0.7 * green), 1.2);
    this.glide(this.leaves, 0.03 * (0.25 + 0.75 * green) * (0.5 + 0.5 * near), 1.5);
    const w = e.water;
    this.glide(this.water.gain, w ? 0.075 * Math.exp(-Math.max(0, w.d - 3) / 16) : 0, 0.8);
    if (w) this.water.pan.pan.setTargetAtTime(w.pan * 0.6, ctx.currentTime, 0.4);
    this.glide(this.hiss, 0.085 * e.rain * (0.45 + 0.55 * near), 1);
    const insects = 0.011 * e.night * (1 - e.rain) * (1 - 0.6 * e.pulse.crowd) * near;
    this.glide(this.crickets, insects);
    this.glide(this.rustle, insects * 0.45);
    const v = e.vehicle;
    const close = v ? Math.exp(-v.d / 9) : 0;
    this.glide(this.putter.gain, v?.tempo ? 0.08 * close : 0, 0.15);
    this.glide(this.pass.gain, 0.05 * close, 0.25);
    if (v) {
      this.pass.pan.pan.setTargetAtTime(v.pan * 0.7, ctx.currentTime, 0.15);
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
      soon('horn', 18 / Math.max(0.25, e.pulse.traffic), () =>
        this.horn(
          (0.25 + 0.75 * Math.exp(-v.d / 22)) * near,
          v.pan,
          !v.tempo && Math.random() < 0.25,
        ),
      );
    const dawn = e.hour > 5 && e.hour < 9 ? 1 : e.hour > 16 && e.hour < 18.3 ? 0.6 : 0.3;
    if (e.night < 0.5 && e.rain < 0.3) {
      soon('bird', 6 / dawn, () => this.dove(dawn * near));
      if (green > 0.35) soon('cuckoo', 15, () => this.cuckoo(green * (0.4 + 0.6 * near)));
    }
    // Bells at the hours of worship, now and then in between.
    const aarti = (e.hour > 5.5 && e.hour < 8) || (e.hour > 17.5 && e.hour < 19.5);
    if (e.temple && e.temple.d < 170 && e.night < 0.95)
      soon('bell', aarti ? 6 : 26, () =>
        this.bell(Math.exp(-e.temple!.d / 60) * (0.5 + 0.5 * near), e.temple!.pan),
      );
    if (e.festival === 'tihar' && e.night > 0.4)
      soon('pop', 4, () => {
        // Crackers a few lanes away: a dull thump.
        const thump = 170 + Math.random() * 90;
        this.note(thump, {
          gain: 0.05 * air,
          length: 0.22,
          to: thump * 0.35,
          pan: Math.random() * 2 - 1,
        });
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
