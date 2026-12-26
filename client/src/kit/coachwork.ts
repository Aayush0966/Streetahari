import * as THREE from 'three';

/**
 * What vehicles are built with (vehicles.ts). A body is drawn the way a coachbuilder would:
 * its outline from the side, its width at the sill, the waist and the roof, and where the
 * wheels go. The rest, windows, doors, lamps, grille and number plate, is painted flat from
 * each side and pressed on, with how glossy, how metallic and how bright each patch is.
 *
 * Metres, facing +x, standing on y = 0.
 */

/** Values along x, from the back of the vehicle to its front. */
export type Curve = readonly (readonly [number, number])[];

/** A smooth line through the points that never overshoots them (Fritsch and Carlson). */
export function curve(points: Curve) {
  const n = points.length;
  const slope = points.slice(1).map(([x, y], i) => (y - points[i]![1]) / (x - points[i]![0]));
  const m = points.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const [a, b] = [slope[i - 1]!, slope[i]!];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (x: number) => {
    if (x <= points[0]![0]) return points[0]![1];
    if (x >= points[n - 1]![0]) return points[n - 1]![1];
    let i = 0;
    while (x > points[i + 1]![0]) i++;
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const h = x1 - x0;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * y0 +
      (t3 - 2 * t2 + t) * h * m[i]! +
      (3 * t2 - 2 * t3) * y1 +
      (t3 - t2) * h * m[i + 1]!
    );
  };
}

export interface Shape {
  /** Heights: lower edge, waist (top of the doors, bonnet), roof. */
  sill: Curve;
  waist: Curve;
  roof: Curve;
  /** Half the width at each of them. */
  low: Curve;
  wide: Curve;
  top: Curve;
  /** Arches are cut for these. */
  wheels: readonly { x: number; r: number }[];
  /** How much bonnet and roof are arched across (m). */
  crown?: number;
  /** Edge of the roof: how round (m). */
  round?: number;
}

// ------------------------------------------------------------------------------- the picture

export type View = 'right' | 'left' | 'top' | 'front' | 'rear';

/** Colour and finish of a patch. `paint` takes the vehicle's own colour. */
export interface Finish {
  fill: string;
  paint?: boolean;
  lamp?: boolean;
  rough?: number;
  metal?: number;
}
export const PAINT: Finish = { fill: '#ffffff', paint: true, rough: 0.3, metal: 0.1 };
export const GLASS: Finish = { fill: '#6f7c84', rough: 0.11, metal: 0.94 };
export const BLACK: Finish = { fill: '#17181a', rough: 0.55 };
export const SEAM: Finish = { fill: '#2b2c2e', rough: 0.7 };
export const CHROME: Finish = { fill: '#c9ccd0', rough: 0.18, metal: 0.95 };
export const RED_LAMP: Finish = { fill: '#a3100f', lamp: true, rough: 0.15 };
export const AMBER: Finish = { fill: '#d9741a', rough: 0.2 };
export const HEAD_LAMP: Finish = { fill: '#f4f3ea', lamp: true, rough: 0.12, metal: 0.2 };

const finishColour = ({ paint, lamp, rough = 0.5, metal = 0 }: Finish) =>
  // Red says what it is: nothing, half for paint, full for a lamp.
  `rgb(${lamp ? 255 : paint ? 128 : 0},${Math.round(rough * 255)},${Math.round(metal * 255)})`;

type Point = readonly [number, number];

/** Draws in metres: x to the front or right, y up. */
export class Pen {
  constructor(
    private readonly colour: CanvasRenderingContext2D,
    private readonly finish: CanvasRenderingContext2D,
    /** Seen from the vehicle's left the picture is turned round; lettering must not be. */
    private readonly turned: boolean,
  ) {}

