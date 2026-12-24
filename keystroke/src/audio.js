// Sound: recorded cello, bass, harp and piano. Each layer has its own chord, and the eight bits of
// your letter become an eight-beat rhythm: a note for every 1, a rest for every 0.
import { clamp } from './util.js';

const BASE = new URL('../audio/', import.meta.url);
const PIANO = [45, 51, 57, 63, 69, 75, 81];
const HARP = [62, 69, 76, 83, 89];
const PAD_LENGTH = 18;
const PAD_FADE = 3;
const BEAT = 0.46;

// which notes the letter's rhythm may use in each layer, and on what
const PARTS = [
  { on: 'piano', notes: [62, 66, 69, 76, 78], gain: 0.5 },
  { on: 'harp', notes: [66, 73, 74, 78, 81], gain: 0.42 },
  { on: 'piano', notes: [67, 71, 74, 78, 83], gain: 0.44 },
  { on: 'harp', notes: [64, 67, 71, 74, 79], gain: 0.42 },
  { on: 'piano', notes: [66, 69, 73, 76, 81], gain: 0.42 },
  { on: 'harp', notes: [59, 66, 71, 74, 76], gain: 0.46 },
  { on: 'piano', notes: [67, 69, 73, 74, 79], gain: 0.5 },
  { on: 'piano', notes: [57, 64, 69, 74, 76], gain: 0.46 },
  { on: 'harp', notes: [66, 69, 74, 78, 81], gain: 0.5 },
];

