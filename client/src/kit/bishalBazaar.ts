import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import {
  board,
  loadBoardAtlas,
  packBoards,
  plain,
  slotSkin,
  type BoardDef,
} from './aitabareBoards';
import { Props, yawAlong } from './aitabarePath';
import { art, Buckets, Elev, Face, Lot, v, type P, type Skin } from './chowkKit';
import { mulberry32 } from './random';
import {
  motorbikeGeometry,
  personBodyGeometry,
  personHeadGeometry,
  poleGeometry,
  tempoGeometry,
} from './streetKit';

/**
 * The clothing quarter on the Mahendra Highway west of the chowk, from the owner's Street
 * View captures (Dec 2026; reference only, nothing copied):
 *
 * - Bishal Bazaar (बिशाल बजार), north of the highway: a long one-storey arcade under one
 *   green board, clothes stalls and shutters behind square white pillars, motorbikes and
 *   green e-rickshaws in front, and a covered lane into the 65 m deep market hall where
 *   the stalls carry on.
 * - The CG building just east of it: blue reflective curtain wall in three bays between
 *   silver fins and floor bands, a blue ground-floor fascia with the red CG logo.
 * - National Galli (नेशनल गल्ली), opposite: a narrow lane south off the highway between
 *   four- and five-storey blocks, kurtas and saris hung out over every shopfront, mannequins
 *   on the step, red balcony fronts, tin awnings and a tangle of wires overhead.
 *
 * Shop names in the Galli are generic (no real business names on filler boards); the
 * landmarks' own signs carry their real names.
 */

const BAZAAR = '29d38f52';
const CG = 'f9b8c54e';
/** National Galli centreline (OSM lane south off the highway, scene metres). */
const GALLI: readonly P[] = [v(-91, -9), v(-91, 0), v(-92, 6), v(-95, 50), v(-96, 57)];

const KURTA = [
  '#d23a6e',
  '#f2a7c3',
  '#7a1f3d',
  '#1f8a8a',
  '#e8c547',
  '#3d5fb0',
  '#e46a2e',
  '#efe4d2',
  '#9b59b6',
  '#c0392b',
  '#2e8b57',
  '#f5f0e6',
];

// ---------------------------------------------------------------- boards

const GALLI_BOARDS = [
  'g_fashion',
  'g_kurta',
  'g_saree',
  'g_kids',
  'g_boutique',
  'g_ready',
  'g_cosmetic',
  'g_shoes',
  'g_tailor',
  'g_ladies',
] as const;

