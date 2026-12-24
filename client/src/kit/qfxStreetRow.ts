import * as THREE from 'three';
import { lightRooms } from './nightGlass';
import { applyWeathering } from './weathering';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { plazaFootprint } from './centralPlaza';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord, Ring } from '../world/phase0';
import { footprintShape } from '../world/buildings';
import sheetUrl from './street-row.webp';

const v = (x: number, z: number) => new THREE.Vector2(x, z);
type GroundPoint = THREE.Vector2;
type Face = readonly [number, number, number, number];
const tile = (x: number, y: number, w: number, h: number): Face => [
  (x + 2) / 1024,
  (y + 2) / 1024,
  (x + w - 2) / 1024,
  (y + h - 2) / 1024,
];
const art = {
  ev: tile(0, 0, 512, 256),
  glass: tile(0, 256, 256, 256),
  shutter: tile(256, 256, 256, 256),
  blueGlass: tile(512, 256, 256, 256),
  hotel: tile(0, 512, 512, 64),
  fancy: tile(512, 512, 256, 64),
  cola: tile(768, 512, 256, 64),
  kids: tile(0, 576, 256, 64),
  books: tile(256, 576, 512, 64),
  greenBlack: tile(768, 576, 256, 64),
  greyBoard: tile(0, 640, 256, 64),
  azureBoard: tile(256, 640, 256, 64),
  creamRed: tile(512, 640, 256, 64),
  tealBoard: tile(768, 640, 256, 64),
  blueWhite: tile(0, 704, 256, 64),
  blueBoard: tile(256, 704, 256, 64),
  shop: tile(0, 768, 256, 256),
  display: tile(256, 768, 256, 256),
  fruit: tile(512, 768, 256, 256),
};

/** A measured frontage frame. x runs along the wall and positive z faces the highway. */
function frontage(ring: Ring, preferred: GroundPoint) {
  const points: GroundPoint[] = [];
  for (let i = 0; i < ring.length; i += 2) points.push(v(ring[i]!, ring[i + 1]!));
  const edges = points
    .map((a, i) => {
      const b = points[(i + 1) % points.length]!;
      const direction = b.clone().sub(a);
      const outward = v(-direction.y, direction.x).normalize();
      const score = outward.dot(preferred);
      // A road-facing edge wins over longer return walls on deep, narrow lots.
      return {
        a,
        b,
        outward,
        score: score > 0.66 ? (a.dot(preferred) + b.dot(preferred)) / 2 : -Infinity,
      };
    })
    .sort((a, b) => b.score - a.score);
  const { a, b, outward } = edges[0]!;
  const right = b.clone().sub(a).normalize();
  return {
    a,
    b,
    outward,
    width: a.distanceTo(b),
    ring: points.map((p) => {
      const delta = p.clone().sub(a);
      return v(delta.dot(right), delta.dot(outward));
    }),
  };
}

class Storefront {
  readonly masonry: THREE.BufferGeometry[] = [];
  readonly paint: THREE.BufferGeometry[] = [];
  readonly width: number;
  private readonly scale: number;
  private readonly matrix: THREE.Matrix4;

  constructor(front: ReturnType<typeof frontage>, designWidth = front.width) {
    this.width = designWidth;
    this.scale = front.width / designWidth;
    const d = front.b.clone().sub(front.a);
    this.matrix = new THREE.Matrix4()
      .makeRotationY(-Math.atan2(d.y, d.x))
      .scale(new THREE.Vector3(this.scale, 1, 1))
      .setPosition(front.a.x, 0, front.a.y);
  }

