import * as THREE from 'three';
import type { VehicleKind } from '../sim/traffic';
import type { Parked } from '../world/parkedVehicles';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { buildSurveyCarriageways, type RoadSection } from '../world/roads';
import { BOARDS, type BoardKey, boardSkin } from './aitabareBoards';
import {
  art,
  Buckets,
  buildLot,
  clipPolygon,
  Elev,
  Face,
  type FaceSpec,
  type LotSpec,
  rowPaving,
  type RowSpec,
  signedArea,
  type Storey,
  v,
  type Win,
} from './chowkKit';
import { mulberry32 } from './random';
import { poleGeometry, trunkGeometry } from './streetKit';
import { ashokaCrown, leafMaterial, roadsideCrown } from './trees';
import type { Steps } from '../world/steps';

/**
 * Aitabare Path (the road west from the Dharan line at Aitabare), the Dharan-road
 * corner row north of Evergreen, and the mobile-shop lane between Gorkha Department
 * Store and Evergreen Collection. Modelled from the owner's photos (Dec 2026): mapped
 * lots are replaced by surveyed frontages on a straight survey frame along the road.
 */

// ---------------------------------------------------------------- road frame

/** s runs west along Aitabare Path from the Dharan line; t runs across it, south positive. */
const O = { x: -4, z: -175.4 };
const U = { x: -0.99466, z: -0.10325 };
const N = { x: -0.10325, z: 0.99466 };
const aitabareAt = (s: number, t: number): [number, number] => [
  O.x + s * U.x + t * N.x,
  O.z + s * U.z + t * N.z,
];
const HALF_ROAD = 3.1;
const FRONT = 5.2;
/** North-side lots face the road, i.e. +N; south-side lots face -N. */
const NORTH_SIDE: [number, number] = [N.x, N.z];
const SOUTH_SIDE: [number, number] = [-N.x, -N.z];
const EAST: [number, number] = [-U.x, -U.z];

function northRing(s0: number, s1: number, depth: number, front = FRONT) {
  return [
    aitabareAt(s0, -front),
    aitabareAt(s0, -front - depth),
    aitabareAt(s1, -front - depth),
    aitabareAt(s1, -front),
  ].flat();
}

function southRing(s0: number, s1: number, depth: number, front = FRONT) {
  return [
    aitabareAt(s0, front),
    aitabareAt(s1, front),
    aitabareAt(s1, front + depth),
    aitabareAt(s0, front + depth),
  ].flat();
}

const northHint = (s0: number, s1: number, front = FRONT) => aitabareAt((s0 + s1) / 2, -front);
const southHint = (s0: number, s1: number, front = FRONT) => aitabareAt((s0 + s1) / 2, front);

// ---------------------------------------------------------------- small facade helpers

/** Put a painted board on the wall; height follows the board's real aspect. */
function board(
  e: Elev,
  key: BoardKey,
  x: number,
  y: number,
  w?: number,
  z = 0.3,
  frame = '#2b2a28',
) {
  const def = BOARDS[key];
  const width = w ?? def.w;
  e.sign(x, y, z, width, (def.h * width) / def.w, boardSkin(key), frame);
}

/** A board drawn lying down, turned upright on a pilaster (reads top to bottom). */
function upright(
  e: Elev,
  key: BoardKey,
  x: number,
  y: number,
  h?: number,
  z = 0.3,
  frame = '#2b2a28',
) {
  const def = BOARDS[key];
  const height = h ?? def.w;
  e.portraitSign(x, y, z, (def.h * height) / def.w, height, boardSkin(key), frame);
}

/** n windows evenly spaced across a design width. */
function spread(width: number, n: number, w: number, o: Partial<Win> = {}): Win[] {
  return Array.from({ length: n }, (_, i) => ({ x: ((i + 0.5) * width) / n - w / 2, w, ...o }));
}

function ac(e: Elev, x: number, y: number, z = 0.05) {
  e.box(x, y, z, 0.8, 0.55, 0.32, '#e9e8e3');
  e.box(x + 0.08, y + 0.08, z + 0.32, 0.64, 0.38, 0.02, '#a9aaa6');
}

function plant(e: Elev, x: number, y: number, z: number, r = 0.32) {
  e.cylinder(x, y, z, r * 0.62, r * 1.05, '#7a4a32', 8);
  e.put(new THREE.IcosahedronGeometry(r, 0).translate(x, y + r * 1.6, z), '#3f7b35');
}

const glassFloors = (n: number, o: Partial<Storey> = {}): Storey[] =>
  Array.from({ length: n }, () => ({ kind: 'curtain', inset: 0.25, skin: art.blueGlass, ...o }));

// ---------------------------------------------------------------- lots

interface DistrictLot {
  /** Mapped building replaced by this lot (id prefix); none for lots on empty ground. */
  id?: string;
  ring: number[];
  spec: LotSpec;
}

function lot(
  id: string | undefined,
  name: string,
  ring: number[],
  spec: Omit<LotSpec, 'id' | 'name'>,
): DistrictLot {
  return { id, ring, spec: { id: id ?? name.slice(0, 8), name, ...spec } };
}

