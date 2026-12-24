// AERIS. T is film time in seconds: it runs by itself from cloud to touchdown. u is scroll, in screens, and only starts to matter once the aircraft is down.
import { THREE, createStage, atmo, makeSky, makeEnv, loader, loadAircraft, makeAircraft, loadTerrain, makeTerrain, loadClouds, makeClouds, track, pointer, smooth, clamp, lerp, rng, reduced, small, GROUND } from './shared/stage.js';
import { loadAirport, makeAirport, makeFleet, makeMirror, makeGlow } from './shared/airport.js';
import { createSound } from './shared/sound.js';
const $ = s => document.querySelector(s), V3 = THREE.Vector3, shot = location.search.includes('shot'), D2R = Math.PI / 180, body = document.body;
const RIDGE = '0,89 10,84 20,76 40,73 60,83 80,91 100,89 130,92 150,85 170,88 190,90 210,89 220,86 230,76 240,71 250,63 260,66 280,78 300,85 320,91 340,100 360,97 380,96 400,100 440,98 460,93 470,88 480,91 500,84 520,79 540,68 560,61 570,54 580,47 590,40 600,34 610,31 630,31 650,25 670,20 690,17 710,18 740,20 760,23 770,19 780,15 790,10 800,8 810,11 820,14 830,18 850,25 870,34 890,30 900,25 920,15 930,9 940,8 950,17 960,24 970,29 980,26 990,21 1010,29 1030,36 1050,45 1070,52 1090,56 1110,64 1140,61 1160,61 1180,74 1200,83 1220,93 1230,97 1250,88 1270,86 1280,75 1300,59 1320,53 1340,36 1370,31 1390,29';
const lp = document.querySelectorAll('#load path'); lp.forEach(e => e.setAttribute('d', 'M' + RIDGE.replace(/ /g, 'L'))); const len = lp[1].getTotalLength(); lp[1].style.strokeDasharray = len; lp[1].style.strokeDashoffset = len;
history.scrollRestoration = 'manual'; scrollTo(0, 0);

const S = createStage($('#c'), { bloom: .5 }), R = S.renderer, mouse = pointer(), r = rng(11);
const L = loader(f => { lp[1].style.strokeDashoffset = len * (1 - f); $('#pc').textContent = Math.round(f * 100) + '%'; });
const cam = new THREE.PerspectiveCamera(35, 1, .4, 6000), fcam = new THREE.PerspectiveCamera(35, 1, 60, 160000), solo = new THREE.PerspectiveCamera(); S.cams.push(cam, fcam); S.resize();

// ------------------------------------------------------------------ the numbers of the flight
const V = 230, TB = 2.9, CUT = 13, TD = 21.5, END = 32, ZT = 800; // cruise m/s, moment it passes the camera, change of world, touchdown, standstill, touchdown point
const Sa = t => V * (t - TB); // how far the aircraft has flown, relative to where the camera waits
const lag = t => { const s = t - TB - .35; if (s < 0) return Sa(t); return 58 + (22 + 265 * s) * Math.exp(-1.6 * s); }; // the camera is overtaken, then catches up
const flare = d => -GROUND + .085 * (Math.hypot(d, 120) - 120);
function landing(t, { t0 = CUT - .1, td = TD, zt = ZT, v0 = 240, v1 = 125, stop = END - TD } = {}) { // z, height and speed along the runway
  if (t < td) { const n = td - t, a = (v0 - v1) / (td - t0), d = v1 * n + a * n * n / 2; return { z: zt + d, y: flare(d), v: v1 + a * n, down: false }; }
  const s = Math.min(1, (t - td) / stop); return { z: zt - v1 * stop / 2.2 * (1 - (1 - s) ** 2.2), y: -GROUND, v: v1 * (1 - s) ** 1.2, down: true };
}

// ------------------------------------------------------------------ above the Khumbu at dawn
const A = atmo(); A.sunDir.value.set(.80, .175, .40).normalize(); A.sunCol.value.set(4.6, 2.55, 1.35); A.zenith.value.set('#0a2f5a'); A.horizon.value.set('#f2a673'); A.haze.value.set('#6a9ac4'); A.skyF.value = 8; A.hazeD.value = 1 / 52000; A.amb.value.set(.20, .30, .50); A.seaY.value = -2650; A.seaH.value = 520; A.seaCol.value.set(.44, .47, .58);
const Ab = { ...A, sunCol: { value: new THREE.Color(5.4, 3.9, 2.9) }, amb: { value: new THREE.Color(.62, .72, .90) } }; // light inside the cloud bank: brighter and whiter
const far = new THREE.Scene(), near = new THREE.Scene(), POS = [8000, 6940, -13000];
far.add(makeSky(A)); const env = makeEnv(R, A, { ground: '#8f9ab0', boost: .9 });
const sun = new THREE.DirectionalLight('#ffc48e', 4.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .035; sun.shadow.bias = -.0004; Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 180 }); near.add(sun, sun.target); sun.position.copy(A.sunDir.value).multiplyScalar(90);
const [TH, cl, acd, TK, TL, D] = await Promise.all([loadTerrain(L, 'himal'), loadClouds(L), loadAircraft(L), loadTerrain(L, 'ktm'), loadTerrain(L, 'langtang'), loadAirport(L)]);
const K = makeAircraft(acd), craft = new THREE.Group(); craft.add(K.root); near.add(craft);
const ter = makeTerrain(R, TH, A, { gain: 1.25, sat: .95 }); ter.position.set(-POS[0], -POS[1], -POS[2]); far.add(ter);
const sea = []; while (sea.length < (small ? 300 : 620)) { const x = (r() - .5) * 60000, z = (r() - .5) * 60000, h = TH.at(x, z), y = 3700 + r() * 750; if (h > y + 150) continue; sea.push({ x, y: y - 260, z, s: 2600 + r() * 4600, cell: Math.floor(r() * 6), rot: (r() - .5) * .25, a: .55 + r() * .45 }); }
const seaM = makeClouds(cl, A, sea, { near: 900, soft: .8, over: ter.ht }); far.add(seaM);
// the bank the visitor waits in. Fixed in the air, so the chase really does fly out of it
const bank = Array.from({ length: small ? 90 : 170 }, (_, i) => { const w = i < (small ? 45 : 84), X = w ? 30 + r() * 150 : 40 - r() * 640; let y = (r() - .5) * (w ? 110 : 120), z = (r() - .5) * (w ? 170 : 130); if (!w && Math.hypot(y, z) < 20) { y = y * 2 - 14; z *= 2; } return { X, x: X, y0: y, z0: z, y, z, s: w ? 50 + r() * 66 : 40 + r() * 70, cell: Math.floor(r() * 6), rot: (r() - .5), a0: w ? .9 + r() * .1 : .6 + r() * .3, a: 1 }; });
const bankM = makeClouds(cl, Ab, bank, { near: 13, soft: .8, fogged: false }); near.add(bankM);
// loose cloud for the rest of the chase; wraps around the camera
const puffs = Array.from({ length: small ? 55 : 100 }, () => { const lo = r() < .72; let z = (r() - .5) * 420 - 40, y = lo ? -28 - r() * 80 : (r() - .5) * 90; if (Math.abs(z) < 60 && y > -34) y = -38 - r() * 40; return { x0: r() * 900, x: 0, y, y0: y, z, s: 34 + r() * 95, cell: Math.floor(r() * 6), rot: (r() - .5) * .5, a0: .5 + r() * .5, a: 1 }; });
const puffM = makeClouds(cl, A, puffs, { near: 24, fogged: false }); near.add(puffM);

