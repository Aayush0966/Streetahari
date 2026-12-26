import * as THREE from 'three';
import type { VehicleKind } from '../sim/traffic';
import {
  AMBER,
  assemble,
  BLACK,
  body,
  CHROME,
  coachMaterial,
  GLASS,
  HEAD_LAMP,
  PAINT,
  RED_LAMP,
  SEAM,
  Sheet,
  type Finish,
  type Pen,
  type Piece,
  type Shape,
  type View,
} from './coachwork';
import { hull, pipe } from './motorbike';

/**
 * The vehicles of Itahari's roads, built with coachwork.ts: city-safari e-rickshaws, small
 * hatchbacks and SUVs, vans on the Biratnagar run, painted buses and trucks, and the
 * motorbikes everybody rides. Each has a full version and a plain one for far away; both
 * wear the same painted sheet. Metres, facing +x, standing on y = 0, within the lengths and
 * widths the traffic keeps to (sim/traffic.ts).
 */
export type Model = 'hatch' | 'suv' | 'microbus' | 'bus' | 'truck' | 'tempo' | 'bike';

/** What a kind of vehicle on the road can look like. */
export const MODELS: Record<VehicleKind, readonly Model[]> = {
  bike: ['bike'],
  tempo: ['tempo'],
  car: ['hatch', 'suv'],
  microbus: ['microbus'],
  bus: ['bus', 'truck'],
};

export const COLOURS: Record<Model, readonly string[]> = {
  bike: ['#1E2A55', '#16181b', '#7A1C1C', '#2C2F33', '#B9BCC0', '#1F4E8C', '#8f1d20'],
  tempo: ['#2f8f4a', '#1f6fae', '#2f8f4a', '#b8242c', '#23803f'],
  hatch: ['#e6e6e2', '#a9adb3', '#9c1c20', '#28476e', '#ececea', '#7a7f86'],
  suv: ['#efefec', '#2b3037', '#8a1d20', '#c9ccd0', '#4a5a52'],
  microbus: ['#eab81c', '#f1f0ec', '#eab81c', '#dfe3e6'],
  bus: ['#b3262a', '#1d6f8c', '#2f7a3e', '#e2dccb', '#6b2d6e'],
  truck: ['#c9641c', '#b3262a', '#2a5c93'],
};

/** Where people sit, on the seat pose of gait.ts: floor under the feet, facing `yaw`. */
export interface Seat {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
export const SEATS: Partial<Record<Model, readonly Seat[]>> = {
  tempo: [
    { x: 0.42, y: 0.33, z: 0, yaw: 0 },
    { x: -0.98, y: 0.33, z: 0.3, yaw: 0 },
    { x: -0.98, y: 0.33, z: -0.3, yaw: 0 },
    { x: -0.02, y: 0.33, z: 0.29, yaw: Math.PI },
  ],
};

export type Level = 'near' | 'far';

const STEEL: Finish = { fill: '#8d9094', rough: 0.38, metal: 0.7 };
const RUBBER: Finish = { fill: '#141415', rough: 0.86 };
const DARK: Finish = { fill: '#222326', rough: 0.6, metal: 0.2 };
const plain = (fill: string, rough = 0.6): Finish => ({ fill, rough });

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const lathe = (points: readonly (readonly [number, number])[], around: number) =>
  new THREE.LatheGeometry(
    points.map(([a, z]) => new THREE.Vector2(a, z)),
    around,
  ).rotateX(Math.PI / 2);

/** Tyre and rim. `z`: middle of the tyre; the rim faces outwards. */
function wheel(
  level: Level,
  x: number,
  r: number,
  z: number,
  width: number,
  look: 'alloy' | 'steel' | 'bike',
  steers = 0,
): Piece[] {
  const h = width / 2;
  const out = Math.sign(z) || 1;
  const at = [x, r, z, steers] as const;
  const pieces: Piece[] = [];
  const add = (geometry: THREE.BufferGeometry, finish: Finish) => {
    if (out < 0) geometry.rotateY(Math.PI);
    pieces.push({ geometry: geometry.translate(x, r, z), finish, wheel: at });
  };
  if (level === 'far') {
    add(lathe([[0, -h], [r, -h], [r, h], [r * 0.64, h], [0, h * 0.7]], 9), RUBBER); // prettier-ignore
    add(new THREE.CircleGeometry(r * 0.6, 7).translate(0, 0, h * 1.02), STEEL);
    return pieces;
  }
  const rim = look === 'bike' ? 0.71 : 0.66;
  const around = look === 'bike' ? 20 : 18;
  add(
    lathe([[r * rim, -h * 0.8], [r * 0.87, -h], [r, -h * 0.5], [r, h * 0.5], [r * 0.87, h], [r * rim, h * 0.8]], around), // prettier-ignore
    RUBBER,
  );
  if (look === 'bike') {
    for (let k = 0; k < 5; k++)
      add(
        box(r * 0.72, 0.026, 0.02, r * 0.36, 0, 0).rotateZ((k / 5) * Math.PI * 2 + 0.3),
        plain('#3a3d42', 0.4),
      );
    add(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 14).rotateX(Math.PI / 2).translate(0, 0, 0.05), STEEL); // prettier-ignore
    add(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 8).rotateX(Math.PI / 2), DARK);
    return pieces;
  }
  if (look === 'alloy') {
    add(lathe([[r * 0.66, h * 0.8], [r * 0.6, h * 0.55], [r * 0.58, -h * 0.2], [0, -h * 0.25]], around), plain('#1b1c1e', 0.7)); // prettier-ignore
    for (let k = 0; k < 5; k++)
      for (const s of [-1, 1])
        add(
          box(r * 0.56, r * 0.075, 0.02, r * 0.33, s * r * 0.06, h * 0.52)
            .rotateZ(s * 0.09)
            .rotateZ((k / 5) * Math.PI * 2),
          { fill: '#b4b8bd', rough: 0.3, metal: 0.75 },
        );
    add(
      lathe(
        [
          [r * 0.17, h * 0.35],
          [r * 0.15, h * 0.62],
          [0, h * 0.68],
        ],
        10,
      ),
      STEEL,
    );
    return pieces;
  }
  // Pressed steel: a dish with a hub and its nuts.
  add(
    lathe([[r * 0.66, h * 0.8], [r * 0.6, h * 0.5], [r * 0.44, -h * 0.1], [r * 0.3, h * 0.05], [r * 0.26, h * 0.5], [r * 0.1, h * 0.62], [0, h * 0.62]], around), // prettier-ignore
    { fill: '#a5a49e', rough: 0.55, metal: 0.4 },
  );
  for (let k = 0; k < 6; k++)
    add(
      box(0.03, 0.03, 0.03, r * 0.37, 0, h * 0.02).rotateZ((k / 6) * Math.PI * 2),
      plain('#4b4a47'),
    );
  return pieces;
}

/** Dark shapes behind the glass: backs of seats, someone at the wheel. */
function inside(p: Pen, sill: number, places: readonly (readonly [number, number, number])[]) {
  const dim: Finish = { fill: '#48535a', rough: 0.08, metal: 0.94 };
  for (const [x, y, r] of places) {
    p.disc(dim, x, y, r, r * 1.2);
    // Shoulders, down to the window sill and no further.
    p.area(
      dim,
      [
        [x - r * 2, sill],
        [x + r * 2, sill],
        [x + r * 1.95, y - r * 1.75],
        [x + r * 0.5, y - r * 0.9],
        [x - r * 0.5, y - r * 0.9],
        [x - r * 1.95, y - r * 1.75],
      ],
      r * 0.5,
    );
  }
}

interface Build {
  /** Its painted sides, if it has any. */
  sheet: (() => Sheet) | null;
  pieces: (level: Level, sheet: Sheet | null) => Piece[];
}

const four = (
  level: Level,
  xs: readonly [front: number, back: number],
  r: number,
  z: number,
  width: number,
  look: 'alloy' | 'steel',
) =>
  xs.flatMap((x, i) =>
    [z, -z].flatMap((side) => wheel(level, x, r, side, width, look, i === 0 ? 1 : 0)),
  );

/** Door mirrors on short stalks. */
const mirrors = (x: number, y: number, z: number, k = 1): Piece[] =>
  [1, -1].map((s) => ({
    geometry: hull(
      [
        { x: x - 0.05 * k, y, w: 0.075 * k, h: 0.055 * k, square: 3 },
        { x: x + 0.02 * k, y, w: 0.085 * k, h: 0.06 * k, square: 2.6 },
        { x: x + 0.08 * k, y, w: 0.03 * k, h: 0.025 * k },
      ],
      8,
      1,
    ).translate(0, 0, s * z),
    finish: PAINT,
  }));

// ------------------------------------------------------------------------------- the cars