  private both(f: Finish, draw: (g: CanvasRenderingContext2D) => void) {
    for (const [g, c] of [
      [this.colour, f.fill],
      [this.finish, finishColour(f)],
    ] as const) {
      g.fillStyle = g.strokeStyle = c;
      draw(g);
    }
  }
  area(f: Finish, points: readonly Point[], round = 0) {
    this.both(f, (g) => {
      g.beginPath();
      const n = points.length;
      for (let i = 0; i < n; i++) {
        const [a, b] = [points[i]!, points[(i + 1) % n]!];
        const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (i === 0) g.moveTo(...mid);
        const c = points[(i + 2) % n]!;
        const next: Point = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
        if (round) g.arcTo(b[0], b[1], next[0], next[1], round);
        else g.lineTo(b[0], b[1]);
        g.lineTo(...next);
      }
      g.closePath();
      g.fill();
    });
  }
  box(f: Finish, x: number, y: number, w: number, h: number, round = 0) {
    this.area(f, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], round); // prettier-ignore
  }
  line(f: Finish, width: number, points: readonly Point[]) {
    this.both(f, (g) => {
      g.lineWidth = width;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)));
      g.stroke();
    });
  }
  disc(f: Finish, x: number, y: number, r: number, ry = r) {
    this.both(f, (g) => {
      g.beginPath();
      g.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
      g.fill();
    });
  }
  /** A round headlamp or tail lamp in its bezel. */
  lamp(f: Finish, x: number, y: number, r: number) {
    this.disc(CHROME, x, y, r * 1.16);
    this.disc(f, x, y, r);
  }
  /** A headlamp under its clear cover: the housing, then what lights up. */
  headlamp(points: readonly Point[], bulbs: readonly (readonly [number, number, number])[]) {
    this.area({ fill: '#596267', rough: 0.08, metal: 0.7 }, points, 0.04);
    for (const [x, y, r] of bulbs) this.lamp(HEAD_LAMP, x, y, r);
  }
  /** Darker or lighter from one height to another, over whatever is there. */
  shade(y0: number, a0: number, y1: number, a1: number, x: number, w: number, tint = '0,0,0') {
    const g = this.colour;
    const grad = g.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, `rgba(${tint},${a0})`);
    grad.addColorStop(1, `rgba(${tint},${a1})`);
    g.fillStyle = grad;
    g.fillRect(x, Math.min(y0, y1), w, Math.abs(y1 - y0));
  }
  /** A rib across the whole sheet, light on one side and dark on the other. */
  shadeAcross(x: number, w: number, a: number) {
    const g = this.colour;
    g.fillStyle = `rgba(0,0,0,${a})`;
    g.fillRect(x, -9, w, 18);
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.fillRect(x + w, -9, w, 18);
  }
  text(f: Finish, s: string, x: number, y: number, size: number, font = 'bold') {
    this.both(f, (g) => {
      g.save();
      g.translate(x, y);
      g.scale(this.turned ? -1 : 1, -1);
      g.font = `${font} 100px "Noto Sans Devanagari", "Liberation Sans", Arial, sans-serif`;
      g.scale(size / 100, size / 100);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(s, 0, 0);
      g.restore();
    });
  }
  /** Red for a private vehicle, black for one that carries passengers or goods. */
  plate(x: number, y: number, w: number, h: number, hire: boolean, number: string) {
    this.box({ fill: '#e9e7e0', rough: 0.4 }, x - w / 2 - 0.012, y - h / 2 - 0.012, w + 0.024, h + 0.024, 0.01); // prettier-ignore
    this.box({ fill: hire ? '#17181a' : '#a5161c', rough: 0.4 }, x - w / 2, y - h / 2, w, h, 0.008);
    const [a, b] = number.split('|');
    const white = { fill: '#f3f1ea', rough: 0.4 };
    this.text(white, a!, x, y + h * 0.24, h * 0.36);
    this.text(white, b!, x, y - h * 0.22, h * 0.44);
  }
}

type Draw = (p: Pen, view: View) => void;

interface Region {
  x: number;
  y: number;
}

/** The flat pictures of one vehicle, side by side in one texture. */
export class Sheet {
  readonly width: number;
  readonly height: number;
  private readonly at: Record<View, Region>;
  colour: THREE.CanvasTexture | null = null;
  finish: THREE.CanvasTexture | null = null;

