import { BikeSound, type BikeVoice } from './bikeSound';
import { Engines, type Passing } from './engines';
import type { Pulse } from './rhythm';
import { CLIPS, loadClips, type Clip } from './soundClips';

/**
 * The city's sound, tied to what is there: the engine of every vehicle that comes by, horns,
 * and recordings of voices in the bazaar, dogs, crows, roosters, cattle and the insects of the
 * night (soundClips.ts). Doves, a cuckoo and the temple bell are made with Web Audio. Nothing
 * runs on without end but rain: each sound comes, passes, and leaves the street to the next.
 * From the air the town is heard faintly from below. Silent until the visitor first touches
 * the page.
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
  /** The nearest vehicles, nearest first. */
  vehicles: readonly Passing[];
  /** Nearest temple. */
  temple: { d: number; pan: number } | null;
  festival: string | null;
  /** How green the place is, 0 bazaar … 1 fields and trees. */
  green?: number;
  /** How close to the bazaar, 0 edge of town … 1 chowk. */
  bazaar?: number;
}

const LOUDNESS = 0.9;
/** Highest note any oscillator here may play (Hz). */
export const TREBLE = 1200;

export class CitySound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private hiss!: GainNode;
  private engines!: Engines;
  private clips: AudioBuffer | null = null;
  private asked = false;
  private noise!: AudioBuffer;
  /** Send to the soft echo of the open air. */
  private space!: GainNode;
  private next = {
    horn: 4,
    bird: 2,
    bell: 9,
    pop: 3,
    insects: 1,
    cuckoo: 7,
    voices: 1,
    dog: 5,
    crow: 4,
    rooster: 3,
    yard: 12,
    cycle: 8,
    chirp: 3,
    thunder: 6,
    highway: 9,
  };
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
      // Suspended before the first touch; iPhones also interrupt it for a call.
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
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
    this.space.connect(echo).connect(this.out);

    // Only rain needs continuous noise. Looping distant traffic and voices sounded like wind.
    const rain = this.filteredNoise('highpass', 1700, 0.3);
    this.hiss = rain.gain;
    rain.src.loop = true;
    rain.src.start(0, Math.random() * seconds);

    this.engines = new Engines(ctx, this.out);
  }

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
    src.connect(filter).connect(gain).connect(this.out);
    return { src, gain };
  }

  private glide(g: GainNode, to: number, seconds: number) {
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

  /** A recording, or a passage of a long one that comes and goes softly. */
  private play(
    clip: Clip,
    { gain = 0.2, pan = 0, rate = 1, wait = 0, dull = 0, far = 0, length = 0, fade = 0.01 },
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
    p.pan.value = Math.max(-1, Math.min(1, pan));
    if (dull) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = dull;
      src.connect(f).connect(g);
    } else src.connect(g);
    g.connect(p).connect(this.out);
    if (far) {
      const send = ctx.createGain();
      send.gain.value = far;
      p.connect(send).connect(this.space);
    }
    src.start(t, from, long);
    src.onended = () => p.disconnect();
  }

  private horn(near: number, pan: number, big: boolean) {
    const taps = Math.random() < 0.55 ? 2 : 1;
    if (!big && this.clips) {
      // Every vehicle's horn has its own pitch.
      const rate = 0.82 + Math.random() * 0.4;
      for (let k = 0; k < taps; k++)
        this.play('horn', { gain: 0.2 * near, pan, rate, wait: k * 0.34, dull: 2600, far: 0.5 });
      return;
    }
    const base = big ? 235 : 390 + Math.random() * 90;
    for (let k = 0; k < taps; k++)
      for (const m of [1, 1.26])
        this.note(base * m, {
          type: 'square',
          gain: 0.05 * near,
          attack: 0.04,
          dull: 900,
          far: true,
          length: (big ? 0.5 : 0.16) + 0.12 * Math.random(),
          pan,
          wait: k * (big ? 0.6 : 0.24),
        });
  }

  /** One dog says something; now and then another answers from further off. */
  private dogs(level: number) {
    const bark = (['dog1', 'dog2', 'dog3', 'dog4', 'dog5'] as const)[
      Math.floor(Math.random() * 5)
    ]!;
    const [pan, rate] = [Math.random() * 1.8 - 0.9, 0.8 + Math.random() * 0.35];
    let wait = 0;
    const say = (far: boolean, n: number) => {
      for (let k = 0; k < n; k++) {
        this.play(bark, {
          gain: level * (far ? 0.4 : 1) * (0.75 + Math.random() * 0.25),
          pan: far ? -pan : pan,
          rate: rate * (far ? 1.16 : 1) * (0.97 + Math.random() * 0.06),
          wait,
          dull: far ? 1200 : 2200,
          far: far ? 1 : 0.6,
        });
        wait += 0.34 + Math.random() * 0.35 + (Math.random() < 0.25 ? 0.7 : 0);
      }
    };
    say(false, 2 + Math.floor(Math.random() * 4));
    if (Math.random() < 0.4) say(true, 2 + Math.floor(Math.random() * 3));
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
      this.note(f * m, { gain: 0.1 * near * g, length: l * 1.3, attack: 0.006, pan, far: true });
  }

  /** A spotted dove, common on Itahari's wires: low, round, three or four coos. */
  private dove(level: number) {
    const pan = Math.random() * 1.6 - 0.8;
    const f = 500 + Math.random() * 90;
    const n = 3 + Math.floor(Math.random() * 2);
    for (let k = 0; k < n; k++)
      this.note(f * (k === 1 ? 1.12 : 1), {
        gain: 0.055 * level,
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
          gain: 0.045 * level,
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
    if (!this.asked) {
      this.asked = true;
      loadClips(ctx).then(
        (clips) => (this.clips = clips),
        () => {}, // the rest of the city still sounds
      );
    }
    // From high up the street is a murmur, and over the hills there is none.
    const near = Math.max(Math.exp(-e.height / 90), 0.8 * Math.exp(-e.height / 900));
    const air = 0.4 + 0.6 * near;
    const dry = 1 - 0.7 * e.rain;
    const aloft = 1 - Math.exp(-e.height / 90);
    this.glide(this.hiss, 0.05 * e.rain * (0.45 + 0.55 * near), 1);
    this.engines.update(e.vehicles, Math.exp(-e.height / 30) * (this.riding ? 0.45 : 1));
    const v = e.vehicles[0];
    const soon = (key: keyof typeof this.next, wait: number, play: () => void) => {
      this.next[key] -= dt;
      if (this.next[key] > 0) return;
      this.next[key] = wait * (0.6 + Math.random() * 0.9);
      play();
    };
    const side = () => Math.random() * 1.6 - 0.8;
    const bazaar = e.bazaar ?? 0.5;
    const green = e.green ?? 0;
    // Passages of a few seconds with a pause after each, so that no sound becomes a drone.
    const people = e.pulse.crowd * (0.25 + 0.75 * bazaar) * dry;
    if (people > 0.05)
      soon('voices', 13, () =>
        this.play('voices', {
          gain: 0.24 * Math.sqrt(people) * near,
          pan: 0.5 * side(),
          rate: 0.94 + Math.random() * 0.1,
          length: 6 + Math.random() * 4,
          fade: 1.8,
          dull: 2400 - 1300 * aloft,
          far: 0.35,
        }),
      );
    if (e.night > 0.3 && e.rain < 0.6)
      soon('insects', 14, () => {
        // Two swarms at once: a single one, always on the same note, would sound like a beep.
        for (const [pan, rate] of [
          [-0.6, 0.78],
          [0.6, 0.97],
        ] as const)
          this.play('night', {
            gain: 0.13 * e.night * dry * (0.55 + 0.45 * green) * near,
            pan,
            rate: rate + Math.random() * 0.06,
            length: 6 + Math.random() * 3,
            fade: 2,
            dull: 2800,
            far: 0.3,
          });
      });
    soon('dog', 14 + 34 * (1 - e.night), () => this.dogs(0.17 * near * dry));
    // A lorry far off on the highway: heard across the whole town at night.
    if (e.night > 0.3) soon('highway', 26, () => this.horn(0.6 * air, side(), true));
    if (e.rain > 0.5)
      soon('thunder', 24, () =>
        this.play('thunder', { gain: 0.3 * air, pan: side(), rate: 0.7, dull: 700, far: 1 }),
      );
    if (e.hour > 4 && e.hour < 8.5)
      soon('rooster', 11, () =>
        this.play(Math.random() < 0.5 ? 'rooster1' : 'rooster2', {
          gain: 0.09 * near * dry,
          pan: side(),
          rate: 0.86 + Math.random() * 0.12,
          dull: 2400,
          far: 0.8,
        }),
      );
    if (e.night < 0.6 && e.rain < 0.5) {
      soon('crow', 13, () => {
        const [pan, rate] = [side(), 0.86 + Math.random() * 0.2];
        for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++)
          this.play('crow', { gain: 0.09 * near, pan, rate, wait: k * 0.72, dull: 2600, far: 0.6 });
      });
      soon('chirp', 11, () =>
        this.play((['birds1', 'birds2', 'birds3'] as const)[Math.floor(Math.random() * 3)]!, {
          gain: 0.045 * (0.4 + 0.6 * green) * near,
          pan: side(),
          rate: 0.7,
          fade: 0.5,
          dull: 3000,
          far: 0.4,
        }),
      );
      soon('yard', 32, () =>
        this.play(Math.random() < 0.6 ? 'hen' : 'cow', {
          gain: 0.09 * near * (0.3 + 0.7 * green),
          pan: side(),
          dull: 2400,
          far: 0.6,
        }),
      );
      if (e.height < 25 && e.pulse.crowd > 0.2)
        soon('cycle', 24, () =>
          this.play('cycle', { gain: 0.05 * near, pan: side(), rate: 0.7, dull: 2600, far: 0.5 }),
        );
    }
    // Horns by day and evening, mostly from the vehicle at hand; at night the town sleeps.
    if (e.pulse.traffic > 0.12)
      soon('horn', 9 / Math.max(0.25, e.pulse.traffic), () => {
        const close = v && v.d < 60 ? 0.3 + 0.7 * Math.exp(-v.d / 22) : 0.25;
        const big = v ? v.kind === 'bus' : Math.random() < 0.2;
        this.horn(close * near, v && v.d < 60 ? v.pan : side(), big);
      });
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
          gain: 0.12 * air,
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
