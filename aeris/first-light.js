// First light: one continuous shot. p = 0..1 is the whole film; everything is a function of p plus a little clock time.
import { THREE, createStage, atmo, makeSky, makeEnv, loader, loadAircraft, makeAircraft, loadTerrain, makeTerrain, loadClouds, makeClouds, track, scroller, pointer, smooth, clamp, lerp, rng, reduced, small, GROUND } from './shared/stage.js';
import { loadAirport, makeAirport, makeFleet, makeMirror, makeGlow } from './shared/airport.js';
const $ = s => document.querySelector(s), V3 = THREE.Vector3, shot = location.search.includes('shot');
const RIDGE = '0,89 10,84 20,76 40,73 60,83 80,91 100,89 130,92 150,85 170,88 190,90 210,89 220,86 230,76 240,71 250,63 260,66 280,78 300,85 320,91 340,100 360,97 380,96 400,100 440,98 460,93 470,88 480,91 500,84 520,79 540,68 560,61 570,54 580,47 590,40 600,34 610,31 630,31 650,25 670,20 690,17 710,18 740,20 760,23 770,19 780,15 790,10 800,8 810,11 820,14 830,18 850,25 870,34 890,30 900,25 920,15 930,9 940,8 950,17 960,24 970,29 980,26 990,21 1010,29 1030,36 1050,45 1070,52 1090,56 1110,64 1140,61 1160,61 1180,74 1200,83 1220,93 1230,97 1250,88 1270,86 1280,75 1300,59 1320,53 1340,36 1370,31 1390,29';
const lp = document.querySelectorAll('#load path'); lp.forEach(e => e.setAttribute('d', 'M' + RIDGE.replace(/ /g, 'L'))); const len = lp[1].getTotalLength(); lp[1].style.strokeDasharray = len; lp[1].style.strokeDashoffset = len;

const S = createStage($('#c'), { bloom: .55 }), R = S.renderer, scr = scroller($('#film')), mouse = pointer(), r = rng(11);
const L = loader(f => { lp[1].style.strokeDashoffset = len * (1 - f); $('#pc').textContent = Math.round(f * 100) + '%'; });

// ------------------------------------------------------------------ act one: the Khumbu at dawn
const A = atmo(); A.sunDir.value.set(.80, .175, .40).normalize(); A.sunCol.value.set(4.6, 2.55, 1.35); A.zenith.value.set('#0a2f5a'); A.horizon.value.set('#f2a673'); A.haze.value.set('#6a9ac4'); A.skyF.value = 8; A.hazeD.value = 1 / 52000; A.amb.value.set(.20, .30, .50); A.seaY.value = -2650; A.seaH.value = 520; A.seaCol.value.set(.44, .47, .58);
const far = new THREE.Scene(), near = new THREE.Scene(), cam = new THREE.PerspectiveCamera(35, 1, .4, 6000), fcam = new THREE.PerspectiveCamera(35, 1, 60, 160000); S.cams.push(cam, fcam); S.resize();
far.add(makeSky(A)); const env = makeEnv(R, A, { ground: '#8f9ab0', boost: .9 });
const sun = new THREE.DirectionalLight('#ffc48e', 4.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = .035; sun.shadow.bias = -.0004; const sc = sun.shadow.camera; near.add(sun, sun.target);
const shadowBox = (s, d) => { sc.left = sc.bottom = -s; sc.right = sc.top = s; sc.near = 1; sc.far = d * 2; sc.updateProjectionMatrix(); };
const POS = [8000, 6940, -13000];
const [T, cl, acd] = await Promise.all([loadTerrain(L, 'himal'), loadClouds(L), loadAircraft(L)]);
const K = makeAircraft(acd), craft = new THREE.Group(); craft.add(K.root); near.add(craft); K.env(env.texture, 1.0); K.u.glow.value = .5;
const ter = makeTerrain(R, T, A, { gain: 1.25, sat: .95 }); ter.position.set(-POS[0], -POS[1], -POS[2]); far.add(ter);
// the cloud sea: only where the ground is lower than the cloud, so peaks stand clear
const sea = []; while (sea.length < (small ? 300 : 620)) { const x = (r() - .5) * 60000, z = (r() - .5) * 60000, h = T.at(x, z), y = 3700 + r() * 750; if (h > y + 150) continue; sea.push({ x, y: y - 260, z, s: 2600 + r() * 4600, cell: Math.floor(r() * 6), rot: (r() - .5) * .25, a: .55 + r() * .45 }); }
const seaM = makeClouds(cl, A, sea, { near: 900, soft: .8, over: ter.ht }); seaM.position.copy(ter.position); far.add(seaM);
// clouds the aircraft flies through; x wraps as it moves
const puffs = Array.from({ length: small ? 60 : 110 }, (_, i) => { const lo = r() < .72; let z = (r() - .5) * 420 - 40, y = lo ? -26 - r() * 80 : (r() - .5) * 90; if (Math.abs(z) < 34 && y > -30) y = -34 - r() * 40; return { x0: r() * 900, x: 0, y, z, s: 34 + r() * 95, cell: Math.floor(r() * 6), rot: (r() - .5) * .5, a0: .5 + r() * .5, a: 1 }; });
const dimQ = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { a: { value: 0 } }, vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'uniform float a; void main(){ gl_FragColor=vec4(.006,.018,.042,a); }' })), dimS = new THREE.Scene(); dimQ.frustumCulled = false; dimS.add(dimQ);
const puffM = makeClouds(cl, A, puffs, { near: 24, soft: 1.0, fogged: false }); near.add(puffM);
// the bank it emerges from
const bank = Array.from({ length: 34 }, () => ({ x0: 6 + r() * 95, x: 0, y: (r() - .5) * 34, z: (r() - .5) * 50, s: 26 + r() * 46, cell: Math.floor(r() * 6), rot: (r() - .5), a0: .75 + r() * .25, a: 1 })); const bankM = makeClouds(cl, A, bank, { near: 14, fogged: false }); near.add(bankM);

