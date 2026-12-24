import * as THREE from 'three';
import { lightRooms } from './nightGlass';
import { applyWeathering } from './weathering';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import type { FacadeSet } from './facadeAtlas';
import { mulberry32 } from './random';
import detailsUrl from './plaza-details.webp';

type Point = THREE.Vector2; // (x,z) on the ground
type Rect = readonly [number, number, number, number];
const point = (x: number, z: number) => new THREE.Vector2(x, z);
const pixels = (x: number, y: number, w: number, h: number): Rect => [
  (x + 1) / 1024,
  (y + 1) / 1024,
  (x + w - 1) / 1024,
  (y + h - 1) / 1024,
];
const skin = {
  glass: pixels(0, 0, 512, 512),
  stucco: pixels(512, 0, 256, 512),
  poster: pixels(768, 0, 256, 224),
  store: pixels(768, 256, 256, 256),
  remittance: pixels(779, 224, 239, 28),
  copper: pixels(0, 512, 512, 256),
  qfx: pixels(512, 512, 512, 128),
  plaza: pixels(512, 640, 512, 128),
  can: pixels(0, 768, 256, 130),
  samsung: pixels(256, 768, 256, 130),
  tickets: pixels(512, 768, 256, 130),
  mart: pixels(768, 768, 256, 130),
  lobby: pixels(0, 898, 1024, 126),
};
function crop(
  [u, v, u1, v1]: Rect,
  left: number,
  top: number,
  right: number,
  bottom: number,
): Rect {
  return [u + left * (u1 - u), v + top * (v1 - v), u + right * (u1 - u), v + bottom * (v1 - v)];
}

/** Each mapped block is a quadrilateral. Join the survey blocks in street-to-rear
 * order so the gaps between OSM pieces don't become light wells or repeated fronts. */
export function plazaFootprint(records: BuildingRecord[], bearing: readonly number[]) {
  const out = point(bearing[0]!, bearing[1]!);
  const blocks = records.flatMap((b) =>
    b.polys.map(([ring]) => {
      const corners: Point[] = [];
      for (let i = 0; ring && i < ring.length; i += 2) corners.push(point(ring[i]!, ring[i + 1]!));
      return corners.sort((a, b) => b.dot(out) - a.dot(out));
    }),
  );
  if (!blocks.length || blocks.some((block) => block.length !== 4)) return null;
  blocks.sort((a, b) => b[0]!.dot(out) - a[0]!.dot(out));
  const across = point(out.y, -out.x);
  const sections = blocks
    .flatMap((block) => [block.slice(0, 2), block.slice(2)])
    .map((pair) => pair.sort((a, b) => a.dot(across) - b.dot(across)));
  const [origin, end] = sections[0]!;
  const right = end!.clone().sub(origin!);
  const width = right.length();
  if (width < 1) return null;
  right.normalize();
  const normal = point(-right.y, right.x);
  const local = (p: Point) => {
    const delta = p.clone().sub(origin!);
    return point((delta.dot(right) * 25) / width, delta.dot(normal));
  };
  return {
    origin: origin!,
    right,
    width,
    height: Math.max(...records.map((b) => b.h)),
    left: sections.map((pair) => local(pair[0]!)),
    east: sections.map((pair) => local(pair[1]!)),
  };
}
type Footprint = NonNullable<ReturnType<typeof plazaFootprint>>;

/** Coordinates on an elevation run left to right, up, and out towards the viewer.
 * Batch all the masonry, the new detail sheet and the existing facade atlas by material. */
class Elevation {
  readonly solid: THREE.BufferGeometry[] = [];
  readonly painted: THREE.BufferGeometry[] = [];
  readonly atlas: THREE.BufferGeometry[] = [];
  /** Lobby interior: lit surfaces and ceiling light panels. */
  readonly inner: THREE.BufferGeometry[] = [];
  readonly glow: THREE.BufferGeometry[] = [];
  private transform = new THREE.Matrix4();

  along(a: Point, b: Point) {
    const d = b.clone().sub(a);
    this.transform.makeRotationY(-Math.atan2(d.y, d.x)).setPosition(a.x, 0, a.y);
    return d.length();
  }

