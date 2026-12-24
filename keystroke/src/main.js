import { THREE, clamp, lerp, smooth, roomLight, FOG, FONT } from './util.js';
import { RATIO, SKIN } from './scale.js';
import { makeLetter, KEYS } from './letter.js';
import { STOPS, SCRIPT } from './story.js';
import { SHOT, sky, dustTint, shadeTint, lightTint, darkInk } from './shot.js';
import { STUDIO } from './hdri.js';
import { createDust } from './burst.js';
import { createPost } from './post.js';
import { createAudio } from './audio.js';
import { createQuality, readDevice, readRefresh, LEVELS } from './quality.js';
import { loadReflection, budget } from './baked.js';
import { createRoom, SPOTS } from './stages/room.js';
import { createPixels } from './stages/pixels.js';
import { createBrowser } from './stages/browser.js';
import { createSystem } from './stages/system.js';
import { createChip } from './stages/chip.js';
import { createWires } from './stages/wires.js';
import { createByte } from './stages/byte.js';
import { createTransistor } from './stages/transistor.js';
import { createSend } from './send/send.js';
import { CITIES, home, farFrom } from './send/cities.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');
const still = new URLSearchParams(location.search).has('still');

const D = 10; // in the fall the camera never moves closer than this; the world grows instead
const REST = -0.2; // the depth of the room, measured the same way

// ---------- the picture ----------
const view = $('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: view,
    powerPreference: 'high-performance',
    antialias: false,
    stencil: false,
  });
} catch {
  document.body.classList.add('no-3d');
  throw new Error('WebGL is not available');
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;
const scene = new THREE.Scene();
scene.background = new THREE.Color();
scene.fog = new THREE.Fog(0, 5, 40);
const camera = new THREE.PerspectiveCamera(40, 1, 0.06, 420);
const sun = new THREE.DirectionalLight('#fff6ec', 0);
sun.position.set(-9, 11, 17);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.radius = 3;
sun.shadow.normalBias = 0.03;
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 60 });
const fill = new THREE.HemisphereLight('#ffffff', '#c9c9c9', 0);
fill.position.set(0, 0.3, 1);
scene.add(sun, sun.target, fill);

const post = createPost(renderer);
const audio = createAudio();
const gl = renderer.getContext();
const device = readDevice(gl);
budget.small = device.phone || (device.memory > 0 && device.memory <= 4);

