import { mulberry32 } from '../kit/random';

/**
 * The voice of the visitor's motorbike, made on the spot like the rest of the city's sound.
 * The engine is a single cylinder worked out pulse by pulse: every other turn of the crank
 * a charge fires, rings through the exhaust pipe and is answered by the intake and the
 * valves, never twice quite alike. That is done once at five speeds; riding only blends and
 * bends those loops. Round it go the wind, the tyres, the brakes, the gearbox and a horn.
 */
export interface BikeVoice {
  rpm: number;
  /** How hard the engine pulls, 0–1. */
  load: number;
  /** m/s. */
  speed: number;
  skid: number;
  clunk: boolean;
  /** Speed lost against something solid, m/s. */
  hit: number;
  horn: boolean;
  rain: number;
  /** Heard from the saddle, with more wind about the ears. */
  inside: boolean;
}

/** Engine speeds the loops are made at. */
const TURNS = [1400, 2400, 4000, 6300, 9200] as const;
/** The exhaust pipe's own notes: frequency, sharpness, strength. */
const PIPE = [
  [94, 2.2, 0.42],
  [186, 3.2, 0.62],
  [345, 4, 1.05],
  [640, 4.5, 1.5],
  [1180, 4, 1.9],
  [2150, 3, 1.9],
  [3700, 2, 1.2],
] as const;

/** A seamless loop of one cylinder running at `rpm`. */
export function engineLoop(rate: number, rpm: number, seconds = 1.5): Float32Array<ArrayBuffer> {
  const rand = mulberry32(rpm);
  const cycle = 120 / rpm; // a four-stroke fires every second turn
  const cycles = Math.max(10, Math.round(seconds / cycle));
  const n = Math.round(cycles * cycle * rate);
  const push = new Float32Array(n);
  const put = (at: number, length: number, f: (u: number) => number) => {
    const from = Math.round(at * rate);
    const count = Math.max(2, Math.round(length * rate));
    for (let i = 0; i < count; i++) push[(((from + i) % n) + n) % n]! += f(i / count);
  };
  const rough = rpm < 2000 ? 0.2 : 0.09; // idling it hunts a little
  for (let k = 0; k < cycles; k++) {
    const t = (k + (rand() - 0.5) * rough * 0.12) * cycle;
    const strength = 1 + (rand() - 0.5) * 2 * rough;
    const wide = Math.min(0.0075, Math.max(0.0016, cycle * 0.13));
    // The charge: a sharp push, then the gas column springing back.
    put(t, wide, (u) => strength * Math.min(1, u * 9) * (1 - u) ** 1.6);
    put(t + wide, wide * 1.8, (u) => -0.38 * strength * Math.sin(Math.PI * u));
    put(t, wide * 2.6, (u) => strength * 0.5 * (rand() * 2 - 1) * Math.exp(-u * 5));
    // Air sucked in half a cycle later, and the valves tapping in between.
    put(t + cycle * 0.46, wide * 3, (u) => 0.1 * (rand() * 2 - 1) * Math.sin(Math.PI * u));
    for (const at of [0.22, 0.71])
      put(t + cycle * at, 0.0011, (u) => 0.16 * (rand() * 2 - 1) * (1 - u));
  }
  // Ring it through the pipe. Two laps: the second starts as the first ended, so it loops.
  const out = new Float32Array(n);
  for (const [freq, q, gain] of PIPE) {
    const w = (2 * Math.PI * freq) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const [b, a1, a2] = [
      alpha / (1 + alpha),
      (-2 * Math.cos(w)) / (1 + alpha),
      (1 - alpha) / (1 + alpha),
    ];
    let [x1, x2, y1, y2] = [0, 0, 0, 0];
    for (let lap = 0; lap < 2; lap++)
      for (let i = 0; i < n; i++) {
        const x = push[i]!;
        const y = b * (x - x2) - a1 * y1 - a2 * y2;
        [x2, x1, y2, y1] = [x1, x, y1, y];
        if (lap) out[i]! += y * gain * 5;
      }
  }
  let sum = 0;
  let mean = 0;
  for (let i = 0; i < n; i++) {
    out[i] = Math.tanh(1.7 * (out[i]! + 0.15 * push[i]!));
    mean += out[i]! / n;
  }
  for (let i = 0; i < n; i++) sum += (out[i]! -= mean) ** 2;
  const level = 0.2 / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) out[i]! *= level;
  return out;
}

