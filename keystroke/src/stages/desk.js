// 0. The desk: a keyboard, a monitor and morning light. The letter you press appears on the screen.
import {
  THREE,
  clamp,
  lerp,
  smooth,
  random,
  loft,
  roundRect,
  canvas,
  canvasTexture,
  grain,
  FONT,
} from '../util.js';
import { KEY_ROWS, KEYS, drawChar } from '../letter.js';
import { RATIO } from '../scale.js';

const PITCH = 0.8;
export const LEGEND_EM = 0.46; // size of the typed letter on the screen
const UNIT = 256; // texture pixels per key width
const LEAN = 0.1; // how far the monitor tips back
const FACING = Math.PI / 2 - LEAN;

const BONE = '#e9ecea';
const PETROL = '#1f5663';
const MARIGOLD = '#e8941a';
const DARK = '#1b2a2e';
const byCode = Object.fromEntries(KEY_ROWS.flat().map((k) => [k.code, k]));
const key = (code, w = 1) => ({ ...byCode[code], code, w });
const word = (code, w, text, tint = PETROL) => ({ code, w, word: text, tint });

const FULL = [
  [...KEY_ROWS[0].map((k) => key(k.code)), word('Backspace', 2, 'Delete')],
  [
    word('Tab', 1.5, 'Tab'),
    ...KEY_ROWS[1].map((k) => key(k.code, k.code === 'Backslash' ? 1.5 : 1)),
  ],
  [
    word('CapsLock', 1.75, 'Caps'),
    ...KEY_ROWS[2].map((k) => key(k.code)),
    word('Enter', 2.25, 'Return', MARIGOLD),
  ],
  [
    word('ShiftLeft', 2.25, 'Shift'),
    ...KEY_ROWS[3].map((k) => key(k.code)),
    word('ShiftRight', 2.75, 'Shift'),
  ],
  [
    word('ControlLeft', 1.25, 'Ctrl'),
    word('AltLeft', 1.25, 'Alt'),
    word('MetaLeft', 1.25, 'Cmd'),
    word('Space', 6.25, '', BONE),
    word('MetaRight', 1.25, 'Cmd'),
    word('AltRight', 1.25, 'Alt'),
    word('ControlRight', 2.5, 'Ctrl'),
  ],
];
// tall screens get a small keyboard with letters big enough to tap
const letters = (s) => [...s].map((c) => key(`Key${c}`));
const SMALL = [
  letters('QWERTYUIOP'),
  letters('ASDFGHJKL'),
  [word('ShiftLeft', 1.5, 'Shift'), ...letters('ZXCVBNM'), word('Backspace', 1.5, 'Delete')],
  [
    key('Comma', 1.25),
    word('Space', 5.5, '', BONE),
    key('Period', 1.25),
    word('Enter', 2, 'Return', MARIGOLD),
  ],
];

