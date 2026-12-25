import * as THREE from 'three';
import { plainBox } from './boxes';
import { lightRooms } from './nightGlass';
import { applyWeathering } from './weathering';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { footprintShape } from '../world/buildings';
import type { CollisionWorld } from '../world/collision';
import type { Ring } from '../world/phase0';
import { pavingFloors, pavingStrip, type PavingPoint } from './qfxStreetRow';
import sheetUrl from './chowk-rows.webp';
import { splitMesh } from './split';

/**
 * Building kit for the Chowk frontages beyond the QFX row. Each mapped lot keeps its
 * footprint; the street faces are drawn in a local elevation frame (x along the wall,
 * y up, z out towards the road, wall line at z = 0) and the masses are clipped in world
 * space, so recessed arcades, balconies and open shop rooms are real geometry. The
 * same pass registers walls, floors and labelled interiors for walk mode.
 */

export type P = THREE.Vector2; // (x, z) on the ground
export const v = (x: number, z: number) => new THREE.Vector2(x, z);
export type Skin = readonly [number, number, number, number];
const tile = (x: number, y: number, w: number, h: number): Skin => [
  (x + 2) / 1024,
  (y + 2) / 1024,
  (x + w - 2) / 1024,
  (y + h - 2) / 1024,
];
/** Layout of chowk-rows.webp (pipeline/facades/paint_chowk_rows.py). */
export const art = {
  glass: tile(0, 0, 256, 256),
  shutter: tile(256, 0, 256, 256),
  blueGlass: tile(512, 0, 256, 256),
  darkGlass: tile(768, 0, 256, 256),
  clothes: tile(0, 256, 256, 256),
  goods: tile(256, 256, 256, 256),
  salon: tile(512, 256, 256, 256),
  lobby: tile(768, 256, 256, 256),
  aakeshNew: tile(0, 512, 512, 64),
  aakesh: tile(512, 512, 512, 64),
  swanil: tile(0, 576, 512, 64),
  aakarshan: tile(512, 576, 512, 64),
  lumbini: tile(0, 640, 512, 64),
  planet: tile(512, 640, 512, 64),
  tiktak: tile(0, 704, 512, 64),
  kohinoor: tile(512, 704, 256, 64),
  kanchan: tile(768, 704, 256, 64),
  pari: tile(0, 768, 256, 64),
  worldlink: tile(256, 768, 256, 64),
  mobile: tile(512, 768, 256, 64),
  milan: tile(768, 768, 256, 64),
  center: tile(0, 832, 256, 64),
  oasis: tile(256, 832, 256, 64),
  change: tile(512, 832, 256, 64),
  samsung: tile(768, 832, 256, 64),
  tattoo: tile(0, 896, 256, 64),
  royal: tile(256, 896, 256, 64),
  boardRed: tile(512, 896, 256, 64),
  boardBlue: tile(768, 896, 256, 64),
  boardYellow: tile(0, 960, 256, 64),
  boardGreen: tile(256, 960, 256, 64),
  billboardSea: tile(512, 960, 256, 64),
  billboardLime: tile(768, 960, 256, 64),
} as const;

// ---------------------------------------------------------------- polygon helpers

/** Keep the part of a polygon where p·n <= c (Sutherland–Hodgman, one plane). */
export function clipPolygon(points: P[], n: P, c: number): P[] {
  const out: P[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!;
    const da = a.dot(n) - c,
      db = b.dot(n) - c;
    if (da <= 0) out.push(a);
    if (da <= 0 !== db <= 0) out.push(a.clone().lerp(b, da / (da - db)));
  }
  return out;
}

export function signedArea(points: P[]) {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!,
      q = points[(i + 1) % points.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

const flat = (points: P[]) => points.flatMap((p) => [p.x, p.y]);

export function pointInside(points: P[], p: P) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!,
      b = points[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/** One wall of a lot: x along a→b, z outwards. */
export class Face {
  readonly dir: P;
  readonly out: P;
  readonly width: number;
  constructor(
    readonly a: P,
    readonly b: P,
  ) {
    this.dir = b.clone().sub(a);
    this.width = this.dir.length();
    this.dir.normalize();
    this.out = v(-this.dir.y, this.dir.x);
  }

  at(x: number, z: number): P {
    return this.a.clone().addScaledVector(this.dir, x).addScaledVector(this.out, z);
  }

  /** Everything at least `inset` metres behind this wall line. */
  behind(points: P[], inset: number) {
    return clipPolygon(points, this.out, this.a.dot(this.out) - inset);
  }

  /** Points with local x <= x (metres). */
  before(points: P[], x: number) {
    return clipPolygon(points, this.dir, this.a.dot(this.dir) + x);
  }

  /** Points with local x >= x (metres). */
  after(points: P[], x: number) {
    return clipPolygon(points, this.dir.clone().negate(), -(this.a.dot(this.dir) + x));
  }
}

export class Lot {
  readonly ring: P[];
  constructor(ring: Ring, clips: readonly (readonly [number, number, number])[] = []) {
    let points: P[] = [];
    for (let i = 0; i < ring.length; i += 2) points.push(v(ring[i]!, ring[i + 1]!));
    // Wind so that (-dz, dx) of every edge points out of the lot.
    if (signedArea(points) > 0) points.reverse();
    for (const [nx, nz, c] of clips) points = clipPolygon(points, v(nx, nz), c);
    this.ring = points;
  }

  edges() {
    return this.ring.map((a, i) => new Face(a, this.ring[(i + 1) % this.ring.length]!));
  }

  /** The wall facing `dir`; with a hint, the one whose middle is nearest to it. */
  face(dir: readonly [number, number], hint?: readonly [number, number], minDot = 0.9): Face {
    const want = v(dir[0], dir[1]).normalize();
    const found = this.edges().filter((f) => f.out.dot(want) > minDot && f.width > 1);
    if (!found.length) throw new Error(`no wall facing ${dir.join(',')}`);
    if (hint) {
      const h = v(hint[0], hint[1]);
      found.sort((f, g) => f.at(f.width / 2, 0).distanceTo(h) - g.at(g.width / 2, 0).distanceTo(h));
    } else found.sort((f, g) => g.out.dot(want) - f.out.dot(want) || g.width - f.width);
    return found[0]!;
  }

  /** How far the lot reaches behind `face` at local x (metres). */
  depthAt(face: Face, x: number) {
    for (let t = 0.5; t < 40; t += 0.25) if (!pointInside(this.ring, face.at(x, -t))) return t;
    return 40;
  }
}

// ---------------------------------------------------------------- geometry buckets

type Bucket = 'masonry' | 'paint' | 'glazing' | 'inner' | 'innerPaint' | 'glow';
export class Buckets {
  readonly parts: Record<Bucket, THREE.BufferGeometry[]> = {
    masonry: [],
    paint: [],
    glazing: [],
    inner: [],
    innerPaint: [],
    glow: [],
  };

  add(kind: Bucket, geo: THREE.BufferGeometry, colour: string) {
    if (geo.index) {
      const plain = geo.toNonIndexed();
      geo.dispose();
      geo = plain;
    }
    if (kind !== 'paint' && kind !== 'innerPaint') geo.deleteAttribute('uv');
    const tint = new THREE.Color(colour);
    const rgb = new Float32Array(geo.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.parts[kind].push(geo);
  }

  extrude(points: P[], y0: number, y1: number, colour: string) {
    if (points.length < 3 || Math.abs(signedArea(points)) < 0.05 || y1 - y0 < 0.01) return;
    const geo = new THREE.ExtrudeGeometry(footprintShape([flat(points)]), {
      depth: y1 - y0,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2).translate(0, y0, 0);
    this.add('masonry', geo, colour);
  }

  meshes(map: THREE.Texture, name: string): THREE.Mesh[] {
    const materials: Record<Bucket, THREE.Material> = {
      masonry: applyWeathering(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
      ),
      paint: lightRooms(
        new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.8 }),
        'rows',
      ),
      glazing: lightRooms(
        new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          roughness: 0.32,
          metalness: 0.12,
          clearcoat: 0.6,
          clearcoatRoughness: 0.21,
        }),
        null,
      ),
      // Interiors sit in the building's shadow: a soft emissive stands in for room lights.
      inner: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.9,
        emissive: '#5b5246',
        emissiveIntensity: 0.55,
      }),
      innerPaint: new THREE.MeshStandardMaterial({
        vertexColors: true,
        map,
        emissiveMap: map,
        emissive: '#ffffff',
        emissiveIntensity: 0.45,
        roughness: 0.85,
      }),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    };
    const out: THREE.Mesh[] = [];
    for (const kind of Object.keys(this.parts) as Bucket[]) {
      const parts = this.parts[kind];
      if (!parts.length) continue;
      const geometry = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const mesh = new THREE.Mesh(geometry, materials[kind]);
      mesh.name = `${name} ${kind}`;
      mesh.castShadow = kind === 'masonry' || kind === 'paint';
      mesh.receiveShadow = kind !== 'glow';
      // A whole street front in one piece would be drawn even when it is behind you.
      if (kind === 'masonry' && geometry.getAttribute('position').count > 90_000)
        out.push(...(splitMesh(mesh, 70).children as THREE.Mesh[]));
      else out.push(mesh);
    }
    return out;
  }
}