function aitabareNorth(): DistrictLot[] {
  const row = 'aitabare-north';
  const face = (
    s0: number,
    s1: number,
    f: Omit<FaceSpec, 'dir' | 'hint' | 'row'>,
    front = FRONT,
  ): FaceSpec => ({
    dir: NORTH_SIDE,
    hint: northHint(s0, s1, front),
    row,
    ...f,
  });
  return [
    // N1: pink corner block with big picture windows, on Aitabare and the Dharan line.
    lot('ad6462f9', 'Aitabare corner block', northRing(0.4, 26.5, 17), {
      ground: 3.4,
      levels: [3.1, 3.1, 3.0],
      wall: '#e6a2b2',
      sideWall: '#d98ea0',
      faces: [
        face(0.4, 26.5, {
          pier: '#f3ece8',
          fascia: '#f4efea',
          recess: 0.9,
          bays: [
            { w: 3.3, kind: 'open', room: 'goods' },
            { w: 3.0, kind: 'shutter', tint: '#4572b2' },
            { w: 3.3, kind: 'open', room: 'clothes' },
            { w: 1.5, kind: 'door' },
            { w: 3.0, kind: 'shutter', tint: '#d6d2c8' },
            { w: 3.3, kind: 'open', room: 'goods' },
            { w: 3.0, kind: 'shutter', tint: '#c64b3b' },
            { w: 3.3, kind: 'open', room: 'goods' },
            { w: 2.4, kind: 'glass', tint: '#3b3d40' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: spread(26.1, 6, 3.1, { h: 1.95, sill: 0.55, cols: 3, skin: art.blueGlass }),
              surround: '#f6f1ee',
              shade: '#f6f1ee',
            },
            {
              kind: 'windows',
              wins: spread(26.1, 6, 3.1, { h: 1.95, sill: 0.55, cols: 3, skin: art.blueGlass }),
              surround: '#f6f1ee',
              shade: '#f6f1ee',
            },
            {
              kind: 'windows',
              wins: spread(26.1, 6, 2.4, { h: 1.6, sill: 0.7, cols: 3 }),
              surround: '#f6f1ee',
            },
          ],
          roofRail: 'baluster',
          roofRailColour: '#f4efea',
          extra: (e) => {
            board(e, 'n1_fruit', 0.5, 2.85, 2.7, 0.2);
            board(e, 'n1_cafe', 10.4, 2.82, 3.0, 0.2);
            board(e, 'n1_edu', 9.4, 4.0, 6.0, 0.25);
            board(e, 'kirana', 20.0, 2.85, 2.8, 0.2);
            for (const x of [4.0, 15.0, 22.5]) ac(e, x, 5.55);
          },
        }),
        {
          dir: EAST,
          hint: aitabareAt(0.4, -FRONT - 8.5),
          row: 'dharan-corner',
          pier: '#f3ece8',
          fascia: '#f4efea',
          recess: 0.9,
          bays: [
            { w: 3.0, kind: 'shutter', tint: '#d6d2c8' },
            { w: 3.3, kind: 'open', room: 'goods' },
            { w: 3.0, kind: 'shutter', tint: '#2f8b4d' },
            { w: 3.3, kind: 'open', room: 'salon' },
            { w: 4.4, kind: 'glass', tint: '#3b3d40' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: spread(17, 4, 3.0, { h: 1.95, sill: 0.55, cols: 3, skin: art.blueGlass }),
              surround: '#f6f1ee',
              shade: '#f6f1ee',
            },
            {
              kind: 'windows',
              wins: spread(17, 4, 3.0, { h: 1.95, sill: 0.55, cols: 3, skin: art.blueGlass }),
              surround: '#f6f1ee',
              shade: '#f6f1ee',
            },
            {
              kind: 'windows',
              wins: spread(17, 4, 2.4, { h: 1.6, sill: 0.7, cols: 3 }),
              surround: '#f6f1ee',
            },
          ],
          roofRail: 'baluster',
          roofRailColour: '#f4efea',
          extra: (e) => {
            board(e, 'm6', 3.3, 2.85, 2.8, 0.2);
            board(e, 'photo', 9.6, 2.85, 2.8, 0.2);
            board(e, 'n2_hr', 6.4, 4.1, 3.6, 0.25);
          },
        },
      ],
    }),
    // N2: polished granite and blue glass tower, five storeys.
    lot('bea56533', 'Granite glass tower', northRing(26.5, 36.8, 31.5), {
      ground: 3.6,
      levels: [3.2, 3.2, 3.2, 3.1],
      wall: '#8e8682',
      sideWall: '#7f7874',
      parapet: 0.6,
      faces: [
        face(26.5, 36.8, {
          pier: '#5d5755',
          fascia: '#4d4847',
          recess: 1.1,
          bays: [
            { w: 3.4, kind: 'glass', tint: '#2d2f31' },
            { w: 1.6, kind: 'door' },
            { w: 3.4, kind: 'open', room: 'lobby' },
            { w: 1.9, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: glassFloors(4, { piers: [0, 3.4, 6.8, 10.02], pierColour: '#7d7672' }),
          roofRail: 'glass',
          roofRailColour: '#7d7672',
          extra: (e, top) => {
            board(e, 'n2_manpower', 1.2, 4.0, 4.2, 0.3);
            board(e, 'n2_hr', 5.9, 7.3, 3.6, 0.3);
            board(e, 'm2', 6.2, 2.9, 2.6, 0.2);
            e.box(0, top - 0.1, -0.1, 10.3, 0.4, 0.3, '#5d5755');
          },
        }),
      ],
    }),
    // N3: Khatri Medical Hall, green with arched spandrels over the windows.
    lot('47bced0d', 'Khatri Medical Hall', northRing(36.8, 45.2, 21), {
      ground: 3.4,
      levels: [3.0, 3.0],
      wall: '#3f8c5a',
      sideWall: '#3a7f52',
      faces: [
        face(36.8, 45.2, {
          pier: '#eef0ea',
          fascia: '#2d2f86',
          recess: 1.0,
          bays: [
            { w: 4.2, kind: 'open', room: 'goods' },
            { w: 4.2, kind: 'glass', tint: '#2d2f86' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: spread(8.4, 3, 1.7, { h: 1.35, sill: 0.8, cols: 2 }),
              surround: '#eef0ea',
            },
            {
              kind: 'windows',
              wins: spread(8.4, 3, 1.7, { h: 1.35, sill: 0.8, cols: 2 }),
              surround: '#eef0ea',
            },
          ],
          roofRail: 'baluster',
          roofRailColour: '#eef0ea',
          extra: (e) => {
            board(e, 'khatri', 0.2, 2.78, 4.0, 0.22);
            board(e, 'aushadhi', 4.4, 2.82, 3.8, 0.22);
            upright(e, 'aushadhi_v', 8.0, 3.6, 1.8, 0.3);
            for (const y of [3.4 + 2.3, 6.4 + 2.3])
              for (const w of spread(8.4, 3, 1.7))
                e.arch(w.x - 0.15, y, 0.02, 2.0, 0.55, '#eef0ea', 0.2, '#2f6f45');
          },
        }),
      ],
    }),
    // N4a: Salsa Musical Plaza and a manpower office above.
    lot('1370eae2', 'Salsa Musical Plaza', northRing(45.2, 51.8, 23), {
      ground: 3.4,
      levels: [3.0, 3.0],
      wall: '#e9e6df',
      sideWall: '#d6d1c6',
      faces: [
        face(45.2, 51.8, {
          pier: '#d8d4cc',
          fascia: '#e9e6df',
          recess: 1.0,
          bays: [
            { w: 3.6, kind: 'open', room: 'goods' },
            { w: 3.0, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            { kind: 'windows', wins: spread(6.6, 2, 2.2, { h: 1.5, cols: 3 }) },
            {
              kind: 'balcony',
              rail: '#f4f2ee',
              railKind: 'baluster',
              wins: spread(6.6, 2, 2.0, { h: 1.6, cols: 2 }),
            },
          ],
          extra: (e) => {
            board(e, 'salsa', 0.15, 3.45, 3.3, 0.25);
            board(e, 'himalayan_hr', 0.2, 6.55, 6.2, 0.6);
            board(e, 'm4', 3.65, 2.85, 2.8, 0.2);
          },
        }),
      ],
    }),
    // N4b: Hotel Khukuri & Lodge: blue glass, AC units, the roof HOTEL board, EVAN below.
    lot(undefined, 'Hotel Khukuri & Lodge', northRing(51.8, 58.6, 23), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0],
      wall: '#dcdad4',
      sideWall: '#c9c6be',
      faces: [
        face(51.8, 58.6, {
          pier: '#c9ccd0',
          fascia: '#1b1c1e',
          recess: 1.0,
          bays: [
            { w: 3.2, kind: 'open', room: 'clothes' },
            { w: 1.4, kind: 'door' },
            { w: 2.2, kind: 'glass', tint: '#2a2b2d' },
          ],
          floors: glassFloors(3, { piers: [0, 3.3, 6.52], pierColour: '#e9eef6' }),
          roofRail: 'bars',
          roofRailColour: '#9ea2a6',
          extra: (e, top) => {
            board(e, 'evan', 0.6, 2.82, 1.8, 0.2);
            board(e, 'khukuri_en', 3.4, 2.88, 3.2, 0.2);
            board(e, 'khukuri_ne', 0.3, 5.55, 6.2, 0.3);
            for (const [x, y] of [
              [0.5, 4.0],
              [5.4, 7.0],
              [0.6, 10.0],
              [5.5, 10.0],
            ] as const)
              ac(e, x, y, 0.15);
            upright(e, 'hotel_vert', 6.25, 6.4, 2.6, 0.3);
            for (const x of [0.9, 5.6]) e.box(x, top, -0.6, 0.12, 1.6, 0.12, '#4a4744');
            board(e, 'hotel_roof', 0.6, top + 1.2, 5.6, -0.5, '#3a3b3d');
          },
        }),
      ],
    }),
    // N5: Solar HR Management, Fashion Hill and Fifa Mobile: curved glass bay, white balusters.
    lot('5f422bff', 'Solar HR Management', northRing(58.6, 67, 15), {
      ground: 3.4,
      levels: [3.1, 3.0],
      wall: '#efe6d2',
      sideWall: '#ddd2bb',
      faces: [
        face(58.6, 67, {
          pier: '#e9e3d6',
          fascia: '#202124',
          recess: 1.0,
          bays: [
            { w: 4.2, kind: 'open', room: 'clothes' },
            { w: 4.2, kind: 'open', room: 'goods' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#f5f3ee',
              railKind: 'baluster',
              wins: [{ x: 0.5, w: 2.6, h: 1.7, cols: 3 }],
            },
            { kind: 'windows', wins: [{ x: 0.5, w: 2.6, h: 1.5, cols: 3 }] },
          ],
          extra: (e) => {
            board(e, 'fashion_hill', 0.15, 2.85, 4.1, 0.2);
            board(e, 'fifa_mobile', 4.3, 2.82, 4.0, 0.2);
            e.curvedBay(6.1, 3.4, 0.3, 1.35, 6.1, '#e9e3d6');
            board(e, 'solar_hr', 0.3, 6.65, 3.9, 0.6);
          },
        }),
      ],
    }),
    // N6: Mayur Guest House & Lodge.
    lot('ddc8180e', 'Mayur Guest House', northRing(67, 76.6, 25), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0],
      wall: '#e7d6ae',
      sideWall: '#d4c193',
      faces: [
        face(67, 76.6, {
          pier: '#c9b78e',
          fascia: '#e7d6ae',
          recess: 1.1,
          bays: [
            { w: 3.2, kind: 'shutter', tint: '#5a78a8' },
            { w: 1.6, kind: 'door' },
            { w: 3.2, kind: 'open', room: 'goods' },
            { w: 1.6, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#3a3d40',
              railKind: 'bars',
              wins: spread(9.6, 3, 1.6, { h: 2.0, sill: 0.3, cols: 2 }),
            },
            {
              kind: 'balcony',
              rail: '#3a3d40',
              railKind: 'bars',
              wins: spread(9.6, 3, 1.6, { h: 2.0, sill: 0.3, cols: 2 }),
            },
            { kind: 'windows', wins: spread(9.6, 3, 1.6, { h: 1.4, cols: 2 }) },
          ],
          extra: (e) => {
            board(e, 'mayur', 2.7, 4.55, 4.2, 0.62);
            board(e, 'm9', 4.9, 2.85, 2.8, 0.2);
            board(e, 'khaja', 0.3, 2.85, 2.6, 0.2);
          },
        }),
      ],
    }),
    // N7: Purwanchal Bakery with Purbeli Trade-Link above: green, a red awning.
    lot('649bb837', 'Purwanchal Bakery', northRing(76.6, 88, 17), {
      ground: 3.5,
      levels: [3.0, 3.0],
      wall: '#4f9b5a',
      sideWall: '#468a50',
      faces: [
        face(76.6, 88, {
          pier: '#f1efe8',
          fascia: '#141517',
          recess: 1.2,
          bays: [
            { w: 3.6, kind: 'open', room: 'goods', canopy: '#c8262c', canopyDrop: 0.7 },
            { w: 1.6, kind: 'door' },
            { w: 3.6, kind: 'open', room: 'lobby', canopy: '#c8262c', canopyDrop: 0.7 },
            { w: 2.6, kind: 'glass', tint: '#141517' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: spread(11.4, 3, 2.2, { h: 1.5, cols: 3 }),
              surround: '#f1efe8',
            },
            {
              kind: 'balcony',
              rail: '#f1efe8',
              railKind: 'baluster',
              wins: spread(11.4, 3, 2.0, { h: 1.7, cols: 2 }),
            },
          ],
          extra: (e) => {
            board(e, 'bakery', 2.4, 2.66, 6.2, 0.22);
            board(e, 'purbeli', 0.4, 3.75, 2.9, 0.3);
            board(e, 'kirana', 8.6, 2.85, 2.6, 0.2);
          },
        }),
      ],
    }),
    purwanchalCafe(),
    // N9: Dolphin Education: crimson fascia over blue glass, a printing press and a khaja ghar below.
    lot('bdcac525', 'Dolphin Education', northRing(97.4, 107.4, 27.5), {
      ground: 3.4,
      levels: [3.1, 3.0, 3.0],
      wall: '#e7e3dc',
      sideWall: '#d2ccc2',
      faces: [
        face(97.4, 107.4, {
          pier: '#d9d4cb',
          fascia: '#e7e3dc',
          recess: 1.0,
          bays: [
            { w: 3.8, kind: 'open', room: 'goods' },
            { w: 1.6, kind: 'door' },
            { w: 4.6, kind: 'open', room: 'lobby' },
          ],
          floors: [{ kind: 'blank', inset: 0.15 }, ...glassFloors(2)],
          roofRail: 'glass',
          roofRailColour: '#a3203a',
          extra: (e, top) => {
            board(e, 'roman', 0.1, 2.72, 3.7, 0.2);
            board(e, 'khaja', 6.3, 2.85, 3.0, 0.2);
            board(e, 'dolphin', 0.1, 3.75, 9.8, 0.25, '#86172e');
            e.box(0, top - 0.35, 0, 10, 0.45, 0.35, '#a3203a');
            for (const x of [0, 9.75]) e.box(x, 6.5, 0, 0.25, top - 6.5, 0.3, '#a3203a');
          },
        }),
      ],
    }),
    // N10: Oasis Education: stepped blue glass.
    lot('658aebef', 'Oasis Education', northRing(107.4, 116.8, 27.5), {
      ground: 3.4,
      levels: [3.1, 3.0, 3.0],
      wall: '#dfe2e6',
      sideWall: '#c7cbd0',
      faces: [
        face(107.4, 116.8, {
          pier: '#c7ccd2',
          fascia: '#1e3f86',
          recess: 1.0,
          bays: [
            { w: 3.2, kind: 'open', room: 'goods' },
            { w: 3.0, kind: 'glass', tint: '#1e3f86' },
            { w: 3.2, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            {
              kind: 'curtain',
              inset: 0.2,
              skin: art.blueGlass,
              piers: [0, 9.12],
              pierColour: '#e9c24a',
            },
            {
              kind: 'curtain',
              inset: 0.9,
              skin: art.blueGlass,
              piers: [0, 9.12],
              pierColour: '#c7ccd2',
            },
            {
              kind: 'curtain',
              inset: 1.7,
              skin: art.blueGlass,
              piers: [0, 9.12],
              pierColour: '#c7ccd2',
            },
          ],
          roofRail: 'glass',
          roofRailColour: '#c7ccd2',
          extra: (e) => {
            board(e, 'oasis', 0.3, 3.65, 5.2, 0.35);
            board(e, 'oasis_white', 5.9, 3.75, 3.0, 0.35);
            board(e, 'm10', 0.2, 2.85, 3.0, 0.2);
          },
        }),
      ],
    }),
  ];
}

/**
 * Purwanchal Cafe, built as closely as the owner's photo allows: set back behind a
 * brick wall and brown picket fence, a black two-bay cafe on the ground floor, a glazed
 * terrace above under a glass canopy, and the black crown board with its yellow coping.
 * A brick-clad pier stands on its west side, and a black steel stair climbs to the terrace.
 */