// ------------------------------------------------------------------ act two: Kathmandu, dusk, after rain
const A2 = atmo(); let act2 = null;
async function buildKathmandu() {
  const [TK, TL, D] = await Promise.all([loadTerrain(L, 'ktm'), loadTerrain(L, 'langtang'), loadAirport(L)]);
  const w = { far: new THREE.Scene(), near: new THREE.Scene() }, P = makeAirport(A2, D, TK, acd); const west = P.loc(-1, .12);
  A2.sunDir.value.set(west[0], .055, west[1]).normalize(); A2.sunCol.value.set(3.4, 1.25, .42); A2.zenith.value.set('#08264a'); A2.horizon.value.set('#ff8748'); A2.haze.value.set('#3f6f9c'); A2.skyF.value = 9; A2.hazeD.value = 1 / 15000; A2.amb.value.set(.15, .21, .36);
  w.far.add(makeSky(A2)); const e2 = makeEnv(R, A2, { ground: '#3a3d48', boost: 1.25 });
  const kt = P.world.ktm(makeTerrain(R, TK, A2, { flat: P.world.flat, gain: 1.5, sat: 1.0 })), lt = P.world.langtang(makeTerrain(R, TL, { ...A2, hazeD: { value: 1 / 60000 } }, { seg: 255, gain: 1.4, skirt: 2600 })); w.near.add(P.root, kt); w.far.add(lt); kt.updateShadow(); lt.updateShadow();
  P.setNight(.85); P.U.wet.value = 1; P.env(e2.texture, .95); P.glow.U.on.value = 1;
  const F = makeFleet(D.fleet, K, A2, 9); F.env(e2.texture, 1); w.near.add(F); P.stands.forEach((s, i) => { if (i !== 4) F.set(i, s.x, -GROUND, s.z, -Math.PI / 2); });
  const s2 = new THREE.DirectionalLight('#ff9a5c', 2.4); s2.castShadow = true; s2.shadow.mapSize.set(2048, 2048); s2.shadow.normalBias = .06; w.near.add(s2, s2.target);
  // apron traffic on the head-of-stand road
  const cars = ['tug', 'bus', 'fuel', 'cater', 'car', 'belt', 'push', 'bus', 'car', 'tug', 'cart', 'fuel'].map((n, i) => { const m = P.vehicle(n); w.near.add(m); return { m, lane: i % 2, v: 5 + r() * 4, o: r() * 580, st: i > 6 ? i - 7 : -1 }; });
  const smoke = Array.from({ length: 90 }, (_, i) => ({ x: 0, y: 0, z: 0, s: 1, i, cell: Math.floor(r() * 6), rot: r() * 6, sd: r(), side: i % 2 ? 1 : -1, a: 0 })), sm = makeClouds(cl, A2, smoke, { near: 2, soft: 2.1, fogged: false }); sm.U.lift.value = 2.4; w.near.add(sm);
  const LL = makeGlow([[4.3, -1.6, -1.2 + 5, 1, .95, .85, 9, 0], [-4.3, -1.6, 3.8, 1, .95, .85, 9, 0], [0, -2.6, 11.6, 1, .95, .85, 5, 0]], A2); craft.add(LL); LL.visible = false;
  const veil = Array.from({ length: 40 }, () => ({ x: (r() - .5) * 420, y: 0, z: 0, y0: 116 + r() * 60, dz: (r() - .5) * 500, s: 60 + r() * 120, cell: Math.floor(r() * 6), a: .8 })), vm = makeClouds(cl, A2, veil, { near: 30, fogged: false }); w.near.add(vm);
  act2 = { ...w, P, F, kt, e2, s2, cars, smoke, sm, LL, veil, vm, mirror: makeMirror(P.U), hide: [P.root.children[0], P.root.children[1], kt, P.city, P.streets] };
}
const second = buildKathmandu().catch(e => { console.error(e); });
if (shot) await second;