// ---------------------------------------------------------------- elevation painter

export type RailKind = 'bars' | 'panel' | 'lattice' | 'glass' | 'baluster';

export class Elev {
  readonly scale: number;
  readonly W: number;
  private readonly matrix: THREE.Matrix4;

  constructor(
    readonly face: Face,
    readonly B: Buckets,
    readonly col: CollisionWorld | null,
    designWidth = face.width,
  ) {
    this.W = designWidth;
    this.scale = face.width / designWidth;
    this.matrix = new THREE.Matrix4()
      .makeRotationY(-Math.atan2(face.dir.y, face.dir.x))
      .scale(new THREE.Vector3(this.scale, 1, 1))
      .setPosition(face.a.x, 0, face.a.y);
  }

  world(x: number, z: number) {
    return this.face.at(x * this.scale, z);
  }

  put(geo: THREE.BufferGeometry, colour: string, kind: Bucket = 'masonry') {
    geo.applyMatrix4(this.matrix);
    this.B.add(kind, geo, colour);
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    colour: string,
    kind: Bucket = 'masonry',
  ) {
    if (w <= 0 || h <= 0 || d <= 0) return;
    this.put(plainBox(x + w / 2, y + h / 2, z + d / 2, w, h, d), colour, kind);
  }

  skin(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    [u, t, r, b]: Skin,
    tint = '#ffffff',
    kind: 'paint' | 'innerPaint' = 'paint',
  ) {
    const plane = new THREE.PlaneGeometry(w, h);
    plane.setAttribute('uv', new THREE.Float32BufferAttribute([u, t, r, t, u, b, r, b], 2));
    this.put(plane.translate(x + w / 2, y + h / 2, z), tint, kind);
  }

  cylinder(x: number, y: number, z: number, r: number, h: number, colour: string, sides = 10) {
    this.put(new THREE.CylinderGeometry(r, r, h, sides).translate(x, y + h / 2, z), colour);
  }

  rect(x: number, z: number, w: number, d: number) {
    return flat([this.world(x, z), this.world(x + w, z), this.world(x + w, z + d), this.world(x, z + d)]);
  }

  solid(x: number, z: number, w: number, d: number, y0 = 0, y1 = 3) {
    this.col?.addRing(this.rect(x, z, w, d), y0, y1);
  }

  floor(x: number, z: number, w: number, d: number, y: number) {
    this.col?.addFloor(this.rect(x, z, w, d), y);
  }

  zone(x: number, z: number, w: number, d: number, label: string) {
    this.col?.addZone(this.rect(x, z, w, d), label);
  }

  sign(x: number, y: number, z: number, w: number, h: number, skin: Skin, frame = '#2f2d2a') {
    this.box(x, y, z, w, h, 0.1, frame);
    this.skin(x + 0.03, y + 0.03, z + 0.104, w - 0.06, h - 0.06, skin);
  }

  glass(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    cols: number,
    rows = 1,
    skin: Skin = art.glass,
    frame = '#8f908a',
    tint = '#ffffff',
  ) {
    const t = 0.06;
    this.box(x - t, y - t, z - 0.09, w + t * 2, h + t * 2, 0.08, frame);
    this.skin(x, y, z, w, h, skin, tint);
    for (let i = 1; i < cols; i++) this.box(x + (w * i) / cols - t / 2, y, z + 0.004, t, h, 0.06, frame);
    for (let i = 1; i < rows; i++) this.box(x, y + (h * i) / rows - t / 2, z + 0.006, w, t, 0.055, frame);
  }

  /** A window set into the wall: glass behind a projecting surround, sill and sunshade. */
  window(
    x: number,
    y: number,
    wallZ: number,
    w: number,
    h: number,
    o: {
      cols?: number;
      rows?: number;
      skin?: Skin;
      frame?: string;
      tint?: string;
      surround?: string;
      shade?: string;
      grille?: string;
    } = {},
  ) {
    const surround = o.surround ?? '#d8d2c4';
    this.glass(
      x,
      y,
      wallZ + 0.03,
      w,
      h,
      o.cols ?? Math.max(1, Math.round(w / 0.75)),
      o.rows ?? 1,
      o.skin,
      o.frame,
      o.tint,
    );
    for (const jx of [x - 0.14, x + w]) this.box(jx, y - 0.04, wallZ, 0.14, h + 0.08, 0.17, surround);
    this.box(x - 0.14, y + h, wallZ, w + 0.28, 0.14, 0.17, surround);
    this.box(x - 0.2, y - 0.1, wallZ, w + 0.4, 0.08, 0.24, surround);
    if (o.shade) this.box(x - 0.3, y + h + 0.16, wallZ, w + 0.6, 0.08, 0.5, o.shade);
    if (o.grille)
      for (let gx = x + 0.12; gx < x + w - 0.05; gx += 0.12)
        this.box(gx, y, wallZ + 0.14, 0.018, h, 0.018, o.grille);
  }