function purwanchalCafe(): DistrictLot {
  const front = FRONT + 3.2;
  const g = 3.5;
  return lot('706145b3', 'Purwanchal Cafe', northRing(88, 97.4, 19.5, front), {
    ground: g,
    levels: [3.2, 3.0],
    wall: '#2b2724',
    sideWall: '#3a3430',
    parapet: 0.3,
    plainReturns: true,
    faces: [
      {
        dir: NORTH_SIDE,
        hint: northHint(88, 97.4, front),
        row: 'aitabare-north',
        recess: 1.4,
        pier: '#1d1b1a',
        pierW: 0.35,
        fascia: '#141414',
        plinth: '#5f5a55',
        bays: [
          { w: 1.4, kind: 'blank' },
          { w: 3.3, kind: 'open', room: 'lobby' },
          { w: 0.8, kind: 'blank' },
          { w: 3.3, kind: 'open', room: 'lobby' },
          { w: 0.6, kind: 'blank' },
        ],
        floors: [
          {
            kind: 'balcony',
            inset: 2.0,
            slab: '#2a2826',
            rail: '#c9d3d4',
            railKind: 'glass',
            wins: [
              { x: 1.9, w: 3.0, h: 2.3, sill: 0.3, cols: 4, skin: art.darkGlass, frame: '#202020' },
              { x: 5.5, w: 3.2, h: 2.3, sill: 0.3, cols: 4, skin: art.darkGlass, frame: '#202020' },
            ],
            surround: '#1d1b1a',
          },
          { kind: 'blank', inset: 0.6, slab: '#2a2826' },
        ],
        roofRail: 'none',
        extra: (e, top) => {
          const W = e.W;
          // Brick-clad pier on the west corner, rising past the roof.
          e.box(-0.02, 0, -0.25, 1.3, top + 1.4, 0.8, '#9b4b32');
          for (let y = 0.3; y < top + 1.3; y += 0.32)
            e.box(-0.04, y, 0.54, 1.34, 0.035, 0.03, '#c98d6c');
          e.box(-0.1, top + 1.4, -0.33, 1.46, 0.18, 0.96, '#f2c230');
          // Timber post with a yellow sleeve between the two cafe bays.
          e.box(4.85, 0.22, -0.2, 0.55, g - 0.6, 0.55, '#8b5a2b');
          e.box(4.8, 1.1, 0.33, 0.65, 0.5, 0.04, '#f2c230');
          // Two black fascia boards and red lanterns along the eaves.
          board(e, 'cafe_mid', 1.55, g - 0.5, 3.2, 0.12, '#0d0d0d');
          board(e, 'cafe_mid', 5.55, g - 0.5, 3.2, 0.12, '#0d0d0d');
          for (const x of [2.2, 3.8, 6.2, 7.8]) {
            e.box(x - 0.01, g - 0.95, 0.3, 0.02, 0.45, 0.02, '#222');
            e.put(
              new THREE.CylinderGeometry(0.17, 0.17, 0.34, 10).translate(x, g - 1.15, 0.31),
              '#d3262b',
              'glow',
            );
            for (const dy of [-1.33, -0.97]) e.cylinder(x, g + dy, 0.31, 0.12, 0.03, '#d4a637', 8);
          }
          // Terrace: plants along the glass balustrade, the thakali board on the pier.
          for (let x = 1.7; x < W - 0.4; x += 1.15) plant(e, x, g + 0.22, -0.05, 0.28);
          board(e, 'cafe_thakali', 0.05, g + 1.45, 1.2, 0.58, '#3a3a3a');
          // Glass canopy over the terrace on thin black posts.
          const cy = g + 2.95;
          for (const x of [1.45, 5.3, W - 0.15])
            e.box(x - 0.05, g + 0.22, 0.35, 0.08, cy - g - 0.22, 0.08, '#151515');
          e.box(1.35, cy, -2.0, W - 1.35, 0.04, 2.55, '#b9d4dc', 'glazing');
          e.box(1.35, cy - 0.06, 0.45, W - 1.35, 0.1, 0.1, '#151515');
          // Crown board: black box with yellow coping above the second floor.
          const y0 = g + 3.2 + 0.25;
          e.box(1.4, y0, -0.6, W - 1.4, top + 0.75 - y0, 1.05, '#121212');
          e.box(1.3, top + 0.75, -0.7, W - 1.2, 0.26, 1.25, '#f2c230');
          board(e, 'cafe_top', 1.55, y0 + 0.35, W - 1.7, 0.47, '#0d0d0d');
          // Forecourt: brick wall with a brown picket fence, central slate walk, pots.
          const fz = 3.2 - 0.25;
          for (const [x0, x1] of [
            [0, 4.35],
            [5.95, W],
          ] as const) {
            e.box(x0, 0, fz, x1 - x0, 0.55, 0.25, '#9b4b32');
            e.box(x0 - 0.02, 0.55, fz - 0.02, x1 - x0 + 0.04, 0.05, 0.29, '#b5a48e');
            for (let x = x0 + 0.06; x < x1 - 0.04; x += 0.16)
              e.box(x, 0.6, fz + 0.09, 0.07, 0.68, 0.04, '#6b4228');
            e.box(x0, 1.05, fz + 0.06, x1 - x0, 0.07, 0.05, '#6b4228');
            e.solid(x0, fz, x1 - x0, 0.25, 0, 1.3);
          }
          for (const x of [4.25, 5.95]) e.box(x, 0, fz - 0.05, 0.3, 1.25, 0.35, '#8c412b');
          e.box(4.55, 0, -0.1, 1.4, 0.07, 3.3, '#4a4d51');
          for (let z = 0.25; z < 3.1; z += 0.55) e.box(4.55, 0.071, z, 1.4, 0.005, 0.03, '#2f3134');
          for (const x of [6.4, 7.5, 8.6]) plant(e, x, 0, 2.55, 0.35);
          e.cylinder(8.7, 0, 1.4, 0.1, 2.2, '#6b4f36', 7);
          e.put(
            new THREE.IcosahedronGeometry(0.95, 1).scale(1, 1.2, 1).translate(8.7, 2.8, 1.4),
            '#4e8a3d',
          );
          e.solid(8.55, 1.25, 0.3, 0.3, 0, 3);
          // Black steel stair: it rises west along the fence, then a landing to the terrace.
          const steps = 14,
            rise = (g + 0.22) / steps,
            x0 = 4.1,
            x1 = 1.3;
          for (let i = 0; i < steps; i++) {
            const x = x0 - ((i + 1) * (x0 - x1)) / steps;
            const y = (i + 1) * rise;
            e.box(x, y - 0.05, 1.75, (x0 - x1) / steps + 0.02, 0.05, 0.95, '#1b1c1d');
            e.floor(x, 1.75, (x0 - x1) / steps, 0.95, y);
          }
          for (const z of [1.72, 2.72]) {
            const len = Math.hypot(x0 - x1, g);
            e.put(
              new THREE.BoxGeometry(len, 0.18, 0.05)
                .rotateZ(-Math.atan2(g, x0 - x1))
                .translate((x0 + x1) / 2, g / 2, z),
              '#1b1c1d',
            );
            e.put(
              new THREE.BoxGeometry(len, 0.04, 0.04)
                .rotateZ(-Math.atan2(g, x0 - x1))
                .translate((x0 + x1) / 2, g / 2 + 0.95, z),
              '#1b1c1d',
            );
          }
          e.box(0.05, g + 0.17, 0.4, 1.25, 0.05, 2.3, '#1b1c1d');
          e.floor(0.05, 0.4, 1.25, 2.3, g + 0.22);
          e.floor(1.3, -2.0, W - 1.3, 2.5, g + 0.22);
          for (const [x, z] of [
            [0.1, 2.6],
            [1.2, 2.6],
            [1.2, 1.78],
          ] as const) {
            e.box(x, 0, z, 0.08, g + 0.2, 0.08, '#1b1c1d');
            e.solid(x, z, 0.08, 0.08, 0, 2.2);
          }
          e.box(0.05, g + 1.1, 2.68, 1.25, 0.04, 0.04, '#1b1c1d');
        },
      },
    ],
  });
}

