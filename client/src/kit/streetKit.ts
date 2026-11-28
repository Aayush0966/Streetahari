import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Low-poly street furniture, vehicles and people for Itahari Chowk, modelled from the
 * owner's reference captures. Every model is one BufferGeometry with per-vertex colour,
 * standing on y = 0 and facing +x (length along x), so it can be drawn by a single
 * InstancedMesh. Sizes are real-world metres.
 */

type Part = [THREE.BufferGeometry, string];

export function merge(parts: Part[]): THREE.BufferGeometry {
  const colour = new THREE.Color();
  const geos = parts.map(([g, c]) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(ng.attributes)) {
      if (name !== 'position' && name !== 'normal') ng.deleteAttribute(name);
    }
    colour.set(c);
    const n = ng.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colour.toArray(col, i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return ng;
  });
  const out = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!out) throw new Error('merge failed');
  out.computeBoundingSphere();
  return out;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cyl = (r0: number, r1: number, h: number, seg = 8, x = 0, y = 0, z = 0) =>
  new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z);
const wheel = (r: number, w: number, x: number, z: number) =>
  new THREE.CylinderGeometry(r, r, w, 7).rotateX(Math.PI / 2).translate(x, r, z);

// --- Street furniture -------------------------------------------------------------

/** Concrete electricity pole with two cross-arms and insulators (~9 m). */
export function poleGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [[cyl(0.16, 0.1, 9.2, 6), '#A9A69F']];
  for (const y of [7.7, 8.6]) {
    parts.push([box(0.12, 0.12, 1.9, 0, y, 0), '#7E7A72']);
    for (const z of [-0.85, -0.3, 0.3, 0.85])
      parts.push([cyl(0.05, 0.05, 0.22, 5, 0, y + 0.12, z), '#7A5032']);
  }
  parts.push([box(0.5, 0.6, 0.35, 0.18, 5.2, 0), '#6E6E6C']); // junction box
  return merge(parts);
}

/** Sidewalk tree trunk with the whitewashed base seen along the highway. */
export function trunkGeometry(): THREE.BufferGeometry {
  return merge([
    [cyl(0.16, 0.12, 1.0, 7), '#E9E6DD'],
    [cyl(0.12, 0.09, 1.6, 7, 0, 1.0), '#6B4F36'],
  ]);
}

/** Lobed, sunlit canopy with darker lower leaves, tinted per tree. */
export function crownGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    [new THREE.IcosahedronGeometry(1.18, 0).scale(1, 1.08, 1).translate(0, 3.97, 0), '#fffde4'],
  ];
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3;
    const leaves = new THREE.IcosahedronGeometry(0.96, 0)
      .scale(1, 0.94 + 0.22 * Math.sin(4 * a), 1.06).rotateY(a)
      .translate(0.83 * Math.cos(a), 3.15 + 0.37 * Math.cos(3 * a), 0.83 * Math.sin(a));
    parts.push([leaves, i % 2 ? '#a8b6a3' : '#e4ebcc']);
  }
  return merge(parts);
}

export function palmGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  let x = 0;
  for (let i = 0; i < 6; i++) {
    parts.push([cyl(0.2 - i * 0.015, 0.19 - i * 0.015, 1.3, 7, x, i * 1.3), '#8B7355']);
    x += 0.06 * i;
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.35, 3.2, 4)
      .scale(1, 1, 0.25)
      .rotateZ(-Math.PI / 2 - 0.35)
      .rotateY(a)
      .translate(x + Math.cos(a) * 1.2, 7.5, -Math.sin(a) * 1.2);
    parts.push([frond, i % 2 ? '#4F7F33' : '#5F8F3B']);
  }
  return merge(parts);
}

export function bushGeometry(): THREE.BufferGeometry {
  return merge([
    [new THREE.IcosahedronGeometry(0.55, 0).scale(1.2, 0.8, 1).translate(0, 0.4, 0), '#FFFFFF'],
  ]);
}

/** One 3 m panel of the green median fence. */
export function fenceGeometry(): THREE.BufferGeometry {
  const g = '#2F6B3E';
  const parts: Part[] = [
    [box(0.06, 1.3, 0.06, -1.5), g],
    [box(3.0, 0.06, 0.05, 0, 1.22), g],
    [box(3.0, 0.06, 0.05, 0, 0.15), g],
    [box(3.0, 0.05, 0.05, 0, 0.75), g],
  ];
  return merge(parts);
}