  geometry(geo: THREE.BufferGeometry, colour: string, into = this.solid) {
    geo.deleteAttribute('uv');
    geo.applyMatrix4(this.transform);
    const c = new THREE.Color(colour);
    const rgb = new Float32Array(geo.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    into.push(geo);
  }

  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    colour: string,
    into = this.solid,
  ) {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x + w / 2, y + h / 2, z + d / 2);
    this.geometry(g, colour, into);
  }

  face(x: number, y: number, z: number, w: number, h: number, rect: Rect, atlas = false) {
    const g = new THREE.PlaneGeometry(w, h);
    const [u, v, u1, v1] = rect;
    g.setAttribute('uv', new THREE.Float32BufferAttribute([u, v, u1, v, u, v1, u1, v1], 2));
    g.translate(x + w / 2, y + h / 2, z);
    g.applyMatrix4(this.transform);
    (atlas ? this.atlas : this.painted).push(g);
  }

  sign(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rect: Rect,
    colour = '#353336',
    depth = 0.16,
  ) {
    this.box(x, y, z, w, h, depth, colour);
    this.face(x, y, z + depth + 0.003, w, h, rect);
  }

  // Glass sits behind the perimeter, transoms and projecting aluminium caps.
  window(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    cols: number,
    rows: number,
    uv = skin.glass,
  ) {
    this.box(x - 0.07, y - 0.07, z - 0.12, w + 0.14, h + 0.14, 0.18, '#30353b');
    this.face(x, y, z + 0.064, w, h, uv);
    for (let i = 1; i < cols; i++)
      this.box(x + (w * i) / cols - 0.025, y, z + 0.065, 0.05, h, 0.06, '#344553');
    for (let i = 1; i < rows; i++)
      this.box(x, y + (h * i) / rows - 0.026, z + 0.065, w, 0.052, 0.075, '#3d4751');
    this.box(x - 0.07, y - 0.08, z, w + 0.14, 0.08, 0.23, '#82878b');
  }
}

const silver = '#b6b4b2',
  granite = '#535156',
  charcoal = '#353439';
// The lobby doors stand open between x = 11.05 and 13.85 (plaza units) onto a foyer.
const DOOR = [11.05, 13.85] as const;
const FOYER = { x0: 9.6, x1: 15.3, back: -9.2, floor: 0.99, ceiling: 4.55 } as const;

/** Entrance foyer behind the open lobby doors. Not surveyed: a modest placeholder. */
function foyer(e: Elevation) {
  const { x0, x1, back, floor, ceiling } = FOYER;
  const w = x1 - x0,
    d = -1.45 - back,
    h = ceiling - floor;
  e.box(x0, 0.19, back, w, floor - 0.19, d + 0.1, '#d6cfc3', e.inner);
  for (let i = 0; i < 6; i++)
    e.box(x0 + 0.05, floor, back + 0.6 + i * 1.2, w - 0.1, 0.004, 0.02, '#b9b1a4', e.inner);
  e.box(x0, ceiling, back, w, 0.1, d, '#f2eee7', e.inner);
  for (const sx of [x0, x1 - 0.12]) e.box(sx, floor, back, 0.12, h, d, '#e9e2d6', e.inner);
  e.box(x0, floor, back - 0.12, w, h, 0.12, '#e3dbcd', e.inner);
  // Lift doors on the left wall, a ticket counter, and a poster on the back wall.
  e.box(x0 + 0.12, floor, back + 2.6, 0.05, 2.2, 1.3, '#b8bbbf', e.inner);
  e.box(x0 + 0.12, floor + 2.25, back + 2.5, 0.06, 0.12, 1.5, '#7d7f83', e.inner);
  e.box(x1 - 2.25, floor, back + 1.35, 2.0, 1.05, 0.7, '#3a3335', e.inner);
  e.box(x1 - 2.3, floor + 1.05, back + 1.3, 2.1, 0.05, 0.8, '#c9c1b2', e.inner);
  e.face(x0 + 2.0, floor + 0.55, back + 0.01, 1.7, 2.4, skin.poster);
  e.face(x1 - 2.25, floor + 1.9, back + 0.01, 2.0, 0.5, skin.qfx);
  for (const z of [back + 1.6, back + 4.6]) e.box(x0 + 1.6, ceiling - 0.04, z, 2.5, 0.03, 0.9, '#fff6df', e.glow);
}