export const BAZAAR_BOARDS: Record<string, BoardDef> = {
  // The long green board over the arcade: the name twice, white on green.
  bb_front: board(20.5, 1.28, (p) => {
    p.fill('#1d7a3e');
    p.frame('#e9efe6', 0.05);
    p.rect(0, 0.84, 1, 0.08, '#14592c');
    for (const x of [0.25, 0.75])
      p.text('बिशाल बजार', {
        x,
        y: 0.47,
        size: 0.62,
        color: '#ffffff',
        font: 'deva',
        maxW: 0.42,
        stroke: '#0f4a23',
      });
    p.circle(0.5, 0.47, 0.12, '#f3d250');
  }),
  bb_lane: plain(3.4, 0.55, '#b3262a', '#ffffff', 'बिशाल बजार भित्र', {
    font: 'deva',
    border: '#f3d250',
  }),
  cg_fascia: board(11.6, 0.84, (p) => {
    p.fill('#1c3f8f');
    p.rect(0.03, 0.1, 0.085, 0.8, '#d7262e');
    p.text('CG', { x: 0.0725, size: 0.62, color: '#ffffff', maxW: 0.075 });
    p.text('DIGITAL', { x: 0.34, size: 0.58, color: '#ffffff', maxW: 0.36 });
    p.rect(0.56, 0.2, 0.004, 0.6, '#9fb6e6');
    p.text('ELECTRONICS · MOBILES · APPLIANCES', {
      x: 0.78,
      size: 0.3,
      color: '#dfe8fa',
      maxW: 0.4,
      weight: 600,
    });
  }),
  g_fashion: plain(2.8, 0.6, '#c8282d', '#ffffff', 'फेसन हाउस', {
    font: 'deva',
    sub: 'LADIES & GENTS WEAR',
  }),
  g_kurta: plain(2.8, 0.6, '#6d1730', '#f4d06a', 'कुर्ता सुरुवाल सेन्टर', {
    font: 'deva',
    border: '#f4d06a',
  }),
  g_saree: plain(2.8, 0.6, '#e2457a', '#ffffff', 'साडी तथा लेहेंगा', {
    font: 'deva',
    sub: 'SAREE · LEHENGA · KURTI',
  }),
  g_kids: plain(2.8, 0.6, '#f2cf2b', '#1d4f9c', 'KIDS WEAR', {
    sub: 'बच्चाहरूको कपडा',
    subColor: '#c8282d',
  }),
  g_boutique: plain(2.8, 0.6, '#1d1f22', '#e3bb4f', 'BOUTIQUE & TAILORS', {
    border: '#e3bb4f',
    font: 'serif',
  }),
  g_ready: plain(2.8, 0.6, '#1d4f9c', '#ffffff', 'रेडिमेड कपडा पसल', { font: 'deva' }),
  g_cosmetic: plain(2.8, 0.6, '#2f9b55', '#ffffff', 'कस्मेटिक तथा गिफ्ट', { font: 'deva' }),
  g_shoes: plain(2.8, 0.6, '#e86f24', '#ffffff', 'जुत्ता चप्पल पसल', { font: 'deva' }),
  g_tailor: plain(2.8, 0.6, '#f3f2ee', '#8e1b1f', 'टेलर्स एण्ड ड्रेसेस', {
    font: 'deva',
    border: '#8e1b1f',
  }),
  g_ladies: plain(2.8, 0.6, '#9b2d8a', '#ffffff', 'LADIES COLLECTION', {
    sub: 'कुर्ती · लेगिन्स · दुपट्टा',
  }),
  g_salon: plain(2.8, 0.6, '#f4f3ef', '#b0237a', 'UNISEX BEAUTY PARLOUR', { border: '#b0237a' }),
  g_mobile: plain(2.8, 0.6, '#f2cf2b', '#1d1f22', 'MOBILE & ACCESSORIES', {
    sub: 'मोबाइल रिपेयर',
    subColor: '#c8282d',
  }),
  // ---------------------------------------------------------------- Radha Krishna Mandir
  // The temple's own red name board (owner's capture, 2026): white lettering, address below.
  rk_name: board(4.6, 1.05, (p) => {
    p.fill('#c4161c');
    p.frame('#f6d24a', 0.05);
    p.text('श्री राधा कृष्ण शिव मन्दिर', {
      y: 0.4,
      size: 0.46,
      color: '#ffffff',
      font: 'deva',
      maxW: 0.9,
    });
    p.text('इटहरी-८, सुनसरी', { y: 0.79, size: 0.22, color: '#fbe7a0', font: 'deva' });
  }),
  rk_puja: plain(3.2, 0.62, '#f4d02c', '#b3171d', 'पूजा सामग्री भण्डार', {
    font: 'deva',
    border: '#7a2f8f',
  }),
  // Round medallions in the gables: sacred symbols painted in the temple's colours.
  rk_om: board(1, 1, (p) => {
    p.fill('#f2c230');
    p.circle(0.5, 0.5, 0.48, '#d0662a');
    p.circle(0.5, 0.5, 0.41, '#fff3d6');
    p.text('ॐ', { y: 0.54, size: 0.62, color: '#c4161c', font: 'deva' });
  }),
  rk_krishna: board(1, 1, (p) => {
    p.fill('#f2c230');
    p.circle(0.5, 0.5, 0.48, '#d0662a');
    p.circle(0.5, 0.5, 0.41, '#1f5fa8');
    // Peacock feather: the eye in gold, blue and green.
    p.circle(0.5, 0.36, 0.17, '#2e8b57');
    p.circle(0.5, 0.36, 0.12, '#e8b83a');
    p.circle(0.5, 0.36, 0.07, '#1b3f8f');
    p.rect(0.49, 0.5, 0.02, 0.18, '#e8b83a');
    p.text('राधे कृष्ण', { y: 0.78, size: 0.14, color: '#ffffff', font: 'deva', maxW: 0.6 });
  }),
  rk_shiva: board(1, 1, (p) => {
    p.fill('#f2c230');
    p.circle(0.5, 0.5, 0.48, '#d0662a');
    p.circle(0.5, 0.5, 0.41, '#fff3d6');
    // Trishul: shaft and three prongs.
    p.rect(0.485, 0.2, 0.03, 0.52, '#5a3d8a');
    p.rect(0.36, 0.42, 0.28, 0.03, '#5a3d8a');
    p.rect(0.36, 0.26, 0.03, 0.17, '#5a3d8a');
    p.rect(0.61, 0.26, 0.03, 0.17, '#5a3d8a');
    p.text('ॐ नमः शिवाय', { y: 0.8, size: 0.11, color: '#c4161c', font: 'deva', maxW: 0.6 });
  }),
};