/** Hoarding board on the fence: 2.6 × 0.95 m, textured front (uv on +z / -z faces). */
export function hoardingGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(2.6, 0.95, 0.04).translate(0, 0.25 + 0.475, 0);
}

/** Black-and-white chevron kerb barrier block at the median ends (1.5 m). */
export function chevronGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1.5, 0.75, 0.55).translate(0, 0.375, 0);
}

export function coneGeometry(): THREE.BufferGeometry {
  return merge([
    [box(0.42, 0.04, 0.42), '#2B2B2B'],
    [new THREE.ConeGeometry(0.17, 0.7, 10).translate(0, 0.39, 0), '#E8641F'],
    [cyl(0.105, 0.085, 0.1, 10, 0, 0.42), '#F1F1EC'],
  ]);
}

/** Tripod barrier stand with a red-and-white pole (roped together at the junction). */
export function tripodGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.CylinderGeometry(0.02, 0.02, 0.75, 4)
      .rotateZ(0.5)
      .rotateY(a)
      .translate(Math.cos(a) * 0.18, 0.33, -Math.sin(a) * 0.18);
    parts.push([leg, '#C8452E']);
  }
  for (let i = 0; i < 6; i++)
    parts.push([cyl(0.025, 0.025, 0.2, 5, 0, 0.6 + i * 0.2), i % 2 ? '#F1F1EC' : '#C8452E']);
  return merge(parts);
}

/** Zebra-crossing stripe: 3.2 m along the road (local x), 0.55 m wide, flat. */
export function stripeGeometry(): THREE.BufferGeometry {
  return merge([
    [new THREE.PlaneGeometry(3.2, 0.55).rotateX(-Math.PI / 2).translate(0, 0.03, 0), '#E6E3DA'],
  ]);
}

export function kerbGeometry(): THREE.BufferGeometry {
  return new THREE.BoxGeometry(1.0, 0.2, 0.3).translate(0, 0.1, 0);
}

// --- Vehicles (facing +x) --------------------------------------------------------

/** Electric tempo / safa tempo: green body, canopy roof, three wheels. */
export function tempoGeometry(): THREE.BufferGeometry {
  return merge([
    [box(2.6, 0.75, 1.25, 0, 0.35), '#FFFFFF'], // body (tinted: green / blue)
    [box(0.45, 0.7, 1.15, 1.15, 0.55), '#FFFFFF'],
    [box(2.7, 0.08, 1.35, 0, 1.85), '#FFFFFF'], // canopy
    [box(0.05, 0.75, 0.05, 1.3, 1.1, 0.62), '#2A2A2A'],
    [box(0.05, 0.75, 0.05, 1.3, 1.1, -0.62), '#2A2A2A'],
    [box(0.05, 0.75, 0.05, -1.3, 1.1, 0.62), '#2A2A2A'],
    [box(0.05, 0.75, 0.05, -1.3, 1.1, -0.62), '#2A2A2A'],
    [box(0.04, 0.55, 1.0, 1.36, 1.15), '#8FA3AE'], // windscreen
    [box(0.33, 0.45, 1.12, -1.08, 1.08), '#352c28'],
    [box(0.25, 0.38, 0.6, 0.45, 1.08), '#312f2c'],
    [box(0.08, 0.12, 1.23, 1.36, 0.5), '#c5c2b6'],
    [box(0.06, 0.15, 0.38, 1.38, 0.85), '#fff2bf'],
    [wheel(0.26, 0.14, 1.05, 0), '#1C1C1C'],
    [wheel(0.26, 0.14, -0.85, 0.6), '#1C1C1C'],
    [wheel(0.26, 0.14, -0.85, -0.6), '#1C1C1C'],
  ]);
}

