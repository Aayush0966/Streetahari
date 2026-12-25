import type { VehicleKind } from '../sim/traffic';
import { engineLoop } from './bikeSound';

/** A vehicle near the visitor, as heard. */
export interface Passing {
  id: number;
  kind: VehicleKind;
  /** Metres away. */
  d: number;
  /** −1 left … 1 right. */
  pan: number;
  /** m/s, and how fast it moves away (negative: it is coming). */
  speed: number;
  away: number;
}
/** How many are heard at once: the nearest. */
export const HEARD = 3;

/**
 * Firing rate as the turns of one cylinder, how much the silencer lets through, loudness. A
 * car's four cylinders and a bus's six fire so close together that they hum; a tempo putters.
 */
const ENGINES = {
  bike: [3700, 1500, 0.24],
  tempo: [2300, 1000, 0.27],
  car: [7600, 430, 0.2],
  microbus: [5600, 520, 0.25],
  bus: [4600, 520, 0.36],
} as const satisfies Record<VehicleKind, readonly [number, number, number]>;

interface Voice {
  id: number;
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  /** Its own small difference from others of its kind. */
  own: number;
}

/** The engines of the traffic round the visitor: each comes, passes and is gone. */
export class Engines {
  private readonly voices = new Map<number, Voice>();
  private readonly loops = new Map<VehicleKind, AudioBuffer>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
  ) {}

  update(near: readonly Passing[], level: number) {
    const t = this.ctx.currentTime;
    for (const [id, v] of this.voices)
      if (level < 0.02 || !near.some((p) => p.id === id)) {
        v.gain.gain.setTargetAtTime(0, t, 0.25);
        v.src.stop(t + 1.5);
        this.voices.delete(id);
      }
    if (level < 0.02) return;
    let made = false;
    for (const p of near.slice(0, HEARD)) {
      let v = this.voices.get(p.id);
      if (!v) {
        const loop = this.loops.get(p.kind);
        if (!loop) {
          // Working one out takes a moment: one at a time.
          if (!made) this.make(p.kind);
          made = true;
          continue;
        }
        this.voices.set(p.id, (v = this.voice(p, loop)));
      }
      const pace = Math.min(1, p.speed / 9);
      const loud = ENGINES[p.kind][2] * (0.3 + 0.7 * pace);
      v.gain.gain.setTargetAtTime(loud * level * Math.exp(-Math.max(0, p.d - 4) / 13), t, 0.12);
      v.pan.pan.setTargetAtTime(0.85 * p.pan, t, 0.12);
      // It revs with its speed, and the note falls as it goes by.
      const passing = 343 / (343 + Math.max(-40, Math.min(40, p.away)));
      v.src.playbackRate.setTargetAtTime(v.own * (0.55 + 0.5 * pace) * passing, t, 0.15);
    }
  }

  private make(kind: VehicleKind) {
    const data = engineLoop(this.ctx.sampleRate, ENGINES[kind][0], 1.2);
    const buffer = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
    buffer.copyToChannel(data, 0);
    this.loops.set(kind, buffer);
  }

  private voice({ id, kind }: Passing, loop: AudioBuffer): Voice {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = loop;
    src.loop = true;
    const own = 0.92 + ((id * 0.618) % 1) * 0.18;
    src.playbackRate.value = own;
    const silencer = ctx.createBiquadFilter();
    silencer.type = 'lowpass';
    silencer.frequency.value = ENGINES[kind][1];
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    src.connect(silencer).connect(gain).connect(pan).connect(this.out);
    src.start(0, Math.random());
    src.onended = () => pan.disconnect();
    return { id, src, gain, pan, own };
  }
}