function car(big: boolean): Build {
  const L = big ? 2.12 : 1.9;
  const up = big ? 0.13 : 0;
  const low = big ? 0.24 : 0.17;
  const r = big ? 0.335 : 0.295;
  const axle: [number, number] = big ? [1.33, -1.3] : [1.22, -1.2];
  const shape: Shape = {
    sill: [[-L, 0.45 + up], [-L + 0.1, 0.32 + up / 2], [-L * 0.62, low], [L * 0.62, low], [L - 0.14, low + 0.05], [L, 0.36 + up / 2]],
    waist: [[-L, 0.8 + up], [-L + 0.05, 0.93 + up], [-L * 0.7, 0.98 + up], [0, 0.95 + up], [L * 0.5, 0.93 + up], [L * 0.8, big ? 1.0 : 0.83], [L - 0.1, big ? 0.88 : 0.71], [L, big ? 0.74 : 0.58]],
    roof: big
      ? [[-L, 0.9], [-L + 0.05, 1.1], [-L + 0.17, 1.38], [-L + 0.4, 1.62], [-1.1, 1.68], [0, 1.7], [0.35, 1.65], [1.02, 1.12], [1.2, 0.95]]
      : [[-L, 0.78], [-L + 0.05, 0.95], [-L + 0.17, 1.2], [-L + 0.42, 1.42], [-0.95, 1.5], [0, 1.52], [0.32, 1.47], [0.98, 1.0], [1.15, 0.85]],
    low: [[-L, 0.6], [-L + 0.2, 0.75], [0, 0.78], [L - 0.4, 0.75], [L, 0.55]],
    wide: [[-L, 0.67], [-L + 0.17, 0.8], [-L * 0.62, 0.85], [0, 0.855], [L * 0.62, 0.84], [L - 0.2, 0.75], [L, 0.58]],
    top: [[-L, 0.5], [-L + 0.5, 0.58], [0, 0.62], [0.35, 0.6], [1, 0.7]],
    wheels: axle.map((x) => ({ x, r })),
  }; // prettier-ignore
  const y = (v: number) => v + up + (v > 1.2 && big ? 0.04 : 0);
  const draw = (p: Pen, view: View) => {
    if (view === 'right' || view === 'left') {
      p.shade(y(0.95), 0, 0.2, 0.2, -L, L * 2);
      p.shade(y(0.84), 0.13, y(0.79), 0, -L, L * 2); // crease along the doors
      p.shade(y(0.88), 0, y(0.84), 0.14, -L, L * 2, '255,255,255');
      // Glass, front to back, in its black frame.
      const frame: [number, number][] = [[-L + 0.35, y(1.02)], [0.9, y(1.0)], [0.33, y(1.42)], [-0.85, y(1.46)], [-L + 0.5, y(1.34)]]; // prettier-ignore
      p.area(BLACK, frame, 0.07);
      p.area(GLASS, [[-0.25, y(1.035)], [0.78, y(1.022)], [0.29, y(1.39)], [-0.25, y(1.42)]], 0.05); // prettier-ignore
      p.area(GLASS, [[-L * 0.63, y(1.04)], [-0.35, y(1.035)], [-0.35, y(1.42)], [-0.85, y(1.42)], [-L * 0.63, y(1.35)]], 0.05); // prettier-ignore
      p.area(GLASS, [[-L + 0.45, y(1.05)], [-L * 0.65, y(1.045)], [-L * 0.65, y(1.33)], [-L + 0.55, y(1.29)]], 0.04); // prettier-ignore
      inside(p, y(1.045), [[0.02, y(1.2), 0.07], [-0.75, y(1.18), 0.065]]); // prettier-ignore
      // Doors.
      const w = 0.012;
      p.line(SEAM, w, [[0.8, y(0.98)], [0.77, y(0.6)], [0.7, y(0.3)]]); // prettier-ignore
      p.line(SEAM, w, [[-0.3, y(1.0)], [-0.31, y(0.3)]]); // prettier-ignore
      p.line(SEAM, w, [[-L * 0.63, y(0.99)], [-L * 0.62, y(0.8)], [axle[1] * 0.72, y(0.62)], [-0.78, y(0.3)]]); // prettier-ignore
      p.line(SEAM, w, [[0.7, y(0.29)], [-0.78, y(0.29)]]); // prettier-ignore
      p.line({ ...SEAM, fill: '#77797c' }, 0.006, [[-L + 0.24, y(0.72)], [-L + 0.38, y(0.72)], [-L + 0.38, y(0.86)], [-L + 0.24, y(0.86)], [-L + 0.24, y(0.72)]]); // prettier-ignore
      for (const x of [-0.2, -0.98]) p.box(big ? CHROME : BLACK, x, y(0.875), 0.17, 0.03, 0.012);
      // Bumpers and sill in black plastic.
      p.box(BLACK, -L, 0, L * 2, big ? 0.42 : 0.265);
      if (big) for (const x of axle) p.disc(BLACK, x, r, r + 0.115); // round the arches
      p.headlamp([[L * 0.76, y(0.72)], [L, y(0.6)], [L, y(0.5)], [L * 0.86, y(0.55)]], [[L * 0.93, y(0.575)  , 0.04]]); // prettier-ignore
      p.area(AMBER, [[L * 0.74, y(0.735)], [L * 0.8, y(0.71)], [L * 0.8, y(0.66)], [L * 0.75, y(0.69)]], 0.01); // prettier-ignore
      p.area(RED_LAMP, [[-L, y(0.78)], [-L, y(1.02)], [-L + 0.17, y(1.0)], [-L + 0.26, y(0.86)]], 0.04); // prettier-ignore
      return;
    }
    if (view === 'top') {
      const S = big ? 0.68 : 0.67;
      p.area(BLACK, [[0.22, -0.6], [1.06, -S - 0.1], [1.06, S + 0.1], [0.22, 0.6]], 0.08); // prettier-ignore
      p.area(GLASS, [[0.29, -0.54], [0.95, -S], [0.95, S], [0.29, 0.54]], 0.07); // prettier-ignore
      p.line(BLACK, 0.018, [[0.97, -0.5], [0.86, 0.05]]); // prettier-ignore
      p.line(BLACK, 0.018, [[0.97, 0.05], [0.86, 0.55]]); // prettier-ignore
      p.area(BLACK, [[-L + 0.08, -0.6], [-L + 0.42, -0.53], [-L + 0.42, 0.53], [-L + 0.08, 0.6]], 0.05); // prettier-ignore
      p.area(GLASS, [[-L + 0.11, -0.55], [-L + 0.38, -0.5], [-L + 0.38, 0.5], [-L + 0.11, 0.55]], 0.05); // prettier-ignore
      for (const s of [1, -1]) {
        p.line({ ...SEAM, fill: '#6b6d70' }, 0.01, [[1.08, s * 0.66], [L - 0.12, s * 0.56]]); // prettier-ignore
        if (big) p.line(BLACK, 0.045, [[-L + 0.5, s * 0.52], [0.2, s * 0.53]]); // prettier-ignore
      }
      p.line({ ...SEAM, fill: '#6b6d70' }, 0.01, [[L - 0.12, -0.56], [L - 0.12, 0.56]]); // prettier-ignore
      return;
    }
    const front = view === 'front';
    p.box(BLACK, -1, 0, 2, big ? 0.42 : 0.3);
    if (front) {
      p.area(BLACK, [[-0.79, y(0.99)], [0.79, y(0.99)], [0.6, y(1.45)], [-0.6, y(1.45)]], 0.08); // prettier-ignore
      p.area(GLASS, [[-0.71, y(1.045)], [0.71, y(1.045)], [0.55, y(1.4)], [-0.55, y(1.4)]], 0.07); // prettier-ignore
      p.area(BLACK, [[-0.46, y(0.5)], [0.46, y(0.5)], [0.52, y(0.62)], [-0.52, y(0.62)]], 0.03); // prettier-ignore
      for (let k = 0; k < 3; k++) p.box(STEEL, -0.45, y(0.525) + k * 0.03, 0.9, 0.008);
      p.disc(CHROME, 0, y(0.575), 0.052, 0.04);
      p.area(BLACK, [[-0.5, y(0.24)], [0.5, y(0.24)], [0.44, y(0.38)], [-0.44, y(0.38)]], 0.03); // prettier-ignore
      for (const s of [1, -1]) {
        p.area(BLACK, [[s * 0.4, y(0.49)], [s * 0.86, y(0.5)], [s * 0.86, y(0.74)], [s * 0.5, y(0.63)]], 0.04); // prettier-ignore
        p.headlamp([[s * 0.44, y(0.51)], [s * 0.82, y(0.53)], [s * 0.82, y(0.7)], [s * 0.53, y(0.61)]], [[s * 0.7, y(0.6), 0.062], [s * 0.54, y(0.56), 0.035]]); // prettier-ignore
        p.lamp(HEAD_LAMP, s * 0.56, y(0.31), 0.04);
      }
      p.plate(0, y(0.43), 0.36, 0.12, false, 'प्रदेश १|०२ च ४७१');
      return;
    }
    p.area(BLACK, [[-0.6, y(1.02)], [0.6, y(1.02)], [0.5, y(1.4)], [-0.5, y(1.4)]], 0.06); // prettier-ignore
    p.area(GLASS, [[-0.55, y(1.05)], [0.55, y(1.05)], [0.46, y(1.37)], [-0.46, y(1.37)]], 0.06); // prettier-ignore
    p.line(SEAM, 0.012, [[-0.62, y(0.98)], [-0.58, y(0.52)], [0.58, y(0.52)], [0.62, y(0.98)]]); // prettier-ignore
    for (const s of [1, -1]) {
      p.area(RED_LAMP, [[s * 0.5, y(0.8)], [s * 0.86, y(0.76)], [s * 0.86, y(1.02)], [s * 0.6, y(1.0)]], 0.04); // prettier-ignore
      p.box(plain('#e8e6de', 0.2), s * 0.61 - 0.05, y(0.81), 0.1, 0.045, 0.01); // prettier-ignore
      p.box(plain('#6d1212', 0.3), s * 0.55 - 0.08, y(0.38), 0.16, 0.035, 0.01);
    }
    p.disc(CHROME, 0, y(0.93), 0.05, 0.036);
    p.plate(0, y(0.72), 0.4, 0.14, false, 'प्रदेश १|०२ च ४७१');
  };
  return {
    sheet: () => new Sheet(L * 2 + 0.04, big ? 1.76 : 1.58, 1.76, [1024, 1024], draw),
    pieces: (level, sheet) => {
      const near = level === 'near';
      const out: Piece[] = [
        { geometry: body(shape, near ? 0.15 : 0.55, near ? 10 : 4), finish: PAINT, sheet: sheet! },
        ...four(level, axle, r, 0.74, big ? 0.2 : 0.18, 'alloy'),
      ];
      if (!near) return out;
      out.push(...mirrors(0.72, y(1.06), 0.93));
      if (big)
        for (const s of [1, -1])
          out.push({
            geometry: pipe([[-L + 0.5, 1.7, s * 0.52], [-0.7, 1.77, s * 0.54], [0.2, 1.72, s * 0.53]], 0.018, 5, 6), // prettier-ignore
            finish: STEEL,
          });
      out.push({ geometry: pipe([[-L + 0.1, 0.3, 0.45], [-L - 0.03, 0.29, 0.45]], 0.028, 8), finish: STEEL }); // prettier-ignore
      return out;
    },
  };
}