/** How much of each loop is heard at `rpm`; the squares always add up to one. */
export function engineBlend(rpm: number): number[] {
  const at = Math.log(Math.min(TURNS.at(-1)!, Math.max(TURNS[0], rpm)));
  return TURNS.map((_, i) => {
    const [lo, mid, hi] = [TURNS[i - 1], TURNS[i]!, TURNS[i + 1]].map((v) =>
      v ? Math.log(v) : null,
    );
    const u =
      at < mid!
        ? lo == null
          ? 1
          : (at - lo!) / (mid! - lo!)
        : hi == null
          ? 1
          : (hi! - at) / (hi! - mid!);
    return Math.sin((Math.min(1, Math.max(0, u)) * Math.PI) / 2);
  });
}

export class BikeSound {
  private readonly loops: { gain: GainNode; src: AudioBufferSourceNode; turns: number }[] = [];
  private readonly main: GainNode;
  private readonly engine: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly wind: GainNode;
  private readonly gusts: BiquadFilterNode;
  private readonly tyres: GainNode;
  private readonly squeal: GainNode;
  private readonly chain: { gain: GainNode; osc: OscillatorNode };
  private readonly hooter: GainNode;
  private readonly running: AudioScheduledSourceNode[] = [];
  private flare = 0;
  private started = 0;
  private was = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: AudioNode,
    private readonly noise: AudioBuffer,
  ) {
    const gain = (to: AudioNode, value = 0) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(to);
      return g;
    };
    const filter = (type: BiquadFilterType, freq: number, q: number, to: AudioNode) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(to);
      return f;
    };
    const hiss = (to: AudioNode, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(to);
      s.start(0, Math.random() * 2);
      this.running.push(s);
    };
    const tone = (type: OscillatorType, freq: number, to: AudioNode) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.connect(to);
      o.start();
      this.running.push(o);
      return o;
    };
    this.main = gain(out);
    // A street of brick and shutters answers back, a little late and dulled.
    const echo = ctx.createDelay(0.2);
    echo.delayTime.value = 0.071;
    const walls = filter('lowpass', 1500, 0.5, gain(this.main, 0.16));
    echo.connect(walls);

    this.engine = gain(this.main);
    this.engine.connect(echo);
    // Weight in the chest without boom, then what the silencer lets out.
    const body = filter('lowshelf', 130, 0.7, this.engine);
    body.gain.value = -2;
    this.tone = filter('lowpass', 1200, 0.6, body);
    for (const turns of TURNS) {
      const data = engineLoop(ctx.sampleRate, turns);
      const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buffer.copyToChannel(data, 0);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const g = gain(this.tone);
      src.connect(g);
      src.start();
      this.running.push(src);
      this.loops.push({ gain: g, src, turns });
    }

    this.wind = gain(this.main);
    this.gusts = filter('bandpass', 320, 0.5, this.wind);
    hiss(this.gusts);
    hiss(filter('lowpass', 110, 0.8, this.wind), 0.6); // buffeting
    this.tyres = gain(this.main);
    hiss(filter('bandpass', 760, 0.6, this.tyres), 0.8);
    this.squeal = gain(this.main);
    const rubber = filter('bandpass', 1180, 9, this.squeal);
    hiss(rubber);
    tone('sawtooth', 590, filter('bandpass', 1180, 6, gain(this.squeal, 0.12)));
    const links = gain(this.main);
    this.chain = { gain: links, osc: tone('triangle', 200, links) };
    this.hooter = gain(this.main);
    this.hooter.connect(echo);
    const reed = filter('peaking', 1900, 1.2, filter('lowpass', 3600, 0.7, this.hooter));
    reed.gain.value = 7;
    for (const f of [412, 521]) tone('square', f, gain(reed, 0.5));
  }

  /** Press the starter: the motor whirrs, catches, and settles to a tick-over. */
  start() {
    const { ctx } = this;
    const t = ctx.currentTime;
    this.main.gain.setTargetAtTime(1, t, 0.05);
    this.started = t + 0.62;
    this.flare = 1;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(74, t + 0.05);
    o.frequency.linearRampToValueAtTime(118, t + 0.62);
    const chop = ctx.createOscillator();
    chop.type = 'triangle';
    chop.frequency.value = 13;
    const beat = ctx.createGain();
    beat.gain.value = 0.6;
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    chop.connect(depth).connect(beat.gain);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.07);
    g.gain.setValueAtTime(0.09, t + 0.58);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    o.connect(beat).connect(f).connect(g).connect(this.main);
    for (const s of [o, chop]) {
      s.start(t);
      s.stop(t + 0.8);
    }
  }

  /** Switch off and roll away. */
  stop() {
    const t = this.ctx.currentTime;
    this.engine.gain.cancelScheduledValues(t);
    this.engine.gain.setTargetAtTime(0, t, 0.08);
    this.main.gain.setTargetAtTime(0, t + 0.1, 0.15);
    this.hooter.gain.setTargetAtTime(0, t, 0.02);
  }

  /** A thump or knock through the frame. */
  private knock(freq: number, gain: number, length: number) {
    const { ctx } = this;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + length);
    f.Q.value = 2.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    s.connect(f).connect(g).connect(this.main);
    s.start(t, Math.random() * 2, length + 0.05);
    s.onended = () => g.disconnect();
  }

  update(dt: number, v: BikeVoice) {
    const t = this.ctx.currentTime;
    const to = (p: AudioParam, value: number, seconds: number) =>
      p.setTargetAtTime(value, t, seconds);
    const lit = t >= this.started;
    // It races for a moment as it catches.
    if (lit) this.flare = Math.max(0, this.flare - dt * 1.5);
    const rpm = v.rpm + (lit ? Math.sin(this.flare * Math.PI) * 1700 : 0);
    const blend = engineBlend(rpm);
    this.loops.forEach((l, i) => {
      to(l.gain.gain, blend[i]!, 0.02);
      to(l.src.playbackRate, rpm / l.turns, 0.02);
    });
    const revs = Math.min(1, rpm / 9000);
    to(this.engine.gain, lit ? (0.3 + 0.34 * v.load + 0.2 * revs) * (v.inside ? 0.9 : 1) : 0, 0.05);
    // Opening the throttle opens the note; closing it leaves a hollow burble.
    to(this.tone.frequency, 950 + 1300 * revs + v.load * (2100 + 3200 * revs), 0.05);
    const pace = Math.min(1.2, Math.abs(v.speed) / 24);
    // Wind in the ears while riding: halved, it read as heavy air pushing the rider.
    to(this.wind.gain, 0.16 * pace * pace * (v.inside ? 1.1 : 1), 0.2);
    to(this.gusts.frequency, 260 + 360 * pace, 0.3);
    to(this.tyres.gain, 0.07 * pace * (1 + 1.6 * v.rain), 0.15);
    to(this.squeal.gain, 0.55 * v.skid, 0.04);
    to(this.chain.osc.frequency, 60 + Math.abs(v.speed) * 34, 0.05);
    to(this.chain.gain.gain, 0.006 * Math.min(1, Math.abs(v.speed) / 6), 0.1);
    to(this.hooter.gain, v.horn ? 0.17 : 0, v.horn ? 0.006 : 0.025);
    if (v.clunk) this.knock(1100, 0.45, 0.07);
    if (v.hit > 1.2 && t - this.was > 0.25) {
      this.was = t;
      this.knock(620, Math.min(2.2, 0.42 * v.hit), 0.3);
    }
  }

  dispose() {
    for (const s of this.running) s.stop();
    this.main.disconnect();
  }
}
