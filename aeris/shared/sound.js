// The flight, heard. Everything is synthesised: no samples. The picture calls set() every frame with what the ear should get.
export function createSound(ctx) {
  const N = ctx.sampleRate, G = v => { const g = ctx.createGain(); g.gain.value = v; return g; }, F = (type, f, q = .7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const buf = (sec, fn, ch = 1) => { const b = ctx.createBuffer(ch, N * sec, N); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); fn(d); } return b; };
  const white = d => { for (let i = 0; i < d.length; i++) d[i] = rnd(); };
  const pink = d => { let a = 0, b = 0, c = 0; for (let i = 0; i < d.length; i++) { const w = rnd(); a = .99765 * a + w * .0990460; b = .96300 * b + w * .2965164; c = .57000 * c + w * 1.0526913; d[i] = (a + b + c + w * .1848) * .22; } };
  const brown = d => { let b = 0; for (let i = 0; i < d.length; i++) { b = (b + .02 * rnd()) / 1.02; d[i] = b * 5; } };
  const loop = b => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s; };
  const W = buf(5, white, 2), P = buf(6, pink, 2), B = buf(7, brown, 2);
  const master = G(0), comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = .004; comp.release.value = .22; const trim = G(.62), lim = ctx.createWaveShaper(); lim.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return Math.sign(x) * (a < .6 ? a : .6 + .35 * Math.tanh((a - .6) / .35)); }); lim.oversample = '2x'; // soft knee: nothing ever clips
  const pan = ctx.createStereoPanner(), dry = G(1), wet = G(.32), rev = ctx.createConvolver(); rev.buffer = buf(2.6, d => { for (let i = 0; i < d.length; i++) d[i] = rnd() * Math.exp(-i / N * 2.6) * (i < N * .012 ? i / (N * .012) : 1); }, 2); rev.normalize = true;
  pan.connect(dry).connect(master); pan.connect(wet).connect(rev).connect(master); master.connect(comp).connect(trim).connect(lim).connect(ctx.destination);
  // jet: exhaust roar, tearing crackle, sub-bass, fan whine
  const roarS = loop(P), roarF = F('lowpass', 500, .4), roar = G(0); roarS.connect(roarF).connect(roar).connect(pan);
  const cS = loop(W), cF = F('bandpass', 760, .55), cM = G(0), crackle = G(0), cL = loop(B), cLG = G(2.6); cS.connect(cF).connect(cM).connect(crackle).connect(pan); const lf = F('lowpass', 38); cL.connect(lf).connect(cLG).connect(cM.gain);
  const rS = loop(B), rF = F('lowpass', 130), rumble = G(0); rS.connect(rF).connect(rumble).connect(pan);
  const whineF = F('bandpass', 2400, 2.2), whine = G(0), tones = [1, 1.336, 2.01, .5].map((k, i) => { const o = ctx.createOscillator(); o.type = i === 3 ? 'sawtooth' : 'sawtooth'; o.detune.value = i * 5; const g = G([.30, .20, .16, .10][i]); o.connect(g).connect(whineF); o.start(); return [o, k]; }); whineF.connect(whine).connect(pan);
  // air over the camera, and tyres on wet concrete
  const wS = loop(W), wF = F('bandpass', 600, .6), wind = G(0); wS.connect(wF).connect(wind).connect(master);
  const tS = loop(P), tF = F('bandpass', 260, .5), tyre = G(0); tS.connect(tF).connect(tyre).connect(pan);
  const to = (p, v, w, k = .035) => p.setTargetAtTime(v, w, k);
  const A = {
    ctx, master,
    set(s, w = ctx.currentTime) {
      const d = s.dop ?? 1, l = s.level ?? 0;
      to(roarS.playbackRate, d, w); to(cS.playbackRate, d, w); to(roarF.frequency, 260 + 6200 * l ** 1.25 * d, w); to(roar.gain, l * 1.5, w); to(crackle.gain, l * (s.crackle ?? .8) * 1.5, w); to(rumble.gain, Math.min(1, l * 1.7), w);
      const f = 1150 * d * (s.fan ?? 1); for (const [o, k] of tones) to(o.frequency, f * k, w); to(whineF.frequency, Math.min(9000, f * 1.7), w); to(whine.gain, (s.whine ?? 0) * .30, w);
      to(wind.gain, (s.wind ?? 0) * .22, w, .08); to(wF.frequency, s.windF ?? 600, w, .08); to(tyre.gain, (s.tyre ?? 0) * .9, w, .06); to(pan.pan, Math.max(-1, Math.min(1, s.pan ?? 0)) * .8, w); to(master.gain, s.vol ?? 1, w, s.fadeK ?? .12);
    },
    burst(w = ctx.currentTime) { // the moment it tears out of the cloud and over the camera
      const n = ctx.createBufferSource(); n.buffer = W; const f = F('bandpass', 3600, .5), g = G(0); n.connect(f).connect(g).connect(master); g.connect(rev); f.frequency.setValueAtTime(4200, w); f.frequency.exponentialRampToValueAtTime(240, w + 1.5); g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(.95, w + .09); g.gain.exponentialRampToValueAtTime(.001, w + 1.9); n.start(w, .3); n.stop(w + 2);
      const o = ctx.createOscillator(), h = G(0); o.connect(h).connect(master); o.frequency.setValueAtTime(96, w); o.frequency.exponentialRampToValueAtTime(29, w + 1.1); h.gain.setValueAtTime(0, w); h.gain.linearRampToValueAtTime(.9, w + .05); h.gain.exponentialRampToValueAtTime(.001, w + 1.5); o.start(w); o.stop(w + 1.6);
    },
    whoosh(w = ctx.currentTime, v = .35) { const n = ctx.createBufferSource(); n.buffer = W; const f = F('bandpass', 900, .8), g = G(0); n.connect(f).connect(g).connect(master); f.frequency.setValueAtTime(500, w); f.frequency.exponentialRampToValueAtTime(1900, w + .16); f.frequency.exponentialRampToValueAtTime(300, w + .6); g.gain.setValueAtTime(0, w); g.gain.linearRampToValueAtTime(v, w + .15); g.gain.exponentialRampToValueAtTime(.001, w + .7); n.start(w, 1.1); n.stop(w + .75); },
    touch(w = ctx.currentTime) { // two chirps, then the weight arriving
      for (const [t, p, v] of [[0, 1, .55], [.11, 1.13, .42]]) { const n = ctx.createBufferSource(); n.buffer = W; const f = F('bandpass', 1750 * p, 7), g = G(0); n.connect(f).connect(g).connect(master); g.connect(rev); f.frequency.setValueAtTime(2300 * p, w + t); f.frequency.exponentialRampToValueAtTime(980 * p, w + t + .24); g.gain.setValueAtTime(0, w + t); g.gain.linearRampToValueAtTime(v * 2.4, w + t + .012); g.gain.exponentialRampToValueAtTime(.001, w + t + .30); n.start(w + t, .7); n.stop(w + t + .35); }
      const o = ctx.createOscillator(), h = G(0); o.connect(h).connect(master); o.frequency.setValueAtTime(72, w + .03); o.frequency.exponentialRampToValueAtTime(34, w + .4); h.gain.setValueAtTime(0, w); h.gain.linearRampToValueAtTime(.85, w + .05); h.gain.exponentialRampToValueAtTime(.001, w + .6); o.start(w); o.stop(w + .7);
    }
  };
  return A;
}