// -------------------------------------------------------------------------------- the van

const VAN: Build = {
  sheet: () =>
    new Sheet(5.02, 2.2, 1.96, [1024, 1024], (p, view) => {
      if (view === 'right' || view === 'left') {
        p.shade(1.1, 0, 0.3, 0.18, -2.5, 5);
        // A stripe swept up towards the back.
        p.area(plain('#1d5b9c', 0.32), [[2.3, 0.62], [-0.6, 0.66], [-2.5, 1.02], [-2.5, 0.82], [-0.6, 0.55], [2.3, 0.54]]); // prettier-ignore
        p.area(plain('#c4212a', 0.32), [[2.3, 0.52], [-0.6, 0.53], [-2.5, 0.78], [-2.5, 0.7], [-0.6, 0.47], [2.3, 0.48]]); // prettier-ignore
        p.area(
          BLACK,
          [
            [-2.36, 1.17],
            [1.86, 1.17],
            [1.42, 1.86],
            [-2.3, 1.86],
          ],
          0.08,
        );
        for (const [a, b] of [
          [-2.28, -1.32],
          [-1.24, -0.2],
          [-0.12, 0.76],
        ] as const)
          // prettier-ignore
          p.box(GLASS, a, 1.22, b - a, 0.58, 0.07);
        p.area(
          GLASS,
          [
            [0.86, 1.22],
            [1.72, 1.22],
            [1.38, 1.8],
            [0.86, 1.8],
          ],
          0.06,
        );
        inside(p, 1.23, [[1.0, 1.5, 0.08], [0.3, 1.42, 0.08], [-0.55, 1.42, 0.08], [-1.1, 1.42, 0.08], [-1.75, 1.42, 0.08]]); // prettier-ignore
        p.line(SEAM, 0.013, [[1.78, 1.16], [1.76, 0.8], [1.56, 0.72], [1.16, 0.74], [1.02, 0.4], [0.82, 0.34], [0.82, 1.84]]); // prettier-ignore
        p.box(BLACK, 0.9, 1.02, 0.16, 0.035, 0.012);
        if (view === 'left') {
          p.line(SEAM, 0.013, [
            [-0.2, 1.84],
            [-0.2, 0.34],
            [0.8, 0.34],
          ]); // sliding door
          p.line(BLACK, 0.02, [
            [-0.2, 1.1],
            [-2.0, 1.1],
          ]);
          p.box(BLACK, 0.58, 1.02, 0.16, 0.035, 0.012);
        }
        p.text(plain('#17335e', 0.35), 'इटहरी – विराटनगर', -0.75, 0.93, 0.2);
        p.box(BLACK, -2.5, 0, 5, 0.36);
        p.area(
          HEAD_LAMP,
          [
            [2.2, 1.0],
            [2.5, 0.86],
            [2.5, 0.68],
            [2.3, 0.72],
          ],
          0.04,
        );
        p.box(AMBER, 2.12, 0.86, 0.07, 0.1, 0.01);
        p.box(RED_LAMP, -2.5, 0.72, 0.09, 0.5, 0.02);
        return;
      }
      if (view === 'top') {
        p.area(
          BLACK,
          [
            [1.3, -0.8],
            [2.2, -0.9],
            [2.2, 0.9],
            [1.3, 0.8],
          ],
          0.08,
        );
        p.area(
          GLASS,
          [
            [1.37, -0.73],
            [2.1, -0.82],
            [2.1, 0.82],
            [1.37, 0.73],
          ],
          0.08,
        );
        for (const s of [1, -1]) p.line(BLACK, 0.02, [[2.12, s * 0.1], [1.95, s * 0.62]]); // prettier-ignore
        for (let x = -2.1; x < 1.1; x += 0.4) p.shadeAcross(x, 0.03, 0.09);
        return;
      }
      p.box(BLACK, -1, 0, 2, 0.4);
      if (view === 'front') {
        p.area(
          BLACK,
          [
            [-0.6, 0.74],
            [0.6, 0.74],
            [0.56, 0.92],
            [-0.56, 0.92],
          ],
          0.03,
        );
        for (let k = 0; k < 4; k++) p.box(CHROME, -0.52, 0.765 + k * 0.038, 1.04, 0.012);
        p.disc(CHROME, 0, 0.83, 0.06, 0.05);
        for (const s of [1, -1]) {
          p.headlamp([[s * 0.62, 0.7], [s * 0.94, 0.72], [s * 0.94, 0.98], [s * 0.66, 0.9]], [[s * 0.76, 0.81, 0.075]]); // prettier-ignore
          p.lamp(HEAD_LAMP, s * 0.68, 0.46, 0.05);
        }
        p.area(
          BLACK,
          [
            [-0.84, 1.12],
            [0.84, 1.12],
            [0.76, 1.9],
            [-0.76, 1.9],
          ],
          0.08,
        );
        p.area(
          GLASS,
          [
            [-0.8, 1.16],
            [0.8, 1.16],
            [0.72, 1.86],
            [-0.72, 1.86],
          ],
          0.08,
        );
        p.plate(0, 0.56, 0.4, 0.14, true, 'प्रदेश १|०१ ज ८३२');
        return;
      }
      p.area(
        BLACK,
        [
          [-0.78, 1.18],
          [0.78, 1.18],
          [0.72, 1.86],
          [-0.72, 1.86],
        ],
        0.08,
      );
      p.area(
        GLASS,
        [
          [-0.73, 1.22],
          [0.73, 1.22],
          [0.67, 1.81],
          [-0.67, 1.81],
        ],
        0.08,
      );
      p.line(SEAM, 0.013, [
        [-0.8, 1.9],
        [-0.82, 0.46],
        [0.82, 0.46],
        [0.8, 1.9],
      ]);
      for (const s of [1, -1]) p.box(RED_LAMP, s * 0.87 - 0.07, 0.72, 0.14, 0.5, 0.03);
      p.text(plain('#17335e', 0.35), 'शुभ यात्रा', 0, 1.02, 0.2);
      p.plate(0, 0.74, 0.44, 0.16, true, 'प्रदेश १|०१ ज ८३२');
    }),
  pieces: (level, sheet) => {
    const near = level === 'near';
    const shape: Shape = {
      sill: [[-2.5, 0.42], [-2.4, 0.32], [2.2, 0.3], [2.42, 0.34], [2.5, 0.46]],
      waist: [[-2.5, 1.12], [1.8, 1.13], [2.2, 1.08], [2.42, 0.95], [2.5, 0.8]],
      roof: [[-2.5, 1.5], [-2.46, 1.9], [-2.32, 2.04], [-1.5, 2.09], [0.9, 2.09], [1.3, 2.0], [2.15, 1.14], [2.3, 0.9]],
      low: [[-2.5, 0.78], [-2.3, 0.88], [2.1, 0.88], [2.5, 0.68]],
      wide: [[-2.5, 0.86], [-2.3, 0.94], [2.0, 0.94], [2.35, 0.84], [2.5, 0.7]],
      top: [[-2.5, 0.72], [-2.2, 0.78], [1.0, 0.78], [1.4, 0.75], [2.2, 0.85]],
      wheels: [{ x: 1.6, r: 0.34 }, { x: -1.5, r: 0.34 }],
      round: 0.12,
    }; // prettier-ignore
    const out: Piece[] = [
      { geometry: body(shape, near ? 0.2 : 0.8, near ? 9 : 4), finish: PAINT, sheet: sheet! },
      ...four(level, [1.6, -1.5], 0.34, 0.8, 0.2, 'steel'),
    ];
    if (near) {
      out.push(...mirrors(1.78, 1.32, 1.04, 1.2).map((m) => ({ ...m, finish: BLACK })));
      out.push(...rack(-2.0, 0.8, 2.13, 0.66, 0.16, 5));
    }
    return out;
  },
};

