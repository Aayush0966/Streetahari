import { THREE, clamp, lerp, smooth, roomLight, FOG, FONT } from './util.js';
import { RATIO, SKIN } from './scale.js';
import { makeLetter, KEYS } from './letter.js';
import { STOPS, SCRIPT } from './story.js';
import { SHOT, sky, dustTint, shadeTint, lightTint, darkInk } from './shot.js';
import { STUDIO, WINDOW } from './hdri.js';
import { createDust } from './burst.js';
import { createPost } from './post.js';
import { createAudio } from './audio.js';
import { createDesk } from './stages/desk.js';
import { createPixels } from './stages/pixels.js';
import { createBrowser } from './stages/browser.js';
import { createSystem } from './stages/system.js';
import { createChip } from './stages/chip.js';
import { createWires } from './stages/wires.js';
import { createByte } from './stages/byte.js';
import { createTransistor } from './stages/transistor.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const D = 10; // the camera never moves closer than this; the world grows instead
const END = STOPS.at(-1).hold;

// ---------- the world ----------
const view = $('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: view, powerPreference: 'high-performance' });
} catch {
  document.body.classList.add('no-3d');
  throw new Error('WebGL is not available');
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color();
scene.fog = new THREE.Fog(0, 5, 40);
const camera = new THREE.PerspectiveCamera(40, 1, 0.06, 420);
const sun = new THREE.DirectionalLight('#fff6ec', 2.5);
const SUN = new THREE.Vector3(-9, 11, 17);
const MORNING = new THREE.Vector3(-13, -5, 12); // over the desk, before it is turned to the camera
sun.position.copy(SUN);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 3;
sun.shadow.normalBias = 0.03;
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 60 });
const fill = new THREE.HemisphereLight('#ffffff', '#c9c9c9', 1);
fill.position.set(0, 0.3, 1);
scene.add(sun, sun.target, fill);

// two real rooms for things to reflect: a bright one with a window, then a photo studio
const pmrem = new THREE.PMREMGenerator(renderer);
const light = { room: roomLight(pmrem, WINDOW), studio: roomLight(pmrem, STUDIO) };
pmrem.dispose();
scene.environment = light.room;

const post = createPost(renderer);
const audio = createAudio();

// lettering inside the world uses the bundled font, so wait for it
await Promise.race([
  Promise.all([document.fonts.load(`600 40px ${FONT}`), document.fonts.load(`700 40px ${FONT}`)]),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});