  /** `long`, `tall`, `broad`: the box the vehicle fits in, its middle at x = 0. */
  constructor(
    readonly long: number,
    readonly tall: number,
    readonly broad: number,
    size: readonly [number, number],
    draw: Draw,
    roof = true,
  ) {
    const gap = 0.04;
    this.width = long + broad + gap;
    this.height = tall * 2 + gap * 2 + (roof ? broad : 0.1);
    this.at = {
      right: { x: 0, y: 0 },
      left: { x: 0, y: tall + gap },
      top: { x: 0, y: (tall + gap) * 2 },
      front: { x: long + gap, y: 0 },
      rear: { x: long + gap, y: tall + gap },
    };
    if (typeof document === 'undefined') return;
    const make = (k: number) => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [size[0] * k, size[1] * k];
      c.getContext('2d')!.scale(k, k);
      return c;
    };
    const pictures = [make(1), make(0.5)] as const;
    const [colour, finish] = pictures.map((c) => c.getContext('2d')!) as [
      CanvasRenderingContext2D,
      CanvasRenderingContext2D,
    ];
    for (const [g, c] of [
      [colour, '#ffffff'],
      [finish, finishColour(PAINT)],
    ] as const) {
      g.fillStyle = c;
      g.fillRect(0, 0, ...size);
      g.scale(size[0] / this.width, size[1] / this.height);
    }
    for (const view of ['right', 'left', 'top', 'front', 'rear'] as const) {
      if (view === 'top' && !roof) continue;
      const across = view === 'front' || view === 'rear';
      const w = across ? broad : long;
      const h = view === 'top' ? broad : tall;
      const { x, y } = this.at[view];
      for (const g of [colour, finish]) {
        g.save();
        g.beginPath();
        g.rect(x - gap / 2, y - gap / 2, w + gap, h + gap);
        g.clip();
        // Up is up; the middle of the vehicle at 0 (and of its width, from above).
        g.translate(x + w / 2, view === 'top' ? y + h / 2 : y + h);
        // The front is always at +x, so from the left everything is drawn turned round.
        g.scale(view === 'left' ? -1 : 1, -1);
      }
      draw(new Pen(colour, finish, view === 'left'), view);
      for (const g of [colour, finish]) g.restore();
    }
    const texture = (c: HTMLCanvasElement) => {
      const t = new THREE.CanvasTexture(c);
      t.flipY = false;
      t.anisotropy = 8;
      return t;
    };
    this.colour = texture(pictures[0]);
    this.colour.colorSpace = THREE.SRGBColorSpace;
    this.finish = texture(pictures[1]);
  }

  /** Where a point of the body is on the picture of one side. */
  uv(view: View, x: number, y: number, z: number): [number, number] {
    const { x: ox, y: oy } = this.at[view];
    let u: number;
    let v: number;
    if (view === 'top') [u, v] = [x + this.long / 2, this.broad / 2 + z];
    else if (view === 'front') [u, v] = [this.broad / 2 - z, this.tall - y];
    else if (view === 'rear') [u, v] = [this.broad / 2 + z, this.tall - y];
    else [u, v] = [view === 'right' ? x + this.long / 2 : this.long / 2 - x, this.tall - y];
    return [(ox + u) / this.width, (oy + v) / this.height];
  }
}

// ------------------------------------------------------------------------------- the metal

/** One piece: plain, with a colour and finish of its own, or covered by the sheet. */
export interface Piece {
  geometry: THREE.BufferGeometry;
  finish: Finish;
  /** Which face of the vehicle each triangle takes its picture from; plain when left out. */
  sheet?: Sheet;
  faces?: (nx: number, ny: number, nz: number) => View | null;
  /** Turns with the road: axle at x, radius, middle across, and whether it steers. */
  wheel?: readonly [x: number, r: number, z: number, steers: number];
}

const byDirection = (nx: number, ny: number, nz: number): View | null =>
  ny < -0.6 ? null
    : Math.abs(nx) > 0.78 ? (nx > 0 ? 'front' : 'rear')
      : Math.abs(nz) > 0.5 ? (nz > 0 ? 'right' : 'left')
        : 'top'; // prettier-ignore

