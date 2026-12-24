import { THREE, clamp, lerp, smooth, FOG, FONT } from './util.js';
import { RATIO } from './scale.js';
import { makeLetter, KEYS } from './letter.js';
import { STOPS, SCRIPT } from './story.js';
import { createPost } from './post.js';
import { createAudio } from './audio.js';
import { createKeyboard } from './stages/keyboard.js';
import { createPixels } from './stages/pixels.js';
import { createBrowser } from './stages/browser.js';
import { createSystem } from './stages/system.js';
import { createChip } from './stages/chip.js';
import { createWires } from './stages/wires.js';
import { createByte } from './stages/byte.js';
import { createTransistor } from './stages/transistor.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- how the shot changes with depth ----------
// Depth `u` counts stages: 0 is the keyboard, 7 the transistor. Each track is [depth, value].
const D = 10; // the camera never moves closer than this; the world grows instead
const END = 6.93;

function track(points) {
  const n = points.length;
  const slope = points.map((p, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = points[i - 1];
    const b = points[i + 1];
    const l = (p[1] - a[1]) / (p[0] - a[0]);
    const r = (b[1] - p[1]) / (b[0] - p[0]);
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r); // no overshoot
  });
  return (u) => {
    if (u <= points[0][0]) return points[0][1];
    if (u >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (u > points[i + 1][0]) i++;
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = x1 - x0;
    const k = (u - x0) / h;
    const k2 = k * k;
    const k3 = k2 * k;
    return (
      (2 * k3 - 3 * k2 + 1) * y0 +
      (k3 - 2 * k2 + k) * h * slope[i] +
      (3 * k2 - 2 * k3) * y1 +
      (k3 - k2) * h * slope[i + 1]
    );
  };
}
const colours = (points) => {
  const ch = ['r', 'g', 'b'].map((c) =>
    track(points.map(([u, hex]) => [u, new THREE.Color(hex)[c]])),
  );
  return (u, into) => into.setRGB(ch[0](u), ch[1](u), ch[2](u), THREE.LinearSRGBColorSpace);
};

