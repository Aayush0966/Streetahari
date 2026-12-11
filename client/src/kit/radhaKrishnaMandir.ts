import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { Props } from './aitabarePath';
import { skin } from './bishalBazaar';
import { art, Buckets, Elev, Face, Lot, v, type P } from './chowkKit';
import { mulberry32 } from './random';
import { crownGeometry, palmGeometry, trunkGeometry } from './streetKit';

/**
 * Shree Radha Krishna Shiva Mandir (श्री राधा कृष्ण शिव मन्दिर), Itahari-8, on the east side
 * of the Koshi Highway south of the chowk. From the owner's captures (2026; reference only):
 *
 * - From the highway: a puja market under a blue tarp roof with a magenta valance, stalls of
 *   red and yellow chunri, marigold garlands and framed pictures, saffron flags on bamboo
 *   poles, a coconut palm at either end. Behind it rise the yellow temple's gable frieze
 *   with round medallions, a white shikhara (north) and a two-tier red pagoda roof (south).
 * - From the side lane: the yellow two-storey temple, a grilled first-floor verandah on
 *   yellow pillars with maroon trim, a baluster balcony, a row of arched gables with
 *   painted medallions, puja and garland shops at the foot, then a yellow boundary wall
 *   topped with yellow sheeting and a blue gate.
 * - The red name board with white lettering at the lane mouth.
 *
 * The sanctum and its murti are not modelled: nothing of the interior was photographed, and
 * the shrine is not something to guess at.
 */

const TEMPLE = '15fa99cd';
const MARKET = 'b64d4b86';

const YELLOW = '#F2C230';
const YELLOW_DARK = '#D9A824';
const MAROON = '#9C3557';
const ORANGE = '#D0662A';
const WHITE = '#F4F1EA';
const RED_ROOF = '#C8432B';
const GOLD = '#D9A73A';
const SAFFRON = '#F08A24';

const ringOf = (b: BuildingRecord) => b.polys[0]![0]!;
const flat = (pts: P[]) => pts.flatMap((p) => [p.x, p.y]);

/** Nagara shikhara: a square spire with a curved profile, red bands, amalaka, kalash, flag. */
function shikhara(e: Elev, x: number, y: number, z: number, base: number, h: number) {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    // Straight at the foot, curving in towards the top, as the north-Indian spires do.
    const r = (base / 2) * Math.SQRT2 * (1 - 0.82 * Math.pow(t, 1.6));
    pts.push(new THREE.Vector2(r, t * h));
  }
  const spire = new THREE.LatheGeometry(pts, 4).rotateY(Math.PI / 4);
  e.put(spire.translate(x, y, z), WHITE);
  // Red bands round the spire at three levels.
  for (const t of [0.12, 0.42, 0.7]) {
    const r = (base / 2) * (1 - 0.82 * Math.pow(t, 1.6)) + 0.04;
    e.put(new THREE.BoxGeometry(r * 2, 0.16, r * 2).translate(x, y + t * h, z), '#C4161C');
  }
  // Corner turrets (urushringa) at the foot.
  for (const [dx, dz] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ] as const) {
    const mini = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.45, 0),
        new THREE.Vector2(0.4, 0.5),
        new THREE.Vector2(0.12, 1.4),
        new THREE.Vector2(0, 1.5),
      ],
      4,
    ).rotateY(Math.PI / 4);
    e.put(mini.translate(x + dx * base * 0.42, y, z + dz * base * 0.42), WHITE);
  }
  const top = y + h;
  // Amalaka (ribbed disc), kalash, finial.
  e.put(new THREE.CylinderGeometry(0.55, 0.55, 0.28, 16).translate(x, top + 0.1, z), WHITE);
  e.put(new THREE.SphereGeometry(0.28, 12, 8).scale(1, 1.15, 1).translate(x, top + 0.55, z), GOLD);
  e.put(new THREE.ConeGeometry(0.1, 0.5, 8).translate(x, top + 1.0, z), GOLD);
  // Dhvaja: pole with a saffron pennant.
  e.cylinder(x + 0.35, top, z, 0.03, 2.6, '#8a6a3a', 6);
  flag(e, x + 0.37, top + 1.9, z, 1.3, 0.75, SAFFRON);
}