function aitabareSouth(): DistrictLot[] {
  const row = 'aitabare-south';
  const face = (s0: number, s1: number, f: Omit<FaceSpec, 'dir' | 'hint' | 'row'>): FaceSpec => ({
    dir: SOUTH_SIDE,
    hint: southHint(s0, s1),
    row,
    ...f,
  });
  const s1East = aitabareAt(3.1, FRONT);
  const s1West = aitabareAt(15, FRONT);
  return [
    // S1: Miroku Global corner: fancy store, pharmacy and jeweller under grey cladding bands.
    lot(
      undefined,
      'Miroku Global corner',
      [...s1East, ...s1West, s1West[0], -164.0, -7.6, -164.0],
      {
        ground: 3.4,
        levels: [3.0, 3.0, 3.0],
        wall: '#e9e6df',
        sideWall: '#cfcac0',
        faces: [
          face(3.1, 15, {
            pier: '#d9d5cd',
            fascia: '#8f9396',
            recess: 1.0,
            bays: [
              { w: 3.2, kind: 'open', room: 'goods', canopy: '#c8262c', canopyStripe: '#f3f0ea' },
              { w: 1.2, kind: 'blank' },
              { w: 2.9, kind: 'open', room: 'goods' },
              { w: 1.4, kind: 'door' },
              { w: 3.2, kind: 'open', room: 'clothes', canopy: '#c8262c' },
            ],
            floors: [
              {
                kind: 'windows',
                wins: spread(11.9, 3, 2.4, { h: 1.6, cols: 3, skin: art.blueGlass }),
              },
              {
                kind: 'windows',
                wins: spread(11.9, 3, 2.4, { h: 1.6, cols: 3, skin: art.blueGlass }),
              },
              { kind: 'windows', wins: spread(11.9, 3, 2.4, { h: 1.6, cols: 3 }) },
            ],
            roofRail: 'bars',
            roofRailColour: '#8f9396',
            extra: (e) => {
              board(e, 'fancy', 0.2, 2.86, 3.0, 0.2);
              upright(e, 'gajur', 3.55, 0.8, 2.4, 0.3);
              board(e, 'arogya', 4.6, 2.85, 2.7, 0.2);
              board(e, 'jupiter', 7.9, 2.83, 3.8, 0.2);
              for (const y of [4.2, 7.2]) e.box(0, y + 1.85, -0.05, 11.9, 0.55, 0.35, '#8f9396');
              board(e, 'miroku', 1.2, 4.2, 9.4, 0.4);
              board(e, 'saan', 4.0, 7.7, 3.8, 0.4);
            },
          }),
          {
            dir: EAST,
            hint: [-7.6, -167.3],
            row: 'dharan-left',
            pier: '#d9d5cd',
            fascia: '#8f9396',
            recess: 1.0,
            bays: [
              { w: 3.4, kind: 'open', room: 'goods' },
              { w: 3.2, kind: 'shutter', tint: '#c9c6bb' },
            ],
            floors: [
              { kind: 'windows', wins: spread(6.6, 2, 2.0, { h: 1.6, cols: 2 }) },
              { kind: 'windows', wins: spread(6.6, 2, 2.0, { h: 1.6, cols: 2 }) },
              { kind: 'windows', wins: spread(6.6, 2, 2.0, { h: 1.6, cols: 2 }) },
            ],
            roofRail: 'bars',
            roofRailColour: '#8f9396',
            extra: (e) => {
              board(e, 'global_banner', 0.2, 4.0, 6.2, 0.4);
              board(e, 'saan', 1.4, 7.65, 3.8, 0.4);
              board(e, 'm1', 0.2, 2.85, 3.0, 0.2);
            },
          },
        ],
      },
    ),
    // S2: IME building: grey with orange pilasters, ribbon windows, a stepped plinth.
    lot('4ea1470a', 'IME building', southRing(15, 27.6, 11.5), {
      ground: 3.7,
      levels: [3.0, 3.0, 3.0],
      wall: '#a9a8a4',
      sideWall: '#9a9995',
      faces: [
        face(15, 27.6, {
          pier: '#e07a2a',
          fascia: '#a9a8a4',
          recess: 1.3,
          fullWidthSteps: 2,
          bays: [
            { w: 3.1, kind: 'open', room: 'goods' },
            { w: 3.1, kind: 'open', room: 'goods' },
            { w: 3.2, kind: 'shutter', tint: '#c9c6bb' },
            { w: 3.2, kind: 'open', room: 'goods' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: [{ x: 0.4, w: 11.8, h: 1.25, sill: 1.0, cols: 10 }],
              piers: [0, 6.15, 12.32],
              pierColour: '#e07a2a',
            },
            {
              kind: 'windows',
              wins: [{ x: 0.4, w: 11.8, h: 1.25, sill: 1.0, cols: 10 }],
              piers: [0, 6.15, 12.32],
              pierColour: '#e07a2a',
            },
            {
              kind: 'windows',
              wins: [{ x: 0.4, w: 11.8, h: 1.25, sill: 1.0, cols: 10 }],
              piers: [0, 6.15, 12.32],
              pierColour: '#e07a2a',
            },
          ],
          roofRail: 'panel',
          roofRailColour: '#e07a2a',
          extra: (e) => {
            board(e, 'siddhakali', 0.2, 3.06, 3.0, 0.2);
            board(e, 'ime_red', 3.3, 3.12, 3.0, 0.2);
            board(e, 'fancy_s2', 6.4, 3.08, 2.9, 0.2);
            board(e, 'goodlife', 9.6, 3.0, 2.0, 0.2);
            board(e, 'ime', 3.5, 4.05, 5.6, 0.4);
            upright(e, 'repair_vert', 12.05, 5.0, 2.2, 0.35);
          },
        }),
      ],
    }),
    // S3: Ink's Energy Tattoo and United HR: white, maroon balcony band, roof shade.
    lot('893e661e', "Ink's Energy building", southRing(27.6, 39.2, 12.8), {
      ground: 3.6,
      levels: [3.0, 3.0],
      wall: '#f1f0ec',
      sideWall: '#dcdad4',
      faces: [
        face(27.6, 39.2, {
          pier: '#e5e3dd',
          fascia: '#f1f0ec',
          recess: 1.4,
          fullWidthSteps: 2,
          bays: [
            { w: 3.6, kind: 'open', room: 'salon' },
            { w: 1.6, kind: 'door' },
            { w: 3.2, kind: 'open', room: 'lobby' },
            { w: 3.2, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            {
              kind: 'balcony',
              slab: '#7d2330',
              rail: '#7d2330',
              railKind: 'panel',
              wins: spread(11.6, 3, 2.0, { h: 1.7, cols: 2 }),
            },
            { kind: 'windows', wins: spread(11.6, 3, 2.0, { h: 1.45, cols: 2 }) },
          ],
          roofRail: 'bars',
          roofRailColour: '#3a3d40',
          extra: (e, top) => {
            board(e, 'inks', 0.3, 3.75, 3.0, 0.6);
            board(e, 'united_hr', 4.8, 4.15, 4.6, 0.6);
            upright(e, 'manpower_v', 10.7, 3.9, 1.9, 0.6);
            e.trussRoof(0.4, top + 0.05, -4.5, 10.8, 2.3, 4.2, '#4f6d7a');
            for (let x = 0.9; x < 10.8; x += 1.4) plant(e, x, top, -0.5, 0.3);
          },
        }),
      ],
    }),
    // S4: grey four-storey with shutters.
    lot(undefined, 'Grey shutter block', southRing(39.2, 47.5, 11), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0],
      wall: '#a19f9a',
      sideWall: '#94928d',
      faces: [
        face(39.2, 47.5, {
          pier: '#8e8c87',
          recess: 1.0,
          bays: [
            { w: 2.8, kind: 'shutter', tint: '#9aa1a6' },
            { w: 2.8, kind: 'open', room: 'goods' },
            { w: 2.7, kind: 'shutter', tint: '#5f7da8' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#3a3d40',
              railKind: 'bars',
              wins: spread(8.3, 2, 1.8, { h: 1.9, sill: 0.3 }),
            },
            { kind: 'windows', wins: spread(8.3, 3, 1.4, { h: 1.4 }) },
            { kind: 'windows', wins: spread(8.3, 3, 1.4, { h: 1.4 }) },
          ],
          extra: (e) => {
            board(e, 'hardware', 0.2, 2.85, 2.6, 0.2);
            board(e, 'kirana', 2.9, 2.85, 2.6, 0.2);
          },
        }),
      ],
    }),
    // S5: red compound wall with posters; the house sits back behind a tree.
    lot('0024ff3a', 'Compound house', southRing(47.5, 57.5, 4, FRONT + 5), {
      ground: 3.0,
      levels: [2.9],
      wall: '#e6dccb',
      sideWall: '#d3c7b2',
      faces: [
        {
          dir: SOUTH_SIDE,
          hint: southHint(47.5, 57.5, FRONT + 5),
          pier: '#d3c7b2',
          recess: 0.3,
          bays: [
            { w: 3.0, kind: 'blank' },
            { w: 1.4, kind: 'door' },
            { w: 5.6, kind: 'blank' },
          ],
          floors: [{ kind: 'windows', wins: spread(10, 3, 1.4, { h: 1.3 }) }],
        },
      ],
    }),
    // S6: Alfa Beta: blue glass in a silver frame with a gold border and orange inner frame.
    lot('d67fbe30', 'Alfa Beta', southRing(57.5, 65, 15), {
      ground: 3.5,
      levels: [3.1, 3.0, 3.0],
      wall: '#c9ccd0',
      sideWall: '#b6b9bd',
      faces: [
        face(57.5, 65, {
          pier: '#c9ccd0',
          fascia: '#2a1616',
          recess: 1.2,
          bays: [
            { w: 4.2, kind: 'open', room: 'salon' },
            { w: 3.3, kind: 'glass', tint: '#2a1616' },
          ],
          floors: glassFloors(3, { inset: 0.35 }),
          roofRail: 'glass',
          roofRailColour: '#c9ccd0',
          extra: (e, top) => {
            board(e, 'pearl', 0.4, 2.75, 4.3, 0.2);
            const y0 = 3.5,
              y1 = top;
            const frame = (inset: number, t: number, colour: string, z: number) => {
              e.box(inset, y0 + inset, z, t, y1 - y0 - inset * 2, 0.2, colour);
              e.box(7.5 - inset - t, y0 + inset, z, t, y1 - y0 - inset * 2, 0.2, colour);
              e.box(inset, y1 - inset - t, z, 7.5 - inset * 2, t, 0.2, colour);
              e.box(inset, y0 + inset, z, 7.5 - inset * 2, t, 0.2, colour);
            };
            frame(0, 0.45, '#c9ccd0', 0.05);
            frame(0.45, 0.14, '#d2a63c', 0.1);
            frame(0.75, 0.22, '#e0592a', 0.05);
            board(e, 'alfabeta', 1.7, top - 1.85, 4.1, 0.3);
          },
        }),
      ],
    }),
    // S7: cream and pink terrace of small shops.
    lot('77a481e3', 'Cream terrace shops', southRing(65, 77.5, 16), {
      ground: 3.3,
      levels: [3.0, 2.9],
      wall: '#f1e2c8',
      sideWall: '#e2d0b0',
      faces: [
        face(65, 77.5, {
          pier: '#e9a7b0',
          fascia: '#f1e2c8',
          recess: 1.0,
          bays: [
            { w: 3.1, kind: 'open', room: 'clothes' },
            { w: 3.1, kind: 'open', room: 'goods' },
            { w: 3.1, kind: 'shutter', tint: '#c9c6bb' },
            { w: 3.2, kind: 'open', room: 'goods' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#e9a7b0',
              railKind: 'baluster',
              slab: '#e9a7b0',
              wins: spread(12.5, 4, 1.7, { h: 1.9, sill: 0.3 }),
            },
            { kind: 'windows', wins: spread(12.5, 4, 1.4, { h: 1.35 }), surround: '#e9a7b0' },
          ],
          roofRail: 'baluster',
          roofRailColour: '#e9a7b0',
          extra: (e) => {
            board(e, 'fancy_tailors', 0.2, 2.65, 3.0, 0.2);
            board(e, 'cosmetic', 3.3, 2.72, 3.0, 0.2);
            board(e, 'general_store', 9.6, 2.6, 2.6, 0.2);
            board(e, 'm3', 6.4, 2.82, 2.8, 0.2);
          },
        }),
      ],
    }),
    ...sideRoadCorner(),
  ];
}

// ---------------------------------------------------------------- the side road opposite the cafe

/**
 * The paved side road that leaves Aitabare southwards opposite Purwanchal Cafe (owner's
 * Street View capture, Jul 2024): vegetable stalls under blue tin roofs on its east side,
 * a tin-roofed corner kiosk and a mint-green house with arched balconies and a blue
 * external stair on its west side.
 */
const SIDE_ROAD = { s0: 89.6, s1: 95.6, t0: HALF_ROAD, t1: 92 } as const;

function boxRing(s0: number, s1: number, t0: number, t1: number) {
  return [aitabareAt(s0, t0), aitabareAt(s1, t0), aitabareAt(s1, t1), aitabareAt(s0, t1)].flat();
}