/** A roof rack with a rail round it, and what people brought. */
function rack(x0: number, x1: number, y: number, z: number, h: number, bars: number): Piece[] {
  const out: Piece[] = [];
  const add = (geometry: THREE.BufferGeometry, finish: Finish = STEEL) =>
    out.push({ geometry, finish });
  for (const s of [1, -1]) {
    add(box(x1 - x0, 0.03, 0.03, (x0 + x1) / 2, y + h, s * z));
    add(box(x1 - x0, 0.03, 0.03, (x0 + x1) / 2, y + 0.03, s * z));
    for (let k = 0; k <= bars; k++)
      add(box(0.025, h, 0.025, x0 + ((x1 - x0) * k) / bars, y + h / 2, s * z));
  }
  for (const x of [x0, x1]) add(box(0.03, 0.03, z * 2, x, y + h, 0));
  for (let k = 0; k <= bars; k++)
    add(box(0.03, 0.025, z * 2, x0 + ((x1 - x0) * k) / bars, y + 0.02, 0));
  const load = [
    ['#8a6a3c', 0.5, 0.26, 0.42], ['#2b4c7e', 0.62, 0.22, 0.4], ['#b9a37a', 0.44, 0.34, 0.5],
    ['#7c2b2b', 0.55, 0.2, 0.36], ['#d6d1c4', 0.7, 0.3, 0.46],
  ] as const; // prettier-ignore
  let x = x0 + 0.5;
  for (let k = 0; x < x1 - 0.4; k++) {
    const [fill, w, tall, d] = load[k % load.length]!;
    const at = k % 2 ? 0.25 * z : -0.35 * z;
    add(
      hull(
        [
          { x: x - w / 2, y: y + 0.05 + tall / 2, w: d * 0.46, h: tall * 0.45, square: 4 },
          { x, y: y + 0.05 + tall / 2, w: d / 2, h: tall / 2, square: 4.5 },
          { x: x + w / 2, y: y + 0.05 + tall / 2, w: d * 0.46, h: tall * 0.45, square: 4 },
        ],
        10,
        1,
      ).translate(0, 0, at),
      plain(fill, 0.85),
    );
    x += w + 0.12 + (k % 3) * 0.3;
  }
  return out;
}

// -------------------------------------------------------------------------------- the bus

/** Flowers and dots in a painted band, as on every hill bus. */
function garland(p: Pen, x0: number, x1: number, y: number, h: number, ground: string) {
  p.box(plain(ground, 0.32), x0, y, x1 - x0, h);
  p.box(plain('#f3d34a', 0.32), x0, y, x1 - x0, h * 0.09);
  p.box(plain('#f3d34a', 0.32), x0, y + h * 0.91, x1 - x0, h * 0.09);
  const step = h * 1.5;
  let k = 0;
  for (let x = x0 + step / 2; x < x1; x += step, k++) {
    const petal = plain(['#f7f2e4', '#f0a52a', '#e9e02f'][k % 3]!, 0.32);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      p.disc(petal, x + Math.cos(a) * h * 0.18, y + h / 2 + Math.sin(a) * h * 0.18, h * 0.12);
    }
    p.disc(plain('#c02227', 0.32), x, y + h / 2, h * 0.1);
    p.disc(plain('#6fb04b', 0.32), x + step / 2, y + h / 2, h * 0.11, h * 0.06);
  }
}

