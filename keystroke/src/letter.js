// Everything the dive needs to know about one character: its outline, its pixels,
// its key number and its bits. All of it is worked out from the key that was pressed.
import { GLYPHS } from './glyphs.js';

export const PX_PER_EM = 40; // how many screen pixels tall one em is when the letter is drawn
export const GRID = 64; // the raster is GRID x GRID pixels
export const ANCHOR_Y = 0.265; // middle of the x-height, in em

const ROWS = [
  ['`~', '1!', '2@', '3#', '4$', '5%', '6^', '7&', '8*', '9(', '0)', '-_', '=+'],
  ['qQ', 'wW', 'eE', 'rR', 'tT', 'yY', 'uU', 'iI', 'oO', 'pP', '[{', ']}', '\\|'],
  ['aA', 'sS', 'dD', 'fF', 'gG', 'hH', 'jJ', 'kK', 'lL', ';:', '\'"'],
  ['zZ', 'xX', 'cC', 'vV', 'bB', 'nN', 'mM', ',<', '.>', '/?'],
];
const PUNCT = {
  '`': 'Backquote',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
};
const codeFor = (c) =>
  /[a-z]/.test(c) ? `Key${c.toUpperCase()}` : /\d/.test(c) ? `Digit${c}` : PUNCT[c];

export const KEY_ROWS = ROWS.map((row) =>
  row.map((pair) => ({ code: codeFor(pair[0]), lower: pair[0], upper: pair[1] })),
);
export const KEYS = KEY_ROWS.flat();

// USB HID usage numbers: what a keyboard really sends.
const HID = { Space: 44, IntlBackslash: 100 };
for (let i = 0; i < 26; i++) HID[`Key${String.fromCharCode(65 + i)}`] = 4 + i;
for (let i = 0; i < 10; i++) HID[`Digit${(i + 1) % 10}`] = 30 + i;
Object.assign(HID, { Minus: 45, Equal: 46, BracketLeft: 47, BracketRight: 48, Backslash: 49 });
Object.assign(HID, { Semicolon: 51, Quote: 52, Backquote: 53, Comma: 54, Period: 55, Slash: 56 });

export function codeOfChar(char) {
  if (char === ' ') return 'Space';
  return KEYS.find((k) => k.lower === char || k.upper === char)?.code ?? '';
}

const SPACE = 'M 0 0.2 L 0 0 L 0.7 0 L 0.7 0.2 L 0.58 0.2 L 0.58 0.11 L 0.12 0.11 L 0.12 0.2 Z';

/** Outline path for a character, in em, y up. */
function outlineOf(char) {
  if (char === ' ') return SPACE;
  return GLYPHS[char]?.d ?? trace(char);
}

/** Splits a path into contours: a smooth polyline plus the points the font designer placed. */
function contoursOf(d) {
  const t = d.split(' ');
  const out = [];
  let c;
  let x = 0;
  let y = 0;
  for (let i = 0; i < t.length;) {
    const op = t[i++];
    const n = { M: 2, L: 2, Q: 4, C: 6, Z: 0 }[op];
    const a = t.slice(i, i + n).map(Number);
    i += n;
    if (op === 'M') {
      c = { line: [], nodes: [], handles: [] };
      out.push(c);
    }
    if (op === 'M' || op === 'L') {
      c.line.push([a[0], a[1]]);
      c.nodes.push([a[0], a[1], 1]);
    } else if (op === 'Q' || op === 'C') {
      const e = a.length;
      for (let s = 1; s <= 8; s++) {
        const k = s / 8;
        const m = 1 - k;
        const at = (j) =>
          op === 'Q'
            ? m * m * (j ? y : x) + 2 * m * k * a[j] + k * k * a[2 + j]
            : m ** 3 * (j ? y : x) +
              3 * m * m * k * a[j] +
              3 * m * k * k * a[2 + j] +
              k ** 3 * a[4 + j];
        c.line.push([at(0), at(1)]);
      }
      c.nodes.push([a[0], a[1], 0]);
      c.handles.push([x, y, a[0], a[1]], [a[e - 4], a[e - 3], a[e - 2], a[e - 1]]);
      if (op === 'C') c.nodes.push([a[2], a[3], 0]);
      c.nodes.push([a[e - 2], a[e - 1], 1]);
    }
    if (n) [x, y] = [a[n - 2], a[n - 1]];
  }
  for (const k of out) {
    const f = k.line[0];
    const l = k.line[k.line.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-4) {
      k.line.pop();
      if (k.nodes.length > 1) k.nodes.pop();
    }
  }
  return out;
}

