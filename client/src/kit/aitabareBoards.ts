import * as THREE from 'three';
import type { Skin } from './chowkKit';
import sheetUrl from './chowk-rows.webp';

/**
 * Shop boards for Aitabare Path and the Gorkha lane, drawn in code from the owner's
 * reference photos (Dec 2026). Street View pixels are never copied: every board is
 * lettered and painted here.
 *
 * The texture is a 2048² canvas: the top half is chowk-rows.webp scaled 2× (so the
 * kit's glass, shutter and interior tiles keep their UVs), the bottom half holds these
 * boards, packed at one common scale so each keeps its real aspect.
 */

const ATLAS = 2048;
const REGION_Y = 1024;

export type Font = 'sans' | 'deva' | 'serif' | 'cond';
const FONTS: Record<Font, string> = {
  sans: '"Liberation Sans", "Noto Sans", "Noto Sans Devanagari", "DejaVu Sans", sans-serif',
  deva: '"Noto Sans Devanagari", "Noto Sans", "DejaVu Sans", sans-serif',
  serif: '"Liberation Serif", "DejaVu Serif", "Noto Serif", serif',
  cond: '"DejaVu Sans Condensed", "Liberation Sans Narrow", "Liberation Sans", sans-serif',
};

interface TextOpt {
  x?: number;
  y?: number;
  /** Glyph size as a fraction of the board height. */
  size?: number;
  color?: string;
  weight?: number | string;
  font?: Font;
  align?: CanvasTextAlign;
  /** Widest the text may run, as a fraction of the board width. */
  maxW?: number;
  italic?: boolean;
  stroke?: string;
}

/** Fraction-based drawing on one board's pixel rectangle. */
export class Painter {
  constructor(
    readonly c: CanvasRenderingContext2D,
    readonly x: number,
    readonly y: number,
    readonly w: number,
    readonly h: number,
  ) {}

  private X(f: number) {
    return this.x + f * this.w;
  }

  private Y(f: number) {
    return this.y + f * this.h;
  }

  sub(fx: number, fy: number, fw: number, fh: number) {
    return new Painter(this.c, this.X(fx), this.Y(fy), fw * this.w, fh * this.h);
  }

  fill(colour: string) {
    this.rect(0, 0, 1, 1, colour);
  }

  rect(fx: number, fy: number, fw: number, fh: number, colour: string) {
    this.c.fillStyle = colour;
    this.c.fillRect(this.X(fx), this.Y(fy), fw * this.w, fh * this.h);
  }

  /** Border inset into the board; `t` is its thickness as a fraction of the height. */
  frame(colour: string, t = 0.06) {
    const p = Math.max(1, t * this.h);
    this.c.strokeStyle = colour;
    this.c.lineWidth = p;
    this.c.strokeRect(this.x + p / 2, this.y + p / 2, this.w - p, this.h - p);
  }

  circle(fx: number, fy: number, fr: number, colour: string) {
    this.c.fillStyle = colour;
    this.c.beginPath();
    this.c.arc(this.X(fx), this.Y(fy), fr * this.h, 0, Math.PI * 2);
    this.c.fill();
  }

  /** Right-pointing arrow centred at (fx, fy), `fs` tall as a fraction of the height. */
  arrow(fx: number, fy: number, fs: number, colour: string) {
    const s = fs * this.h,
      cx = this.X(fx),
      cy = this.Y(fy),
      c = this.c;
    c.fillStyle = colour;
    c.beginPath();
    c.moveTo(cx - s * 0.9, cy - s * 0.16);
    c.lineTo(cx, cy - s * 0.16);
    c.lineTo(cx, cy - s * 0.5);
    c.lineTo(cx + s * 0.7, cy);
    c.lineTo(cx, cy + s * 0.5);
    c.lineTo(cx, cy + s * 0.16);
    c.lineTo(cx - s * 0.9, cy + s * 0.16);
    c.closePath();
    c.fill();
  }