  piece(geo: THREE.BufferGeometry, colour: string, painted = false) {
    if (geo.index) {
      const unindexed = geo.toNonIndexed();
      geo.dispose();
      geo = unindexed;
    }
    if (!painted) geo.deleteAttribute('uv');
    geo.applyMatrix4(this.matrix);
    const tint = new THREE.Color(colour);
    const rgb = new Float32Array(geo.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    (painted ? this.paint : this.masonry).push(geo);
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: string) {
    this.piece(new THREE.BoxGeometry(w, h, d).translate(x + w / 2, y + h / 2, z + d / 2), colour);
  }

  face(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    [u, t, r, b]: Face,
    tint = '#ffffff',
  ) {
    const plane = new THREE.PlaneGeometry(w, h);
    plane.setAttribute('uv', new THREE.Float32BufferAttribute([u, t, r, t, u, b, r, b], 2));
    this.piece(plane.translate(x + w / 2, y + h / 2, z), tint, true);
  }

  // Keep the mass on the mapped lot; clip away the front for real shop and balcony recesses.
  mass(points: GroundPoint[], inset: number, y: number, h: number, colour: string) {
    const clipped: GroundPoint[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!,
        b = points[(i + 1) % points.length]!;
      if (a.y <= -inset) clipped.push(a);
      if (a.y <= -inset !== b.y <= -inset)
        clipped.push(a.clone().lerp(b, (-inset - a.y) / (b.y - a.y)));
    }
    if (clipped.length < 3) return;
    const ring = clipped.flatMap((p) => [p.x / this.scale, p.y]);
    const shape = footprintShape([ring]);
    this.piece(
      new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false })
        .rotateX(-Math.PI / 2)
        .translate(0, y, 0),
      colour,
    );
  }

  slab(y: number, z: number, depth: number, colour: string, h = 0.25) {
    this.box(0, y, z, this.width, h, depth, colour);
    this.box(0.025, y + h - 0.048, z + depth, this.width - 0.05, 0.048, 0.032, '#b8b3a6');
  }

  sign(x: number, y: number, z: number, w: number, h: number, skin: Face, colour = '#383631') {
    this.box(x, y, z, w, h, 0.1, colour);
    this.face(x + 0.025, y + 0.023, z + 0.103, w - 0.05, h - 0.046, skin);
  }

  glass(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    cols: number,
    skin = art.glass,
    frame = '#aaa99e',
    rows = 1,
  ) {
    const trim = 0.065;
    this.box(x - trim, y - trim, z - 0.09, w + trim * 2, h + trim * 2, 0.08, frame);
    this.face(x, y, z, w, h, skin);
    for (let i = 1; i < cols; i++)
      this.box(x + (w * i) / cols - trim / 2, y, z + 0.004, trim, h, 0.067, frame);
    for (let i = 1; i < rows; i++)
      this.box(x, y + (h * i) / rows - trim / 2, z + 0.007, w, trim, 0.061, frame);
    this.box(x - 0.12, y - 0.068, z + 0.006, w + 0.24, 0.068, 0.15, frame);
  }

  archedWindow(x: number, y: number, w: number, h: number) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(w, 0);
    shape.lineTo(w, h * 0.72);
    shape.quadraticCurveTo(w, h, w / 2, h);
    shape.quadraticCurveTo(0, h, 0, h * 0.72);
    shape.closePath();
    this.piece(
      new THREE.ExtrudeGeometry(shape, { depth: 0.09, bevelEnabled: false }).translate(x, y, -0.98),
      '#665649',
    );
    const glass = new THREE.ShapeGeometry(shape);
    const position = glass.getAttribute('position');
    const uv = glass.getAttribute('uv');
    const [left, top, right, bottom] = art.glass;
    for (let i = 0; i < uv.count; i++)
      uv.setXY(
        i,
        left + ((right - left) * position.getX(i)) / w,
        bottom + ((top - bottom) * position.getY(i)) / h,
      );
    this.piece(
      glass.scale(0.93, 0.9, 1).translate(x + w * 0.035, y + h * 0.043, -0.886),
      '#7a736b',
      true,
    );
    for (const mullion of [0.26, 0.5, 0.74])
      this.box(x + w * mullion, y + 0.07, -0.88, 0.048, h * 0.83, 0.058, '#72665a');
    this.box(x - 0.08, y - 0.08, -0.96, w + 0.16, 0.078, 0.22, '#9b8b77');
  }

  shutter(x: number, y: number, z: number, w: number, h: number, tint: string) {
    this.box(x - 0.04, y, z - 0.08, w + 0.08, h + 0.07, 0.071, '#504e47');
    this.face(x, y, z, w, h, art.shutter, tint);
    this.box(x, y + h - 0.07, z + 0.014, w, 0.12, 0.12, '#5c5b54');
    this.box(x + w * 0.48, y + 0.26, z + 0.017, w * 0.09, 0.046, 0.055, '#a4a49a');
    for (const jamb of [x - 0.035, x + w]) this.box(jamb, y, z, 0.035, h, 0.055, '#918a7d');
  }

  columns(xs: readonly number[], y: number, h: number, depth: number, w: number, colour: string) {
    for (const x of xs) this.box(x, y, -depth, w, h, depth + 0.04, colour);
  }

  railing(x: number, y: number, z: number, w: number, h: number, colour: string, vertical = true) {
    for (const level of [y + 0.14, y + h]) this.box(x, level, z, w, 0.044, 0.044, colour);
    const count = Math.ceil(w / (vertical ? 0.22 : 1.45));
    for (let i = 0; i <= count; i++)
      this.box(x + ((w - 0.042) * i) / count, y, z, 0.042, h, 0.042, colour);
    if (!vertical) this.box(x, y + h * 0.56, z, w, 0.035, 0.035, colour);
  }

  steps(x: number, w: number, z: number, count: number) {
    for (let i = 0; i < count; i++)
      this.box(x, 0.18, z - 1.36, w, (i + 1) * 0.14, 1.36 + (count - i) * 0.27, '#8b8579');
  }

  awning(x: number, y: number, z: number, w: number, d: number, colour: string, lip = 0.17) {
    const roof = new THREE.BoxGeometry(w, 0.08, d);
    roof.rotateX(0.2).translate(x + w / 2, y, z + d / 2);
    this.piece(roof, colour);
    this.box(x, y - d * 0.1 - lip, z + d - 0.055, w, lip, 0.095, colour);
    for (const edge of [x + 0.1, x + w - 0.14])
      this.box(edge, y - d * 0.13 - 0.15, z, 0.04, 0.04, d, '#504a43');
  }

  drain(x: number, y: number, z: number, height: number, colour = '#555956') {
    const pipe = new THREE.CylinderGeometry(0.054, 0.054, height, 8);
    this.piece(pipe.translate(x, y + height / 2, z), colour);
  }
}