function arcade(e: Elevation, ground?: Rect) {
  // Recess the lobby and shutters inside a two-level shop arcade.
  const [d0, d1] = DOOR;
  e.box(0, 0, -1.56, d0, 8.65, 0.18, '#555051');
  e.box(d1, 0, -1.56, 25 - d1, 8.65, 0.18, '#555051');
  e.box(d0, 3.45, -1.56, d1 - d0, 5.2, 0.18, '#555051');
  for (const [x, w] of [
    [0.4, 3.7],
    [4.55, 4.1],
    [16.1, 3.8],
    [20.4, 4.0],
  ] as const) {
    e.box(x, 0.25, -1.36, w, 4.4, 0.16, charcoal);
    if (x === 0.4 || x === 16.1) e.window(x, 0.31, -1.17, w, 4.13, 2, 1, skin.store);
    else if (ground) e.face(x, 0.28, -1.19, w, 4.3, crop(ground, 0.575, 0.32, 0.737, 0.97), true);
    e.window(x, 5.2, -1.16, w, 2, 3, 1);
  }
  e.window(9.23, 5.47, -1.16, 6.38, 1.54, 4, 1);
  e.sign(9.18, 4.5, -0.69, 6.48, 0.61, skin.remittance);
  // Glazed lobby screen either side of the open doors, transom glass above them.
  e.face(9.25, 0.9, -1.33, d0 - 9.25, 4.05, crop(skin.lobby, 0, 0, (d0 - 9.25) / 6.4, 1));
  e.face(d1, 0.9, -1.33, 15.65 - d1, 4.05, crop(skin.lobby, (d1 - 9.25) / 6.4, 0, 1, 1));
  e.face(d0, 3.45, -1.33, d1 - d0, 1.5, crop(skin.lobby, (d0 - 9.25) / 6.4, 0, (d1 - 9.25) / 6.4, 0.37));
  for (const x of [d0 - 0.08, d1]) e.box(x, 0.99, -1.5, 0.08, 2.46, 0.22, '#2d2c30');
  e.box(d0 - 0.08, 3.41, -1.5, d1 - d0 + 0.16, 0.08, 0.22, '#2d2c30');
  // Door leaves swung inwards against the foyer's front wall.
  for (const [x, dir] of [
    [d0, 1],
    [d1, -1],
  ] as const)
    e.box(dir > 0 ? x : x - 0.05, 0.99, -2.75, 0.05, 2.4, 1.25, '#8fa3ab');
  foyer(e);
  for (let i = 0; i < 5; i++)
    e.box(9.15, 0.19, -1.35, 6.62, (i + 1) * 0.16, 3.05 - i * 0.32, i % 2 ? '#77716b' : '#807b74');
  e.sign(4.5, 4.55, -1.08, 4.18, 0.74, skin.samsung);
  for (const x of [0.04, 4.13, 8.78, 15.76, 20, 24.55]) {
    e.box(x, 0.16, -1.32, 0.42, 8.45, 1.38, '#898487');
    for (let j = 1; j < 9; j++) e.box(x, j * 0.9, 0.061, 0.42, 0.021, 0.008, '#615e60');
  }
  e.box(0, 7.7, -1.38, 25, 0.38, 2.6, '#66666a');
  e.box(0, 7.96, -0.08, 25, 0.64, 1.38, '#504e50');
  e.sign(6.1, 7.68, 1.31, 7.35, 0.95, skin.plaza);
}