  /** Semicircular masonry arch frame over an opening, optionally glazed inside. */
  arch(x: number, y: number, z: number, w: number, rise: number, colour: string, d = 0.22, innerTint?: string) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(w, 0);
    shape.lineTo(w, 0.12);
    shape.absellipse(w / 2, 0.12, w / 2, rise, 0, Math.PI, false);
    shape.lineTo(0, 0);
    const hole = new THREE.Path();
    const rx = Math.max(0.1, w / 2 - 0.16);
    const ry = Math.max(0.1, rise - 0.16);
    hole.absellipse(w / 2, 0.12, rx, ry, 0, Math.PI, false);
    shape.holes.push(hole);
    this.put(new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(x, y, z), colour);
    if (innerTint) {
      const inner = new THREE.Shape();
      inner.absellipse(w / 2, 0.12, rx + 0.02, ry + 0.02, 0, Math.PI, false);
      const back = new THREE.ExtrudeGeometry(inner, { depth: Math.max(0.05, d * 0.28), bevelEnabled: false });
      this.put(back.translate(x, y, z + d * 0.25), '#36516d');
      const front = new THREE.ShapeGeometry(inner, 18);
      const pos = front.getAttribute('position');
      const [u, t, r, b] = art.glass;
      const uvs = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uvs[i * 2] = u + (pos.getX(i) / Math.max(0.1, w)) * (r - u);
        uvs[i * 2 + 1] = b + (pos.getY(i) / Math.max(0.1, rise + 0.12)) * (t - b);
      }
      front.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      this.put(front.translate(x, y, z + d * 0.25 + Math.max(0.055, d * 0.3)), innerTint, 'paint');
    }
  }

  /** Triangular zig-zag trim band above a glazed strip. */
  diagonalTrim(x: number, y: number, z: number, w: number, h: number, count: number, colour: string) {
    const n = Math.max(2, count);
    const cellW = w / n;
    const diag = Math.hypot(cellW / 2, h);
    const angle = Math.atan2(cellW / 2, h);
    for (let i = 0; i < n; i++) {
      const cx = x + (i + 0.5) * cellW;
      for (const sgn of [-1, 1] as const) {
        const bar = new THREE.BoxGeometry(0.06, diag, 0.08);
        bar.rotateZ(sgn * angle);
        this.put(bar.translate(cx - sgn * (cellW / 4), y + h / 2, z), colour);
      }
    }
  }

  /** Circular plaque/logo mounted on an elevation wall. */
  discLogo(x: number, y: number, z: number, radius: number, discColour: string, ringColour: string) {
    const disc = new THREE.CylinderGeometry(radius, radius, 0.12, 24).rotateX(Math.PI / 2);
    this.put(disc.translate(x, y, z), discColour);
    const ring = new THREE.TorusGeometry(radius * 0.82, 0.05, 6, 24);
    this.put(ring.translate(x, y, z + 0.08), ringColour);
  }

  /** Rounded projecting glazed bay across upper storeys. */
  curvedBay(x: number, y: number, z: number, radius: number, h: number, frameColour: string, tint = '#6f9fd0') {
    const cyl = new THREE.CylinderGeometry(radius, radius, h, 14, 1, false, -Math.PI / 2, Math.PI);
    this.put(cyl.translate(x, y + h / 2, z), tint);
    for (const dy of [0.05, h - 0.1]) {
      const cap = new THREE.CylinderGeometry(radius + 0.08, radius + 0.08, 0.12, 14, 1, false, -Math.PI / 2, Math.PI);
      this.put(cap.translate(x, y + dy, z), frameColour);
    }
  }

  shutter(x: number, y: number, z: number, w: number, h: number, tint: string) {
    this.box(x - 0.04, y, z - 0.08, w + 0.08, h + 0.07, 0.07, '#4f4d47');
    this.skin(x, y, z, w, h, art.shutter, tint);
    this.box(x, y + h - 0.08, z + 0.012, w, 0.12, 0.11, '#5b5a53');
    this.box(x + w * 0.46, y + 0.24, z + 0.015, w * 0.08, 0.045, 0.05, '#a4a49a');
    for (const jamb of [x - 0.035, x + w]) this.box(jamb, y, z, 0.035, h, 0.05, '#8e877a');
  }

  railing(x: number, y: number, z: number, w: number, h: number, colour: string, kind: RailKind) {
    if (kind === 'panel') {
      this.box(x, y, z - 0.05, w, h, 0.1, colour);
      this.box(x - 0.03, y + h, z - 0.08, w + 0.06, 0.06, 0.16, '#cfc9bb');
      return;
    }
    this.box(x, y + h - 0.05, z - 0.03, w, 0.05, 0.06, colour);
    this.box(x, y + 0.08, z - 0.02, w, 0.04, 0.04, colour);
    const step = { bars: 0.13, lattice: 0.45, glass: 1.2, baluster: 0.2 }[kind];
    const n = Math.max(1, Math.round(w / step));
    for (let i = 0; i <= n; i++) {
      const px = x + ((w - 0.04) * i) / n;
      if (kind === 'baluster') this.box(px, y + 0.08, z - 0.03, 0.06, h - 0.12, 0.06, colour);
      else this.box(px, y, z - 0.02, kind === 'glass' ? 0.05 : 0.035, h, 0.04, colour);
    }
    if (kind === 'lattice')
      for (let i = 0; i < n; i++) {
        const px = x + ((w - 0.04) * (i + 0.5)) / n;
        const bar = new THREE.BoxGeometry(0.03, Math.hypot(w / n, h * 0.75), 0.03);
        bar.rotateZ((i % 2 ? 1 : -1) * Math.atan2(w / n, h * 0.75));
        this.put(bar.translate(px, y + h * 0.48, z), colour);
      }
    if (kind === 'glass') this.skin(x, y + 0.1, z + 0.01, w, h - 0.18, art.glass, '#c8d4d6');
    if (kind === 'baluster') this.box(x - 0.04, y, z - 0.07, w + 0.08, 0.1, 0.14, colour);
  }

  awning(x: number, y: number, z: number, w: number, d: number, colour: string, lip = 0.16, stripe?: string) {
    const roof = new THREE.BoxGeometry(w, 0.07, d);
    roof.rotateX(0.2).translate(x + w / 2, y, z + d / 2);
    this.put(roof, colour);
    if (stripe && w > 0.8) {
      const count = Math.max(2, Math.round(w / 0.55));
      const sw = w / count;
      for (let i = 0; i < count; i += 2) {
        const band = new THREE.BoxGeometry(sw * 0.96, 0.076, d + 0.01);
        band.rotateX(0.2).translate(x + (i + 0.5) * sw, y, z + d / 2);
        this.put(band, stripe);
      }
    }
    this.box(x, y - d * 0.1 - lip, z + d - 0.05, w, lip, 0.08, colour);
  }

  /** Framed architectural wall panel (projecting billboard border + inner face). */
  billboardPanel(x: number, y: number, z: number, w: number, h: number, d: number, frameColour: string, faceColour: string) {
    this.box(x, y, z, w, h, d * 0.6, frameColour);
    const pad = Math.min(0.24, Math.min(w, h) * 0.09);
    this.box(x + pad, y + pad, z + d * 0.55, Math.max(0.2, w - pad * 2), Math.max(0.2, h - pad * 2), d * 0.45, faceColour);
  }

  /** Sloped corrugated/pagoda roof canopy on perimeter columns (2nd-floor terrace sheds / crowns). */
  trussRoof(x: number, y: number, z: number, w: number, h: number, d: number, roofColour: string, postColour = '#3c3e40') {
    for (const px of [x + 0.12, x + w * 0.5, x + w - 0.12]) {
      this.box(px - 0.05, y, z + d - 0.16, 0.1, h, 0.1, postColour);
    }
    const slope = new THREE.BoxGeometry(w + 0.25, 0.08, d + 0.35);
    slope.rotateX(0.14).translate(x + w / 2, y + h, z + d / 2);
    this.put(slope, roofColour);
  }

  /** Open terrace shelter with a ridge that runs back from the street. */
  gabledShelter(x: number, y: number, z: number, w: number, depth: number, rise: number, colour: string) {
    const eaves = y + 1.9;
    const halfWidth = w / 2;
    const slope = Math.atan2(rise, halfWidth);
    for (const offset of [0.13, w - 0.24]) {
      for (const postZ of [z + 0.15, z + depth - 0.25])
        this.box(x + offset, y, postZ, 0.11, 1.9, 0.11, '#5b5750');
    }
    this.box(x, eaves - 0.08, z + depth - 0.2, w, 0.09, 0.12, '#5b5750');
    for (const side of [-1, 1]) {
      this.put(
        new THREE.BoxGeometry(Math.hypot(halfWidth, rise) + 0.2, 0.11, depth + 0.25)
          .rotateZ(-side * slope)
          .translate(x + halfWidth + side * halfWidth / 2, eaves + rise / 2, z + depth / 2),
        colour,
      );
    }
  }

  /** Projecting vertical blade signboard perpendicular to the facade plane. */
  bladeSign(x: number, y: number, z: number, depth: number, h: number, skin: Skin, frame = '#2f2d2a') {
    this.box(x, y, z, 0.1, h, depth, frame);
    const plane = new THREE.PlaneGeometry(depth - 0.08, h - 0.08);
    const [u, t, r, b] = skin;
    plane.setAttribute('uv', new THREE.Float32BufferAttribute([u, t, r, t, u, b, r, b], 2));
    plane.rotateY(Math.PI / 2);
    this.put(plane.translate(x + 0.104, y + h / 2, z + depth / 2), '#ffffff', 'paint');
    const back = new THREE.PlaneGeometry(depth - 0.08, h - 0.08);
    back.setAttribute('uv', new THREE.Float32BufferAttribute([u, t, r, t, u, b, r, b], 2));
    back.rotateY(-Math.PI / 2);
    this.put(back.translate(x - 0.004, y + h / 2, z + depth / 2), '#ffffff', 'paint');
  }

  /** Bamboo/wooden construction scaffolding poles + cross-bars in front of an unfinished bay. */
  bambooScaffold(x: number, y: number, z: number, w: number, h: number, poles = 5, bars = 4, colour = '#9e8554') {
    for (let i = 0; i < poles; i++) {
      const px = x + ((w - 0.2) * i) / Math.max(1, poles - 1) + 0.1;
      this.cylinder(px, y, z, 0.045, h, colour, 6);
    }
    for (let j = 1; j <= bars; j++) {
      const by = y + (h * j) / (bars + 0.4);
      const bar = new THREE.CylinderGeometry(0.036, 0.036, w, 6).rotateZ(Math.PI / 2);
      this.put(bar.translate(x + w / 2, by, z + 0.05), '#8c7446');
    }
  }

  /** Stepped external stair flight climbing along the frontage or an exposed return wall. */
  extStairFlight(
    x: number,
    y0: number,
    z: number,
    w: number,
    runZ: number,
    h: number,
    steps = 10,
    colour = '#9b352e',
  ) {
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sx = x + t * w;
      const sy = y0 + t * h;
      this.box(sx - (w / steps) * 0.55, y0, z, (w / steps) * 1.08, Math.max(0.18, sy - y0), runZ, colour);
    }
    const len = Math.hypot(w, h);
    const ang = Math.atan2(h, w);
    const rail = new THREE.BoxGeometry(len, 0.05, 0.05);
    rail.rotateZ(ang).translate(x + w / 2, y0 + h / 2 + 0.85, z + runZ - 0.05);
    this.put(rail, colour);
  }

  /** Upright vertical pillar signboard displaying rotated banner artwork down a tall narrow column. */
  portraitSign(x: number, y: number, z: number, w: number, h: number, skin: Skin, frame = '#2f2d2a') {
    this.box(x, y, z, w, h, 0.1, frame);
    const [u, t, r, b] = skin;
    const plane = new THREE.PlaneGeometry(h - 0.08, w - 0.08);
    plane.setAttribute('uv', new THREE.Float32BufferAttribute([u, t, r, t, u, b, r, b], 2));
    plane.rotateZ(-Math.PI / 2);
    this.put(plane.translate(x + w / 2, y + h / 2, z + 0.105), '#ffffff', 'paint');
  }

  /** External helical steel staircase (central pole + radial fanned treads + outer vertical handrail posts). */
  spiralStair(
    cx: number,
    y0: number,
    cz: number,
    radius: number,
    totalH: number,
    turns = 0.85,
    steps = 14,
    colour = '#232629',
  ) {
    this.cylinder(cx, y0, cz, 0.075, totalH + 0.15, colour, 10);
    const sweep = turns * Math.PI * 2;
    const stepH = totalH / steps;
    const startAngle = -Math.PI * 0.65;
    let prevX = cx + Math.cos(startAngle) * radius;
    let prevZ = cz + Math.sin(startAngle) * radius;
    for (let i = 0; i < steps; i++) {
      const a = startAngle + (i / steps) * sweep;
      const y = y0 + (i + 0.5) * stepH;
      const tread = new THREE.BoxGeometry(radius, 0.045, 0.34);
      tread.rotateY(-a).translate(cx + Math.cos(a) * (radius * 0.5), y, cz + Math.sin(a) * (radius * 0.5));
      this.put(tread, colour);
      const px = cx + Math.cos(a) * (radius - 0.04);
      const pz = cz + Math.sin(a) * (radius - 0.04);
      this.cylinder(px, y, pz, 0.018, 0.88, '#383b3e', 6);
      if (i > 0) {
        const dx = px - prevX;
        const dz = pz - prevZ;
        const dist = Math.hypot(dx, dz) || 0.1;
        const slope = Math.atan2(stepH, dist);
        const rail = new THREE.BoxGeometry(Math.hypot(dist, stepH) + 0.03, 0.032, 0.032);
        rail.rotateZ(slope).rotateY(-Math.atan2(dz, dx)).translate((px + prevX) / 2, y + 0.86 - stepH / 2, (pz + prevZ) / 2);
        this.put(rail, '#3a3e42');
      }
      prevX = px;
      prevZ = pz;
    }
  }

  drain(x: number, y: number, z: number, h: number, colour = '#5b5e5b') {
    this.cylinder(x, y, z, 0.05, h, colour, 8);
  }

  steps(x: number, w: number, z: number, n: number, colour = '#9a9184') {
    for (let k = 1; k <= n; k++) {
      const depth = (n - k + 1) * 0.3;
      this.box(x, 0, z, w, 0.22 + k * 0.15, depth, k % 2 ? colour : '#a39b8e');
      this.floor(x, z, w, depth, 0.22 + k * 0.15);
    }
  }

  tank(x: number, y: number, z: number, colour = '#2a2a2b') {
    for (const [dx, dz] of [
      [-0.45, -0.45],
      [0.45, -0.45],
      [-0.45, 0.45],
      [0.45, 0.45],
    ] as const)
      this.box(x + dx - 0.04, y, z + dz - 0.04, 0.08, 0.55, 0.08, '#5a5a58');
    this.box(x - 0.6, y + 0.55, z - 0.6, 1.2, 0.06, 1.2, '#5a5a58');
    this.cylinder(x, y + 0.61, z, 0.55, 1.1, colour, 14);
    this.cylinder(x, y + 1.71, z, 0.18, 0.1, colour, 10);
  }
}