const quality = createQuality({
  device,
  apply(q) {
    post.configure(q);
    if (sun.shadow.mapSize.x !== q.shadow) {
      sun.shadow.mapSize.set(q.shadow, q.shadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    resize();
    showSettings();
  },
});

// ---------- loading ----------
const pmrem = new THREE.PMREMGenerator(renderer);
const studio = roomLight(pmrem, STUDIO);
await Promise.race([
  Promise.all([document.fonts.load(`600 40px ${FONT}`), document.fonts.load(`700 40px ${FONT}`)]),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});
let room;
let reflect;
try {
  [room, ...reflect] = await Promise.all([
    createRoom((k) => ($('loading').textContent = `Opening the room… ${Math.round(k * 100)}%`)),
    loadReflection(pmrem, 'room-env-day.webp', 12),
    loadReflection(pmrem, 'room-env-night.webp', 12),
  ]);
} catch (e) {
  $('loading').textContent = 'The room did not load. Check your connection and reload the page.';
  throw e;
}

const transistor = createTransistor();
const stages = [
  room,
  createPixels(),
  createBrowser(),
  createSystem(),
  createChip(),
  createWires(),
  createByte(),
  transistor,
];
for (const s of stages) scene.add(s.group);
const dust = createDust();
scene.add(dust.mesh);

// the room is turned so that the screen faces the camera; reflections have to turn with it
const envEuler = (() => {
  const toPicture = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);
  const back = new THREE.Matrix4().makeRotationFromQuaternion(room.world.quaternion).invert();
  const e = new THREE.Euler().setFromRotationMatrix(toPicture.multiply(back), 'XYZ');
  return [-e.x, -e.y, -e.z];
})();
Object.assign(post.air, {});
post.air.sun.value.fromArray(room.info.sun);
post.air.shade.value.fromArray(room.info.shade);
post.air.aim.value.set(0.38, -0.2, -0.9).normalize();
post.air.window_.value.fromArray(room.info.window);
post.air.wall.value = room.info.wall;

// ---------- state ----------
let mode = 'room'; // room, fall, rise, send, back
let letter = makeLetter('k');
let clock = 0;
let handsOff = 0; // seconds since the visitor last steered
let playing = true;
let goal = null; // a stop someone asked for
let pulse = 0;
let gate = 0;
let gateAt = Infinity;
let grabbed = null; // the stage a drag is acting on
let pointing = 0;
let sound = true;
const hold = { code: '', at: 0, k: 0, char: '' };
// what a blow does to the picture
const blow = { ring: 9, power: 0, flash: 0, shake: 0 };
const flashTint = new THREE.Color();
const orbit = { x: 0, y: 0, tx: 0, ty: 0, hx: 0, hy: 0 };

const origin = home();
let goalCity =
  CITIES.find((c) => c.name === quality.set.city && c.name !== origin.name) ?? farFrom(origin);
room.setCity(goalCity.name);

const send = createSend({ renderer, pmrem, room, scene, origin });
send.setCity(goalCity);

/** The two journeys. `at` is how far along we are, `v` how fast. */
const TRIPS = {
  fall: {
    stops: STOPS,
    script: SCRIPT,
    start: REST,
    end: STOPS.at(-1).hold,
    chord: (u) => clamp(Math.round(u), 0, 8),
    // the boundaries: [depth, sound, power, flash, colour]
    breaks: [
      [0.72, 2, 0.45, 0.12, '#ffffff'],
      [1.56, 1, 1, 0.5, '#bfe6ff'],
      [2.56, 3, 0.9, 0.35, '#7fb0ff'],
      [3.56, 4, 0.9, 0.35, '#ffd27a'],
      [4.54, 5, 1.1, 0.6, '#ff9a4a'],
      [5.56, 6, 0.9, 0.45, '#ffb070'],
      [6.56, 7, 1.1, 0.7, '#8fb4ff'],
    ],
  },
  send,
};
let trip = TRIPS.fall;
let at = REST;
let v = 0;

function dark() {
  if (quality.set.time !== 'auto') return quality.set.time === 'night';
  const h = new Date().getHours();
  return h < 6 || h >= 19;
}
room.setNight(dark(), true);

// ---------- your eyes ----------
// In the room you can look anywhere and walk to a few places.
const eye = {
  spot: 'seat',
  at: new THREE.Vector3(),
  yaw: 0,
  pitch: 0,
  tyaw: 0,
  tpitch: 0,
  lean: 0,
  tlean: 0,
  walk: null,
  spin: 0,
  focus: 1,
};
function facing(spot) {
  const s = SPOTS[spot];
  const tall = camera.aspect < 0.8;
  const from = new THREE.Vector3(...s.eye);
  // a narrow window has to stand further back to see the whole monitor
  if (spot === 'seat') from.y -= tall ? 0.34 : clamp(1.55 - camera.aspect, 0, 0.8) * 0.75;
  if (spot === 'seat' && tall) from.z += 0.08;
  const d = new THREE.Vector3(...s.look).sub(from);
  return { from, yaw: Math.atan2(-d.x, d.y), pitch: Math.atan2(d.z, Math.hypot(d.x, d.y)) };
}
function goSpot(name, now = false) {
  const f = facing(name);
  // turn the short way round
  const turn =
    ((((f.yaw - eye.tyaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
  eye.spot = name;
  if (now || calm.matches) {
    eye.at.copy(f.from);
    eye.yaw = eye.tyaw = f.yaw;
    eye.pitch = eye.tpitch = f.pitch;
    eye.lean = eye.tlean = 0;
    eye.walk = null;
  } else {
    eye.walk = {
      k: 0,
      a: eye.at.clone(),
      b: f.from,
      yaw: [eye.yaw, eye.tyaw + turn],
      pitch: [eye.pitch, f.pitch],
      lean: eye.lean,
      time: 0.9 + eye.at.distanceTo(f.from) * 0.5,
    };
    audio.tick(3, 0.12);
  }
  for (const b of document.querySelectorAll('#places button'))
    b.setAttribute('aria-current', String(b.dataset.spot === name));
}
const qRoom = new THREE.Quaternion();
const roomPose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
const mLook = new THREE.Matrix4();
const dir = new THREE.Vector3();
const UP = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Vector3();
/** Room metres to scene units, for a room drawn as it is at rest. */
function toScene(p, into) {
  const s = RATIO ** REST;
  return into
    .copy(p)
    .multiplyScalar(room.METRE)
    .applyQuaternion(room.world.quaternion)
    .add(room.world.position)
    .multiplyScalar(s);
}
function poseFrom(p, yaw, pitch, roll, out) {
  dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch));
  mLook.lookAt(ZERO, dir, UP);
  qRoom.setFromRotationMatrix(mLook);
  if (roll)
    qRoom.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll));
  toScene(p, out.p);
  out.q.copy(room.world.quaternion).multiply(qRoom);
  return out;
}
const eyeNow = new THREE.Vector3();
function updateEye(dt) {
  const w = eye.walk;
  if (w) {
    w.k = Math.min(1, w.k + dt / w.time);
    const k = w.k * w.k * w.k * (w.k * (w.k * 6 - 15) + 10);
    eye.at.lerpVectors(w.a, w.b, k);
    eye.at.z +=
      Math.sin(k * Math.PI) * 0.1 * w.a.distanceTo(w.b) + Math.abs(Math.sin(k * 9)) * 0.008;
    eye.yaw = eye.tyaw = lerp(w.yaw[0], w.yaw[1], k);
    eye.pitch = eye.tpitch = lerp(w.pitch[0], w.pitch[1], k);
    eye.lean = eye.tlean = w.lean * (1 - k);
    if (w.k === 1) {
      eye.tyaw = eye.yaw =
        ((((eye.yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      eye.walk = null;
    }
  } else {
    const e = 1 - Math.exp(-dt * 9);
    if (!drag) {
      eye.tyaw += eye.spin * dt;
      eye.spin *= Math.exp(-dt * 4);
    }
    eye.yaw += (eye.tyaw - eye.yaw) * e;
    eye.pitch += (eye.tpitch - eye.pitch) * e;
    eye.lean += (eye.tlean - eye.lean) * (1 - Math.exp(-dt * 7));
  }
  const live = calm.matches ? 0 : 1;
  orbit.x += (orbit.hx - orbit.x) * (1 - Math.exp(-dt * 4));
  orbit.y += (orbit.hy - orbit.y) * (1 - Math.exp(-dt * 4));
  const [sy, cy] = [Math.sin(eye.yaw), Math.cos(eye.yaw)];
  const side = orbit.x * 0.09 * live;
  eyeNow.copy(eye.at);
  // the head moves a little with the pointer, and breathes
  eyeNow.x += cy * side - sy * Math.cos(eye.pitch) * eye.lean;
  eyeNow.y += sy * side + cy * Math.cos(eye.pitch) * eye.lean;
  eyeNow.z +=
    -orbit.y * 0.05 * live + Math.sin(clock * 0.9) * 0.0022 * live + Math.sin(eye.pitch) * eye.lean;
  // stay out of the walls and the desk
  eyeNow.x = clamp(eyeNow.x, room.info.left + 0.2, room.info.right - 0.2);
  eyeNow.y = clamp(eyeNow.y, room.info.back + 0.25, room.info.wall - 0.3);
  eyeNow.z = Math.max(eyeNow.z, 0.12);
  return poseFrom(
    eyeNow,
    eye.yaw + side * 0.35,
    clamp(eye.pitch + orbit.y * 0.02 * live, -1.3, 1.3),
    Math.sin(clock * 0.6) * 0.0016 * live,
    roomPose,
  );
}

/** What the lens settles on: the first thing straight ahead, found from a few plain boxes. */
function lookedAt() {
  const I = room.info;
  let t = 9;
  const hit = (k, test) => {
    if (
      k > 0.05 &&
      k < t &&
      (!test || test(eyeNow.x + dir.x * k, eyeNow.y + dir.y * k, eyeNow.z + dir.z * k))
    )
      t = k;
  };
  const [mx, my, mz] = I.monitor.at;
  hit(
    (my - eyeNow.y) / dir.y,
    (x, y, z) => Math.abs(x - mx) < 0.3 && z > mz - 0.05 && z < mz + 0.4,
  );
  hit(-eyeNow.z / dir.z, (x, y) => Math.abs(x) < 1 && y > -0.4 && y < I.wall);
  hit(((dir.y > 0 ? I.wall : I.back) - eyeNow.y) / dir.y);
  const [wx, wz] = [eyeNow.x + dir.x * t, eyeNow.z + dir.z * t];
  const [x0, x1, z0, z1] = I.window;
  // through the window: half way between the frame and the street
  if (dir.y > 0 && t > 0.05 && wx > x0 && wx < x1 && wz > z0 && wz < z1 && t < 9) t *= 1.8;
  hit(((dir.x > 0 ? I.right : I.left) - eyeNow.x) / dir.x);
  hit(((dir.z > 0 ? I.ceil : I.floor) - eyeNow.z) / dir.z);
  return t;
}

// ---------- letters and journeys ----------
function setLetter(char, code) {
  letter = makeLetter(char, code);
  for (const s of stages) s.setLetter(letter);
  audio.setLetter(letter);
  $('letter').textContent = char === ' ' ? '␣' : char;
  if (mode === 'fall' && at > 6.85) {
    if (gate !== letter.bit5) {
      audio.switchTo(letter.bit5);
      strike(0.35, letter.bit5 ? 0.16 : 0.03, '#ffc070');
    }
    gate = letter.bit5;
    gateAt = Infinity;
  }
  caption(true);
  actions();
}

/** A blow: a ring runs through the picture, the camera jolts, light flares. */
function strike(power, flash, tint = '#ffffff') {
  if (calm.matches) return;
  blow.ring = 0;
  blow.power = power;
  blow.flash = flash;
  blow.shake = Math.max(blow.shake, power * quality.set.motion);
  flashTint.set(tint);
}
send.strike = strike;
send.onRing = () => audio.ring();

function crossings(before, now) {
  if (before === now || calm.matches) return;
  for (const [d, sfx, power, flash, tint] of trip.breaks) {
    if (before < d && now >= d) {
      audio.hit(sfx, clamp(0.6 + v * 0.7));
      strike(power, flash, tint);
    } else if (before >= d && now < d) {
      strike(power * 0.45, flash * 0.4, tint);
      if (Math.abs(v) < 2.6) audio.hit(sfx, 0.35);
    }
  }
  if (now > before)
    for (const s of trip.stops)
      if (s.hold && s.hold < trip.end - 0.8 && before < s.hold + 0.13 && now >= s.hold + 0.13)
        audio.riser(clamp(0.4 / Math.max(v, 0.2), 0.5, 2));
}

const from = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 40 }; // where we left from
function depart(name) {
  trip = TRIPS[name];
  mode = name;
  at = trip.start;
  v = 0;
  playing = true;
  goal = null;
  handsOff = 9;
  $('play').textContent = calm.matches ? 'Next' : 'Pause';
  orbit.tx = orbit.ty = orbit.x = orbit.y = 0;
  from.p.copy(camera.position);
  from.q.copy(camera.quaternion);
  from.fov = camera.fov;
  document.body.classList.add('away');
  document.body.classList.remove('settings');
  buildRail();
  shown = -1;
  caption(true);
  if (calm.matches) goTo(1);
}
/** Fall into letter `i` of the message, or the last one. */
function fall(i) {
  if (mode !== 'room') return;
  audio.start();
  if (!room.text) {
    room.write(letter.char);
  }
  const slots = room.slots();
  let n = i ?? slots.length - 1;
  if (slots[n].char === ' ' && i === undefined) {
    const k = slots.findLastIndex((s) => s.char !== ' ');
    if (k >= 0) n = k;
  }
  setLetter(slots[n].char);
  room.choose(n);
  hold.k = 0;
  hold.code = '';
  strike(0.5, 0.2);
  audio.launch();
  depart('fall');
}
let sending = false;
async function sendIt() {
  if (mode !== 'room' || sending || !room.text.trim()) return;
  audio.start();
  sending = true;
  document.body.classList.add('busy');
  try {
    await send.prepare(room.text.trim());
  } catch (e) {
    console.error(e);
    document.body.classList.remove('moved');
    $('hint2').textContent =
      'The journey did not load. Check your connection and press Send again.';
    return;
  } finally {
    sending = false;
    document.body.classList.remove('busy');
  }
  if (mode !== 'room') return;
  strike(0.4, 0.16, '#ffd9a0');
  audio.launch();
  depart('send');
}

function comeBack() {
  if (mode !== 'fall' && mode !== 'send') return;
  mode = mode === 'fall' ? 'rise' : 'back';
  goal = null;
  pulse = 0;
  backFrom = at;
  backT = 0;
  if (calm.matches) cut(trip.start);
}
let backFrom = 0;
let backT = 0;

function goTo(i) {
  if (mode !== 'fall' && mode !== 'send') return;
  if (i === 0) return comeBack();
  if (calm.matches) return cut(trip.stops[i].hold);
  goal = trip.stops[i].hold;
}

/** Reduced motion: change stage behind a short fade instead of flying there. */
function cut(to) {
  const el = $('veil');
  el.classList.add('on');
  setTimeout(() => {
    at = to;
    v = 0;
    if (to <= trip.start) land();
    el.classList.remove('on');
  }, 260);
}

function land() {
  const was = trip === send ? 'send' : 'fall';
  at = REST;
  v = 0;
  mode = 'room';
  goal = null;
  gate = 0;
  gateAt = Infinity;
  document.body.classList.remove('away');
  room.unchoose();
  goSpot('seat', true);
  if (was === 'send') {
    send.landed();
    room.setThread(send.thread());
    room.setText('');
    if (send.done) setTimeout(() => audio.chime(), 500);
  }
  audio.keyUp();
  trip = TRIPS.fall;
  actions();
}

// ---------- words on screen ----------
const rail = $('rail');
let railButtons = [];
let shown = -1;
function buildRail() {
  rail.innerHTML = trip.stops
    .map(
      (s, i) =>
        `<li><button type="button" id="stop-${i}" data-i="${i}"><b>${s.name}</b><i></i></button></li>`,
    )
    .join('');
  railButtons = [...rail.querySelectorAll('button')];
}
buildRail();
rail.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) goTo(+b.dataset.i);
});

/** Depth as a share of the rail, whose stops are evenly spaced. */
function railAt(d) {
  const s = trip.stops;
  let i = 0;
  while (i < s.length - 2 && d > s[i + 1].hold) i++;
  const [a, b] = [i ? s[i].hold : trip.start, s[i + 1].hold];
  return clamp((i + (d - a) / (b - a)) / (s.length - 1));
}
function caption(force) {
  if (mode === 'room') {
    $('story').classList.remove('on');
    shown = 0;
    return;
  }
  const S = trip.stops;
  let i = 0;
  S.forEach((s, j) => Math.abs(at - s.hold) < Math.abs(at - S[i].hold) && (i = j));
  const past = at - S[i].hold;
  const near = i > 0 && past > -0.1 && past < (S[i].leave ?? 0.25);
  $('story').classList.toggle('on', near && (mode === 'fall' || mode === 'send'));
  if (i !== shown) {
    railButtons.forEach((b, j) => b.setAttribute('aria-current', j === i ? 'step' : 'false'));
    $('size').textContent = S[i].size;
  }
  if (i !== shown || force) {
    shown = i;
    const last = i === S.length - 1;
    const [t, p, touch] = trip === send ? send.script(i) : SCRIPT[i](letter);
    if (i) {
      $('title').textContent = t;
      $('text').textContent = p;
      $('touch').textContent = touch ?? '';
    }
    $('flip').hidden = !(trip === TRIPS.fall && i === 7 && letter.twin);
    if (letter.twin) $('flip').textContent = `Switch to ${letter.twin}`;
    $('up').hidden = !last;
    $('up').textContent = trip === send ? 'Bring back the reply' : 'Rise back to the desk';
    $('credit').hidden = !last;
  }
}
/** The two things you can do from the desk. */
function actions() {
  const t = room.text.trim();
  const c = [...t].at(-1) ?? letter.char;
  $('dive').textContent = `Fall into ${c}`;
  $('send').disabled = !t;
  $('letter').textContent = c;
}

function setPlaying(on) {
  playing = on;
  if (on) goal = null;
  $('play').textContent = on ? 'Pause' : 'Play';
}
$('play').addEventListener('click', () => {
  if (calm.matches) return goTo(Math.min(trip.stops.length - 1, shown + 1));
  if (!playing && at > trip.end - 0.05) return comeBack();
  setPlaying(!playing);
});
$('home').addEventListener('click', comeBack);
$('up').addEventListener('click', comeBack);
$('dive').addEventListener('click', () => fall());
$('send').addEventListener('click', sendIt);
$('flip').addEventListener('click', () => {
  const code = letter.code;
  setLetter(letter.twin, code);
  audio.keyDown();
});
$('places').innerHTML = Object.entries(SPOTS)
  .map(
    ([id, s]) =>
      `<button type="button" id="go-${id}" data-spot="${id}" aria-current="${id === 'seat'}">${s.name}</button>`,
  )
  .join('');
$('places').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && mode === 'room') goSpot(b.dataset.spot);
});
const volume = $('volume');
volume.value = Math.round(audio.level * 100);
const setVolume = (x) => {
  audio.setLevel(x);
  volume.value = Math.round(audio.level * 100);
};
volume.addEventListener('input', () => setVolume(volume.value / 100));

