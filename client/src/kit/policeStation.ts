import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { boardSkin } from './aitabareBoards';
import { ashokaTrunk, Props, yawAlong } from './aitabarePath';
import { Buckets, Elev, Face, v } from './chowkKit';
import { mulberry32 } from './random';
import { palmGeometry, trunkGeometry } from './streetKit';

/**
 * Area Police Office, Itahari (इलाका प्रहरी कार्यालय), on the north side of the Mahendra
 * Highway east of the chowk. Modelled from the landmark Street View captures
 * (police_station_04…09, Dec 2022 – 2023), which see it across its dirt forecourt:
 *
 * - the navy name panel west of the entrance, its legend arched over the badge with
 *   स्था. २०३२ below, a white pillar either side of a ~2 m opening;
 * - behind and west of it the cream two-storey barrack block (way/1063772689) with an
 *   open first-floor verandah and a low blue tin roof;
 * - east of the opening the narrow white block (dda393aa) with blue notice boards;
 * - a tall tree in the forecourt and a spreading tree with motorbikes parked beneath.
 *
 * Not seen from the road and not modelled: the yard, the rear blocks and the lake
 * behind (Mechi Kali Pokhari is walled in on every lane; see the coverage notes).
 */

/** Mapped buildings replaced here (id prefixes). */
const BARRACKS = '6b6ffe4e';
const NOTICE_BLOCK = 'dda393aa';
/** A mapped 3 m shed in the forecourt; 06 alt and 07 front show open ground and parked vehicles there. */
const FORECOURT_SHED = '48722df8';

const CREAM = '#e3d8b9';
const CREAM_DARK = '#c9bd9c';
const WHITE = '#eceae2';
const BLUE = '#2b5c9c';
const ROOF_BLUE = '#3a6aa8';
const NAVY = '#1f2d57';

export interface PoliceBuild {
  group: THREE.Group;
  replaced: Set<string>;
}

const ringOf = (b: BuildingRecord) => b.polys[0]![0]!;

function points(ring: readonly number[]) {
  const out: THREE.Vector2[] = [];
  for (let i = 0; i < ring.length; i += 2) out.push(v(ring[i]!, ring[i + 1]!));
  return out;
}

/** A window with a blue frame and a grille, flush on a wall. */
function window_(e: Elev, x: number, y: number, w: number, h: number) {
  e.box(x - 0.08, y - 0.08, 0, w + 0.16, h + 0.16, 0.06, BLUE);
  e.box(x, y, 0.02, w, h, 0.05, '#2a2f33', 'glazing');
  for (let gx = x + 0.15; gx < x + w - 0.05; gx += 0.15)
    e.box(gx, y, 0.08, 0.025, h, 0.025, '#3a3f44');
  e.box(x - 0.12, y - 0.14, 0, w + 0.24, 0.07, 0.14, CREAM_DARK);
}

function door(e: Elev, x: number, w: number, h = 2.2) {
  e.box(x - 0.1, 0, 0, w + 0.2, h + 0.1, 0.06, BLUE);
  e.box(x, 0, 0.02, w, h, 0.06, '#24466f');
}

/**
 * Cream barrack block: two storeys on the mapped footprint, the upper one behind an open
 * verandah on the forecourt side, under a low hipped blue tin roof.
 */