const BUS: Build = {
  sheet: () =>
    new Sheet(10.04, 3.2, 2.6, [2048, 1024], (p, view) => {
      if (view === 'right' || view === 'left') {
        p.shade(1.4, 0, 0.45, 0.2, -5, 10);
        p.box(plain('#efe6cf', 0.32), -5, 2.68, 10, 0.4);
        garland(p, -5, 5, 1.36, 0.2, '#1f5d3a');
        p.area(plain('#f0c43a', 0.32), [[4.9, 0.78], [1.5, 0.8], [-1.5, 1.24], [-5, 1.28], [-5, 1.18], [-1.5, 1.12], [1.5, 0.7], [4.9, 0.7]]); // prettier-ignore
        p.area(plain('#f4f0e4', 0.32), [[4.9, 0.67], [1.5, 0.67], [-1.5, 1.08], [-5, 1.13], [-5, 1.08], [-1.5, 1.02], [1.5, 0.62], [4.9, 0.63]]); // prettier-ignore
        // Windows in pairs of sliding panes; the driver's is the first.
        p.box(BLACK, -4.8, 1.62, 9.3, 1.02, 0.08);
        for (let k = 0; k < 8; k++) {
          const x = -4.7 + k * 1.03;
          p.box(GLASS, x, 1.68, 0.46, 0.9, 0.04);
          p.box(GLASS, x + 0.49, 1.68, 0.46, 0.9, 0.04);
          p.box(STEEL, x, 2.12, 0.95, 0.018);
          inside(p, 1.69, [[x + 0.22, 1.98, 0.09], [x + 0.72, 1.96, 0.09]]); // prettier-ignore
          // Curtains, drawn back.
          p.area(plain(['#9a3b34', '#a8772c'][k % 2]!, 0.4), [[x + 0.02, 2.56], [x + 0.17, 2.56], [x + 0.07, 1.7], [x + 0.02, 1.7]]); // prettier-ignore
        }
        p.area(
          GLASS,
          [
            [3.62, 1.5],
            [4.42, 1.5],
            [4.3, 2.58],
            [3.62, 2.58],
          ],
          0.06,
        );
        const ink = plain('#a5181f', 0.32);
        p.text(ink, 'इटहरी  •  धरान  •  विराटनगर', -0.4, 2.83, 0.22);
        p.text(plain('#fbf4dc', 0.32), 'शुभ यात्रा', -3.6, 0.88, 0.32);
        p.text(plain('#fbf4dc', 0.32), 'पूर्वाञ्चल यातायात', 1.0, 0.98, 0.26);
        if (view === 'left') {
          // Doors are on the kerb side.
          for (const x of [2.62, -4.45]) {
            p.box(SEAM, x - 0.02, 0.5, 0.84, 2.14, 0.05);
            p.box(PAINT, x, 0.52, 0.8, 2.1, 0.05);
            p.box(GLASS, x + 0.07, 1.62, 0.66, 0.92, 0.05);
            p.box(GLASS, x + 0.07, 0.86, 0.66, 0.6, 0.05);
            p.box(STEEL, x + 0.05, 1.52, 0.7, 0.04);
          }
        } else
          for (const [a, w] of [[-4.6, 1.1], [-1.6, 1.3], [0, 1.3], [1.6, 0.9]] as const) // prettier-ignore
            p.line({ ...SEAM, fill: '#5d5f61' }, 0.014, [[a, 0.52], [a, 0.98], [a + w, 0.98], [a + w, 0.52]]); // prettier-ignore
        for (let x = -4.4; x < 4.6; x += 1.5) p.box(AMBER, x, 0.56, 0.1, 0.05, 0.01);
        p.box(BLACK, -5, 0, 10, 0.5);
        p.box(RED_LAMP, -5, 0.8, 0.08, 0.5);
        p.box(AMBER, 4.82, 0.95, 0.1, 0.16, 0.02);
        return;
      }
      if (view === 'top') {
        p.box(plain('#d8d3c6', 0.6), -5, -1.3, 9.6, 2.6);
        for (let x = -4.8; x < 4.5; x += 0.55) p.shadeAcross(x, 0.03, 0.14);
        return;
      }
      const cream = plain('#efe6cf', 0.32);
      p.box(cream, -1.3, 2.68, 2.6, 0.5);
      garland(p, -1.3, 1.3, view === 'front' ? 1.2 : 1.36, 0.2, '#1f5d3a');
      p.box(BLACK, -1.3, 0, 2.6, 0.56);
      if (view === 'front') {
        p.area(
          BLACK,
          [
            [-1.14, 1.45],
            [1.14, 1.45],
            [1.08, 2.66],
            [-1.08, 2.66],
          ],
          0.12,
        );
        p.area(
          GLASS,
          [
            [-1.09, 1.5],
            [-0.02, 1.5],
            [-0.02, 2.44],
            [-1.04, 2.44],
          ],
          0.08,
        );
        p.area(
          GLASS,
          [
            [1.09, 1.5],
            [0.02, 1.5],
            [0.02, 2.44],
            [1.04, 2.44],
          ],
          0.08,
        );
        inside(p, 1.51, [[-0.55, 1.98, 0.12]]); // prettier-ignore
        // Tassels along the top of the windscreen, and flowers inside it.
        for (let k = 0; k < 16; k++)
          p.disc(plain(['#d32a2e', '#f0b92c', '#2f8d46'][k % 3]!, 0.4), -0.98 + k * 0.13, 2.4, 0.055, 0.08); // prettier-ignore
        p.box(plain('#b01c22', 0.32), -1.0, 2.5, 2.0, 0.27, 0.04);
        p.text(plain('#fff3cf', 0.32), 'इटहरी – धरान', 0, 2.63, 0.2);
        p.box(BLACK, -0.7, 0.72, 1.4, 0.36, 0.05);
        for (let k = 0; k < 5; k++) p.box(CHROME, -0.66, 0.76 + k * 0.065, 1.32, 0.022);
        p.text(plain('#c9171d', 0.3), 'ॐ', 0, 0.9, 0.24);
        for (const s of [1, -1]) {
          p.box(BLACK, s * 0.96 - 0.23, 0.72, 0.46, 0.36, 0.06);
          p.lamp(HEAD_LAMP, s * 1.06, 0.9, 0.11);
          p.lamp(HEAD_LAMP, s * 0.84, 0.9, 0.085);
          p.box(AMBER, s * 1.12 - 0.08, 1.1, 0.16, 0.07, 0.02);
          p.lamp({ ...AMBER, fill: '#f1d254' }, s * 0.9, 0.46, 0.07);
        }
        p.plate(0, 0.42, 0.5, 0.17, true, 'प्रदेश १|०१ ख १९७३');
        return;
      }
      p.area(
        BLACK,
        [
          [-0.95, 1.66],
          [0.95, 1.66],
          [0.9, 2.6],
          [-0.9, 2.6],
        ],
        0.1,
      );
      p.area(
        GLASS,
        [
          [-0.89, 1.72],
          [0.89, 1.72],
          [0.84, 2.54],
          [-0.84, 2.54],
        ],
        0.1,
      );
      p.text(plain('#a5181f', 0.32), 'HORN PLEASE', 0, 2.88, 0.2);
      p.text(plain('#fbf4dc', 0.32), 'फेरि भेटौंला', 0, 1.12, 0.26);
      for (const s of [1, -1]) {
        p.box(BLACK, s * 1.08 - 0.12, 0.66, 0.24, 0.62, 0.03);
        p.box(RED_LAMP, s * 1.08 - 0.09, 0.98, 0.18, 0.27, 0.03);
        p.box(AMBER, s * 1.08 - 0.09, 0.83, 0.18, 0.12, 0.02);
        p.box(plain('#e6e4dc', 0.2), s * 1.08 - 0.09, 0.69, 0.18, 0.11, 0.02);
      }
      p.plate(0, 0.72, 0.52, 0.19, true, 'प्रदेश १|०१ ख १९७३');
    }),
  pieces: (level, sheet) => {
    const near = level === 'near';
    const shape: Shape = {
      sill: [[-5, 0.55], [-4.9, 0.46], [4.8, 0.44], [5, 0.52]],
      waist: [[-5, 1.6], [4.6, 1.6], [4.9, 1.5], [5, 1.42]],
      roof: [[-5, 2.6], [-4.95, 2.9], [-4.8, 3.02], [-4, 3.05], [4.2, 3.05], [4.6, 3.0], [4.82, 2.82], [4.92, 2.5], [5, 1.6]],
      low: [[-5, 1.08], [-4.8, 1.17], [4.6, 1.17], [5, 1.02]],
      wide: [[-5, 1.12], [-4.8, 1.22], [4.5, 1.22], [4.85, 1.17], [5, 1.06]],
      top: [[-5, 1.06], [-4.7, 1.14], [4.4, 1.14], [5, 1.0]],
      wheels: [{ x: 3.35, r: 0.48 }, { x: -2.95, r: 0.48 }],
      round: 0.14,
      crown: 0.06,
    }; // prettier-ignore
    const out: Piece[] = [
      { geometry: body(shape, near ? 0.7 : 2.4, near ? 10 : 4), finish: PAINT, sheet: sheet! },
      ...four(level, [3.35, -2.95], 0.48, 1.03, 0.27, 'steel'),
    ];
    if (!near) return out;
    out.push(...rack(-4.4, 2.6, 3.11, 0.95, 0.24, 8));
    // Ladder up the back, big mirrors, wipers, a chrome bumper.
    for (const s of [1, -1])
      out.push({ geometry: pipe([[-5.07, 0.7, 0.62 + s * 0.17], [-5.07, 3.1, 0.62 + s * 0.17], [-4.8, 3.33, 0.62 + s * 0.17]], 0.016, 5, 8), finish: STEEL }); // prettier-ignore
    for (let k = 0; k < 7; k++)
      out.push({ geometry: box(0.025, 0.025, 0.34, -5.07, 0.85 + k * 0.34, 0.62), finish: STEEL });
    for (const s of [1, -1]) {
      out.push({ geometry: pipe([[4.85, 2.62, s * 1.1], [5.14, 2.6, s * 1.28], [5.12, 2.3, s * 1.32]], 0.014, 5, 6), finish: BLACK }); // prettier-ignore
      out.push({ geometry: box(0.05, 0.4, 0.2, 5.1, 2.12, s * 1.3), finish: BLACK });
      out.push({ geometry: box(0.012, 0.36, 0.165, 5.07, 2.12, s * 1.3), finish: CHROME });
      out.push({ geometry: pipe([[5.02, 1.46, s * 0.3], [4.99, 2.05, s * 0.52]], 0.009, 4), finish: BLACK }); // prettier-ignore
    }
    out.push({ geometry: hull([{ x: 4.86, y: 0.42, w: 1.14, h: 0.1, square: 6 }, { x: 5.02, y: 0.42, w: 1.12, h: 0.1, square: 6 }, { x: 5.1, y: 0.42, w: 0.98, h: 0.07, square: 5 }], 12, 1), finish: CHROME }); // prettier-ignore
    return out;
  },
};

// ------------------------------------------------------------------------------ the truck