/** City bus: red body, cream band, dark windows (≈10 m). */
export function busGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    [box(10, 1.2, 2.45, 0, 0.45), '#B3262A'],
    [box(10, 0.18, 2.47, 0, 1.65), '#2F7A3E'], // green stripe
    [box(10, 0.95, 2.4, 0, 1.83), '#1E2328'], // window band
    [box(10.02, 0.3, 2.46, 0, 2.78), '#ECE4D2'],
    [box(9.8, 0.12, 2.3, 0, 3.08), '#C4C0B6'],
    [box(0.06, 1.0, 2.2, 5.0, 1.7), '#3A4A55'], // windscreen
  ];
  for (const z of [-1, 1]) {
    parts.push(
      [box(10, 0.09, 0.04, 0, 1.52, z * 1.23), '#f4d35c'],
      [box(0.1, 0.22, 0.48, 5, 0.79, z * 0.86), '#fff5cf'],
      [box(0.12, 0.45, 0.18, 4.9, 2.03, z * 1.37), '#292934'],
      [box(0.08, 0.08, 0.4, 4.9, 2.47, z * 1.26), '#343137'],
      [box(7, 0.09, 0.06, -0.7, 3.43, z), '#757576'],
    );
    for (const x of [3.4, -3]) {
      parts.push([wheel(0.28, 0.04, x, z * 1.26).translate(0, 0.22, 0), '#a7a6a2']);
    }
  }
  for (let i = -4; i <= 4; i++) {
    parts.push([box(0.09, 0.95, 2.44, i * 1.15, 1.83), '#bfbab1']);
    if (i % 2 === 0) parts.push([box(0.06, 0.29, 2, i * 0.8 - 0.7, 3.2), '#85827c']);
  }
  parts.push([box(0.18, 0.2, 2.48, 5, 0.45), '#bcbab3'], [box(0.08, 0.38, 1, 5, 0.76), '#23252a']);
  for (const x of [3.4, -3.0]) {
    parts.push([wheel(0.5, 0.3, x, 1.1), '#151515'], [wheel(0.5, 0.3, x, -1.1), '#151515']);
  }
  return merge(parts);
}

/** Microbus (yellow, ≈5 m), also used for school vans. */
export function microbusGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    [box(5.0, 1.1, 1.9, 0, 0.35), '#FFFFFF'],
    [box(4.3, 0.75, 1.85, -0.3, 1.45), '#1F262C'],
    [box(4.4, 0.25, 1.88, -0.3, 2.2), '#FFFFFF'],
    [box(0.7, 0.75, 1.85, 2.15, 1.45), '#FFFFFF'],
  ];
  for (const x of [1.6, -1.6])
    parts.push([wheel(0.36, 0.25, x, 0.85), '#151515'], [wheel(0.36, 0.25, x, -0.85), '#151515']);
  return merge(parts);
}

export function carGeometry(): THREE.BufferGeometry {
  const parts: Part[] = [
    [box(4.2, 0.65, 1.75, 0, 0.3), '#FFFFFF'],
    [box(2.3, 0.55, 1.6, -0.2, 0.95), '#2A3036'],
    [box(2.2, 0.08, 1.55, -0.2, 1.5), '#FFFFFF'],
  ];
  for (const x of [1.35, -1.35])
    parts.push([wheel(0.32, 0.2, x, 0.8), '#151515'], [wheel(0.32, 0.2, x, -0.8), '#151515']);
  return merge(parts);
}

export function motorbikeGeometry(): THREE.BufferGeometry {
  return merge([
    [wheel(0.3, 0.09, 0.65, 0), '#121212'],
    [wheel(0.3, 0.09, -0.65, 0), '#121212'],
    [box(1.05, 0.32, 0.26, 0, 0.42), '#FFFFFF'], // tank / body (tinted)
    [box(0.6, 0.1, 0.28, -0.25, 0.78), '#1A1A1A'], // seat
    [box(0.08, 0.5, 0.08, 0.6, 0.55), '#707070'], // fork
    [box(0.06, 0.06, 0.7, 0.62, 1.02), '#2A2A2A'], // handlebar
    [box(0.18, 0.16, 0.2, 0.72, 0.85), '#E6E2D8'], // headlamp
  ]);
}

// --- People ------------------------------------------------------------------------

/** Clothing part of a person: tinted per instance. Feet at y = 0, about 1.65 m tall. */
export function personBodyGeometry(): THREE.BufferGeometry {
  return merge([
    [cyl(0.17, 0.205, 0.62, 7, 0, 0.8).scale(0.7, 1, 1), '#ffffff'],
    [cyl(0.06, 0.085, 0.8, 6, 0.055, 0.05, 0.09), '#494961'],
    [cyl(0.06, 0.085, 0.8, 6, -0.055, 0.05, -0.09), '#494961'],
    [cyl(0.045, 0.066, 0.54, 6, 0, 0.85, 0.206), '#efefef'],
    [cyl(0.045, 0.066, 0.54, 6, 0, 0.85, -0.206), '#efefef'],
  ]);
}