function kidsHouse(e: Storefront, ring: GroundPoint[]) {
  const orange = '#bc774b',
    trim = '#ce8c5b',
    columns = '#8b564a';
  e.mass(ring, 1.05, 0, 8.65, orange);
  e.mass(ring, 1.52, 8.65, 3.9, '#ae9e84');
  e.columns([0, 3.14, 5.66, 8.82, 11.54, 13.68], 0.21, 4.25, 1.08, 0.32, columns);
  e.shutter(0.32, 0.23, -0.9, 2.82, 2.79, '#7899c6');
  e.glass(3.48, 0.36, -0.88, 2.1, 2.61, 2, art.shop, '#585951');
  e.shutter(6.0, 0.23, -0.86, 2.72, 2.75, '#e5af65');
  e.glass(9.15, 0.34, -0.87, 2.35, 2.62, 2, art.display, '#6a6356');
  e.shutter(11.87, 0.23, -0.83, 1.8, 2.76, '#bbc0be');
  e.sign(0.33, 3.02, -0.37, 5.32, 0.55, art.cola, '#813f38');
  e.sign(5.91, 3.13, -0.28, 3.02, 0.68, art.kids, '#8d453b');
  e.sign(8.94, 3.13, -0.28, 4.67, 0.68, art.books, '#38535a');
  e.awning(0.38, 2.99, -0.58, 5.11, 1.03, '#784c41');
  e.awning(8.98, 3.03, -0.49, 2.6, 0.93, '#8b5d51');
  e.steps(8.93, 2.65, -0.42, 2);
  e.slab(4.13, -1.07, 1.51, '#ad6e44', 0.34);
  e.box(0, 4.47, -1.07, 14, 0.5, 1.43, orange);
  e.box(0, 4.97, -1.07, 1.57, 2.26, 1.4, orange);
  e.box(3.42, 4.97, -1.07, 0.99, 2.26, 1.4, orange);
  e.box(1.57, 4.97, -1.07, 1.85, 0.16, 1.4, orange);
  e.box(1.57, 6.58, -1.07, 1.85, 0.65, 1.4, orange);
  e.box(13.41, 4.97, -1.07, 0.59, 2.26, 1.4, orange);
  e.glass(1.65, 5.19, 0.354, 1.69, 1.3, 4, art.glass, '#c4c2af', 2);
  e.glass(4.42, 5.04, -0.19, 8.93, 1.82, 8, art.blueGlass, '#a8b0ac', 2);
  for (let x = 4.5; x < 12.8; x += 1.12)
    e.face(x, 5.09, -0.183, 0.89, 0.74, art.display, '#b6c4c8');
  e.box(4.34, 6.89, -1.07, 9.16, 0.36, 1.43, orange);
  e.sign(4.54, 7.0, 0.376, 3.34, 0.55, art.kids, '#bd744b');
  e.sign(7.92, 7.0, 0.376, 5.43, 0.55, art.books, '#335964');
  e.slab(7.57, -1.08, 1.48, trim, 0.32);
  // The billboard is a framed assembly on steel legs with a roof visible behind it.
  for (const x of [1.09, 6.64, 12.77]) e.box(x, 7.88, -0.49, 0.14, 5.35, 0.29, '#504c47');
  e.box(0.8, 8.16, -0.21, 12.35, 4.65, 0.29, '#373735');
  e.face(1.0, 8.35, 0.088, 11.95, 4.27, art.ev);
  for (const x of [1.25, 6.7, 12.55]) {
    e.box(x, 8.04, 0.04, 0.07, 0.13, 0.41, '#51504b');
    e.box(x - 0.12, 8.18, 0.38, 0.31, 0.14, 0.14, '#58544e');
  }
  e.box(0.35, 12.5, -4.52, 11.13, 0.14, 3.4, '#65514b');
  e.awning(0.18, 12.95, -4.63, 11.65, 3.7, '#874c43', 0.12);
  e.drain(0.36, 0.22, -0.02, 3.78, '#5d534c');
}