const TRUCK: Build = {
  sheet: () =>
    new Sheet(8.44, 3.2, 2.6, [2048, 1024], (p, view) => {
      const wood = plain('#8c4a24', 0.7);
      if (view === 'right' || view === 'left') {
        // The load bed: planks, posts and painted panels.
        p.box(wood, -4.2, 1.0, 5.7, 1.9);
        for (let y = 1.2; y < 2.9; y += 0.21) p.line({ ...SEAM, fill: '#5a2f17' }, 0.014, [[-4.2, y], [1.5, y]]); // prettier-ignore
        for (let k = 0; k < 5; k++) {
          const x = -4.05 + k * 1.12;
          p.box(plain(['#c2262a', '#1f6a45', '#1d5b9c'][k % 3]!, 0.4), x, 1.5, 0.96, 0.62, 0.05);
          p.line(plain('#f3d34a', 0.4), 0.025, [[x + 0.06, 1.56], [x + 0.9, 1.56], [x + 0.9, 2.06], [x + 0.06, 2.06], [x + 0.06, 1.56]]); // prettier-ignore
          p.disc(plain('#f7f2e4', 0.4), x + 0.48, 1.81, 0.17);
          p.disc(plain('#e08a1e', 0.4), x + 0.48, 1.81, 0.11);
          p.disc(plain('#c2262a', 0.4), x + 0.48, 1.81, 0.05);
        }
        garland(p, -4.2, 1.5, 2.6, 0.22, '#1f5d3a');
        garland(p, -4.2, 1.5, 1.05, 0.2, '#7c1f52');
        for (let k = 0; k <= 5; k++) p.box(DARK, -4.2 + k * 1.12, 1.0, 0.09, 1.9);
        // Cab.
        p.area(
          BLACK,
          [
            [2.0, 1.72],
            [3.62, 1.72],
            [3.5, 2.42],
            [2.0, 2.42],
          ],
          0.08,
        );
        p.area(
          GLASS,
          [
            [2.52, 1.77],
            [3.55, 1.77],
            [3.44, 2.37],
            [2.52, 2.37],
          ],
          0.07,
        );
        inside(p, 1.78, [[2.85, 2.08, 0.11]]); // prettier-ignore
        p.line(SEAM, 0.016, [[2.42, 2.46], [2.42, 1.1], [3.0, 0.98], [3.66, 1.1], [3.66, 1.72]]); // prettier-ignore
        p.box(BLACK, 2.5, 1.56, 0.18, 0.04, 0.012);
        garland(p, 1.65, 4.1, 1.36, 0.14, '#1f5d3a');
        p.box(BLACK, -4.2, 0, 8.4, 0.62);
        p.box(AMBER, 3.86, 1.16, 0.1, 0.14, 0.02);
        p.box(RED_LAMP, -4.2, 1.02, 0.06, 0.16);
        return;
      }
      if (view === 'top') {
        p.box(plain('#6e675c', 0.95), -4.2, -1.3, 5.75, 2.6);
        return;
      }
      if (view === 'front') {
        p.box(wood, -1.3, 2.4, 2.6, 0.8);
        // The crown over the cab.
        p.box(plain('#f0c43a', 0.35), -1.2, 2.5, 2.4, 0.42, 0.06);
        p.box(plain('#b01c22', 0.35), -1.14, 2.55, 2.28, 0.32, 0.05);
        p.text(plain('#fff3cf', 0.32), 'पशुपतिनाथ', 0, 2.71, 0.27);
        p.area(
          BLACK,
          [
            [-1.0, 1.58],
            [1.0, 1.58],
            [0.94, 2.4],
            [-0.94, 2.4],
          ],
          0.1,
        );
        p.area(
          GLASS,
          [
            [-0.95, 1.63],
            [0.95, 1.63],
            [0.89, 2.35],
            [-0.89, 2.35],
          ],
          0.1,
        );
        inside(p, 1.64, [[-0.48, 1.98, 0.12]]); // prettier-ignore
        for (let k = 0; k < 14; k++)
          p.disc(plain(['#d32a2e', '#f0b92c', '#2f8d46'][k % 3]!, 0.4), -0.85 + k * 0.131, 2.3, 0.05, 0.075); // prettier-ignore
        garland(p, -1.3, 1.3, 1.36, 0.14, '#1f5d3a');
        p.box(BLACK, -0.62, 0.86, 1.24, 0.44, 0.05);
        for (let k = 0; k < 6; k++) p.box(STEEL, -0.58, 0.9 + k * 0.066, 1.16, 0.022);
        for (const s of [1, -1]) {
          p.box(BLACK, s * 0.88 - 0.2, 0.9, 0.4, 0.36, 0.06);
          p.lamp(HEAD_LAMP, s * 0.88, 1.08, 0.13);
          p.box(AMBER, s * 1.02 - 0.05, 1.28, 0.12, 0.06, 0.02);
        }
        p.box(plain('#d8b13e', 0.4), -1.3, 0.56, 2.6, 0.24);
        for (let x = -1.3; x < 1.3; x += 0.3) p.area(BLACK, [[x, 0.56], [x + 0.13, 0.56], [x + 0.28, 0.8], [x + 0.15, 0.8]]); // prettier-ignore
        p.plate(0, 0.68, 0.52, 0.18, true, 'प्रदेश १|०१ क २६४५');
        return;
      }
      p.box(wood, -1.3, 1.0, 2.6, 1.9);
      for (let y = 1.2; y < 2.9; y += 0.21) p.line({ ...SEAM, fill: '#5a2f17' }, 0.014, [[-1.3, y], [1.3, y]]); // prettier-ignore
      garland(p, -1.3, 1.3, 2.6, 0.22, '#1f5d3a');
      p.box(plain('#1d5b9c', 0.4), -0.95, 1.55, 1.9, 0.85, 0.08);
      p.text(plain('#fff3cf', 0.4), 'HORN PLEASE', 0, 2.16, 0.24);
      p.text(plain('#f3d34a', 0.4), 'बिस्तारै जाऔँ', 0, 1.8, 0.25);
      p.box(BLACK, -1.3, 0, 2.6, 1.0);
      for (const s of [1, -1]) {
        p.box(RED_LAMP, s * 0.95 - 0.15, 0.8, 0.3, 0.12, 0.02);
        p.box(AMBER, s * 0.68 - 0.06, 0.8, 0.12, 0.12, 0.02);
      }
      p.plate(0, 0.84, 0.52, 0.18, true, 'प्रदेश १|०१ क २६४५');
    }),
  pieces: (level, sheet) => {
    const near = level === 'near';
    const cab: Shape = {
      sill: [[1.66, 0.78], [3.95, 0.74], [4.2, 0.84]],
      waist: [[1.66, 1.68], [3.7, 1.68], [4.08, 1.56], [4.2, 1.46]],
      roof: [[1.66, 2.36], [1.8, 2.5], [2.2, 2.54], [3.3, 2.54], [3.58, 2.46], [4.0, 1.72], [4.15, 1.4]],
      low: [[1.66, 1.02], [3.8, 1.04], [4.2, 0.92]],
      wide: [[1.66, 1.08], [3.7, 1.08], [4.05, 1.03], [4.2, 0.95]],
      top: [[1.66, 0.96], [2.2, 1.0], [3.4, 0.98], [4.1, 1.0]],
      wheels: [{ x: 2.95, r: 0.5 }],
      round: 0.12,
    }; // prettier-ignore
    const bed = box(5.7, 1.9, 2.36, -1.35, 1.95, 0);
    const out: Piece[] = [
      { geometry: body(cab, near ? 0.22 : 0.9, near ? 10 : 4), finish: PAINT, sheet: sheet! },
      { geometry: bed, finish: PAINT, sheet: sheet! },
      { geometry: box(8.1, 0.2, 0.9, -0.1, 0.86, 0), finish: DARK },
      ...four(level, [2.95, -2.3], 0.5, 0.94, 0.28, 'steel'),
    ];
    if (!near) return out;
    for (const s of [1, -1]) {
      out.push(...wheel(level, -2.3, 0.5, s * 0.62, 0.26, 'steel')); // twin tyres
      out.push({ geometry: box(0.9, 0.42, 0.36, 0.2, 0.7, s * 0.82), finish: DARK }); // tank
      out.push({ geometry: box(0.03, 0.42, 0.62, -3.02, 0.55, s * 0.84), finish: RUBBER }); // flap
      out.push({ geometry: pipe([[3.8, 2.4, s * 0.98], [4.12, 2.34, s * 1.18], [4.1, 2.1, s * 1.22]], 0.014, 5, 6), finish: BLACK }); // prettier-ignore
      out.push({ geometry: box(0.05, 0.36, 0.19, 4.08, 1.95, s * 1.21), finish: BLACK });
      out.push({ geometry: box(0.012, 0.32, 0.155, 4.05, 1.95, s * 1.21), finish: CHROME });
    }
    // Sand heaped above the boards.
    out.push({
      geometry: hull(
        [
          { x: -4.1, y: 2.75, w: 1.0, h: 0.1, square: 3 },
          { x: -2.8, y: 2.78, w: 1.08, h: 0.34 },
          { x: -0.6, y: 2.78, w: 1.08, h: 0.42 },
          { x: 1.4, y: 2.75, w: 1.0, h: 0.1, square: 3 },
        ],
        14,
        3,
      ),
      finish: plain('#9b8a6d', 1),
    });
    out.push({ geometry: hull([{ x: 4.08, y: 0.68, w: 1.08, h: 0.13, square: 6 }, { x: 4.24, y: 0.68, w: 1.04, h: 0.12, square: 6 }], 12, 1), finish: PAINT, sheet: sheet! }); // prettier-ignore
    return out;
  },
};

// ------------------------------------------------------------------------ the e-rickshaw