  /** A coffee cup on a saucer, as on the Purwanchal Cafe board. */
  cup(fx: number, fy: number, fs: number, colour: string, ink: string) {
    const s = fs * this.h,
      cx = this.X(fx),
      cy = this.Y(fy),
      c = this.c;
    c.fillStyle = colour;
    c.beginPath();
    c.ellipse(cx, cy + s * 0.42, s * 0.62, s * 0.12, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(cx - s * 0.42, cy - s * 0.3);
    c.lineTo(cx + s * 0.42, cy - s * 0.3);
    c.lineTo(cx + s * 0.3, cy + s * 0.34);
    c.lineTo(cx - s * 0.3, cy + s * 0.34);
    c.closePath();
    c.fill();
    c.lineWidth = s * 0.1;
    c.strokeStyle = colour;
    c.beginPath();
    c.arc(cx + s * 0.46, cy - s * 0.02, s * 0.17, -Math.PI / 2, Math.PI / 2);
    c.stroke();
    c.strokeStyle = ink;
    c.lineWidth = s * 0.05;
    for (const k of [-0.15, 0.05, 0.25]) {
      c.beginPath();
      c.moveTo(cx + s * k, cy - s * 0.42);
      c.quadraticCurveTo(cx + s * (k + 0.1), cy - s * 0.58, cx + s * k, cy - s * 0.74);
      c.stroke();
    }
  }

  text(s: string, o: TextOpt = {}) {
    const c = this.c;
    let size = (o.size ?? 0.6) * this.h;
    const maxW = (o.maxW ?? 0.92) * this.w;
    const font = (sz: number) =>
      `${o.italic ? 'italic ' : ''}${o.weight ?? 700} ${Math.max(4, sz)}px ${FONTS[o.font ?? 'sans']}`;
    c.font = font(size);
    const width = c.measureText(s).width;
    // Condense the lettering down to 72% before making it smaller, as sign painters do.
    let sx = 1;
    if (width > maxW) {
      sx = Math.max(0.72, maxW / width);
      if (width * sx > maxW) {
        size *= maxW / (width * sx);
        c.font = font(size);
      }
    }
    c.save();
    c.textAlign = o.align ?? 'center';
    c.textBaseline = 'middle';
    c.translate(this.X(o.x ?? 0.5), this.Y(o.y ?? 0.5));
    c.scale(sx, 1);
    if (o.stroke) {
      c.lineWidth = size * 0.12;
      c.strokeStyle = o.stroke;
      c.lineJoin = 'round';
      c.strokeText(s, 0, 0);
    }
    c.fillStyle = o.color ?? '#ffffff';
    c.fillText(s, 0, 0);
    c.restore();
  }

  /** A row of equal labelled chips, e.g. the country tags under DOLPHIN EDUCATION. */
  chips(
    items: readonly string[],
    o: {
      y: number;
      h: number;
      x0?: number;
      x1?: number;
      bg: string;
      fg: string;
      font?: Font;
      gap?: number;
    },
  ) {
    const x0 = o.x0 ?? 0.06,
      x1 = o.x1 ?? 0.94,
      gap = o.gap ?? 0.014;
    const cw = (x1 - x0 - gap * (items.length - 1)) / items.length;
    items.forEach((t, i) => {
      const x = x0 + i * (cw + gap);
      this.rect(x, o.y - o.h / 2, cw, o.h, o.bg);
      this.sub(x, o.y - o.h / 2, cw, o.h).text(t, {
        size: 0.7,
        color: o.fg,
        font: o.font,
        maxW: 0.88,
      });
    });
  }
}

export interface BoardDef {
  /** Real size in metres. Vertical boards are drawn lying down and turned on the wall. */
  w: number;
  h: number;
  draw: (p: Painter) => void;
}

export const board = (w: number, h: number, draw: (p: Painter) => void): BoardDef => ({
  w,
  h,
  draw,
});
const B = board;

/** One-line board, optionally with a smaller second line. */
export function plain(
  w: number,
  h: number,
  bg: string,
  fg: string,
  text: string,
  o: TextOpt & { border?: string; sub?: string; subColor?: string } = {},
) {
  return B(w, h, (p) => {
    p.fill(bg);
    if (o.border) p.frame(o.border, 0.07);
    if (o.sub) {
      p.text(text, { y: 0.4, size: 0.5, color: fg, ...o });
      p.text(o.sub, { y: 0.79, size: 0.24, color: o.subColor ?? fg, font: o.font, weight: 600 });
    } else p.text(text, { size: 0.62, color: fg, ...o });
  });
}

/** Mobile-shop board with a phone glyph at the left. */
function mobile(text: string, bg: string, fg: string, accent: string, font: Font = 'sans') {
  return B(2.8, 0.55, (p) => {
    p.fill(bg);
    p.rect(0, 0.84, 1, 0.16, accent);
    p.rect(0.035, 0.14, 0.07, 0.62, fg);
    p.rect(0.045, 0.2, 0.05, 0.46, accent);
    p.text(text, { x: 0.56, y: 0.45, size: 0.52, color: fg, font, maxW: 0.8 });
  });
}

/** Abstract printed poster: no words, just the blocks and faces of a flex print. */
function poster(bg: string, band: string, spot: string) {
  return B(0.9, 1.25, (p) => {
    p.fill(bg);
    p.rect(0, 0, 1, 0.2, band);
    p.circle(0.5, 0.48, 0.17, spot);
    p.rect(0.12, 0.7, 0.76, 0.06, band);
    p.rect(0.2, 0.8, 0.6, 0.05, band);
    p.rect(0, 0.92, 1, 0.08, band);
  });
}

export const BOARDS = {
  // ---------------------------------------------------------------- Gorkha lane
  lane_arrow: B(1.5, 0.42, (p) => {
    p.fill('#c2272d');
    p.frame('#f3f0ea', 0.08);
    p.text('GORAKHA HOTEL', { x: 0.43, size: 0.5, maxW: 0.72 });
    p.arrow(0.88, 0.5, 0.62, '#ffffff');
  }),
  hotel_porch: B(3.4, 0.62, (p) => {
    p.fill('#6f1f1b');
    p.frame('#d9b25a', 0.07);
    p.text('GORAKHA HOTEL', { y: 0.38, size: 0.46, color: '#f4d06a' });
    p.text('गोरखा होटल', { y: 0.78, size: 0.28, color: '#f4e7c7', font: 'deva' });
  }),
  abhushan: B(3.0, 0.6, (p) => {
    p.fill('#8e1b1f');
    p.frame('#e3bb4f', 0.08);
    p.text('गोरखा आभूषण', { size: 0.56, color: '#f6d264', font: 'deva' });
  }),
  m1: mobile('मोबाइल सेन्टर', '#f3f2ee', '#1d4f9c', '#d22c2c', 'deva'),
  m2: mobile('MOBILE REPAIR', '#f2cf2b', '#1d1f22', '#1d1f22'),
  m3: mobile('मोबाइल तथा एसेसरीज', '#c8282d', '#ffffff', '#f2cf2b', 'deva'),
  m4: mobile('SIM · RECHARGE', '#1f5fae', '#ffffff', '#f2cf2b'),
  m5: mobile('मोबाइल मर्मत केन्द्र', '#2b7a48', '#ffffff', '#e8e4d8', 'deva'),
  m6: mobile('NEW & USED MOBILE', '#f4f2ee', '#c8282d', '#1f5fae'),
  m7: mobile('स्मार्ट फोन', '#18191b', '#f2cf2b', '#c8282d', 'deva'),
  m8: mobile('COVER · CHARGER', '#e86f24', '#ffffff', '#1d1f22'),
  m9: mobile('मोबाइल पसल', '#1b8c8a', '#ffffff', '#f4f2ee', 'deva'),
  m10: mobile('MOBILE ACCESSORIES', '#ffffff', '#1d1f22', '#e86f24'),
  tailor: plain(2.8, 0.55, '#f1eee6', '#24438c', 'टेलर्स', { font: 'deva', border: '#24438c' }),
  photo: plain(2.8, 0.55, '#1d1f22', '#ffffff', 'DIGITAL PHOTO STUDIO', { border: '#d22c2c' }),
  // ---------------------------------------------------------------- Aitabare, north side
  hotel_vert: plain(2.6, 0.7, '#c2272d', '#ffffff', 'होटल', { font: 'deva', border: '#f3f0ea' }),
  n1_cafe: plain(3.0, 0.62, '#4a2c20', '#f1dfb8', 'CAFE & SNACKS', { border: '#c79b5c' }),
  n1_fruit: plain(2.8, 0.55, '#2f8b3e', '#ffffff', 'फलफूल पसल', { font: 'deva' }),
  n1_edu: plain(5.0, 0.7, '#f4f3ef', '#1f4f99', 'EDUCATION CONSULTANCY', {
    border: '#1f4f99',
    sub: 'STUDY ABROAD · LANGUAGE CLASSES',
    subColor: '#c8282d',
  }),
  n2_manpower: plain(4.2, 0.75, '#f3f2ee', '#1f5aa8', 'मेनपावर', {
    font: 'deva',
    border: '#c8282d',
    sub: 'वैदेशिक रोजगार सेवा',
    subColor: '#c8282d',
  }),
  n2_hr: plain(3.6, 0.62, '#1f5aa8', '#ffffff', 'एच.आर. सर्भिसेज', {
    font: 'deva',
    border: '#f2cf2b',
  }),
  khatri: B(4.3, 0.9, (p) => {
    p.fill('#2d2f86');
    p.frame('#f2d23c', 0.06);
    p.circle(0.09, 0.5, 0.3, '#f2d23c');
    p.text('खत्री मेडिकल हल', {
      x: 0.55,
      y: 0.42,
      size: 0.5,
      color: '#ffffff',
      font: 'deva',
      maxW: 0.8,
    });
    p.text('इटहरी-६, आइतबारे रोड', {
      x: 0.55,
      y: 0.82,
      size: 0.2,
      color: '#f2d23c',
      font: 'deva',
      maxW: 0.8,
    });
  }),
  aushadhi: B(4.4, 0.85, (p) => {
    p.fill('#2d2f86');
    p.rect(0, 0, 0.13, 1, '#f2d23c');
    p.text('औषधि पसल', { x: 0.56, y: 0.44, size: 0.58, color: '#ffffff', font: 'deva', maxW: 0.8 });
    p.rect(0.18, 0.84, 0.76, 0.06, '#f2d23c');
  }),
  aushadhi_v: plain(1.9, 0.62, '#2d2f86', '#ffffff', 'औषधि पसल', {
    font: 'deva',
    border: '#f2d23c',
  }),
  himalayan_hr: plain(4.6, 0.8, '#f4f4f2', '#1f4f99', 'हिमालयन गोर्खा एच.आर. सोलुसन प्रा.लि.', {
    font: 'deva',
    border: '#1f4f99',
    sub: 'मेनपावर',
    subColor: '#c8282d',
  }),
  salsa: B(3.5, 0.95, (p) => {
    p.fill('#f3f2ee');
    p.frame('#7a7d80', 0.05);
    p.text('SALSA MUSICAL PLAZA', { y: 0.27, size: 0.3, color: '#262626', maxW: 0.92 });
    // Guitars, drums and speakers printed under the name.
    for (let i = 0; i < 6; i++) {
      const x = 0.1 + i * 0.16;
      p.rect(
        x,
        0.5,
        0.1,
        0.3,
        ['#7a3e1c', '#1e1f21', '#b42a2a', '#1e1f21', '#c18a3a', '#2c2d30'][i]!,
      );
      p.circle(x + 0.05, 0.62, 0.08, '#d9d5cc');
    }
    p.rect(0.04, 0.88, 0.92, 0.05, '#1e5cb0');
  }),
  khukuri_ne: B(4.2, 0.72, (p) => {
    p.fill('#1f4fa0');
    p.frame('#e9eef6', 0.06);
    p.rect(0.04, 0.3, 0.1, 0.12, '#e9eef6');
    p.rect(0.12, 0.42, 0.05, 0.08, '#c8a44a');
    p.text('खुकुरी होटल एण्ड लज', { x: 0.56, size: 0.56, font: 'deva', maxW: 0.78 });
  }),
  khukuri_en: plain(3.2, 0.45, '#2a2b2d', '#f0f0ea', 'HOTEL KHUKURI & LODGE', {
    border: '#8c8f91',
  }),
  evan: B(1.8, 0.5, (p) => {
    p.fill('#1b1c1e');
    p.text('EVAN', {
      y: 0.42,
      size: 0.62,
      color: '#f2f2ee',
      font: 'serif',
      weight: 400,
      maxW: 0.7,
    });
    p.text('foot wear', {
      y: 0.84,
      size: 0.2,
      color: '#d9d9d4',
      font: 'serif',
      italic: true,
      weight: 400,
    });
  }),
  hotel_roof: plain(2.6, 0.7, '#1f4fa0', '#ffffff', 'HOTEL', { border: '#e9eef6' }),
  solar_hr: B(4.8, 0.95, (p) => {
    p.fill('#2b2f7a');
    p.frame('#c8282d', 0.06);
    p.text('सोलार एचआर म्यानेजमेन्ट प्रा.लि.', { y: 0.24, size: 0.24, font: 'deva', color: '#ffffff' });
    p.rect(0.04, 0.38, 0.92, 0.34, '#c8282d');
    p.text('SOLAR HR MANAGEMENT PVT. LTD.', { y: 0.55, size: 0.26, color: '#ffffff' });
    p.text('मेनपावर', { y: 0.86, size: 0.2, font: 'deva', color: '#f2d23c' });
  }),
  fashion_hill: B(4.2, 0.5, (p) => {
    p.fill('#202124');
    p.text('Fashion Hill', {
      y: 0.46,
      size: 0.62,
      color: '#f1f1ee',
      font: 'serif',
      italic: true,
      maxW: 0.7,
    });
    p.rect(0.08, 0.86, 0.84, 0.05, '#c99a4a');
  }),
  fifa_mobile: B(4.0, 0.6, (p) => {
    p.fill('#1a1b1d');
    p.frame('#f2cf2b', 0.07);
    p.text('Fifa Mobile Repairing Center', { size: 0.48, color: '#f2cf2b', maxW: 0.9 });
  }),
  mayur: plain(4.0, 0.62, '#1f5aa8', '#ffffff', 'मयुर गेष्ट हाउस एण्ड लज', {
    font: 'deva',
    border: '#e9eef6',
  }),
  khaja: plain(2.6, 0.5, '#c8282d', '#ffffff', 'नेपाली खाजा घर', {
    font: 'deva',
    border: '#f3f0ea',
  }),
  bakery: B(5.6, 1.05, (p) => {
    p.fill('#141517');
    p.circle(0.09, 0.5, 0.36, '#c8282d');
    p.circle(0.09, 0.5, 0.29, '#f2c230');
    p.text('P', { x: 0.09, y: 0.52, size: 0.46, color: '#c8282d', font: 'serif' });
    p.text('PURWANCHAL BAKERY', { x: 0.57, y: 0.4, size: 0.4, color: '#f3c522', maxW: 0.8 });
    p.text('— FRESH BAKE —', { x: 0.57, y: 0.8, size: 0.2, color: '#f6e7b0', maxW: 0.5 });
  }),
  purbeli: B(5.0, 1.05, (p) => {
    p.fill('#f6f6f3');
    p.frame('#1f4f99', 0.04);
    p.circle(0.12, 0.42, 0.24, '#1d6fb8');
    p.rect(0.07, 0.42, 0.1, 0.12, '#3a9a43');
    p.text('PURBELI', { x: 0.12, y: 0.82, size: 0.15, color: '#1f4f99' });
    p.text('PURBELI TRADE-LINK PVT. LTD.', {
      x: 0.6,
      y: 0.24,
      size: 0.24,
      color: '#1f4f99',
      maxW: 0.74,
    });
    p.text('SUPPLIERS OF', { x: 0.6, y: 0.48, size: 0.14, color: '#222', maxW: 0.7 });
    p.text('BIRTHDAY & BAKERY GOODS', { x: 0.6, y: 0.63, size: 0.15, color: '#c8282d', maxW: 0.7 });
    p.text('DISPOSABLE ITEMS · CAFE ACCESSORIES', {
      x: 0.6,
      y: 0.8,
      size: 0.13,
      color: '#222',
      maxW: 0.74,
    });
  }),
  cafe_top: B(7.4, 1.5, (p) => {
    p.fill('#121314');
    p.cup(0.07, 0.48, 0.42, '#f4f1ea', '#c9c2b2');
    p.cup(0.93, 0.48, 0.42, '#f4f1ea', '#c9c2b2');
    p.text('PURWANCHAL CAFE', { x: 0.5, y: 0.36, size: 0.42, color: '#f2c430', maxW: 0.74 });
    p.chips(['ICE-CREAM', 'BAKERY', 'BEVERAGE', 'FAST FOOD'], {
      y: 0.77,
      h: 0.2,
      x0: 0.16,
      x1: 0.84,
      bg: '#c8262c',
      fg: '#ffffff',
      gap: 0.03,
    });
  }),
  cafe_mid: B(4.8, 0.58, (p) => {
    p.fill('#131415');
    p.circle(0.07, 0.5, 0.33, '#e0592a');
    p.circle(0.07, 0.5, 0.2, '#f2c430');
    p.text('PURWANCHAL CAFE', { x: 0.56, size: 0.56, color: '#f2c430', maxW: 0.82 });
  }),
  cafe_thakali: B(2.0, 0.78, (p) => {
    p.fill('#141516');
    p.frame('#77797b', 0.04);
    p.text('थकाली खाना', { y: 0.34, size: 0.36, color: '#f4f1ea', font: 'deva' });
    p.text('& बार', { y: 0.74, size: 0.3, color: '#f4f1ea', font: 'deva' });
  }),
  dolphin: B(9.8, 1.35, (p) => {
    p.fill('#a3203a');
    p.rect(0, 0.9, 1, 0.1, '#86172e');
    p.text('DOLPHIN  EDUCATION', {
      y: 0.4,
      size: 0.5,
      color: '#f6d02e',
      maxW: 0.9,
      stroke: '#6b1123',
    });
    p.chips(['USA', 'UK', 'AUSTRALIA', 'CANADA', 'NEW ZEALAND'], {
      y: 0.78,
      h: 0.16,
      x0: 0.2,
      x1: 0.8,
      bg: '#f4f2ee',
      fg: '#23305e',
      gap: 0.02,
    });
  }),
  roman: B(3.7, 0.8, (p) => {
    p.fill('#244b59');
    p.rect(0, 0, 0.3, 1, '#a3203a');
    p.text('रोमन', { x: 0.15, y: 0.46, size: 0.52, color: '#f6d02e', font: 'deva', maxW: 0.26 });
    for (let i = 0; i < 5; i++) p.circle(0.37 + i * 0.075, 0.42, 0.16, '#e9eef0');
    p.rect(0.72, 0.2, 0.24, 0.56, '#d9dfe2');
    p.text('प्रिन्टिङ प्रेस', {
      x: 0.52,
      y: 0.82,
      size: 0.18,
      color: '#f6d02e',
      font: 'deva',
      maxW: 0.4,
    });
  }),
  oasis: B(5.2, 1.1, (p) => {
    p.fill('#1e3f86');
    p.text('OASIS', { x: 0.4, y: 0.38, size: 0.5, color: '#e9c24a', italic: true, maxW: 0.6 });
    p.text('EDUCATION', { x: 0.4, y: 0.78, size: 0.28, color: '#e9c24a', italic: true, maxW: 0.6 });
    p.rect(0.78, 0.15, 0.18, 0.7, '#e9eef6');
  }),
  oasis_white: plain(3.0, 0.95, '#f2f2ef', '#1e3f86', 'IELTS · PTE · TOEFL', {
    sub: 'शैक्षिक परामर्श',
    font: 'sans',
    subColor: '#c8282d',
  }),
  // ---------------------------------------------------------------- Aitabare, south side
  miroku: B(9.2, 1.05, (p) => {
    p.fill('#f4f3ef');
    p.circle(0.05, 0.5, 0.36, '#1f4f99');
    p.circle(0.05, 0.5, 0.22, '#f4f3ef');
    p.text('MIROKU GLOBAL', { x: 0.24, y: 0.33, size: 0.38, color: '#1f4f99', maxW: 0.28 });
    p.text('EDUCATIONAL CONSULTANCY', {
      x: 0.24,
      y: 0.62,
      size: 0.17,
      color: '#c8282d',
      maxW: 0.28,
    });
    p.text('Itahari-6, Dharan Line, Sunsari', {
      x: 0.24,
      y: 0.84,
      size: 0.13,
      color: '#444',
      maxW: 0.28,
    });
    p.text('Study & Work in', {
      x: 0.52,
      y: 0.24,
      size: 0.18,
      color: '#333',
      italic: true,
      maxW: 0.2,
    });
    p.text('JAPAN', { x: 0.6, y: 0.55, size: 0.46, color: '#c8282d', maxW: 0.2 });
    p.circle(0.715, 0.55, 0.1, '#c8282d');
    p.text('KOREA', { x: 0.82, y: 0.55, size: 0.46, color: '#1f4f99', maxW: 0.2 });
    p.chips(['CLASSES', 'JLPT', 'NAT', 'EPS-TOPIK', 'PTE'], {
      y: 0.88,
      h: 0.16,
      x0: 0.48,
      x1: 0.97,
      bg: '#1f4f99',
      fg: '#ffffff',
      gap: 0.01,
    });
  }),
  jupiter: plain(3.9, 0.62, '#f4f3ef', '#1f4f99', 'जुपिटर ओभरसिज कन्सर्न प्रा.लि.', {
    font: 'deva',
    border: '#1f4f99',
    sub: 'Jupiter Overseas Concern Pvt. Ltd.',
    subColor: '#c8282d',
  }),
  saan: plain(3.7, 0.62, '#f4f3ef', '#1f4f99', 'SAAN NEPAL (P) LTD.', {
    border: '#c8282d',
    sub: 'मेनपावर',
    subColor: '#c8282d',
  }),
  gajur: plain(2.5, 0.68, '#c8282d', '#ffffff', 'गजुरमुखी ज्वेलर्स', {
    font: 'deva',
    border: '#f3f0ea',
  }),
  arogya: plain(2.7, 0.55, '#2d7a48', '#ffffff', 'आरोग्य फार्मेसी', {
    font: 'deva',
    border: '#e9eee9',
  }),
  fancy: plain(3.2, 0.5, '#f4f3ef', '#c8282d', 'फेन्सी स्टोर', { font: 'deva', border: '#c8282d' }),
  ime: B(5.6, 0.82, (p) => {
    p.fill('#f6f6f3');
    p.frame('#c9ccce', 0.05);
    p.rect(0.03, 0.16, 0.2, 0.68, '#d8262f');
    p.text('IME', { x: 0.13, y: 0.52, size: 0.56, color: '#ffffff', maxW: 0.18 });
    p.text('Money Transfer', { x: 0.48, y: 0.5, size: 0.36, color: '#1d4f9c', maxW: 0.38 });
    p.rect(0.7, 0.22, 0.26, 0.56, '#1d4f9c');
    p.text('मोबाइल रिचार्ज', {
      x: 0.83,
      y: 0.5,
      size: 0.26,
      color: '#ffffff',
      font: 'deva',
      maxW: 0.24,
    });
  }),
  ime_red: plain(3.1, 0.45, '#d8262f', '#ffffff', 'IME पेमेन्ट सेवा', { font: 'deva' }),
  siddhakali: B(3.4, 0.72, (p) => {
    p.fill('#f4f4f1');
    p.frame('#2d8a48', 0.06);
    p.circle(0.09, 0.45, 0.24, '#2a2b2d');
    p.text('सिद्धकाली मोबाइल सोलुसन', {
      x: 0.57,
      y: 0.42,
      size: 0.36,
      color: '#2d8a48',
      font: 'deva',
      maxW: 0.8,
    });
    p.text('मोबाइल बिक्री तथा मर्मत', {
      x: 0.57,
      y: 0.8,
      size: 0.18,
      color: '#c8282d',
      font: 'deva',
      maxW: 0.7,
    });
  }),
  fancy_s2: plain(3.0, 0.62, '#f4f3ef', '#a3203a', '१५ मार्ट फेन्सी पसल', {
    font: 'deva',
    border: '#a3203a',
  }),
  repair_vert: plain(2.2, 0.5, '#f4f3ef', '#c8282d', 'मोबाइल तथा मर्मत', { font: 'deva' }),
  goodlife: plain(1.9, 0.7, '#f4f3ef', '#1f4f99', 'गुड लाइफ', {
    font: 'deva',
    border: '#c8282d',
    sub: 'मेनपावर',
    subColor: '#c8282d',
  }),
  inks: B(3.2, 1.05, (p) => {
    p.fill('#1a1b1d');
    p.rect(0.04, 0.12, 0.2, 0.76, '#e9e9e4');
    p.text('IE', { x: 0.14, y: 0.5, size: 0.5, color: '#1a1b1d', maxW: 0.17 });
    p.text("INK'S ENERGY", { x: 0.62, y: 0.24, size: 0.24, color: '#f2f2ee', maxW: 0.68 });
    p.text('TATTOO &', { x: 0.62, y: 0.5, size: 0.24, color: '#f2f2ee', maxW: 0.68 });
    p.text('PIERCING STUDIO', { x: 0.62, y: 0.76, size: 0.2, color: '#f2f2ee', maxW: 0.68 });
  }),
  united_hr: plain(4.6, 0.6, '#f4f4f1', '#c8282d', 'युनाइटेड एच आर सोलुसन प्रा.लि.', {
    font: 'deva',
    border: '#1f4f99',
  }),
  manpower_v: plain(1.9, 0.55, '#f4f3ef', '#c8282d', 'मेनपावर', { font: 'deva', border: '#1f4f99' }),
  kirana: plain(2.8, 0.55, '#f2cf2b', '#c8282d', 'किराना पसल', { font: 'deva' }),
  hardware: plain(3.0, 0.55, '#f4f3ef', '#1f4f99', 'हार्डवेयर पसल', {
    font: 'deva',
    border: '#1f4f99',
  }),
  alfabeta: B(4.1, 0.82, (p) => {
    p.fill('#f6f5f2');
    p.frame('#c9ccce', 0.04);
    p.circle(0.12, 0.42, 0.24, '#e0592a');
    p.circle(0.12, 0.42, 0.13, '#f6f5f2');
    p.text('Alfa Beta', {
      x: 0.58,
      y: 0.42,
      size: 0.56,
      color: '#d63a28',
      font: 'serif',
      italic: true,
      maxW: 0.7,
    });
    p.text('IELTS · PTE · STUDY ABROAD', {
      x: 0.58,
      y: 0.84,
      size: 0.15,
      color: '#333',
      maxW: 0.7,
    });
  }),
  pearl: B(4.3, 0.75, (p) => {
    p.fill('#2a1616');
    for (let i = 0; i < 9; i++) {
      p.c.save();
      p.c.fillStyle = '#e8622a';
      const cx = p.x + 0.1 * p.w,
        cy = p.y + 0.62 * p.h,
        a = Math.PI + (i * Math.PI) / 8;
      p.c.beginPath();
      p.c.moveTo(cx, cy);
      p.c.arc(cx, cy, 0.42 * p.h, a - 0.1, a + 0.1);
      p.c.fill();
      p.c.restore();
    }
    p.text('PEARL', { x: 0.58, y: 0.38, size: 0.48, color: '#f6f1ea', font: 'serif', maxW: 0.6 });
    p.text('Makeup & Nail Studio', {
      x: 0.58,
      y: 0.8,
      size: 0.22,
      color: '#f6f1ea',
      font: 'serif',
      maxW: 0.66,
    });
  }),
  fancy_tailors: plain(3.8, 0.75, '#f4f3ef', '#c8282d', 'फेन्सी टेलर्स', {
    font: 'deva',
    border: '#2b2d30',
    sub: 'लेडीज तथा जेन्ट्स',
    subColor: '#1f4f99',
  }),
  general_store: plain(2.4, 0.7, '#1f4f99', '#ffffff', 'जनरल स्टोर', {
    font: 'deva',
    border: '#c8282d',
  }),
  cosmetic: plain(3.6, 0.7, '#f4f3ef', '#a3203a', 'कस्मेटिक पसल', {
    font: 'deva',
    border: '#a3203a',
  }),
  // ---------------------------------------------------------------- Dharan road corner row
  heritage: B(4.3, 0.72, (p) => {
    p.fill('#1b1c1e');
    p.text('HOTEL HERITAGE', { y: 0.4, size: 0.46, color: '#f2c430', maxW: 0.9 });
    p.text('GUEST HOUSE', { y: 0.82, size: 0.18, color: '#f6e7b0' });
  }),
  global_roof: B(6.0, 1.6, (p) => {
    p.fill('#f6f6f3');
    p.rect(0, 0, 1, 0.12, '#2f9b55');
    p.rect(0, 0.88, 1, 0.12, '#2f9b55');
    p.circle(0.84, 0.5, 0.3, '#2f9b55');
    p.text('G', { x: 0.84, y: 0.52, size: 0.4, color: '#ffffff' });
    p.text('GLOBAL', { x: 0.42, y: 0.38, size: 0.34, color: '#2f9b55', maxW: 0.6 });
    p.text('JAPAN · CANADA · EUROPE · UK · S.KOREA', {
      x: 0.42,
      y: 0.7,
      size: 0.12,
      color: '#c8282d',
      maxW: 0.66,
    });
  }),
  global_banner: B(6.6, 1.2, (p) => {
    p.fill('#f6f6f3');
    p.rect(0, 0, 0.26, 1, '#e7c9b8');
    p.circle(0.13, 0.42, 0.26, '#7a5240');
    p.text('JAPAN  CANADA  EUROPE', { x: 0.6, y: 0.3, size: 0.24, color: '#c8282d', maxW: 0.62 });
    p.text('UK  S.KOREA', { x: 0.6, y: 0.58, size: 0.24, color: '#c8282d', maxW: 0.62 });
    p.rect(0.3, 0.78, 0.66, 0.14, '#2f9b55');
    p.text('GLOBAL', { x: 0.63, y: 0.85, size: 0.12, color: '#ffffff' });
  }),
  ms_collection: B(3.5, 0.56, (p) => {
    p.fill('#1a1b1d');
    p.text('M.S. COLLECTION', { size: 0.58, color: '#f2cf2b', maxW: 0.9 });
  }),
  remit: plain(6.0, 0.7, '#f7f3d2', '#1f4f99', 'REMIT · MONEY TRANSFER', {
    border: '#c8282d',
    sub: 'रेमिट्यान्स सेवा',
    subColor: '#c8282d',
  }),
  sbi: B(5.7, 0.78, (p) => {
    p.fill('#1d2f6f');
    p.circle(0.07, 0.5, 0.3, '#2ab0e8');
    p.circle(0.07, 0.5, 0.1, '#1d2f6f');
    p.text('नेपाल एसबिआई बैंक लिमिटेड', {
      x: 0.39,
      y: 0.5,
      size: 0.3,
      color: '#ffffff',
      font: 'deva',
      maxW: 0.42,
    });
    p.text('NEPAL SBI BANK LTD.', { x: 0.79, y: 0.5, size: 0.3, color: '#ffffff', maxW: 0.36 });
  }),
  atm: plain(1.1, 0.5, '#1d4f9c', '#ffffff', 'ATM'),
  icecream: B(4.6, 0.62, (p) => {
    p.fill('#f6f6f3');
    p.rect(0, 0, 1, 0.16, '#2f9b55');
    p.rect(0, 0.84, 1, 0.16, '#f2cf2b');
    p.text('PURWANCHAL ICE-CREAM PARLOUR', { y: 0.5, size: 0.36, color: '#c8282d', maxW: 0.94 });
  }),
  anjali: plain(4.0, 0.7, '#c8282d', '#ffffff', 'अञ्जली ओभरसिज सर्भिस प्रा.लि.', {
    font: 'deva',
    border: '#f3f0ea',
  }),
  // ---------------------------------------------------------------- police station gate
  // Navy wall panel west of the entrance (landmark captures police_station_06/07, 2022–23):
  // the office name arched in white over the badge, the founding year below it.
  police_gate: B(4.0, 2.3, (p) => {
    p.fill('#1f2d57');
    p.frame('#16203f', 0.035);
    const c = p.c,
      cx = p.x + p.w / 2,
      cy = p.y + p.h * 0.95,
      r = p.h * 0.64;
    c.save();
    c.fillStyle = '#f4f4ef';
    c.font = `700 ${Math.round(p.h * 0.135)}px ${'"Noto Sans Devanagari", "Noto Sans", sans-serif'}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const [word, deg] of [
      ['इलाका', -163],
      ['प्रहरी', -129],
      ['कार्यालय', -53],
      ['इटहरी', -17],
    ] as const) {
      const a = (deg * Math.PI) / 180;
      c.save();
      c.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      c.rotate(a + Math.PI / 2);
      c.fillText(word, 0, 0);
      c.restore();
    }
    c.restore();
    // Badge at the crown of the arch: white rim, gold ring, red field, white star.
    p.circle(0.5, 0.3, 0.17, '#f4f4ef');
    p.circle(0.5, 0.3, 0.145, '#d9a93a');
    p.circle(0.5, 0.3, 0.115, '#b52a2a');
    const sx = p.x + p.w * 0.5,
      sy = p.y + p.h * 0.3,
      sr = p.h * 0.075;
    c.fillStyle = '#f4f4ef';
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? sr * 0.45 : sr;
      c.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr);
    }
    c.closePath();
    c.fill();
    p.text('स्था. २०३२', { y: 0.66, size: 0.12, color: '#f4f4ef', font: 'deva' });
  }),
  // Blue notice boards on the white wall east of the gate.
  police_notice: B(1.3, 0.85, (p) => {
    p.fill('#1f56a8');
    p.frame('#f2f2ee', 0.05);
    p.text('सूचना', { y: 0.2, size: 0.2, color: '#ffffff', font: 'deva' });
    for (const y of [0.42, 0.56, 0.7, 0.84]) p.rect(0.12, y - 0.03, 0.76, 0.05, '#c9d7ee');
  }),
  // ---------------------------------------------------------------- printed posters
  poster_a: poster('#f2cf2b', '#c8282d', '#1d4f9c'),
  poster_b: poster('#1d4f9c', '#f2cf2b', '#f4f3ef'),
  poster_c: poster('#f4f3ef', '#2f9b55', '#e86f24'),
  poster_d: poster('#c8282d', '#f4f3ef', '#f2cf2b'),
} satisfies Record<string, BoardDef>;

export type BoardKey = keyof typeof BOARDS;

interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Shelf-pack every board at the largest common pixels-per-metre that fits. */
export type BoardPack = { slots: Map<string, Slot>; scale: number };

export function packBoards(defs: Record<string, BoardDef> = BOARDS): BoardPack {
  const keys = Object.keys(defs).sort(
    (a, b) => defs[b]!.h - defs[a]!.h || defs[b]!.w - defs[a]!.w || a.localeCompare(b),
  );
  for (let k = 150; k >= 24; k -= 4) {
    const slots = new Map<string, Slot>();
    let x = 0,
      y = REGION_Y,
      rowH = 0,
      ok = true;
    for (const key of keys) {
      const w = Math.ceil(defs[key]!.w * k) + 4,
        h = Math.ceil(defs[key]!.h * k) + 4;
      if (w > ATLAS) {
        ok = false;
        break;
      }
      if (x + w > ATLAS) {
        x = 0;
        y += rowH;
        rowH = 0;
      }
      if (y + h > ATLAS) {
        ok = false;
        break;
      }
      slots.set(key, { x, y, w, h });
      x += w;
      rowH = Math.max(rowH, h);
    }
    if (ok) return { slots, scale: k };
  }
  throw new Error('Aitabare boards do not fit the atlas');
}

const PACK = packBoards();

export function slotSkin(pack: BoardPack, key: string): Skin {
  const s = pack.slots.get(key)!;
  return [(s.x + 2) / ATLAS, (s.y + 2) / ATLAS, (s.x + s.w - 2) / ATLAS, (s.y + s.h - 2) / ATLAS];
}

export function boardSkin(key: BoardKey): Skin {
  return slotSkin(PACK, key);
}

export function loadAitabareBoards(anisotropy: number): Promise<THREE.Texture> {
  return loadBoardAtlas(BOARDS, PACK, anisotropy);
}

/** The kit sheet's tiles on top, a set of boards painted below (browser only). */
export async function loadBoardAtlas(
  defs: Record<string, BoardDef>,
  pack: BoardPack,
  anisotropy: number,
): Promise<THREE.Texture> {
  const image = await new THREE.ImageLoader().loadAsync(sheetUrl);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2D canvas');
  ctx.drawImage(image, 0, 0, ATLAS, ATLAS);
  ctx.fillStyle = '#7d7b76';
  ctx.fillRect(0, REGION_Y, ATLAS, ATLAS - REGION_Y);
  for (const [key, s] of pack.slots) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(s.x, s.y, s.w, s.h);
    ctx.clip();
    defs[key]!.draw(new Painter(ctx, s.x, s.y, s.w, s.h));
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