// ---------------------------------------------------------------- building specs

export type RoomKind = 'clothes' | 'goods' | 'salon' | 'lobby';
export interface Bay {
  w: number;
  kind: 'shutter' | 'glass' | 'door' | 'open' | 'blank' | 'recess';
  tint?: string;
  sign?: Skin;
  canopy?: string;
  canopyStripe?: string;
  canopyDrop?: number;
  steps?: number;
  room?: RoomKind;
}

export interface Win {
  x: number;
  w: number;
  h?: number;
  sill?: number;
  cols?: number;
  rows?: number;
  skin?: Skin;
  frame?: string;
  tint?: string;
  grille?: string;
}

export interface SignSpec {
  x: number;
  w: number;
  skin: Skin;
  y?: number; // above the storey's floor
  h?: number;
  z?: number;
  frame?: string;
}

export interface Storey {
  kind: 'balcony' | 'windows' | 'curtain' | 'blank' | 'frame';
  inset?: number;
  /** Occupied fraction of the frontage between its left and right returns. */
  span?: readonly [number, number];
  slab?: string;
  rail?: string;
  railKind?: RailKind;
  wins?: Win[];
  piers?: number[];
  pierColour?: string;
  signs?: SignSpec[];
  shade?: string;
  surround?: string;
  skin?: Skin;
}