const desk = createDesk();
const transistor = createTransistor();
const stages = [
  desk,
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

// ---------- state ----------
let surface = 0; // resting depth, a little further back on narrow screens
let u = 0;
let uv = 0; // speed, stages per second
let mode = 'surface'; // surface, press, dive, rise
let playing = true;
let goal = null; // a stop someone asked for
let letter = makeLetter('k');
let clock = 0;
let pressAt = 0;
let pulse = 0;
let gate = 0;
let gateAt = Infinity;
let handsOff = 0; // seconds since the visitor last steered
let tall = null;
let grabbed = null; // the stage a drag is acting on
let pointing = 0;
// what a blow does to the picture
const blow = { ring: 9, power: 0, flash: 0, shake: 0 };
const flashTint = new THREE.Color();
const orbit = { x: 0, y: 0, tx: 0, ty: 0, hx: 0, hy: 0 };

function setLetter(char, code) {
  letter = makeLetter(char, code);
  for (const s of stages) s.setLetter(letter);
  audio.setLetter(letter);
  $('letter').textContent = char === ' ' ? '␣' : char;
  if (u > 6.85) {
    if (gate !== letter.bit5) {
      audio.switchTo(letter.bit5);
      strike(0.35, letter.bit5 ? 0.16 : 0.03, '#ffc070');
    }
    gate = letter.bit5;
    gateAt = Infinity;
  }
  caption(true);
}

function press(char, code) {
  audio.start();
  setLetter(char, code);
  audio.keyDown(desk.pan(letter.code));
  desk.press(letter.code, true);
  $('brandkey').animate?.(
    [{ transform: 'translateY(0)' }, { transform: 'translateY(3px)' }, { transform: 'none' }],
    { duration: 220 },
  );
  if (mode === 'surface') {
    mode = 'press';
    pressAt = clock;
    playing = true;
    desk.type(true);
    strike(0.5, 0.25);
    document.body.classList.add('diving');
  } else if (mode === 'dive') pulse = 0.0001;
}

/** A blow: a ring runs through the picture, the camera jolts, light flares. */
function strike(power, flash, tint = '#ffffff') {
  if (calm.matches) return;
  blow.ring = 0;
  blow.power = power;
  blow.flash = flash;
  blow.shake = Math.max(blow.shake, power);
  flashTint.set(tint);
}
// the boundaries: [depth, sound, power, flash, colour]
const BREAKS = [
  [0.72, 2, 0.45, 0.12, '#ffffff'],
  [1.56, 1, 1, 0.5, '#bfe6ff'],
  [2.56, 3, 0.9, 0.35, '#7fb0ff'],
  [3.56, 4, 0.9, 0.35, '#ffd27a'],
  [4.54, 5, 1.1, 0.6, '#ff9a4a'],
  [5.56, 6, 0.9, 0.45, '#ffb070'],
  [6.56, 7, 1.1, 0.7, '#8fb4ff'],
];
function crossings(before, now) {
  if (before === now || calm.matches) return;
  for (const [at, sound, power, flash, tint] of BREAKS) {
    if (before < at && now >= at) {
      audio.hit(sound, clamp(0.6 + uv * 0.7));
      strike(power, flash, tint);
    } else if (before >= at && now < at) {
      strike(power * 0.45, flash * 0.4, tint);
      if (Math.abs(uv) < 2.6) audio.hit(sound, 0.35);
    }
  }
  if (now > before)
    for (const s of STOPS)
      if (s.hold && s.hold < 6.5 && before < s.hold + 0.13 && now >= s.hold + 0.13)
        audio.riser(clamp(0.4 / Math.max(uv, 0.2), 0.5, 2));
}

function rise() {
  if (mode !== 'dive') return;
  mode = 'rise';
  goal = null;
  pulse = 0;
  riseFrom = u;
  riseT = 0;
  if (calm.matches) cut(surface);
}
let riseFrom = 0;
let riseT = 0;

function goTo(i) {
  if (mode === 'press' || mode === 'rise') return;
  if (i === 0) return rise();
  if (mode === 'surface') {
    mode = 'dive';
    document.body.classList.add('diving');
    audio.start();
  }
  if (calm.matches) return cut(STOPS[i].hold);
  goal = STOPS[i].hold;
}

/** Reduced motion: change stage behind a short fade instead of flying there. */
function cut(to) {
  const v = $('veil');
  v.classList.add('on');
  setTimeout(() => {
    u = to;
    uv = 0;
    if (to <= surface) land();
    v.classList.remove('on');
  }, 260);
}

function land() {
  u = surface;
  uv = 0;
  mode = 'surface';
  goal = null;
  gate = 0;
  gateAt = Infinity;
  document.body.classList.remove('diving');
  document.body.classList.add('returned');
  $('again').textContent = 'Press another key';
  desk.again();
  audio.keyUp();
}

// ---------- words on screen ----------
const rail = $('rail');
rail.innerHTML = STOPS.map(
  (s, i) =>
    `<li><button type="button" id="stop-${i}" data-i="${i}"><b>${s.name}</b><i></i></button></li>`,
).join('');
const railButtons = [...rail.querySelectorAll('button')];
rail.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) goTo(+b.dataset.i);
});