// ---------- settings ----------
const cityPick = $('city');
cityPick.innerHTML = CITIES.filter((c) => c.name !== origin.name)
  .map((c) => `<option>${c.name}</option>`)
  .join('');
cityPick.value = goalCity.name;
function setCity(name) {
  goalCity = CITIES.find((c) => c.name === name) ?? goalCity;
  room.setCity(goalCity.name);
  send.setCity(goalCity);
  cityPick.value = goalCity.name;
  quality.change({ city: goalCity.name });
}
cityPick.addEventListener('change', () => setCity(cityPick.value));
const NAMES = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };
function showSettings() {
  const s = quality.set;
  const q = quality.now();
  for (const b of $('levels').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.level === s.level));
  for (const b of $('times').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.dataset.time === s.time));
  $('sharp').value = s.sharp * 100;
  $('motion').value = s.motion * 100;
  for (const k of ['dof', 'glow', 'air', 'fps']) $(k).checked = s[k];
  const d = device;
  $('device').textContent = [
    d.gpu,
    d.cores && `${d.cores} processor cores`,
    `${d.screen[0]} × ${d.screen[1]} screen at ${d.hz} Hz`,
  ]
    .filter(Boolean)
    .join(', ');
  $('picked').textContent =
    s.level === 'auto'
      ? `Automatic chose ${NAMES[q.level]} for this device.`
      : `Set to ${NAMES[q.level]}. Automatic would choose ${NAMES[quality.auto]}.`;
  $('drawn').textContent = `Drawing ${view.width} × ${view.height} pixels`;
  document.body.classList.toggle('fps', s.fps);
}
const openSettings = (on) => {
  document.body.classList.toggle('settings', on);
  $('gear').setAttribute('aria-expanded', String(on));
  if (on) {
    showSettings();
    $('close').focus({ preventScroll: true });
  } else if ($('panel').contains(document.activeElement)) $('gear').focus();
};
$('gear').addEventListener('click', () =>
  openSettings(!document.body.classList.contains('settings')),
);
$('close').addEventListener('click', () => openSettings(false));
$('levels').addEventListener('click', (e) => {
  const l = e.target.closest('button')?.dataset.level;
  if (l) quality.change({ level: l });
});
$('times').addEventListener('click', (e) => {
  const t = e.target.closest('button')?.dataset.time;
  if (!t) return;
  quality.change({ time: t });
  room.setNight(dark());
});
for (const k of ['dof', 'glow', 'air', 'fps'])
  $(k).addEventListener('change', () => quality.change({ [k]: $(k).checked }));