// ------------------------------------------------------------------ the shot list
// act one: azimuth (0 = south of the aircraft, looking north), elevation, distance, lens, frame shift x/y, target height
const s1 = track([[0, [-50, -5, 60, 33, .30, .06, 0]], [.09, [-40, -1, 56, 33, .20, .05, 0]], [.17, [2, 3, 78, 30, -.02, -.12, 0]], [.225, [10, 8, 74, 30, 0, -.12, 0]], [.30, [54, 30, 66, 32, .16, -.10, 0]], [.36, [30, 26, 84, 33, .06, -.03, 0]], [.42, [-20, 17, 98, 30, .05, -.05, -1.5]], [.53, [-52, 24, 92, 30, .06, -.05, -1.5]], [.59, [-78, 8, 62, 33, .16, .05, 0]], [.635, [-96, 2, 52, 36, .10, .08, 0]], [.69, [-104, -2, 40, 40, 0, 0, 0]]]);
const pitch = track([[0, [.02, -.05]], [.17, [0, 0]], [.30, [.02, -.16]], [.36, [0, 0]], [.58, [0, 0]], [.64, [.10, -.06]], [.69, [.12, 0]]]);
const boom = track([[.345, 0], [.43, 1], [.525, 1], [.592, 0]]);
// act two: camera offset from the aircraft (x east, y up, z behind), target offset, lens, shift, blend to the world shot
const s2 = track([[.67, [-30, -7, -48, 0, 0, 0, 34, .0, .0, 0]], [.705, [-34, -6, -42, 0, 0, 0, 33, .12, .02, 0]], [.74, [-17.5, -5.4, 22, -5, -2.2, -2, 41, .20, .10, 0]], [.772, [-18, -3.4, 18, -3, -2.2, -3, 39, .20, .08, 0]], [.80, [-24, -1.8, 13, 0, -1.2, -1, 38, .06, -.10, 0]], [.825, [-30, -1.6, -30, 0, -.6, -3, 36, .06, -.12, 0]], [.86, [-42, 3, -72, 0, 0, 0, 32, .1, -.10, 0]], [.905, [60, 34, 120, 0, 0, -10, 34, 0, 0, .55]], [.965, [60, 34, 120, 0, 0, -10, 34, .12, .08, 1]], [1, [60, 34, 120, 0, 0, -10, 34, .16, .08, 1]]]);
const wide = track([[.86, [120, 60, 420, -100, 0, -120]], [.955, [120, 92, 250, -225, 6, -350]], [1, [-40, 46, -10, -292, 9, -420]]]);
const path = track([[.66, 5200], [.70, 3150], [.735, 2250], [.77, 1500], [.80, 980], [.822, 850], [.86, 420], [.91, 60], [1, -160]]);
const gearT = track([[.70, 0], [.742, 1]]), flapT = track([[.695, 0], [.745, 1]]), altT = track([[0, 6940], [.42, 6940], [.58, 6700], [.68, 3100], [.76, 1420], [.80, 1338], [1, 1338]]);
const CUT = .682;