// ------------------------------------------------------------------ Kathmandu at dusk, after rain
const A2 = atmo(), W = { far: new THREE.Scene(), near: new THREE.Scene() }, P = makeAirport(A2, D, TK, acd), west = P.loc(-1, .12);
A2.sunDir.value.set(west[0], .055, west[1]).normalize(); A2.sunCol.value.set(3.4, 1.25, .42); A2.zenith.value.set('#08264a'); A2.horizon.value.set('#ff8748'); A2.haze.value.set('#3f6f9c'); A2.skyF.value = 9; A2.hazeD.value = 1 / 15000; A2.amb.value.set(.15, .21, .36);
W.far.add(makeSky(A2)); const dusk = makeEnv(R, A2, { ground: '#3a3d48', boost: 1.25 });
const kt = P.world.ktm(makeTerrain(R, TK, A2, { flat: P.world.flat, gain: 1.5 })), lt = P.world.langtang(makeTerrain(R, TL, { ...A2, hazeD: { value: 1 / 60000 } }, { seg: 255, gain: 1.4, skirt: 2600 })); W.near.add(P.root, kt); W.far.add(lt); kt.updateShadow(); lt.updateShadow();
P.setNight(.85); P.U.wet.value = 1; P.env(dusk.texture, .95); P.glow.U.on.value = 1;
const F = makeFleet(D.fleet, K, A2, 9); F.env(dusk.texture, 1); W.near.add(F); P.stands.forEach((s, i) => { if (i !== 4) F.set(i, s.x, -GROUND, s.z, -Math.PI / 2); });
const low = new THREE.DirectionalLight('#ff9a5c', 2.4); low.castShadow = true; low.shadow.mapSize.set(2048, 2048); low.shadow.normalBias = .06; Object.assign(low.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 600 }); low.layers.enable(1); W.near.add(low, low.target);
const fill = new THREE.DirectionalLight('#a9bfe6', 1.3); fill.position.set(60, 34, 18); fill.layers.enable(1); W.near.add(fill);
const cars = ['tug', 'bus', 'fuel', 'cater', 'car', 'belt', 'push', 'bus', 'car', 'tug', 'cart', 'fuel'].map((n, i) => { const m = P.vehicle(n); W.near.add(m); return { m, lane: i % 2, v: 5 + r() * 4, o: r() * 580, st: i > 6 ? i - 7 : -1 }; });
const smoke = Array.from({ length: 90 }, (_, i) => ({ x: 0, y: 0, z: 0, s: 1, i, cell: Math.floor(r() * 6), rot: r() * 6, sd: r(), side: i % 2 ? 1 : -1, a: 0 })), smokeM = makeClouds(cl, A2, smoke, { near: 2, soft: 2.1, fogged: false }); smokeM.U.lift.value = 2.4; W.near.add(smokeM);
const spray = Array.from({ length: 60 }, (_, i) => ({ x: 0, y: 0, z: 0, s: 1, i, cell: Math.floor(r() * 6), rot: r() * 6, sd: r(), side: i % 2 ? 1 : -1, a: 0 })), sprayM = makeClouds(cl, A2, spray, { near: 2, soft: 1.8, fogged: false }); sprayM.U.lift.value = 2; W.near.add(sprayM);
const lamps = makeGlow([[4.3, -1.6, 3.8, 1, .95, .85, 9, 0], [-4.3, -1.6, 3.8, 1, .95, .85, 9, 0], [0, -2.6, 11.6, 1, .95, .85, 5, 0]], A2); craft.add(lamps); lamps.visible = false;
const veil = Array.from({ length: 46 }, () => ({ x: (r() - .5) * 420, y: 96 + r() * 66, z: 2330 + (r() - .5) * 560, s: 60 + r() * 120, cell: Math.floor(r() * 6), a: .85 })), veilM = makeClouds(cl, A2, veil, { near: 30, fogged: false }); W.near.add(veilM);
const mirror = makeMirror(P.U), hide = [P.root.children[0], P.root.children[1], kt, P.city, P.streets];