for (const k of ['sharp', 'motion'])
  $(k).addEventListener('change', () => quality.change({ [k]: $(k).value / 100 }));

// a mouse click should not leave a button holding the keyboard
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button');
  if (b && e.detail > 0 && b.id !== 'native') b.blur();
});

// ---------- keys ----------
const FALL_HOLD = 0.55; // seconds a key is held down before we fall into it
function typeChar(char, code) {
  if (!room.write(char)) audio.tick(0, 0.1);
  if (char !== ' ') setLetter(char, code);
  send.warm();
  $('typed').value = room.text;
  actions();
}
function keyDown(char, code) {
  audio.start();
  audio.keyDown(room.pan(code));
  room.press(code, true);
  typeChar(char, code);
  if (eye.spot !== 'seat' && !eye.walk) goSpot('seat');
  if (char !== ' ') Object.assign(hold, { code, at: performance.now(), char });
}
function keyUp(code) {
  room.press(code, false);
  if (hold.code === code) {
    hold.code = '';
    hold.k = 0;
  }
  if (mode === 'room') audio.keyUp(room.pan(code));
}
addEventListener('keydown', (e) => {
  if (e.key === 'Shift') {
    room.setShift(true);
    room.press(e.code, true);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.key === 'Escape') {
    if (document.body.classList.contains('settings')) return openSettings(false);
    if (mode === 'room') return goSpot('seat');
    return comeBack();
  }
  const el = e.target;
  if (el.matches?.('input[type=range], select') && !/^.$/u.test(el.type === 'range' ? e.key : ''))
    return;
  if (el.id === 'typed') return; // the phone keyboard path below handles it
  const onButton = el.closest?.('button, input, select');
  if (/^Arrow/.test(e.key)) {
    e.preventDefault();
    if (mode === 'room') {
      const n = 0.16;
      if (e.key === 'ArrowLeft') eye.tyaw += n;
      if (e.key === 'ArrowRight') eye.tyaw -= n;
      if (e.key === 'ArrowUp') eye.tpitch = clamp(eye.tpitch + n * 0.7, -1.2, 1.2);
      if (e.key === 'ArrowDown') eye.tpitch = clamp(eye.tpitch - n * 0.7, -1.2, 1.2);
      return;
    }
    if (e.repeat || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const now = goal === null ? shown : trip.stops.findIndex((s) => s.hold === goal);
    return goTo(clamp(now + step, 0, trip.stops.length - 1));
  }
  if (onButton && (e.key === ' ' || e.key === 'Enter')) return;
  if (mode === 'room' && e.key === 'Backspace') {
    e.preventDefault();
    room.press(e.code, true);
    if (!e.repeat) audio.keyDown(0.4);
    room.erase();
    return actions();
  }
  if (e.repeat) return;
  if (mode === 'room' && e.key === 'Enter') {
    room.press(e.code, true);
    audio.keyDown(0.4);
    return sendIt();
  }
  if ([...e.key].length !== 1) {
    room.press(e.code, true);
    return;
  }
  e.preventDefault();
  if (mode === 'room') return keyDown(e.key, e.code);
  if (mode === 'fall' && e.key !== ' ') {
    // another letter: the same place, seen for that one
    setLetter(e.key, e.code);
    audio.keyDown();
    pulse = 0.0001;
  }
});
addEventListener('keyup', (e) => {
  if (e.key === 'Shift') room.setShift(false);
  keyUp(e.code);
});
addEventListener('blur', () => {
  room.setShift(false);
  hold.code = '';
  for (const c in room.keys) room.press(c, false);
});
// phones: a hidden field keeps the real keyboard open, and the monitor shows what it holds
const typed = $('typed');
$('native').addEventListener('click', () => {
  typed.value = room.text;
  typed.focus();
});
typed.addEventListener('input', () => {
  audio.start();
  const last = [...typed.value].at(-1);
  room.setText(typed.value);
  typed.value = room.text;
  if (last && last !== ' ') setLetter(last);
  audio.keyDown(room.pan(letter.code));
  room.press(letter.code, true);
  setTimeout(() => room.press(letter.code, false), 120);
  send.warm();
  actions();
});
typed.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  typed.blur();
  sendIt();
});