// ------------------------------------------------------------------ overlay
const chs = [...document.querySelectorAll('.ch')].map(e => ({ e, k: e.dataset.in.split(',').map(Number) }));
const LB = [['crown_fwd', 0, 2, 0, 'Crown panels', '3 sections', -90, -50], ['seats', 0, .6, -4, 'Cabin', '140 seats', 0, -190], ['fin', 0, 5, -1, 'Fin and rudder', '5.9 m tall', 70, -60], ['wbox_e_L', 0, 0, 0, 'Wing', '35.8 m span', 60, -70], ['containers', 0, 0, 6, 'Cargo hold', '6 containers', -150, 90], ['fan_L', 0, .9, 0, 'Fan', '18 blades', -90, 80], ['combustor_L', 0, 0, 0, 'Combustor', '1,500 °C', 90, 90], ['gear_main_L', 0, -1.6, 0, 'Main gear', '4 wheels', 70, 60], ['nose', 0, 0, 3, 'Flight deck', '2 pilots', -110, 60]];
const svg = $('#lab svg'), labs = LB.map(l => { const d = document.createElement('div'); d.innerHTML = `<b></b><span></span>`; d.children[0].textContent = l[4]; d.children[1].textContent = l[5]; $('#lab').append(d); const g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); g.innerHTML = '<path/><circle r="3"/>'; svg.append(g); const o = K.P[l[0]], m = o.children.find(c => c.isMesh || c.name.endsWith('_m')); if (m && !/gear|containers|seats|fin/.test(l[0])) { const b = new THREE.Box3().setFromObject(m), c = b.getCenter(new V3()); o.updateWorldMatrix(true, false); o.worldToLocal(c); l[1] = c.x; l[2] = c.y; l[3] = c.z; } return { l, d, g, o }; });
const dim = document.createElementNS('http://www.w3.org/2000/svg', 'g'); dim.innerHTML = '<path/>'; svg.append(dim); const dimT = document.createElement('div'); dimT.innerHTML = '<b>37.57 m</b>'; $('#lab').append(dimT);
const tv = new V3(), proj = o => { o.project(cam); return [(o.x * .5 + .5) * innerWidth, (-o.y * .5 + .5) * S.h]; };
const tape = $('#tape svg'); tape.innerHTML = Array.from({ length: 81 }, (_, i) => `<g transform="translate(0 ${-i * 30})"><path d="M${i % 5 ? 56 : 46} 0H66" stroke="#A8D9FF" stroke-opacity=".7"/>${i % 5 ? '' : `<text x="0" y="4" fill="#dcebfa">${(i * 100).toLocaleString('en')}</text>`}</g>`).join('');
let fold = -1;
function overlay(p, t) {
  for (const { e, k } of chs) { const a = k[0] === 0 && k[1] === 0 ? 1 - smooth(k[2], k[3], p) : smooth(k[0], k[1], p) * (1 - smooth(k[2], k[3], p)); const y = (1 - smooth(k[0], k[1] || .0001, p)) * (k[1] ? 34 : 0) - smooth(k[2], k[3], p) * 34; e.style.opacity = a; e.style.visibility = a < .01 ? 'hidden' : 'visible'; e.style.transform = `translate3d(0,${reduced ? 0 : y}px,0)`; }
  const alt = altT(p); $('#an').textContent = Math.round(alt).toLocaleString('en'); tape.style.transform = `translateY(${alt / 100 * 30 + tape.clientHeight / 2}px)`;
  const la = smooth(.425, .45, p) * (1 - smooth(.52, .535, p)), k = small ? .5 : 1; labs.forEach((q, i) => { const a = clamp(la * 3 - i * .22) * (small && i % 2 ? 0 : 1); q.d.style.opacity = a; q.g.style.opacity = a; if (a < .01) return; q.o.localToWorld(tv.set(q.l[1], q.l[2], q.l[3])); const [x, y] = proj(tv), dx = q.l[6] * k, dy = q.l[7] * k, rt = dx < 0 ? x + dx < 140 && x < innerWidth / 2 && !small : x + dx < innerWidth - 150, X = rt ? x + Math.abs(dx) : Math.max(x - Math.abs(dx), small ? 130 : 140), Y = clamp(y + dy, 90, S.h - 70); q.g.firstChild.setAttribute('d', `M${x} ${y}L${X} ${Y}h${rt ? 16 : -16}`); q.g.lastChild.setAttribute('cx', x); q.g.lastChild.setAttribute('cy', y); q.d.style.transform = `translate(${rt ? X + 24 : X - 24}px,${Y}px) translate(${rt ? 0 : -100}%,-50%)`; q.d.style.textAlign = rt ? 'left' : 'right'; });
  const da = smooth(.15, .175, p) * (1 - smooth(.205, .23, p)); dim.style.opacity = da; dimT.style.opacity = da; if (da > .01) { const a = proj(craft.localToWorld(tv.set(0, -6.6, 16.6))), b = proj(craft.localToWorld(tv.set(0, -6.6, -20.97))), w = smooth(.15, .18, p), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], A1 = [lerp(m[0], a[0], w), lerp(m[1], a[1], w)], B1 = [lerp(m[0], b[0], w), lerp(m[1], b[1], w)]; dim.firstChild.setAttribute('d', `M${A1[0]} ${A1[1] - 8}v16M${A1}L${B1}M${B1[0]} ${B1[1] - 8}v16`); dimT.style.transform = `translate(${m[0]}px,${m[1] + 22}px) translate(-50%,-50%)`; }
}

