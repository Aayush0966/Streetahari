import { BikeSound, type BikeVoice } from './bikeSound';
import type { Pulse } from './rhythm';
import { CLIPS, loadClips, type Clip } from './soundClips';

/**
 * The town as it sounds to someone standing in it, and kept low: insects, a dog now and then,
 * a little talk near the bazaar while it is busy (recordings, soundClips.ts), and rain while it
 * rains. Each comes, passes and leaves a silence after it. It belongs to the ground: rising
 * into the sky fades it out, and up there nothing is heard at all. The visitor's own motorbike
 * is the only engine. Silent until the visitor first touches the page.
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
/** The town itself is only just there, far below the visitor's own motorbike. */
const TOWN = 0.42;
/** The street is heard whole up to a first floor, and not at all above the roofs (metres). */
const [ROOF, SKY] = [8, 30];
export const onGround = (height: number) => Math.max(0, Math.min(1, (SKY - height) / (SKY - ROOF)));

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
  private next = { insects: 1.5, dog: 60, voices: 25 };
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

    // Only rain needs continuous noise. Looping distant traffic and voices sounded like wind.
    const rain = this.filteredNoise('highpass', 1700, 0.3);
    this.hiss = rain.gain;
    rain.src.loop = true;
    rain.src.start(0, Math.random() * seconds);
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
    src.connect(filter).connect(gain).connect(this.street);
    return { src, gain };
  }

  private glide(g: GainNode, to: number, seconds: number) {
    g.gain.setTargetAtTime(to, this.ctx!.currentTime, seconds);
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
  private dog(level: number) {
    const barks = ['dog1', 'dog2', 'dog3', 'dog4', 'dog5'] as const;
    const bark = barks[Math.floor(Math.random() * barks.length)]!;
    const [pan, rate] = [Math.random() * 1.6 - 0.8, 0.8 + Math.random() * 0.25];
    let wait = 0;
    for (let k = 0, n = 1 + Math.floor(Math.random() * 3); k < n; k++) {
      const gain = level * (0.75 + Math.random() * 0.25);
      this.play(bark, { gain, pan, rate, wait, dull: 1300, far: 0.9 });
      wait += 0.4 + Math.random() * 0.5;
    }
  }

  update(dt: number, e: Ears) {
    const ctx = this.ctx;
    if (!ctx || this.quiet || ctx.state !== 'running') return;
    if (!this.asked) {
      this.asked = true;
      loadClips(ctx).then(
        (clips) => (this.clips = clips),
        () => {}, // the rain and the motorbike still sound
      );
    }
    const here = onGround(e.height);
    this.glide(this.street, here * TOWN, 0.5);
    this.glide(this.hiss, 0.05 * e.rain, 1);
    if (!here || !this.clips) return;
    const dry = 1 - 0.8 * e.rain;
    const soon = (key: keyof typeof this.next, wait: number, play: () => void) => {
      this.next[key] -= dt;
      if (this.next[key] > 0) return;
      this.next[key] = wait * (0.7 + Math.random() * 0.8);
      play();
    };
    const green = e.green ?? 0;
    // Loud after dark, a trace of it by day, and more where it is green.
    const insects = (0.3 + 0.7 * e.night) * (0.6 + 0.4 * green) * dry;
    soon('insects', 16, () => {
      // Two swarms at once: a single one, always on the same note, would sound like a beep.
      for (const [pan, rate] of [
        [-0.6, 0.78],
        [0.6, 0.97],
      ] as const)
        this.play('night', {
          gain: 0.2 * insects,
          pan,
          rate: rate + Math.random() * 0.06,
          length: 6 + Math.random() * 3,
          fade: 2.4,
          dull: 2800,
          far: 0.3,
        });
    });
    soon('dog', 190 - 70 * e.night, () => this.dog(0.09 * dry));
    // Talk from across the street: dulled until no word or shout stands out of it.
    const people = e.pulse.crowd * (e.bazaar ?? 0.5) * dry;
    if (people > 0.12)
      soon('voices', 100, () =>
        this.play('voices', {
          gain: 0.13 * Math.sqrt(people),
          pan: Math.random() * 0.8 - 0.4,
          rate: 0.92 + Math.random() * 0.08,
          length: 4 + Math.random() * 2,
          fade: 1.8,
          dull: 1000,
          far: 0.35,
        }),
      );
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