// ---------- pointer ----------
const ray = new THREE.Raycaster();
const pt = new THREE.Vector2();
const aim = (e) => {
  pt.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(pt, camera);
};
const inRoom = (e) => {
  aim(e);
  return room.touch(ray.ray);
};
/** Where the pointer touches the stage we are looking at, in that stage's own units. */
const spot = new THREE.Vector3();
function touchPoint(e) {
  const i = clamp(Math.round(at), 1, 7);
  const s = stages[i].group.scale.x;
  const plane = (i === 7 ? 0 : SKIN) * s;
  aim(e);
  const { origin: o, direction: d } = ray.ray;
  const t = (plane - o.z) / d.z;
  spot.copy(o).addScaledVector(d, t).divideScalar(s).setZ(0);
  return { stage: stages[i], i, p: new THREE.Vector2(spot.x, spot.y), ok: t > 0 };
}
const atRest = () =>
  mode === 'fall' && trip.stops.some((s) => s.hold && Math.abs(at - s.hold) < 0.24);

const HINT = {
  lamp: () => (room.night ? 'Turn the lamp off' : 'Turn the lamp on'),
  router: () => 'Go to the shelf',
  radio: () => (sound ? 'Pause the music' : 'Play the music'),
  window: () => 'Go to the window',
  bench: () => 'Sit down',
  shelf: () => 'Go to the shelf',
  knob: () => 'Drag to change the volume',
  send: () => (room.text.trim() ? 'Send' : 'Type something first'),
  to: () => 'Change the city',
  letter: (h) => `Fall into ${room.slots()[h.i]?.char ?? ''}`,
  monitor: () => (eye.spot === 'seat' ? '' : 'Go to the desk'),
  key: () => (eye.spot === 'seat' ? '' : 'Go to the desk'),
};
function useThing(h) {
  switch (h.id) {
    case 'lamp':
      audio.start();
      audio.switchTo(!room.night);
      quality.change({ time: room.night ? 'day' : 'night' });
      return room.setNight(dark());
    case 'radio':
      sound = !sound;
      audio.setMusic(sound);
      return audio.tick(2);
    case 'window':
    case 'bench':
      return goSpot(h.id);
    case 'router':
    case 'shelf':
      return eye.spot === 'shelf' ? undefined : goSpot('shelf');
    case 'send':
      return sendIt();
    case 'to': {
      const list = CITIES.filter((c) => c.name !== origin.name);
      setCity(list[(list.findIndex((c) => c.name === goalCity.name) + 1) % list.length].name);
      return audio.tick(4);
    }
    case 'letter':
      return fall(h.i);
    case 'page':
    case 'field':
    case 'monitor':
      if (eye.spot !== 'seat') return goSpot('seat');
      if (coarse.matches) $('native').click();
  }
}