const PACK = packBoards(BAZAAR_BOARDS);
export const skin = (key: string): Skin => slotSkin(PACK, key);

export function loadBazaarBoards(anisotropy: number) {
  return loadBoardAtlas(BAZAAR_BOARDS, PACK, anisotropy);
}

// ---------------------------------------------------------------- helpers

const flat = (pts: P[]) => pts.flatMap((p) => [p.x, p.y]);

function mass(
  B: Buckets,
  col: CollisionWorld | null,
  pts: P[],
  y0: number,
  y1: number,
  colour: string,
) {
  if (pts.length < 3) return;
  B.extrude(pts, y0, y1, colour);
  col?.addRing(flat(pts), y0, y1);
}

/** A wall from a to b whose outward side faces `towards` (a world direction). */
function faceToward(a: P, b: P, towards: P) {
  const f = new Face(a, b);
  return f.out.dot(towards) >= 0 ? f : new Face(b, a);
}

/** Kurtas and tops on a rail: a row of thin hanging garments, as over every Galli shop. */
function garmentRail(e: Elev, x: number, y: number, z: number, w: number, rand: () => number) {
  e.box(x, y, z - 0.02, w, 0.04, 0.04, '#6a6a66', 'inner');
  const n = Math.max(2, Math.floor(w / 0.48));
  for (let i = 0; i < n; i++) {
    const h = 0.8 + rand() * 0.45;
    const gx = x + 0.06 + (i * (w - 0.5)) / Math.max(1, n - 1);
    e.box(
      gx,
      y - h,
      z - 0.03 + (rand() - 0.5) * 0.05,
      0.4,
      h,
      0.05,
      KURTA[Math.floor(rand() * KURTA.length)]!,
      'inner',
    );
  }
}

/** Mannequins in kurtas on the shop step. */
function mannequins(
  props: Props,
  e: Elev,
  x: number,
  w: number,
  z: number,
  yaw: number,
  rand: () => number,
) {
  const body = personBodyGeometry(),
    head = personHeadGeometry();
  const n = Math.max(1, Math.floor(w / 0.9));
  for (let i = 0; i < n; i++) {
    const p = e.world(x + 0.4 + i * 0.85, z);
    props.add(body, p.x, p.y, yaw, KURTA[Math.floor(rand() * KURTA.length)], 1.02);
    props.add(head, p.x, p.y, yaw, undefined, 1.02);
  }
}

// ---------------------------------------------------------------- Bishal Bazaar

