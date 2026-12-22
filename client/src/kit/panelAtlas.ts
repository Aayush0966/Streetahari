import * as THREE from 'three';
import { mulberry32 } from './random';

/**
 * Flat things that hang on houses, painted onto one canvas: shop signboards, iron railings
 * and washing. The signs name trades found on any street in town, never a real business.
 */
const COLS = 4;
const CELL_W = 512;
const CELL_H = 128;

type Sign = readonly [bg: string, ink: string, accent: string, main: string, small: string];
const SIGNS: readonly Sign[] = [
  ['#B3202A', '#FFFFFF', '#F2C230', 'किराना पसल', 'खाद्यान्न तथा दैनिक सामान'],
  ['#1E4F91', '#FFFFFF', '#F2C230', 'कपडा पसल', 'Suiting · Shirting · Sari'],
  ['#1D6B3A', '#FFFFFF', '#F4F1E8', 'मेडिकल हल', 'औषधि पसल'],
  ['#F2B705', '#8A1512', '#8A1512', 'चिया नास्ता', 'चिया · समोसा · चाउमिन'],
  ['#F4F1E8', '#1E4F91', '#B3202A', 'स्टेशनरी', 'Books · Copy · Photocopy'],
  ['#5B2C83', '#FFFFFF', '#F2C230', 'ब्युटी पार्लर', 'महिलाहरूका लागि'],
  ['#D35400', '#FFFFFF', '#FFFFFF', 'हार्डवेयर', 'सिमेन्ट · छड · पाइप · रङ'],
  ['#0E7C86', '#FFFFFF', '#F4F1E8', 'टेलरिङ सेन्टर', 'लेडिज तथा जेन्ट्स'],
  ['#1B1B1E', '#E6B800', '#E6B800', 'मोबाइल सेन्टर', 'मर्मत · रिचार्ज · सामान'],
  ['#8A1512', '#F6E3B4', '#F6E3B4', 'मिठाई पसल', 'दही · लड्डु · जेरी'],
  ['#E8E5DC', '#1D6B3A', '#1D6B3A', 'तरकारी तथा फलफूल', 'ताजा · सस्तो'],
  ['#254E70', '#FFFFFF', '#E94F37', 'साइकल मर्मत', 'पम्प · टायर · ट्युब'],
  ['#F0EEE8', '#B3202A', '#1E4F91', 'भाँडा पसल', 'स्टिल · आल्मुनियम · प्लास्टिक'],
  ['#2C3E50', '#FFFFFF', '#F2C230', 'इलेक्ट्रिकल', 'पंखा · तार · बल्ब'],
  ['#C2185B', '#FFFFFF', '#FFFFFF', 'फेन्सी स्टोर', 'Ladies · Gents · Kids'],
  ['#3F6B2E', '#FFFFFF', '#F2C230', 'कृषि सामग्री', 'मल · बीउ · औजार'],
];
export const SIGN_CELLS = SIGNS.length;
/** Public places we have no picture of get their mapped name on the front, and no more. */
const NAMES: Record<string, Sign> = {
  itahari_mall: ['#F4F1E8', '#1B2A41', '#F4F1E8', 'इटहरी मल', 'Itahari Mall'],
  pathibhara_mandir: ['#8A1512', '#F6D27A', '#F6D27A', 'पाथीभरा मन्दिर', 'Pathibhara Mandir'],
};
/** Iron railings, half a cell of pattern per metre. */
export const RAIL_CELLS = [SIGN_CELLS, SIGN_CELLS + 1, SIGN_CELLS + 2, SIGN_CELLS + 3] as const;
export const CLOTH_CELLS = [SIGN_CELLS + 4, SIGN_CELLS + 5, SIGN_CELLS + 6] as const;
const NAME_FROM = SIGN_CELLS + 8;
const ROWS = Math.ceil((NAME_FROM + Object.keys(NAMES).length) / COLS);
export const nameCell = (landmark: string | undefined) => {
  const i = landmark ? Object.keys(NAMES).indexOf(landmark) : -1;
  return i < 0 ? null : NAME_FROM + i;
};
const DEVANAGARI =
  '"Mukta", "Noto Sans Devanagari", "FreeSans", "Liberation Sans", Arial, sans-serif';