/** One keycap: sloped sides, a finger dish on top, each row tipped its own way. */
function capGeometry(units, height, tip, convex, cell) {
  const w = units * PITCH - 0.045;
  const h = PITCH - 0.045;
  const top = (inset, drop = 0) => {
    const pts = roundRect(w - inset * 2, h - inset * 2, Math.max(0.03, 0.13 - inset * 0.25), 5);
    return pts.map(([x, y]) => {
      const nx = x / (w / 2 - 0.09);
      const ny = y / (h / 2 - 0.09);
      const dish = convex ? -0.045 * ny * ny : 0.036 * (units > 1.6 ? nx ** 8 : nx * nx);
      return [x, y + 0.02, height + tip * y + dish - drop];
    });
  };
  const loops = [
    roundRect(w, h, 0.05, 5).map(([x, y]) => [x, y, -0.02]),
    roundRect(w - 0.01, h - 0.01, 0.06, 5).map(([x, y]) => [x, y, 0.06]),
    top(0.072, 0.05),
    top(0.082, 0.018),
    top(0.1, 0.004),
    top(0.125),
    top(0.19),
    top(0.27),
    top(0.34),
  ];
  const n = loops[0].length;
  const pos = loops.flat(2);
  const idx = [];
  for (let l = 0; l < loops.length - 1; l++)
    for (let i = 0; i < n; i++) {
      const a = l * n + i;
      const b = l * n + ((i + 1) % n);
      idx.push(a, b, b + n, a, b + n, a + n);
    }
  const last = (loops.length - 1) * n;
  pos.push(0, 0.02, height);
  for (let i = 0; i < n; i++) idx.push(last + i, last + ((i + 1) % n), pos.length / 3 - 1);
  const uv = [];
  for (let i = 0; i < pos.length; i += 3)
    uv.push(
      lerp(cell[0], cell[2], clamp(pos[i] / w + 0.5, 0.03, 0.97)),
      lerp(cell[1], cell[3], clamp((pos[i + 1] - 0.02) / h + 0.5, 0.03, 0.97)),
    );
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function woodTexture() {
  const W = 2048;
  const H = 1024;
  const rnd = random(4);
  return canvas(W, H, (g) => {
    g.fillStyle = '#7a4d2e';
    g.fillRect(0, 0, W, H);
    const planks = 4;
    for (let p = 0; p < planks; p++) {
      const y0 = (p * H) / planks;
      const ph = H / planks;
      g.save();
      g.beginPath();
      g.rect(0, y0, W, ph);
      g.clip();
      g.fillStyle = `rgba(${rnd() < 0.5 ? '40,20,8' : '190,130,80'},${rnd() * 0.2})`;
      g.fillRect(0, y0, W, ph);
      const eye = y0 + ph * (0.2 + rnd() * 0.6);
      const cx = rnd() * W;
      for (let i = 0; i < 260; i++) {
        // long rings that bow around a heart line
        const off = (rnd() - 0.5) * 2;
        const y = eye + off * ph;
        const bow = (1 - Math.abs(off)) * 34 * Math.sign(off || 1);
        g.strokeStyle = `rgba(${rnd() < 0.7 ? '46,24,10' : '205,150,98'},${0.05 + rnd() * 0.16})`;
        g.lineWidth = 0.6 + rnd() * 2.2;
        g.beginPath();
        for (let x = 0; x <= W; x += 32) {
          const d = (x - cx) / (W * 0.24);
          const yy = y + bow * Math.exp(-d * d) + Math.sin(x * 0.006 + i * 0.13) * 3;
          if (x) g.lineTo(x, yy);
          else g.moveTo(x, yy);
        }
        g.stroke();
      }
      for (let i = 0; i < 900; i++) {
        g.fillStyle = `rgba(32,15,6,${rnd() * 0.3})`;
        g.fillRect(rnd() * W, y0 + rnd() * ph, 6 + rnd() * 26, 1);
      }
      g.restore();
      g.fillStyle = 'rgba(20,10,4,.75)';
      g.fillRect(0, y0, W, 2);
    }
  });
}

export function createDesk() {
  const group = new THREE.Group();
  const world = new THREE.Group(); // x right, y away from you, z up
  group.add(world);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const add = (geo, mat, parent = world, x = 0, y = 0, z = 0, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const fine = grain(256, 3);
  const aluminium = std({ color: '#c3c9cb', roughness: 0.34, metalness: 1, roughnessMap: null });
  const graphite = std({ color: '#23282b', roughness: 0.42, metalness: 0.7 });

  // ---------- room ----------
  const wood = canvasTexture(woodTexture());
  wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
  wood.repeat.set(1.5, 1.6);
  const woodBump = wood.clone();
  woodBump.colorSpace = THREE.NoColorSpace;
  add(
    new THREE.PlaneGeometry(64, 26, 32, 13),
    std({ map: wood, roughness: 0.5, bumpMap: woodBump, bumpScale: 0.2 }),
    world,
    0,
    -4,
    0,
    false,
  );
  const wall = add(
    new THREE.PlaneGeometry(120, 60, 24, 12).rotateX(Math.PI / 2),
    std({ color: '#7fa294', roughness: 0.95, bumpMap: grain(512, 9, 3), bumpScale: 0.6 }),
    world,
    0,
    11,
    14,
    false,
  );
  wall.material.bumpMap.repeat.set(12, 6);

  // leaves outside the window: never seen, only their shadows
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0).quadraticCurveTo(0.42, 0.55, 0, 1.7).quadraticCurveTo(-0.42, 0.55, 0, 0);
  const hidden = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plant = new THREE.Group();
  world.add(plant);
  const branches = [];
  const rl = random(16);
  for (let b = 0; b < 10; b++) {
    const branch = new THREE.Group();
    const n = 15;
    const inst = new THREE.InstancedMesh(new THREE.ShapeGeometry(leaf, 5), hidden, n);
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      o.position.set(Math.sin(i * 0.22) * 0.5, i * 0.52, 0);
      o.rotation.set(rl() * 0.7, rl() * 0.7, (i % 2 ? -1 : 1) * (0.75 + rl() * 0.5));
      o.scale.setScalar((1.25 - i * 0.045) * (0.8 + rl() * 0.4));
      o.updateMatrix();
      inst.setMatrixAt(i, o.matrix);
    }
    inst.castShadow = true;
    inst.frustumCulled = false;
    branch.add(inst);
    branches.push(branch);
    plant.add(branch);
  }

  // ---------- parts that depend on the shape of the window ----------
  const keyMat = std({ roughness: 0.62, bumpMap: fine, bumpScale: 0.16, envMapIntensity: 0.8 });
  let rig = null;

  function build(tall) {
    const layout = tall ? SMALL : FULL;
    const set = new THREE.Group();
    world.add(set);
    const units = tall ? 10 : 15;
    const bay = tall ? 0 : 1.9; // room for the volume knob
    const rows = layout.length;
    const kbW = (units + bay) * PITCH;
    const kbH = rows * PITCH;

    // --- legends, painted into one texture laid out like the keyboard itself
    const AW = Math.ceil((units + 0.5) * UNIT);
    const atlas = canvas(AW, rows * UNIT);
    const tex = canvasTexture(atlas);
    tex.anisotropy = 16;
    const g = atlas.getContext('2d');
    const legendOf = Object.fromEntries(KEYS.map((k) => [k.code, [k.lower, k.upper]]));
    const kb = new THREE.Group();
    set.add(kb);
    const mat = keyMat.clone();
    mat.map = tex;
    const keys = {};
    const caps = [];
    const HEIGHT = tall ? [0.4, 0.36, 0.35, 0.36] : [0.46, 0.41, 0.36, 0.36, 0.37];
    const TIP = tall ? [0.03, -0.02, -0.08, -0.1] : [0.08, 0.02, -0.04, -0.1, -0.12];
    layout.forEach((row, r) => {
      const total = row.reduce((n, k) => n + k.w, 0);
      let x = (units - total) / 2;
      for (const k of row) {
        const px = [x * UNIT, r * UNIT, k.w * UNIT, UNIT];
        const cell = [px[0] / AW, 1 - (r + 1) / rows, (px[0] + px[2]) / AW, 1 - r / rows];
        const mesh = new THREE.Mesh(
          capGeometry(k.w, HEIGHT[r], TIP[r], k.code === 'Space', cell),
          mat,
        );
        mesh.castShadow = mesh.receiveShadow = true;
        const pos = [(x + k.w / 2 - units / 2 - bay / 2) * PITCH, ((rows - 1) / 2 - r) * PITCH];
        mesh.position.set(pos[0], pos[1], 0);
        mesh.userData.code = k.code;
        kb.add(mesh);
        caps.push(mesh);
        keys[k.code] = { ...k, mesh, pos, px, top: HEIGHT[r], down: 0, v: 0, y: 0, kick: 0, kv: 0 };
        x += k.w;
      }
    });
    const paint = (k, up) => {
      const [x, y, w, h] = k.px;
      g.fillStyle = k.tint ?? BONE;
      g.fillRect(x, y, w, h);
      if (k.word !== undefined) {
        g.font = `600 ${tall ? 52 : 46}px ${FONT}`;
        g.fillStyle = k.tint === MARIGOLD ? DARK : BONE;
        g.textAlign = 'left';
        g.fillText(k.word, x + 42, y + h * 0.6);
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

    // --- case
    const m = 0.22;
    const R = (d, r, z) => ({ pts: roundRect(kbW + d * 2, kbH + d * 2, r, 8), z });
    const body = add(
      loft([
        R(m - 0.12, 0.2, -0.62),
        R(m + 0.02, 0.3, -0.5),
        R(m + 0.06, 0.34, -0.2),
        R(m + 0.05, 0.34, 0.1),
        R(m + 0.015, 0.32, 0.15),
        R(m - 0.03, 0.29, 0.16),
        R(0.05, 0.1, 0.16),
        R(0.02, 0.08, 0.13),
        R(0.02, 0.08, -0.08),
      ]),
      std({ color: '#b9c4c3', roughness: 0.36, metalness: 0.92, bumpMap: fine, bumpScale: 0.05 }),
      kb,
    );
    body.material.bumpMap = null;

    let knob = null;
    let lamps = null;
    if (bay) {
      const kx = kbW / 2 - (bay * PITCH) / 2 + 0.05;
      add(
        loft([
          { pts: roundRect(bay * PITCH - 0.12, kbH - 0.04, 0.1), z: -0.05 },
          { pts: roundRect(bay * PITCH - 0.12, kbH - 0.04, 0.1), z: 0.16 },
          { pts: roundRect(bay * PITCH - 0.17, kbH - 0.09, 0.08), z: 0.19 },
        ]),
        std({ color: '#20272a', roughness: 0.5, metalness: 0.4 }),
        kb,
        kx,
        0,
        0,
      );
      // a knurled volume knob
      const kn = [];
      for (let i = 0; i < 96; i++) kn.push(i % 2 ? 0.465 : 0.49);
      const ring = (s, z) => ({
        pts: kn.map((q, i) => [
          Math.cos((i / 96) * 6.28319) * q * s,
          Math.sin((i / 96) * 6.28319) * q * s,
        ]),
        z,
      });
      const smoothRing = (s, z) => ({
        pts: kn.map((_, i) => [Math.cos((i / 96) * 6.28319) * s, Math.sin((i / 96) * 6.28319) * s]),
        z,
      });
      knob = new THREE.Group();
      knob.position.set(kx, kbH / 2 - 0.68, 0.19);
      kb.add(knob);
      add(
        loft([
          ring(1, 0),
          ring(1, 0.36),
          smoothRing(0.45, 0.4),
          smoothRing(0.41, 0.42),
          smoothRing(0.39, 0.4),
          smoothRing(0.1, 0.395),
        ]),
        std({ color: '#d9a441', roughness: 0.28, metalness: 1 }),
        knob,
      ).userData.knob = true;
      add(new THREE.BoxGeometry(0.05, 0.17, 0.02), graphite, knob, 0, 0.27, 0.405, false);
      // eight small lamps: the byte of the last key
      lamps = [];
      for (let i = 0; i < 8; i++) {
        const l = add(
          new THREE.SphereGeometry(0.055, 16, 12),
          new THREE.MeshStandardMaterial({
            color: '#0c1416',
            emissive: '#8fe8ff',
            emissiveIntensity: 0,
            roughness: 0.2,
          }),
          kb,
          kx - 0.24 + Math.floor(i / 4) * 0.48,
          -0.05 - (i % 4) * 0.38,
          0.2,
          false,
        );
        lamps.push(l.material);
      }
    }
    kb.rotation.x = 0.1;
    kb.position.set(0, tall ? -2.1 : -2.05, 0.72);

    // --- monitor
    const sw = tall ? 8.1 : 13;
    const sh = tall ? 7.4 : 6.7;
    const mon = new THREE.Group();
    mon.position.set(0, tall ? 1.5 : 1.9, tall ? 0.95 : 0.9);
    mon.rotation.x = FACING; // its own x is right, y is up the glass, z is towards you
    set.add(mon);
    const slab = (w, h, r, z0, z1) =>
      loft([
        { pts: roundRect(w - 0.1, h - 0.1, r), z: z0 },
        { pts: roundRect(w, h, r), z: z0 + 0.06 },
        { pts: roundRect(w, h, r), z: z1 - 0.03 },
        { pts: roundRect(w - 0.05, h - 0.05, r), z: z1 },
      ]);
    add(slab(sw + 0.42, sh + 0.42, 0.26, -0.38, -0.02), aluminium, mon, 0, sh / 2 + 0.2, 0);
    add(
      slab(sw + 0.32, sh + 0.32, 0.2, -0.04, -0.004),
      std({ color: '#050708', roughness: 0.12 }),
      mon,
      0,
      sh / 2 + 0.2,
      0,
      false,
    );
    const px = tall ? 1536 : 2048;
    const scr = canvas(px, Math.round((px * sh) / sw));
    const scrTex = canvasTexture(scr);
    const screen = add(
      new THREE.PlaneGeometry(sw, sh),
      new THREE.MeshBasicMaterial({ map: scrTex, color: new THREE.Color(1.36, 1.38, 1.4) }),
      mon,
      0,
      sh / 2 + 0.2,
      0,
      false,
    );
    screen.receiveShadow = false;
    screen.userData.screen = true;
    // stand
    const neck = add(
      new THREE.CylinderGeometry(0.4, 0.4, 3.2, 40).rotateX(Math.PI / 2),
      aluminium,
      set,
      0,
      mon.position.y + 0.75,
      1.6,
    );
    neck.castShadow = true;
    add(
      loft([
        { pts: roundRect(4.4, 2.6, 0.4, 10), z: 0 },
        { pts: roundRect(4.4, 2.6, 0.4, 10), z: 0.07 },
        { pts: roundRect(4.3, 2.5, 0.38, 10), z: 0.1 },
      ]),
      aluminium,
      set,
      0,
      mon.position.y + 0.55,
      0,
    );

    // where the typed letter lands, in monitor coordinates
    const unit = px / sw;
    const left = tall ? 0.75 : 1.1;
    const spot = [-sw / 2 + left + 0.34, 0.2 + (tall ? 1.15 : 1.12)];
    const page = scr.getContext('2d');
    const drawPage = (again) => {
      const X = left * unit;
      const Y = (v) => (sh - v) * unit; // v measured up from the bottom of the glass
      page.fillStyle = '#f3f7f6';
      page.fillRect(0, 0, scr.width, scr.height);
      page.fillStyle = '#0d2126';
      page.textAlign = 'left';
      const big = tall ? 1.42 : 1.62;
      page.font = `750 ${big * unit}px ${FONT}`;
      const title = again ? ['Press another', 'key'] : ['Press any key'];
      const lines = tall
        ? again
          ? ['Press', 'another key']
          : ['Press', 'any key']
        : title.length > 1
          ? ['Press another key']
          : title;
      const size = again && !tall ? 1.36 : big;
      page.font = `750 ${size * unit}px ${FONT}`;
      const topY = tall ? 5.55 : 3.72;
      lines.forEach((t, i) => page.fillText(t, X - 0.06 * unit, Y(topY - i * size * 0.96)));
      page.fillStyle = '#48636a';
      const small = tall ? 0.42 : 0.33;
      page.font = `500 ${small * unit}px ${FONT}`;
      const words = tall
        ? ['Fall through the screen and', 'the chip, down to the atoms.']
        : [
            'You’ll fall through the screen, the browser, the system and the chip,',
            'down to the one switch that knows your letter.',
          ];
      words.forEach((t, i) => page.fillText(t, X, Y((tall ? 3.15 : 2.92) - i * small * 1.32)));
      // the text field
      page.strokeStyle = '#0d2126';
      page.lineWidth = 0.035 * unit;
      page.beginPath();
      page.roundRect(
        X,
        Y(spot[1] - 0.2 + 0.44),
        (tall ? 6.4 : 5.2) * unit,
        0.88 * unit,
        0.16 * unit,
      );
      page.stroke();
      scrTex.needsUpdate = true;
    };
    drawPage(false);
    const heroCv = canvas(1024, 1024);
    const heroTex = canvasTexture(heroCv);
    const planeSize = LEGEND_EM / 0.72;
    const hero = add(
      new THREE.PlaneGeometry(planeSize, planeSize),
      new THREE.MeshBasicMaterial({ map: heroTex, transparent: true, depthWrite: false }),
      mon,
      spot[0],
      spot[1],
      0.004,
      false,
    );
    hero.receiveShadow = false;
    hero.visible = false;
    const caret = add(
      new THREE.PlaneGeometry(0.035, 0.5),
      new THREE.MeshBasicMaterial({ color: '#0d2126' }),
      mon,
      spot[0] - 0.2,
      spot[1],
      0.004,
      false,
    );
    caret.receiveShadow = false;

    // --- the cable: a coil, then a run to the monitor
    const pts = [];
    const cx = tall ? -2.6 : -4.3;
    const y0 = kb.position.y + kbH / 2 + 0.2;
    const y1 = mon.position.y + 0.9;
    pts.push(new THREE.Vector3(cx, y0, 0.45));
    const loops = 9;
    for (let i = 0; i <= loops * 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const k = i / (loops * 14);
      pts.push(
        new THREE.Vector3(
          cx + 0.35 + k * 1.9,
          y0 + 0.62 + Math.cos(a) * 0.2,
          0.24 + Math.sin(a) * 0.2,
        ),
      );
    }
    pts.push(
      new THREE.Vector3(cx + 2.7, y0 + 0.9, 0.09),
      new THREE.Vector3(-0.6, y1, 0.09),
      new THREE.Vector3(-0.2, y1 + 0.2, 0.6),
    );
    const cable = { value: -1 };
    const cableMat = std({ color: '#e0a02a', roughness: 0.55 });
    cableMat.onBeforeCompile = (s) => {
      s.uniforms.at = cable;
      s.vertexShader = `varying float vRun;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRun = uv.x;',
      );
      s.fragmentShader = `uniform float at; varying float vRun;\n${s.fragmentShader}`.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += vec3(3., 3.6, 4.) * exp(-pow((vRun - at) * 22., 2.));`,
      );
    };
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 900, 0.06, 10), cableMat, set);

    // --- things people leave on desks
    if (!tall) {
      const mug = new THREE.Group();
      mug.position.set(9.2, -0.7, 0);
      set.add(mug);
      const glaze = std({ color: '#2f6f79', roughness: 0.22, envMapIntensity: 1.3 });
      const prof = [
        [0, 0],
        [0.72, 0],
        [0.8, 0.06],
        [0.82, 0.3],
        [0.82, 1.72],
        [0.8, 1.77],
        [0.76, 1.78],
        [0.73, 1.74],
        [0.72, 0.2],
        [0, 0.16],
      ];
      add(
        new THREE.LatheGeometry(
          prof.map((q) => new THREE.Vector2(...q)),
          64,
        ).rotateX(Math.PI / 2),
        glaze,
        mug,
      );
      add(
        new THREE.TorusGeometry(0.48, 0.1, 18, 40, Math.PI * 1.1)
          .rotateX(Math.PI / 2)
          .rotateY(Math.PI * 0.45),
        glaze,
        mug,
        0.72,
        0,
        0.92,
      );
      add(
        new THREE.CircleGeometry(0.73, 48),
        std({ color: '#2a1408', roughness: 0.08 }),
        mug,
        0,
        0,
        1.45,
        false,
      );
      mug.rotation.z = -0.6;
      const book = new THREE.Group();
      book.position.set(-9.6, -1.3, 0);
      book.rotation.z = 0.14;
      set.add(book);
      add(
        loft([
          { pts: roundRect(3.5, 4.8, 0.12), z: 0 },
          { pts: roundRect(3.5, 4.8, 0.12), z: 0.32 },
          { pts: roundRect(3.46, 4.76, 0.1), z: 0.34 },
        ]),
        std({ color: '#d5dedb', roughness: 0.8 }),
        book,
      );
      add(
        loft([
          { pts: roundRect(3.6, 4.9, 0.14), z: 0.33 },
          { pts: roundRect(3.6, 4.9, 0.14), z: 0.39 },
          { pts: roundRect(3.56, 4.86, 0.12), z: 0.41 },
        ]),
        std({ color: '#234e59', roughness: 0.75, bumpMap: fine, bumpScale: 0.4 }),
        book,
      );
      const pen = new THREE.Group();
      pen.position.set(0.1, 0.1, 0.52);
      pen.rotation.z = -0.35;
      book.add(pen);
      add(
        new THREE.CylinderGeometry(0.1, 0.1, 3.1, 6),
        std({ color: MARIGOLD, roughness: 0.45 }),
        pen,
      );
      add(
        new THREE.ConeGeometry(0.1, 0.34, 24),
        std({ color: '#d8b48a', roughness: 0.8 }),
        pen,
        0,
        1.72,
        0,
      );
      add(new THREE.ConeGeometry(0.035, 0.12, 16), graphite, pen, 0, 1.84, 0);
      add(new THREE.CylinderGeometry(0.105, 0.105, 0.24, 24), aluminium, pen, 0, -1.6, 0);
    }

    return {
      tall,
      set,
      kb,
      keys,
      caps,
      knob,
      lamps,
      mon,
      screen,
      spot,
      drawPage,
      hero,
      heroCv,
      heroTex,
      caret,
      cable,
      legendOf,
      paint,
      tex,
      paintAll,
    };
  }

  const rigs = {};
  let letter = null;
  let shift = false;
  let typed = false;
  let sent = 9;
  const drawHero = () => {
    const c = rig.heroCv.getContext('2d');
    c.clearRect(0, 0, 1024, 1024);
    c.fillStyle = '#0d1417';
    drawChar(c, letter.char, 512, 512, 1024 * 0.72);
    rig.heroTex.needsUpdate = true;
    rig.lamps?.forEach((m, i) => (m.userData.on = letter.bits.slice(-8)[i]));
  };

  const T = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const look = new THREE.Vector3();
  const mix3 = (a, b, k, into) => into.copy(a).lerp(b, k);
  const from = new THREE.Vector3();
  const pose = { angle: 0 };

  return {
    group,
    pose,
    get caps() {
      return rig.caps;
    },
    get targets() {
      return [...rig.caps, rig.screen, ...(rig.knob ? rig.knob.children : [])];
    },
    shape(tall) {
      const id = tall ? 'tall' : 'wide';
      rigs[id] ??= build(tall);
      if (rig) rig.set.visible = false;
      rig = rigs[id];
      rig.set.visible = true;
      if (letter) drawHero();
      rig.paintAll(shift);
    },
    setShift(on) {
      if (on === shift) return;
      shift = on;
      rig.paintAll(on);
    },
    /** where a key is, from -1 (left) to 1 (right) */
    pan: (code) => (rig.keys[code] ? clamp(rig.keys[code].pos[0] / 7, -1, 1) * 0.5 : 0),
    press(code, on) {
      const k = rig.keys[code];
      if (!k) return;
      k.down = on ? 1 : 0;
      if (on)
        for (const c in rig.keys) {
          // the blow travels through the case
          const q = rig.keys[c];
          const d = Math.hypot(q.pos[0] - k.pos[0], q.pos[1] - k.pos[1]);
          if (d > 0) q.wait = { t: d * 0.028, v: 2.6 / (1 + d * d * 0.35) };
        }
    },
    type(on) {
      typed = on;
      if (on) sent = 0;
    },
    again: () => Object.values(rigs).forEach((r) => r.drawPage(true)),
    setLetter(L) {
      letter = L;
      const k = rig.keys[L.code];
      const pair = rig.legendOf[L.code];
      if (k && pair && !pair.includes(L.char)) {
        // a different keyboard layout: print what this key really types
        pair[L.shifted ? 1 : 0] = L.char;
        if (!L.shifted) pair[1] = L.char.toUpperCase();
        rig.paint(k, shift);
        rig.tex.needsUpdate = true;
      }
      drawHero();
    },
    hover(code) {
      for (const c in rig.keys) rig.keys[c].near = c === code ? 1 : 0;
    },
    update({ local, dt, t, idle, volume, beat }) {
      const h = Math.min(dt, 0.02);
      const settle = smooth(0.3, 0.6, local);
      for (const c in rig.keys) {
        const k = rig.keys[c];
        if (k.wait && (k.wait.t -= dt) <= 0) {
          k.kv += k.wait.v;
          k.wait = null;
        }
        let want = k.down * (1 - settle);
        if (idle && !want) {
          const w = Math.sin(k.pos[0] * 0.5 + k.pos[1] * 0.4 - t * 0.9);
          want = smooth(0.95, 1, w) * 0.22;
        }
        want -= (k.near ?? 0) * 0.16;
        k.v += ((want - k.y) * 1100 - k.v * 44) * h;
        k.y = clamp(k.y + k.v * h, -0.3, 1.12);
        k.kv += (-k.kick * 520 - k.kv * 13) * h;
        k.kick += k.kv * h;
        k.mesh.position.z = -k.y * 0.19 + k.kick * 0.9;
      }
      sent += dt;
      rig.cable.value = sent < 1.2 ? sent * 1.9 - 0.1 : -1;
      rig.hero.visible = typed && letter !== null;
      rig.hero.scale.setScalar(
        1 + 0.5 * Math.exp(-Math.max(0, sent - 0.12) * 9) * (sent < 2 ? 1 : 0),
      );
      rig.caret.visible = local < 0.4 && (t % 1.06 < 0.6 || !idle);
      rig.caret.position.x = rig.spot[0] + (typed ? 0.3 : -0.2);
      if (rig.knob) rig.knob.rotation.z = lerp(2.3, -2.3, volume ?? 0.8);
      rig.lamps?.forEach((m) => {
        const w = m.userData.on ? 1.6 + (beat ?? 0) * 3 : 0.02;
        m.emissiveIntensity += (w - m.emissiveIntensity) * (1 - Math.exp(-dt * 12));
      });
      branches.forEach((b, i) => {
        // six over the keys, four higher up for the wall
        if (i < 6) b.position.set(-16 + i * 3.1, -7.4 + (i % 3) * 1.5, 7.2 + (i % 2) * 1.6);
        else b.position.set(-15 + (i - 6) * 5.2, 8.2, 9.6 + (i % 2) * 1.4);
        b.rotation.set(
          -0.9 + Math.sin(t * 0.5 + i) * 0.03,
          0.5,
          -0.5 + i * 0.22 + Math.sin(t * 0.7 + i * 2) * 0.05,
        );
      });

      // the shot: whole desk, then down at your key, then up and into the screen
      const k = letter && rig.keys[letter.code];
      const ink = letter ? letter.ink : [0, 0];
      const tall = rig.tall;
      T[0].set(tall ? 0 : 0.1, tall ? 0.2 : 0.35, tall ? 3.0 : 2.2);
      from
        .set(k ? k.pos[0] : 0, k ? k.pos[1] : 0, 0.4)
        .applyEuler(rig.kb.rotation)
        .add(rig.kb.position);
      T[1].copy(from).lerp(T[0], 0.22);
      T[2]
        .set(rig.spot[0] + ink[0] * LEGEND_EM, rig.spot[1] + ink[1] * LEGEND_EM, 0.004)
        .applyEuler(rig.mon.rotation)
        .add(rig.mon.position);
      const a = smooth(0, 0.24, local);
      const b = smooth(0.16, 0.56, local);
      mix3(T[0], T[1], a, look);
      mix3(look, T[2], b, look);
      const angle = lerp(lerp(tall ? 1.05 : 1.08, 0.86, a), FACING, b);
      pose.angle = angle;
      world.rotation.x = -angle;
      world.position.copy(look).applyEuler(world.rotation).negate();
      world.position.z += (1 / RATIO) * b;
    },
  };
}