function bishalBazaar(
  b: BuildingRecord,
  B: Buckets,
  col: CollisionWorld | null,
  props: Props,
  rand: () => number,
  lamps: THREE.Vector3[],
) {
  const lot = new Lot(b.polys[0]![0]!);
  const front = lot.face([0, 1]); // the highway side, south
  const e = new Elev(front, B, col);
  const W = e.W;
  const ARC = 2.4; // arcade depth under the board
  const laneW = 3.6;
  const lane0 = W / 2 - laneW / 2,
    lane1 = lane0 + laneW;
  const depth = lot.depthAt(front, W / 2);
  const CREAM = '#e6e2d6';

  // Market blocks either side of the central lane: one tall storey at the front, a higher
  // hall roof behind, under blue-grey tin.
  for (const half of [front.before(lot.ring, lane0), front.after(lot.ring, lane1)]) {
    mass(B, col, front.behind(half, ARC), 0, 4.9, CREAM);
    const hall = front.behind(half, 11);
    mass(B, col, hall, 4.9, 6.6, '#cfcbbf');
    B.extrude(hall, 6.6, 6.72, '#6f7f88');
  }

  // Arcade floor, ceiling slab, parapet, the green board.
  e.box(0, 0, -ARC, W, 0.15, ARC + 0.2, '#aaa69b');
  e.floor(0, -ARC, W, ARC + 0.2, 0.15);
  e.box(0, 3.25, -ARC, W, 0.22, ARC + 0.1, '#d3cec2');
  e.box(-0.08, 3.22, -0.05, W + 0.16, 1.5, 0.2, '#155d30');
  e.skin(0.05, 3.33, 0.152, W - 0.1, 1.28, skin('bb_front'));
  e.box(-0.08, 4.72, -ARC, W + 0.16, 0.32, ARC + 0.18, '#eeebe3');

  // Square white pillars every ~3.4 m, none in the lane mouth.
  const step = (W - 0.42) / Math.max(1, Math.round((W - 0.42) / 3.4));
  const pillars: number[] = [];
  for (let x = 0; x <= W - 0.41; x += step)
    if (x + 0.42 < lane0 - 0.1 || x > lane1 + 0.1) pillars.push(x);
  pillars.push(lane0 - 0.42, lane1);
  for (const x of pillars) {
    e.box(x, 0.15, -0.5, 0.42, 3.1, 0.42, '#e3e0d8');
    e.solid(x, -0.5, 0.42, 0.42, 0, 3.25);
  }

  // Shopfronts at the back of the arcade: mostly open clothes stalls, a few shutters down.
  const yaw = yawAlong(front.dir.x, front.dir.y);
  const facing = yawAlong(front.out.x, front.out.y); // people's local +x is where they look
  const bays = [...new Set(pillars)].sort((a, b) => a - b);
  for (let i = 0; i < bays.length - 1; i++) {
    const x0 = bays[i]! + 0.42,
      x1 = bays[i + 1]!;
    if (x0 >= lane0 - 0.5 && x1 <= lane1 + 0.5) continue; // the lane
    const w = x1 - x0;
    if (w < 0.8) continue;
    if (rand() < 0.2) {
      e.shutter(
        x0 + 0.05,
        0.15,
        -ARC + 0.02,
        w - 0.1,
        2.9,
        ['#8f969b', '#6f7f8f', '#9a8f7a'][i % 3]!,
      );
      continue;
    }
    e.skin(x0 + 0.05, 0.15, -ARC + 0.02, w - 0.1, 2.95, art.clothes, '#ffffff', 'innerPaint');
    garmentRail(e, x0 + 0.1, 3.0, -ARC + 0.55, w - 0.2, rand);
    garmentRail(e, x0 + 0.1, 2.95, -0.75, w - 0.2, rand);
    // Folded stock on a low table at the stall front.
    e.box(x0 + 0.3, 0.15, -1.35, w - 0.6, 0.72, 0.6, '#7a5a3c', 'inner');
    for (let k = 0; k < 4; k++)
      e.box(
        x0 + 0.38 + k * ((w - 0.9) / 4),
        0.87,
        -1.3,
        (w - 0.9) / 4 - 0.05,
        0.14,
        0.5,
        KURTA[(i * 4 + k) % KURTA.length]!,
        'inner',
      );
    e.solid(x0 + 0.3, -1.35, w - 0.6, 0.6, 0, 0.9);
    if (rand() < 0.5) mannequins(props, e, x0 + 0.2, w - 0.4, -1.75, facing, rand);
  }

  // The covered lane into the market: translucent roof, stalls down both walls.
  e.box(lane0, 0, -depth + 0.4, laneW, 0.12, depth - 0.4, '#9c988e');
  e.floor(lane0, -depth + 0.4, laneW, depth - 0.4, 0.12);
  e.box(lane0 - 0.2, 4.85, -depth + 0.4, laneW + 0.4, 0.05, depth - 0.4 - ARC, '#b9c7c3');
  e.sign(lane0 + 0.1, 2.75, -0.35, laneW - 0.2, 0.45, skin('bb_lane'), '#7c1c1f');
  e.zone(lane0, -depth + 0.4, laneW, depth - 0.4, 'zone.bazaar');
  for (const [x, inward] of [
    [lane0, 1],
    [lane1, -1],
  ] as const) {
    const a = front.at(x * e.scale, -ARC - 0.2),
      bb = front.at(x * e.scale, -depth + 0.6);
    const wall = new Elev(faceToward(a, bb, front.dir.clone().multiplyScalar(inward)), B, col);
    for (let s = 0.4; s < wall.W - 3; s += 3.3) {
      if (rand() < 0.15) {
        wall.shutter(s, 0, 0.02, 2.9, 2.7, '#8f969b');
        continue;
      }
      wall.skin(
        s,
        0.12,
        0.02,
        2.9,
        2.75,
        rand() < 0.8 ? art.clothes : art.goods,
        '#ffffff',
        'innerPaint',
      );
      garmentRail(wall, s + 0.05, 2.85, 0.45, 2.8, rand);
      wall.box(s, 2.95, 0, 3.0, 0.08, 0.9, '#7d8a8f');
    }
  }

  // Bikes nose-in along the front and two green e-rickshaws waiting at the kerb.
  const bike = motorbikeGeometry(),
    tempo = tempoGeometry();
  const nose = yawAlong(-front.out.x, -front.out.y);
  const tints = ['#b3262a', '#1b1d20', '#1f4f9a', '#7d8288', '#1b1d20', '#a3a6aa', '#2b2b2b'];
  for (let x = 0.8; x < W - 0.6; x += 0.95 + rand() * 0.4) {
    if (x > lane0 - 0.4 && x < lane1 + 0.4) continue;
    if (rand() < 0.25) continue;
    const p = e.world(x, 1.6 + rand() * 0.3);
    props.add(
      bike,
      p.x,
      p.y,
      nose + (rand() - 0.5) * 0.3,
      tints[Math.floor(rand() * tints.length)],
    );
  }
  col?.addRing(e.rect(0.5, 0.9, lane0 - 0.9, 1.4), 0, 1.1);
  col?.addRing(e.rect(lane1 + 0.4, 0.9, W - lane1 - 0.9, 1.4), 0, 1.1);
  for (const x of [W * 0.18, W * 0.8]) {
    const p = e.world(x, 4.4);
    props.add(tempo, p.x, p.y, yaw, '#2f8f4e');
    props.solidBox(p.x, p.y, 1.4, 0.7, yaw, 1.8);
  }
  // Tube lights under the arcade slab, every other bay.
  for (let x = 2; x < W - 1; x += 4.2) {
    const p = e.world(x, -1.2);
    lamps.push(new THREE.Vector3(p.x, 3.1, p.y));
  }
}