function paint(g: CanvasRenderingContext2D) {
  const at = (i: number) => [(i % COLS) * CELL_W, Math.floor(i / COLS) * CELL_H] as const;
  const board = ([bg, ink, accent, main, small]: Sign, cell: number) => {
    const [x, y] = at(cell);
    g.fillStyle = bg;
    g.fillRect(x, y, CELL_W, CELL_H);
    g.strokeStyle = accent;
    g.lineWidth = 6;
    g.strokeRect(x + 9, y + 9, CELL_W - 18, CELL_H - 18);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 58px ${DEVANAGARI}`;
    g.fillText(main, x + CELL_W / 2, y + 52, CELL_W - 60);
    g.font = `600 25px ${DEVANAGARI}`;
    g.fillText(small, x + CELL_W / 2, y + 99, CELL_W - 60);
  };
  SIGNS.forEach(board);
  Object.values(NAMES).forEach((s, i) => board(s, NAME_FROM + i));
  // Railings: upright bars, crossed diamonds, rings, scrolls. Transparent between.
  g.lineCap = 'round';
  RAIL_CELLS.forEach((cell, kind) => {
    const [x, y] = at(cell);
    g.save();
    g.beginPath();
    g.rect(x, y, CELL_W, CELL_H);
    g.clip();
    g.strokeStyle = g.fillStyle = '#ffffff';
    g.fillRect(x, y, CELL_W, 11);
    g.fillRect(x, y + CELL_H - 13, CELL_W, 7);
    if (kind > 0) g.fillRect(x, y + 28, CELL_W, 5);
    g.lineWidth = 6;
    const step = kind === 1 ? 64 : 32;
    for (let k = 0; k < CELL_W; k += step) {
      g.beginPath();
      if (kind === 1) {
        g.moveTo(x + k, y + 30);
        g.lineTo(x + k + step, y + CELL_H - 10);
        g.moveTo(x + k + step, y + 30);
        g.lineTo(x + k, y + CELL_H - 10);
      } else {
        g.moveTo(x + k + 16, y);
        g.lineTo(x + k + 16, y + CELL_H);
      }
      if (kind === 2) g.arc(x + k + 16, y + 74, 13, 0, Math.PI * 2);
      if (kind === 3) g.ellipse(x + k + 16, y + 78, 10, 24, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
  });
  // Washing: white shapes tinted per piece. A sari hangs long, shirts have sleeves.
  CLOTH_CELLS.forEach((cell, kind) => {
    const [x, y] = at(cell);
    g.fillStyle = '#ffffff';
    if (kind === 0) g.fillRect(x + 20, y, CELL_W - 40, CELL_H);
    else if (kind === 1) {
      g.beginPath();
      const p = [
        [120, 0], [392, 0], [512, 46], [462, 74], [386, 44], [386, 128], [126, 128], [126, 44], [50, 74], [0, 46],
      ]; // prettier-ignore
      p.forEach(([px, py], i) => (i ? g.lineTo(x + px!, y + py!) : g.moveTo(x + px!, y + py!)));
      g.fill();
    } else {
      g.fillRect(x + 110, y, 292, 34);
      g.fillRect(x + 110, y, 120, CELL_H);
      g.fillRect(x + 282, y, 120, CELL_H);
    }
    for (let k = 0; k < 7; k++) {
      g.fillStyle = `rgba(0,0,0,${0.05 + (k % 3) * 0.05})`;
      g.globalCompositeOperation = 'source-atop';
      g.fillRect(x + 20 + k * 74, y, 26, CELL_H);
    }
    g.globalCompositeOperation = 'source-over';
  });
  // Dust and sun on the boards.
  const rand = mulberry32(77);
  const signRows = Math.ceil(SIGN_CELLS / COLS) * CELL_H;
  g.fillStyle = 'rgba(214,200,172,0.16)';
  g.fillRect(0, 0, COLS * CELL_W, signRows);
  for (let k = 0; k < 700; k++) {
    g.fillStyle = `rgba(60,48,34,${0.03 + rand() * 0.07})`;
    g.fillRect(rand() * COLS * CELL_W, rand() * signRows, 1 + rand() * 3, 4 + rand() * 34);
  }
}

let texture: THREE.Texture | null = null;

/** Two-sided cut-out panels; `aCell` picks the picture, `aRepeat` tiles railings. */
export function panelMaterial(): THREE.MeshLambertMaterial {
  if (!texture && typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = COLS * CELL_W;
    c.height = ROWS * CELL_H;
    const g = c.getContext('2d');
    if (g) {
      paint(g);
      texture = new THREE.CanvasTexture(c);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      // The boards are repainted once the page's Devanagari letters have loaded.
      void document.fonts?.load(`800 58px Mukta`, 'किराना').then(() => {
        g.clearRect(0, 0, c.width, c.height);
        paint(g);
        texture!.needsUpdate = true;
      });
    }
  }
  const mat = new THREE.MeshLambertMaterial({
    map: texture,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 aCell;\nvarying vec2 vCellUv;\nflat varying float vCell;',
      )
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvCellUv = vec2(uv.x * aCell.y, 1.0 - uv.y);\nvCell = aCell.x;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vCellUv;\nflat varying float vCell;',
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 cell = vec2(mod(vCell, ${COLS}.0), floor(vCell / ${COLS}.0));
        vec2 inside = clamp(vec2(fract(vCellUv.x), vCellUv.y), vec2(0.004, 0.02), vec2(0.996, 0.98));
        vec2 size = vec2(${COLS}.0, ${ROWS}.0);
        vec2 at = (cell + inside) / size;
        vec4 t = textureGrad(map, vec2(at.x, 1.0 - at.y), dFdx(vCellUv) / size, dFdy(vCellUv) / size);
        // Thin bars must not vanish with distance: let them thicken a little instead.
        t.a = min(1.0, t.a * (1.0 + 0.6 * length(fwidth(vCellUv)) * 12.0));
        diffuseColor *= t;`,
      );
  };
  mat.customProgramCacheKey = () => 'house-panels-v2';
  return mat;
}