function barracks(ring: readonly number[], B: Buckets, col: CollisionWorld | null) {
  const pts = points(ring);
  const ground = 3.2;
  const eaves = 6.3;
  B.extrude(pts, 0, eaves, CREAM);
  col?.addRing([...ring], 0, eaves);
  // South face: the corner nearest the highway on each side of the footprint.
  const south = [...pts]
    .sort((a, b) => b.y - a.y)
    .slice(0, 2)
    .sort((a, b) => a.x - b.x);
  const face = new Face(south[0]!, south[1]!);
  const e = new Elev(face, B, col);
  const W = e.W;
  const depth = pts.reduce((m, p) => Math.max(m, Math.abs(face.a.clone().sub(p).dot(face.out))), 0);
  const deck = 1.5;

  e.box(-0.05, 0, -0.02, W + 0.1, 0.45, 0.1, CREAM_DARK); // plinth
  door(e, W * 0.42, 1.1);
  for (const x of [0.6, W * 0.2, W * 0.66, W * 0.84]) window_(e, x, 0.95, 1.0, 1.25);
  // Verandah slab, posts, balustrade.
  e.box(-0.1, ground - 0.15, 0, W + 0.2, 0.18, deck, '#d8cdae');
  const posts = 4;
  for (let i = 0; i < posts; i++) {
    const x = 0.05 + (i * (W - 0.4)) / (posts - 1);
    e.box(x, ground, deck - 0.3, 0.28, eaves - ground, 0.28, CREAM);
  }
  e.box(0, ground + 0.03, deck - 0.16, W, 0.95, 0.1, CREAM); // low parapet wall
  e.box(-0.02, ground + 0.95, deck - 0.2, W + 0.04, 0.08, 0.18, CREAM_DARK);
  e.railing(0.05, ground + 1.03, deck - 0.12, W - 0.1, 0.25, '#486c95', 'bars');
  door(e, W * 0.18, 0.95, ground + 2.1);
  door(e, W * 0.62, 0.95, ground + 2.1);
  for (const x of [W * 0.36, W * 0.8]) window_(e, x, ground + 0.95, 0.9, 1.15);
  // Laundry line along the verandah (pale washing seen in the 2022 capture).
  for (let i = 0; i < 6; i++) {
    e.box(
      0.7 + i * ((W - 1.6) / 5),
      ground + 1.7,
      deck - 0.55,
      0.55,
      0.62,
      0.02,
      ['#e9e3d6', '#8fa5c4', '#d6c08c'][i % 3]!,
    );
  }
  e.box(0.3, ground + 2.3, deck - 0.55, W - 0.6, 0.02, 0.02, '#333333');
  e.floor(0, -depth + 0.3, W, depth - 0.3 + deck, ground);

  // Hipped blue tin roof: a square pyramid squashed onto the block plus verandah.
  const overhang = 0.55;
  const rw = W + overhang * 2,
    rd = depth + deck + overhang * 2,
    rise = 1.35;
  const roof = new THREE.ConeGeometry(Math.SQRT1_2, rise, 4, 1)
    .rotateY(Math.PI / 4)
    .scale(rw, 1, rd)
    .translate(W / 2, eaves + rise / 2, (deck - depth) / 2);
  e.put(roof, ROOF_BLUE);
  e.box(-overhang, eaves - 0.1, deck + overhang - 0.08, rw, 0.12, 0.08, '#2d5288'); // fascia
}

/** Entrance: the navy name panel, white pillars and the opening, between the two blocks. */
function gate(a: THREE.Vector2, b: THREE.Vector2, B: Buckets, col: CollisionWorld | null) {
  const e = new Elev(new Face(a, b), B, col);
  const W = e.W;
  const panelW = 4.0;
  e.box(0, 0, -0.35, panelW + 0.15, 2.45, 0.35, NAVY);
  e.box(-0.02, 2.45, -0.38, panelW + 0.2, 0.1, 0.42, '#18244a');
  e.skin(0.08, 0.08, 0.004, panelW, 2.3, boardSkin('police_gate'));
  e.solid(0, -0.35, panelW + 0.15, 0.35, 0, 2.6);
  for (const x of [panelW + 0.15, W - 0.45]) {
    e.box(x, 0, -0.45, 0.45, 2.75, 0.5, '#f1f0ea');
    e.box(x - 0.04, 2.75, -0.49, 0.53, 0.12, 0.58, '#d9d7cf');
    e.solid(x, -0.45, 0.45, 0.5, 0, 2.9);
  }
  // Threshold of the opening and a low step.
  e.box(panelW + 0.6, 0, -0.6, W - panelW - 1.05, 0.06, 0.9, '#b9b4a8');
}

/**
 * The narrow white single-storey block east of the opening (one floor in the data; only a
 * white wall with blue notices shows under the tree), its forecourt wall hung with notices.
 */
function noticeBlock(ring: readonly number[], B: Buckets, col: CollisionWorld | null) {
  const pts = points(ring);
  const top = 3.7;
  B.extrude(pts, 0, top, WHITE);
  col?.addRing([...ring], 0, top);
  // West face: the two corners furthest west, ordered north to south so `out` points west.
  const west = [...pts]
    .sort((a, b) => a.x - b.x)
    .slice(0, 2)
    .sort((a, b) => a.y - b.y);
  const e = new Elev(new Face(west[0]!, west[1]!), B, col);
  const W = e.W;
  e.box(-0.05, 0, -0.02, W + 0.1, 0.4, 0.1, '#bdb9ae');
  e.box(-0.05, top - 0.05, -0.05, W + 0.1, 0.45, 0.18, '#dedcd3'); // parapet band
  for (const x of [W * 0.12, W * 0.3, W * 0.72]) window_(e, x, 1.0, 1.0, 1.2);
  // Notice boards under the trees, nearest the gate (north end of this face).
  e.sign(W * 0.46, 1.15, 0.02, 1.3, 0.85, boardSkin('police_notice'), '#e9e7e0');
  e.sign(W * 0.46 + 1.45, 1.15, 0.02, 1.3, 0.85, boardSkin('police_notice'), '#e9e7e0');
  door(e, W * 0.9, 1.0);
}