const SHOT = {
  tilt: track([
    [0, 0.5],
    [0.55, 0.12],
    [0.85, 0],
    [1.12, 0.62],
    [1.55, 0.02],
    [1.7, 0],
    [2.12, 0.36],
    [2.35, 0.26],
    [2.62, 0],
    [3.03, 0.2],
    [3.4, 0.04],
    [4.0, 0.82],
    [4.3, 0.6],
    [4.62, 0],
    [5.08, 0.3],
    [5.5, 0.12],
    [5.8, 0.09],
    [6.0, 0.5],
    [6.3, 0.42],
    [6.62, 0],
    [6.92, 1.02],
  ]),
  yaw: track([
    [0.3, 0],
    [0.85, 0],
    [1.12, 0.5],
    [1.55, 0],
    [2.12, -0.42],
    [2.62, 0.1],
    [3.03, 0.12],
    [3.5, 0.9],
    [4.0, 0.62],
    [4.7, 1.1],
    [5.08, 0.95],
    [5.6, 0.3],
    [6.0, 0],
    [6.62, 0],
    [6.92, 0.34],
  ]),
  roll: track([
    [0.85, 0],
    [1.12, -0.05],
    [1.6, 0],
    [2.12, 0.05],
    [2.7, -0.1],
    [3.03, 0],
    [3.5, -0.5],
    [4.0, 0],
    [4.7, -0.7],
    [5.08, -0.5],
    [5.6, -0.2],
    [6.0, 0],
    [7.0, 0],
  ]),
  // how far the visitor may swing the camera; tight where the shaft walls are close
  free: track([
    [0, 0.5],
    [0.6, 0.1],
    [1.1, 1],
    [1.5, 0.05],
    [1.75, 0.05],
    [2.05, 1],
    [2.5, 0.08],
    [2.8, 0.08],
    [3.05, 0.7],
    [3.5, 0.2],
    [4.05, 1],
    [4.5, 0.08],
    [4.8, 0.08],
    [5.1, 0.6],
    [5.6, 0.2],
    [6.0, 1],
    [6.45, 0.05],
    [6.7, 0.05],
    [6.98, 1.4],
  ]),
  aside: track([
    [0.3, 0],
    [1.0, 1],
    [5.5, 1],
    [6.0, 0.3],
    [6.7, 1],
  ]),
  fogN: track([
    [0, 14],
    [1.0, 8],
    [1.5, 1],
    [1.68, 1],
    [1.9, 10],
    [2.3, 10],
    [2.75, 6],
    [3.0, 11],
    [3.5, 9],
    [4.0, 14],
    [4.55, 6],
    [4.75, 2],
    [5.05, 8],
    [5.6, 6],
    [6.0, 11],
    [6.6, 8],
    [6.9, 9],
  ]),
  fogF: track([
    [0, 60],
    [1.0, 50],
    [1.5, 7],
    [1.68, 7],
    [1.9, 34],
    [2.3, 34],
    [2.75, 26],
    [3.0, 30],
    [3.5, 40],
    [4.0, 60],
    [4.55, 26],
    [4.75, 10],
    [5.05, 27],
    [5.6, 24],
    [6.0, 34],
    [6.6, 26],
    [6.9, 26],
  ]),
  sun: track([
    [0, 2.0],
    [0.9, 2.1],
    [1.2, 0],
    [1.7, 0],
    [1.85, 2.1],
    [2.5, 2.1],
    [2.8, 0],
    [3.6, 0],
    [4.0, 3],
    [4.7, 0.6],
    [5.1, 0.45],
    [5.8, 0.6],
    [6.0, 1.1],
    [6.9, 1.5],
  ]),
  sky: track([
    [0, 0.62],
    [0.9, 0.9],
    [1.7, 1],
    [1.85, 1.25],
    [2.5, 1.25],
    [3.6, 1],
    [4.0, 0.9],
    [4.7, 0.2],
    [6.0, 0.5],
    [7.0, 0.6],
  ]),
  env: track([
    [0, 0.45],
    [1.7, 0.3],
    [2.5, 0.35],
    [3.6, 0.4],
    [4.0, 0.7],
    [4.8, 0.5],
    [5.6, 0.42],
    [6.0, 0.5],
    [6.9, 0.55],
  ]),
  bloom: track([
    [0, 0.1],
    [0.9, 0.1],
    [1.15, 0.3],
    [1.7, 0.3],
    [1.95, 0.05],
    [3.5, 0.1],
    [4.0, 0.3],
    [5.0, 0.4],
    [6.0, 0.32],
    [6.9, 0.45],
  ]),
  vignette: track([
    [0, 0.3],
    [1.2, 0.6],
    [1.75, 0.5],
    [1.95, 0.1],
    [2.6, 0.12],
    [3.0, 0.45],
    [4.0, 0.4],
    [5.0, 0.6],
    [7.0, 0.55],
  ]),
  dof: track([
    [0, 0.35],
    [0.9, 0.2],
    [1.2, 0.8],
    [1.6, 0.4],
    [2.0, 0.8],
    [3.0, 0.75],
    [4.0, 0.8],
    [4.6, 0.3],
    [5.0, 0.9],
    [6.0, 0.75],
    [7.0, 0.75],
  ]),
};
const sky = colours([
  [0, '#d21208'],
  [0.85, '#d21208'],
  [1.05, '#000000'],
  [1.7, '#000000'],
  [1.88, '#ffffff'],
  [2.08, '#1a3fe0'],
  [2.75, '#0a1fc4'],
  [3.45, '#0716a0'],
  [3.8, '#0a6b36'],
  [4.2, '#0a6b36'],
  [4.6, '#0c0405'],
  [5.1, '#1c0605'],
  [5.55, '#120407'],
  [5.95, '#04060c'],
  [6.6, '#02040a'],
  [7.0, '#050b18'],
]);
// where the words must be dark
const darkInk = (u) => (u > 0.4 && u < 0.98) || (u > 1.86 && u < 2.55);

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
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color();
scene.fog = new THREE.Fog(0, 5, 40);
const camera = new THREE.PerspectiveCamera(40, 1, 0.06, 420);
const sun = new THREE.DirectionalLight('#fff6ec', 2.5);
sun.position.set(-9, 11, 17);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 5;
sun.shadow.normalBias = 0.03;
sun.shadow.bias = -0.0004;
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 1, far: 60 });
const fill = new THREE.HemisphereLight('#ffffff', '#c9c9c9', 1);
fill.position.set(0, 0.3, 1);
scene.add(sun, sun.target, fill);