export function personHeadGeometry(): THREE.BufferGeometry {
  return merge([
    [
      new THREE.SphereGeometry(0.115, 6, 5).scale(0.95, 1.12, 0.95).translate(0, 1.55, 0),
      '#8A5A3C',
    ],
    [
      new THREE.SphereGeometry(0.12, 6, 3, 0, Math.PI * 2, 0, Math.PI * 0.5).translate(
        -0.01,
        1.58,
        0,
      ),
      '#1E1712',
    ],
    [box(0.21, 0.085, 0.13, 0.09, 0, 0.09), '#24232a'],
    [box(0.21, 0.085, 0.13, -0.02, 0, -0.09), '#24232a'],
    [cyl(0.077, 0.072, 0.12, 6, 0, 1.39), '#8A5A3C'],
  ]);
}

// --- Textures drawn in code (signs as seen in the reference captures) --------------

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export type HoardingKind = 'energy' | 'kajaria_blue' | 'kajaria_white' | 'rose' | 'cafe';

/** Median fence hoardings. Lettering in plain fonts; no brand artwork is copied. */
export function hoardingTexture(kind: HoardingKind): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const [c, g] = canvas(512, 188);
  const center = (s: string, y: number, size: number, colour: string, font = 'bold') => {
    g.fillStyle = colour;
    g.font = `${font} ${size}px "Liberation Sans", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(s, 256, y);
  };
  switch (kind) {
    case 'energy':
      g.fillStyle = '#1F2747';
      g.fillRect(0, 0, 512, 188);
      g.fillStyle = '#E8E9EE';
      g.beginPath(); // lightning bolt panel
      g.moveTo(40, 30);
      g.lineTo(110, 30);
      g.lineTo(90, 85);
      g.lineTo(120, 85);
      g.lineTo(60, 165);
      g.lineTo(75, 105);
      g.lineTo(45, 105);
      g.closePath();
      g.fill();
      center('ENERGY', 100, 74, '#F1F2F6', 'italic bold');
      center('घुट-घुटमा', 40, 22, '#C9CCD8');
      break;
    case 'kajaria_blue':
    case 'kajaria_white': {
      const blue = kind === 'kajaria_blue';
      g.fillStyle = blue ? '#24418E' : '#F2F2EF';
      g.fillRect(0, 0, 512, 188);
      center('Kajaria', 82, 88, blue ? '#FFFFFF' : '#24418E');
      center("INDIA'S NO.1 TILE COMPANY", 150, 22, blue ? '#DCE3F2' : '#24418E');
      break;
    }
    case 'rose':
      g.fillStyle = '#F4EEE4';
      g.fillRect(0, 0, 512, 188);
      center('ROSE', 90, 84, '#C0384A');
      center('ICE CREAM', 150, 26, '#7A2A35');
      break;
    case 'cafe':
      g.fillStyle = '#F2ECDF';
      g.fillRect(0, 0, 512, 188);
      center('PURWANCHAL CAFE', 100, 40, '#7A3B1E');
      break;
  }
  g.strokeStyle = '#2B2B2B';
  g.lineWidth = 8;
  g.strokeRect(4, 4, 504, 180);
  return toTexture(c);
}

export function chevronTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#F2F1EC';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#1B1B1D';
  for (let x = -128; x < 256; x += 64) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 64, 64);
    g.lineTo(x + 32, 128);
    g.lineTo(x, 128);
    g.lineTo(x + 32, 64);
    g.closePath();
    g.fill();
  }
  const t = toTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

export function kerbTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const [c, g] = canvas(128, 16);
  g.fillStyle = '#F0EEE6';
  g.fillRect(0, 0, 128, 16);
  g.fillStyle = '#1D1D1F';
  g.fillRect(0, 0, 64, 16);
  return toTexture(c);
}

/** Shop signboards with the names seen around the chowk (plain lettering). */
export const SHOP_SIGNS: { text: string; sub?: string; bg: string; fg: string }[] = [
  { text: 'Akash Collection', sub: 'आकाश कलेक्सन', bg: '#E2B43C', fg: '#7A1E1E' },
  { text: 'PLANET FITNESS & SPA', bg: '#2E2B26', fg: '#E8C860' },
  { text: 'OASIS FITNESS', bg: '#2D2A27', fg: '#F2D04B' },
  { text: 'Kohinoor Collection', bg: '#1E1F22', fg: '#E8E6DF' },
  { text: 'PARI', sub: 'FASHION BOUTIQUE', bg: '#3A2D2A', fg: '#EEE6DA' },
  { text: 'WorldLink', bg: '#F3F3F1', fg: '#2B5EA8' },
  { text: 'CG', sub: 'DIGITAL', bg: '#1F3F7A', fg: '#FFFFFF' },
  { text: 'SAMSUNG', bg: '#1B2B6B', fg: '#FFFFFF' },
  { text: 'TATTOO', bg: '#F1EFEA', fg: '#1B1B1B' },
  { text: 'money change', bg: '#1E2A44', fg: '#F2F2F2' },
  { text: 'किड्स हाउस', bg: '#D83A2F', fg: '#FFFFFF' },
  { text: 'कोरियन इन्स्टिच्युट', bg: '#F3F1EA', fg: '#B3262A' },
  { text: 'गौतम स्टोर्स', bg: '#C9322B', fg: '#FFFFFF' },
  { text: 'NMB BANK', sub: 'एनएमबि बैंक', bg: '#F2F3F4', fg: '#1E4C8A' },
  { text: 'Xiaomi', bg: '#E8651F', fg: '#FFFFFF' },
  { text: 'LG', bg: '#F2F2F2', fg: '#B3123B' },
];
export const SIGN_COLS = 4;
export const SIGN_ROWS = 4;

export function signAtlasTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const cw = 512;
  const ch = 96;
  const [c, g] = canvas(cw * SIGN_COLS, ch * SIGN_ROWS);
  SHOP_SIGNS.forEach((s, i) => {
    const x = (i % SIGN_COLS) * cw;
    const y = Math.floor(i / SIGN_COLS) * ch;
    g.fillStyle = s.bg;
    g.fillRect(x, y, cw, ch);
    g.fillStyle = s.fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${s.sub ? 44 : 56}px "Liberation Sans", "FreeSans", Arial, sans-serif`;
    g.fillText(s.text, x + cw / 2, y + (s.sub ? 38 : 50), cw - 24);
    if (s.sub) {
      g.font = `24px "FreeSans", "Liberation Sans", Arial, sans-serif`;
      g.fillText(s.sub, x + cw / 2, y + 76, cw - 24);
    }
    // weathering: faded edges and a few drips
    g.fillStyle = 'rgba(40,30,20,0.18)';
    g.fillRect(x, y + ch - 8, cw, 8);
  });
  return toTexture(c);
}