/** Depth as a share of the rail, whose stops are evenly spaced. */
function railAt(d) {
  let i = 0;
  while (i < STOPS.length - 2 && d > STOPS[i + 1].hold) i++;
  const [a, b] = [STOPS[i].hold, STOPS[i + 1].hold];
  return clamp((i + (d - a) / (b - a)) / (STOPS.length - 1));
}
let shown = -1;
let swap = 0;
const LAST = STOPS.length - 1;
function caption(force) {
  let i = 0;
  if (mode === 'dive' || mode === 'rise')
    STOPS.forEach((s, j) => Math.abs(u - s.hold) < Math.abs(u - STOPS[i].hold) && (i = j));
  const past = u - STOPS[i].hold;
  const near = i > 0 && past > -0.1 && past < (i === 7 ? 0.13 : 0.25);
  $('story').classList.toggle('on', near && mode !== 'rise');
  if (i !== shown) {
    railButtons.forEach((b, j) => b.setAttribute('aria-current', j === i ? 'step' : 'false'));
    $('size').textContent = STOPS[i].size;
  }
  if (i !== shown || force) {
    shown = i;
    clearTimeout(swap);
    const [t, p, touch] = SCRIPT[i](letter);
    if (i) {
      $('title').textContent = t;
      $('text').textContent = p;
      $('touch').textContent = touch ?? '';
    }
    $('flip').hidden = !(i === 7 && letter.twin);
    $('up').hidden = $('credit').hidden = i !== LAST;
    if (letter.twin) $('flip').textContent = `Switch to ${letter.twin}`;
  }
}

function setPlaying(on) {
  playing = on;
  if (on) goal = null;
  $('play').textContent = on ? 'Pause' : 'Play';
}
$('play').addEventListener('click', () => {
  if (calm.matches) return goTo(Math.min(LAST, shown + 1));
  if (!playing && u > END - 0.05) return rise();
  setPlaying(!playing);
});
if (calm.matches) $('play').textContent = 'Next';
const volume = $('volume');
volume.value = Math.round(audio.level * 100);
const setVolume = (v) => {
  audio.setLevel(v);
  volume.value = Math.round(audio.level * 100);
};
volume.addEventListener('input', () => setVolume(volume.value / 100));
$('up').addEventListener('click', rise);
$('flip').addEventListener('click', () => {
  press(letter.twin, letter.code);
  setTimeout(() => desk.press(letter.code, false), 120);
});
// a mouse click should not leave a button holding the keyboard
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button');
  if (b && e.detail > 0 && b.id !== 'native') b.blur();
});

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (e.key === 'Shift') {
    desk.setShift(true);
    desk.press(e.code, true);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
  if (e.target.id === 'volume' && /^(Arrow|Page|Home|End)/.test(e.key)) return;
  const onButton = e.target.closest?.('button');
  if (e.key === 'Escape') return rise();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (mode !== 'dive') return;
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const from = goal === null ? shown : STOPS.findIndex((s) => s.hold === goal);
    goTo(clamp(from + step, 0, LAST));
    return;
  }
  if (onButton && (e.key === ' ' || e.key === 'Enter')) return;
  if ([...e.key].length !== 1) {
    desk.press(e.code, true);
    return;
  }
  if (e.target.id === 'typed') return; // the phone keyboard path below handles it
  e.preventDefault();
  press(e.key, e.code);
});
addEventListener('keyup', (e) => {
  if (e.key === 'Shift') desk.setShift(false);
  desk.press(e.code, false);
  if (mode === 'surface' || mode === 'press') audio.keyUp();
});
addEventListener('blur', () => {
  desk.setShift(false);
  Object.values(KEYS).forEach((k) => desk.press(k.code, false));
});
const typed = $('typed');
$('native').addEventListener('click', () => typed.focus());
typed.addEventListener('input', () => {
  const ch = [...typed.value].pop();
  typed.value = '';
  if (!ch) return;
  press(ch);
  setTimeout(() => desk.press(letter.code, false), 160);
  if (mode === 'press') typed.blur();
});