// soft boxes for metal to reflect
{
  const room = new THREE.Scene();
  room.background = new THREE.Color('#15171c');
  const card = (w, h, x, y, z, power, tint = '#ffffff') => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    m.material.color.set(tint).multiplyScalar(power);
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  card(9, 4, -4, 6, 7, 7);
  card(3, 12, 9, 0, 3, 3.5, '#dfe8ff');
  card(14, 1.4, 0, -8, 4, 3);
  card(5, 5, -9, -3, -2, 1.4, '#ffd9c4');
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(room, 0.03).texture;
  pm.dispose();
}

const post = createPost(renderer);
const audio = createAudio();

// lettering inside the world uses the bundled font, so wait for it
await Promise.race([
  Promise.all([document.fonts.load(`600 40px ${FONT}`), document.fonts.load(`700 40px ${FONT}`)]),
  new Promise((r) => setTimeout(r, 2500)),
]).catch(() => {});

const keyboard = createKeyboard();
const transistor = createTransistor();
const stages = [
  keyboard,
  createPixels(),
  createBrowser(),
  createSystem(),
  createChip(),
  createWires(),
  createByte(),
  transistor,
];
for (const s of stages) scene.add(s.group);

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
let slant = 0; // on tall screens the keyboard lies diagonally, so its keys stay big enough to tap
const orbit = { x: 0, y: 0, tx: 0, ty: 0, hx: 0, hy: 0 };

function setLetter(char, code) {
  letter = makeLetter(char, code);
  for (const s of stages) s.setLetter(letter);
  $('letter').textContent = char === ' ' ? '␣' : char;
  if (u > 6.85) {
    if (gate !== letter.bit5) audio.switchTo(letter.bit5);
    gate = letter.bit5;
    gateAt = Infinity;
  }
  caption(true);
}