function sideRoadCorner(): DistrictLot[] {
  const mint = '#7fd6a6',
    maroon = '#8e2b34',
    lattice = '#f3f2ee';
  return [
    // East corner: an older unplastered brick house with a blue tin awning.
    lot('ec60a341', 'Brick house at the side road', southRing(77.5, 86.4, 18.5), {
      ground: 3.1,
      levels: [2.9],
      wall: '#a5553d',
      sideWall: '#9a4d37',
      faces: [
        {
          dir: SOUTH_SIDE,
          hint: southHint(77.5, 86.4),
          row: 'aitabare-south',
          pier: '#94472f',
          fascia: '#a5553d',
          recess: 0.8,
          bays: [
            { w: 3.0, kind: 'open', room: 'goods', canopy: '#2f6db5' },
            { w: 2.8, kind: 'shutter', tint: '#7d8a92' },
            { w: 3.1, kind: 'open', room: 'goods', canopy: '#2f6db5' },
          ],
          floors: [
            {
              kind: 'windows',
              wins: spread(8.9, 3, 1.3, { h: 1.3, cols: 2, frame: '#3a3d40' }),
              surround: '#c9b9a3',
            },
          ],
          roofRail: 'bars',
          roofRailColour: '#3a3d40',
          extra: (e) => {
            for (let y = 0.5; y < 6; y += 0.3) e.box(0, y, 0.005, 8.9, 0.02, 0.01, '#c58a6e');
            board(e, 'kirana', 0.35, 2.55, 2.4, 0.25);
          },
        },
      ],
    }),
    // West corner: mint-green house with arched balconies, set behind the corner kiosk.
    lot('49361093', 'Green house at the side road', boxRing(95.8, 106, 10.6, 24), {
      ground: 3.2,
      levels: [3.0, 3.0],
      wall: mint,
      sideWall: '#73c99a',
      plainReturns: true,
      parapet: 0.25,
      faces: [
        {
          dir: SOUTH_SIDE,
          hint: aitabareAt(100.9, 10.6),
          pier: mint,
          fascia: maroon,
          recess: 0.6,
          bays: [
            { w: 3.2, kind: 'shutter', tint: '#3b6fb0' },
            { w: 1.4, kind: 'door' },
            { w: 3.2, kind: 'shutter', tint: '#3b6fb0' },
            { w: 2.4, kind: 'blank' },
          ],
          floors: [
            {
              kind: 'balcony',
              slab: maroon,
              rail: lattice,
              railKind: 'lattice',
              wins: spread(10.2, 3, 1.5, { h: 1.9, sill: 0.25, cols: 2, frame: '#6b3a2a' }),
            },
            {
              kind: 'balcony',
              slab: maroon,
              rail: lattice,
              railKind: 'lattice',
              wins: spread(10.2, 3, 1.5, { h: 1.9, sill: 0.25, cols: 2, frame: '#6b3a2a' }),
            },
          ],
          roofRail: 'none',
          extra: (e, top) => {
            for (const y of [3.2, 6.2]) {
              for (const x of [0, 3.35, 6.75, 9.95])
                e.box(x, y + 0.22, 0.25, 0.25, 2.78, 0.25, mint);
              for (const x of [0.25, 3.6, 7.0]) e.arch(x, y + 2.25, 0.3, 3.1, 0.55, mint, 0.22);
              e.box(0, y + 2.8, 0.25, 10.2, 0.2, 0.3, maroon);
            }
            // Dark green tin roof, hipped, with a white diamond on its front.
            const D = 13.4;
            e.put(
              new THREE.ConeGeometry(1, 2.2, 4, 1)
                .rotateY(Math.PI / 4)
                .scale((10.2 / Math.SQRT2) * 1.18, 1, (D / Math.SQRT2) * 1.12)
                .translate(5.1, top + 1.1, -D / 2 + 0.3),
              '#2f5f4a',
            );
            e.put(
              new THREE.BoxGeometry(0.75, 0.75, 0.08)
                .rotateZ(Math.PI / 4)
                .translate(5.1, top + 0.75, 0.55),
              '#ecebe5',
            );
            e.box(0, top - 0.05, -0.1, 10.2, 0.3, 0.65, '#2e4f8a');
          },
        },
        {
          dir: EAST,
          hint: aitabareAt(95.8, 17.3),
          pier: mint,
          fascia: maroon,
          recess: 0.4,
          bays: [
            { w: 4.0, kind: 'blank' },
            { w: 1.4, kind: 'door' },
            { w: 8.0, kind: 'blank' },
          ],
          floors: [
            {
              kind: 'windows',
              slab: maroon,
              wins: spread(13.4, 4, 1.4, { h: 1.4, cols: 2, frame: '#6b3a2a' }),
              surround: lattice,
            },
            {
              kind: 'windows',
              slab: maroon,
              wins: spread(13.4, 4, 1.4, { h: 1.4, cols: 2, frame: '#6b3a2a' }),
              surround: lattice,
            },
          ],
          roofRail: 'none',
          extra: (e) => {
            // Blue steel stair up the north end of the side-road wall, with its landing.
            e.extStairFlight(7.2, 0, 0.15, 4.6, 1.05, 3.2, 14, '#2a62b8');
            e.box(11.8, 3.1, 0.15, 1.6, 0.12, 1.05, '#2a62b8');
            e.railing(11.8, 3.22, 1.15, 1.6, 0.95, '#2a62b8', 'bars');
            e.solid(7.2, 0.15, 3.0, 1.05, 0, 1.6);
          },
        },
      ],
    }),
    // Further west: a plain plastered three-storey house.
    lot(undefined, 'House west of the side road', southRing(106, 115.5, 19), {
      ground: 3.2,
      levels: [2.95, 2.95],
      wall: '#e3d6bf',
      sideWall: '#d2c3a8',
      faces: [
        {
          dir: SOUTH_SIDE,
          hint: southHint(106, 115.5),
          row: 'aitabare-south',
          pier: '#cdbd9f',
          recess: 0.9,
          bays: [
            { w: 3.0, kind: 'shutter', tint: '#8f969a' },
            { w: 3.2, kind: 'open', room: 'goods' },
            { w: 3.3, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#3a3d40',
              railKind: 'bars',
              wins: spread(9.5, 3, 1.5, { h: 1.9, sill: 0.3 }),
            },
            { kind: 'windows', wins: spread(9.5, 3, 1.4, { h: 1.35 }) },
          ],
          extra: (e) => board(e, 'm8', 3.3, 2.7, 3.0, 0.2),
        },
      ],
    }),
  ];
}

/** Vegetable and fruit stalls under blue tin roofs along the east side of the side road. */
function sideRoadStalls(B: Buckets, col: CollisionWorld | null) {
  const e = new Elev(
    new Face(v(...aitabareAt(SIDE_ROAD.s0 - 0.2, 6)), v(...aitabareAt(SIDE_ROAD.s0 - 0.2, 46))),
    B,
    col,
  );
  const rand = mulberry32(186);
  const produce = ['#e8892a', '#4f9a3a', '#c8342c', '#e6c63a', '#7a4a8c', '#9cc24a', '#d95f2b'];
  for (let x = 0; x < 39.5; x += 3.9) {
    const w = 3.7;
    // Posts, a low back wall and the blue tin roof sloping to the road.
    for (const px of [x, x + w - 0.08]) {
      e.box(px, 0, -0.1, 0.08, 2.55, 0.08, '#5b4a3a');
      e.box(px, 0, -2.9, 0.08, 2.85, 0.08, '#5b4a3a');
    }
    e.box(x, 0, -3.0, w, 1.1, 0.12, '#9b4b32');
    e.put(
      new THREE.BoxGeometry(w + 0.1, 0.05, 3.6).rotateX(-0.11).translate(x + w / 2, 2.72, -1.25),
      rand() < 0.8 ? '#2f6db5' : '#c9342c',
    );
    // Sloping display boards stacked with produce, crates under them.
    e.put(
      new THREE.BoxGeometry(w - 0.3, 0.08, 1.3).rotateX(0.32).translate(x + w / 2, 0.85, -0.85),
      '#7a5232',
    );
    for (let i = 0; i < 6; i++)
      e.put(
        new THREE.IcosahedronGeometry(0.22, 0)
          .scale(1.4, 0.55, 1)
          .translate(x + 0.45 + i * 0.52, 0.98 - (i % 2) * 0.05, -0.75 - (i % 2) * 0.35),
        produce[Math.floor(rand() * produce.length)]!,
      );
    for (let i = 0; i < 3; i++)
      e.box(x + 0.3 + i * 1.15, 0, -1.6, 0.55, 0.32, 0.4, rand() < 0.5 ? '#f2c230' : '#2f8b4d');
    e.solid(x, -1.9, w, 1.8, 0, 1.2);
  }
}

/** Tin-roofed corner kiosk on the west corner, open to Aitabare and the side road. */
function cornerKiosk(B: Buckets, col: CollisionWorld | null) {
  const e = new Elev(
    new Face(v(...aitabareAt(95.8, FRONT)), v(...aitabareAt(101.6, FRONT))),
    B,
    col,
  );
  const W = e.W;
  for (const [x, z] of [
    [0.05, -0.1],
    [W - 0.15, -0.1],
    [0.05, -5.2],
    [W - 0.15, -5.2],
  ] as const) {
    e.box(x, 0, z, 0.1, 2.75, 0.1, '#6d6a63');
    e.solid(x, z, 0.1, 0.1, 0, 2.7);
  }
  e.put(
    new THREE.BoxGeometry(W + 0.9, 0.06, 6.3).rotateX(-0.08).translate(W / 2, 2.95, -2.6),
    '#a9aaa6',
  );
  for (let x = 0; x < W + 0.4; x += 0.3)
    e.box(x - 0.4, 2.98 + 0.25, -5.6, 0.04, 0.02, 6.2, '#8d8e8a');
  e.box(0.1, 0.0, -5.3, W - 0.2, 0.22, 5.2, '#8c8a83');
  e.floor(0.1, -5.3, W - 0.2, 5.2, 0.22);
  e.box(0.3, 0.22, -1.2, W - 2.2, 0.9, 0.5, '#d9d4ca');
  e.solid(0.3, -1.2, W - 2.2, 0.5, 0, 1.2);
  e.skin(0.25, 0.22, -5.15, W - 0.5, 2.4, art.goods, '#ffffff', 'innerPaint');
  e.box(0.2, 0.22, -5.25, W - 0.4, 2.5, 0.08, '#e9e4d8');
  // White vertical board on the front post.
  upright(e, 'general_store', W - 0.3, 0.4, 2.2, 0.06, '#c8282d');
  board(e, 'poster_c', 2.0, 1.7, 0.7, -0.8);
}

/** Concrete pole on the west corner with a solar street lamp and a cluster of boards. */
function solarPole(
  props: { raw: (g: THREE.BufferGeometry, c: string) => void },
  col: CollisionWorld | null,
) {
  const [x, z] = aitabareAt(95.6, HALF_ROAD + 0.9);
  props.raw(new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8).translate(x, 4.1, z), '#a9a69f');
  props.raw(
    new THREE.BoxGeometry(1.5, 0.06, 1.0).rotateX(0.5).translate(x, 8.45, z + 0.2),
    '#1d2b4f',
  );
  props.raw(
    new THREE.BoxGeometry(1.58, 0.05, 1.08).rotateX(0.5).translate(x, 8.42, z + 0.2),
    '#c9ccd0',
  );
  props.raw(new THREE.BoxGeometry(0.3, 0.55, 0.3).translate(x, 6.9, z), '#d9d9d4');
  props.raw(new THREE.BoxGeometry(0.95, 0.12, 0.25).translate(x - 0.5, 6.4, z), '#4a4b4d');
  props.raw(new THREE.BoxGeometry(0.6, 0.85, 0.5).translate(x, 5.2, z), '#4f5052');
  col?.addCircle(x, z, 0.22, 0, 8, 8);
}

/** Brick-red interlocking pavers down the side road. */
function sideRoadPavers(): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#6f6660';
  g.fillRect(0, 0, 128, 128);
  const tones = ['#a4705e', '#9a6656', '#b07a66', '#8f6150', '#a87562'];
  for (let row = 0; row < 8; row++)
    for (let col = -1; col < 4; col++) {
      g.fillStyle = tones[(row * 7 + col * 3 + 11) % tones.length]!;
      g.fillRect(col * 32 + (row % 2) * 16 + 1, row * 16 + 1, 30, 14);
    }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  const { s0, s1, t0, t1 } = SIDE_ROAD;
  const corners = [aitabareAt(s0, t0), aitabareAt(s1, t0), aitabareAt(s1, t1), aitabareAt(s0, t1)];
  const tile = 2.0;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      corners.flatMap(([x, z]) => [x, 0.075, z]),
      3,
    ),
  );
  geo.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      [0, 0, (s1 - s0) / tile, 0, (s1 - s0) / tile, (t1 - t0) / tile, 0, (t1 - t0) / tile],
      2,
    ),
  );
  geo.setIndex([0, 2, 1, 0, 3, 2]);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  mesh.name = 'Aitabare side road pavers';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Mapped footprints that reach into the side road are cut back to its edge (the
 * larger part is kept); a sliver left on the road is dropped.
 */