/** Forecourt trees and the motorbikes parked under them. */
function forecourt(col: CollisionWorld | null) {
  const props = new Props(col);
  const rand = mulberry32(2032);
  const trunk = trunkGeometry(),
    ashoka = ashokaTrunk(),
    palm = palmGeometry();
  // Tall, open-crowned tree in the forecourt west of the gate (06 alt, 07 front).
  props.add(trunk, 268, 72, 0.4, undefined, 2.4);
  props.leaves('roadside', 268, 72, 0.4, '#5d7a3a', 2.0, 2.2, [0.8, 1.25, 0.8]);
  props.solidCircle(268, 72, 0.4);
  // Spreading tree east of the gate, notices nailed to its trunk, bikes beneath it
  // (07 wide, 09 front): a low canopy far wider than it is tall.
  props.add(trunk, 288, 73, 1.7, undefined, 1.9);
  props.leaves('roadside', 288, 73, 1.7, '#3f6a2c', 1.7, 0.6, [1.5, 0.85, 1.35]);
  props.leaves('roadside', 284.2, 71.2, 0.6, '#4a7533', 1.6, 1.3, [1.1, 0.75, 1.0]);
  props.solidCircle(288, 73, 0.45);
  for (const [dx, dy] of [
    [-0.36, 1.5],
    [0.05, 1.9],
  ] as const) {
    props.raw(new THREE.BoxGeometry(0.05, 0.75, 0.45).translate(288 + dx, dy, 73.2), '#e6e1d2');
  }
  // A coconut palm north of the barracks and ashokas inside the compound.
  props.add(palm, 268.5, 46.8, 0.3, undefined, 1.15);
  for (const [x, z, yaw, size] of [
    [263.5, 52, 0.2, 1.25],
    [276.4, 48.5, 1.1, 1.2],
  ] as const) {
    props.add(ashoka, x, z, yaw, undefined, size);
    props.leaves('ashoka', x, z, yaw, '#3f7f35', size);
  }
  // Motorbikes: two ranks under the spreading tree, one along the barrack front.
  const tints = ['#b3262a', '#1b1d20', '#1f4f9a', '#7d8288', '#1b1d20', '#a3a6aa'];
  const yaw = yawAlong(0.27, -0.96); // noses towards the compound
  for (let rank = 0; rank < 2; rank++) {
    for (let i = 0; i < 7; i++) {
      const x = 283 + i * 1.05 + rank * 0.4,
        z = 70.5 + rank * 2.6 + i * 0.28;
      props.vehicle(
        'bike',
        x,
        z,
        yaw + (rand() - 0.5) * 0.25,
        tints[(i + rank * 3) % tints.length],
      );
    }
  }
  for (let i = 0; i < 6; i++) {
    props.vehicle(
      'bike',
      266.2 + i * 1.05,
      59.4,
      yaw + (rand() - 0.5) * 0.2,
      tints[(i + 2) % tints.length],
    );
  }
  col?.addBox(286.5, 72.3, 4.2, 2.2, 0, 0, 1.1);
  col?.addBox(269, 59.4, 3.3, 0.9, 0, 0, 1.1);
  return props.mesh('Police forecourt');
}

export function buildPoliceStation(
  buildings: readonly BuildingRecord[],
  map: THREE.Texture,
  collider: CollisionWorld | null,
): PoliceBuild | null {
  const barrack = buildings.find((b) => b.id.startsWith(BARRACKS));
  const notice = buildings.find((b) => b.id.startsWith(NOTICE_BLOCK));
  if (!barrack || !notice) return null;
  const group = new THREE.Group();
  group.name = 'police-station';
  const B = new Buckets();
  barracks(ringOf(barrack), B, collider);
  noticeBlock(ringOf(notice), B, collider);
  // The entrance spans the gap between the barrack front corner and the white block.
  const barrackPts = points(ringOf(barrack));
  const se = barrackPts.reduce((m, p) => (p.x + p.y > m.x + m.y ? p : m));
  const noticeWest = points(ringOf(notice))
    .sort((a, b) => a.x - b.x)
    .slice(0, 2);
  const [n0, n1] = noticeWest.sort((a, b) => a.y - b.y) as [THREE.Vector2, THREE.Vector2];
  const k = (se.y + 0.5 - n0.y) / (n1.y - n0.y);
  const gateEnd = n0.clone().lerp(n1, k);
  gate(se.clone(), gateEnd, B, collider);
  group.add(...B.meshes(map, 'police'));
  const trees = forecourt(collider);
  if (trees) group.add(trees);
  const replaced = new Set([barrack.id, notice.id]);
  for (const b of buildings) if (b.id.startsWith(FORECOURT_SHED)) replaced.add(b.id);
  return { group, replaced };
}