/** Drain cover strip along the road edge (concrete slabs over the open drain). */
export function drainGeometry(): THREE.BufferGeometry {
  return merge([
    [box(1.0, 0.18, 0.28, 0, 0, -0.35), '#B8B3A8'], // kerb
    [new THREE.PlaneGeometry(0.98, 0.6).rotateX(-Math.PI / 2).translate(0, 0.04, 0.12), '#5E5A52'],
  ]);
}

/** All median hoardings in one texture (cells stacked vertically) for one instanced mesh. */
export const HOARDING_CELLS: HoardingKind[] = [
  'kajaria_blue',
  'kajaria_white',
  'energy',
  'rose',
  'cafe',
];

export function hoardingAtlasMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 188 * HOARDING_CELLS.length;
    const g = c.getContext('2d')!;
    HOARDING_CELLS.forEach((kind, i) => {
      const t = hoardingTexture(kind) as THREE.CanvasTexture | null;
      if (t?.image) g.drawImage(t.image as HTMLCanvasElement, 0, i * 188);
      t?.dispose();
    });
    // Weather the boards: sun fade, dust, a few scuffs.
    g.fillStyle = 'rgba(214,200,170,0.12)';
    g.fillRect(0, 0, c.width, c.height);
    for (let k = 0; k < 400; k++) {
      g.fillStyle = `rgba(60,50,40,${0.05 + Math.random() * 0.1})`;
      g.fillRect(
        Math.random() * 512,
        Math.random() * c.height,
        2 + Math.random() * 10,
        1 + Math.random() * 3,
      );
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    mat.map = tex;
  }
  const n = HOARDING_CELLS.length;
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
        vMapUv = vec2(uv.x, (${n - 1}.0 - aCell + uv.y) / ${n}.0);
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'median-hoardings';
  return mat;
}