function swagat(e: Storefront, ring: GroundPoint[]) {
  const peach = '#c59b7e',
    beam = '#dbc1a8',
    dark = '#97785f';
  e.mass(ring, 1.41, 0, 11.34, '#bf9e83');
  e.columns([0, 3.54, 5.98, 9.98], 0.2, 3.27, 1.41, 0.32, dark);
  e.shutter(0.35, 0.24, -1.26, 3.16, 2.52, '#709dcc');
  e.sign(0.36, 2.79, -0.7, 3.26, 0.51, art.fancy);
  e.box(3.87, 0.22, -1.34, 2.08, 2.65, 0.066, '#312f2c');
  e.steps(3.91, 2.02, -0.92, 3);
  e.glass(6.34, 0.53, -1.27, 3.57, 2.2, 3, art.shop, '#7a776f');
  e.sign(6.32, 2.8, -0.97, 3.61, 0.44, art.greyBoard);
  e.slab(3.26, -1.42, 1.98, beam, 0.32);
  for (const level of [3.58, 6.25, 8.97]) {
    e.columns([0.08, 3.83, 6.79, 9.97], level, 2.66, 1.39, 0.23, peach);
    e.glass(0.51, level + 0.87, -1.33, 2.13, 1.07, 2, art.glass, '#bdc2b5', 2);
    e.glass(7.18, level + 0.87, -1.33, 2.17, 1.07, 2, art.blueGlass, '#bdbab0', 2);
    e.box(4.1, level + 0.09, -1.34, 2.6, 1.97, 0.07, '#63574c');
    if (level === 3.58) {
      e.railing(0.13, level + 0.09, 0.51, 9.97, 0.93, '#625b54', false);
      e.box(0.13, level, 0.5, 9.98, 0.26, 0.11, peach);
    } else {
      e.box(0.13, level, 0.5, 3.57, 0.51, 0.17, peach);
      e.railing(0.15, level + 0.52, 0.51, 3.51, 0.51, '#a79887');
      e.box(3.7, level, 0.5, 6.41, 0.92, 0.18, peach);
      e.box(3.7, level + 0.9, 0.49, 6.41, 0.067, 0.21, beam);
    }
    if (level < 8.97) e.slab(level + 2.42, -1.4, 1.99, beam, 0.25);
  }
  e.box(0.01, 8.97, -1.39, 3.62, 2.38, 1.92, peach);
  for (const x of [0.23, 1.62]) e.box(x, 10.96, 0.54, 1.09, 0.16, 0.054, '#64584e');
  e.slab(11.33, -1.42, 2.0, '#786659', 0.19);
  e.sign(4.15, 9.24, 0.67, 4.48, 0.7, art.hotel, '#282520');
  e.drain(6.83, 0.34, 0.5, 8.57, '#766657');
}

type ShopBay = {
  start: number;
  end: number;
  infill: 'metal' | 'glass' | 'display' | 'fruit' | 'entrance';
  colour?: string;
  board?: Face;
  canopy?: string;
  steps?: number;
};
function shopBays(e: Storefront, bays: ShopBay[], wall: string, level = 3.5) {
  const depth = 1.02;
  e.columns([0, ...bays.map(({ end }) => end)], 0.19, level - 0.19, depth, 0.17, wall);
  for (const bay of bays) {
    const x = bay.start + 0.19,
      w = bay.end - x - 0.055;
    const y = 0.2 + (bay.steps ?? 0) * 0.14;
    const h = level - y - 0.65;
    if (bay.infill === 'metal') e.shutter(x, y, -0.85, w, h, bay.colour ?? '#d7d2be');
    else if (bay.infill === 'entrance') e.box(x, y, -0.99, w, h, 0.06, '#302c28');
    else
      e.glass(
        x,
        y,
        -0.83,
        w,
        h,
        bay.infill === 'glass' ? 3 : 2,
        art[bay.infill],
        bay.colour ?? '#66675f',
        1,
      );
    if (bay.steps) e.steps(x, w, -0.61, bay.steps);
    if (bay.board) e.sign(x - 0.018, level - 0.63, -0.04, w + 0.035, 0.49, bay.board);
    if (bay.canopy) e.awning(x, level - 0.7, -0.25, w, 1.4, bay.canopy);
  }
}

// Nearest QFX: recessed roller shutters behind two narrow concrete galleries.
// The blue sheet-metal room is behind the top rail, before the next frontage begins.
function arcade(e: Storefront, ring: GroundPoint[]) {
  const wall = '#aaa597',
    cream = '#d6d1bd';
  e.mass(ring, 1.08, 0, 10.22, wall);
  e.mass(ring, 1.7, 10.22, 2.15, '#385e79');
  shopBays(
    e,
    [
      { start: 0, end: 2.18, infill: 'glass', board: art.greenBlack, canopy: '#454741', steps: 2 },
      { start: 2.18, end: 4.32, infill: 'metal', board: art.greyBoard, steps: 1 },
    ],
    '#77776a',
  );
  for (const y of [3.5, 6.75]) {
    e.slab(y, -1.1, 1.84, cream, 0.33);
    e.columns([0.12, 2.36, 4.28], y + 0.33, 2.9, 1.1, 0.17, y === 3.5 ? '#637f6d' : cream);
    for (const x of [0.37, 2.63]) e.shutter(x, y + 0.42, -0.96, 1.43, 2.08, '#bfbeb5');
    e.railing(0.11, y + 0.36, 0.55, 4.23, 0.75, '#645f58', false);
  }
  e.slab(9.76, -1.1, 1.94, cream, 0.39);
  e.railing(0.1, 10.15, 0.7, 4.24, 0.9, '#737469', false);
  e.box(0.1, 10.15, 0.55, 1.81, 0.43, 0.17, cream);
  e.box(0.12, 10.24, -1.6, 4.12, 2.02, 0.22, '#446983');
  for (let x = 0.32; x < 4.25; x += 0.26) e.box(x, 10.24, -1.374, 0.012, 1.98, 0.014, '#5a7e94');
  e.glass(2.65, 10.68, -1.35, 0.65, 0.88, 2, art.glass, '#969b92');
  e.awning(0.02, 12.3, -2.13, 4.42, 1.42, '#667175', 0.12);
  e.drain(4.32, 0.2, 0.44, 9.56);
}