export function createAudio() {
  let ctx = null;
  let master;
  let music;
  let musicTone;
  let notesIn;
  let room;
  let duck;
  let windGain;
  let windTone;
  const sound = {};
  let level = 0.8;
  let bits = [0, 1, 1, 0, 1, 0, 1, 1];
  let stage = 0;
  let pad = null;
  let nextBeat = 0;
  let beat = 0;
  let calm = 1;
  let pulse = 0;
  let lastTick = 0;
  let playMusic = true;
  try {
    const v = parseFloat(localStorage.getItem('keystroke-volume'));
    if (v >= 0 && v <= 1) level = v;
  } catch {
    /* storage can be blocked; sound simply starts on */
  }

  const loudness = () => level ** 1.7 * 0.95;

  async function load(name) {
    try {
      const r = await fetch(new URL(`${name}.mp3`, BASE));
      if (!r.ok) return;
      sound[name] = await ctx.decodeAudioData(await r.arrayBuffer());
    } catch {
      /* one missing sound never stops the page */
    }
  }

  function start() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = loudness();
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -16;
    glue.ratio.value = 3;
    glue.attack.value = 0.012;
    glue.release.value = 0.3;
    master.connect(glue).connect(ctx.destination);

    duck = ctx.createGain();
    musicTone = ctx.createBiquadFilter();
    musicTone.type = 'lowpass';
    musicTone.frequency.value = 9000;
    musicTone.Q.value = 0.4;
    music = ctx.createGain();
    music.gain.value = 0.42;
    music.connect(musicTone).connect(duck).connect(master);

    // a long soft hall for the played notes
    const n = Math.floor(ctx.sampleRate * 3.8);
    const ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let low = 0;
      for (let i = 0; i < n; i++) {
        const k = i / n;
        low += (Math.random() * 2 - 1 - low) * (0.42 * (1 - k) ** 2 + 0.03);
        d[i] = low * (1 - k) ** 2.6 * Math.min(1, i / 900);
      }
    }
    room = ctx.createConvolver();
    room.buffer = ir;
    notesIn = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = 0.5;
    const wet = ctx.createGain();
    wet.gain.value = 0.9;
    notesIn.connect(dry).connect(musicTone);
    notesIn.connect(room).connect(wet).connect(musicTone);

    const first = ['key1', 'key2', 'key3', 'keyup1', 'keyup2', 'launch', 'pad0', 'pad1', 'wind'];
    const rest = ['riser', 'on', 'off', 'tick'];
    for (let i = 1; i <= 7; i++) rest.push(`hit${i}`);
    for (let i = 2; i <= 8; i++) rest.push(`pad${i}`);
    rest.push(...PIANO.map((m) => `piano${m}`), ...HARP.map((m) => `harp${m}`));
    Promise.all(first.map(load)).then(() => {
      if (sound.wind) {
        const s = ctx.createBufferSource();
        s.buffer = sound.wind;
        s.loop = true;
        s.loopStart = 0.1;
        s.loopEnd = sound.wind.duration - 0.1;
        windTone = ctx.createBiquadFilter();
        windTone.type = 'lowpass';
        windTone.frequency.value = 300;
        windGain = ctx.createGain();
        windGain.gain.value = 0;
        s.connect(windTone).connect(windGain).connect(master);
        s.start();
      }
      return Promise.all(rest.map(load));
    });
  }

  function play(name, { gain = 1, rate = 1, pan = 0, at = 0, to = master } = {}) {
    if (!ctx || !sound[name]) return null;
    const s = ctx.createBufferSource();
    s.buffer = sound[name];
    s.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = gain;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(to);
    s.start(at || ctx.currentTime);
    return { s, g };
  }

  function note(kind, midi, gain, at, pan) {
    const set = kind === 'piano' ? PIANO : HARP;
    const m = set.reduce((a, b) => (Math.abs(b - midi) < Math.abs(a - midi) ? b : a));
    play(`${kind}${m}`, { gain, rate: 2 ** ((midi - m) / 12), pan, at, to: notesIn });
  }

  function startPad(i, quick) {
    if (!sound[`pad${i}`]) return;
    if (pad && pad.i !== i) {
      const old = pad;
      old.g.gain.cancelScheduledValues(ctx.currentTime);
      old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.8);
      old.s.stop(ctx.currentTime + 5);
    }
    const v = play(`pad${i}`, { gain: 1, to: music });
    // the file fades itself in and out; skip most of the fade when changing layer
    if (quick) {
      v.s.stop();
      const s = ctx.createBufferSource();
      s.buffer = sound[`pad${i}`];
      s.connect(v.g);
      s.start(ctx.currentTime, 1.4);
      v.s = s;
    }
    pad = { ...v, i, again: ctx.currentTime + PAD_LENGTH - PAD_FADE - (quick ? 1.4 : 0) };
  }

  const any = (...a) => a[Math.floor(Math.random() * a.length)];

  return {
    start,
    get level() {
      return level;
    },
    get pulse() {
      return pulse;
    },
    setLevel(v) {
      level = clamp(v);
      start();
      master?.gain.setTargetAtTime(loudness(), ctx.currentTime, 0.05);
      try {
        localStorage.setItem('keystroke-volume', level.toFixed(2));
      } catch {
        /* fine: the choice lasts for this visit */
      }
    },
    /** the radio on the shelf: music on or off, everything else stays */
    setMusic(on) {
      playMusic = on;
      start();
    },
    setLetter(L) {
      bits = L.bits.slice(-8);
    },
    keyDown: (pan = 0) =>
      play(any('key1', 'key2', 'key3'), { gain: 0.85, rate: 0.95 + Math.random() * 0.1, pan }),
    keyUp: (pan = 0) =>
      play(any('keyup1', 'keyup2'), { gain: 0.3, rate: 0.95 + Math.random() * 0.1, pan }),
    launch: () => play('launch', { gain: 0.95 }),
    hit(i, power = 1) {
      if (!ctx) return;
      play(`hit${i}`, { gain: 0.78 * power });
      const t = ctx.currentTime;
      duck.gain.cancelScheduledValues(t);
      duck.gain.setTargetAtTime(0.35, t, 0.02);
      duck.gain.setTargetAtTime(1, t + 0.35, 0.6);
    },
    riser: (seconds) => play('riser', { gain: 0.4, rate: clamp(2.3 / seconds, 0.75, 1.7) }),
    switchTo: (on) => play(on ? 'on' : 'off', { gain: 0.55 }),
    /** a tiny tuned tap for things under the pointer */
    tick(i = 0, gain = 0.25) {
      if (!ctx || ctx.currentTime - lastTick < 0.05) return;
      lastTick = ctx.currentTime;
      const n = PARTS[stage].notes;
      play('tick', { gain, rate: 2 ** ((n[Math.abs(i) % n.length] - 74) / 12) });
    },
    pluck(i = 0) {
      if (!ctx) return;
      const n = PARTS[stage].notes;
      note('harp', n[Math.abs(i) % n.length], 0.6, 0, 0);
    },
    /** a phone buzzing twice on wood, then a rising chime */
    ring(chime = true) {
      if (!ctx) return;
      const t = ctx.currentTime;
      for (const from of [0, 0.5])
        for (let i = 0; i < 14; i++)
          play('tick', {
            gain: 0.3 * Math.sin(((i + 0.5) / 14) * Math.PI) ** 0.5,
            rate: 0.34,
            at: t + from + i * 0.025,
          });
      if (chime) this.chime(t + 0.95);
    },
    /** three notes going up: something has arrived */
    chime(at = ctx?.currentTime ?? 0) {
      if (!ctx) return;
      const n = PARTS[stage].notes;
      [0, 2, 4].forEach((k, i) =>
        note('harp', n[k % n.length] + (k >= n.length ? 12 : 0), 0.7, at + i * 0.13, i * 0.3 - 0.3),
      );
    },
    /** depth in stages, speed in stages per second (positive is falling) */
    update(dt, depth, speed, diving) {
      pulse *= Math.exp(-dt * 5);
      if (!ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const s = clamp(Math.abs(speed) / 1.1);
      calm += (1 - s - calm) * (1 - Math.exp(-dt * 3));
      const at = clamp(Math.round(depth), 0, 8);
      if (at !== stage || !pad) {
        if (sound[`pad${at}`]) {
          const first = !pad;
          stage = at;
          startPad(at, !first);
        }
      } else if (t > pad.again) startPad(stage, false);
      // falling pulls the music under; arriving opens it up again
      musicTone.frequency.setTargetAtTime(900 + 8600 * calm ** 2, t, 0.15);
      music.gain.setTargetAtTime(playMusic ? (diving ? 0.44 : 0.3) : 0, t, playMusic ? 1 : 0.25);
      notesIn.gain.setTargetAtTime(playMusic ? 1 : 0, t, 0.25);
      if (windGain) {
        windGain.gain.setTargetAtTime(s ** 1.6 * 0.5, t, 0.1);
        windTone.frequency.setTargetAtTime(220 + s * 1500, t, 0.12);
      }
      if (nextBeat < t) nextBeat = t + 0.12;
      while (nextBeat < t + 0.14) {
        const step = beat % 8;
        const bar = Math.floor(beat / 8);
        const part = PARTS[stage];
        if (bits[step] && calm > 0.55 && (diving || bar % 2 === 0)) {
          const k = bits.slice(0, step).reduce((a, b) => a + b, 0);
          const n = part.notes[(k * 2 + bar * 3) % part.notes.length];
          const lift = bar % 4 === 3 && k % 2 ? 12 : 0;
          const soft = step === 0 || k === 0 ? 1 : 0.62 + Math.random() * 0.2;
          note(
            part.on,
            n + lift,
            part.gain * soft * calm,
            nextBeat + Math.random() * 0.012,
            (k % 3) * 0.35 - 0.35,
          );
          pulse = 1;
        }
        beat++;
        nextBeat += BEAT;
      }
    },
  };
}