const SAFARI: Build = {
  sheet: () =>
    new Sheet(2.94, 1.9, 1.42, [1024, 1024], (p, view) => {
      const cream = plain('#f2ead6', 0.32);
      if (view === 'right' || view === 'left') {
        p.shade(0.8, 0, 0.3, 0.2, -1.45, 2.9);
        p.box(plain('#f0c43a', 0.32), -1.47, 0.7, 1.95, 0.035);
        p.area(plain('#e5472c', 0.32), [[0.4, 0.66], [-0.5, 0.62], [-1.47, 0.5], [-1.47, 0.42], [-0.5, 0.52], [0.4, 0.58]]); // prettier-ignore
        p.area(cream, [[0.4, 0.55], [-0.5, 0.49], [-1.47, 0.38], [-1.47, 0.35], [-0.5, 0.44], [0.4, 0.51]]); // prettier-ignore
        p.text(cream, 'सिटी सफारी', -0.4, 0.6, 0.12);
        p.box(BLACK, -1.47, 0, 2.94, 0.31);
        p.box(plain('#17181a', 0.5), -1.47, 1.72, 2.94, 0.045);
        p.box(RED_LAMP, -1.47, 0.62, 0.05, 0.11);
        return;
      }
      if (view === 'top') return;
      if (view === 'front') {
        p.shade(1.05, 0, 0.35, 0.18, -0.7, 1.4);
        p.area(
          cream,
          [
            [-0.46, 0.98],
            [0.46, 0.98],
            [0.3, 0.86],
            [-0.3, 0.86],
          ],
          0.04,
        );
        p.text(plain('#b3262a', 0.32), 'इटहरी', 0, 0.92, 0.1);
        p.box(BLACK, -0.2, 0.4, 0.4, 0.1, 0.03);
        for (const s of [1, -1]) {
          p.disc(AMBER, s * 0.36, 0.74, 0.045);
          p.area(plain('#f0c43a', 0.32), [[s * 0.2, 0.6], [s * 0.42, 0.5], [s * 0.42, 0.45], [s * 0.18, 0.55]]); // prettier-ignore
        }
        p.plate(0, 0.52, 0.28, 0.12, true, 'इटहरी|ह ३१२');
        return;
      }
      p.shade(1.05, 0, 0.35, 0.2, -0.7, 1.4);
      p.box(plain('#f0c43a', 0.32), -0.7, 0.96, 1.4, 0.03);
      p.text(cream, 'फेरि भेटौंला', 0, 0.82, 0.15);
      p.area(plain('#e5472c', 0.32), [
        [-0.55, 0.72],
        [0.55, 0.72],
        [0.45, 0.66],
        [-0.45, 0.66],
      ]);
      for (const s of [1, -1]) {
        p.box(BLACK, s * 0.52 - 0.09, 0.42, 0.18, 0.16, 0.02);
        p.box(RED_LAMP, s * 0.52 - 0.07, 0.5, 0.14, 0.07, 0.01);
        p.box(AMBER, s * 0.52 - 0.07, 0.435, 0.14, 0.05, 0.01);
      }
      p.plate(0, 0.52, 0.32, 0.14, true, 'इटहरी|ह ३१२');
    }),
  pieces: (level, sheet) => {
    const near = level === 'near';
    const every = near ? 0.2 : 0.9;
    const out: Piece[] = [];
    const add = (geometry: THREE.BufferGeometry, finish: Finish, painted = false) =>
      out.push({ geometry, finish, sheet: painted ? sheet! : undefined });
    // Tub, high at the back behind the bench, low where people step in.
    add(
      body(
        {
          sill: [[-1.45, 0.4], [-1.38, 0.32], [0.55, 0.3], [0.72, 0.32]],
          waist: [[-1.45, 0.98], [-1.3, 1.0], [-1.18, 0.86], [-1.06, 0.74], [-0.62, 0.72], [0.1, 0.72], [0.24, 0.6], [0.36, 0.38], [0.72, 0.38]],
          roof: [[-1.45, 0.98], [-1.3, 1.0], [-1.18, 0.86], [-1.06, 0.74], [-0.62, 0.72], [0.1, 0.72], [0.24, 0.6], [0.36, 0.38], [0.72, 0.38]],
          low: [[-1.45, 0.58], [-1.3, 0.64], [0.2, 0.64], [0.72, 0.5]],
          wide: [[-1.45, 0.62], [-1.3, 0.69], [0.2, 0.69], [0.72, 0.52]],
          top: [[-1.45, 0.6], [0.72, 0.5]],
          wheels: [{ x: -0.86, r: 0.25 }],
          crown: 0.0,
        }, // prettier-ignore
        every,
        near ? 8 : 4,
      ),
      PAINT,
      true,
    );
    // Nose: a rounded shield with its lamp, open below for the front wheel.
    add(
      body(
        {
          sill: [[0.66, 0.36], [0.95, 0.42], [1.2, 0.56], [1.32, 0.66]],
          waist: [[0.66, 0.96], [0.9, 1.0], [1.12, 0.98], [1.26, 0.9], [1.32, 0.8]],
          roof: [[0.66, 0.96], [0.9, 1.0], [1.12, 0.98], [1.26, 0.9], [1.32, 0.8]],
          low: [[0.66, 0.5], [0.95, 0.46], [1.2, 0.34], [1.32, 0.16]],
          wide: [[0.66, 0.56], [0.95, 0.55], [1.18, 0.45], [1.32, 0.24]],
          top: [[0.66, 0.5], [1.32, 0.2]],
          wheels: [],
          crown: 0.04,
        }, // prettier-ignore
        near ? 0.09 : 0.4,
        4,
      ),
      PAINT,
      true,
    );
    // Roof.
    add(
      body(
        {
          sill: [[-1.47, 1.73], [1.16, 1.73], [1.3, 1.69]],
          waist: [[-1.47, 1.77], [1.16, 1.77], [1.3, 1.71]],
          roof: [[-1.47, 1.77], [1.16, 1.77], [1.3, 1.71]],
          low: [[-1.47, 0.62], [-1.3, 0.69], [0.9, 0.69], [1.3, 0.55]],
          wide: [[-1.47, 0.64], [-1.3, 0.71], [0.9, 0.71], [1.3, 0.57]],
          top: [[-1.47, 0.6], [1.3, 0.5]],
          wheels: [],
          crown: 0.055,
        }, // prettier-ignore
        near ? 0.4 : 1.4,
        4,
      ),
      PAINT,
      true,
    );
    const seat = plain('#7d1f24', 0.55);
    const bench = (x: number, back: number) => {
      add(hull([{ x: x - 0.2, y: 0.74, w: 0.56, h: 0.055, square: 5 }, { x: x + 0.2, y: 0.75, w: 0.56, h: 0.055, square: 5 }], 10, 1), seat); // prettier-ignore
      if (back) add(box(0.08, 0.42, 1.06, x + back * 0.24, 1.02, 0), seat);
    };
    bench(-0.98, -1);
    bench(-0.02, near ? 1 : 0);
    add(box(0.34, 0.09, 0.62, 0.42, 0.76, 0), seat);
    add(box(0.3, 0.4, 0.56, 0.42, 0.52, 0), DARK);
    // The windscreen, in a frame of pipe.
    add(box(0.012, 0.66, 1.02, 0, 0, 0).rotateZ(0.16).translate(1.05, 1.34, 0), GLASS); // prettier-ignore
    const frame: Finish = { fill: '#c7c9cb', rough: 0.3, metal: 0.8 };
    const thin = near ? 6 : 3;
    for (const s of [1, -1]) {
      add(pipe([[1.1, 0.96, s * 0.52], [0.99, 1.74, s * 0.55]], 0.018, thin), frame); // prettier-ignore
      add(pipe([[0.26, 0.66, s * 0.64], [0.26, 1.74, s * 0.65]], 0.016, thin), frame); // prettier-ignore
      add(pipe([[-0.62, 0.7, s * 0.66], [-0.62, 1.74, s * 0.66]], 0.016, thin), frame); // prettier-ignore
      add(pipe([[-1.38, 0.95, s * 0.62], [-1.38, 1.74, s * 0.62]], 0.016, thin), frame); // prettier-ignore
      out.push(...wheel(level, -0.86, 0.25, s * 0.6, 0.11, 'steel'));
      if (!near) continue;
      add(pipe([[0.26, 1.04, s * 0.65], [-0.62, 1.04, s * 0.67], [-1.38, 1.1, s * 0.63]], 0.013, 5, 8), frame); // prettier-ignore
      // Handlebars, mirrors on stalks, fork.
      add(pipe([[0.92, 0.98, s * 0.04], [0.86, 1.1, s * 0.16], [0.76, 1.12, s * 0.3]], 0.015, 5, 6), BLACK); // prettier-ignore
      add(pipe([[1.08, 1.2, s * 0.52], [1.2, 1.26, s * 0.64]], 0.008, 4), BLACK); // prettier-ignore
      add(new THREE.SphereGeometry(1, 8, 6).scale(0.02, 0.07, 0.055).translate(1.2, 1.3, s * 0.65), BLACK); // prettier-ignore
      add(pipe([[1.06, 0.5, s * 0.075], [1.13, 0.25, s * 0.075]], 0.016, 5), STEEL); // prettier-ignore
    }
    out.push(...wheel(level, 1.13, 0.25, 0, 0.1, near ? 'bike' : 'steel', 1));
    if (!near) return out;
    // Headlamp, mudguard, bumper bar, plastic flowers and a flag of tassels.
    add(new THREE.SphereGeometry(1, 14, 10).scale(0.06, 0.1, 0.1).translate(1.29, 0.8, 0), CHROME);
    add(new THREE.SphereGeometry(1, 12, 8).scale(0.05, 0.082, 0.082).translate(1.318, 0.8, 0), HEAD_LAMP); // prettier-ignore
    const guard = new THREE.CylinderGeometry(0.285, 0.285, 0.13, 10, 1, true, 0.4 + Math.PI / 2, 2.2); // prettier-ignore
    add(guard.rotateX(Math.PI / 2).translate(1.13, 0.25, 0), PAINT);
    add(pipe([[1.12, 0.42, -0.42], [1.4, 0.44, -0.2], [1.4, 0.44, 0.2], [1.12, 0.42, 0.42]], 0.016, 6, 12), frame); // prettier-ignore
    add(pipe([[-1.4, 0.36, -0.5], [-1.5, 0.38, -0.3], [-1.5, 0.38, 0.3], [-1.4, 0.36, 0.5]], 0.018, 6, 10), frame); // prettier-ignore
    for (let k = 0; k < 11; k++)
      add(
        box(0.012, 0.075, 0.06, 1.07 - Math.abs(k - 5) * 0.004, 1.66, -0.45 + k * 0.09),
        plain(['#d32a2e', '#f0b92c', '#2f8d46', '#e06aa0'][k % 4]!, 0.6),
      );
    return out;
  },
};

// ------------------------------------------------------------------------- the motorbike