// Blue trim wraps three open ledges. Set-back upper wall is largely blank on its lane side.
function blueBlock(e: Storefront, ring: GroundPoint[]) {
  const wall = '#a09c8e',
    edge = '#a2afb2',
    trim = '#678ca6';
  e.mass(ring, 1.07, 0, 12.73, wall);
  e.mass(ring, 1.68, 12.73, 1.7, '#b5ada0');
  shopBays(
    e,
    [
      { start: 0, end: 3.24, infill: 'display', board: art.blueBoard, canopy: '#4b6268', steps: 1 },
      { start: 3.24, end: 5.22, infill: 'entrance', steps: 3 },
      {
        start: 5.22,
        end: 10.98,
        infill: 'metal',
        colour: '#88aec4',
        board: art.blueWhite,
        steps: 2,
      },
    ],
    '#7e7f72',
    3.66,
  );
  for (const y of [3.66, 6.77, 9.87, 12.63]) {
    e.slab(y, -1.1, 1.94, edge, 0.28);
    e.box(0, y + 0.06, 0.876, e.width, 0.27, 0.105, trim);
  }
  for (const y of [3.94, 7.05, 10.15]) {
    e.columns([0.15, 3.65, 7.48, 10.87], y, 2.67, 1.1, 0.22, '#b9b9ac');
    e.glass(0.45, y + 0.34, -0.96, 2.94, 1.83, 3, art.glass);
    e.glass(3.93, y + 0.34, -0.96, 3.31, 1.83, 3, art.glass);
    e.glass(7.73, y + 0.34, -0.96, 2.82, 1.83, 2, art.blueGlass);
    e.railing(0.16, y + 0.04, 0.69, 10.79, 0.72, '#647f8c');
  }
  e.sign(0.14, 6.57, 0.96, 7.42, 0.67, art.blueWhite, '#bfc8c3');
  e.sign(7.62, 6.57, 0.96, 3.29, 0.67, art.azureBoard, '#4b7590');
  e.railing(0.12, 12.92, 0.71, 10.8, 0.86, '#688b9c');
  e.drain(0.32, 0.25, 0.44, 12.4);
}

function creamCorner(e: Storefront, ring: GroundPoint[]) {
  const pale = '#c7bb9e',
    red = '#8e5a50';
  e.mass(ring, 1.14, 0, 10.65, pale);
  shopBays(
    e,
    [
      { start: 0, end: 2.12, infill: 'fruit', board: art.greyBoard, canopy: '#c6a13a' },
      { start: 2.12, end: 6.16, infill: 'metal', colour: '#a2aaa0', board: art.creamRed, steps: 2 },
      { start: 6.16, end: 9.22, infill: 'glass', board: art.creamRed, steps: 2 },
      {
        start: 9.22,
        end: 12.66,
        infill: 'metal',
        colour: '#8eaaab',
        board: art.creamRed,
        steps: 2,
      },
    ],
    '#71969b',
    3.55,
  );
  for (const y of [3.55, 6.66, 9.9]) e.slab(y, -1.15, 1.81, red, 0.3);
  e.columns([0.15, 3.61, 7.31, 12.27], 3.85, 6.05, 1.17, 0.22, pale);
  for (const [x, w] of [
    [0.43, 2.92],
    [3.91, 3.16],
    [7.75, 3.98],
  ] as const) {
    e.glass(x, 4.31, -1.01, w, 1.75, 2, art.glass, '#8b7f6d');
    if (x > 3) e.archedWindow(x + w * 0.14, 7.26, w * 0.72, 1.92);
    else e.box(x + 0.24, 7.11, -1.04, w - 0.48, 2.01, 0.09, '#6b6558');
    e.box(x - 0.14, 9.1, -1.13, w + 0.28, 0.37, 0.7, pale);
  }
  e.sign(0.37, 4.26, 0.64, 3.18, 1.87, art.blueWhite);
  e.sign(7.66, 4.28, 0.64, 4.25, 1.7, art.greyBoard);
  for (const y of [3.89, 6.97]) e.railing(0.12, y, 0.52, 12.46, 0.76, '#a19f88');
  e.sign(0.04, 10.08, 0.64, 12.51, 0.49, art.tealBoard);
  e.columns([0.18, 6.14, 12.2], 10.2, 1.45, 1.1, 0.11, '#6b6555');
  e.awning(-0.04, 11.79, -2.55, 12.94, 3.52, '#5b4f43', 0.14);
}