export interface FaceSpec {
  dir: readonly [number, number];
  hint?: readonly [number, number];
  minDot?: number;
  width?: number; // design width; drawn to fit the mapped wall
  row?: string;
  recess?: number;
  drawGround?: boolean;
  /** Continuous stair across bays sharing a raised floor. */
  fullWidthSteps?: number;
  pier: string;
  pierW?: number;
  fascia?: string;
  plinth?: string;
  bays: Bay[];
  floors: Storey[];
  roofRail?: RailKind | 'none';
  roofRailColour?: string;
  roofSigns?: SignSpec[];
  extra?: (e: Elev, top: number) => void;
}

export interface LotSpec {
  id: string; // building id prefix
  name: string;
  clip?: readonly (readonly [number, number, number])[];
  ground: number;
  levels: number[];
  wall: string;
  sideWall?: string;
  /** Custom cladding sits on the full mapped shell, including stepped rear wings. */
  fullUpperShell?: boolean;
  /** Half planes that limit only the top floor of a stepped shell. */
  topFloorClip?: NonNullable<LotSpec['clip']>;
  plainReturns?: boolean;
  parapet?: number;
  faces: FaceSpec[];
  stair?: { x: number; d: number; w: number; depth: number; h?: number; colour?: string };
  tanks?: (readonly [number, number])[]; // face 0 local (x, depth behind wall)
  billboard?: { x: number; w: number; h: number; skin: Skin; depth?: number };
}

interface Room {
  e: Elev;
  x0: number;
  x1: number;
  z0: number;
  depth: number;
  floorY: number;
  kind: RoomKind;
}

const defaultInset: Record<Storey['kind'], number> = {
  balcony: 1.05,
  windows: 0.2,
  curtain: 0.3,
  blank: 0.15,
  frame: 1.4,
};

function groundFloor(e: Elev, f: FaceSpec, lot: Lot, g: number, wall: string, rooms: Room[]) {
  const recess = f.recess ?? 1.2,
    pw = f.pierW ?? 0.3,
    W = e.W;
  e.box(0, 0, -recess - 0.02, W, 0.22, recess - 0.06, f.plinth ?? '#a69f93');
  e.floor(0, -recess, W, recess, 0.22);
  if (f.fullWidthSteps) e.steps(0.04, W - 0.08, -recess, f.fullWidthSteps, '#45423f');
  const total = f.bays.reduce((s, b) => s + b.w, 0);
  const edges = [0];
  for (const b of f.bays) edges.push(edges.at(-1)! + (b.w * W) / total);
  const last = edges.length - 1;
  edges.forEach((ex, i) => {
    const px = i === 0 ? 0 : i === last ? W - pw : ex - pw / 2;
    e.box(px, 0.22, -recess, pw, g - 0.22, recess + 0.06, f.pier);
    e.solid(px, -recess, pw, recess + 0.06, 0, g);
  });
  e.box(0, g - 0.48, -recess, W, 0.48, recess + 0.08, f.fascia ?? f.pier);
  f.bays.forEach((bay, i) => {
    const x0 = edges[i]! + (i === 0 ? pw : pw / 2),
      x1 = edges[i + 1]! - (i + 1 === last ? pw : pw / 2);
    const w = x1 - x0,
      n = bay.steps ?? 0,
      floorY = 0.22 + n * 0.15,
      top = g - 0.55,
      h = top - floorY,
      z = -recess;
    if (n && !f.fullWidthSteps) e.steps(x0, w, z, n);
    switch (bay.kind) {
      case 'shutter':
        e.shutter(x0, floorY, z + 0.1, w, h, bay.tint ?? '#c9c6bb');
        break;
      case 'glass':
        e.box(x0, floorY, z + 0.02, w, 0.3, 0.14, bay.tint ?? '#5d5a54');
        e.glass(x0 + 0.04, floorY + 0.36, z + 0.12, w - 0.08, h - 0.42, Math.max(1, Math.round(w / 1.1)), 1, art.goods, bay.tint ?? '#5d5a54');
        break;
      case 'door':
        e.box(x0, floorY, z + 0.02, w, h, 0.06, '#2d2a27');
        e.glass(x0 + 0.08, top - 0.6, z + 0.1, w - 0.16, 0.45, 2);
        break;
      case 'blank':
        e.box(x0, 0.22, z + 0.02, w, top - 0.22, 0.1, wall);
        break;
      case 'recess':
        e.box(x0, floorY, z + 0.015, w, h, 0.08, bay.tint ?? '#373530');
        break;
      case 'open': {
        const depth = Math.min(6.5, lot.depthAt(e.face, ((x0 + x1) / 2) * e.scale) - recess - 0.6);
        if (depth < 2) {
          e.shutter(x0, floorY, z + 0.1, w, h, bay.tint ?? '#c9c6bb');
          break;
        }
        rooms.push({ e, x0, x1, z0: z, depth, floorY, kind: bay.room ?? 'goods' });
        // Rolled-up shutter box and aluminium jambs round the open shopfront.
        e.box(x0 - 0.02, top - 0.32, z + 0.02, w + 0.04, 0.34, 0.3, '#5d5c55');
        for (const jx of [x0, x1 - 0.06]) e.box(jx, floorY, z + 0.04, 0.06, h, 0.08, '#8d8e88');
        e.box(x0, floorY - 0.02, z, w, 0.03, 0.2, '#7d7a72');
        e.floor(x0, z - 0.1, w, 0.35, floorY);
        break;
      }
    }
    if (bay.sign) e.sign(x0 - 0.03, g - 0.56, 0.09, w + 0.06, 0.54, bay.sign);
    if (bay.canopy) {
      e.awning(
        x0 - 0.05,
        g - (bay.canopyDrop ?? 0.62),
        0.1,
        w + 0.1,
        1.25,
        bay.canopy,
        0.16,
        bay.canopyStripe,
      );
    }
  });
}