// ------------------------------------------------------------------ the studio: the same aircraft redrawn over a dimmed, then ice-blue, ground
const As = atmo(); As.sunDir.value.set(.35, .85, .55).normalize(); As.sunCol.value.set(1.6, 1.6, 1.6); As.zenith.value.set('#ffffff'); As.horizon.value.set('#cfe9ff'); As.haze.value.set('#a8d9ff'); As.skyF.value = 2; const studio = makeEnv(R, As, { ground: '#274b70', boost: .92 });
const key = new THREE.DirectionalLight('#ffffff', 0); key.layers.set(1); W.near.add(key, key.target); craft.traverse(o => { if (o.isMesh) o.layers.enable(1); });
const full = (frag, o) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 v; void main(){ v=position.xy; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: frag, ...o })), s = new THREE.Scene(); m.frustumCulled = false; s.add(m); return [s, m.material.uniforms]; };
const [dimS, dimU] = full('uniform float a; void main(){ gl_FragColor=vec4(.006,.018,.042,a); }', { uniforms: { a: { value: 0 } } });
const [holeS, holeU] = full('varying vec2 v; uniform float q,asp; uniform vec2 c; void main(){ float d=length((v-c)*vec2(asp,1.)); gl_FragColor=vec4(0.,0.,0.,smoothstep(q,q-.006,d)); }', { uniforms: { q: { value: 0 }, asp: { value: 1 }, c: { value: new THREE.Vector2() } }, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
const ICE = new THREE.Color(168 / 255, 217 / 255, 1), BLACK = new THREE.Color(0, 0, 0);
// air through the engine: bypass air stays cool, core air turns white-hot after the combustor
function ribbons(list, N) {
  const p = [], X = [], Q = [], I = [], a = new V3(), b = new V3(); list.forEach((l, j) => { for (let i = 0; i < N; i++) { const t = i / (N - 1); l.f(t, a); l.f(Math.min(1, t + 1e-3), b); if (i === N - 1) { l.f(t - 1e-3, b); b.sub(a).negate().add(a); } for (const s of [-1, 1]) { p.push(a.x, a.y, a.z); X.push(b.x, b.y, b.z); Q.push(s * l.w, t, l.seed, l.c); } if (i) { const k = (j * N + i) * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); } } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('nx', new THREE.Float32BufferAttribute(X, 3)); g.setAttribute('dt', new THREE.Float32BufferAttribute(Q, 4)); g.setIndex(I);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time: { value: 0 }, on: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, len: { value: .42 }, c0: { value: new THREE.Color('#ffffff') }, c1: { value: new THREE.Color('#ff692e') }, c2: { value: new THREE.Color('#07111F') } },
    vertexShader: `attribute vec3 nx; attribute vec4 dt; varying vec3 k; uniform vec2 res; void main(){ vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.), b=projectionMatrix*modelViewMatrix*vec4(nx,1.); vec2 d=(b.xy/b.w-a.xy/a.w)*res; d=length(d)>1e-5?normalize(d):vec2(1.,0.); float w=dt.x*res.y/900.*clamp(70./a.w,.55,2.2); a.xy+=vec2(-d.y,d.x)*w/res*a.w; gl_Position=a; k=dt.yzw; }`,
    fragmentShader: `varying vec3 k; uniform float time,on,len; uniform vec3 c0,c1,c2; void main(){ float h=fract(time*(.8+.4*k.y)+k.y*7.31)*(1.+len); float t=(k.x-(h-len))/len; float a=step(0.,t)*step(t,1.)*t*t; a=max(a,.045); a*=smoothstep(0.,.10,k.x)*smoothstep(1.,.86,k.x)*on; vec3 c=k.z<.5?mix(c0,c1,smoothstep(.46,.56,k.x)*.75):c2; if(a<.004) discard; gl_FragColor=vec4(c*a,a); }`, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
  m.frustumCulled = false; m.renderOrder = 6; return m;
}
const rad = (z, core, q) => core ? lerp(.62 * q + .1, .30 + .2 * q, smooth(7, 2, z)) * lerp(1, .8, smooth(-5, -11, z)) : lerp(1.5 * q + .2, .66 + .34 * q, smooth(6, 3, z)) * lerp(1, 1.2, smooth(-5, -12, z));
const jet = ribbons(Array.from({ length: 150 }, (_, i) => { const core = i % 10 === 0, a = r() * 6.283, q = r(), tw = core ? 1.6 : .5; return { f: (t, o) => { const z = 8 - t * 22, R_ = rad(z, core, q), an = a + tw * smooth(4, -4, z); return o.set(Math.cos(an) * R_, Math.sin(an) * R_, z); }, seed: r(), w: core ? 2.4 : 1.3, c: core ? 0 : 2 }; }), 80); jet.position.set(5.75, -2.42, 3.65); jet.layers.set(1); craft.add(jet);
const engRe = /^(engine|pylon|inlet|fan|stators|compressor|combustor|turbine|core|reverser|nozzle)/, partsAll = Object.values(K.P).filter(o => o.ex), ease2 = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const STG = [['Fan', 'fan_L'], ['Compressor', 'compressor_L'], ['Combustor', 'combustor_L'], ['Turbine', 'turbine_L'], ['Nozzle', 'nozzle_L']].map(([t, n]) => { const s = document.createElement('span'); s.textContent = t; $('#stg').append(s); const o = K.P[n]; o.updateWorldMatrix(true, true); const c = new THREE.Box3().setFromObject(o).getCenter(new V3()); o.worldToLocal(c); if (n === 'fan_L') c.set(0, 0, 0); return [s, o, c]; });

// ------------------------------------------------------------------ cameras
// over the Khumbu, from the aircraft: x behind, y up, z south; target; lens; frame shift
const c1 = track([[0, [58, -7.5, 9, 0, 0, 0, 46, 0, 0]], [3.3, [58, -7.5, 9, 0, 0, 0, 46, 0, 0]], [4.6, [58, 3, 13, -6, 0, 0, 44, 0, -.05]], [5.9, [54, 9, 20, -4, 0, 0, 40, 0, -.08]], [7.6, [34, 6, 50, 0, 0, 0, 35, .27, -.26]], [10.2, [6, 1, 66, 0, 0, 0, 33, .31, -.30]], [11.5, [44, 9, 34, -4, -1, 0, 38, 0, 0]], [12.6, [56, 8, 10, -10, -3, 0, 44, 0, 0]], [13.2, [58, 8, 6, -10, -3, 0, 46, 0, 0]]]);
const att = track([[0, [.03, .34]], [2.9, [.03, .34]], [5.2, [-.05, -.10]], [7, [-.01, .02]], [10.4, [0, 0]], [11.6, [.05, -.22]], [12.8, [.15, -.06]], [13.2, [.15, 0]]]);
// over Kathmandu, from the aircraft: x east, y up, z behind
const c2 = track([[12.9, [6, 8, 58, 0, -2, -12, 46, 0, 0]], [14.4, [-10, 9, 56, 0, -2, -14, 42, 0, -.02]], [16.2, [-25, -3, 27, -1, -1.5, 0, 42, .04, 0]], [18.0, [-14, 6, 46, 0, -1, -14, 40, 0, .02]], [20.0, [15, 1, 44, 0, -1.4, -6, 38, 0, 0]], [21.3, [19, -1.7, 19, 0, -2, 0, 40, 0, .04]], [22.6, [20, -1.7, 21, 0, -1.8, 1, 40, 0, .04]], [25, [31, 1.5, 47, 0, 0, -6, 35, .04, 0]], [32, [40, 2, 36, 0, 0, 0, 34, 0, 0]]]);
// on the ground, in the aircraft's own frame: azimuth (0 = in front of the nose, 90 = port), elevation, distance, lens, shift, target
const cu = track([[0, [-129, 3, 56, 34, .28, .10, 0, 0, 2]], [.5, [-122, 3, 56, 34, .24, .06, 0, 0, 2]], [1.2, [-44, 2, 54, 33, .16, -.16, 0, .4, 2]], [1.9, [-24, 4, 54, 33, .16, -.16, 0, .4, 2]], [2.8, [28, 24, 92, 32, .10, -.10, 0, -.6, -1]], [3.5, [50, 20, 90, 32, .10, -.10, 0, -.6, -1]], [4.35, [64, 7, 33, 22, .02, -.22, 5.75, -2.42, .9]], [5.5, [104, 5, 32, 22, .02, -.22, 5.75, -2.42, .5]], [6, [112, 5, 33, 22, .02, -.22, 5.75, -2.42, .5]]]);
const uEx = track([[2.05, 0], [2.85, 1], [3.5, 1], [4.2, 0]]), uAway = track([[3.5, 0], [4.15, 1], [6, 1]]), uEng = track([[3.95, 0], [4.55, 1], [5.55, 1], [5.95, 0]]);
const PL = [['Control tower', 'tower'], ['Runway edge', 'edge'], ['Window seat', 'seat'], ['Apron', 'apron']]; let place = 'tower', clock = 0, dip = 0;
for (const [n, k] of PL) { const b = document.createElement('button'); b.textContent = n; b.dataset.k = k; b.setAttribute('aria-pressed', k === place); b.onclick = () => { place = k; clock = k === 'seat' ? 5 : 9; dip = 1; for (const c of $('#places').children) c.setAttribute('aria-pressed', c === b); }; $('#places').append(b); }

// ------------------------------------------------------------------ words and callouts
const chs = [...document.querySelectorAll('.ch')].map(e => ({ e, t: e.dataset.t?.split(',').map(Number), u: e.dataset.u?.split(',').map(Number) }));
const LB = [['crown_fwd', 0, 2, 0, 'Crown panels', '3 sections', -90, -50], ['seats', 0, .6, -4, 'Cabin', '140 seats', 0, -236], ['fin', 0, 5, -1, 'Fin and rudder', '5.9 m tall', 70, -60], ['wbox_e_L', 0, 0, 0, 'Wing', '35.8 m span', 60, -70], ['containers', 0, 0, 6, 'Cargo hold', '6 containers', -96, 128], ['fan_L', 0, .9, 0, 'Fan', '18 blades', -90, 80], ['combustor_L', 0, 0, 0, 'Combustor', '1,500 °C', 90, 90], ['gear_main_L', 0, -1.6, 0, 'Main gear', '4 wheels', 70, 60], ['nose', 0, 0, 3, 'Flight deck', '2 pilots', -110, 16]];
const svg = $('#lab svg'), labs = LB.map(l => { const d = document.createElement('div'); d.innerHTML = '<b></b><span></span>'; d.children[0].textContent = l[4]; d.children[1].textContent = l[5]; $('#lab').append(d); const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.innerHTML = '<path/><circle r="3"/>'; svg.append(g); const o = K.P[l[0]], m = o.children.find(c => c.isMesh || c.name.endsWith('_m')); if (m && !/gear|containers|seats|fin/.test(l[0])) { const c = new THREE.Box3().setFromObject(m).getCenter(new V3()); o.updateWorldMatrix(true, false); o.worldToLocal(c); l[1] = c.x; l[2] = c.y; l[3] = c.z; } return { l, d, g, o }; });
const tv = new V3(), nv = $('nav'), show = (e, a, y = 0) => { e.style.opacity = a; e.style.visibility = a < .01 ? 'hidden' : 'visible'; e.style.transform = y && !reduced ? `translate3d(0,${y}px,0)` : 'none'; };
function overlay(T, u, hole) {
  let dark = 0; for (const { e, t, u: k } of chs) { const v = t ? T : u, q = t || k; let a = smooth(q[0], q[1], v) * (1 - smooth(q[2], q[3], v)); if (e.id === 'landed') a *= 1 - smooth(.35, .7, u); show(e, a, (1 - smooth(q[0], q[1], v)) * 30 - smooth(q[2], q[3], v) * 30); if (!e.classList.contains('nv')) dark = Math.max(dark, a); }
  $('#shade').classList.toggle('top', u > 5.98); $('#shade').style.opacity = place === 'seat' && u > 6.05 ? .8 * dark : dark; const early = T < TB + .1, W2 = 2 / innerWidth, H2 = 2 / S.h; nv.classList.toggle('dk', hole > .5 || early); for (const e of nv.children) { const b = e.getBoundingClientRect(), x = (b.left + b.width / 2) * W2 - 1, y = 1 - (b.top + b.height / 2) * H2; e.style.color = early || (hole > 0 && Math.hypot((x - holeU.c.value.x) * S.w / S.h, y - holeU.c.value.y) < holeU.q.value) ? '#07111F' : '#f2f7fc'; }
  const la = smooth(2.75, 2.95, u) * (1 - smooth(3.45, 3.6, u)), k = small ? .5 : 1; labs.forEach((q, i) => { const a = clamp(la * 3 - i * .22) * (small && i % 2 ? 0 : 1); q.d.style.opacity = a; q.g.style.opacity = a; if (a < .01) return; q.o.localToWorld(tv.set(q.l[1], q.l[2], q.l[3])).project(cam); const x = (tv.x * .5 + .5) * innerWidth, y = (-tv.y * .5 + .5) * S.h, dx = q.l[6] * k, dy = q.l[7] * k, rt = dx < 0 ? x + dx < 140 && x < innerWidth / 2 && !small : x + dx < innerWidth - 150, X = rt ? x + Math.abs(dx) : Math.max(x - Math.abs(dx), small ? 130 : 140), Y = clamp(y + dy, 90, S.h - 40); q.g.firstChild.setAttribute('d', `M${x} ${y}L${X} ${Y}h${rt ? 16 : -16}`); q.g.lastChild.setAttribute('cx', x); q.g.lastChild.setAttribute('cy', y); q.d.style.transform = `translate(${rt ? X + 24 : X - 24}px,${Y}px) translate(${rt ? 0 : -100}%,-50%)`; q.d.style.textAlign = rt ? 'left' : 'right'; });
  const sa = smooth(4.6, 4.75, u) * (1 - smooth(5.4, 5.55, u)); $('#stg').style.opacity = sa; if (sa > .01) STG.forEach(([s, o, c], i) => { if (o === K.P.fan_L) K.P.engine_L.localToWorld(tv.copy(o.position)); else o.localToWorld(tv.copy(c)); tv.y -= 1.55; tv.project(cam); s.style.left = (tv.x * .5 + .5) * 100 + '%'; s.style.top = (-tv.y * .5 + .5) * 100 + 5 + (small ? [0, 3.4, 6.8, 10.2, 0][i] : (i % 2) * 4) + '%'; });
}

// ------------------------------------------------------------------ frame
const pos = new V3(), look = new V3(), q3 = new V3(), dirv = new V3(), up = new V3(), n3 = (t, s) => Math.sin(t * 31.7 + s) * .5 + Math.sin(t * 53.1 + s * 2.3) * .3 + Math.sin(t * 87.3 + s * 5.1) * .2;
function lens(fov, sx, sy) { const asp = S.w / S.h, f = asp < 1.5 ? 2 * Math.atan(Math.tan(fov * D2R / 2) * Math.min(1.9, 1.5 / asp)) / D2R : fov, n = asp < 1; for (const c of [cam, fcam]) { c.fov = f; c.updateProjectionMatrix(); c.projectionMatrix.elements[8] = -sx * (n ? .1 : 1); c.projectionMatrix.elements[9] = -sy; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); } }
function aim(shake = 0, roll = 0) { cam.position.copy(pos); cam.up.set(0, 1, 0); cam.lookAt(look); if (shake && !reduced) { cam.rotateX(n3(time, 1) * shake); cam.rotateY(n3(time, 4) * shake); cam.rotateZ(n3(time, 8) * shake * 1.4); } if (roll) cam.rotateZ(roll); fcam.position.copy(cam.position); fcam.quaternion.copy(cam.quaternion); cam.updateMatrixWorld(); fcam.updateMatrixWorld(); }
function smear(amount, px = 0) { const P_ = S.post; craft.getWorldPosition(tv).project(cam); P_.zc.value.set(clamp(tv.x * .5 + .5), clamp(tv.y * .5 + .5)); P_.zoom.value = reduced ? 0 : amount; P_.pan.value.set(reduced ? 0 : px, 0); }
let mode = 0, time = 0, envNow = null; const ears = { level: 0, dop: 1, whine: 0, crackle: .8, wind: 0, windF: 600, tyre: 0, pan: 0, vol: 1, fan: 1 }; let lastR = 0;
const setEnv = (t, i) => { if (envNow !== t) { envNow = t; } K.env(t, i); };
function whole() { K.showInner = false; for (const o of partsAll) o.visible = true; }

function sky(T, dt) { // cloud, burst, chase
  if (mode !== 1) { mode = 1; near.add(craft); whole(); lamps.visible = false; jet.visible = false; K.u.glow.value = .5; K.M.hot.emissiveIntensity = K.M.hotblade.emissiveIntensity = 0; setEnv(env.texture, 1); }
  const s = Sa(T), x = lag(T), k = c1(T), [px, rz] = att(T), past = T - TB, held = 1 - smooth(TB + .45, TB + 1.25, T);
  craft.visible = T > TB - 1.3; craft.position.set(0, 0, 0); craft.rotation.set(px + Math.sin(T * .9) * .006, -Math.PI / 2, rz + Math.sin(T * .7) * .012, 'YXZ'); K.pose({ gear: 0 }); K.spin(dt * 16);
  pos.set(x + k[0] - 58, k[1], k[2]); look.set(k[3], k[4], k[5]);
  // while it waits the camera faces the way the aircraft will come; then it is whipped round after it
  const yaw = Math.PI * smooth(TB - .12, TB + .52, T), lift = .30 * Math.exp(-(((past - .12) / .32) ** 2)) + .06 * smooth(-.6, 0, past); let rate = 0;
  if (held > 0) { dirv.set(Math.cos(yaw), lift, -Math.sin(yaw)).normalize(); q3.copy(look).sub(pos).normalize(); q3.lerp(dirv, held).normalize(); look.copy(pos).addScaledVector(q3, 60); rate = (Math.PI * smooth(TB - .12, TB + .52, T + .02) - yaw) / .02; }
  if (T < TB) { look.y += Math.sin(time * .35) * .8 + mouse.y * -3; look.z += Math.sin(time * .22) * 1.4 + mouse.x * 5; }
  const near_ = Math.exp(-Math.abs(past) * (past < 0 ? 5 : 1.7)), fast = smooth(TB + .2, TB + .8, T) * (1 - smooth(6.2, 8, T)) + smooth(11.3, 12.4, T); lens(k[6] + 8 * near_, k[7], k[8]); aim((T > .3 ? .020 : 0) * near_ + .0035 * fast, .10 * Math.sin(Math.min(1, Math.max(0, past / 2.4)) * Math.PI));
  // the bank opens round the aircraft as it goes through
  bankM.visible = T < 7.2; if (bankM.visible) { bankM.position.x = s; for (const c of bank) { const m = c.X + s, g = m > -17 ? 1 - Math.exp(-(m + 17) / V * 4.5) : 0, d = Math.hypot(c.y0, c.z0) + .1, o = 26 * g / (1 + d / 16); c.y = c.y0 + c.y0 / d * o; c.z = c.z0 + c.z0 / d * o; c.x = c.X + Math.sin(time * .16 + c.rot * 9) * 2.5; c.a = c.a0 * (1 - .75 * g * smooth(34, 8, d)); } bankM.sort(cam); }
  const open = smooth(5.0, 6.0, T), dive = smooth(11.0, 12.6, T); puffM.visible = T > 4.6; if (puffM.visible) { for (const c of puffs) { const w = ((c.x0 + s) % 900 + 900) % 900 - 450; c.x = w; c.y = c.y0 + dive * 46; c.a = c.a0 * smooth(450, 330, Math.abs(w)) * open; } puffM.sort(cam); }
  ter.updateShadow(); ter.position.x = seaM.position.x = -POS[0] + s - 1200; ter.position.y = seaM.position.y = -POS[1] + dive * 120; ter.position.z = seaM.position.z = -POS[2]; if (T < .1 || Math.random() < .1 || shot) seaM.sort(fcam);
  const wait = 1 - smooth(TB + .3, 5.6, T), fog = lerp(0, .36, wait) + .16 * Math.exp(-(((T - TB - .95) / .28) ** 2)), white = Math.max(fog * (T < 6 ? 1 : 0), smooth(12.1, 12.95, T)); S.post.fadeCol.value.setRGB(...(T < 7 ? [.80, .82, .86] : [.56, .55, .60])); S.post.fade.value = white;
  S.post.exposure.value = 1.08; S.post.bloom.value = .45; S.post.vig.value = lerp(.28, .1, wait); S.post.bg.value.copy(BLACK); smear(.032 * fast + .10 * near_ * (past > -.35 ? 1 : 0), clamp(rate * .011, 0, .16));
  S.render([{ scene: far, camera: fcam }, { scene: near, camera: cam }], time);
  const rr = pos.length(), vr = past < .35 ? (x < 0 ? -V : V) * Math.min(1, Math.abs(x) / rr) : (lag(T + .01) - x) / .01; Object.assign(ears, { level: past < 0 ? smooth(TB - .75, TB - .02, T) * clamp(26 / rr) ** .55 : lerp(clamp(34 / rr, .3) ** .6, .24, smooth(3.6, 6.4, T)), dop: clamp(1 / (1 + vr / 340 * .72), .55, 1.9), whine: past < 0 ? smooth(-.6, 0, past) * .9 : lerp(.55, .14, smooth(3.4, 6, T)), crackle: lerp(1.15, .5, smooth(3.6, 6.5, T)), wind: T < TB ? .30 : lerp(1.1, .62, smooth(4, 7, T)) + .5 * smooth(11, 12.6, T), windF: T < TB ? 380 : lerp(1500, 820, smooth(4, 7, T)), tyre: 0, pan: past < 0 ? 0 : clamp(-Math.sin(yaw), -1, 1) * .6 * held, fan: 1 });
}

function town(T, u, dt) { // approach, landing, and everything on the ground
  if (mode !== 2) { mode = 2; W.near.add(craft); craft.visible = true; whole(); lamps.visible = true; }
  const watch = u > 5.98; let f, ex = 0, aw = 0, en = 0, dim = 0, hole = 0, gear = 1, flaps = 1, td = TD, zt = ZT, tt = T;
  if (watch) { clock += dt; if (clock > 28) { clock = 0; dip = 1; } tt = clock; td = 14; zt = 260; f = landing(clock, { t0: 0, td, zt, v0: 105, v1: 88, stop: 22 }); }
  else { f = landing(T); gear = smooth(15.3, 17.4, T); flaps = smooth(14.2, 16.8, T) * (1 - smooth(.6, 1.6, u)); ex = uEx(u); aw = uAway(u); en = uEng(u); dim = .94 * smooth(2.05, 2.7, u) * (1 - smooth(5.6, 5.9, u)); }
  hole = watch ? 1 - smooth(5.98, 6.28, u) : smooth(3.72, 4.3, u); const since = tt - td, raise = watch ? 0 : 9 * ease2(clamp((u - 2.05) / .8));
  // attitude: a little nose-up in the flare, then the nose wheel comes down
  const nose = f.down ? .062 * (1 - smooth(.5, 1.9, since)) : .062 * smooth(-3.2, -.2, since) - .03 * (1 - smooth(-6, -3, since)), bump = f.down ? Math.exp(-since * 2.6) * Math.sin(since * 9) * .10 : 0;
  craft.position.set(0, f.y + raise + bump, f.z); craft.rotation.set(-nose, Math.PI, f.down ? 0 : Math.sin(tt * 1.1) * .018 * smooth(0, -4, since), 'YXZ');
  // taking it apart
  const any = ex + aw + en > .001 && !watch; if (any) { K.showInner = true; K.pose({ explode: 1, gear, flaps: 0, amount: n => { const k = ease2(ex); if (engRe.test(n)) return /^(engine|pylon)/.test(n) ? k : Math.max(k, ease2(en) * .5); return k + aw * aw * 9; } }); for (const o of partsAll) { const top = o.parent === K.model || o.parent === K.root; if (engRe.test(o.name)) { if (/^(engine_R|pylon)/.test(o.name)) o.visible = aw < .5; } else if (top) o.visible = aw < .96 && (!/gear/.test(o.name) || gear > .02); } K.P.fin.visible = aw < .96; K.P.core_case_L.visible = en < .25; mode = 3; }
  else { if (mode === 3) { mode = 2; whole(); } K.pose({ gear, flaps }); }
  K.roll(f.down ? -(zt - f.z) / .585 : 0); K.spin(dt * lerp(9, 3, any ? 1 : 0));
  // light: dusk outside, studio once the ground turns ice blue
  const lit = smooth(.55, .95, clamp((u - 3.5) / .8)) * (watch ? 0 : 1), st = !watch && u > 3.95; setEnv(st ? studio.texture : dusk.texture, st ? .3 + .65 * lit : 1.05 - .55 * smooth(3.5, 3.95, u) * (watch ? 0 : 1)); low.intensity = 2.4 * (1 - lit); fill.intensity = 1.3 * (1 - lit); key.intensity = watch ? 0 : lerp(1.5 * smooth(2.1, 2.7, u), 2.4, lit); key.target.position.copy(craft.position); key.position.copy(craft.position).add(tv.set(-26, 44, -34)); key.color.set(lit > .5 ? '#ffffff' : '#ffd9bd');
  K.u.glow.value = 3.2 * (1 - .8 * smooth(2.1, 2.6, watch ? 0 : u)); K.M.hot.emissiveIntensity = watch ? 0 : en * 5; K.M.hotblade.emissiveIntensity = watch ? 0 : en * 1.6; lamps.visible = watch || u < 2.1; lamps.material.uniforms.gain.value = .72 - .42 * smooth(4, 8, since);
  jet.visible = !watch && u > 4.4 && u < 5.95; if (jet.visible) { jet.material.uniforms.time.value += dt * .55; jet.material.uniforms.on.value = smooth(4.5, 4.75, u) * (1 - smooth(5.6, 5.8, u)); jet.material.uniforms.res.value.set(S.w, S.h); }
  if (!watch && u > 5.55) craft.position.z -= smooth(5.66, 6, u) ** 2 * 46; // the engine leaves the frame before the airport returns
  // camera
  let shake = 0, blur = 0; const mx = mouse.x, my = mouse.y;
  if (watch) {
    const seat = place === 'seat', d = seat ? 40 : 0; let fov = 40;
    if (seat) { craft.updateMatrixWorld(); craft.localToWorld(pos.set(2.42, .72, -8.6)); craft.localToWorld(look.set(24 + mx * 3, -2.6 - my * 2, 6 + mx * 8)); fov = 56; shake = .0016 + (f.down ? .004 * f.v / 88 : 0) + .02 * Math.exp(-Math.abs(since) * 3); }
    else { pos.set(...{ tower: [-404, 44, -128], edge: [31, 2.1, 150], apron: [-226, 3, -205] }[place]); look.set(0, f.y, f.z); const dd = look.distanceTo(pos); fov = clamp(2 * Math.atan({ tower: 25, edge: 19, apron: 25 }[place] / dd) / D2R, place === 'tower' ? 5 : 8, 52); look.y += dd * .02 - my * dd * .012; look.x += mx * dd * .01; shake = place === 'edge' ? .010 * clamp(40 / dd) ** 2 : 0; }
    lens(fov, seat && S.w > S.h ? .44 : 0, seat ? (S.w > S.h ? -.08 : .16) : .16); aim(shake, 0);
  } else {
    const v = c2(clamp(T, 12.9, END)), b = smooth(26.5, 31.5, T), g = cu(clamp(u, 0, 6)), az = (g[0] + mx * 5) * D2R, el = (g[1] - my * 3) * D2R; pos.set(v[0], v[1], v[2]).add(craft.position); look.set(v[3], v[4], v[5]).add(craft.position); let fv = v[6], sx = v[7], sy = v[8];
    if (b > 0) { const bx = craft.position.x - g[6], by = craft.position.y + g[7], bz = (u > 5.5 ? f.z : craft.position.z) - g[8]; q3.set(bx, by, bz); const dst = g[2]; dirv.set(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(dst).add(q3); look.lerp(q3, b); pos.lerp(dirv, b); fv = lerp(fv, g[3], b); sx = lerp(sx, g[4], b); sy = lerp(sy, g[5], b); }
    else { pos.x += mx * 1.4; pos.y -= my * .8; }
    if (hole < .5) pos.y = Math.max(.9, pos.y); const hit = since > -.05 && !b ? Math.exp(-Math.max(0, since) * 2.4) : 0, sp = f.v / 240; shake = .0022 * smooth(26, 21, T) + .020 * hit + (f.down ? .005 * f.v / 125 : 0) * (1 - b); blur = b ? 0 : .026 * sp; lens(fv + 5 * hit, sx, sy); aim(shake, (1 - b) * Math.sin(T * .8) * .012);
  }
  low.target.position.copy(craft.position); low.position.copy(craft.position).addScaledVector(A2.sunDir.value, 300);
  // tyre smoke, then spray off the wet runway
  smokeM.visible = since > 0 && since < 3.4; if (smokeM.visible) { for (const s of smoke) { const z0 = zt - Math.floor(s.i / 2) * 3.2, g = (z0 - f.z - .3) / 70; s.a = g > 0 ? .8 * Math.exp(-g * 1.1) * smooth(0, .03, g) * (1 - smooth(2, 3.4, since)) : 0; s.x = s.side * 3.8 * (1 + g * .6) + (s.sd - .5) * 3 * g; s.s = 3 + g * 15; s.y = .34 * s.s + g * 1.4 * (1 + s.sd); s.z = z0 + 1.2 - g * 14; } smokeM.sort(cam); }
  sprayM.visible = f.down && f.v > 28 && !any; if (sprayM.visible) { const w = smooth(28, 70, f.v) * smooth(.3, 1.4, since); for (const s of spray) { const g = (time * (1.4 + s.sd * .5) + s.sd * 7.3 + s.i * .137) % 1; s.a = .34 * w * (1 - g) * smooth(0, .1, g); s.x = s.side * (3.8 + g * 5 * s.sd); s.s = 2.4 + g * 11; s.y = .32 * s.s + g * 2 * s.sd; s.z = f.z + 2 + g * 38; } sprayM.sort(cam); }
  veilM.visible = !watch && T < 16.5; if (veilM.visible) veilM.sort(cam);
  for (const c of cars) { if (c.st >= 0) { const s = P.stands[c.st % 8 === 4 ? 5 : c.st % 8]; c.m.position.set(s.x + 6 - c.st, 0, s.z - 8); c.m.rotation.y = 1.2; continue; } const w = (c.o + time * c.v) % 580; c.m.position.set(c.lane ? -324.5 : -328.5, 0, c.lane ? -720 + w : -140 - w); c.m.rotation.y = c.lane ? 0 : Math.PI; }
  P.glow.U.time.value = time; for (const g of [P.glow, P.streets, lamps]) g.material.uniforms.hpx.value = R.domElement.height;
  const reach = Math.hypot(2 * S.w / S.h, 2), q = hole * reach, solid = hole > .999, ground = !solid; if (ground && pos.y < 70 && dim < .9) mirror(R, [W.far, W.near], cam, hide);
  dip = Math.max(0, dip - dt * 1.7); const cut = T < 15 ? 1 - smooth(13.05, 14.3, T) : 0; S.post.fadeCol.value.setRGB(...(cut ? [.44, .45, .53] : [.027, .067, .12])); S.post.fade.value = Math.max(cut, dip);
  S.post.exposure.value = lerp(1.34, 1.05, st ? 1 : 0); S.post.bloom.value = watch ? .7 : lerp(.7, .38 * en, smooth(3.55, 3.9, u)); S.post.vig.value = .28 * (1 - hole); S.post.bg.value.copy(hole > 0 ? ICE : BLACK); smear(blur, 0);
  const layers = []; if (ground) layers.push({ scene: W.far, camera: fcam }, { scene: W.near, camera: cam }); if (ground && dim > 0) { dimU.a.value = dim; layers.push({ scene: dimS, camera: fcam }); } if (hole > 0) { holeU.q.value = solid ? 99 : q; holeU.asp.value = S.w / S.h; holeU.c.value.set(watch ? -.35 : .1, watch ? -.2 : .05); layers.push({ scene: holeS, camera: fcam }); } if (!watch && (dim > 0 || hole > 0)) { solo.copy(cam, false); solo.layers.set(1); solo.updateMatrixWorld(); layers.push({ scene: W.near, camera: solo }); }
  S.render(layers, time); $('#seat').style.opacity = watch && place === 'seat' && hole < .6 ? 1 : 0;
  // what the ear gets
  const rr = pos.distanceTo(craft.position), vr = dt > 0 ? clamp((rr - lastR) / dt, -200, 200) : 0; lastR = rr; const rev = smooth(1.0, 2.0, since) * (1 - smooth(4.6, 7, since));
  if (watch) { const seat = place === 'seat', n = seat ? .30 : clamp(70 / rr) ** 1.1; tv.copy(craft.position).project(cam); Object.assign(ears, { level: n * (f.down ? .34 + .6 * rev : .62), dop: seat ? 1 : lerp(ears.dop, clamp(1 / (1 + vr / 340), .7, 1.4), .15), whine: n * .6, crackle: .5 + .5 * rev, wind: seat ? .6 * f.v / 100 : .10, windF: seat ? 500 : 320, tyre: f.down ? n * f.v / 110 : 0, pan: seat ? 0 : clamp(tv.x, -1, 1) * .6, fan: f.down ? .7 + .3 * rev : .9 }); }
  else { const e = smooth(4.3, 4.7, u) * (1 - smooth(5.5, 5.9, u)), idle = 1 - smooth(1.8, 2.6, u) * (1 - e); Object.assign(ears, { level: since < 0 ? lerp(.30, .15, smooth(13, 17, T)) : Math.max(lerp(.30, .10, smooth(5, 10, since)) + .62 * rev, e * .30) * idle, dop: 1, whine: since < 0 ? .20 : lerp(.28, .16, smooth(5, 10, since)) * idle + e * .30, crackle: .4 + .7 * rev, wind: .85 * Math.min(1, f.v / 170) + .04, windF: lerp(320, 900, clamp(f.v / 220)), tyre: f.down ? .9 * f.v / 125 : 0, pan: 0, fan: since < 0 ? .86 : lerp(.55, .42, smooth(5, 10, since)) + .4 * rev + e * .35 }); }
  return hole;
}

// ------------------------------------------------------------------ sound and cues
let au = null, sound = false; const CUES = [[TB - .06, a => a.burst()], [15.35, a => a.whoosh(undefined, .4)], [TD, a => a.touch()]]; let cueT = 0, wT = 0;
async function setSound(on) { try { if (on && !au) au = createSound(new (window.AudioContext || window.webkitAudioContext)()); if (au) { if (on) await au.ctx.resume(); sound = on; $('#snd').textContent = on ? 'Turn sound off' : 'Turn sound on'; } } catch { $('#snd').textContent = 'Sound unavailable'; } }
$('#snd').onclick = () => setSound(!sound); document.addEventListener('visibilitychange', () => { if (au) document.hidden ? au.ctx.suspend() : sound && au.ctx.resume(); });
function hear(T, watch) { if (!au) return; if (sound) { for (const [t, f] of CUES) if (cueT < t && T >= t && T - cueT < .5) f(au); if (watch && wT < 14 && clock >= 14 && clock - wT < .5 && place !== 'tower') au.touch(); } cueT = T; wT = clock; ears.vol = sound && scrollY < world.offsetHeight ? 1 : 0; au.set(ears); }

// ------------------------------------------------------------------ running it
const world = $('#world'), VH = () => S.h || innerHeight; let T = reduced ? END : 0, playing = false, u = 0, last = 0, landed = false;
const toU = v => scrollTo({ top: v * VH(), behavior: reduced ? 'auto' : 'smooth' });
function land() { landed = true; body.classList.remove('flying'); }
function play(withSound = true) { scrollTo({ top: 0, behavior: 'instant' }); u = 0; T = 0; cueT = 0; playing = true; landed = false; body.classList.add('flying', 'go'); if (withSound) setSound(true); $('#skip').blur?.(); }
function frame(t, v, dt) { time += dt; let hole = 0; if (t < CUT) sky(t, dt); else hole = town(t, v, dt); overlay(t, v, hole); }
function loop(now) {
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; mouse.update(dt); if (playing) { T = Math.min(END, T + dt); if (!landed && T > 29) land(); if (T >= END) playing = false; }
  const goal = clamp(scrollY / VH(), 0, 7.6); u = reduced || Math.abs(goal - u) < 1e-4 ? goal : lerp(u, goal, 1 - Math.exp(-dt * 5.5)); nv.classList.toggle('past', scrollY > world.offsetHeight - VH() * .9);
  if (scrollY < world.offsetHeight + 40) { frame(T, u, dt); S.adapt(dt); } hear(T, u > 5.98); requestAnimationFrame(loop);
}
$('#play').onclick = () => play(); $('#again').onclick = () => play(sound || !au); $('#skip').onclick = () => { dip = 1; T = 29.4; cueT = T; }; $('.logo').onclick = e => { e.preventDefault(); toU(0); };
for (const b of document.querySelectorAll('button[data-u]')) b.onclick = () => toU(+b.dataset.u);

// draw one frame of every world behind the loader, so nothing has to compile mid-flight
for (const [t, v] of [[3.2, 0], [6, 0], [22, 0], [END, 3], [END, 4.9], [END, 7]]) { frame(t, v, .001); await new Promise(f => setTimeout(f)); }
clock = 0; time = 0; dip = 0; frame(T, 0, .001); $('#pc').textContent = '100%'; document.documentElement.classList.add('ready'); if (reduced) { body.classList.add('go'); land(); }
if (shot) { body.classList.add('go'); window.__ears = t => { S.render = () => {}; frame(t, 0, 1 / 12); return { ...ears }; }; window.__shot = p => { const [a, b, c] = String(p).split('_'); if (c) { place = c; clock = +b; dip = 0; frame(END, 7, .0001); return; } if (a === 'g') { body.classList.remove('go'); return frame(0, 0, .016); } if (a === 'u') { landed = true; body.classList.remove('flying'); dip = 0; return frame(END, +b, .016); } frame(+a, 0, .016); }; } else requestAnimationFrame(loop);