/** Triangular pennant, thick enough to show from both sides. */
function flag(e: Elev, x: number, y: number, z: number, len: number, h: number, colour: string) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(len, h / 2);
  s.lineTo(0, h);
  s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }).rotateY(Math.PI / 2);
  e.put(g.translate(x, y - h, z), colour);
}

/** Two-tier hipped pagoda roof in red, white eaves trim, gold pinnacle (gajur). */
function pagoda(e: Elev, x: number, y: number, z: number, w: number) {
  const hipped = (width: number, rise: number, yy: number) =>
    new THREE.ConeGeometry(Math.SQRT1_2, rise, 4, 1)
      .rotateY(Math.PI / 4)
      .scale(width, 1, width)
      .translate(x, yy + rise / 2, z);
  const drum1 = w * 0.62;
  e.put(new THREE.BoxGeometry(drum1, 1.6, drum1).translate(x, y + 0.8, z), YELLOW);
  e.put(new THREE.BoxGeometry(w, 0.14, w).translate(x, y + 1.6, z), WHITE);
  e.put(hipped(w, 1.15, y + 1.67), RED_ROOF);
  const drum2 = w * 0.36;
  e.put(new THREE.BoxGeometry(drum2, 1.0, drum2).translate(x, y + 2.5, z), YELLOW);
  e.put(new THREE.BoxGeometry(w * 0.62, 0.12, w * 0.62).translate(x, y + 3.0, z), WHITE);
  e.put(hipped(w * 0.62, 1.1, y + 3.06), RED_ROOF);
  const top = y + 4.16;
  e.put(new THREE.CylinderGeometry(0.09, 0.2, 0.35, 8).translate(x, top + 0.17, z), GOLD);
  e.put(new THREE.SphereGeometry(0.18, 10, 8).translate(x, top + 0.5, z), GOLD);
  e.put(new THREE.ConeGeometry(0.08, 0.6, 8).translate(x, top + 0.95, z), GOLD);
}

/** Row of arched gables along a roof edge, each framing a painted medallion. */
function gables(e: Elev, y: number, from: number, to: number, keys: readonly string[]) {
  const w = 2.1,
    rise = 1.0;
  const n = Math.max(1, Math.floor((to - from) / (w + 0.25)));
  const gap = (to - from - n * w) / (n + 1);
  for (let i = 0; i < n; i++) {
    const x = from + gap + i * (w + gap);
    for (const [grow, colour, depth, dz] of [
      [0.14, ORANGE, 0.22, 0],
      [0, YELLOW, 0.06, 0.22],
    ] as const) {
      const s = new THREE.Shape();
      s.moveTo(-grow, 0);
      s.lineTo(w + grow, 0);
      s.lineTo(w + grow, 0.35);
      s.absellipse(w / 2, 0.35, w / 2 + grow, rise + grow, 0, Math.PI, false);
      s.lineTo(-grow, 0);
      e.put(
        new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(x, y, dz - 0.05),
        colour,
      );
    }
    e.skin(x + w / 2 - 0.42, y + 0.25, 0.235, 0.84, 0.84, skin(keys[i % keys.length]!));
  }
}