function glazedPodium(e: Elevation, podium?: Rect) {
  // The podium's deep graphite surround has a narrow silver reveal on all four edges.
  e.box(0, 8.6, -1.38, 25, 10.15, 0.85, granite);
  e.box(0, 8.65, -0.54, 25, 1.73, 0.99, granite);
  e.box(0, 17.23, -0.54, 25, 1.42, 0.99, granite);
  for (const x of [0, 23.62]) e.box(x, 10.32, -0.54, 1.38, 6.99, 0.99, granite);
  for (const y of [8.61, 18.5]) e.box(-0.06, y, -0.56, 25.12, 0.18, 1.13, silver);
  for (const x of [0, 24.81]) e.box(x, 8.62, 0.4, 0.19, 10.05, 0.17, '#9d9b9f');
  for (const y of [10.24, 17.16]) e.box(1.27, y, -0.45, 22.46, 0.16, 1.04, '#c2c2bc');
  for (const x of [1.27, 23.59]) e.box(x, 10.27, -0.45, 0.14, 6.99, 1.04, '#c2c2bc');
  for (const [x, w] of [
    [1.49, 3.14],
    [5.71, 4.25],
    [11.27, 2.14],
    [13.64, 3],
    [16.91, 2.8],
    [20.51, 2.97],
  ] as const) {
    e.window(
      x,
      10.41,
      -0.42,
      w,
      6.65,
      Math.ceil(w / 1.15),
      5,
      crop(skin.glass, x / 25, 0, (x + w) / 25, 1),
    );
  }
  for (const [x, w] of [
    [9.99, 1.22],
    [13.43, 0.16],
    [16.67, 0.19],
    [19.79, 0.64],
  ] as const)
    e.box(x, 10.41, -0.48, w, 6.7, 0.5, '#36363a');
  e.sign(12.9, 11.68, 0.18, 4.25, 1.98, skin.can);
  if (podium)
    e.face(12.65, 10.53, 0.36, 4.75, 1.08, crop(podium, 0.403, 0.583, 0.597, 0.685), true);
  e.box(12.64, 10.49, 0.1, 4.78, 1.15, 0.25, '#8f272d');
}

function hotelFront(e: Elevation) {
  // Sandstone spandrels and two ribbons of glazing to the left of the copper portal.
  e.box(0, 18.76, -1.44, 25, 14.64, 0.47, '#999a96');
  for (const [x, w] of [
    [0.34, 4.14],
    [5.75, 3.14],
    [10.06, 2.42],
  ] as const) {
    for (const y of [23.05, 26.55]) e.window(x, y, -0.92, w, 2.12, 3, 2);
  }
  for (const [y, h] of [
    [22.18, 0.84],
    [25.27, 1.2],
    [28.81, 1.59],
  ] as const) {
    e.box(0, y, -1.02, 12.66, h, 1.09, '#bc9f72');
    for (let x = 0.85; x < 12.5; x += 1.65) e.box(x, y, 0.072, 0.025, h, 0.01, '#9a825e');
  }
  for (const x of [0, 8.96]) e.box(x, 22.18, -1.03, x === 0 ? 0.32 : 1.04, 8.22, 1.07, '#b89b71');
  for (let i = 0; i < 6; i++) {
    e.window(0.86 + i * 4.04, 30.65, -0.91, 2.05, 1.35, 2, 1);
    e.window(1.25 + i * 4.02, 18.94, -0.91, 1.72, 1.15, 2, 1);
  }
  e.box(0, 32.34, -1.04, 25, 1.05, 1.05, '#88939c');
  e.box(0, 33.28, -1.08, 25, 0.16, 1.16, '#bdc1c2');
  e.box(4.65, 9.14, -0.4, 1.04, 21.31, 1.06, silver);
  for (let y = 9.78; y < 30.44; y += 1.1) e.box(4.65, y, 0.662, 1.04, 0.027, 0.008, '#757579');
  e.sign(-0.02, 20.12, 0.25, 11.73, 2.36, skin.qfx, '#29282d', 0.53);

  // Open on the right: three folded copper returns surround a set-back display and pier.
  for (const [x, y, w, h] of [
    [12.55, 20.15, 12.5, 1.88],
    [12.55, 22.03, 2.04, 6.37],
    [12.55, 28.4, 12.5, 2.08],
  ] as const) {
    e.box(x, y, -1.05, w, h, 2.05, '#864c39');
    e.face(
      x,
      y,
      1.005,
      w,
      h,
      crop(
        skin.copper,
        (x - 12.55) / 12.5,
        (30.48 - y - h) / 10.33,
        (x + w - 12.55) / 12.5,
        (30.48 - y) / 10.33,
      ),
    );
  }
  e.box(14.6, 22.03, -0.95, 2.78, 6.36, 1.17, '#84838b');
  for (let i = 1; i <= 4; i++) e.box(14.6, 22.03 + i * 1.27, 0.224, 2.78, 0.046, 0.02, '#60626a');
  for (let x = 17.6; x < 25; x += 1.12) e.box(x, 22.05, -0.81, 0.085, 6.28, 0.27, '#404247');
  for (let y = 22.45; y < 28.41; y += 1.48) e.box(17.38, y, -0.8, 7.6, 0.09, 0.28, '#303338');
  e.box(17.71, 22.8, -0.63, 6.89, 4.47, 0.33, '#323033');
  // The close street capture has a flexible cinema banner hung from this display.
  const banner = new THREE.PlaneGeometry(6.6, 3.85, 24, 10);
  const positions = banner.getAttribute('position'),
    uv = banner.getAttribute('uv');
  const [u, v, u1, v1] = skin.poster;
  for (let i = 0; i < positions.count; i++) {
    const a = uv.getX(i),
      b = uv.getY(i);
    const sag = Math.sin(a * Math.PI);
    positions.setXYZ(
      i,
      21.17 + positions.getX(i),
      25.02 + positions.getY(i) - sag * (0.34 + 0.27 * (1 - b)) + 0.6 * a ** 3 * (1 - b),
      -0.16 + sag * (0.17 + 0.08 * Math.sin(a * 18 + b * 5)),
    );
    uv.setXY(i, u + (u1 - u) * a, v1 + (v - v1) * b);
  }
  banner.computeVertexNormals();
  e.painted.push(banner);
}