function eastArcade(e: Storefront, ring: GroundPoint[]) {
  const columns = '#b2a99c';
  e.mass(ring, 1.07, 0, 9.61, '#b1a28b');
  shopBays(
    e,
    [
      { start: 0, end: 3.3, infill: 'entrance', board: art.greenBlack, steps: 2 },
      {
        start: 3.3,
        end: 7.06,
        infill: 'display',
        board: art.blueBoard,
        canopy: '#516c75',
        steps: 1,
      },
      {
        start: 7.06,
        end: 12.97,
        infill: 'metal',
        colour: '#84969f',
        board: art.blueWhite,
        steps: 2,
      },
    ],
    '#737c7b',
    3.67,
  );
  for (const y of [3.67, 6.35, 9.28]) e.slab(y, -1.08, 1.63, '#8d7e6d', 0.3);
  for (const y of [4.01, 6.72]) {
    e.columns([0.12, 3.53, 8.34, 12.7], y, 2.48, 1.09, 0.25, columns);
    e.glass(0.5, y + 0.27, -0.96, 2.82, 1.82, 2);
    e.glass(3.9, y + 0.26, -0.96, 4.11, 1.94, 3);
    e.glass(8.73, y + 0.24, -0.96, 3.67, 1.9, 2);
    e.railing(0.1, y, 0.47, 12.64, 0.72, '#777361', false);
  }
  e.sign(0.3, 6.5, 0.55, 5.7, 1.08, art.greyBoard);
  e.sign(6.12, 6.5, 0.55, 3.7, 1.08, art.azureBoard);
  e.sign(9.97, 6.5, 0.55, 2.77, 1.08, art.creamRed);
  e.sign(0.09, 9.43, 0.56, 12.57, 0.68, art.blueWhite);
  e.columns([0.25, 6.49, 12.63], 9.55, 1.55, 1.09, 0.14, '#776c56');
  e.awning(0, 11.36, -2.19, 13.0, 3.12, '#564f4a');
}

function eastBlueWing(e: Storefront, ring: GroundPoint[]) {
  e.mass(ring, 1.05, 0, 8.34, '#9f9c8e');
  e.mass(ring, 1.57, 8.34, 1.46, '#9d9d8d');
  shopBays(
    e,
    [
      { start: 0, end: 4.19, infill: 'metal', colour: '#8caebb', board: art.blueBoard, steps: 2 },
      { start: 4.19, end: 8.25, infill: 'entrance', board: art.greyBoard, steps: 3 },
      {
        start: 8.25,
        end: 14.61,
        infill: 'glass',
        board: art.blueWhite,
        canopy: '#3a555a',
        steps: 1,
      },
      {
        start: 14.61,
        end: 24.2,
        infill: 'metal',
        colour: '#b5ad9a',
        board: art.tealBoard,
        steps: 1,
      },
    ],
    '#688083',
    3.55,
  );
  e.slab(3.55, -1.06, 1.78, '#858477');
  e.slab(8.04, -1.06, 1.72, '#969685', 0.31);
  e.columns([0.2, 8.33, 14.3, 23.91], 3.8, 4.22, 1.05, 0.2, '#9f9e8d');
  for (const [x, w] of [
    [0.48, 7.54],
    [8.62, 5.41],
    [14.64, 9.04],
  ] as const)
    e.glass(x, 3.95, -0.94, w, 3.53, Math.ceil(w / 1.45), art.blueGlass, '#577079', 2);
  e.box(14.6, 7.52, -1.04, 9.37, 0.52, 0.82, '#969782');
  e.railing(0.12, 8.36, 0.37, 23.95, 0.66, '#716f60', false);
  e.awning(0.07, 9.88, -2.05, 24.16, 2.88, '#47606c');
}

type ShopDesign = {
  width: number;
  height: number;
  wall: string;
  draw: (e: Storefront, ring: GroundPoint[]) => void;
};
// Eastern IDs are front pieces matched by bearing, roof line and the two lanes visible
// in front_main_10 / front_near_10 and east_left_04. No tenant names are used as map keys.
const designs: Record<string, ShopDesign> = {
  kids_house: { width: 14, height: 13.06, wall: '#b77549', draw: kidsHouse },
  hotel_swagat: { width: 10.3, height: 11.52, wall: '#bd9b83', draw: swagat },
  '6725a242-aa5b-4389-acfa-2ff79dd72a9a': {
    width: 4.5,
    height: 12.42,
    wall: '#a7a397',
    draw: arcade,
  },
  '3a654380-3534-4f66-a641-3745623befc8': {
    width: 11.2,
    height: 14.43,
    wall: '#a19d91',
    draw: blueBlock,
  },
  'bd62db54-f2b9-4a02-9657-2aa31446926d': {
    width: 12.9,
    height: 11.92,
    wall: '#c5b796',
    draw: creamCorner,
  },
  '1c1b760d-4195-44dc-8c9d-527f4bcb930c': {
    width: 13.1,
    height: 11.48,
    wall: '#ae9d87',
    draw: eastArcade,
  },
  '13f804a0-8705-417f-a6ec-4e0ee01c1818': {
    width: 24.4,
    height: 10,
    wall: '#a29e8e',
    draw: eastBlueWing,
  },
};
const blueReturnId = 'b0b366a1-0dfe-4d28-8719-a57e5466739a';