function press(char, code) {
  audio.start();
  audio.keyDown();
  setLetter(char, code);
  keyboard.press(letter.code, true);
  $('brandkey').animate?.(
    [{ transform: 'translateY(0)' }, { transform: 'translateY(3px)' }, { transform: 'none' }],
    { duration: 220 },
  );
  if (mode === 'surface') {
    mode = 'press';
    pressAt = clock;
    playing = true;
    document.body.classList.add('diving');
  } else if (mode === 'dive') pulse = 0.0001;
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

let shown = -1;
let swap = 0;
function caption(force) {
  const i = mode === 'surface' || mode === 'press' ? 0 : clamp(Math.round(u), 0, 7);
  const past = u - STOPS[i].hold;
  const near = i > 0 && past > (i === 7 ? -0.12 : -0.09) && past < 0.25;
  $('story').classList.toggle('on', near && mode !== 'rise');
  if (i !== shown) {
    railButtons.forEach((b, j) => b.setAttribute('aria-current', j === i ? 'step' : 'false'));
    $('size').textContent = STOPS[i].size;
  }
  if (i !== shown || force) {
    shown = i;
    clearTimeout(swap);
    const [t, p] = SCRIPT[i](letter);
    if (i) {
      $('title').textContent = t;
      $('text').textContent = p;
    }
    $('flip').hidden = !(i === 7 && letter.twin);
    $('up').hidden = i !== 7;
    if (letter.twin) $('flip').textContent = `Switch to ${letter.twin}`;
  }
}

function setPlaying(on) {
  playing = on;
  if (on) goal = null;
  $('play').textContent = on ? 'Pause' : 'Play';
}
$('play').addEventListener('click', () => {
  if (calm.matches) return goTo(Math.min(7, shown + 1));
  if (!playing && u > END - 0.05) return rise();
  setPlaying(!playing);
});
if (calm.matches) $('play').textContent = 'Next';
const soundLabel = () => ($('sound').textContent = audio.muted ? 'Sound off' : 'Sound on');
soundLabel();
$('sound').addEventListener('click', () => {
  audio.toggle();
  soundLabel();
});
$('up').addEventListener('click', rise);
$('flip').addEventListener('click', () => {
  press(letter.twin, letter.code);
  setTimeout(() => keyboard.press(letter.code, false), 120);
});
// a mouse click should not leave a button holding the keyboard
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('button');
  if (b && e.detail > 0 && b.id !== 'native') b.blur();
});

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (e.key === 'Shift') {
    keyboard.setShift(true);
    keyboard.press(e.code, true);
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.isComposing) return;
  const onButton = e.target.closest?.('button');
  if (e.key === 'Escape') return rise();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (mode !== 'dive') return;
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    const from = goal === null ? shown : STOPS.findIndex((s) => s.hold === goal);
    goTo(clamp(from + step, 0, 7));
    return;
  }
  if (onButton && (e.key === ' ' || e.key === 'Enter')) return;
  if ([...e.key].length !== 1) {
    keyboard.press(e.code, true);
    return;
  }
  if (e.target.id === 'typed') return; // the phone keyboard path below handles it
  e.preventDefault();
  press(e.key, e.code);
});
addEventListener('keyup', (e) => {
  if (e.key === 'Shift') keyboard.setShift(false);
  keyboard.press(e.code, false);
  if (mode === 'surface' || mode === 'press') audio.keyUp();
});
addEventListener('blur', () => {
  keyboard.setShift(false);
  Object.values(KEYS).forEach((k) => keyboard.press(k.code, false));
});
const typed = $('typed');
$('native').addEventListener('click', () => typed.focus());
typed.addEventListener('input', () => {
  const ch = [...typed.value].pop();
  typed.value = '';
  if (!ch) return;
  press(ch);
  setTimeout(() => keyboard.press(letter.code, false), 160);
  if (mode === 'press') typed.blur();
});