function storey(e: Elev, s: Storey, y: number, h: number, wall: string) {
  const W = e.W,
    inset = s.inset ?? defaultInset[s.kind],
    slab = s.slab ?? '#cdc6b6';
  const project = s.kind === 'balcony' ? 0.5 : s.kind === 'frame' ? 0.3 : 0.18;
  e.box(0, y, -inset, W, 0.22, inset + project, slab);
  e.box(0.02, y - 0.05, project - 0.06, W - 0.04, 0.05, 0.05, '#9c968a');
  if (s.kind === 'balcony' && s.rail)
    e.railing(0.06, y + 0.22, project - 0.07, W - 0.12, 0.95, s.rail, s.railKind ?? 'bars');
  if (s.kind === 'blank' || s.kind === 'windows') e.box(0, y + h - 0.12, -inset, W, 0.12, inset + 0.06, slab);
  for (const px of s.piers ?? [])
    e.box(px, y + 0.22, -inset, 0.28, h - 0.22, inset + project - 0.1, s.pierColour ?? wall);
  if (s.kind === 'curtain') {
    const skin = s.skin ?? art.blueGlass;
    e.skin(0.12, y + 0.24, -inset + 0.04, W - 0.24, h - 0.3, skin);
    for (let x = 0.12; x <= W - 0.1; x += (W - 0.24) / Math.max(1, Math.round((W - 0.24) / 1.25)))
      e.box(x - 0.03, y + 0.22, -inset + 0.04, 0.06, h - 0.26, 0.07, '#b7bcbf');
  }
  for (const w of s.wins ?? [])
    e.window(w.x, y + (w.sill ?? 0.9), -inset, w.w, w.h ?? Math.min(1.45, h - 1.3), {
      cols: w.cols,
      rows: w.rows,
      skin: w.skin,
      frame: w.frame,
      tint: w.tint,
      surround: s.surround,
      shade: s.shade,
      grille: w.grille,
    });
  for (const sg of s.signs ?? [])
    e.sign(sg.x, y + (sg.y ?? 0.35), sg.z ?? project + 0.02, sg.w, sg.h ?? 0.7, sg.skin, sg.frame);
}

function furnish(room: Room, g: number, wall: string) {
  const { e, x0, x1, z0, depth, floorY, kind } = room;
  const zb = z0 - depth,
    w = x1 - x0,
    ceiling = g - 0.3;
  e.box(x0, 0, zb, w, floorY, depth + 0.02, '#d9d0c1', 'inner');
  e.floor(x0, zb, w, depth, floorY);
  e.box(x0, g - 0.3, zb, w, 0.3, depth, wall);
  e.box(x0 + 0.03, ceiling - 0.04, zb, w - 0.06, 0.04, depth, '#f1ece2', 'inner');
  for (const sx of [x0, x1 - 0.05]) e.box(sx, floorY, zb, 0.05, ceiling - floorY, depth, '#ebe3d4', 'inner');
  e.skin(x0 + 0.06, floorY + 0.02, zb + 0.06, w - 0.12, ceiling - floorY - 0.06, art[kind], '#ffffff', 'innerPaint');
  // Light panel and a modest counter: placeholder fit-out, not surveyed.
  e.box(x0 + w / 2 - 0.55, ceiling - 0.07, zb + depth / 2 - 0.35, 1.1, 0.03, 0.7, '#fff7e0', 'glow');
  const cw = Math.min(1.6, w * 0.4);
  if (kind === 'salon') {
    for (let cx = x0 + 0.5; cx < x1 - 0.6; cx += 1.3) {
      e.box(cx, floorY, zb + 0.9, 0.55, 0.5, 0.55, '#5b2b3a', 'inner');
      e.solid(cx, zb + 0.9, 0.55, 0.55, floorY, floorY + 0.9);
    }
  } else {
    const cz = kind === 'lobby' ? zb + depth * 0.45 : zb + depth * 0.55;
    e.box(x1 - cw - 0.15, floorY, cz, cw, 0.95, 0.55, kind === 'lobby' ? '#6b4a33' : '#4b4a4c', 'inner');
    e.box(x1 - cw - 0.18, floorY + 0.95, cz - 0.02, cw + 0.06, 0.04, 0.6, '#cfc8ba', 'inner');
    e.solid(x1 - cw - 0.15, cz, cw, 0.55, floorY, floorY + 1);
  }
  if (kind === 'clothes')
    e.box(x0 + w * 0.3, floorY, zb + depth * 0.25, w * 0.3, 0.8, 0.9, '#8b6f55', 'inner');
  if (kind === 'clothes') e.solid(x0 + w * 0.3, zb + depth * 0.25, w * 0.3, 0.9, floorY, floorY + 0.8);
  e.zone(x0, zb, w, depth, `zone.${kind}`);
}

/** Remove a room's box from a ground-floor piece. */
function carve(poly: P[], r: Room): P[][] {
  const f = r.e.face,
    m0 = r.x0 * r.e.scale,
    m1 = r.x1 * r.e.scale;
  const back = clipPolygon(f.after(f.before(poly, m1), m0), f.out, f.a.dot(f.out) + r.z0 - r.depth);
  return [f.before(poly, m0), f.after(poly, m1), back].filter(
    (p) => p.length >= 3 && Math.abs(signedArea(p)) > 0.02,
  );
}