function returns(
  ring: Ring,
  front: ReturnType<typeof frontage>,
  design: ShopDesign,
  corner: boolean,
) {
  const pieces: Storefront[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const next = (i + 2) % ring.length;
    const a = v(ring[i]!, ring[i + 1]!),
      b = v(ring[next]!, ring[next + 1]!);
    if (a.equals(front.a) || a.distanceTo(b) < 2) continue;
    const length = a.distanceTo(b);
    const side = new Storefront({ ...front, a, b, width: length });
    // Downpipes and floor joints on the exposed party walls. Return the outer pier
    // around the setback so the window and slab ends sit against masonry.
    if (corner || !b.equals(front.a) || length > 12) {
      side.drain(length - 0.29, 0.21, 0.052, Math.min(design.height - 0.55, 9.65));
      for (const y of [3.52, 6.67])
        side.box(0.13, y, -0.028, length - 0.26, 0.068, 0.074, design.wall);
    }
    if (b.equals(front.a) || a.equals(front.b)) {
      const x = b.equals(front.a) ? length - 1.38 : 0;
      side.box(
        x,
        0.19,
        -0.19,
        1.38,
        Math.min(design.height - 0.8, corner ? 7.57 : 9.75),
        0.2,
        design.wall,
      );
    }
    if (corner && b.equals(front.a)) {
      side.box(length - 3.9, 0.22, -0.045, 3.67, 3.02, 0.096, '#8e5747');
      side.shutter(length - 3.65, 0.27, 0.064, 3.08, 2.72, '#93a9c7');
      side.awning(length - 4, 3.36, -0.05, 3.83, 0.83, '#795a45');
      side.glass(length - 3.43, 5.01, 0.063, 1.87, 1.26, 3, art.blueGlass, '#bcbbab');
      side.box(length - 5.66, 8.22, -0.06, 5.21, 4.45, 0.17, '#3c3933');
      side.face(length - 5.53, 8.43, 0.114, 4.95, 4.03, art.ev);
    }
    pieces.push(side);
  }
  return pieces;
}

export type PavingPoint = { wall: GroundPoint; curb: GroundPoint; dipped?: boolean };
type PavingFinish = 'dusty' | 'painted';

function pavingHeight(p: PavingPoint, finish?: PavingFinish) {
  if (finish === 'dusty') return p.dipped ? 0.061 : 0.093;
  return p.dipped ? 0.094 : 0.215;
}

/** Walkable floor quads matching pavingStrip's surface heights. */
export function pavingFloors(points: PavingPoint[], collider: CollisionWorld, finish?: PavingFinish) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const y = (pavingHeight(a, finish) + pavingHeight(b, finish)) / 2 + 0.022;
    collider.addFloor(
      [a.wall.x, a.wall.y, b.wall.x, b.wall.y, b.curb.x, b.curb.y, a.curb.x, a.curb.y],
      y,
    );
  }
}