const ray = new THREE.Raycaster();
const pt = new THREE.Vector2();
function keyUnder(e) {
  pt.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  ray.setFromCamera(pt, camera);
  return ray.intersectObjects(keyboard.caps, false)[0]?.object.userData.code;
}
let drag = null;
let stickyShift = false;
view.addEventListener('pointerdown', (e) => {
  audio.start();
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  try {
    view.setPointerCapture(e.pointerId);
  } catch {
    /* the pointer can already be gone */
  }
  if (mode !== 'surface') return;
  const code = keyUnder(e);
  if (!code) return;
  drag.code = code;
  if (code.startsWith('Shift')) {
    stickyShift = !stickyShift;
    keyboard.setShift(stickyShift);
    keyboard.press('ShiftLeft', stickyShift);
    audio.keyDown();
    return;
  }
  const k = KEYS.find((q) => q.code === code);
  if (k || code === 'Space') press(k ? (stickyShift ? k.upper : k.lower) : ' ', code);
  else {
    keyboard.press(code, true);
    audio.keyDown();
  }
});
view.addEventListener('pointermove', (e) => {
  orbit.hx = e.clientX / innerWidth - 0.5;
  orbit.hy = e.clientY / innerHeight - 0.5;
  if (!drag) {
    view.style.cursor = mode === 'surface' ? (keyUnder(e) ? 'pointer' : '') : 'grab';
    return;
  }
  if (e.pointerId !== drag.id || mode === 'surface' || mode === 'press') return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  orbit.tx = clamp(orbit.tx - dx * 0.005, -1.6, 1.6);
  if (e.pointerType === 'touch') steer(-dy * 0.0035);
  else orbit.ty = clamp(orbit.ty - dy * 0.004, -0.7, 0.7);
});
const letGo = () => {
  if (drag?.code && !drag.code.startsWith('Shift')) {
    keyboard.press(drag.code, false);
    if (stickyShift) {
      stickyShift = false;
      keyboard.press('ShiftLeft', false);
      keyboard.setShift(false);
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
  // pull back until the whole keyboard fits
  const wide = 2 * D * Math.tan((camera.userData.fov * Math.PI) / 360) * a;
  slant = a < 0.8 ? 1.02 : 0;
  surface = Math.min(0, Math.log(wide / (slant ? 9.6 : 14.2)) / Math.log(RATIO));
  if (mode === 'surface' || u === before) u = surface;
}
addEventListener('resize', resize);
resize();

function move(dt) {
  if (mode === 'press') {
    if (clock - pressAt > 0.55) {
      mode = 'dive';
      audio.boom();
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
    want = lerp(0.036, 0.46, smooth(0.07, 0.36, d));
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

const q = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

function frame(dt) {
  clock += dt;
  move(dt);
  if (pulse > 0) pulse = pulse + dt / 1.5 >= 1 ? 0 : pulse + dt / 1.5;

  // on arrival the switch waits a breath, then takes the letter's bit
  if (u > 6.85 && mode === 'dive') {
    if (gateAt === Infinity && gate !== letter.bit5) gateAt = clock + 0.9;
    if (clock >= gateAt) {
      gate = letter.bit5;
      gateAt = Infinity;
      audio.switchTo(gate);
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
  const lying = slant * smooth(0.5, 0, u);
  const drift = u > 6.85 && !calm.matches ? Math.sin(clock * 0.16) * 0.3 : 0;
  const tilt = clamp(SHOT.tilt(u) + orbit.y * free, u > 6.7 ? 0.2 : -0.9, 1.35);
  q.setFromAxisAngle(Z, SHOT.yaw(u) - lying + orbit.x * free + drift);
  q.multiply(qa.setFromAxisAngle(X, tilt));
  q.multiply(qa.setFromAxisAngle(Z, SHOT.roll(u)));
  camera.quaternion.copy(q);
  camera.position.set(0, 0, D).applyQuaternion(q);
  camera.fov = camera.userData.fov + rushing * 9;

  // leave room for the words: beside them on wide screens, above them on tall ones
  const aside = SHOT.aside(u);
  const wide = camera.aspect > 1.15;
  const sx = wide ? 0.1 * aside : 0;
  const drop = smooth(0.45, 0, u); // the keyboard sits below the title
  const sy = (wide ? 0.02 : 0.13) * aside - (wide ? 0.17 : slant ? 0.12 : 0.1) * drop;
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
  fill.intensity = SHOT.sky(u);
  scene.environmentIntensity = SHOT.env(u);
  sun.castShadow = sun.intensity > 0.3;

  const ctx = {
    dt,
    t: clock,
    camera,
    pulse,
    gate,
    idle: mode === 'surface' && !calm.matches,
    span: 18 * Math.tan((camera.userData.fov * Math.PI) / 360) * camera.aspect,
    pointScale: h * renderer.getPixelRatio() * 0.5 * camera.projectionMatrix.elements[5],
  };
  stages.forEach((s, i) => {
    const local = u - i;
    // the transistor stays hidden until we are inside its window
    s.group.visible = local > (i === 7 ? -0.6 : -1.05) && local < 1.12;
    if (!s.group.visible) return;
    s.group.scale.setScalar(RATIO ** local);
    s.update({ ...ctx, local });
  });

  const p = post.uniforms;
  p.centre.value.set(0.5 + sx, 0.5 + sy);
  p.focus.value = D;
  p.dof.value = SHOT.dof(u);
  p.bloom.value = SHOT.bloom(u);
  p.vignette.value = SHOT.vignette(u);
  p.speed.value = calm.matches ? 0 : rushing;
  p.time.value = clock;
  post.render(scene, camera);

  document.body.classList.toggle('dark-ink', darkInk(u));
  rail.style.setProperty('--at', clamp(u / 7).toFixed(4));
  caption();
  audio.update(dt, u, mode === 'surface' ? 0 : uv, mode !== 'surface');
}

for (const s of stages) s.setLetter(letter);
if (new URLSearchParams(location.search).has('still')) {
  // for screenshots and debugging: window.keystroke.at(3.2, 'k') draws exactly one moment
  window.keystroke = {
    at(depth, char, settle = 60) {
      if (char) setLetter(char);
      mode = depth > 0 ? 'dive' : 'surface';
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
