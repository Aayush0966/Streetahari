// 0. The page: a white keyboard on a red table. Its legends follow the real keyboard.
import {
  THREE,
  clamp,
  lerp,
  smooth,
  loft,
  roundRect,
  canvas,
  canvasTexture,
  FONT,
} from '../util.js';
import { KEY_ROWS, KEYS, drawChar } from '../letter.js';
import { RATIO } from '../scale.js';

const PITCH = 0.8;
export const LEGEND_EM = 0.46;
const TOP = 0.36;
const CELL = 256;
const COLS = 8;

const WIDE = {
  Backspace: [2, 'Delete', 'w'],
  Tab: [1.5, 'Tab', 'w'],
  CapsLock: [1.75, 'Caps', 'w'],
  Enter: [2.25, 'Return', 'g'],
  ShiftLeft: [2.25, 'Shift', 'b'],
  ShiftRight: [2.75, 'Shift', 'b'],
  Space: [6.25, '', 'w'],
};
const plain = (k) => ({ ...k, w: 1 });
const word = (code) => ({ code, w: WIDE[code][0], word: WIDE[code][1], tint: WIDE[code][2] });
const LAYOUT = [
  [...KEY_ROWS[0].map(plain), word('Backspace')],
  [
    word('Tab'),
    ...KEY_ROWS[1].map(plain).map((k) => (k.code === 'Backslash' ? { ...k, w: 1.5 } : k)),
  ],
  [word('CapsLock'), ...KEY_ROWS[2].map(plain), word('Enter')],
  [word('ShiftLeft'), ...KEY_ROWS[3].map(plain), word('ShiftRight')],
  [
    { code: 'ControlLeft', w: 1.5, word: 'Ctrl' },
    { code: 'AltLeft', w: 1.25, word: 'Alt' },
    { code: 'MetaLeft', w: 1.25, word: 'Cmd' },
    word('Space'),
    { code: 'MetaRight', w: 1.5, word: 'Cmd' },
    { code: 'AltRight', w: 1.5, word: 'Alt' },
    { code: 'ControlRight', w: 1.75, word: 'Ctrl' },
  ],
];

function capGeometry(units) {
  const w = units * PITCH - 0.05;
  const h = PITCH - 0.05;
  const at = (inset, r, z, dy = 0) => ({
    pts: roundRect(w - inset * 2, h - inset * 2, r).map(([x, y]) => [x, y + dy]),
    z,
  });
  return loft([
    at(0, 0.07, 0),
    at(0.004, 0.07, 0.05),
    at(0.05, 0.1, TOP - 0.06, 0.012),
    at(0.058, 0.1, TOP - 0.028, 0.012),
    at(0.075, 0.1, TOP - 0.006, 0.012),
    at(0.1, 0.1, TOP, 0.012),
    at(0.16, 0.09, TOP - 0.004, 0.012),
    at(0.27, 0.06, TOP - 0.008, 0.012),
  ]);
}

