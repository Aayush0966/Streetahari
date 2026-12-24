// Sound: an endless falling tone (a Shepard glide), wind that follows your speed, and key clicks.
import { clamp } from './util.js';

export function createAudio() {
  let ctx = null;
  let out;
  let voices;
  let tone;
  let wind;
  let windFilter;
  let wet;
  let muted = false;
  let glide = 0;
  try {
    muted = localStorage.getItem('keystroke-muted') === '1';
  } catch {
    /* storage can be blocked; sound simply starts on */
  }

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    out = ctx.createGain();
    out.gain.value = 0;
    out.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.4);
    const limit = ctx.createDynamicsCompressor();
    out.connect(limit).connect(ctx.destination);

    const len = ctx.sampleRate * 3.2;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
    }
    const verb = ctx.createConvolver();
    verb.buffer = ir;
    wet = ctx.createGain();
    wet.gain.value = 0.5;
    wet.connect(verb).connect(out);

    tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 500;
    tone.connect(out);
    tone.connect(wet);
    voices = Array.from({ length: 16 }, (_, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 ? 'triangle' : 'sine';
      const g = ctx.createGain();
      g.gain.value = 0;
      osc.connect(g).connect(tone);
      osc.start();
      return { osc, g };
    });

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const n = noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 0.8;
    wind = ctx.createGain();
    wind.gain.value = 0;
    src.connect(windFilter).connect(wind);
    wind.connect(out);
    wind.connect(wet);
    src.start();
    ctx.noise = noise;
  }

  function hit(freq, decay, level, noiseLevel, noiseFreq) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(freq * 1.8, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.03);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g);
    g.connect(out);
    g.connect(wet);
    o.start(t);
    o.stop(t + decay + 0.05);
    const s = ctx.createBufferSource();
    s.buffer = ctx.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = noiseFreq;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(noiseLevel, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    s.connect(f).connect(ng);
    ng.connect(out);
    s.start(t, Math.random());
    s.stop(t + 0.06);
  }

  return {
    start,
    get muted() {
      return muted;
    },
    toggle() {
      muted = !muted;
      start();
      out?.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.08);
      try {
        localStorage.setItem('keystroke-muted', muted ? '1' : '0');
      } catch {
        /* fine: the choice lasts for this visit */
      }
    },
    keyDown: () => hit(95, 0.16, 0.5, 0.55, 2100),
    keyUp: () => hit(170, 0.06, 0.12, 0.22, 3400),
    boom: () => hit(38, 1.9, 0.75, 0.1, 400),
    switchTo: (on) => {
      hit(on ? 523 : 262, on ? 1.4 : 0.7, 0.22, 0.4, 5200);
      if (on) hit(784, 1.8, 0.12, 0.01, 5000);
    },
    /** depth in stages, speed in stages per second (positive is falling) */
    update(dt, depth, speed, diving) {
      if (!ctx) return;
      const t = ctx.currentTime;
      glide -= dt * (0.02 + speed * 0.9);
      const N = 8;
      voices.forEach((v, i) => {
        // two detuned stacks, a fifth apart, wrapping around the bottom of hearing
        const stack = i >= N ? 1 : 0;
        let p = (i % N) + glide + stack * 0.585;
        p = ((p % N) + N) % N;
        const f = 32.7 * 2 ** p;
        const bell = Math.exp(-((p - 2.6) ** 2) / 2.6);
        const wrap = p < 0.05 || p > N - 0.05;
        v.osc.frequency.setTargetAtTime(f * (stack ? 1.003 : 1), t, wrap ? 0.001 : 0.05);
        v.g.gain.setTargetAtTime(
          wrap ? 0 : bell * 0.085 * (diving ? 1 : 0.35),
          t,
          wrap ? 0.005 : 0.12,
        );
      });
      const s = clamp(Math.abs(speed) / 0.9);
      tone.frequency.setTargetAtTime(320 + 260 * Math.sin(depth * 1.9) ** 2 + s * 1500, t, 0.25);
      wind.gain.setTargetAtTime(s * s * 0.3, t, 0.12);
      windFilter.frequency.setTargetAtTime(180 + s * 900, t, 0.15);
    },
  };
}