// ---------------------------------------------------------------- CG building

function cgBuilding(b: BuildingRecord, B: Buckets, col: CollisionWorld | null) {
  const lot = new Lot(b.polys[0]![0]!);
  const front = lot.face([0, 1]);
  const e = new Elev(front, B, col);
  const W = e.W;
  const H = 16.8,
    G = 4.3,
    floors = 4;
  const fh = (H - 0.9 - G) / floors;
  const SILVER = '#c3c8cc';
  mass(B, col, lot.ring, 0, H, '#bfc2c1');

  // Ground floor: electronics showroom glass, the entrance, a shutter.
  const bw = (W - 1.0) / 3;
  for (let i = 0; i < 3; i++) {
    const x = 0.5 + i * bw;
    if (i === 2) e.shutter(x + 0.1, 0, 0.03, bw - 0.2, 3.1, '#c9ccce');
    else {
      e.skin(x + 0.1, 0.25, 0.03, bw - 0.2, 2.85, art.goods, '#ffffff', 'innerPaint');
      for (let k = 0; k <= 3; k++)
        e.box(x + 0.08 + (k * (bw - 0.2)) / 3, 0.25, 0.05, 0.06, 2.85, 0.06, '#9aa0a4');
      e.box(x + 0.1, 0.2, 0.04, bw - 0.2, 0.08, 0.1, '#9aa0a4');
    }
  }
  for (const x of [0, W - 0.5, 0.5 + bw - 0.2, 0.5 + 2 * bw - 0.2])
    e.box(x, 0, 0, x === 0 || x === W - 0.5 ? 0.5 : 0.4, G, 0.32, '#d4d6d6');
  e.box(0.9, 0, 0.35, 2.0, 0.16, 1.0, '#8c8a85'); // step at the entrance
  // Blue fascia with the CG board.
  e.box(-0.05, 3.25, 0, W + 0.1, 1.05, 0.42, '#1c3f8f');
  e.skin(0.2, 3.355, 0.422, W - 0.4, 0.84, skin('cg_fascia'));

  // Curtain wall: three blue-glass bays between silver fins, floor bands across.
  const fins = [0, W / 3 - 0.2, (2 * W) / 3 - 0.2, W - 0.75];
  for (let i = 0; i < fins.length; i++) {
    const fw = i === 0 || i === fins.length - 1 ? 0.75 : 0.4;
    e.box(fins[i]!, G, -0.05, fw, H - G + 0.4, 0.62, SILVER);
    if (i < fins.length - 1) {
      const x0 = fins[i]! + fw,
        x1 = fins[i + 1]!;
      e.glass(
        x0 + 0.04,
        G + 0.25,
        0.14,
        x1 - x0 - 0.08,
        H - 0.9 - G - 0.3,
        3,
        floors * 2,
        art.blueGlass,
        '#8d969c',
        '#7fa4dc',
      );
    }
  }
  for (let k = 1; k < floors; k++) e.box(0, G + k * fh - 0.15, 0.12, W, 0.3, 0.36, '#b9bfc4');
  e.box(-0.1, H - 0.9, -0.1, W + 0.2, 1.05, 0.72, '#cbd0d3');
  e.tank(W * 0.25, H, -4);
  e.tank(W * 0.62, H, -5.5);
  e.box(W * 0.1, H, -9, 2.4, 2.4, 2.6, '#bfc2c1'); // stair head

  // West wall above the bazaar roof: plain windows near the street end.
  const west = lot.face([-1, 0]);
  const ew = new Elev(west, B, col);
  const nearEnd =
    west.at(0, 0).distanceTo(front.at(W / 2, 0)) <
    west.at(west.width, 0).distanceTo(front.at(W / 2, 0));
  for (let k = 0; k < floors; k++)
    for (let j = 0; j < 5; j++) {
      const x = nearEnd ? 2 + j * 4 : ew.W - 3.5 - j * 4;
      ew.window(x, G + k * fh + 0.8, 0, 1.4, 1.4, { surround: '#d4d4d0', tint: '#cfe0ea' });
    }
}