/** All pieces as one geometry: position, normal, uv, colour and what the paint is like. */
export function assemble(pieces: readonly Piece[]) {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const skin: number[] = [];
  const turn: number[] = [];
  const c = new THREE.Color();
  const [a, b, d, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]; // prettier-ignore
  for (const { geometry, finish, sheet, faces = byDirection, wheel = [0, 0, 0, 0] } of pieces) {
    const arches = (geometry.userData.arches ?? []) as { x: number; y: number; R: number }[];
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const p = g.getAttribute('position');
    const q = g.getAttribute('normal');
    c.set(finish.fill);
    const own = [finish.paint ? 1 : 0, finish.rough ?? 0.5, finish.metal ?? 0, finish.lamp ? 1 : 0];
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1);
      d.fromBufferAttribute(p, i + 2);
      n.subVectors(b, a).cross(d.clone().sub(a));
      if (n.lengthSq() < 1e-14) continue;
      n.normalize();
      // Inside a wheel arch there is no picture, only dirt.
      const [mx, my] = [(a.x + b.x + d.x) / 3, (a.y + b.y + d.y) / 3];
      const arch =
        Math.abs(n.z) < 0.7 && arches.some((w) => Math.hypot(mx - w.x, my - w.y) < w.R + 0.03);
      const view = sheet && !arch ? faces(n.x, n.y, n.z) : null;
      const plain = !sheet || view === null;
      for (const [k, v] of [a, b, d].entries()) {
        position.push(v.x, v.y, v.z);
        turn.push(...wheel);
        normal.push(q.getX(i + k), q.getY(i + k), q.getZ(i + k));
        if (plain) uv.push(-1, -1);
        else uv.push(...sheet.uv(view, v.x, v.y, v.z));
        if (sheet && plain) {
          color.push(0.012, 0.012, 0.013); // the underside
          skin.push(0, 0.9, 0, 0);
        } else {
          color.push(...(sheet ? [1, 1, 1] : [c.r, c.g, c.b]));
          skin.push(...own);
        }
      }
    }
    g.dispose();
    geometry.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  out.setAttribute('aSkin', new THREE.Float32BufferAttribute(skin, 4));
  out.setAttribute('aWheel', new THREE.Float32BufferAttribute(turn, 4));
  out.computeBoundingSphere();
  return out;
}