export function createKeyboard() {
  const group = new THREE.Group();
  const board = new THREE.Group();
  group.add(board);

  const white = new THREE.MeshStandardMaterial({ color: '#f5f5f5', roughness: 0.42 });
  const tints = {
    w: white,
    g: new THREE.MeshStandardMaterial({ color: '#0f9d4a', roughness: 0.42 }),
    b: new THREE.MeshStandardMaterial({ color: '#1240e0', roughness: 0.42 }),
  };

  const atlas = canvas(CELL * COLS, CELL * COLS);
  const atlasTex = canvasTexture(atlas);
  const g = atlas.getContext('2d');
  const legendMat = new THREE.MeshBasicMaterial({
    map: atlasTex,
    transparent: true,
    depthWrite: false,
  });
  legendMat.color.setScalar(0.9);
  const legendOf = Object.fromEntries(KEYS.map((k) => [k.code, [k.lower, k.upper]]));
  const cellOf = Object.fromEntries(KEYS.map((k, i) => [k.code, i]));
  const drawLegend = (code, up) => {
    const i = cellOf[code];
    const x = (i % COLS) * CELL;
    const y = Math.floor(i / COLS) * CELL;
    g.clearRect(x, y, CELL, CELL);
    g.fillStyle = '#0c0c0c';
    drawChar(g, legendOf[code][up ? 1 : 0], x + CELL / 2, y + CELL / 2, CELL * 0.72);
    atlasTex.needsUpdate = true;
  };

  const keys = {};
  const caps = [];
  const geos = new Map();
  const planeSize = LEGEND_EM / 0.72;
  LAYOUT.forEach((row, r) => {
    const total = row.reduce((n, k) => n + k.w, 0);
    let x = -total / 2;
    for (const k of row) {
      if (!geos.has(k.w)) geos.set(k.w, capGeometry(k.w));
      const mesh = new THREE.Mesh(geos.get(k.w), tints[k.tint ?? 'w']);
      mesh.castShadow = mesh.receiveShadow = true;
      const pos = [(x + k.w / 2) * PITCH, (2 - r) * PITCH];
      mesh.position.set(pos[0], pos[1], 0);
      x += k.w;
      board.add(mesh);
      caps.push(mesh);
      mesh.userData.code = k.code;
      const key = { ...k, mesh, pos, down: 0, v: 0, y: 0 };
      keys[k.code] = key;
      if (k.lower) {
        const geo = new THREE.PlaneGeometry(planeSize, planeSize);
        const i = cellOf[k.code];
        const u0 = (i % COLS) / COLS;
        const v1 = 1 - Math.floor(i / COLS) / COLS;
        const s = 1 / COLS;
        geo.attributes.uv.set([u0, v1, u0 + s, v1, u0, v1 - s, u0 + s, v1 - s]);
        key.legend = new THREE.Mesh(geo, legendMat);
        key.legend.position.set(0, 0.012, TOP + 0.003);
        mesh.add(key.legend);
        drawLegend(k.code, false);
      } else if (k.word) {
        const W = 512;
        const tex = canvasTexture(
          canvas(W, 128, (c) => {
            c.font = `500 58px ${FONT}`;
            c.fillStyle = k.tint && k.tint !== 'w' ? '#ffffff' : '#0c0c0c';
            c.textAlign = 'center';
            c.fillText(k.word, W / 2, 84);
          }),
        );
        const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
        const t = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), m);
        t.position.set(0, 0.012, TOP + 0.003);
        mesh.add(t);
      }
    }
  });

  // the case the keys sit in, and the table under it
  const caseMesh = new THREE.Mesh(
    loft([
      { pts: roundRect(12.5, 4.5, 0.3), z: -0.5 },
      { pts: roundRect(12.56, 4.56, 0.32), z: -0.3 },
      { pts: roundRect(12.5, 4.5, 0.3), z: 0.02 },
      { pts: roundRect(12.44, 4.44, 0.27), z: 0.05 },
      { pts: roundRect(12.1, 4.1, 0.1), z: 0.05 },
      { pts: roundRect(12.08, 4.08, 0.1), z: -0.04 },
    ]),
    new THREE.MeshStandardMaterial({ color: '#dcdcdc', roughness: 0.5 }),
  );
  caseMesh.castShadow = caseMesh.receiveShadow = true;
  board.add(caseMesh);
  const table = new THREE.Mesh(
    new THREE.PlaneGeometry(160, 160),
    new THREE.MeshStandardMaterial({ color: '#e8160c', roughness: 0.75, envMapIntensity: 0.4 }),
  );
  table.position.z = -0.5;
  table.receiveShadow = true;
  board.add(table);

  // a sharp copy of the one legend we fall into
  const HERO = 1024;
  const heroCv = canvas(HERO, HERO);
  const heroTex = canvasTexture(heroCv);
  const hero = new THREE.Mesh(
    new THREE.PlaneGeometry(planeSize, planeSize),
    new THREE.MeshBasicMaterial({ map: heroTex, transparent: true, depthWrite: false }),
  );
  hero.position.set(0, 0.012, TOP + 0.003);

  let letter = null;
  let target = keys.KeyK;
  let shift = false;

  return {
    group,
    caps,
    keyAt: (code) => keys[code],
    setShift(on) {
      if (on === shift) return;
      shift = on;
      for (const k of KEYS) drawLegend(k.code, on);
    },
    /** Physically press or release a key. */
    press(code, on) {
      if (keys[code]) keys[code].down = on ? 1 : 0;
    },
    setLetter(L) {
      letter = L;
      if (target.legend) target.legend.visible = true;
      target = keys[L.code] ?? keys.KeyK;
      // a different keyboard layout: print what this key really types
      const pair = legendOf[target.code];
      if (pair && !pair.includes(L.char)) {
        pair[L.shifted ? 1 : 0] = L.char;
        if (!L.shifted) pair[1] = L.char.toUpperCase();
        drawLegend(target.code, shift);
      }
      const c = heroCv.getContext('2d');
      c.clearRect(0, 0, HERO, HERO);
      c.fillStyle = '#0c0c0c';
      drawChar(c, L.char, HERO / 2, HERO / 2, HERO * 0.72);
      heroTex.needsUpdate = true;
      target.mesh.add(hero);
    },
    update({ local, dt, t, idle }) {
      // the sharp legend takes over once we start to fall
      hero.visible = letter !== null && local > 0.02;
      if (target.legend) target.legend.visible = !hero.visible;
      const settle = smooth(0.25, 0.6, local);
      for (const code in keys) {
        const k = keys[code];
        let want = k.down * (1 - settle);
        if (idle && !want) {
          // a slow wave runs through the keys while the page waits
          const w = Math.sin(k.pos[0] * 0.55 + k.pos[1] * 0.4 - t * 1.1);
          want = smooth(0.93, 1, w) * 0.3;
        }
        k.v += ((want - k.y) * 900 - k.v * 38) * Math.min(dt, 0.02);
        k.y = clamp(k.y + k.v * Math.min(dt, 0.02), -0.12, 1.1);
        if (settle === 1) k.y = 0;
        k.mesh.position.z = -k.y * 0.17;
      }
      // Glide from the whole keyboard to the exact dark spot in the letter.
      const go = smooth(0, 0.5, local);
      const ink = letter ? letter.ink : [0, 0];
      const surface = 1 / RATIO - TOP - 0.003;
      board.position.set(
        lerp(0, -(target.pos[0] + ink[0] * LEGEND_EM), go),
        lerp(0.35, -(target.pos[1] + 0.012 + ink[1] * LEGEND_EM), go),
        surface,
      );
    },
  };
}