function temple(b: BuildingRecord, B: Buckets, col: CollisionWorld | null) {
  const lot = new Lot(ringOf(b));
  const G = 3.4,
    roof = 6.6;
  B.extrude(lot.ring, 0, roof, YELLOW);
  col?.addRing(flat(lot.ring), 0, roof);
  B.extrude(lot.ring, roof, roof + 0.25, '#E5DED0'); // roof slab

  const medals = ['rk_om', 'rk_krishna', 'rk_shiva', 'rk_krishna'];
  // West front (towards the highway; x runs north to south) and the north lane side.
  for (const [dir, main] of [
    [[-1, 0], true],
    [[0, -1], false],
  ] as const) {
    const e = new Elev(lot.face(dir), B, col);
    const W = e.W;
    e.box(-0.05, 0, -0.02, W + 0.1, 0.45, 0.12, MAROON); // plinth
    // First-floor verandah: cantilevered slab, yellow pillars, grilles, a baluster balcony.
    e.box(-0.1, G - 0.18, 0, W + 0.2, 0.22, 1.25, YELLOW_DARK);
    e.box(-0.1, G - 0.26, 1.15, W + 0.2, 0.32, 0.12, MAROON);
    e.solid(0, 0, W, 1.25, G - 0.2, roof);
    const bays = Math.max(2, Math.round(W / 2.6));
    for (let i = 0; i <= bays; i++) {
      const x = (i * (W - 0.35)) / bays;
      e.box(x, G + 0.04, 0.95, 0.35, roof - G - 0.1, 0.3, YELLOW);
      if (i === bays) break;
      const gx = x + 0.4,
        gw = (W - 0.35) / bays - 0.45;
      const balcony = main ? i === Math.floor(bays / 2) : i === 0;
      if (balcony) {
        e.railing(gx, G + 0.04, 1.08, gw, 1.0, YELLOW, 'baluster');
        e.box(gx, G + 0.04, 0.05, gw, roof - G - 0.3, 0.06, '#5a3b2a'); // doorway behind
      } else e.railing(gx, G + 0.04, 1.02, gw, roof - G - 0.25, '#4b4f52', 'lattice');
    }
    e.box(-0.15, roof - 0.12, -0.1, W + 0.3, 0.32, 1.45, MAROON); // eaves fascia
    e.box(-0.15, roof + 0.2, 1.1, W + 0.3, 0.12, 0.25, ORANGE);
    gables(e, roof + 0.2, 0.2, W - 0.2, medals);

    if (main) {
      // Entrance from the courtyard behind the market: steps, door frame, temple bells.
      const dx = W / 2 - 1.1;
      e.steps(dx - 0.3, 2.8, 0.9, 3);
      e.box(dx - 0.25, 0, -0.02, 2.7, 2.9, 0.18, MAROON);
      e.box(dx, 0.45, 0.0, 2.2, 2.3, 0.2, '#4a2a1a', 'inner');
      e.box(dx - 0.3, 2.9, -0.05, 2.8, 0.18, 0.35, GOLD);
      for (const bx of [dx + 0.3, dx + 1.1, dx + 1.9])
        e.put(new THREE.CylinderGeometry(0.06, 0.16, 0.28, 10).translate(bx, 2.55, 0.55), GOLD);
      e.box(dx - 0.1, 2.8, 0.45, 2.4, 0.03, 0.03, '#3b3b3b'); // bell chain bar
    } else {
      // Puja and garland shops along the lane, marigold strings hung at the front.
      for (let s = 0.6; s < W - 2.6; s += 3.1) {
        e.skin(s, 0.45, 0.03, 2.6, 2.3, art.goods, '#ffffff', 'innerPaint');
        for (let k = 0; k < 6; k++)
          e.box(
            s + 0.2 + k * 0.42,
            1.2,
            0.12,
            0.09,
            1.6,
            0.09,
            k % 2 ? '#F29B1F' : '#E9C21E',
            'inner',
          );
      }
      e.sign(0.6, 2.75, 0.12, 2.6, 0.5, skin('rk_puja'));
    }
  }

  // Crowns on the roof: the shikhara over the north end, the pagoda over the south end.
  const front = new Elev(lot.face([-1, 0]), B, col);
  const W = front.W;
  const depth = lot.depthAt(lot.face([-1, 0]), W * 0.25);
  front.box(1.2, roof + 0.25, -depth + 1.2, 5.0, 0.7, Math.min(5.0, depth - 2), WHITE); // spire plinth
  shikhara(front, 3.7, roof + 0.95, -Math.min(depth / 2, 3.6), 4.2, 6.8);
  pagoda(
    front,
    W - 3.4,
    roof + 0.25,
    -Math.min(lot.depthAt(lot.face([-1, 0]), W - 3.4) / 2, 3.2),
    4.6,
  );
}