const ray = new THREE.Raycaster();
const pt = new THREE.Vector2();
const aim = (e) => {
  pt.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(pt, camera);
};
function thingUnder(e) {
  aim(e);
  return ray.intersectObjects(desk.targets, false)[0]?.object.userData ?? {};
}
/** Where the pointer touches the stage we are looking at, in that stage's own units. */
const spot = new THREE.Vector3();
function touchPoint(e) {
  const i = clamp(Math.round(u), 1, 7);
  const s = stages[i].group.scale.x;
  const plane = (i === 7 ? 0 : SKIN) * s;
  aim(e);
  const { origin: o, direction: d } = ray.ray;
  const t = (plane - o.z) / d.z;
  spot.copy(o).addScaledVector(d, t).divideScalar(s).setZ(0);
  return { stage: stages[i], i, p: new THREE.Vector2(spot.x, spot.y), ok: t > 0 };
}
const atRest = () => mode === 'dive' && STOPS.some((s) => s.hold && Math.abs(u - s.hold) < 0.24);

let drag = null;
let stickyShift = false;
view.addEventListener('pointerdown', (e) => {
  audio.start();
  drag = {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    x0: e.clientX,
    y0: e.clientY,
    moved: false,
  };
  try {
    view.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer can already be gone */
  }
  if (mode === 'dive' && atRest()) {
    const { stage, p, ok } = touchPoint(e);
    if (!ok) return;
    if (e.pointerType === 'touch') stage.hover?.(p);
    if (stage.grab?.(p)) {
      grabbed = stage;
      audio.tick(Math.round(p.x * 3));
    } else if (stage.grab) audio.pluck(Math.round(p.x));
    return;
  }
  if (mode !== 'surface') return;
  const { code, knob, screen } = thingUnder(e);
  if (knob) {
    drag.knob = audio.level;
    return;
  }
  if (screen) {
    if (matchMedia('(pointer: coarse)').matches) typed.focus();
    else press(letter.char, letter.code);
    return;
  }
  if (!code) return;
  drag.code = code;
  if (code.startsWith('Shift')) {
    stickyShift = !stickyShift;
    desk.setShift(stickyShift);
    desk.press('ShiftLeft', stickyShift);
    audio.keyDown(-0.4);
    return;
  }
  const k = KEYS.find((q) => q.code === code);
  if (k || code === 'Space') press(k ? (stickyShift ? k.upper : k.lower) : ' ', code);
  else {
    desk.press(code, true);
    audio.keyDown(desk.pan(code));
  }
});
let over = '';
view.addEventListener('pointermove', (e) => {
  orbit.hx = e.clientX / innerWidth - 0.5;
  orbit.hy = e.clientY / innerHeight - 0.5;
  pointing = 1;
  if (!drag) {
    if (mode === 'surface') {
      const { code, knob, screen } = thingUnder(e);
      if (code !== over) {
        over = code;
        desk.hover(code);
        if (code) audio.tick(Math.round(e.clientX / 90), 0.06);
      }
      view.style.cursor = code || screen ? 'pointer' : knob ? 'ns-resize' : '';
    } else if (mode === 'dive' && atRest()) {
      const { stage, p, i } = touchPoint(e);
      stage.hover?.(p);
      const click = (i === 6 && stage.bitAt(p) >= 0) || (i === 7 && letter.twin && stage.onGate(p));
      view.style.cursor = click ? 'pointer' : 'grab';
    }
    return;
  }
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) > 6) drag.moved = true;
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
  if (mode === 'press') return;
  orbit.tx = clamp(orbit.tx - dx * 0.005, -1.6, 1.6);
  if (e.pointerType === 'touch' && mode === 'dive') steer(-dy * 0.0035);
  else orbit.ty = clamp(orbit.ty - dy * 0.004, -0.7, 0.7);
});
view.addEventListener('pointerleave', () => {
  pointing = 0;
  desk.hover(null);
});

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
  if (drag && !drag.moved && e.type === 'pointerup' && mode === 'dive' && atRest()) {
    const { stage, p, i, ok } = touchPoint(e);
    const bit = i === 6 && ok ? stage.bitAt(p) : -1;
    if (bit >= 0) flipBit(stage, bit);
    if (i === 7 && letter.twin && stage.onGate(p)) $('flip').click();
  }
  grabbed?.release();
  grabbed = null;
  if (drag?.code && !drag.code.startsWith('Shift')) {
    desk.press(drag.code, false);
    if (stickyShift) {
      stickyShift = false;
      desk.press('ShiftLeft', false);
      desk.setShift(false);
    }
  }
  drag = null;
};
view.addEventListener('pointerup', letGo);
view.addEventListener('pointercancel', letGo);