/** The body: stations along x, each a closed outline from under the floor up to the roof. */
export function body(s: Shape, every = 0.16, arc = 10): THREE.BufferGeometry {
  const back = s.sill[0]![0];
  const front = s.sill[s.sill.length - 1]![0];
  const f = {
    sill: curve(s.sill),
    waist: curve(s.waist),
    roof: curve(s.roof),
    low: curve(s.low),
    wide: curve(s.wide),
    top: curve(s.top),
  };
  const xs = new Set<number>([back, front]);
  const steps = Math.ceil((front - back) / every);
  for (let i = 0; i <= steps; i++) xs.add(back + ((front - back) * i) / steps);
  for (const c of [s.sill, s.waist, s.roof, s.low, s.wide, s.top]) for (const [x] of c) xs.add(x);
  const arches = s.wheels.map(({ x, r }) => ({ x, y: r, R: r + Math.max(0.055, r * 0.14) }));
  for (const { x, R } of arches)
    for (let k = 0; k <= arc; k++) xs.add(x + R * Math.cos((Math.PI * k) / arc));
  const stations = [...xs]
    .filter((x) => x >= back && x <= front)
    .sort((a, b) => a - b)
    .filter(
      (x, i, all) => i === 0 || i === all.length - 1 || x - all[i - 1]! > every * every * 0.24,
    );
  const { crown = 0.03, round = 0.09 } = s;
  const outline = (x: number): Point[] => {
    const [sill, waist, roof] = [f.sill(x), f.waist(x), Math.max(f.waist(x), f.roof(x))];
    const [low, wide, top] = [f.low(x), f.wide(x), f.top(x)];
    let y0 = sill;
    for (const a of arches) {
      const d = a.R * a.R - (x - a.x) ** 2;
      if (d > 0) y0 = Math.max(y0, a.y + Math.sqrt(d));
    }
    y0 = Math.min(y0, waist - 0.06);
    const cabin = Math.min(1, (roof - waist) / 0.35);
    const g = cabin * cabin * (3 - 2 * cabin);
    const up = (k: number, over: number): Point => {
      // From the waist over the glass to the middle of the roof; flat across a bonnet.
      const [zc, yc] = [
        [wide - 0.03 + (top - wide + 0.03) * 0.5, waist + (roof - waist) * 0.5],
        [top, roof - round],
        [top - round * 0.35, roof - round * 0.3],
        [top - round, roof],
        [top * 0.5, roof + crown * 0.75],
        [0, roof + crown],
      ][k] as [number, number];
      const zh = (wide - 0.03) * (1 - over);
      return [zh + (zc - zh) * g, waist + crown * (1 - (1 - over) ** 2) * (1 - g) + (yc - waist) * g]; // prettier-ignore
    };
    const mid = y0 + (waist - y0) * 0.5;
    return [
      [0, y0],
      [low * 0.94, y0],
      [low, Math.min(y0 + 0.05, mid)],
      [low + (wide - low) * 0.8, mid],
      [wide, waist - Math.min(0.07, (waist - y0) * 0.3)],
      [wide - 0.03, waist],
      up(0, 0.12), up(1, 0.26), up(2, 0.42), up(3, 0.58), up(4, 0.8), up(5, 1),
    ]; // prettier-ignore
  };
  const rows = stations.map(outline);
  const m = rows[0]!.length;
  const position: number[] = [];
  const index: number[] = [];
  // Right half, then left half, back to front.
  for (const side of [1, -1])
    rows.forEach((row, i) => {
      for (const [z, y] of row) position.push(stations[i]!, y, z * side);
    });
  const n = rows.length;
  for (const [h, side] of [1, -1].entries())
    for (let i = 0; i < n - 1; i++)
      for (let k = 0; k < m - 1; k++) {
        const a = h * n * m + i * m + k;
        const [b, c, d] = [a + 1, a + m, a + m + 1];
        if (side > 0) index.push(a, c, b, b, c, d);
        else index.push(a, b, c, b, d, c);
      }
  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shell.setIndex(index);
  shell.computeVertexNormals();
  // Both halves share the middle line: no seam along the roof.
  const nrm = shell.getAttribute('normal');
  for (let i = 0; i < n; i++)
    for (const k of [0, m - 1]) {
      const [a, b] = [i * m + k, n * m + i * m + k];
      const v = new THREE.Vector3(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), 0).normalize(); // prettier-ignore
      nrm.setXYZ(a, v.x, v.y, 0);
      nrm.setXYZ(b, v.x, v.y, 0);
    }
  const flat = shell.toNonIndexed();
  shell.dispose();
  // The two ends, closed flat.
  const p = [...flat.getAttribute('position').array];
  const q = [...flat.getAttribute('normal').array];
  for (const [i, nx] of [
    [0, -1],
    [n - 1, 1],
  ] as const) {
    const row = rows[i]!;
    const x = stations[i]!;
    for (let k = 1; k < m - 1; k++) {
      const [z0, y0] = row[k]!;
      const [z1, y1] = row[k + 1]!;
      const quad = [[x, y0, -z0], [x, y0, z0], [x, y1, z1], [x, y0, -z0], [x, y1, z1], [x, y1, -z1]]; // prettier-ignore
      if (nx > 0) quad.reverse();
      for (const v of quad) {
        p.push(...v);
        q.push(nx, 0, 0);
      }
    }
  }
  flat.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  flat.setAttribute('normal', new THREE.Float32BufferAttribute(q, 3));
  flat.userData.arches = arches;
  return flat;
}

// ------------------------------------------------------------------------------- the finish

/** Night and brakes for every vehicle at once. */
export const vehicleLamps = { uLampsOn: { value: 0 } };