function clearSideRoad(buildings: readonly BuildingRecord[]): Map<string, BuildingRecord | null> {
  const out = new Map<string, BuildingRecord | null>();
  const u = v(U.x, U.z),
    base = v(O.x, O.z).dot(u);
  const nU = u.clone().negate();
  for (const b of buildings) {
    const ring = b.polys[0]?.[0];
    if (!ring) continue;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2) pts.push(v(ring[i]!, ring[i + 1]!));
    const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length,
      cz = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    const t = (cx - O.x) * N.x + (cz - O.z) * N.z;
    if (t < SIDE_ROAD.t0 || t > SIDE_ROAD.t1 + 20) continue;
    const full = Math.abs(signedArea(pts));
    const east = clipPolygon(pts, u, base + SIDE_ROAD.s0 - 0.3);
    const west = clipPolygon(pts, nU, -(base + SIDE_ROAD.s1 + 0.3));
    const ea = east.length >= 3 ? Math.abs(signedArea(east)) : 0,
      wa = west.length >= 3 ? Math.abs(signedArea(west)) : 0;
    if (ea + wa > full - 0.5) continue; // clear of the road
    const keep = ea >= wa ? east : west;
    const area = Math.max(ea, wa);
    out.set(b.id, area < 15 ? null : { ...b, polys: [[keep.flatMap((p) => [p.x, p.y])]] });
  }
  return out;
}

function dharanCorner(): DistrictLot[] {
  return [
    // D1: Hotel Heritage under the Global consultancy roof board.
    lot('656fca75', 'Hotel Heritage', [-7.2, -150.0, -7.4, -157.0, -22.5, -157.0, -22.5, -150.0], {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0],
      wall: '#efe7d9',
      sideWall: '#ddd1bd',
      faces: [
        {
          dir: [1, 0],
          hint: [-7.3, -153.5],
          row: 'dharan-left',
          pier: '#c9bca6',
          fascia: '#1b1c1e',
          recess: 1.0,
          bays: [
            { w: 3.5, kind: 'open', room: 'clothes' },
            { w: 1.3, kind: 'door' },
            { w: 2.2, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            {
              kind: 'balcony',
              rail: '#f4f0e8',
              railKind: 'baluster',
              wins: spread(7, 2, 1.8, { h: 1.9, sill: 0.3 }),
            },
            { kind: 'windows', wins: spread(7, 2, 1.6, { h: 1.45 }) },
            { kind: 'windows', wins: spread(7, 2, 1.6, { h: 1.45 }) },
          ],
          extra: (e, top) => {
            board(e, 'ms_collection', 0.2, 2.86, 3.4, 0.2);
            board(e, 'heritage', 0.5, 6.95, 6.0, 0.3);
            board(e, 'global_banner', 0.3, 9.8, 6.4, 0.3);
            for (const x of [0.6, 3.4, 6.2]) e.box(x, top, -0.8, 0.14, 1.4, 0.14, '#4a4744');
            board(e, 'global_roof', 0.4, top + 1.2, 6.2, -0.7, '#3a3b3d');
          },
        },
      ],
    }),
    // The rest of the mapped block behind Heritage: a plain rear wing.
    lot(
      undefined,
      'Heritage rear wing',
      [-19.0, -157.0, -28.0, -157.0, -27.9, -160.2, -19.0, -160.0],
      {
        ground: 3.2,
        levels: [3.0, 3.0],
        wall: '#ddd1bd',
        plainReturns: true,
        faces: [
          {
            dir: [0, -1],
            hint: [-23.5, -157.0],
            pier: '#c9bca6',
            recess: 0.3,
            bays: [{ w: 9, kind: 'blank' }],
            floors: [
              { kind: 'windows', wins: spread(9, 3, 1.3, { h: 1.3 }) },
              { kind: 'windows', wins: spread(9, 3, 1.3, { h: 1.3 }) },
            ],
          },
        ],
      },
    ),
    // D2: Nepal SBI Bank over the Purwanchal ice-cream parlour, roof kiosk, blue stair.
    lot('aeee99e7', 'Nepal SBI Bank', [-7.4, -157.0, -7.6, -164.0, -19.0, -164.0, -19.0, -157.0], {
      ground: 3.5,
      levels: [3.1, 3.0],
      wall: '#f2f0ea',
      sideWall: '#dedbd2',
      faces: [
        {
          dir: [1, 0],
          hint: [-7.5, -160.5],
          row: 'dharan-left',
          pier: '#d9d6ce',
          fascia: '#f2f0ea',
          recess: 1.1,
          bays: [
            { w: 1.3, kind: 'glass', tint: '#1d4f9c' },
            { w: 3.6, kind: 'open', room: 'lobby' },
            { w: 2.1, kind: 'door' },
          ],
          floors: [
            { kind: 'windows', wins: spread(7, 2, 2.6, { h: 1.6, cols: 3, skin: art.blueGlass }) },
            { kind: 'windows', wins: spread(7, 2, 2.4, { h: 1.5, cols: 3 }) },
          ],
          roofRail: 'bars',
          roofRailColour: '#3a3d40',
          extra: (e, top) => {
            board(e, 'atm', 0.15, 2.7, 1.1, 0.2);
            board(e, 'icecream', 1.4, 2.82, 4.6, 0.2);
            board(e, 'sbi', 0.3, 4.15, 6.4, 0.3);
            board(e, 'anjali', 1.0, 7.25, 5.0, 0.3);
            // Blue external stair up the right (south) end.
            e.extStairFlight(5.0, 0, 0.1, 1.9, 1.0, 3.5, 12, '#2a5ea8');
            // Octagonal glass kiosk with a dark hipped roof on the terrace.
            const [cx, cz] = [3.5, -3.5];
            e.put(
              new THREE.CylinderGeometry(1.5, 1.5, 0.15, 8).translate(cx, top + 0.075, cz),
              '#bdb6a8',
            );
            e.put(
              new THREE.CylinderGeometry(1.35, 1.35, 2.3, 8, 1, true).translate(cx, top + 1.3, cz),
              '#88b4c8',
              'glazing',
            );
            e.put(new THREE.ConeGeometry(1.85, 1.2, 8).translate(cx, top + 3.05, cz), '#2d2f33');
            for (let i = 0; i < 8; i++) {
              const a = (i / 8) * Math.PI * 2;
              e.box(
                cx + Math.cos(a) * 1.35 - 0.05,
                top + 0.15,
                cz + Math.sin(a) * 1.35 - 0.05,
                0.1,
                2.3,
                0.1,
                '#e8e6e0',
              );
            }
          },
        },
      ],
    }),
  ];
}

// ---------------------------------------------------------------- Gorkha lane

const LANE_SOUTH = -106.8;
const LANE_NORTH = -112.5;

function laneLots(): DistrictLot[] {
  const ring = (x0: number, x1: number, back: number) => [
    x0,
    LANE_NORTH,
    x1,
    LANE_NORTH,
    x1,
    back,
    x0,
    back,
  ];
  const face = (x0: number, x1: number, f: Omit<FaceSpec, 'dir' | 'hint'>): FaceSpec => ({
    dir: [0, 1],
    hint: [(x0 + x1) / 2, LANE_NORTH],
    row: 'gorkha-lane',
    ...f,
  });
  const upper = (n: number, W: number, wall: string): Storey[] =>
    Array.from({ length: n }, (_, k) =>
      k % 2
        ? {
            kind: 'windows',
            wins: spread(W, Math.max(2, Math.round(W / 3.4)), 1.5, { h: 1.4 }),
            surround: '#e6e1d6',
          }
        : {
            kind: 'balcony',
            rail: '#3a3d40',
            railKind: 'bars',
            slab: wall === '#d9d6cf' ? '#c7c2b7' : '#d3ccbe',
            wins: spread(W, Math.max(2, Math.round(W / 3.4)), 1.6, { h: 1.95, sill: 0.3 }),
          },
    );
  return [
    lot('8ca1afed', 'Gorkha lane block 1', ring(-27.9, -14.4, -118.6), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0, 3.0, 3.0],
      wall: '#e5d3b3',
      faces: [
        face(-27.9, -14.4, {
          pier: '#d3c2a2',
          recess: 0.9,
          bays: [
            { w: 2.9, kind: 'open', room: 'goods' },
            { w: 2.9, kind: 'open', room: 'goods' },
            { w: 1.5, kind: 'door' },
            { w: 2.9, kind: 'open', room: 'goods' },
            { w: 3.3, kind: 'shutter', tint: '#5f7da8' },
          ],
          floors: upper(5, 13.5, '#e5d3b3'),
          extra: (e) => {
            board(e, 'm7', 0.15, 2.82, 2.8, 0.2);
            board(e, 'm8', 3.05, 2.82, 2.8, 0.2);
            board(e, 'm10', 7.4, 2.82, 2.8, 0.2);
            board(e, 'm1', 10.3, 2.82, 3.0, 0.2);
          },
        }),
      ],
    }),
    lot('8c125bdc', 'Gorkha lane block 2', ring(-35.2, -27.9, -126.4), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0, 3.0],
      wall: '#d9d6cf',
      faces: [
        face(-35.2, -27.9, {
          pier: '#c7c2b7',
          recess: 0.9,
          bays: [
            { w: 3.6, kind: 'open', room: 'goods' },
            { w: 3.7, kind: 'open', room: 'salon' },
          ],
          floors: upper(4, 7.3, '#d9d6cf'),
          extra: (e) => {
            board(e, 'm3', 0.15, 2.82, 3.4, 0.2);
            board(e, 'photo', 3.75, 2.82, 3.4, 0.2);
          },
        }),
      ],
    }),
    lot(undefined, 'Gorkha Abhushan', ring(-42, -35.2, -120), {
      ground: 3.4,
      levels: [3.0, 2.9],
      wall: '#f0e9dc',
      faces: [
        face(-42, -35.2, {
          pier: '#c9a54a',
          fascia: '#8e1b1f',
          recess: 1.0,
          bays: [
            { w: 4.2, kind: 'open', room: 'lobby' },
            { w: 2.6, kind: 'shutter', tint: '#c9c6bb' },
          ],
          floors: [
            { kind: 'windows', wins: spread(6.8, 2, 1.6, { h: 1.45 }), surround: '#e0c98f' },
            {
              kind: 'balcony',
              rail: '#c9a54a',
              railKind: 'baluster',
              wins: spread(6.8, 2, 1.6, { h: 1.9, sill: 0.3 }),
            },
          ],
          extra: (e) => board(e, 'abhushan', 0.3, 2.75, 4.0, 0.2, '#6b1418'),
        }),
      ],
    }),
    lot('fe7a656f', 'Gorkha lane block 4', ring(-49.9, -42, -122.4), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0, 3.0, 3.0, 3.0],
      wall: '#cfd9cf',
      faces: [
        face(-49.9, -42, {
          pier: '#b9c6b9',
          recess: 0.9,
          bays: [
            { w: 3.9, kind: 'open', room: 'goods' },
            { w: 4.0, kind: 'shutter', tint: '#c64b3b' },
          ],
          floors: upper(6, 7.9, '#cfd9cf'),
          extra: (e) => {
            board(e, 'm9', 0.15, 2.82, 3.6, 0.2);
            board(e, 'tailor', 4.1, 2.82, 3.6, 0.2);
          },
        }),
      ],
    }),
    lot('ccfe4c4b', 'Gorkha lane block 5', ring(-64.5, -49.9, -125.2), {
      ground: 3.4,
      levels: [3.0, 3.0, 3.0, 3.0, 3.0, 3.0],
      wall: '#e8dcc6',
      faces: [
        face(-64.5, -49.9, {
          pier: '#d4c5ab',
          recess: 0.9,
          bays: [
            { w: 3.0, kind: 'shutter', tint: '#c9c6bb' },
            { w: 3.0, kind: 'open', room: 'goods' },
            { w: 1.6, kind: 'door' },
            { w: 3.5, kind: 'open', room: 'goods' },
            { w: 3.5, kind: 'open', room: 'clothes' },
          ],
          floors: upper(6, 14.6, '#e8dcc6'),
          extra: (e) => {
            board(e, 'm5', 3.05, 2.82, 2.9, 0.2);
            board(e, 'm2', 7.65, 2.82, 3.3, 0.2);
            board(e, 'm4', 11.15, 2.82, 3.3, 0.2);
          },
        }),
      ],
    }),
    // The rear spot of 44c1d532 once its frontage was trimmed: a plain grey three-storey.
    lot(
      undefined,
      'Rear block behind Gorkha',
      [-24.2, -82.0, -39.3, -81.8, -39.4, -90.6, -24.2, -90.9],
      {
        ground: 3.2,
        levels: [3.0, 3.0],
        wall: '#aeaca6',
        faces: [
          {
            dir: [0, 1],
            hint: [-31.8, -81.9],
            pier: '#9f9d97',
            recess: 0.6,
            bays: [
              { w: 3.0, kind: 'shutter', tint: '#9aa1a6' },
              { w: 1.4, kind: 'door' },
              { w: 10.7, kind: 'blank' },
            ],
            floors: [
              { kind: 'windows', wins: spread(15.1, 4, 1.4, { h: 1.35 }) },
              { kind: 'windows', wins: spread(15.1, 4, 1.4, { h: 1.35 }) },
            ],
          },
        ],
      },
    ),
  ];
}