/** Clipped roadside trees in square concrete planters either side of the entry. */
function planter(e: Elevation, x: number, z: number, height: number, seed: number) {
  const rand = mulberry32(seed);
  e.box(x - 0.78, 0.21, z - 0.69, 1.56, 0.57, 1.38, '#83817b');
  e.box(x - 0.83, 0.75, z - 0.74, 1.66, 0.13, 1.48, '#a39c92');
  e.box(x - 0.7, 0.87, z - 0.61, 1.4, 0.045, 1.22, '#50443a');
  const trunk = new THREE.CylinderGeometry(0.095, 0.17, height * 0.7, 8);
  trunk.translate(x, 0.89 + height * 0.35, z);
  e.geometry(trunk, '#6b5d4b');
  const vertices: number[] = [],
    indices: number[] = [],
    colours: number[] = [];
  const greens = ['#474e33', '#59633d', '#657347', '#77814e', '#435838'].map(
    (c) => new THREE.Color(c),
  );
  for (let i = 0; i < 220; i++) {
    const angle = rand() * 2 * Math.PI,
      t = rand();
    const radius = height * 0.3 * Math.sqrt(1 - (2 * t - 1) ** 2) * Math.sqrt(rand());
    const cx = x + radius * Math.cos(angle),
      cz = z + radius * Math.sin(angle);
    const cy = height * (0.46 + 0.56 * t) + 0.8;
    for (let leaf = 0; leaf < 18; leaf++) {
      const a = rand() * Math.PI * 2,
        dx = Math.cos(a),
        dz = Math.sin(a),
        size = 0.09 + rand() * 0.1;
      const lx = cx + (rand() - 0.5) * 0.48,
        ly = cy + (rand() - 0.5) * 0.42,
        lz = cz + (rand() - 0.5) * 0.48;
      const base = vertices.length / 3;
      vertices.push(
        lx,
        ly,
        lz,
        lx + size * (dx - dz * 0.47),
        ly + 0.04,
        lz + size * (dz + dx * 0.47),
        lx + size * dx * 2,
        ly - 0.13,
        lz + size * dz * 2,
        lx + size * (dx + dz * 0.47),
        ly + 0.02,
        lz + size * (dz - dx * 0.47),
      );
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      const shade = greens[Math.floor(rand() * greens.length)]!;
      for (let j = 0; j < 4; j++) colours.push(shade.r, shade.g, shade.b);
    }
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  leaves.setIndex(indices);
  leaves.computeVertexNormals();
  e.solid.push(leaves);
}

function forecourt(e: Elevation) {
  e.box(0, 0, -1.48, 25, 0.18, 6.36, '#aba198');
  for (let row = 0; row < 5; row++) {
    const count = row % 2 ? 19 : 18;
    for (let i = 0; i < count; i++) {
      const x = Math.max(0, ((i - (row % 2) * 0.5) * 25) / 18);
      const end = Math.min(25, ((i + 1 - (row % 2) * 0.5) * 25) / 18);
      e.box(
        x,
        0.18,
        -0.05 + row * 0.94,
        end - x - 0.018,
        0.035,
        0.919,
        ['#a79e94', '#aaa095', '#b2a59a', '#b6aaa0'][(row + i * 7) % 4]!,
      );
    }
  }
  for (let i = 0; i < 22; i++)
    e.box((i * 25) / 22, 0.05, 4.65, 25 / 22 - 0.019, 0.19, 0.26, '#b5b2a8');
}

// Channel letters on the terrace rails. Stroke coordinates are in cap heights.
const alphabet: Record<string, number[][]> = {
  H: [
    [0, 0, 0, 1],
    [0, 0.5, 0.65, 0.5],
    [0.65, 0, 0.65, 1],
  ],
  O: [[0.16, 0, 0.5, 0, 0.65, 0.16, 0.65, 0.84, 0.5, 1, 0.16, 1, 0, 0.84, 0, 0.16, 0.16, 0]],
  T: [
    [0, 1, 0.72, 1],
    [0.36, 1, 0.36, 0],
  ],
  E: [
    [0.65, 1, 0, 1, 0, 0, 0.65, 0],
    [0, 0.52, 0.52, 0.52],
  ],
  L: [[0, 1, 0, 0, 0.61, 0]],
  V: [[0, 1, 0.33, 0, 0.66, 1]],
  R: [
    [0, 0, 0, 1, 0.45, 1, 0.65, 0.84, 0.65, 0.63, 0.47, 0.49, 0, 0.49],
    [0.36, 0.49, 0.68, 0],
  ],
  A: [
    [0, 0, 0.34, 1, 0.69, 0],
    [0.13, 0.37, 0.56, 0.37],
  ],
  N: [[0, 0, 0, 1, 0.65, 0, 0.65, 1]],
  D: [[0, 0, 0, 1, 0.42, 1, 0.66, 0.76, 0.66, 0.24, 0.42, 0, 0, 0]],
};
function hotelLetters(e: Elevation, length: number) {
  const words = 'HOTEL VERANDAH';
  const scale = Math.min(1.38, (length - 0.8) / (words.length * 0.94));
  if (scale < 0.45) return;
  const start = (length - words.length * 0.94 * scale) / 2;
  for (let i = 0; i < words.length; i++) {
    for (const stroke of alphabet[words[i]!] ?? []) {
      for (let j = 2; j < stroke.length; j += 2) {
        const x = stroke[j - 2]!,
          y = stroke[j - 1]!,
          dx = stroke[j]! - x,
          dy = stroke[j + 1]! - y;
        const g = new THREE.BoxGeometry((Math.hypot(dx, dy) + 0.055) * scale, 0.1 * scale, 0.14);
        g.rotateZ(Math.atan2(dy, dx));
        g.translate(start + (i * 0.94 + x + dx / 2) * scale, 33.37 + (y + dy / 2) * scale, 0.14);
        e.geometry(g, '#e2e2dc');
      }
    }
  }
  for (const y of [33.51, 34.02])
    e.box(start, y, -0.08, length - 2 * start, 0.045, 0.12, '#4b4c50');
}

function sides(e: Elevation, f: Footprint) {
  for (const [chain, east] of [
    [f.left, false],
    [f.east, true],
  ] as const) {
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i]!,
        b = chain[i + 1]!;
      const length = e.along(east ? a : b, east ? b : a);
      if (length < 0.01) continue;
      e.face(0, 0, 0, length, 33.4, skin.stucco);
      e.box(0, 33.24, -0.15, length, 0.18, 0.23, '#a5adb3');
      if (i % 2 === 1) continue; // Narrow joins between the three surveyed blocks.
      for (const y of [8.6, 18.6, 29.8]) e.box(0, y, -0.03, length, 0.045, 0.06, '#8b9299');
      if (i === 0) {
        const x = east ? 0 : length - 0.67;
        e.box(x, 20.15, -0.12, 0.67, 1.88, 0.2, '#884e39');
        e.box(x, 28.4, -0.12, 0.67, 2.08, 0.2, '#884e39');
      } else {
        for (const y of [15.1, 22.2, 28.5]) {
          const x = length * (east ? 0.68 : 0.35);
          e.box(x - 0.08, y - 0.05, -0.01, 0.68, 1.11, 0.08, '#73828e');
          e.face(x, y, 0.075, 0.51, 0.95, crop(skin.glass, 0.64, 0.42, 0.74, 0.93));
          e.box(x - 0.09, y - 0.08, 0, 0.71, 0.08, 0.19, '#a6acae');
        }
        e.box(length - 0.35, 0, 0, 0.085, 33.0, 0.085, '#78858e');
      }
      if (i === 2) hotelLetters(e, length);
    }
  }
}