/** Characters outside the bundled font: draw with the visitor's own font and trace the edge. */
function trace(char) {
  const N = 160;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.font = `600 ${N / 2}px "National Park", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.fillText(char, N / 2, N * 0.68);
  const px = g.getImageData(0, 0, N, N).data;
  const v = (x, y) => px[(y * N + x) * 4 + 3] / 255 - 0.5;
  const next = new Map();
  for (let y = 0; y < N - 1; y++)
    for (let x = 0; x < N - 1; x++) {
      const c = [v(x, y), v(x + 1, y), v(x + 1, y + 1), v(x, y + 1)];
      const edges = [`${x},${y},h`, `${x + 1},${y},v`, `${x},${y + 1},h`, `${x},${y},v`];
      const pts = [];
      for (let e = 0; e < 4; e++) {
        const a = c[e];
        const b = c[(e + 1) % 4];
        if (a > 0 === b > 0) continue;
        const k = a / (a - b);
        const p = [
          [x + k, y],
          [x + 1, y + k],
          [x + 1 - k, y + 1],
          [x, y + 1 - k],
        ][e];
        pts.push({ id: edges[e], p, enter: a > 0 });
      }
      for (const s of pts.filter((q) => q.enter)) {
        const i = pts.indexOf(s);
        const e = pts[(i + pts.length - 1) % pts.length];
        next.set(s.id, { to: e.id, p: s.p });
      }
    }
  let d = '';
  while (next.size) {
    let id = next.keys().next().value;
    const loop = [];
    while (next.has(id)) {
      const s = next.get(id);
      next.delete(id);
      loop.push([(s.p[0] / N) * 2, (N * 0.68 - s.p[1]) / (N / 2)]);
      id = s.to;
    }
    if (loop.length < 8) continue;
    const thin = loop.filter((_, i) => i % 2 === 0);
    d += `${d ? ' ' : ''}M ${thin.map((p) => p.map((n) => n.toFixed(4)).join(' ')).join(' L ')} Z`;
  }
  return d || GLYPHS['?'].d;
}

const cache = new Map();

/** The shape of a character, centred: x on its own width, y on the x-height. */
export function shapeOf(char) {
  if (cache.has(char)) return cache.get(char);
  const d = outlineOf(char);
  const contours = contoursOf(d);
  const xs = contours.flatMap((c) => c.line.map((p) => p[0]));
  const ys = contours.flatMap((c) => c.line.map((p) => p[1]));
  const ax = (Math.min(...xs) + Math.max(...xs)) / 2;
  const s = {
    d,
    ax,
    contours: contours.map((c) => ({
      line: c.line.map(([x, y]) => [x - ax, y - ANCHOR_Y]),
      nodes: c.nodes.map(([x, y, on]) => [x - ax, y - ANCHOR_Y, on]),
      handles: c.handles.map((h) => h.map((n, i) => n - (i % 2 ? ANCHOR_Y : ax))),
    })),
    mid: [0, (Math.min(...ys) + Math.max(...ys)) / 2 - ANCHOR_Y],
    path: new Path2D(d),
  };
  cache.set(char, s);
  return s;
}

/** Draws a character with (cx, cy) as its anchor and `em` pixels per em. */
export function drawChar(g, char, cx, cy, em, stretchX = 1) {
  const s = shapeOf(char);
  g.save();
  g.translate(cx, cy);
  g.scale(em * stretchX, -em);
  g.translate(-s.ax, -ANCHOR_Y);
  g.fill(s.path);
  g.restore();
}

/** Three samples per pixel, one for each of its red, green and blue lights. */
function rasterise(char) {
  const cv = document.createElement('canvas');
  cv.width = GRID * 3;
  cv.height = GRID;
  const g = cv.getContext('2d', { willReadFrequently: true });
  drawChar(g, char, cv.width / 2, GRID / 2, PX_PER_EM, 3);
  const src = g.getImageData(0, 0, cv.width, GRID).data;
  const W = cv.width;
  const data = new Uint8Array(W * GRID);
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < W; x++) {
      const a = (i) => src[(y * W + Math.min(W - 1, Math.max(0, i))) * 4 + 3];
      // flip rows so that row 0 is the bottom, as textures expect
      data[(GRID - 1 - y) * W + x] = (a(x - 1) + 2 * a(x) + a(x + 1)) / 4;
    }
  const full = (x, y) => {
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return false;
    const i = y * W + x * 3;
    return data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200;
  };
  let dark = 0;
  let best = null;
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      if (data[(y * W + x * 3 + 1) | 0] > 127) dark++;
      if (!full(x, y)) continue;
      let r = 1;
      while (r < 6 && ringFull(full, x, y, r)) r++;
      const score = r * 3 - Math.hypot(x - GRID / 2, y - GRID / 2) * 0.35;
      if (!best || score > best.score) best = { x, y, score };
    }
  best ??= { x: GRID / 2, y: GRID / 2 };
  return { data, dark, target: best };
}
function ringFull(full, x, y, r) {
  for (let i = -r; i <= r; i++)
    if (!full(x + i, y - r) || !full(x + i, y + r) || !full(x - r, y + i) || !full(x + r, y + i))
      return false;
  return true;
}

export function makeLetter(char, code = codeOfChar(char)) {
  const shape = shapeOf(char);
  const { data, dark, target } = rasterise(char);
  const value = char.codePointAt(0);
  const unit = char.charCodeAt(0);
  const width = unit < 256 ? 8 : 16;
  const bits = Array.from({ length: width }, (_, i) => (unit >> (width - 1 - i)) & 1);
  const swapped = char === char.toLowerCase() ? char.toUpperCase() : char.toLowerCase();
  const key = KEYS.find((k) => k.code === code);
  return {
    char,
    code,
    shape,
    raster: data,
    dark,
    target,
    // the exact spot we fall through: the middle of one fully dark pixel, in em
    ink: [(target.x + 0.5 - GRID / 2) / PX_PER_EM, (target.y + 0.5 - GRID / 2) / PX_PER_EM],
    points: shape.contours.reduce((n, c) => n + c.nodes.length, 0),
    hid: HID[code] ?? null,
    shifted: key ? key.upper === char : char !== char.toLowerCase(),
    value,
    unit,
    bits,
    bit5: (unit >> 5) & 1,
    // the same letter with Shift, when that flips exactly one bit
    twin: /^[a-z]$/i.test(char) ? swapped : null,
    name: char === ' ' ? 'space' : char,
  };
}