export function pavingStrip(points: PavingPoint[], finish?: PavingFinish) {
  const positions: number[] = [],
    colors: number[] = [];
  const quad = (
    a: GroundPoint,
    ay: number,
    b: GroundPoint,
    by: number,
    c: GroundPoint,
    cy: number,
    d: GroundPoint,
    dy: number,
    tint: string,
  ) => {
    positions.push(
      a.x,
      ay,
      a.y,
      b.x,
      by,
      b.y,
      c.x,
      cy,
      c.y,
      a.x,
      ay,
      a.y,
      c.x,
      cy,
      c.y,
      d.x,
      dy,
      d.y,
    );
    const colour = new THREE.Color(tint);
    for (let i = 0; i < 6; i++) colors.push(colour.r, colour.g, colour.b);
  };
  const shades = finish === 'dusty'
    ? ['#a39989', '#a79b89', '#9a9286', '#ae9f8b', '#a79984']
    : ['#aa9f93', '#b1a69a', '#a89e93', '#b5aa9f', '#aba397'];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const count = Math.ceil(a.curb.distanceTo(b.curb) / 1.22);
    const topA = pavingHeight(a, finish),
      topB = pavingHeight(b, finish);
    for (let j = 0; j < count; j++) {
      const t = j / count,
        t1 = (j + 1) / count;
      const y = THREE.MathUtils.lerp(topA, topB, t),
        y1 = THREE.MathUtils.lerp(topA, topB, t1);
      const p = a.wall.clone().lerp(b.wall, t),
        p1 = a.wall.clone().lerp(b.wall, t1);
      const curb = a.curb.clone().lerp(b.curb, t),
        curb1 = a.curb.clone().lerp(b.curb, t1);
      const edge = p.clone().lerp(curb, 0.94),
        edge1 = p1.clone().lerp(curb1, 0.94);
      for (let row = 0; row < 4; row++) {
        const near = row / 4,
          far = (row + 1) / 4;
        const shade = shades[(j * 3 + row * 7 + i) % shades.length]!;
        quad(
          p.clone().lerp(edge, far),
          y,
          p1.clone().lerp(edge1, far),
          y1,
          p1.clone().lerp(edge1, near),
          y1,
          p.clone().lerp(edge, near),
          y,
          shade,
        );
      }
      const kerbPaint = finish === 'painted' && y > 0.15 && y1 > 0.15
        ? (i + j) % 2 ? '#dad5c9' : '#393936'
        : undefined;
      quad(
        curb,
        y + 0.022,
        curb1,
        y1 + 0.022,
        edge1,
        y1 + 0.022,
        edge,
        y + 0.022,
        kerbPaint ?? (j % 2 ? '#bab3a5' : '#b4ada0'),
      );
      quad(curb, 0.053, curb1, 0.053, curb1, y1 + 0.022, curb, y + 0.022, kerbPaint ?? '#8c8375');
      quad(edge, y, edge1, y1, edge1, y1 + 0.022, edge, y + 0.022, '#a09a8f');
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function sidewalk(
  fronts: ReturnType<typeof frontage>[],
  plaza: NonNullable<ReturnType<typeof plazaFootprint>>,
  collider?: CollisionWorld,
) {
  const out = v(-plaza.right.y, plaza.right.x);
  const plazaPoint = (x: number, z: number) =>
    plaza.origin.clone().addScaledVector(plaza.right, x).addScaledVector(out, z);
  const west: PavingPoint[] = [],
    east: PavingPoint[] = [];
  for (const f of fronts) {
    const list = f.a.x < plaza.origin.x ? west : east;
    const first = {
      wall: f.a.clone().addScaledVector(f.outward, -0.07),
      curb: f.a.clone().addScaledVector(f.outward, 4.3),
    };
    const last = {
      wall: f.b.clone().addScaledVector(f.outward, -0.07),
      curb: f.b.clone().addScaledVector(f.outward, 4.3),
    };
    const previous = list.at(-1);
    // Lower the curb across the service lanes while retaining a continuous footway.
    if (previous && previous.curb.distanceTo(first.curb) > 3.3) {
      for (const t of [0.24, 0.76])
        list.push({
          wall: previous.wall.clone().lerp(first.wall, t),
          curb: previous.curb.clone().lerp(first.curb, t),
          dipped: true,
        });
    }
    list.push(first, last);
  }
  west.push({ wall: plazaPoint(0, -1.48), curb: plazaPoint(0, 4.91) });
  east.unshift({ wall: plazaPoint(plaza.width, -1.48), curb: plazaPoint(plaza.width, 4.91) });
  const strips = [west, east].filter((points) => points.length > 1);
  if (collider) for (const points of strips) pavingFloors(points, collider);
  return strips.map((points) => pavingStrip(points));
}

function merged(parts: THREE.BufferGeometry[], material: THREE.Material, name: string) {
  const geometry = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

const highway = v(-0.29, 0.956);
export function buildQfxStreetRow(
  buildings: BuildingRecord[],
  plaza: NonNullable<ReturnType<typeof plazaFootprint>>,
  map: THREE.Texture,
  collider?: CollisionWorld,
) {
  const group = new THREE.Group();
  group.name = 'qfx-street-row';
  const replaced = new Set<string>();
  const fronts: ReturnType<typeof frontage>[] = [];
  const masonry = applyWeathering(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
  );
  const painted = lightRooms(
    new THREE.MeshStandardMaterial({ vertexColors: true, map, roughness: 0.84 }),
    'street',
  );
  for (const record of buildings) {
    const key = record.lm ?? record.id;
    const design = designs[key];
    const ring = record.polys[0]?.[0];
    if (!ring || record.polys.length !== 1 || record.polys[0]!.length !== 1) continue;
    if (!design && key !== blueReturnId) continue;
    const front = frontage(ring, highway);
    if (front.outward.dot(highway) <= 0.66 || front.width < 3) continue;
    const e = new Storefront(front, design?.width);
    if (design) {
      design.draw(e, front.ring);
      for (const side of returns(ring, front, design, key === 'kids_house')) {
        e.masonry.push(...side.masonry);
        e.paint.push(...side.paint);
      }
      fronts.push(front);
    } else {
      // This second polygon is the rear mass of the taller blue corner building.
      e.mass(front.ring, 0, 0, 12.69, '#a19d91');
      e.mass(front.ring, 0.28, 12.72, 1.21, '#b1a99b');
      e.box(0.09, 12.68, -0.2, front.width - 0.18, 0.11, 0.195, '#687d85');
    }
    group.add(merged(e.masonry, masonry, key));
    if (e.paint.length) group.add(merged(e.paint, painted, key + ' details'));
    replaced.add(record.id);
    // Shops here stay shuttered: walls follow the lot, columns and the recessed bays.
    collider?.addRing(ring, 0, design?.height ?? 14);
  }
  const paving = sidewalk(
    fronts.sort((a, b) => a.a.x - b.a.x),
    plaza,
    collider,
  );
  if (paving.length) {
    const curb = merged(
      paving,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
      'footway',
    );
    curb.castShadow = false;
    group.add(curb);
  }
  return { group, replaced };
}

export async function loadStreetRow(anisotropy: number) {
  const map = await new THREE.TextureLoader().loadAsync(sheetUrl);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = anisotropy;
  return map;
}