/** Lacquer, glass, chrome, lamps and the dust of the road, for a whole vehicle at once. */
export function coachMaterial(sheet: Sheet | null) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  const own = {
    tCoat: { value: sheet?.colour ?? null },
    tFinish: { value: sheet?.finish ?? null },
    ...vehicleLamps,
  };
  if (sheet?.colour) mat.defines = { ...mat.defines, SHEET: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec4 aSkin;
        attribute vec4 aWheel;
        attribute vec4 aDrive; // how far the wheels have turned, steering, brakes (below 0: parked), how far gone
        vec3 rolled(vec3 p, float solid) {
          if (aWheel.y == 0.0) return p;
          vec3 c = vec3(aWheel.xy, aWheel.z) * solid;
          vec3 q = p - c;
          float a = aDrive.x / aWheel.y;
          float s = sin(a), k = cos(a);
          q.xy = vec2(k * q.x + s * q.y, k * q.y - s * q.x);
          s = sin(aDrive.y * aWheel.w);
          k = cos(aDrive.y * aWheel.w);
          q.xz = vec2(k * q.x - s * q.z, k * q.z + s * q.x);
          return q + c;
        }
        varying vec4 vSkin;
        varying vec3 vCoat;
        varying vec3 vPlace;
        varying vec2 vSheet;
        varying float vBrake;
        varying float vGone;`,
      )
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
        vColor = vec4(color, 1.0);
        vCoat = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vCoat = instanceColor.rgb;
        #endif
        vSkin = aSkin;
        vSheet = uv;
        vPlace = position;
        vBrake = aDrive.z;
        vGone = aDrive.w;`,
      )
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = rolled(normal, 0.0);')
      .replace('#include <begin_vertex>', 'vec3 transformed = rolled(position, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        uniform sampler2D tCoat;
        uniform sampler2D tFinish;
        uniform float uLampsOn;
        varying vec4 vSkin;
        varying vec3 vCoat;
        varying vec3 vPlace;
        varying vec2 vSheet;
        varying float vBrake;
        varying float vGone;
        float grime(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)),
            dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453);
          return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        // Coming and going, far off, it thins out like haze.
        if (vGone > 0.0 && vGone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
        vec4 finish = vSkin; // paint, rough, metal, lamp
        vec3 coat = vColor.rgb;
        #ifdef SHEET
          if (vSheet.x >= 0.0) {
            coat *= texture2D(tCoat, vSheet).rgb;
            vec3 f = texture2D(tFinish, vSheet).rgb;
            // An edge between paint and anything else belongs to the paint.
            finish = vec4(smoothstep(0.08, 0.3, f.r) * (1.0 - step(0.75, f.r)), f.g, f.b, clamp(f.r * 2.0 - 1.0, 0.0, 1.0));
          }
        #endif
        coat *= mix(vec3(1.0), vCoat, finish.x);
        // Dust thrown up by the wheels, thickest low down.
        float low = 1.0 - smoothstep(0.1, 0.95, vPlace.y);
        float dust = low * (0.18 + 0.5 * grime(vPlace.xy * vec2(5.0, 9.0) + vPlace.z * 3.0));
        dust *= (1.0 - finish.w) * (finish.y > 0.8 ? 0.45 : 1.0);
        diffuseColor.rgb = mix(coat, vec3(0.34, 0.27, 0.19), dust * 0.45);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(finish.y + dust * 0.5, 0.05, 1.0);',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        'float metalnessFactor = finish.z * (1.0 - dust * 0.7);',
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        float glow = vBrake < 0.0 ? 0.0 :
          vPlace.x > 0.0 ? uLampsOn * 3.2 : uLampsOn * 0.7 + vBrake * 1.9;
        totalEmissiveRadiance += coat * finish.w * glow;`,
      )
      // The sun flashes off glass and chrome, but not enough to hide the vehicle.
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        vec3 sunny = reflectedLight.directSpecular;
        reflectedLight.directSpecular *= min(1.0, 3.0 / max(max(sunny.r, max(sunny.g, sunny.b)), 1e-4));`,
      );
  };
  mat.customProgramCacheKey = () => `coach-v2${sheet?.colour ? '-sheet' : ''}`;
  return mat;
}