/** Round enough to stand beside; the visitor's own (motorbike.ts) is finer still. */
const BIKE: Build = {
  sheet: null,
  pieces: (level) => {
    const near = level === 'near';
    const out: Piece[] = [
      ...wheel(level, 0.65, 0.3, 0, 0.092, 'bike'),
      ...wheel(level, -0.65, 0.3, 0, 0.092, 'bike'),
    ];
    const add = (geometry: THREE.BufferGeometry, finish: Finish) => out.push({ geometry, finish });
    if (!near) {
      add(box(0.5, 0.2, 0.26, 0.12, 0.88, 0), PAINT);
      add(box(0.62, 0.08, 0.2, -0.6, 0.83, 0), PAINT);
      add(box(0.75, 0.09, 0.24, -0.42, 0.9, 0), RUBBER);
      add(box(0.44, 0.36, 0.22, 0.0, 0.46, 0), DARK);
      add(box(0.06, 0.72, 0.14, 0.5, 0.62, 0), STEEL);
      add(box(0.05, 0.04, 0.72, 0.28, 1.08, 0), BLACK);
      add(box(0.12, 0.18, 0.19, 0.49, 0.93, 0), HEAD_LAMP);
      add(box(0.03, 0.05, 0.12, -0.9, 0.87, 0), RED_LAMP);
      return out;
    }
    const gloss: Finish = { ...PAINT, rough: 0.22 };
    add(
      hull(
        [
          { x: 0.35, y: 0.9, w: 0.06, h: 0.05 },
          { x: 0.22, y: 0.905, w: 0.15, h: 0.11, square: 2.6 },
          { x: 0.08, y: 0.9, w: 0.145, h: 0.108, square: 2.6 },
          { x: -0.1, y: 0.845, w: 0.09, h: 0.05, square: 2.4 },
        ],
        14,
        2,
      ),
      gloss,
    );
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 10).translate(0.12, 1.012, 0), CHROME);
    add(
      hull(
        [
          { x: -0.28, y: 0.78, w: 0.1, h: 0.05, square: 2.8 },
          { x: -0.6, y: 0.82, w: 0.11, h: 0.05, square: 2.8 },
          { x: -0.9, y: 0.89, w: 0.05, h: 0.025 },
        ],
        10,
        2,
      ),
      gloss,
    );
    add(
      hull(
        [
          { x: -0.04, y: 0.84, w: 0.05, h: 0.02 },
          { x: -0.2, y: 0.835, w: 0.13, h: 0.04, square: 3 },
          { x: -0.45, y: 0.875, w: 0.128, h: 0.045, square: 3 },
          { x: -0.78, y: 0.92, w: 0.07, h: 0.022 },
        ],
        10,
        2,
      ),
      plain('#19191b', 0.7),
    );
    // Engine block with its fins, air box and frame.
    add(
      hull(
        [
          { x: 0.2, y: 0.37, w: 0.07, h: 0.07 },
          { x: 0.02, y: 0.37, w: 0.12, h: 0.11, square: 3 },
          { x: -0.18, y: 0.39, w: 0.08, h: 0.08 },
        ],
        10,
        1,
      ),
      { fill: '#6c7075', rough: 0.45, metal: 0.65 },
    );
    for (let k = 0; k < 5; k++)
      add(box(0.17, 0.014, 0.17, 0.14 + k * 0.01, 0.51 + k * 0.038, 0), STEEL);
    add(box(0.15, 0.18, 0.13, 0.155, 0.59, 0), DARK);
    add(box(0.2, 0.17, 0.2, -0.2, 0.63, 0), BLACK);
    add(pipe([[0.34, 0.82, 0], [0.27, 0.56, 0], [0.18, 0.27, 0], [-0.16, 0.27, 0]], 0.022, 5, 6), BLACK); // prettier-ignore
    for (const s of [1, -1]) {
      add(pipe([[-0.14, 0.4, s * 0.09], [-0.65, 0.3, s * 0.09]], 0.018, 5), DARK); // prettier-ignore
      add(pipe([[-0.4, 0.76, s * 0.12], [-0.56, 0.36, s * 0.12]], 0.021, 6), plain('#8d2a22', 0.4)); // prettier-ignore
      add(pipe([[0.36, 0.95, s * 0.085], [0.65, 0.3, s * 0.085]], [0.016, 0.024], 6, 2), CHROME); // prettier-ignore
      // Bars, grips, mirrors, foot pegs, indicators.
      add(pipe([[0.34, 1.02, s * 0.03], [0.3, 1.09, s * 0.2], [0.22, 1.08, s * 0.37]], 0.012, 5, 6), STEEL); // prettier-ignore
      add(pipe([[0.25, 1.086, s * 0.29], [0.215, 1.08, s * 0.4]], 0.019, 6), RUBBER); // prettier-ignore
      add(pipe([[0.29, 1.09, s * 0.23], [0.28, 1.25, s * 0.31]], 0.006, 4), BLACK); // prettier-ignore
      add(pipe([[-0.05, 0.35, s * 0.1], [-0.05, 0.36, s * 0.26]], 0.013, 5), RUBBER); // prettier-ignore
      add(pipe([[-0.42, 0.4, s * 0.12], [-0.42, 0.4, s * 0.25]], 0.012, 5), RUBBER); // prettier-ignore
      add(new THREE.SphereGeometry(1, 8, 6).scale(0.014, 0.036, 0.058).translate(0.28, 1.27, s * 0.33), BLACK); // prettier-ignore
      for (const x of [0.47, -0.82])
        add(
          new THREE.SphereGeometry(1, 6, 4)
            .scale(0.026, 0.018, 0.03)
            .translate(x, x > 0 ? 0.88 : 0.83, s * 0.17),
          AMBER,
        );
    }
    // Exhaust along the right.
    add(pipe([[0.24, 0.58, 0.04], [0.27, 0.4, 0.08], [0.12, 0.23, 0.13], [-0.3, 0.27, 0.15]], 0.019, 6, 9), CHROME); // prettier-ignore
    add(pipe([[-0.28, 0.265, 0.15], [-0.42, 0.32, 0.165], [-0.86, 0.48, 0.175]], [0.022, 0.05, 0.044], 8, 4), DARK); // prettier-ignore
    add(box(0.26, 0.05, 0.012, -0.58, 0.385, 0.222), CHROME);
    // Mudguards: a strip of a cylinder, its angles a quarter turn behind ours.
    for (const [cx, from, to] of [
      [0.65, 0.6, 2.75],
      [-0.65, 1.1, 2.8],
    ] as const) {
      const g = new THREE.CylinderGeometry(0.33, 0.33, 0.11, 9, 1, true, from + Math.PI / 2, to - from); // prettier-ignore
      g.rotateX(Math.PI / 2);
      const inner = g.clone().scale(0.985, 0.985, 1);
      inner.setIndex([...inner.index!.array].reverse());
      const normal = inner.getAttribute('normal');
      for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), 0);
      for (const shell of [g, inner]) add(shell.translate(cx, 0.3, 0), cx > 0 ? gloss : BLACK);
    }
    // Headlamp in its cowl, clocks, tail light and a red plate.
    add(new THREE.SphereGeometry(1, 12, 8).scale(0.09, 0.1, 0.11).translate(0.47, 0.93, 0), gloss);
    add(new THREE.SphereGeometry(1, 12, 6).scale(0.05, 0.08, 0.088).translate(0.525, 0.93, 0), HEAD_LAMP); // prettier-ignore
    add(box(0.09, 0.05, 0.16, 0.38, 1.05, 0), BLACK);
    add(box(0.03, 0.045, 0.12, -0.905, 0.87, 0), RED_LAMP);
    add(box(0.012, 0.11, 0.18, -0.96, 0.67, 0), plain('#a5161c', 0.4));
    add(box(0.013, 0.022, 0.13, -0.962, 0.695, 0), plain('#f3f1ea', 0.4));
    add(box(0.013, 0.03, 0.14, -0.962, 0.65, 0), plain('#f3f1ea', 0.4));
    return out;
  },
};

// ------------------------------------------------------------------------- all of them

const BUILDS: Record<Model, Build> = {
  hatch: car(false),
  suv: car(true),
  microbus: VAN,
  bus: BUS,
  truck: TRUCK,
  tempo: SAFARI,
  bike: BIKE,
};

export interface Vehicle3D {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

const built = new Map<Model, Vehicle3D>();

/** One set of geometry, picture and paint for everybody who drives or parks this model. */
export function vehicle(model: Model): Vehicle3D {
  let v = built.get(model);
  if (!v) {
    const { sheet: draw, pieces } = BUILDS[model];
    const sheet = draw?.() ?? null;
    v = {
      near: assemble(pieces('near', sheet)),
      far: assemble(pieces('far', sheet)),
      material: coachMaterial(sheet),
    };
    built.set(model, v);
  }
  return v;
}

/** Many of one model: a colour and `aDrive` (wheels, steering, brakes, how far gone) for each. */
export function fleet(model: Model, level: Level, most: number) {
  const { material, [level]: shape } = vehicle(model);
  const geometry = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(shape.attributes)) geometry.setAttribute(name, a);
  geometry.boundingSphere = shape.boundingSphere;
  const drive = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4);
  geometry.setAttribute('aDrive', drive);
  const mesh = new THREE.InstancedMesh(geometry, material, most);
  mesh.setColorAt(0, new THREE.Color('#ffffff'));
  mesh.count = 0;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // they are spread over the whole town
  return { mesh, drive };
}
