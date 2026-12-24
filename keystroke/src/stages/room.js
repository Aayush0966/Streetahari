// 0. The room. Everything here was modelled and lit in Blender (see art/room.py), in metres:
// x is right, y points at the wall behind the monitor, z is up, and the keyboard is the origin.
import { THREE, clamp, lerp, smooth, canvas, canvasTexture, grain, FONT } from '../util.js';
import { KEYS, drawChar, ANCHOR_Y } from '../letter.js';
import { RATIO, SKIN } from '../scale.js';
import { bake, lightRig, loadModel, loadPicture, loadData, surface } from '../baked.js';

export const LEGEND_EM = 0.46; // size of the typed letters, in the units the fall is measured in
const METRE = 21; // those units, per metre
const BONE = '#e9ecea';
const PETROL = '#1f5663';
const MARIGOLD = '#e8941a';
const DARK = '#1b2a2e';
const INK = '#0d2126';
const EM = (LEGEND_EM / METRE) * 1000; // the same letters in millimetres of screen
const LIMIT = 34;

const WORDS = {
  Backspace: 'Delete',
  Tab: 'Tab',
  CapsLock: 'Caps',
  Enter: 'Send',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  ControlLeft: 'Ctrl',
  AltLeft: 'Alt',
  MetaLeft: 'Cmd',
  Space: '',
  MetaRight: 'Cmd',
  AltRight: 'Alt',
  ControlRight: 'Ctrl',
};

// where you can go, and which way you face when you get there
export const SPOTS = {
  seat: { eye: [0, -0.7, 0.5], look: [0.02, 0.3, 0.145], name: 'Desk' },
  window: { eye: [-0.86, -0.5, 0.78], look: [-1.3, 1.0, 0.7], name: 'Window' },
  shelf: { eye: [0.98, -0.16, 0.66], look: [1.16, 0.66, 0.68], name: 'Shelf' },
  bench: { eye: [0.5, -2.2, 0.46], look: [0.0, 0.6, 0.34], name: 'Bench' },
};