function rear(e: Elevation, w: number) {
  e.face(0, 0, -0.04, w, 33.4, skin.stucco);
  e.box(0, 8.4, 0, w, 0.8, 0.35, '#775345');
  for (let i = 0; i < 5; i++) {
    const x = (w * i) / 5 + 0.45,
      bay = w / 5 - 0.85;
    e.window(x, 9.35, 0, bay, 9.4, 3, 5);
    for (const y of [22.3, 26.6, 30.6]) e.window(x + 0.25, y, 0.01, 1.35, 1.31, 2, 1);
    e.window(x, 1.04, 0.01, bay, 4.5, 2, 2);
  }
  e.sign(w * 0.35, 5.65, 0.2, w * 0.34, 1.25, skin.mart);
  e.sign(w * 0.75, 5.65, 0.2, w * 0.21, 1.25, skin.tickets);
  e.box(w * 0.34, 7.81, 0, w * 0.66, 0.44, 0.72, '#90553f');
  for (let i = 0; i < 4; i++)
    e.box(w * 0.37, 0, 0, w * 0.61, (i + 1) * 0.24, 1.24 - i * 0.25, '#827e7d');
}

function terrace(e: Elevation, f: Footprint) {
  const ring = [...f.left, ...f.east.slice().reverse()];
  const shape = new THREE.Shape(ring.map((p) => point(p.x, -p.y)));
  const slab = new THREE.ShapeGeometry(shape);
  slab.rotateX(-Math.PI / 2).translate(0, 33.36, 0);
  e.geometry(slab, '#878988');
  const back = f.left.at(-1)!.y;
  // Set-back stair enclosure and shaded terrace behind the open, thin metal canopy.
  e.box(2.3, 33.37, back + 1.4, 18.6, 2.34, 6.2, '#939b9f');
  e.box(2.08, 35.7, back + 1.16, 19.04, 0.17, 6.68, '#bdc1bf');
  for (let i = 0; i <= 6; i++) {
    const x = 0.25 + i * 4.05;
    for (const z of [-8.2, -0.18]) e.box(x, 33.37, z, 0.19, 2.36, 0.18, '#9b9791');
    e.box(x, 35.65, -8.34, 0.14, 0.13, 8.85, '#5b5654');
  }
  for (const z of [-8.26, -4.0, 0.13]) e.box(-0.18, 35.64, z, 25.36, 0.15, 0.12, '#625d59');
  e.box(-0.31, 35.78, -8.48, 25.62, 0.12, 9.16, '#88837e');
  e.box(-0.31, 35.88, 0.53, 25.62, 0.1, 0.15, '#b6b4ac');
  for (let x = 0; x < 25; x += 0.68) e.box(x, 35.9, -8.46, 0.044, 0.04, 9.04, '#96908a');
  // Low terrace rail remains visible through the open bays at walking height.
  for (const y of [33.75, 34.15]) e.box(0.16, y, -0.32, 24.66, 0.055, 0.07, '#747579');
}