export function buildLot(spec: LotSpec, ring: Ring, B: Buckets, col: CollisionWorld | null) {
  const lot = new Lot(ring, spec.clip);
  const elevs = spec.faces.map((f) => new Elev(lot.face(f.dir, f.hint, f.minDot), B, col, f.width));
  const g = spec.ground,
    rooms: Room[] = [];
  elevs.forEach((e, i) => {
    const face = spec.faces[i]!;
    if (face.drawGround !== false) groundFloor(e, face, lot, g, spec.wall, rooms);
  });

  let pieces = [
    elevs.reduce((p, e, i) => {
      // A short return on a stepped footprint is not a cutting plane for the rear wing.
      if (spec.faces[i]!.drawGround === false || (spec.fullUpperShell && i > 0)) return p;
      return e.face.behind(p, spec.faces[i]!.recess ?? 1.2);
    }, lot.ring),
  ];
  for (const r of rooms) pieces = pieces.flatMap((p) => carve(p, r));
  for (const p of pieces) {
    B.extrude(p, 0, g, spec.wall);
    if (p.length >= 3) col?.addRing(flat(p), 0, g);
  }

  let y = g,
    top = lot.ring;
  spec.levels.forEach((h, i) => {
    top = spec.fullUpperShell
      ? lot.ring
      : elevs.reduce((p, e, k) => {
          const s = spec.faces[k]!.floors[i];
          const back = e.face.behind(p, s ? (s.inset ?? defaultInset[s.kind]) : 0.15);
          if (!s?.span) return back;
          return e.face.before(e.face.after(back, e.face.width * s.span[0]), e.face.width * s.span[1]);
        }, lot.ring);
    if (i === spec.levels.length - 1) {
      for (const [nx, nz, c] of spec.topFloorClip ?? []) top = clipPolygon(top, v(nx, nz), c);
    }
    B.extrude(top, y, y + h, spec.wall);
    if (top.length >= 3) col?.addRing(flat(top), y, y + h);
    elevs.forEach((e, k) => {
      const s = spec.faces[k]!.floors[i];
      if (!s) return;
      const front = s.span
        ? new Elev(new Face(e.face.at(e.face.width * s.span[0], 0), e.face.at(e.face.width * s.span[1], 0)), B, col)
        : e;
      storey(front, s, y, h, spec.wall);
    });
    y += h;
  });

  // Roof: slab lip, parapet or railing round the top, then stair room, tanks, signs.
  const roofY = y,
    parapet = spec.parapet ?? 1.0;
  top.forEach((a, i) => {
    const edge = new Face(a, top[(i + 1) % top.length]!);
    if (edge.width < 0.3) return;
    const p = new Elev(edge, B, null);
    const k = elevs.findIndex((e) => e.face.out.dot(edge.out) > 0.98);
    const f = k >= 0 ? spec.faces[k] : undefined;
    p.box(-0.05, roofY - 0.02, -0.18, edge.width + 0.1, 0.18, 0.3, '#c9c3b6');
    const kind = f?.roofRail ?? 'panel';
    const colour = f?.roofRailColour ?? spec.sideWall ?? spec.wall;
    if (kind !== 'none') p.railing(0, roofY + 0.16, -0.08, edge.width, parapet, colour, kind);
  });
  const front = elevs[0]!;
  if (spec.stair) {
    const s = spec.stair;
    front.box(s.x, roofY, -s.d - s.depth, s.w, s.h ?? 2.6, s.depth, s.colour ?? spec.wall);
    front.box(s.x - 0.2, roofY + (s.h ?? 2.6), -s.d - s.depth - 0.2, s.w + 0.4, 0.12, s.depth + 0.4, '#bdb6a8');
    front.box(s.x + 0.4, roofY, -s.d + 0.01, 0.9, 2.05, 0.05, '#5a4a3c');
  }
  for (const [tx, td] of spec.tanks ?? []) front.tank(tx, roofY, -td);
  if (spec.billboard) {
    const b = spec.billboard,
      bz = -(b.depth ?? 1.2);
    for (const lx of [b.x + 0.4, b.x + b.w / 2, b.x + b.w - 0.55]) front.box(lx, roofY, bz - 0.1, 0.14, 1.2 + b.h, 0.14, '#4a4744');
    front.box(b.x, roofY + 1.15, bz, b.w, b.h, 0.22, '#363533');
    front.skin(b.x + 0.12, roofY + 1.27, bz + 0.225, b.w - 0.24, b.h - 0.24, b.skin);
  }
  elevs.forEach((e, k) => {
    const f = spec.faces[k]!;
    for (const sg of f.roofSigns ?? []) e.sign(sg.x, roofY + (sg.y ?? 0.2), sg.z ?? 0.05, sg.w, sg.h ?? 0.9, sg.skin, sg.frame);
    f.extra?.(e, roofY);
  });

  // Exposed side and rear walls: floor bands and a downpipe.
  for (const edge of lot.edges()) {
    // Photo-clad landmarks must not get unsurveyed windows or pipework on their return walls.
    if (spec.fullUpperShell || spec.plainReturns || edge.width < 3 ||
        elevs.some((e) => e.face.out.dot(edge.out) > 0.98 && e.face.a.distanceTo(edge.a) < 0.5)) continue;
    const s = new Elev(edge, B, null);
    const seed = spec.id.charCodeAt(0) + spec.id.charCodeAt(3) + Math.round(edge.width);
    for (let k = 0, by = g; k <= spec.levels.length; by += spec.levels[k] ?? 0, k++) {
      s.box(0.15, by - 0.04, -0.01, edge.width - 0.3, 0.08, 0.06, spec.sideWall ?? '#b5ad9e');
      // Small side windows on the upper floors; on party walls the neighbour hides them.
      if (k === spec.levels.length || edge.width < 5) continue;
      for (let x = 1.4, i = 0; x < edge.width - 2.2; x += 3.7, i++)
        if ((seed + k * 5 + i * 3) % 4 !== 0)
          s.window(x, by + 1.0, 0, 0.9, 1.15, { cols: 2, frame: '#6b6a64', surround: '#d3ccbe' });
    }
    s.drain(edge.width - 0.35, 0.1, 0.06, roofY - 0.2);
  }
  for (const r of rooms) furnish(r, g, spec.wall);
  const doors = rooms.map((r) => ({
    kind: r.kind,
    at: r.e.world((r.x0 + r.x1) / 2, r.z0),
    inward: r.e.face.out.clone().negate(),
    depth: r.depth,
    floor: r.floorY,
  }));
  return { elevs, top: roofY, doors };
}

// ---------------------------------------------------------------- footway rows

export interface RowSpec {
  name: string;
  /** Kerb line beside the carriageway, as world points. */
  curb: (readonly [number, number])[];
  maxWidth?: number;
  finish?: 'dusty' | 'painted';
}

function rayToPolyline(p: P, dir: P, line: P[]) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!,
      b = line[i]!;
    const e = b.clone().sub(a);
    const den = dir.x * e.y - dir.y * e.x;
    if (Math.abs(den) < 1e-6) continue;
    const ap = a.clone().sub(p);
    const t = (ap.x * e.y - ap.y * e.x) / den;
    const u = (ap.x * dir.y - ap.y * dir.x) / den;
    if (t > 0 && u >= -0.05 && u <= 1.05) best = Math.min(best, t);
  }
  return best;
}