// ------------------------------------------------------------------ frame
let time = 0, last = 0, intro = shot || reduced ? 1 : 0, started = false, travel = 0; const look = new V3(), pos = new V3(), q = new V3();
function lens(fov, sx, sy) { const asp = S.w / S.h, f = asp < 1 ? 2 * Math.atan(Math.tan(fov * Math.PI / 360) * Math.min(1.75, 1 / asp * 1.02)) * 180 / Math.PI : fov; for (const c of [cam, fcam]) { c.fov = f; c.updateProjectionMatrix(); c.projectionMatrix.elements[8] = -sx * (asp < 1 ? .12 : 1); c.projectionMatrix.elements[9] = -(asp < 1 ? sy + .12 : sy); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); } }
function aim() { cam.position.copy(pos); cam.lookAt(look); fcam.position.copy(cam.position); fcam.quaternion.copy(cam.quaternion); cam.updateMatrixWorld(); fcam.updateMatrixWorld(); }
let mode = 0;
function frame(p, dt) {
  time += dt; const mx = mouse.x, my = mouse.y; let two = p > CUT; if (two && !act2) { two = false; p = CUT - .002; }
  const cloudIn = smooth(.625, .672, p) * (1 - smooth(.692, .716, p)); S.post.fade.value = cloudIn; S.post.fadeCol.value.setRGB(...(two ? [.42, .44, .53] : [.60, .60, .66])); K.spin(dt * (p > .8 ? 9 : 16));
  if (!two) {
    if (mode !== 1) { mode = 1; near.add(craft); K.env(env.texture, 1); K.u.glow.value = .5; if (act2) act2.LL.visible = false; shadowBox(34, 90); }
    const [az, el, d, fov, sx, sy, ty] = s1(p), [px, rz] = pitch(p), ex = boom(p), i = 1 - (1 - intro) ** 3; travel += dt * 38;
    craft.rotation.set(px + Math.sin(time * .5) * .006, -Math.PI / 2, rz + Math.sin(time * .37) * .012, 'YXZ'); craft.position.set((1 - i) * 62, Math.sin(time * .6) * .25 - (1 - i) * 6, (1 - i) * -10); K.pose({ explode: ex, gear: ex > .02 ? smooth(.02, .3, ex) : 0, flaps: 0 });
    const a = (az + mx * 5) * Math.PI / 180, e = (el - my * 3.5) * Math.PI / 180, D = d * (1 + ex * .08); pos.set(Math.sin(a) * Math.cos(e) * D, Math.sin(e) * D + ty, Math.cos(a) * Math.cos(e) * D); look.set(0, ty, 0); lens(fov, sx, sy); aim();
    sun.position.copy(A.sunDir.value).multiplyScalar(90); const thin = 1 - .97 * smooth(.34, .40, p) * (1 - smooth(.55, .60, p)), dive = smooth(.59, .66, p);
    for (const c of puffs) { c.x = (c.x0 + travel + p * 2600) % 900 - 450; const edge = smooth(450, 330, Math.abs(c.x)); c.a = c.a0 * edge * thin; } puffM.sort(cam); puffM.position.y = dive * 40;
    bankM.visible = p < .10; if (bankM.visible) { for (const c of bank) { c.x = c.x0 + (1 - i) * -28 + i * 34 + time * 1.2 + p * 900; c.a = c.a0 * (1 - smooth(.02, .09, p)); } bankM.sort(cam); }
    ter.updateShadow(); ter.position.x = -POS[0] + 1800 * (1 - Math.exp(-travel / 3000)) + p * 1500; seaM.position.x = ter.position.x; if (Math.random() < .1 || shot) seaM.sort(fcam);
    S.post.exposure.value = 1.08 + ex * .25; S.post.bloom.value = .5; dimQ.material.uniforms.a.value = ex * .80; S.render([{ scene: far, camera: fcam }, { scene: dimS, camera: fcam }, { scene: near, camera: cam }], time);
  } else {
    const W = act2; if (mode !== 2) { mode = 2; W.near.add(craft); K.env(W.e2.texture, 1.05); K.u.glow.value = 3.2; W.LL.visible = true; const c = W.s2.shadow.camera; c.left = c.bottom = -60; c.right = c.top = 60; c.near = 1; c.far = 600; c.updateProjectionMatrix(); }
    const z = path(p), down = p >= .80, y = Math.max(-GROUND, -GROUND + (z - 980) * .052), fl = smooth(.765, .80, p) * .055, nose = down ? .055 * (1 - smooth(.80, .83, p)) : fl; craft.position.set(0, y, z); craft.rotation.set(-nose + (down ? 0 : .012), Math.PI, 0, 'YXZ'); K.pose({ gear: gearT(p), flaps: flapT(p) }); K.roll(down ? -(980 - z) / .585 : 0);
    const v = s2(p), w = wide(Math.max(p, .86)), b = v[9]; pos.set(v[0], v[1] + y, v[2] + z); look.set(v[3], v[4] + y, v[5] + z); q.set(w[0], w[1], w[2]); pos.lerp(q, b); q.set(w[3], w[4], w[5]); look.lerp(q, b); const sway = b > .5 ? 9 : 1.4; pos.x += mx * sway; pos.y = Math.max(.9, pos.y - my * sway * .5); lens(v[6], v[7], v[8]); aim();
    W.s2.target.position.set(lerp(0, -240, b), 0, lerp(z, -380, b)); W.s2.position.copy(W.s2.target.position).addScaledVector(A2.sunDir.value, 300); const sb = lerp(50, 260, b), c = W.s2.shadow.camera; if (Math.abs(c.right - sb) > 1) { c.left = c.bottom = -sb; c.right = c.top = sb; c.updateProjectionMatrix(); }
    W.sm.visible = p > .795 && p < .87; if (W.sm.visible) { for (const s of W.smoke) { const z0 = 980 - Math.floor(s.i / 2) * 3.2, g = (z0 - z - .3) / 70; s.a = g > 0 ? .6 * Math.exp(-g * 1.5) * smooth(0, .03, g) : 0; s.x = s.side * 3.8 * (1 + g * .6) + (s.sd - .5) * 3 * g; s.y = .5 + g * 2.6 * (1 + s.sd); s.z = z0 + 1.2 - g * 14; s.s = 3 + g * 15; } W.sm.sort(cam); }
    W.vm.visible = p < .75; if (W.vm.visible) { for (const s of W.veil) { s.y = s.y0; s.z = 2600 + s.dz * 1.6; } W.vm.sort(cam); }
    for (const c of W.cars) { if (c.st >= 0) { const s = W.P.stands[c.st % 8 === 4 ? 5 : c.st % 8]; c.m.position.set(s.x + 6 - c.st, 0, s.z - 8); c.m.rotation.y = 1.2; continue; } const u = (c.o + time * c.v) % 580; c.m.position.set(c.lane ? -324.5 : -328.5, 0, c.lane ? -720 + u : -140 - u); c.m.rotation.y = c.lane ? 0 : Math.PI; }
    W.P.glow.U.time.value = time; for (const g of [W.P.glow, W.P.streets, W.LL]) g.material.uniforms.hpx.value = R.domElement.height; W.LL.material.uniforms.gain.value = 1 - .6 * smooth(.86, .95, p);
    if (y < 60) W.mirror(R, [W.far, W.near], cam, W.hide);
    S.post.exposure.value = 1.22; S.post.bloom.value = .7; S.render([{ scene: W.far, camera: fcam }, { scene: W.near, camera: cam }], time);
  }
  overlay(p, time);
}
function loop(now) { const dt = Math.min(.05, (now - last) / 1000 || .016); last = now; if (started) intro = Math.min(1, intro + dt / 4.2); mouse.update(dt); scr.update(dt); if (scrollY < $('#film').offsetHeight + 50) { frame(scr.p, reduced ? 0 : dt); S.adapt(dt); } requestAnimationFrame(loop); }