// ---------------------------------------------------------------- National Galli

/** Nearest point on the Galli centreline, with its direction. */
function laneAt(p: P) {
  let best = { d: Infinity, q: GALLI[0]!, dir: v(0, 1), s: 0 };
  let s0 = 0;
  for (let i = 0; i < GALLI.length - 1; i++) {
    const a = GALLI[i]!,
      b = GALLI[i + 1]!;
    const ab = b.clone().sub(a),
      len = ab.length();
    const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / (len * len), 0, 1);
    const q = a.clone().addScaledVector(ab, t);
    const d = q.distanceTo(p);
    if (d < best.d) best = { d, q, dir: ab.normalize(), s: s0 + t * len };
    s0 += len;
  }
  return best;
}

const WALLS = [
  '#a7aaa6',
  '#d9d3c2',
  '#e3db9e',
  '#8fa7bb',
  '#cfd8cc',
  '#b9bdb8',
  '#e7e2d6',
  '#c9b79a',
];

function galliBlock(
  b: BuildingRecord,
  face: Face,
  B: Buckets,
  col: CollisionWorld | null,
  props: Props,
  rand: () => number,
  tops: THREE.Vector3[],
) {
  const H = Math.max(b.h, 10.5);
  const G = 3.3,
    fh = 3.0;
  const floors = Math.max(2, Math.floor((H - 0.8 - G) / fh) + 1);
  const wall = WALLS[Math.floor(rand() * WALLS.length)]!;
  const pts = new Lot(b.polys[0]![0]!).ring;
  mass(B, col, pts, 0, G + (floors - 1) * fh + 0.9, wall);
  const e = new Elev(face, B, col);
  const W = e.W;
  const facing = yawAlong(face.out.x, face.out.y);

  // Ground floor: shop bays of about three metres.
  const n = Math.max(1, Math.round(W / 3.1));
  const bw = W / n;
  for (let i = 0; i < n; i++) {
    const x = i * bw;
    e.box(x, 0, -0.05, 0.3, G, 0.35, wall); // pier
    const roll = rand();
    const sx = x + 0.35,
      sw = bw - 0.45;
    if (roll < 0.14) {
      e.shutter(sx, 0, 0.02, sw, 2.6, ['#8f969b', '#4f7fa8', '#9a8f7a'][i % 3]!);
    } else {
      const salon = roll > 0.9;
      e.skin(
        sx,
        0.05,
        0.02,
        sw,
        2.55,
        salon ? art.salon : roll > 0.8 ? art.goods : art.clothes,
        '#ffffff',
        'innerPaint',
      );
      if (!salon && roll < 0.8) {
        garmentRail(e, sx, 2.5, 0.55, sw, rand);
        if (rand() < 0.6) mannequins(props, e, sx, sw, 0.85, facing, rand);
      }
    }
    const key =
      roll > 0.9
        ? 'g_salon'
        : roll > 0.8
          ? 'g_mobile'
          : GALLI_BOARDS[Math.floor(rand() * GALLI_BOARDS.length)]!;
    e.sign(sx, 2.62, 0.08, sw, 0.6, skin(key));
    if (rand() < 0.5)
      e.awning(x + 0.1, 2.58, 0.1, bw - 0.2, 0.9, rand() < 0.5 ? '#9e3b33' : '#5d7f9e');
  }
  e.box(0, G - 0.12, -0.02, W, 0.18, 0.5, '#b4b0a6'); // slab edge over the shops

  // Upper floors: cantilevered balconies (red fronts or rails), windows, a glass strip.
  const style = rand();
  const red = style < 0.4;
  const glassStrip = style > 0.75;
  for (let k = 1; k < floors; k++) {
    const y = G + (k - 1) * fh;
    e.box(0, y - 0.12, 0, W, 0.18, 0.95, '#c8c3b8');
    e.solid(0, 0, W, 0.95, y - 0.12, y + 1.2);
    if (red) e.box(0, y + 0.05, 0.82, W, 0.95, 0.12, '#a8323a');
    else
      e.railing(0.05, y + 0.06, 0.88, W - 0.1, 0.95, '#3e4245', rand() < 0.5 ? 'bars' : 'baluster');
    if (glassStrip)
      e.glass(W * 0.35, y + 0.3, 0.05, W * 0.3, fh - 0.45, 2, 1, art.blueGlass, '#8d969c');
    for (let i = 0; i < Math.max(1, Math.round(W / 3.4)); i++) {
      const x = 0.5 + i * 3.4;
      if (glassStrip && x + 1.6 > W * 0.33 && x < W * 0.67) continue;
      if (x + 1.6 > W - 0.3) break;
      e.window(x, y + 0.75, 0, 1.6, 1.5, {
        surround: '#d8d2c4',
        grille: rand() < 0.4 ? '#3a3f44' : undefined,
        tint: '#cfdce4',
      });
    }
    if (rand() < 0.3) e.box(W * 0.7, y + 1.0, 1.0, 0.9, 0.6, 0.5, '#e8e8e2'); // AC unit
  }
  e.box(-0.02, G + (floors - 1) * fh + 0.4, -0.1, W + 0.04, 0.55, 0.3, '#b6b2a8'); // parapet coping
  for (const x of [0.3, W - 0.3]) {
    const p = e.world(x, 0.6);
    tops.push(new THREE.Vector3(p.x, G + 1.5 + rand() * 2.5, p.y));
  }
}