/** Sixteen small mobile shops built against the north wall of Gorkha Department Store. */
function gorkhaLaneShops(B: Buckets, col: CollisionWorld | null) {
  const e = new Elev(new Face(v(-5.0, -106.7), v(-59.8, -106.1)), B, col);
  const keys: BoardKey[] = [
    'm1',
    'm2',
    'm3',
    'm4',
    'm6',
    'm5',
    'm7',
    'm8',
    'tailor',
    'm9',
    'm10',
    'm3',
    'm1',
    'photo',
    'm2',
    'm6',
  ];
  const unit = 2.9,
    x0 = 1.0,
    canopy = 3.45;
  const rooms = [art.goods, art.glass, art.goods, art.salon, art.goods, art.clothes] as const;
  keys.forEach((key, i) => {
    const x = x0 + i * unit;
    e.box(x, 0, 0, 0.24, canopy, 0.4, '#dcd7cd');
    const shut = i === 4 || i === 11;
    if (shut)
      e.shutter(x + 0.26, 0.12, 0.12, unit - 0.28, canopy - 0.5, i === 4 ? '#5f7da8' : '#c9c6bb');
    else {
      e.skin(
        x + 0.26,
        0.12,
        0.04,
        unit - 0.28,
        canopy - 0.45,
        rooms[i % rooms.length]!,
        '#ffffff',
        'innerPaint',
      );
      e.box(x + 0.3, 0.12, 0.35, unit - 0.36, 0.45, 0.5, '#3b3d40');
      e.box(x + 0.32, 0.57, 0.37, unit - 0.4, 0.5, 0.46, '#a9c8cf', 'glazing');
      e.box(x + 0.3, 1.07, 0.35, unit - 0.36, 0.04, 0.5, '#d9d9d4');
      e.box(x + 0.26, canopy - 0.62, 0.06, unit - 0.28, 0.3, 0.22, '#5d5c55');
    }
    board(e, key, x + 0.3, canopy - 0.05, unit - 0.36, 0.42);
  });
  const end = x0 + keys.length * unit;
  e.box(end, 0, 0, 0.24, canopy, 0.4, '#dcd7cd');
  e.box(x0 - 0.1, canopy + 0.48, 0, end - x0 + 0.44, 0.12, 1.15, '#cfc8bb');
  e.solid(x0, 0, end - x0 + 0.24, 0.9, 0, canopy);
  // The plastered wall between the shops and Gorkha's upper floors.
  e.box(x0 - 0.1, 0, -0.02, end - x0 + 0.44, canopy + 0.5, 0.04, '#d8d0c0');
}

/** The lane's pointer sign at its mouth and the Gorakha Hotel porch at its far end. */
function laneSigns(B: Buckets, col: CollisionWorld | null) {
  const mouth = new Elev(new Face(v(-4.0, -107.05), v(-5.6, -107.05)), B, col);
  mouth.cylinder(0.8, 0, 0.1, 0.06, 3.3, '#4a4b4d', 8);
  board(mouth, 'lane_arrow', 0.05, 2.45, 1.5, 0.18, '#7a1418');
  mouth.solid(0.7, 0, 0.2, 0.2, 0, 3);
  const porch = new Elev(new Face(v(-62.9, -106.9), v(-62.9, -112.3)), B, col);
  for (const x of [0.4, 4.7]) {
    porch.box(x, 0, 0, 0.3, 3.2, 0.3, '#f1ece2');
    porch.box(x, 0, 1.9, 0.3, 3.2, 0.3, '#f1ece2');
    porch.solid(x, 0, 0.3, 0.3, 0, 3.2);
    porch.solid(x, 1.9, 0.3, 0.3, 0, 3.2);
  }
  porch.box(0.2, 3.2, -0.1, 5.0, 0.25, 2.5, '#e3dccd');
  porch.steps(1.3, 2.8, 0, 2, '#9a9184');
  porch.box(1.6, 0.52, -0.06, 2.2, 2.2, 0.06, '#3b2a22');
  board(porch, 'hotel_porch', 0.75, 3.48, 3.9, 2.42, '#4a1412');
}

// ---------------------------------------------------------------- ground

const ROWS: RowSpec[] = [
  {
    name: 'aitabare-north',
    curb: Array.from({ length: 13 }, (_, i) => aitabareAt(-1 + i * 10.5, -HALF_ROAD)),
    maxWidth: 6,
    finish: 'dusty',
  },
  {
    name: 'aitabare-south',
    curb: Array.from({ length: 13 }, (_, i) => aitabareAt(-1 + i * 10.5, HALF_ROAD)),
    maxWidth: 6,
    finish: 'dusty',
  },
  {
    name: 'dharan-left',
    curb: [
      [-4.5, -144],
      [-3.5, -161],
      [-3.0, -173],
    ],
    maxWidth: 4.5,
    finish: 'dusty',
  },
  {
    name: 'dharan-corner',
    curb: [
      [-2.6, -177],
      [-0.5, -201],
    ],
    maxWidth: 3,
    finish: 'dusty',
  },
];

function carriageways() {
  const aitabare: RoadSection[] = [];
  for (let s = -3.5; s <= 124; s += 4)
    aitabare.push([aitabareAt(s, -HALF_ROAD), aitabareAt(s, HALF_ROAD)]);
  const lane: RoadSection[] = [];
  for (let x = -5.2; x >= -62.6; x -= 4.1)
    lane.push([
      [x, LANE_NORTH + 0.1],
      [x, LANE_SOUTH + 0.05],
    ]);
  const mesh = buildSurveyCarriageways({ aitabare, gorkhaLane: lane });
  if (mesh) mesh.name = 'Aitabare carriageways';
  return mesh;
}

// ---------------------------------------------------------------- street props

export class Props {
  private readonly parts: THREE.BufferGeometry[] = [];
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly people: { x: number; z: number; dx: number; dz: number }[] = [];
  private readonly vehicles: Parked[] = [];

  private readonly crowns: Record<
    'roadside' | 'ashoka',
    { at: THREE.Matrix4; colour: THREE.Color }[]
  > = { roadside: [], ashoka: [] };

  constructor(private readonly col: CollisionWorld | null) {}

  /** Place a vertex-coloured model; pure-white parts take the tint. */
  add(
    geo: THREE.BufferGeometry,
    x: number,
    z: number,
    yaw: number,
    tint?: string,
    scale = 1,
    y = 0,
  ) {
    const g = geo.clone();
    if (tint) {
      const c = g.getAttribute('color') as THREE.BufferAttribute,
        t = new THREE.Color(tint),
        k = new THREE.Color();
      for (let i = 0; i < c.count; i++) {
        k.fromBufferAttribute(c, i);
        if (k.equals(this.white)) c.setXYZ(i, t.r, t.g, t.b);
      }
    }
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
        new THREE.Vector3(scale, scale, scale),
      ),
    );
    this.parts.push(g);
  }

  /** Leaves of a tree standing here; `shape` stretches the crown before `scale`. */
  leaves(
    kind: 'roadside' | 'ashoka',
    x: number,
    z: number,
    yaw: number,
    tint: string,
    scale = 1,
    y = 0,
    shape: [number, number, number] = [1, 1, 1],
  ) {
    const at = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(...shape).multiplyScalar(scale),
    );
    this.crowns[kind].push({ at, colour: new THREE.Color(tint).multiplyScalar(1.7) });
  }

  /** Someone standing here: World.ts dresses and draws them (townsfolk.ts). */
  person(x: number, z: number, yaw: number) {
    this.people.push({ x, z, dx: Math.cos(yaw), dz: -Math.sin(yaw) });
  }

  /** Something parked here: drawn with the rest of the town's (parkedVehicles.ts). */
  vehicle(kind: VehicleKind, x: number, z: number, yaw: number, colour = '#2c2f33') {
    this.vehicles.push({ kind, x, z, yaw, colour });
  }

  raw(geo: THREE.BufferGeometry, colour: string) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const name of Object.keys(g.attributes))
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    const c = new THREE.Color(colour),
      n = g.getAttribute('position').count,
      rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.parts.push(g);
  }

  /** A cable hanging between two points with a little sag. */
  wire(a: THREE.Vector3, b: THREE.Vector3, sag: number, colour = '#1c1c1c') {
    const segs = 8;
    let prev = a.clone();
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const p = a.clone().lerp(b, t);
      p.y -= sag * 4 * t * (1 - t);
      const len = prev.distanceTo(p);
      const mid = prev.clone().add(p).multiplyScalar(0.5);
      const g = new THREE.BoxGeometry(len, 0.022, 0.022);
      const dir = p.clone().sub(prev).normalize();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir));
      g.translate(mid.x, mid.y, mid.z);
      this.raw(g, colour);
      prev = p;
    }
  }

  solidBox(x: number, z: number, halfW: number, halfD: number, yaw: number, h = 1.2) {
    this.col?.addBox(x, z, halfW, halfD, -yaw, 0, h);
  }

  solidCircle(x: number, z: number, r: number, h = 3) {
    this.col?.addCircle(x, z, r, 0, h, 8);
  }

  mesh(name: string) {
    const geo = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.people = this.people;
    mesh.userData.vehicles = this.vehicles;
    for (const [kind, list] of Object.entries(this.crowns)) {
      if (!list.length) continue;
      const crowns = new THREE.InstancedMesh(
        kind === 'ashoka' ? ashokaCrown() : roadsideCrown(),
        leafMaterial(),
        list.length,
      );
      list.forEach((t, i) => {
        crowns.setMatrixAt(i, t.at);
        crowns.setColorAt(i, t.colour);
      });
      crowns.name = `${name} leaves`;
      crowns.castShadow = true;
      crowns.receiveShadow = true;
      mesh.add(crowns);
    }
    return mesh;
  }
}

export function ashokaTrunk() {
  const g = new Props(null);
  g.raw(new THREE.CylinderGeometry(0.09, 0.12, 1.9, 6).translate(0, 0.95, 0), '#5d4632');
  return g.mesh('ashoka')!.geometry;
}

export const yawAlong = (dx: number, dz: number) => Math.atan2(-dz, dx);