/** The puja market in front: blue tarp roof, magenta valance, stalls, flags, red name board. */
function market(
  b: BuildingRecord,
  B: Buckets,
  col: CollisionWorld | null,
  rand: () => number,
  lamps: THREE.Vector3[],
) {
  const lot = new Lot(ringOf(b));
  const f = lot.face([-1, 0]);
  const e = new Elev(f, B, col);
  const W = e.W;
  const D = 9.5,
    eaves = 3.1;
  // Posts on the street front and at the back.
  const n = Math.round(W / 2.6);
  for (let i = 0; i <= n; i++) {
    const x = (i * (W - 0.12)) / n;
    for (const z of [-0.15, -D + 0.4]) {
      e.box(x, 0, z, 0.1, eaves, 0.1, '#5d5a55');
      e.solid(x, z, 0.1, 0.1, 0, eaves);
    }
  }
  // Blue tarpaulin, hipped over the whole market, and the magenta valance in front.
  const roof = new THREE.ConeGeometry(Math.SQRT1_2, 1.3, 4, 1)
    .rotateY(Math.PI / 4)
    .scale(W + 1.0, 1, D + 1.0)
    .translate(W / 2, eaves + 0.65, -D / 2 + 0.3);
  e.put(roof, '#2F4E9E');
  e.box(-0.4, eaves - 0.8, 0.45, W + 0.8, 0.9, 0.05, '#C455A8');
  e.box(-0.4, eaves + 0.05, 0.45, W + 0.8, 0.12, 0.06, '#7E2C6C');
  e.floor(0, -D, W, D, 0.12);
  e.box(0, 0, -D, W, 0.12, D, '#9b958a');

  // Stalls either side of the walk through to the temple door.
  const gate0 = W / 2 - 1.6,
    gate1 = W / 2 + 1.6;
  const cloth = ['#C4161C', '#F2C230', '#E25A1C', '#B0237A', '#F5E6C8'];
  for (let x = 0.4; x < W - 1.2; x += 2.5) {
    if (x + 2.2 > gate0 && x < gate1) continue;
    e.box(x, 0, -1.6, 2.1, 0.8, 0.9, '#6E4B2E', 'inner');
    e.solid(x, -1.6, 2.1, 0.9, 0, 0.9);
    for (let k = 0; k < 4; k++)
      e.box(
        x + 0.1 + k * 0.5,
        0.8,
        -1.55,
        0.45,
        0.12,
        0.8,
        cloth[(k + Math.floor(x)) % cloth.length]!,
        'inner',
      );
    // Chunri and framed pictures on the back rack, marigold garlands from the eaves.
    e.skin(x, 0.9, -2.8, 2.1, 1.9, art.goods, '#ffffff', 'innerPaint');
    for (let k = 0; k < 4; k++)
      e.box(
        x + 0.2 + k * 0.5,
        1.4,
        -0.25,
        0.08,
        1.4 + rand() * 0.3,
        0.08,
        k % 2 ? '#F29B1F' : '#E9C21E',
        'inner',
      );
    for (let k = 0; k < 3; k++)
      e.box(
        x + 0.25 + k * 0.62,
        1.1,
        -0.6,
        0.5,
        1.6,
        0.04,
        cloth[(k * 2 + Math.floor(x)) % cloth.length]!,
        'inner',
      );
  }
  // Bamboo poles with saffron flags standing up through the tarp.
  for (let i = 0; i < 7; i++) {
    const x = 0.8 + (i * (W - 1.6)) / 6;
    const top = 5.2 + rand() * 1.4;
    e.cylinder(x, 0, -1.0 - rand() * 4, 0.04, top, '#B8A060', 6);
    flag(e, x + 0.02, top, -3, 0.9, 0.55, SAFFRON);
  }
  // The temple's red name board on two posts at the north end of the market front.
  e.box(0.4, 0, 0.6, 0.12, 4.9, 0.12, '#4a4a4a');
  e.box(4.8, 0, 0.6, 0.12, 4.9, 0.12, '#4a4a4a');
  e.solid(0.4, 0.6, 4.52, 0.12, 0, 4.9);
  e.sign(0.45, 3.75, 0.72, 4.6, 1.05, skin('rk_name'), '#7d0e12');
  for (const x of [W * 0.2, W * 0.5, W * 0.8]) {
    const p = e.world(x, -1.2);
    lamps.push(new THREE.Vector3(p.x, eaves - 0.1, p.y));
  }
  return { front: f, width: W, depth: D };
}