let drag = null;
const touches = new Map();
let pinch = 0;
view.addEventListener('pointerdown', (e) => {
  audio.start();
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) {
    const [a, b] = [...touches.values()];
    pinch = Math.hypot(a[0] - b[0], a[1] - b[1]);
  }
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    x0: e.clientX,
    y0: e.clientY,
    t: clock,
    moved: false,
  };
  try {
    view.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer can already be gone */
  }
  if (atRest()) {
    const { stage, p, ok } = touchPoint(e);
    if (!ok) return;
    if (e.pointerType === 'touch') stage.hover?.(p);
    if (stage.grab?.(p)) {
      grabbed = stage;
      audio.tick(Math.round(p.x * 3));
    } else if (stage.grab) audio.pluck(Math.round(p.x));
    return;
  }
  if (mode === 'send') {
    aim(e);
    if (send.grab(ray.ray)) audio.pluck(Math.round(pt.x * 4));
    return;
  }
  if (mode !== 'room') return;
  const h = inRoom(e);
  drag.thing = h;
  if (h.id === 'knob') drag.knob = audio.level;
  if (h.id === 'key' && eye.spot === 'seat') {
    const k = KEYS.find((q) => q.code === h.code);
    drag.code = h.code;
    if (k || h.code === 'Space') keyDown(k ? k.lower : ' ', h.code);
    else {
      room.press(h.code, true);
      audio.keyDown(room.pan(h.code));
      if (h.code === 'Backspace') {
        room.erase();
        actions();
      } else if (h.code === 'Enter') sendIt();
    }
  }
});
let over = '';
view.addEventListener('pointermove', (e) => {
  orbit.hx = e.clientX / innerWidth - 0.5;
  orbit.hy = e.clientY / innerHeight - 0.5;
  pointing = 1;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2 && mode === 'room') {
    const [a, b] = [...touches.values()];
    const now = Math.hypot(a[0] - b[0], a[1] - b[1]);
    eye.tlean = clamp(eye.tlean + (now - pinch) * 0.0022, -0.1, 0.5);
    pinch = now;
    if (drag) drag.moved = true;
    return;
  }
  if (!drag) {
    if (mode === 'room') {
      const h = inRoom(e);
      room.hover(h);
      const id = h.id + (h.code ?? '');
      if (id !== over) {
        over = id;
        if (h.id === 'key') audio.tick(Math.round(e.clientX / 90), 0.05);
      }
      const hint = HINT[h.id]?.(h) ?? '';
      tip(hint, e);
      view.style.cursor = hint || h.id === 'key' ? 'pointer' : 'grab';
    } else if (atRest()) {
      tip('');
      const { stage, p, i } = touchPoint(e);
      stage.hover?.(p);
      const click = (i === 6 && stage.bitAt(p) >= 0) || (i === 7 && letter.twin && stage.onGate(p));
      view.style.cursor = click ? 'pointer' : 'grab';
    } else {
      tip('');
      if (mode === 'send') {
        aim(e);
        send.hover(ray.ray);
      }
      view.style.cursor = 'grab';
    }
    return;
  }
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 6) {
    if (!drag.moved) tip('');
    drag.moved = true;
  }
  if (drag.knob !== undefined) {
    const was = Math.round(audio.level * 24);
    setVolume(clamp(drag.knob + (drag.y0 - e.clientY + (e.clientX - drag.x0)) / 180));
    if (Math.round(audio.level * 24) !== was) audio.tick(was);
    return;
  }
  if (grabbed) {
    const { p, stage } = touchPoint(e);
    if (stage === grabbed) {
      stage.hover?.(p);
      stage.drag(p, audio.tick);
      handsOff = 0;
    }
    return;
  }
  if (mode === 'room') {
    if (drag.code) return;
    // grab the room and turn it
    const turn = (camera.fov * Math.PI) / 180 / innerHeight;
    document.body.classList.add('moved');
    eye.tyaw += dx * turn * 1.15;
    eye.spin = dx * turn * 12;
    eye.tpitch = clamp(eye.tpitch + dy * turn * 1.15, -1.25, 1.25);
    return;
  }
  orbit.tx = clamp(orbit.tx - dx * 0.005, -1.6, 1.6);
  if (e.pointerType === 'touch') steer(-dy * 0.0035);
  else orbit.ty = clamp(orbit.ty - dy * 0.004, -0.7, 0.7);
});
view.addEventListener('pointerleave', () => {
  pointing = 0;
  tip('');
  room.hover({ id: '' });
});
const tipEl = $('tip');
function tip(words, e) {
  if (tipEl.textContent !== words) tipEl.textContent = words;
  tipEl.classList.toggle('on', !!words);
  if (words && e)
    tipEl.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 220)}px, ${e.clientY + 18}px)`;
}

/** Flip one bit of the letter, if some character has that number. */
function flipBit(stage, i) {
  const n = letter.bits.length;
  const code = letter.unit ^ (1 << (n - 1 - i));
  const char = String.fromCharCode(code);
  if (code < 32 || code === 127 || !/^[\p{L}\p{N}\p{P}\p{S} ]$/u.test(char)) {
    stage.refuse(i);
    audio.switchTo(false);
    $('touch').textContent = `No character is number ${code}, so that one stays put.`;
    return;
  }
  setLetter(char);
  audio.switchTo(letter.bits[i]);
  strike(0.25, 0.08, '#8fb4ff');
}
const letGo = (e) => {
  touches.delete(e.pointerId);
  const tap = drag && !drag.moved && e.type === 'pointerup' && e.pointerId === drag.id;
  if (tap && mode === 'fall' && atRest()) {
    const { stage, p, i, ok } = touchPoint(e);
    const bit = i === 6 && ok ? stage.bitAt(p) : -1;
    if (bit >= 0) flipBit(stage, bit);
    if (i === 7 && letter.twin && stage.onGate(p)) $('flip').click();
  }
  if (tap && mode === 'room' && drag.thing && !drag.code) useThing(drag.thing);
  else if (tap && mode === 'room' && drag.code && eye.spot !== 'seat') goSpot('seat');
  grabbed?.release();
  grabbed = null;
  if (drag?.code) keyUp(drag.code);
  if (drag && clock - drag.t > 1.2) eye.spin *= 0.4;
  if (!drag || e.pointerId === drag.id) drag = null;
};
view.addEventListener('pointerup', letGo);
view.addEventListener('pointercancel', letGo);

function steer(amount) {
  if ((mode !== 'fall' && mode !== 'send') || calm.matches) return;
  goal = null;
  handsOff = 0;
  v = clamp(v + amount * 6, -2.4, 2.4);
}
addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest?.('#panel')) return;
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (mode === 'room') eye.tlean = clamp(eye.tlean - px * 0.0007, -0.1, 0.5);
    else steer(clamp(px, -120, 120) * 0.0009);
  },
  { passive: false },
);

// ---------- frame ----------
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const dpr = quality.now().dpr;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  post.setSize(w * dpr, h * dpr);
  const a = w / h;
  const was = camera.aspect;
  camera.aspect = a;
  camera.userData.fov =
    a > 1.5 ? 40 : a > 1 ? lerp(48, 40, (a - 1) / 0.5) : clamp(48 / a ** 0.45, 48, 66);
  camera.userData.roomFov = a > 1.2 ? 46 : clamp(52 / a ** 0.3, 50, 60);
  if (eye.spot === 'seat' && was !== a) goSpot('seat', true);
}
addEventListener('resize', resize);
goSpot('seat', true);

function move(dt) {
  if (mode === 'rise' || mode === 'back') {
    if (calm.matches) return;
    const span = backFrom - trip.start;
    const T = 1.4 + Math.min(span, 5) * 0.85;
    backT = Math.min(1, backT + dt / T);
    const k = backT * backT * backT * (backT * (backT * 6 - 15) + 10);
    const next = lerp(backFrom, trip.start, k);
    v = dt ? (next - at) / dt : 0;
    at = next;
    if (backT === 1) land();
    return;
  }
  if ((mode !== 'fall' && mode !== 'send') || calm.matches) return;
  handsOff += dt;
  let want = 0;
  if (goal !== null) {
    want = clamp((goal - at) * 2.4, -1.7, 1.7);
    if (Math.abs(goal - at) < 0.004) {
      goal = null;
      setPlaying(false);
    }
  } else if (playing && handsOff > 1.6) {
    want = trip.pace ? trip.pace(at) : pace(at);
  }
  const grip = handsOff < 1.6 ? 2.2 : 3;
  v += (want - v) * (1 - Math.exp(-dt * grip));
  at += v * dt;
  if (at > trip.end) {
    at = trip.end;
    v = 0;
  }
  if (at < trip.start + 0.02 && v < 0) land();
}
/** Linger at each stop, fall fast between them. */
function pace(u) {
  let d = 1;
  for (const s of STOPS) if (s.hold) d = Math.min(d, Math.abs(u - s.hold));
  if (u > 6.8) return u < 7 ? 0.018 : Math.max(0.03, 0.16 * smooth(trip.end, trip.end - 0.1, u));
  return lerp(0.032, 0.52, smooth(0.07, 0.36, d));
}

const tint = new THREE.Color();
const q = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const p = post.uniforms;

/** The look of the room: shared by the desk and the start of both journeys. */
function roomLook() {
  const n = room.rig.night.value;
  scene.background.set('#0b1112');
  scene.fog.near = 900;
  scene.fog.far = 1000;
  sun.intensity = 0;
  fill.intensity = 0;
  scene.environment = reflect[n > 0.5 ? 1 : 0];
  scene.environmentIntensity = lerp(0.35, 1, Math.abs(2 * n - 1));
  scene.environmentRotation.set(...envEuler);
  p.dof.value = eye.spot === 'window' ? 0.35 : 0.62;
  p.bloom.value = lerp(0.1, 0.34, n);
  p.vignette.value = lerp(0.34, 0.5, n);
  p.beam.value = 0;
  p.aoAmount.value = 0;
  p.exposure.value = lerp(0.78, 1.5, n);
  p.shadows.value.set(lerp(0.96, 0.92, n), 1, lerp(1.02, 1.1, n));
  p.lights.value.set(1.02, 1, lerp(0.96, 0.98, n));
  p.contrast.value = 1.05;
  p.saturation.value = 1.04;
  post.air.power.value = 1;
  post.air.night.value = n;
  post.air.time.value = clock;
  post.air.roomFrom.value.copy(room.rig.roomFrom.value);
}

function frame(dt) {
  clock += dt;
  const before = at;
  move(dt);
  if (mode !== 'room') crossings(before, at);
  blow.ring += dt * 1.9;
  blow.power *= Math.exp(-dt * 2.6);
  blow.flash *= Math.exp(-dt * 7);
  blow.shake *= Math.exp(-dt * 4.2);
  if (pulse > 0) pulse = pulse + dt / 1.5 >= 1 ? 0 : pulse + dt / 1.5;
  // holding a key down pulls you towards it, then in
  if (hold.code && mode === 'room') {
    const t = ((performance.now() - hold.at) / 1000 - 0.14) / FALL_HOLD;
    hold.k = clamp(t);
    if (hold.k >= 1) fall();
  } else hold.k = Math.max(0, hold.k - dt * 4);

  const inside = trip === TRIPS.fall;
  const u = inside ? at : REST;
  const rushing = mode === 'room' ? 0 : clamp(Math.abs(v) / 1.1);
  const motion = quality.set.motion;

  // on arrival the switch waits a breath, then takes the letter's bit
  if (u > 6.85 && mode === 'fall') {
    if (gateAt === Infinity && gate !== letter.bit5) gateAt = clock + 0.9;
    if (clock >= gateAt) {
      gate = letter.bit5;
      gateAt = Infinity;
      audio.switchTo(gate);
      if (gate) strike(0.4, 0.2, '#ffc070');
    }
  } else if (u < 6.6) {
    gate = letter.bit5 ? 0 : 1;
    gateAt = Infinity;
  }

  p.fade.value.set(0, 0, 0, 0);
  p.fringeBase.value = 0.0016;
  let sx = 0;
  let sy = 0;
  let focus = D;
  if (mode !== 'room') {
    if (!drag && !(inside && u > 6.7)) {
      orbit.tx *= Math.exp(-dt * 0.7);
      orbit.ty *= Math.exp(-dt * 0.7);
    }
    const e = 1 - Math.exp(-dt * 5);
    const lean = calm.matches ? 0 : 1;
    orbit.x += (orbit.tx + orbit.hx * -0.22 * lean - orbit.x) * e;
    orbit.y += (orbit.ty + orbit.hy * -0.16 * lean - orbit.y) * e;
  }
  const wide = camera.aspect > 1.15;
  if (mode === 'room') {
    const e = updateEye(dt);
    camera.position.copy(e.p);
    camera.quaternion.copy(e.q);
    camera.fov = camera.userData.roomFov - hold.k * 9;
    eye.focus += (lookedAt() - eye.focus) * (still ? 1 : 1 - Math.exp(-dt * 5));
    focus = eye.focus * room.METRE * RATIO ** REST;
    roomLook();
    if (hold.k > 0) p.vignette.value += hold.k * 0.35;
  } else if (inside) {
    const free = SHOT.free(u);
    const drift = u > 6.85 && !calm.matches ? Math.sin(clock * 0.16) * 0.3 : 0;
    const tilt = clamp(SHOT.tilt(u) + orbit.y * free, u > 6.7 ? 0.2 : -0.9, 1.35);
    q.setFromAxisAngle(Z, SHOT.yaw(u) + orbit.x * free + drift);
    q.multiply(qa.setFromAxisAngle(X, tilt));
    q.multiply(qa.setFromAxisAngle(Z, SHOT.roll(u)));
    camera.position.set(0, 0, D).applyQuaternion(q);
    camera.quaternion.copy(q);
    camera.fov = camera.userData.fov;
    // out of the chair and into the screen
    const k = calm.matches ? 1 : smooth(REST, 0.5, u);
    if (k < 1) {
      camera.position.lerp(from.p, 1 - k);
      camera.quaternion.slerp(from.q, 1 - k);
      camera.fov = lerp(from.fov, camera.fov, k);
    }
    const aside = SHOT.aside(u);
    sx = wide ? 0.1 * aside : 0;
    sy = (wide ? 0.02 : 0.13) * aside + SHOT.lift(u);
    const near = smooth(0.5, 1.02, u); // from room light to the light of the fall
    roomLook();
    if (near > 0) {
      sky(u, tint);
      scene.background.lerp(tint, near);
      scene.fog.near = SHOT.fogN(u);
      scene.fog.far = SHOT.fogF(u);
      sun.intensity = SHOT.sun(u);
      fill.intensity = SHOT.fill(u);
      if (u > 1.2) {
        scene.environment = studio;
        scene.environmentRotation.set(Math.PI / 2, 0, 0);
      }
      const go = (uniform, to) => (uniform.value = lerp(uniform.value, to, near));
      scene.environmentIntensity = lerp(scene.environmentIntensity, SHOT.env(u), near);
      go(p.dof, SHOT.dof(u));
      go(p.bloom, SHOT.bloom(u));
      go(p.vignette, SHOT.vignette(u));
      go(p.beam, SHOT.beam(u));
      go(p.aoAmount, u > 1.7 ? SHOT.ao(u) : 0);
      go(p.exposure, SHOT.exposure(u));
      go(p.contrast, 1.06);
      go(p.saturation, 1);
      shadeTint(u, tint);
      p.shadows.value.lerp(new THREE.Vector3(tint.r, tint.g, tint.b), near);
      lightTint(u, tint);
      p.lights.value.lerp(new THREE.Vector3(tint.r, tint.g, tint.b), near);
      post.air.power.value = 1 - smooth(0.2, 0.6, u);
    }
  } else {
    // the message's own journey
    post.air.power.value = 0;
    const s = send.frame({
      at,
      v,
      dt,
      t: clock,
      orbit,
      calm: calm.matches,
      from,
      camera,
      post: p,
      sun,
      fill,
      roomLook,
      poseFrom,
      air: post.air,
      quality: quality.now(),
      studio,
      wide,
    });
    sx = wide ? 0.09 * s.aside : 0;
    sy = (wide ? 0.0 : 0.12) * s.aside;
    focus = s.focus;
  }
  // a jolt, then a hand that never holds perfectly still
  if (!calm.matches && mode !== 'room') {
    const j = (blow.shake ** 1.4 * 0.05 + rushing * 0.0035) * Math.max(motion, 0.001);
    camera.quaternion.multiply(
      qa.setFromAxisAngle(X, j * Math.sin(clock * 47) + 0.002 * Math.sin(clock * 0.9) * motion),
    );
    camera.quaternion.multiply(
      qa.setFromAxisAngle(
        Z,
        j * 0.8 * Math.sin(clock * 39 + 1) + 0.003 * Math.sin(clock * 0.6) * motion,
      ),
    );
    camera.fov += rushing * 17 * motion - blow.shake * 2.5;
  }
  const w = innerWidth;
  const h = innerHeight;
  if (sx || sy) camera.setViewOffset(w, h, -sx * w, sy * h, w, h);
  else if (camera.view) camera.clearViewOffset();
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  scene.fog.color.copy(scene.background);
  FOG.fogC.value.copy(scene.background);
  FOG.fogN.value = scene.fog.near;
  FOG.fogF.value = scene.fog.far;

  const ctx = {
    dt,
    t: clock,
    camera,
    pulse,
    gate,
    typing: mode === 'room',
    hold: hold.k,
    holdCode: hold.code,
    idle: false,
    pointing: pointing && !drag?.moved ? 1 : grabbed ? 1 : 0,
    volume: audio.level,
    beat: audio.pulse,
    span: 18 * Math.tan((camera.userData.fov * Math.PI) / 360) * camera.aspect,
    pointScale: h * renderer.getPixelRatio() * 0.5 * camera.projectionMatrix.elements[5],
  };
  stages.forEach((s, i) => {
    const local = u - i;
    // the transistor stays hidden until we are inside its window
    s.group.visible = i
      ? inside && local > (i === 7 ? -0.6 : -1.05) && local < 1.05 && mode !== 'room'
      : inside
        ? local < 1.05
        : send.inRoom(at);
    if (!s.group.visible) return;
    s.group.scale.setScalar(RATIO ** local);
    s.group.updateMatrixWorld();
    s.update({ ...ctx, local });
  });
  sun.castShadow = inside && u > 1.7;
  dustTint(clamp(u, 0, 7), tint);
  dust.update(
    u,
    calm.matches ? 0 : v,
    clock,
    tint,
    inside && u > 0.6 ? SHOT.dust(u) * quality.now().dust : 0,
  );

  p.centre.value.set(0.5 + sx, 0.5 + sy);
  p.focus.value = focus;
  p.speed.value = calm.matches ? 0 : rushing * motion;
  p.time.value = clock;
  p.beam.value *= 1 + blow.power;
  p.ring.value = blow.ring;
  p.ringPower.value = blow.ring < 3 ? blow.power : 0;
  p.flash.value.set(flashTint.r, flashTint.g, flashTint.b).multiplyScalar(blow.flash);
  renderer.info.reset();
  post.render(scene, camera);

  document.body.classList.toggle(
    'dark-ink',
    mode !== 'room' && (inside ? darkInk(u) : send.darkInk(at)),
  );
  if (mode !== 'room') rail.style.setProperty('--at', railAt(at).toFixed(4));
  caption();
  audio.update(dt, trip.chord(at), mode === 'room' ? 0 : v, mode !== 'room');
}

for (const s of stages) s.setLetter(letter);
actions();

/** Draws the room a few times and waits for the graphics card to finish: honest milliseconds. */
async function timeFrame(level) {
  post.configure({ ...quality.preset(level) });
  const px = new Uint8Array(4);
  const done = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const set = quality.preset(level);
  const dpr = Math.min(devicePixelRatio || 1, set.dpr);
  renderer.setPixelRatio(dpr);
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize(innerWidth * dpr, innerHeight * dpr);
  for (let i = 0; i < 4; i++) frame(0.004);
  done();
  const t = performance.now();
  const N = 8;
  for (let i = 0; i < N; i++) frame(0.004);
  done();
  return (performance.now() - t) / N;
}

// Build every shader and send every model to the graphics card now, behind the loading line, so
// that nothing has to stop and load in the middle of a journey.
{
  quality.push();
  const hidden = [];
  scene.traverse((o) => {
    if (o.visible) return;
    hidden.push(o);
    o.visible = true;
  });
  for (const s of stages.slice(1)) s.group.scale.setScalar(0.01);
  roomLook();
  sun.castShadow = true;
  sun.intensity = 1;
  await renderer.compileAsync(scene, camera).catch(() => {});
  post.render(scene, camera);
  for (const o of hidden) o.visible = false;
}
if (still) {
  // for screenshots and debugging: keystroke.at('fall', 3.2, 'k') draws exactly one moment
  window.keystroke = {
    async at(name, depth, text = 'k', settle = 60) {
      room.setText(text);
      if (name === 'room') {
        mode = 'room';
        trip = TRIPS.fall;
        at = REST;
        if (depth) goSpot(depth, true);
        document.body.classList.remove('away');
        room.unchoose();
        for (let i = 0; i < 6; i++) frame(0.12);
        return;
      }
      mode = 'room';
      trip = TRIPS.fall;
      frame(0.001);
      if (name === 'send') await send.prepare(text);
      else {
        setLetter([...text].at(-1));
        room.choose();
      }
      depart(name);
      playing = false;
      at = depth;
      for (let i = 0; i < settle; i++) {
        if (name === 'fall')
          stages.forEach((s, j) => {
            const local = at - j;
            if (j && Math.abs(local) < 1.1)
              s.update({
                dt: 0.03,
                t: clock + i * 0.03,
                camera,
                pulse: 0,
                pointing: 0,
                gate: letter.bit5,
                local,
                idle: false,
                span: 12,
                pointScale: 500,
              });
          });
      }
      gate = letter.bit5;
      frame(0.03);
      frame(0.03);
    },
    frame,
    strike,
    room,
    send,
    eye,
    quality,
    post,
    camera,
    renderer,
    night: (n) => room.setNight(n, true),
    state: () => ({ at, v, mode, playing, gate, letter: letter.char }),
  };
  document.body.classList.add('ready');
} else {
  device.hz = await readRefresh();
  await quality.test(timeFrame);
  frame(0.016);
  document.body.classList.add('ready');
  let last = performance.now();
  let tick = 0;
  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    if (real <= 0) return;
    frame(Math.min(0.1, real));
    quality.watch(real, Math.abs(v) < 0.1);
    if (++tick % 30 === 0 && quality.set.fps)
      $('meter').textContent =
        `${quality.fps || '–'} frames a second, ${NAMES[quality.now().level]}`;
  });
  // fetch the journey while you look around
  setTimeout(() => send.warm(), 1500);
}
export { LEVELS };