export async function createRoom(onProgress) {
  const [
    model,
    info,
    nearDay,
    nearNight,
    farDay,
    farNight,
    clothDay,
    clothNight,
    viewDay,
    viewNight,
  ] = await Promise.all([
    loadModel('room', onProgress),
    loadData('room'),
    ...['near-day', 'near-night', 'far-day', 'far-night', 'cloth-day', 'cloth-night'].map((n) =>
      loadPicture(`room-${n}.webp`),
    ),
    loadPicture('window-day.webp', { colour: true, flip: true }),
    loadPicture('window-night.webp', { colour: true, flip: true }),
  ]);
  const group = new THREE.Group();
  const world = new THREE.Group();
  world.scale.setScalar(METRE);
  world.rotation.x = -(Math.PI / 2 - info.monitor.tilt);
  group.add(world);
  world.add(model);
  const rig = lightRig();
  rig.roomFrom = { value: new THREE.Matrix4() };
  rig.leaves.value = 1;

  // ---------- surfaces ----------
  const light = {
    near: [
      { map: nearDay, top: info.tops[0] },
      { map: nearNight, top: info.tops[1] },
    ],
    far: [
      { map: farDay, top: info.tops[0] },
      { map: farNight, top: info.tops[1] },
    ],
    cloth: [
      { map: clothDay, top: info.tops[0] },
      { map: clothNight, top: info.tops[1] },
    ],
  };

  const fine = grain(256, 3);
  const weave = grain(256, 8, 2);
  const LOOK = {
    walnut: { roughness: 0.38, envMapIntensity: 0.9 },
    oak: { roughness: 0.5 },
    floor: { roughness: 0.42, envMapIntensity: 0.8 },
    wall: { roughness: 0.95, bumpMap: weave, bumpScale: 0.35 },
    felt: { bumpMap: weave, bumpScale: 1.2 },
    case: { roughness: 0.34, metalness: 1 },
    'glass-black': { roughness: 0.08 },
    linen: { side: THREE.DoubleSide },
    lantern: { side: THREE.DoubleSide },
    bench_fabric: { color: new THREE.Color('#2f7f86') },
  };
  const made = new Map();
  const nodes = {};
  model.traverse((o) => {
    nodes[o.name] = o;
    if (!o.isMesh) return;
    const set =
      o.material.name === 'linen' ? 'cloth' : (o.userData.set ?? o.parent?.userData.set ?? 'near');
    const id = `${set}/${o.material.name}`;
    if (!made.has(id)) {
      const m = surface(o.material, LOOK[o.material.name] ?? {});
      if (/glass|transmission/i.test(m.name) && m.name !== 'glass-black') {
        Object.assign(m, { transparent: true, opacity: 0.25, roughness: 0.02, metalness: 0 });
        m.color.set('#e8f4f2');
        m.depthWrite = false;
      }
      if (/leaves|flower/i.test(m.name)) {
        m.side = THREE.DoubleSide;
        m.alphaTest = 0.5;
        m.transparent = false;
      }
      made.set(id, bake(m, rig, ...light[set], { soft: m.metalness > 0.5 ? 0.35 : 0.06 }));
    }
    o.material = made.get(id);
    o.matrixAutoUpdate = true;
  });
  const own = (name, changes) => {
    const o = nodes[name];
    const m = surface(o.material, changes);
    o.material = bake(m, rig, ...light.near);
    return m;
  };

  // ---------- keyboard ----------
  const KB = info.keyboard;
  const kb = nodes.keyboard;
  const UNIT = 160;
  const atlas = canvas(Math.ceil(KB.columns * UNIT), 5 * UNIT);
  const g = atlas.getContext('2d');
  const tex = canvasTexture(atlas);
  tex.anisotropy = 16;
  const legendOf = Object.fromEntries(KEYS.map((k) => [k.code, [k.lower, k.upper]]));
  const capMat = bake(
    new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.6,
      bumpMap: fine,
      bumpScale: 0.12,
      envMapIntensity: 0.9,
    }),
    rig,
    ...light.near,
    { soft: 0.1 },
  );
  const keys = {};
  for (const code in info.keys) {
    const k = info.keys[code];
    const mesh = nodes[`key_${code}`];
    mesh.material = capMat;
    keys[code] = {
      code,
      at: k.at,
      cell: k.cell,
      mesh,
      rest: mesh.position.z,
      down: 0,
      v: 0,
      y: 0,
      kick: 0,
      kv: 0,
      near: 0,
    };
  }
  const paint = (k, up) => {
    const [cx, row, units] = k.cell;
    const [x, y, w, h] = [cx * UNIT, row * UNIT, units * UNIT, UNIT];
    const word = WORDS[k.code];
    const tint =
      k.code === 'Enter' ? MARIGOLD : word !== undefined && k.code !== 'Space' ? PETROL : BONE;
    g.fillStyle = tint;
    g.fillRect(x, y, w, h);
    if (word !== undefined) {
      g.font = `600 30px ${FONT}`;
      g.fillStyle = tint === MARIGOLD ? DARK : BONE;
      g.textAlign = 'left';
      g.fillText(word, x + 27, y + h * 0.6);
    } else {
      g.fillStyle = DARK;
      drawChar(g, legendOf[k.code][up ? 1 : 0], x + w / 2, y + h / 2, h * 0.5);
    }
  };
  const paintAll = (up) => {
    for (const c in keys) paint(keys[c], up);
    tex.needsUpdate = true;
  };
  paintAll(false);
  const lamps = Array.from({ length: 8 }, (_, i) =>
    own(`lamp_${i}`, { emissive: new THREE.Color('#8fe8ff'), emissiveIntensity: 0 }),
  );
  const leds = Array.from({ length: 5 }, (_, i) =>
    own(`router_led_${i}`, { emissive: new THREE.Color('#6dffc0'), emissiveIntensity: 1 }),
  );
  const bulb = own('lamp_bulb', { emissive: new THREE.Color('#ffc987'), emissiveIntensity: 0 });
  const lantern = [...made.values()].find((m) => m.name === 'lantern');
  if (lantern) lantern.emissive = new THREE.Color('#ffc58a');

  // ---------- the monitor ----------
  const { w: SW, h: SH } = info.monitor;
  const [WMM, HMM] = [SW * 1000, SH * 1000];
  const scr = canvas(2048, Math.round((2048 * SH) / SW));
  const page = scr.getContext('2d');
  const mm = scr.width / WMM;
  const scrTex = canvasTexture(scr);
  scrTex.generateMipmaps = true;
  const screenMat = new THREE.MeshBasicMaterial({ map: scrTex });
  const screen = nodes.mon_screen;
  const onGlass = new THREE.Group(); // origin at the bottom middle of the glass, in metres
  onGlass.position.fromArray(info.monitor.at);
  onGlass.rotation.x = Math.PI / 2 - info.monitor.tilt;
  world.add(onGlass);
  screen.visible = false;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), screenMat);
  glass.position.set(0, SH / 2, 0.0004);
  onGlass.add(glass);

  // the page: everything in millimetres from the top left corner
  const FIELD = { x: 44, y: 246, w: 414, h: 58 };
  const SEND = { x: 470, y: 246, w: 84, h: 58 };
  const TO = { x: 0, y: 30, w: 0, h: 34 };
  const LINE = FIELD.y + FIELD.h / 2 + 1; // the anchor line of the letters
  let text = '';
  let chosen = -1; // the letter we fall into, drawn on its own so that it stays sharp
  let slots = [];
  let hot = ''; // what the pointer is over
  let city = 'Tokyo';
  let thread = []; // { text, mine, note }
  let sealed = false;
  let caretOn = true;
  const font = (size, weight = 500) => {
    page.font = `${weight} ${size}px ${FONT}`;
  };
  const cut = (s, max) => {
    if (page.measureText(s).width <= max) return s;
    let t = s;
    while (t && page.measureText(`${t}…`).width > max) t = [...t].slice(0, -1).join('');
    return `${t}…`;
  };
  function layout() {
    page.save();
    page.setTransform(1, 0, 0, 1, 0, 0);
    font(100);
    let x = FIELD.x + 16;
    slots = [...text].map((char) => {
      const m = page.measureText(char);
      const adv = (m.width / 100) * EM;
      const mid = ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 200) * EM;
      const s = { char, x, adv, mid: char === ' ' ? x + adv / 2 : x + mid };
      x += adv;
      return s;
    });
    page.restore();
    return x;
  }
  const pill = (r, fill, stroke) => {
    page.beginPath();
    page.roundRect(r.x, r.y, r.w, r.h, Math.min(r.h / 2, r.r ?? 12));
    if (fill) {
      page.fillStyle = fill;
      page.fill();
    }
    if (stroke) {
      page.strokeStyle = stroke;
      page.lineWidth = 1.4;
      page.stroke();
    }
  };
  let endX = 0;
  function draw() {
    page.setTransform(mm, 0, 0, mm, 0, 0);
    page.fillStyle = '#f3f7f6';
    page.fillRect(0, 0, WMM, HMM);
    page.textBaseline = 'alphabetic';
    page.textAlign = 'left';
    // who it goes to
    font(17, 600);
    TO.w = page.measureText(city).width + 50;
    TO.x = WMM - 44 - TO.w;
    pill({ ...TO, r: 17 }, hot === 'to' ? '#cfe3e1' : '#dfebe9');
    page.fillStyle = INK;
    page.fillText(city, TO.x + 16, TO.y + 23);
    page.beginPath();
    page.moveTo(TO.x + TO.w - 25, TO.y + 14.5);
    page.lineTo(TO.x + TO.w - 19.5, TO.y + 20.5);
    page.lineTo(TO.x + TO.w - 14, TO.y + 14.5);
    page.lineWidth = 2;
    page.strokeStyle = INK;
    page.stroke();
    font(17, 500);
    page.fillStyle = '#48636a';
    page.textAlign = 'right';
    page.fillText('To a phone in', TO.x - 9, TO.y + 23);
    page.textAlign = 'left';
    if (sealed) {
      // an empty page, so that the letters in front of it are easy to read
    } else if (!thread.length) {
      page.fillStyle = INK;
      font(56, 750);
      page.fillText('Type a message', FIELD.x - 3, 139);
      font(17.5, 500);
      page.fillStyle = '#48636a';
      page.fillText('Press Send and follow it to the other side of the world.', FIELD.x, 174);
      page.fillText('Or hold down any key, and fall inside it.', FIELD.x, 199);
    } else {
      // newest at the bottom
      let y = 226;
      for (const b of [...thread].reverse()) {
        if (y < 84) break;
        font(21, 500);
        const s = cut(b.text, 330);
        const w = page.measureText(s).width + 34;
        const x = b.mine ? WMM - 44 - w : 44;
        if (b.note) {
          font(13, 500);
          page.fillStyle = '#48636a';
          page.textAlign = b.mine ? 'right' : 'left';
          page.fillText(b.note, b.mine ? WMM - 48 : 48, y);
          page.textAlign = 'left';
          y -= 14;
        }
        pill({ x, y: y - 40, w, h: 40, r: 18 }, b.mine ? PETROL : '#dfe9e7');
        font(21, 500);
        page.fillStyle = b.mine ? '#ffffff' : INK;
        page.fillText(s, x + 17, y - 13);
        y -= 54;
      }
    }
    // the line you write on
    pill({ ...FIELD, r: 15 }, '#ffffff', INK);
    endX = layout();
    font(EM, 500);
    page.fillStyle = INK;
    if (!sealed)
      slots.forEach((s, i) => {
        if (i !== chosen) page.fillText(s.char, s.x, LINE + ANCHOR_Y * EM);
      });
    if (hot.startsWith('letter')) {
      const s = slots[+hot.slice(6)];
      if (s) {
        page.fillStyle = MARIGOLD;
        page.fillRect(s.x, FIELD.y + 46, s.adv, 2.4);
      }
    }
    const ready = text.trim().length > 0;
    pill({ ...SEND, r: 15 }, ready ? (hot === 'send' ? '#ffb03c' : MARIGOLD) : '#d9e2e0');
    page.fillStyle = ready ? INK : '#5d7378';
    font(21, 700);
    page.textAlign = 'center';
    page.fillText('Send', SEND.x + SEND.w / 2, SEND.y + 36.5);
    page.textAlign = 'left';
    scrTex.needsUpdate = true;
  }
  const at = (x, y) => [x / 1000 - SW / 2, SH - y / 1000]; // page millimetres to glass metres

  const heroCv = canvas(1024, 1024);
  const heroTex = canvasTexture(heroCv);
  const HERO = EM / 720; // metres
  const hero = new THREE.Mesh(
    new THREE.PlaneGeometry(HERO, HERO),
    new THREE.MeshBasicMaterial({ map: heroTex, transparent: true, depthWrite: false }),
  );
  hero.visible = false;
  hero.position.z = 0.0008;
  const caret = new THREE.Mesh(
    new THREE.PlaneGeometry(0.0017, 0.026),
    new THREE.MeshBasicMaterial({ color: INK }),
  );
  caret.position.z = 0.0008;
  onGlass.add(hero, caret);

  // ---------- outside ----------
  const outside = new THREE.Mesh(
    new THREE.PlaneGeometry(21, 18, 8, 8).rotateX(Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { a: { value: viewDay }, b: { value: viewNight }, night: rig.night },
      vertexShader:
        'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D a, b; uniform float night;
        void main(){ gl_FragColor = vec4(mix(texture2D(a, vUv).rgb * 2.3, texture2D(b, vUv).rgb * 1.1, night), 1.); }`,
    }),
  );
  outside.position.set(-3.6, 9, 1.5);
  world.add(outside);
  const panes = new THREE.Mesh(
    new THREE.PlaneGeometry(
      info.window[1] - info.window[0],
      info.window[3] - info.window[2],
    ).rotateX(Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: '#000000',
      roughness: 0.03,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
    }),
  );
  panes.position.set(
    (info.window[0] + info.window[1]) / 2,
    info.wall + 0.13,
    (info.window[2] + info.window[3]) / 2,
  );
  world.add(panes);

  // ---------- prints on the walls ----------
  const art = [
    // nested frames, a gate, a skyline of bits, and rings
    (c, w, h) => {
      ['#1f5663', '#e8a93a', '#dfe8e3', '#2f7f86', '#f0c56a', '#16323a'].forEach((f, i) => {
        c.fillStyle = f;
        const k = 1 - i * 0.165;
        c.beginPath();
        c.roundRect(w / 2 - w * 0.4 * k, h / 2 - h * 0.4 * k, w * 0.8 * k, h * 0.8 * k, 40 * k);
        c.fill();
      });
    },
    (c, w, h) => {
      c.fillStyle = '#e8a93a';
      c.beginPath();
      c.arc(w / 2, h * 0.36, w * 0.24, 0, 7);
      c.fill();
      c.fillStyle = '#1f5663';
      for (let i = 0; i < 9; i++) c.fillRect(w * 0.1, h * (0.58 + i * 0.036), w * 0.8, h * 0.018);
    },
    (c, w, h) => {
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 6; x++) {
          c.fillStyle = ((x * 7 + y * 11 + x * y) % 5) % 2 ? '#1f5663' : '#d9e4df';
          c.beginPath();
          c.arc(w * (0.18 + x * 0.128), h * (0.15 + y * 0.1), w * 0.047, 0, 7);
          c.fill();
        }
    },
    (c, w, h) => {
      c.lineWidth = h * 0.028;
      for (let i = 0; i < 9; i++) {
        c.strokeStyle = i % 3 ? '#2f7f86' : '#e8a93a';
        c.beginPath();
        c.arc(w * 0.28, h * 0.92, h * (0.14 + i * 0.09), Math.PI, 0);
        c.stroke();
      }
    },
  ];
  ['pic1', 'pic2', 'pic3', 'pic4'].forEach((n, i) => {
    const o = nodes[`${n}_print`];
    if (!o) return;
    const [w, h] = i === 3 ? [1024, 712] : [736, 1024];
    const cv = canvas(w, h, (c) => {
      c.fillStyle = '#f0f1e8';
      c.fillRect(0, 0, w, h);
      art[i](c, w, h);
    });
    const t = canvasTexture(cv);
    t.flipY = false;
    o.material = bake(
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }),
      rig,
      ...light.far,
    );
  });

  // ---------- things you can point at ----------
  const box = (id, x0, x1, y0, y1, z0, z1) => ({
    id,
    box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)),
  });
  const [wx0, wx1, wz0, wz1] = info.window;
  const [lx, ly, lz] = info.shade;
  const [rx, ry, rz] = info.router;
  const THINGS = [
    box('lamp', lx - 0.09, lx + 0.09, ly - 0.09, ly + 0.09, lz - 0.05, lz + 0.1),
    box('lamp', -0.84, -0.62, 0.02, 0.27, 0, 0.36),
    box('router', rx - 0.12, rx + 0.12, ry - 0.08, ry + 0.09, rz, rz + 0.2),
    box('radio', 1.32, 1.52, info.wall - 0.22, info.wall, rz, rz + 0.2),
    box('window', wx0, wx1, info.wall, info.wall + 0.2, wz0, wz1),
    box('bench', -0.18, 1.28, -3, -1.95, info.floor, info.floor + 1.1),
    box('shelf', 0.47, 1.95, info.wall - 0.2, info.wall, 0.48, 1.2),
    box('monitor', -SW / 2, SW / 2, 0.28, 0.33, 0.12, 0.47),
  ];

  const ray = new THREE.Ray();
  const inv = new THREE.Matrix4();
  const hit = new THREE.Vector3();
  const plane = new THREE.Plane();
  const nrm = new THREE.Vector3();
  /** What a ray from the camera touches: a key, a place on the page, or a thing. */
  function touch(worldRay) {
    const best = { id: '', d: Infinity };
    inv.copy(world.matrixWorld).invert();
    ray.copy(worldRay).applyMatrix4(inv);
    ray.direction.normalize();
    // the keys
    nrm.set(0, 0, 1).applyQuaternion(kb.quaternion);
    plane.setFromNormalAndCoplanarPoint(nrm, hit.copy(kb.position).addScaledVector(nrm, 0.0095));
    if (ray.intersectPlane(plane, hit)) {
      const d = hit.distanceTo(ray.origin);
      const p = kb.worldToLocal(world.localToWorld(hit.clone()));
      for (const c in keys) {
        const k = keys[c];
        const u = k.cell[2] * info.pitch;
        if (Math.abs(p.x - k.at[0]) < u / 2 && Math.abs(p.y - k.at[1]) < info.pitch / 2)
          Object.assign(best, { id: 'key', code: c, d });
      }
      const bx = KB.w / 2 - 0.018;
      if (Math.abs(p.x - bx) < 0.014 && Math.abs(p.y - (KB.h / 2 - 0.0165)) < 0.014)
        Object.assign(best, { id: 'knob', d });
    }
    // the page
    nrm.set(0, 0, 1).applyQuaternion(onGlass.quaternion);
    plane.setFromNormalAndCoplanarPoint(nrm, onGlass.position);
    if (ray.direction.dot(nrm) < 0 && ray.intersectPlane(plane, hit)) {
      const d = hit.distanceTo(ray.origin);
      const p = onGlass.worldToLocal(world.localToWorld(hit.clone()));
      const x = (p.x + SW / 2) * 1000;
      const y = (SH - p.y) * 1000;
      if (d < best.d && x > 0 && y > 0 && x < WMM && y < HMM) {
        const inside = (r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
        let id = 'page';
        let i = -1;
        if (inside(SEND)) id = 'send';
        else if (inside(TO)) id = 'to';
        else if (inside(FIELD)) {
          i = slots.findIndex((s) => x >= s.x && x < s.x + s.adv);
          id = i >= 0 ? 'letter' : 'field';
        }
        Object.assign(best, { id, d, i });
      }
    }
    const onPage = 'i' in best && best.id !== 'key' && best.id !== 'knob';
    for (const t of THINGS) {
      if (onPage && t.id === 'monitor') continue; // its box reaches past the glass
      if (!ray.intersectBox(t.box, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (d < best.d - 0.002) Object.assign(best, { id: t.id, d });
    }
    return best;
  }

  let letter = null;
  let shift = false;
  let night = 0;
  let wantNight = 0;
  const target = new THREE.Vector3();
  const drawHero = () => {
    const c = heroCv.getContext('2d');
    c.clearRect(0, 0, 1024, 1024);
    c.fillStyle = INK;
    drawChar(c, letter.char, 512, 512, 1024 * 0.72);
    heroTex.needsUpdate = true;
  };
  const place = () => {
    const s = slots[chosen];
    const [x, y] = s ? at(s.mid, LINE) : at(FIELD.x + 26, LINE);
    hero.position.x = x;
    hero.position.y = y;
  };
  /** Puts the letter we fall into at the centre of the world. */
  const aim = () => {
    const ink = letter ? letter.ink : [0, 0];
    target
      .set(
        hero.position.x + (ink[0] * EM) / 1000,
        hero.position.y + (ink[1] * EM) / 1000,
        hero.position.z,
      )
      .applyQuaternion(onGlass.quaternion)
      .add(onGlass.position)
      .multiplyScalar(METRE)
      .applyQuaternion(world.quaternion);
    world.position.copy(target).negate();
    world.position.z += SKIN / RATIO;
    world.updateMatrix();
  };
  layout();
  draw();
  place();
  aim();

  return {
    group,
    world,
    rig,
    info,
    METRE,
    touch,
    keys,
    get text() {
      return text;
    },
    get night() {
      return wantNight;
    },
    setNight(on, now) {
      wantNight = on ? 1 : 0;
      if (now) night = wantNight;
    },
    write(char) {
      if ([...text].length >= LIMIT || endX > FIELD.x + FIELD.w - 26) return false;
      text += char;
      draw();
      return true;
    },
    erase() {
      text = [...text].slice(0, -1).join('');
      draw();
    },
    setText(t) {
      text = '';
      endX = 0;
      for (const c of t) if (!this.write(c)) break;
      draw();
    },
    setCity(name) {
      city = name;
      draw();
    },
    setThread(list) {
      thread = list;
      draw();
    },
    /** the words lift off the page while they are being sealed */
    setSealed(on) {
      sealed = on;
      draw();
    },
    slots: () => slots.map((s) => ({ char: s.char, at: at(s.mid, LINE) })),
    glass: onGlass,
    /** Chooses which letter of the message to fall into; none means the last one. */
    choose(i = slots.length - 1) {
      chosen = i;
      draw();
      place();
      aim();
      hero.visible = true;
    },
    unchoose() {
      chosen = -1;
      hero.visible = false;
      draw();
    },
    setShift(on) {
      if (on === shift) return;
      shift = on;
      paintAll(on);
    },
    pan: (code) => (keys[code] ? clamp(keys[code].at[0] / 0.16, -1, 1) * 0.5 : 0),
    press(code, on) {
      const k = keys[code];
      if (!k) return;
      k.down = on ? 1 : 0;
      if (on)
        for (const c in keys) {
          const q = keys[c];
          const d = Math.hypot(q.at[0] - k.at[0], q.at[1] - k.at[1]) / 0.024;
          if (d > 0) q.wait = { t: d * 0.028, v: 2.6 / (1 + d * d * 0.35) };
        }
    },
    setLetter(L) {
      letter = L;
      const k = keys[L.code];
      const pair = legendOf[L.code];
      if (k && pair && !pair.includes(L.char)) {
        // a different keyboard layout: print what this key really types
        pair[L.shifted ? 1 : 0] = L.char;
        if (!L.shifted) pair[1] = L.char.toUpperCase();
        paint(k, shift);
        tex.needsUpdate = true;
      }
      if (chosen >= 0 && slots[chosen] && slots[chosen].char !== L.char) {
        const list = [...text];
        list[chosen] = L.char;
        text = list.join('');
        draw();
        place();
      }
      drawHero();
      aim();
    },
    hover(h) {
      const next = h.id === 'letter' ? `letter${h.i}` : h.id;
      for (const c in keys) keys[c].near = c === h.code ? 1 : 0;
      if (next !== hot && (/^(send|to|letter)/.test(next) || /^(send|to|letter)/.test(hot))) {
        hot = next;
        draw();
      }
      hot = next;
    },
    /** `hold` is 0…1 while a key is being held down for the fall */
    update({ local, dt, t, volume, beat, typing, hold, holdCode }) {
      rig.time.value = t;
      night += (wantNight - night) * (1 - Math.exp(-dt * 2.6));
      if (Math.abs(wantNight - night) < 0.002) night = wantNight;
      rig.night.value = night;
      rig.roomFrom.value.copy(world.matrixWorld).invert();
      const h = Math.min(dt, 0.02);
      const settle = smooth(0.3, 0.6, local);
      for (const c in keys) {
        const k = keys[c];
        if (k.wait && (k.wait.t -= dt) <= 0) {
          k.kv += k.wait.v;
          k.wait = null;
        }
        let want = k.down * (1 - settle) - k.near * 0.12;
        if (hold > 0 && c === holdCode) want += Math.sin(t * 90) * 0.12 * hold;
        k.v += ((want - k.y) * 1100 - k.v * 44) * h;
        k.y = clamp(k.y + k.v * h, -0.3, 1.12);
        k.kv += (-k.kick * 520 - k.kv * 13) * h;
        k.kick += k.kv * h;
        k.mesh.position.z = k.rest + (-k.y * 0.19 + k.kick * 0.9) * 0.0225;
      }
      caretOn = typing && t % 1.06 < 0.6;
      caret.visible = caretOn && !sealed && local < 0.35;
      const [cx, cy] = at(slots.length ? endX + 1.4 : FIELD.x + 17, LINE - 1);
      caret.position.x = cx;
      caret.position.y = cy;
      nodes.knob.rotation.z = lerp(2.3, -2.3, volume ?? 0.8);
      nodes.knob_mark.rotation.z = nodes.knob.rotation.z;
      const a = nodes.knob.rotation.z + Math.PI / 2;
      nodes.knob_mark.position.x = nodes.knob.position.x + Math.cos(a) * 0.0068;
      nodes.knob_mark.position.y = nodes.knob.position.y + Math.sin(a) * 0.0068;
      lamps.forEach((m, i) => {
        const w = letter?.bits.slice(-8)[i] ? 1.6 + (beat ?? 0) * 3 : 0.02;
        m.emissiveIntensity += (w - m.emissiveIntensity) * (1 - Math.exp(-dt * 12));
      });
      leds.forEach((m, i) => {
        const on = i < 3 || Math.sin(t * (7 + i * 3)) * Math.sin(t * 2.3 + i) > -0.2 ? 1 : 0.1;
        m.emissiveIntensity = on * (2.4 + rig.wave.value.y * 4);
      });
      bulb.emissiveIntensity = night * 14;
      if (lantern) lantern.emissiveIntensity = night * 0.75;
      const glow = lerp(1.42, 0.86, night);
      screenMat.color.setRGB(glow, glow * 1.01, glow * 1.03);
    },
  };
}