/** Yellow boundary wall with yellow sheeting and a blue gate, east of the temple on the lane. */
function boundary(B: Buckets, col: CollisionWorld | null, from: P, to: P) {
  const e = new Elev(new Face(to, from), B, col); // faces north, onto the lane
  const W = e.W;
  const gate = 3.2;
  e.box(0, 0, -0.25, W - gate, 1.8, 0.25, YELLOW);
  e.box(0, 1.8, -0.2, W - gate, 0.95, 0.06, '#E6B422');
  for (let x = 0; x < W - gate; x += 0.25) e.box(x, 1.8, -0.15, 0.08, 0.95, 0.03, '#C99A18');
  e.box(W - gate - 0.4, 0, -0.3, 0.45, 2.9, 0.4, YELLOW);
  e.solid(0, -0.3, W - gate, 0.35, 0, 2.8);
  // Blue sheet gate, shut.
  e.box(W - gate + 0.05, 0.05, -0.2, gate - 0.1, 2.4, 0.06, '#3E6EA8');
  for (let x = W - gate + 0.2; x < W - 0.1; x += 0.3)
    e.box(x, 0.05, -0.15, 0.06, 2.4, 0.03, '#335D90');
  e.solid(W - gate, -0.25, gate, 0.15, 0, 2.5);
}

export interface MandirBuild {
  group: THREE.Group;
  replaced: Set<string>;
  lamps: THREE.Vector3[];
  /** Label height (top of the shikhara). */
  top: number;
}

export function buildRadhaKrishnaMandir(
  buildings: readonly BuildingRecord[],
  map: THREE.Texture,
  collider: CollisionWorld | null,
): MandirBuild | null {
  const templeRec = buildings.find((b) => b.id.startsWith(TEMPLE));
  if (!templeRec) return null;
  const group = new THREE.Group();
  group.name = 'radha-krishna-mandir';
  const B = new Buckets();
  const rand = mulberry32(2079);
  const lamps: THREE.Vector3[] = [];
  const replaced = new Set([templeRec.id]);
  temple(templeRec, B, collider);
  const marketRec = buildings.find((b) => b.id.startsWith(MARKET));
  if (marketRec) {
    market(marketRec, B, collider, rand, lamps);
    replaced.add(marketRec.id);
  }
  boundary(B, collider, v(103.4, 349.2), v(113.5, 350.8));
  group.add(...B.meshes(map, 'radha-krishna-mandir'));

  // Coconut palms at either end of the market, a broad tree behind the boundary wall.
  const props = new Props(collider);
  const palm = palmGeometry();
  for (const [x, z, yaw] of [
    [88.6, 348.4, 0.4],
    [88.4, 366.2, 2.1],
  ] as const) {
    props.add(palm, x, z, yaw, undefined, 1.35);
    props.solidCircle(x, z, 0.3, 4);
  }
  props.add(trunkGeometry(), 107.5, 352.8, 0, undefined, 1.6);
  props.add(crownGeometry().scale(1.4, 1.2, 1.4), 107.5, 352.8, 0, '#3F6A2C', 1.6, 1.6);
  props.solidCircle(107.5, 352.8, 0.35);
  const trees = props.mesh('Radha Krishna Mandir palms');
  if (trees) group.add(trees);
  return { group, replaced, lamps, top: 6.6 + 0.95 + 6.8 + 1.0 };
}