function steer(amount) {
  if (mode !== 'dive' || calm.matches) return;
  goal = null;
  handsOff = 0;
  uv = clamp(uv + amount * 6, -2.4, 2.4);
}
addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const px = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    // scrolling on the desk starts the fall too
    if (mode === 'surface' && px > 30) return press(letter.char, letter.code);
    steer(clamp(px, -120, 120) * 0.0009);
  },
  { passive: false },
);

// ---------- frame ----------
let quality = 1;
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const dpr = Math.min(devicePixelRatio || 1, 1.75) * quality;
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  post.setSize(w * dpr, h * dpr);
  const a = w / h;
  camera.aspect = a;
  camera.userData.fov =
    a > 1.5 ? 40 : a > 1 ? lerp(48, 40, (a - 1) / 0.5) : clamp(48 / a ** 0.45, 48, 66);
  const before = surface;
  // pull back until the whole desk fits
  const high = 2 * D * Math.tan((camera.userData.fov * Math.PI) / 360);
  if (tall !== a < 0.85) {
    tall = a < 0.85;
    desk.shape(tall);
  }
  surface =
    Math.log(Math.min((high * a) / (tall ? 9.8 : 16.6), high / (tall ? 12.4 : 10.4))) /
    Math.log(RATIO);
  if (mode === 'surface' || u === before) u = surface;
}
addEventListener('resize', resize);
resize();

function move(dt) {
  if (mode === 'press') {
    if (clock - pressAt > 0.42) {
      mode = 'dive';
      audio.launch();
      if (calm.matches) goTo(1);
    }
    return;
  }
  if (mode === 'rise') {
    if (calm.matches) return;
    const T = 1.4 + riseFrom * 0.85;
    riseT = Math.min(1, riseT + dt / T);
    const k = riseT * riseT * riseT * (riseT * (riseT * 6 - 15) + 10);
    const next = lerp(riseFrom, surface, k);
    uv = dt ? (next - u) / dt : 0;
    u = next;
    if (riseT === 1) land();
    return;
  }
  if (mode !== 'dive' || calm.matches) return;
  handsOff += dt;
  let want = 0;
  if (goal !== null) {
    want = clamp((goal - u) * 2.4, -1.7, 1.7);
    if (Math.abs(goal - u) < 0.004) {
      goal = null;
      setPlaying(false);
    }
  } else if (playing && handsOff > 1.6) {
    // linger at each stop, fall fast between them
    let d = 1;
    for (const s of STOPS) if (s.hold) d = Math.min(d, Math.abs(u - s.hold));
    want = lerp(0.032, 0.52, smooth(0.07, 0.36, d));
    if (u > 6.8) want = u < 7 ? 0.018 : Math.max(0.03, 0.16 * smooth(END, END - 0.1, u));
  }
  const grip = handsOff < 1.6 ? 2.2 : 3;
  uv += (want - uv) * (1 - Math.exp(-dt * grip));
  u += uv * dt;
  if (u > END) {
    u = END;
    uv = 0;
  }
  if (u < 0.02 && uv < 0) land();
}

const tint = new THREE.Color();
const q = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