/** Continuous footway in front of a row of faces, out to the kerb line. */
export function rowPaving(
  row: RowSpec,
  faces: Face[],
  col: CollisionWorld | null,
  dips: { at: P; band: number }[] = [],
) {
  const curb = row.curb.map(([x, z]) => v(x, z));
  const axis =
    curb.length > 1 ? curb.at(-1)!.clone().sub(curb[0]!).normalize() : faces[0]!.dir.clone();
  const points: PavingPoint[] = [];
  const reach = (p: P, out: P) => {
    const t = rayToPolyline(p, out, curb);
    // A kerb traced in the survey wins over the default depth of an unmeasured apron.
    if (Number.isFinite(t) && t <= (row.maxWidth ?? 8)) return Math.max(0.2, t);
    return Math.min(row.maxWidth ?? 8, Number.isFinite(t) ? t : 3.2);
  };
  for (const f of faces) {
    let ends = [f.at(0, -0.07), f.at(f.width, -0.07)];
    if (ends[0]!.dot(axis) > ends[1]!.dot(axis)) ends = ends.reverse();
    const first = { wall: ends[0]!, curb: ends[0]!.clone().addScaledVector(f.out, reach(ends[0]!, f.out)) };
    const last = { wall: ends[1]!, curb: ends[1]!.clone().addScaledVector(f.out, reach(ends[1]!, f.out)) };
    const previous = points.at(-1);
    if (previous && previous.curb.distanceTo(first.curb) > 3.3)
      for (const t of [0.24, 0.76])
        points.push({
          wall: previous.wall.clone().lerp(first.wall, t),
          curb: previous.curb.clone().lerp(first.curb, t),
          dipped: true,
        });
    points.push(first, last);
  }
  // Drop the kerb to road level where a crossing lands on this footway: split the
  // chain at the ramp ends and dip every point across the crossing's width.
  for (const dip of dips) {
    const along = [0];
    for (let i = 1; i < points.length; i++)
      along.push(along[i - 1]! + points[i - 1]!.curb.distanceTo(points[i]!.curb));
    let best = { off: Infinity, s: 0 };
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!.curb,
        seg = points[i]!.curb.clone().sub(a);
      const len = seg.length();
      if (len < 1e-3) continue;
      const t = THREE.MathUtils.clamp(dip.at.clone().sub(a).dot(seg) / (len * len), 0, 1);
      const off = dip.at.distanceTo(a.clone().addScaledVector(seg, t));
      if (off < best.off) best = { off, s: along[i - 1]! + t * len };
    }
    if (best.off > 2.5) continue;
    const half = dip.band / 2;
    for (const target of [best.s - half - 1.2, best.s - half, best.s + half, best.s + half + 1.2]) {
      const i = along.findIndex((s0, k) => k > 0 && s0 >= target);
      if (i <= 0 || target <= 0) continue;
      const k = (target - along[i - 1]!) / Math.max(1e-6, along[i]! - along[i - 1]!);
      if (k < 0.02 || k > 0.98) continue;
      const a = points[i - 1]!,
        b = points[i]!;
      points.splice(i, 0, {
        wall: a.wall.clone().lerp(b.wall, k),
        curb: a.curb.clone().lerp(b.curb, k),
        dipped: Boolean(a.dipped && b.dipped),
      });
      along.splice(i, 0, target);
    }
    along.forEach((s0, i) => {
      if (Math.abs(s0 - best.s) <= half + 0.02) points[i]!.dipped = true;
    });
  }
  if (col) pavingFloors(points, col, row.finish);
  return pavingStrip(points, row.finish);
}

export interface DynamicSignSpec {
  key: string;
  text: string;
  bg: string;
  fg: string;
  border?: string;
  wide?: boolean;
  vertical?: boolean;
}

const SIGN_SLOT_START_Y = 512;
const SIGN_SLOT_END_Y = 896;
const SIGN_SLOT_H = 10;
const SIGN_ROWS = Math.floor((SIGN_SLOT_END_Y - SIGN_SLOT_START_Y) / SIGN_SLOT_H); // 38 rows x 8 half-quarter units (304 units)

/**
 * Deterministically allocate UV slots in the atlas (y = 512..896) for dynamic
 * sign boards driven by survey JSON. Works identically in Node tests and browser Canvas.
 */
export function allocateSignSkins(specs: readonly DynamicSignSpec[]): Map<string, Skin> {
  const out = new Map<string, Skin>();
  // Half-quarter units (128 px): short names such as "HBL" take one, ordinary boards two,
  // long or wide boards four; 8 units per row.
  let col = 0;
  let row = 0;
  for (const s of specs) {
    if (out.has(s.key)) continue;
    const len = [...s.text.trim()].length;
    const colsNeeded =
      s.wide || (!s.vertical && len > 18) ? 4 : !s.vertical && len > 0 && len <= 9 ? 1 : 2;
    if (col + colsNeeded > 8) {
      col = 0;
      row++;
    }
    if (row >= SIGN_ROWS) {
      out.set(s.key, art.boardBlue);
      continue;
    }
    const x = col * 128;
    const y = SIGN_SLOT_START_Y + row * SIGN_SLOT_H;
    const w = colsNeeded * 128;
    out.set(s.key, tile(x, y, w, SIGN_SLOT_H));
    col += colsNeeded;
  }
  return out;
}

function drawDynamicSign(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spec: DynamicSignSpec,
) {
  ctx.save();
  ctx.fillStyle = spec.bg;
  ctx.fillRect(x, y, w, h);
  if (spec.border) {
    ctx.strokeStyle = spec.border;
    ctx.lineWidth = Math.max(3, Math.round(h * 0.08));
    const inset = Math.max(2, Math.round(h * 0.06));
    ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
  }
  const text = spec.text.trim();
  if (text) {
    ctx.fillStyle = spec.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Wide 2-unit/4-unit atlas slots map onto ~6:1-9:1 signboards; widen glyph drawing proportionally so letters keep natural aspect.
    const aspectBoost = spec.vertical ? 1 : Math.min(2.4, Math.max(1, w / h / 8.5));
    let fontSize = Math.round(h * 0.72);
    const maxW = (w - Math.max(16, Math.round(h * 0.35))) / aspectBoost;
    const family = '"Noto Sans Devanagari", "Liberation Sans", sans-serif';
    while (fontSize > 14) {
      ctx.font = `700 ${fontSize}px ${family}`;
      if (ctx.measureText(text).width <= maxW) break;
      fontSize -= 2;
    }
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2 + 1);
    ctx.scale(aspectBoost, 1);
    ctx.fillText(text, 0, 0, maxW);
    ctx.restore();
  } else {
    // Unread / unlabelled board: subtle abstract horizontal emblem without inventing text.
    ctx.fillStyle = spec.fg;
    ctx.globalAlpha = 0.72;
    const r = Math.max(6, Math.round(h * 0.2));
    ctx.beginPath();
    ctx.arc(x + r * 2.2, y + h / 2, r, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 2; k++) {
      ctx.fillRect(x + r * 4, y + h * (0.28 + k * 0.3), w - r * 5.2 - k * (w * 0.14), Math.max(4, h * 0.12));
    }
  }
  ctx.restore();
}

export async function loadChowkRows(
  anisotropy: number,
  dynamicSigns: readonly DynamicSignSpec[] = [],
): Promise<THREE.Texture> {
  const map = await new THREE.TextureLoader().loadAsync(sheetUrl);
  if (typeof document !== 'undefined' && dynamicSigns.length > 0 && map.image) {
    const scale = 3;
    const canvas = document.createElement('canvas');
    canvas.width = 1024 * scale;
    canvas.height = 1024 * scale;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(map.image as CanvasImageSource, 0, 0, canvas.width, canvas.height);
      const skins = allocateSignSkins(dynamicSigns);
      for (const spec of dynamicSigns) {
        const uv = skins.get(spec.key);
        if (!uv) continue;
        const x = Math.round(uv[0] * 1024) - 2;
        const y = Math.round(uv[1] * 1024) - 2;
        const w = Math.round((uv[2] - uv[0]) * 1024) + 4;
        const h = Math.round((uv[3] - uv[1]) * 1024) + 4;
        if (y >= SIGN_SLOT_START_Y && y < SIGN_SLOT_END_Y) {
          drawDynamicSign(ctx, x * scale, y * scale, w * scale, h * scale, spec);
        }
      }
      map.dispose();
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.anisotropy = anisotropy;
      tex.needsUpdate = true;
      return tex;
    }
  }
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = anisotropy;
  return map;
}