function streetProps(col: CollisionWorld | null) {
  const props = new Props(col);
  const rand = mulberry32(20261206);
  const pole = poleGeometry(),
    trunk = trunkGeometry(),
    ashoka = ashokaTrunk();
  const roadYaw = yawAlong(U.x, U.z);
  const acrossYaw = yawAlong(N.x, N.z);
  const p3 = (s: number, t: number, y: number) => {
    const [x, z] = aitabareAt(s, t);
    return new THREE.Vector3(x, y, z);
  };

  // Poles on both footways with sagging cables, a few strung across the road.
  const poles: Record<'n' | 's', number[]> = { n: [6, 33, 60, 86, 113], s: [19, 46, 73, 101] };
  for (const [side, list] of Object.entries(poles) as ['n' | 's', number[]][]) {
    const t = side === 'n' ? -HALF_ROAD - 0.35 : HALF_ROAD + 0.35;
    list.forEach((s, i) => {
      const [x, z] = aitabareAt(s, t);
      // The model's cross-arms lie along its local z: turn them across the road.
      props.add(pole, x, z, acrossYaw - Math.PI / 2, undefined);
      props.solidCircle(x, z, 0.2, 9);
      const next = list[i + 1];
      if (next === undefined) return;
      for (const [y, dt, sag] of [
        [7.82, -0.85, 0.75],
        [7.82, 0.85, 0.8],
        [8.72, -0.3, 0.6],
        [8.72, 0.3, 0.55],
        [6.6, 0.15, 0.9],
      ] as const)
        props.wire(p3(s, t + dt, y), p3(next, t + dt, y), sag);
    });
  }
  for (const [sn, ss] of [
    [33, 19],
    [60, 73],
    [113, 101],
  ] as const)
    props.wire(p3(sn, -HALF_ROAD - 0.35, 7.0), p3(ss, HALF_ROAD + 0.35, 7.3), 0.9);
  // Cables from the Dharan line poles into Aitabare and down the Gorkha lane.
  props.wire(new THREE.Vector3(-2.8, 7.6, -176), p3(6, -HALF_ROAD - 0.35, 7.8), 0.6);
  solarPole(props, col);
  props.wire(new THREE.Vector3(-4.8, 7.2, -108), new THREE.Vector3(-60, 6.4, -109.8), 1.4);
  props.wire(new THREE.Vector3(-4.8, 7.0, -109.5), new THREE.Vector3(-60, 6.0, -111.6), 1.6);

  // Trees: ashokas along the north footway, a leafy tree in the compound and at the bend.
  for (const s of [14, 40, 79, 108]) {
    const [x, z] = aitabareAt(s, -HALF_ROAD - 1.0);
    const turn = rand() * 6;
    props.add(ashoka, x, z, turn);
    props.leaves('ashoka', x, z, turn, '#3f7f35');
    props.solidCircle(x, z, 0.25);
  }
  for (const [s, t] of [
    [52, 8.0],
    [120, -5.2],
  ] as const) {
    const [x, z] = aitabareAt(s, t);
    props.add(trunk, x, z, rand() * 6, undefined, 1.25);
    props.leaves('roadside', x, z, rand() * 6, '#4d8a3a', 1.35, 0.4);
    props.solidCircle(x, z, 0.3);
  }

  // Parked motorbikes nose-in along both kerbs, a row in the lane.
  const bikeTints = ['#b42a2a', '#1e1f21', '#2a4fa0', '#c8c8c4', '#1e1f21', '#7a1c24', '#22262a'];
  const parked: [number, number][] = [];
  for (let s = 3; s < 118; s += 1.0 + rand() * 1.6) {
    if (rand() < 0.72 || (s > 87 && s < 98)) continue;
    parked.push([s, rand() < 0.55 ? -1 : 1]);
  }
  for (const [s, side] of parked) {
    const t = side * (HALF_ROAD - 0.95);
    const [x, z] = aitabareAt(s, t);
    const yaw = acrossYaw + (side < 0 ? Math.PI : 0) + (rand() - 0.5) * 0.5;
    props.vehicle('bike', x, z, yaw, bikeTints[Math.floor(rand() * bikeTints.length)]);
    props.solidBox(x, z, 0.75, 0.25, yaw);
  }
  for (let x = -9; x > -58; x -= 1.1 + rand() * 2.2) {
    if (rand() < 0.72) continue;
    const z = LANE_NORTH + 0.9 + rand() * 0.3;
    const yaw = Math.PI / 2 + (rand() - 0.5) * 0.4;
    props.vehicle('bike', x, z, yaw, bikeTints[Math.floor(rand() * bikeTints.length)]);
    props.solidBox(x, z, 0.75, 0.25, yaw);
  }

  // Vehicles seen in the photos: a red car, a white van, an e-rickshaw.
  const vehicles: [VehicleKind, number, number, string, number][] = [
    ['car', 30, 1.3, '#b8222a', 2.1],
    ['microbus', 71, -1.4, '#f1f0ec', 2.6],
    ['tempo', 64, 1.6, '#2f8b4d', 1.6],
  ];
  for (const [kind, s, t, tint, half] of vehicles) {
    const [x, z] = aitabareAt(s, t);
    props.vehicle(kind, x, z, roadYaw + (t > 0 ? Math.PI : 0), tint);
    props.solidBox(x, z, half, 0.95, roadYaw, 1.8);
  }

  // Yellow crates outside Hotel Khukuri, a fruit cart, Dolphin's umbrella.
  for (let i = 0; i < 7; i++) {
    const [x, z] = aitabareAt(53 + (i % 4) * 0.55, -FRONT + 0.6 + Math.floor(i / 4) * 0.5);
    props.raw(
      new THREE.BoxGeometry(0.5, 0.32, 0.38)
        .rotateY(roadYaw)
        .translate(x, 0.16 + (i > 4 ? 0.32 : 0), z),
      '#f2c230',
    );
  }
  props.solidBox(...aitabareAt(54, -FRONT + 0.85), 1.2, 0.5, roadYaw, 0.7);
  {
    const [x, z] = aitabareAt(23, -FRONT + 1.4);
    props.raw(
      new THREE.BoxGeometry(1.6, 0.12, 0.9).rotateY(roadYaw).translate(x, 0.85, z),
      '#7a5232',
    );
    props.raw(
      new THREE.BoxGeometry(1.5, 0.22, 0.8).rotateY(roadYaw).translate(x, 1.0, z),
      '#e5a92a',
    );
    props.raw(
      new THREE.CylinderGeometry(0.3, 0.3, 0.06, 10)
        .rotateX(Math.PI / 2)
        .rotateY(roadYaw)
        .translate(x, 0.3, z),
      '#222',
    );
    props.solidBox(x, z, 0.8, 0.45, roadYaw);
  }
  {
    const [x, z] = aitabareAt(105, -FRONT + 1.3);
    props.raw(new THREE.CylinderGeometry(0.025, 0.025, 2.3, 6).translate(x, 1.15, z), '#d9d9d4');
    props.raw(new THREE.ConeGeometry(1.25, 0.45, 8).translate(x, 2.35, z), '#c8262c');
    props.raw(new THREE.BoxGeometry(0.9, 0.05, 0.9).translate(x, 0.72, z), '#e9e6df');
    props.solidCircle(x, z, 0.5, 1);
  }

  // People on the footways, at the cafe and in the lane.
  const person = (x: number, z: number, yaw: number) => {
    rand(); // keeps every later draw where it was
    props.person(x, z, yaw);
  };
  for (let i = 0; i < 20; i++) {
    const s = 2 + rand() * 115;
    const side = rand() < 0.5 ? -1 : 1;
    const t = side * (HALF_ROAD + 0.7 + rand() * 1.2);
    const [x, z] = aitabareAt(s, t);
    person(x, z, roadYaw + (rand() < 0.5 ? Math.PI : 0) + (rand() - 0.5) * 0.6);
  }
  for (const [s, t] of [
    [92.2, -6.9],
    [93.0, -7.3],
    [95.8, -6.2],
  ] as const) {
    const [x, z] = aitabareAt(s, t);
    person(x, z, acrossYaw + rand() * 2);
  }
  for (let i = 0; i < 9; i++) person(-8 - rand() * 50, -108.4 - rand() * 2.6, rand() * Math.PI * 2);

  pole.dispose();
  trunk.dispose();
  ashoka.dispose();
  return props.mesh('Aitabare street props');
}

// ---------------------------------------------------------------- build

export interface AitabareBuild {
  group: THREE.Group;
  replaced: Set<string>;
  /** Mapped buildings cut back to the side road's edge (null: removed). */
  reshaped: Map<string, BuildingRecord | null>;
  /** Every new lot's ground ring, so yard trees stay out of them. */
  footprints: number[][];
  entrances: { name: string; kind: string; at: THREE.Vector2; inward: THREE.Vector2 }[];
}

export function districtLots(): DistrictLot[] {
  return [...dharanCorner(), ...aitabareNorth(), ...aitabareSouth(), ...laneLots()];
}

export function* aitabareSteps(
  buildings: readonly BuildingRecord[],
  map: THREE.Texture,
  collider: CollisionWorld | null,
): Steps<AitabareBuild> {
  const group = new THREE.Group();
  group.name = 'aitabare-path';
  const buckets = new Buckets();
  const replaced = new Set<string>();
  const entrances: AitabareBuild['entrances'] = [];
  const faces = new Map<string, Face[]>(ROWS.map((r) => [r.name, []]));

  const footprints: number[][] = [];
  for (const { id, ring, spec } of districtLots()) {
    yield;
    footprints.push(ring);
    try {
      const { elevs, doors } = buildLot(spec, ring, buckets, collider);
      for (const d of doors) entrances.push({ name: spec.name, ...d });
      spec.faces.forEach((f, i) => {
        if (f.row && elevs[i]) faces.get(f.row)?.push(elevs[i]!.face);
      });
      if (id) for (const b of buildings) if (b.id.startsWith(id)) replaced.add(b.id);
    } catch (err) {
      console.warn(`aitabare: ${spec.name} not built`, err);
    }
  }
  yield;
  gorkhaLaneShops(buckets, collider);
  laneSigns(buckets, collider);
  sideRoadStalls(buckets, collider);
  cornerKiosk(buckets, collider);
  const reshaped = clearSideRoad(buildings.filter((b) => !replaced.has(b.id)));
  yield;
  group.add(...buckets.meshes(map, 'aitabare'));
  yield;

  const paving = ROWS.flatMap((row) => {
    const list = faces.get(row.name) ?? [];
    if (!list.length) return [];
    const first = row.curb[0]!,
      last = row.curb.at(-1)!;
    const axis = v(last[0] - first[0], last[1] - first[1]).normalize();
    const sorted = [...list].sort(
      (a, b) => Math.min(a.a.dot(axis), a.b.dot(axis)) - Math.min(b.a.dot(axis), b.b.dot(axis)),
    );
    return [rowPaving(row, sorted, collider)];
  });
  if (paving.length) {
    const merged = mergeGeometries(
      paving.map((g) => (g.index ? g.toNonIndexed() : g)),
      false,
    );
    if (merged) {
      merged.computeVertexNormals();
      const mesh = new THREE.Mesh(
        merged,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 1,
          side: THREE.DoubleSide,
        }),
      );
      mesh.name = 'Aitabare footways';
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
  yield;
  const roads = carriageways();
  if (roads) group.add(roads);
  const props = streetProps(collider);
  if (props) group.add(props);
  const pavers = sideRoadPavers();
  if (pavers) group.add(pavers);
  footprints.push(
    boxRing(SIDE_ROAD.s0 - 3.5, SIDE_ROAD.s0, 5, 46),
    boxRing(95.8, 101.6, FRONT, 10.6),
  );
  return { group, replaced, reshaped, footprints, entrances };
}