function frame(dt) {
  clock += dt;
  const before = u;
  move(dt);
  crossings(before, u);
  blow.ring += dt * 1.9;
  blow.power *= Math.exp(-dt * 2.6);
  blow.flash *= Math.exp(-dt * 7);
  blow.shake *= Math.exp(-dt * 4.2);
  if (pulse > 0) pulse = pulse + dt / 1.5 >= 1 ? 0 : pulse + dt / 1.5;

  // on arrival the switch waits a breath, then takes the letter's bit
  if (u > 6.85 && mode === 'dive') {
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

  const rushing = clamp(Math.abs(uv) / 1.1);
  if (!drag && u < 6.7) {
    orbit.tx *= Math.exp(-dt * 0.7);
    orbit.ty *= Math.exp(-dt * 0.7);
  }
  const e = 1 - Math.exp(-dt * 5);
  const lean = calm.matches ? 0 : 1;
  orbit.x += (orbit.tx + orbit.hx * -0.22 * lean - orbit.x) * e;
  orbit.y += (orbit.ty + orbit.hy * -0.16 * lean - orbit.y) * e;
  const free = SHOT.free(u);
  const drift = u > 6.85 && !calm.matches ? Math.sin(clock * 0.16) * 0.3 : 0;
  const tilt = clamp(
    SHOT.tilt(u) + orbit.y * free * (u < 0.5 ? 0.5 : 1),
    u > 6.7 ? 0.2 : -0.9,
    1.35,
  );
  q.setFromAxisAngle(Z, SHOT.yaw(u) + orbit.x * free * (u < 0.5 ? 0.35 : 1) + drift);
  q.multiply(qa.setFromAxisAngle(X, tilt));
  q.multiply(qa.setFromAxisAngle(Z, SHOT.roll(u)));
  camera.position.set(0, 0, D).applyQuaternion(q);
  // a jolt, then a hand that never holds perfectly still
  const j = blow.shake ** 1.4 * 0.05 + rushing * 0.0035;
  if (!calm.matches) {
    q.multiply(qa.setFromAxisAngle(X, j * Math.sin(clock * 47) + 0.002 * Math.sin(clock * 0.9)));
    q.multiply(
      qa.setFromAxisAngle(Z, j * 0.8 * Math.sin(clock * 39 + 1) + 0.003 * Math.sin(clock * 0.6)),
    );
  }
  camera.quaternion.copy(q);
  camera.fov = camera.userData.fov + rushing * 17 - blow.shake * 2.5;

  // leave room for the words: beside them on wide screens, above them on tall ones
  const aside = SHOT.aside(u);
  const wide = camera.aspect > 1.15;
  const sx = wide ? 0.1 * aside : 0;
  const sy = (wide ? 0.02 : 0.13) * aside + SHOT.lift(u);
  const w = innerWidth;
  const h = innerHeight;
  camera.setViewOffset(w, h, -sx * w, sy * h, w, h);
  camera.updateMatrixWorld();

  sky(u, scene.background);
  scene.fog.color.copy(scene.background);
  scene.fog.near = SHOT.fogN(u);
  scene.fog.far = SHOT.fogF(u);
  FOG.fogC.value.copy(scene.background);
  FOG.fogN.value = scene.fog.near;
  FOG.fogF.value = scene.fog.far;
  sun.intensity = SHOT.sun(u);
  fill.intensity = SHOT.fill(u);
  scene.environmentIntensity = SHOT.env(u);
  scene.environment = u < 1.3 ? light.room : light.studio;

  const ctx = {
    dt,
    t: clock,
    camera,
    pulse,
    gate,
    idle: mode === 'surface' && !calm.matches,
    pointing: pointing && !drag?.moved ? 1 : grabbed ? 1 : 0,
    volume: audio.level,
    beat: audio.pulse,
    span: 18 * Math.tan((camera.userData.fov * Math.PI) / 360) * camera.aspect,
    pointScale: h * renderer.getPixelRatio() * 0.5 * camera.projectionMatrix.elements[5],
  };
  stages.forEach((s, i) => {
    const local = u - i;
    // the transistor stays hidden until we are inside its window
    s.group.visible = local > (i === 7 ? -0.6 : -1.05) && local < 1.05;
    if (!s.group.visible) return;
    s.group.scale.setScalar(RATIO ** local);
    s.update({ ...ctx, local });
  });
  // the light belongs to the desk, so it turns with it; dragging moves the sun
  const lay = smooth(1.2, 0.95, u);
  sun.position
    .copy(MORNING)
    .applyAxisAngle(Z, orbit.x * 0.9)
    .applyAxisAngle(X, -desk.pose.angle);
  sun.position.lerp(SUN, 1 - lay);
  scene.environmentRotation.set(Math.PI / 2 - desk.pose.angle * lay, 0, 0);
  dustTint(u, tint);
  dust.update(u, calm.matches ? 0 : uv, clock, tint, SHOT.dust(u));

  const p = post.uniforms;
  p.centre.value.set(0.5 + sx, 0.5 + sy);
  p.focus.value = D;
  p.dof.value = SHOT.dof(u);
  p.bloom.value = SHOT.bloom(u);
  p.vignette.value = SHOT.vignette(u);
  p.speed.value = calm.matches ? 0 : rushing;
  p.time.value = clock;
  p.beam.value = SHOT.beam(u) * (1 + blow.power);
  p.aoAmount.value = SHOT.ao(u);
  p.exposure.value = SHOT.exposure(u);
  p.ring.value = blow.ring;
  p.ringPower.value = blow.ring < 3 ? blow.power : 0;
  p.flash.value.set(flashTint.r, flashTint.g, flashTint.b).multiplyScalar(blow.flash);
  shadeTint(u, tint);
  p.shadows.value.set(tint.r, tint.g, tint.b);
  lightTint(u, tint);
  p.lights.value.set(tint.r, tint.g, tint.b);
  post.render(scene, camera);

  document.body.classList.toggle('dark-ink', darkInk(u));
  rail.style.setProperty('--at', railAt(u).toFixed(4));
  caption();
  audio.update(dt, u, mode === 'surface' ? 0 : uv, mode !== 'surface');
}

for (const s of stages) s.setLetter(letter);

// Build every shader and send every model to the graphics card now, behind the fade-in, so that
// nothing has to stop and load in the middle of the fall.
{
  const hidden = [];
  scene.traverse((o) => {
    if (o.visible) return;
    hidden.push(o);
    o.visible = true;
  });
  for (const s of stages) s.group.scale.setScalar(0.01);
  await renderer.compileAsync(scene, camera).catch(() => {});
  post.render(scene, camera);
  for (const o of hidden) o.visible = false;
}
if (new URLSearchParams(location.search).has('still')) {
  // for screenshots and debugging: window.keystroke.at(3.2, 'k') draws exactly one moment
  window.keystroke = {
    at(depth, char, settle = 60) {
      if (char) setLetter(char);
      mode = depth > 0 ? 'dive' : 'surface';
      desk.type(depth > 0);
      document.body.classList.toggle('diving', depth > 0);
      playing = false;
      u = depth || surface;
      uv = 0;
      for (const s of stages) s.group.updateMatrixWorld();
      for (let i = 0; i < settle; i++)
        stages.forEach((s, j) => {
          clock += 0.03 / 8;
          const local = u - j;
          if (Math.abs(local) < 1.1)
            s.update({
              dt: 0.03,
              t: clock,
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
      gate = letter.bit5;
      frame(0.001);
    },
    frame,
    strike,
    desk,
    stages,
    state: () => ({ u, uv, mode, playing, gate, letter: letter.char }),
  };
  document.body.classList.add('ready');
} else {
  let last = performance.now();
  let slow = 0;
  let seen = 0;
  renderer.setAnimationLoop((now) => {
    const real = (now - last) / 1000;
    last = now;
    frame(Math.min(0.05, real));
    // drop resolution, never frames
    if (real < 0.25) {
      slow += real;
      if (++seen === 45) {
        const avg = slow / seen;
        if (avg > 0.026 && quality > 0.5) {
          quality = Math.max(0.5, quality * 0.82);
          resize();
        }
        slow = seen = 0;
      }
    }
    if (!document.body.classList.contains('ready')) document.body.classList.add('ready');
  });
}