function batch(parts: THREE.BufferGeometry[], material: THREE.Material, name: string) {
  const geometry = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Walls, steps and floors in plaza units, transformed to the world by the group. */
function plazaCollision(group: THREE.Group, f: Footprint, collider: CollisionWorld) {
  group.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const w = (x: number, z: number) => {
    p.set(x, 0, z).applyMatrix4(group.matrixWorld);
    return [p.x, p.z];
  };
  const wall = (ax: number, az: number, bx: number, bz: number, y1 = 36) =>
    collider.addWall(...(w(ax, az) as [number, number]), ...(w(bx, bz) as [number, number]), 0, y1);
  const ring = (pts: [number, number][], y0: number, y1: number) =>
    collider.addRing(pts.flatMap(([x, z]) => w(x, z)), y0, y1);
  const rect = (x0: number, x1: number, z0: number, z1: number): [number, number][] => [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ];
  // Shopfronts and lobby screen at the back of the arcade, open at the doors.
  wall(0.04, -1.45, DOOR[0], -1.45, 8.6);
  wall(DOOR[1], -1.45, 24.97, -1.45, 8.6);
  for (const chain of [f.left, f.east])
    for (let i = 1; i < chain.length; i++)
      wall(chain[i - 1]!.x, chain[i - 1]!.y, chain[i]!.x, chain[i]!.y);
  wall(f.left.at(-1)!.x, f.left.at(-1)!.y, f.east.at(-1)!.x, f.east.at(-1)!.y);
  for (const x of [0.04, 4.13, 8.78, 15.76, 20, 24.55]) ring(rect(x, x + 0.42, -1.32, 0.06), 0, 8.6);
  ring(rect(1.62, 3.28, 1.71, 3.19), 0, 6);
  ring(rect(18.42, 20.08, 1.91, 3.39), 0, 6);
  // Foyer: side and back walls, counter; floors for the forecourt, steps and foyer.
  const { x0, x1, back, floor } = FOYER;
  wall(x0, -1.45, x0, back, 4.6);
  wall(x1, -1.45, x1, back, 4.6);
  wall(x0, back, x1, back, 4.6);
  ring(rect(x1 - 2.3, x1 - 0.2, back + 1.3, back + 2.1), floor - 0.2, floor + 1.1);
  const floorAt = (pts: [number, number][], y: number) =>
    collider.addFloor(pts.flatMap(([x, z]) => w(x, z)), y);
  floorAt(rect(0, 25, -1.48, 4.88), 0.215);
  for (let i = 0; i < 5; i++)
    floorAt(rect(9.15, 15.77, -1.35, -1.35 + 3.05 - i * 0.32), 0.19 + (i + 1) * 0.16);
  floorAt(rect(x0, x1, back, -1.35), floor);
  collider.addZone(rect(x0, x1, back, -1.4).flatMap(([x, z]) => w(x, z)), 'zone.qfx');
}

export function buildCentralPlaza(
  f: Footprint,
  details: THREE.Texture,
  atlas?: THREE.Texture,
  set?: FacadeSet,
  collider?: CollisionWorld,
) {
  const group = new THREE.Group();
  group.name = 'central_plaza';
  group.position.set(f.origin.x, 0, f.origin.y);
  group.rotation.y = -Math.atan2(f.right.y, f.right.x);
  group.scale.set(f.width / 25, f.height / 36, 1);
  const e = new Elevation();
  const sections = atlas && set?.walls.front?.sections;
  arcade(e, sections?.[0]?.uv);
  glazedPodium(e, sections?.[1]?.uv);
  hotelFront(e);
  forecourt(e);
  planter(e, 2.45, 2.45, 4.45, 47);
  planter(e, 19.25, 2.65, 5.35, 31);
  terrace(e, f);
  sides(e, f);
  const w = e.along(f.east.at(-1)!, f.left.at(-1)!);
  rear(e, w);
  group.add(
    batch(
      e.solid,
      applyWeathering(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 })),
      'structure',
    ),
  );
  group.add(
    batch(
      e.painted,
      lightRooms(new THREE.MeshStandardMaterial({ map: details, roughness: 0.73 }), 'plaza'),
      'cladding and signs',
    ),
  );
  if (atlas && e.atlas.length)
    group.add(batch(e.atlas, new THREE.MeshStandardMaterial({ map: atlas }), 'shopfront atlas'));
  group.add(
    batch(
      e.inner,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.7,
        emissive: '#5d564c',
        emissiveIntensity: 0.6,
      }),
      'lobby foyer',
    ),
    batch(e.glow, new THREE.MeshBasicMaterial({ vertexColors: true }), 'foyer lights'),
  );
  if (collider) plazaCollision(group, f, collider);
  return group;
}

export async function loadPlazaDetails(anisotropy: number) {
  const map = await new THREE.TextureLoader().loadAsync(detailsUrl);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  return map;
}