for (const b of document.querySelectorAll('nav [data-p]')) b.onclick = () => scr.to(+b.dataset.p); $('#see').onclick = () => $('#open').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); $('.logo').onclick = $('#again').onclick = e => { e.preventDefault(); scrollTo({ top: 0, behavior: 'auto' }); };
// cabin ambience, synthesised: filtered noise plus a low engine tone, following the film
let au; $('#snd').onclick = async e => { const on = e.target.getAttribute('aria-pressed') !== 'true'; try { if (!au) { const c = new AudioContext(), n = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), d = n.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { b = (b + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.2; } const s = c.createBufferSource(); s.buffer = n; s.loop = true; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; const g = c.createGain(); g.gain.value = 0; const o = c.createOscillator(), og = c.createGain(); o.frequency.value = 86; og.gain.value = .035; o.connect(og).connect(g); s.connect(f).connect(g).connect(c.destination); s.start(); o.start(); au = { c, g, f, o }; setInterval(() => { const p = scr.p; f.frequency.setTargetAtTime(p > .8 ? 260 : 420 + 500 * smooth(.6, .7, p), c.currentTime, .4); o.frequency.setTargetAtTime(p > .8 ? 58 : 86, c.currentTime, .6); }, 200); } await au.c.resume(); au.g.gain.setTargetAtTime(on ? .5 : 0, au.c.currentTime, .5); e.target.setAttribute('aria-pressed', on); e.target.textContent = on ? 'Sound on' : 'Sound off'; } catch { e.target.textContent = 'Sound unavailable'; } };

const first = document.querySelector('.ch'); if (!shot && !reduced) { [...first.children].forEach((c, i) => { c.classList.add('on1'); c.style.opacity = 0; c.style.transform = 'translateY(40px)'; c.style.transitionDelay = 1.6 + i * .35 + 's'; }); }
await R.compileAsync?.(near, cam); frame(scr.p, .016); $('#pc').textContent = '100%'; document.documentElement.classList.add('ready'); started = true; requestAnimationFrame(() => [...first.children].forEach(c => { c.style.opacity = ''; c.style.transform = ''; }));
const nv_ = document.querySelector('nav'), past = () => nv_.classList.toggle('past', scrollY > $('#film').offsetHeight - 80); addEventListener('scroll', past, { passive: true }); past();
if (shot) window.__shot = p => { if (p > 1) return; frame(p, .016); frame(p, .016); }; else requestAnimationFrame(loop);