function galli(
  buildings: readonly BuildingRecord[],
  B: Buckets,
  col: CollisionWorld | null,
  props: Props,
  rand: () => number,
  replaced: Set<string>,
  lamps: THREE.Vector3[],
) {
  const tops: THREE.Vector3[] = [];
  for (const b of buildings) {
    if (replaced.has(b.id) || b.h < 4) continue; // kiosks and walls stay as they are
    const lot = new Lot(b.polys[0]![0]!);
    let best: Face | null = null,
      bestD = 7;
    for (const f of lot.edges()) {
      if (f.width < 3) continue;
      const mid = f.at(f.width / 2, 0);
      const lane = laneAt(mid);
      const toLane = lane.q.clone().sub(mid);
      if (lane.d < bestD && Math.abs(f.dir.dot(lane.dir)) > 0.85 && f.out.dot(toLane) > 0) {
        best = f;
        bestD = lane.d;
      }
    }
    if (!best) continue;
    galliBlock(b, best, B, col, props, rand, tops);
    replaced.add(b.id);
  }

  // Wires: across the lane between facing blocks, and along each side.
  const sideOf = (p: THREE.Vector3) => {
    const l = laneAt(v(p.x, p.z));
    return Math.sign(l.dir.x * (p.z - l.q.y) - l.dir.y * (p.x - l.q.x)) || 1;
  };
  const along = (p: THREE.Vector3) => laneAt(v(p.x, p.z)).s;
  const sides = [tops.filter((p) => sideOf(p) > 0), tops.filter((p) => sideOf(p) < 0)].map((s) =>
    s.sort((a, b) => along(a) - along(b)),
  );
  for (const side of sides)
    for (let i = 0; i < side.length - 1; i++)
      for (let k = 0; k < 3; k++) {
        const lift = new THREE.Vector3(0, k * 0.25, 0);
        props.wire(side[i]!.clone().add(lift), side[i + 1]!.clone().add(lift), 0.3 + rand() * 0.4);
      }
  const [west, east] = sides as [THREE.Vector3[], THREE.Vector3[]];
  for (const a of west) {
    const near = east.filter((p) => Math.abs(along(p) - along(a)) < 14);
    for (const bnd of near.slice(0, 3))
      props.wire(a, bnd.clone().setY(bnd.y + rand() * 1.2), 0.5 + rand() * 0.8);
  }

  // Concrete poles at the lane edge, bikes parked in clusters, people shopping.
  const pole = poleGeometry(),
    bike = motorbikeGeometry(),
    body = personBodyGeometry(),
    head = personHeadGeometry();
  const at = (s: number, offset: number) => {
    let acc = 0;
    for (let i = 0; i < GALLI.length - 1; i++) {
      const a = GALLI[i]!,
        b = GALLI[i + 1]!,
        len = a.distanceTo(b);
      if (acc + len >= s || i === GALLI.length - 2) {
        const dir = b.clone().sub(a).normalize();
        const p = a
          .clone()
          .addScaledVector(dir, Math.min(len, s - acc))
          .add(v(-dir.y, dir.x).multiplyScalar(offset));
        return { p, dir };
      }
      acc += len;
    }
    return { p: GALLI[0]!.clone(), dir: v(0, 1) };
  };
  for (const s of [10, 34, 58]) {
    const { p, dir } = at(s, s === 34 ? -2.7 : 2.7);
    props.add(pole, p.x, p.y, yawAlong(dir.x, dir.y));
    lamps.push(new THREE.Vector3(p.x, 6.4, p.y));
    props.solidCircle(p.x, p.y, 0.2, 9);
  }
  const tints = ['#b3262a', '#1b1d20', '#1f4f9a', '#7d8288', '#1b1d20', '#a3a6aa'];
  for (let s = 6; s < 62; s += 1 + rand() * 2.5) {
    if (rand() < 0.45) continue;
    const side = rand() < 0.5 ? -1 : 1;
    const { p, dir } = at(s, side * 2.1);
    const yaw = yawAlong(-dir.y * side, dir.x * side) + (rand() - 0.5) * 0.4;
    props.add(bike, p.x, p.y, yaw, tints[Math.floor(rand() * tints.length)]);
    props.solidBox(p.x, p.y, 0.7, 0.25, yaw, 1.0);
  }
  for (let i = 0; i < 16; i++) {
    const { p, dir } = at(4 + rand() * 56, (rand() - 0.5) * 3.4);
    const yaw = yawAlong(dir.x, dir.y) + (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.8;
    props.add(body, p.x, p.y, yaw, KURTA[Math.floor(rand() * KURTA.length)]);
    props.add(head, p.x, p.y, yaw);
  }
}

// ---------------------------------------------------------------- entry point

export interface BazaarBuild {
  group: THREE.Group;
  replaced: Set<string>;
  /** Label heights for the landmarks built here. */
  tops: Record<string, number>;
  /** Lamp heads for the night street lights (Galli poles, bazaar arcade). */
  lamps: THREE.Vector3[];
}

export function buildBishalBazaar(
  buildings: readonly BuildingRecord[],
  map: THREE.Texture,
  collider: CollisionWorld | null,
): BazaarBuild {
  const group = new THREE.Group();
  group.name = 'bishal-bazaar-district';
  const B = new Buckets();
  const props = new Props(collider);
  const rand = mulberry32(2081);
  const replaced = new Set<string>();
  const tops: Record<string, number> = {};
  const lamps: THREE.Vector3[] = [];
  const bazaar = buildings.find((b) => b.id.startsWith(BAZAAR));
  if (bazaar) {
    bishalBazaar(bazaar, B, collider, props, rand, lamps);
    replaced.add(bazaar.id);
    tops.bishal_bazaar = 5;
  }
  const cg = buildings.find((b) => b.id.startsWith(CG));
  if (cg) {
    cgBuilding(cg, B, collider);
    replaced.add(cg.id);
    tops.cg_building = 17;
  }
  galli(buildings, B, collider, props, rand, replaced, lamps);
  tops.national_galli = 6;
  group.add(...B.meshes(map, 'bishal-bazaar'));
  const life = props.mesh('Bishal Bazaar and National Galli props');
  if (life) group.add(life);
  return { group, replaced, tops, lamps };
}
