import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import type { TownIndex } from '../world/townIndex';
import { DOOR, frontWall, WINDOWS, type HousePlan, type Wall } from './housePlan';
import { CLOTH_CELLS, nameCell, panelMaterial, RAIL_CELLS, SIGN_CELLS } from './panelAtlas';
import { mulberry32 } from './random';
import { crownGeometry, leafMaterial } from './trees';

/**
 * Everything that sticks out of an ordinary house: balconies and their railings, concrete
 * sunshades, cornices, outside stairs, shop signboards and awnings, washing, pot plants,
 * the open frame of a storey still being built. Three instanced meshes per block of town,
 * shown only near the visitor.
 */

const BLOCK = 80;
const CONCRETE = '#A7A298';
const IRON = ['#2B2B2E', '#8A2F2A', '#E4E0D6', '#3A5D7A', '#6B4A2E'];
const CLOTHES = [
  '#C8443A',
  '#E7B93C',
  '#3F77B5',
  '#EDE9DF',
  '#7FB069',
  '#B85C9E',
  '#F08A4B',
  '#35516B',
];
const AWNINGS = ['#2F6CA8', '#B8443A', '#D9A441', '#4F7F52', '#8C6A4E', '#7E8A90'];
const LEAVES = ['#4E8A3C', '#6BA345', '#3E7438', '#8DB255'];
const UP = new THREE.Vector3(0, 1, 0);

interface Block {
  x: number;
  z: number;
  boxes: { m: THREE.Matrix4; c: string }[];
  panels: { m: THREE.Matrix4; c: string; cell: number; repeat: number }[];
  plants: { m: THREE.Matrix4; c: string }[];
  bushes: { m: THREE.Matrix4; c: string }[];
}

/** Collects pieces placed relative to a wall: `along` it, `up`, and `out` from it. */
export class Pieces {
  readonly blocks = new Map<string, Block>();
  private readonly q = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  private block(x: number, z: number) {
    const bx = Math.floor(x / BLOCK);
    const bz = Math.floor(z / BLOCK);
    const key = `${bx},${bz}`;
    let b = this.blocks.get(key);
    if (!b) {
      b = {
        x: (bx + 0.5) * BLOCK,
        z: (bz + 0.5) * BLOCK,
        boxes: [],
        panels: [],
        plants: [],
        bushes: [],
      };
      this.blocks.set(key, b);
    }
    return b;
  }

  /** Local x runs along the wall, y up, z out of it. */
  private matrix(w: Pick<Wall, 'ax' | 'az' | 'tx' | 'tz' | 'nx' | 'nz'>, at: Placed) {
    const { along, up, out, size, pitch = 0, roll = 0, yaw = 0 } = at;
    this.p.set(w.ax + w.tx * along + w.nx * out, up, w.az + w.tz * along + w.nz * out);
    this.q.setFromAxisAngle(UP, Math.atan2(w.nx, w.nz) + yaw);
    if (pitch || roll)
      this.q.multiply(this.tilt.setFromEuler(new THREE.Euler(pitch, 0, roll, 'YXZ')));
    return new THREE.Matrix4().compose(this.p, this.q, this.s.set(...size));
  }

  box(w: Pick<Wall, 'ax' | 'az' | 'tx' | 'tz' | 'nx' | 'nz'>, colour: string, at: Placed) {
    const m = this.matrix(w, at);
    this.block(this.p.x, this.p.z).boxes.push({ m, c: colour });
  }

  panel(
    w: Pick<Wall, 'ax' | 'az' | 'tx' | 'tz' | 'nx' | 'nz'>,
    colour: string,
    cell: number,
    at: Placed,
    repeat = 1,
  ) {
    const m = this.matrix(w, at);
    this.block(this.p.x, this.p.z).panels.push({ m, c: colour, cell, repeat });
  }

  plant(x: number, y: number, z: number, scale: number, colour: string, turn: number) {
    const m = new THREE.Matrix4().compose(
      this.p.set(x, y, z),
      this.q.setFromAxisAngle(UP, turn),
      this.s.setScalar(scale),
    );
    this.block(x, z).plants.push({ m, c: colour });
  }

  /** A garden bush about 0.8 m high at scale 1. */
  bush(x: number, z: number, scale: number, colour: string, turn: number) {
    const m = new THREE.Matrix4().compose(
      this.p.set(x, 0, z),
      this.q.setFromAxisAngle(UP, turn),
      this.s.set(scale, scale * (0.8 + ((turn * 7) % 1) * 0.5), scale),
    );
    this.block(x, z).bushes.push({ m, c: colour });
  }
}

interface Placed {
  along: number;
  up: number;
  out: number;
  size: [number, number, number];
  pitch?: number;
  roll?: number;
  yaw?: number;
}

/** Runs of neighbouring bays set in a bit mask. */
export function runs(bits: number, bays: number) {
  const out: { from: number; n: number }[] = [];
  for (let i = 0; i < bays; i++) {
    if (!((bits >> i) & 1)) continue;
    const last = out[out.length - 1];
    if (last && last.from + last.n === i) last.n++;
    else out.push({ from: i, n: 1 });
  }
  return out;
}

export function dressHouse(
  plan: HousePlan,
  pieces: Pieces,
  town: TownIndex,
  collider?: CollisionWorld,
) {
  if (plan.kind === 'plain') return;
  const cell = nameCell(plan.landmark);
  if (cell !== null) nameBoard(plan, cell, pieces);
  const rand = mulberry32(plan.seed ^ 0x77a3c1);
  const { storey, floors } = plan;
  const shape = WINDOWS[plan.window]!;
  const painted = plan.walls.some((w) => w.finish === 'paint');
  const trim = painted ? plan.trim : CONCRETE;
  const iron = IRON[Math.floor(rand() * IRON.length)]!;
  const rail = rand() < 0.68 ? Math.floor(rand() * RAIL_CELLS.length) : -1; // -1: low wall
  const deep = 0.95 + rand() * 0.3;

  for (const w of plan.walls) {
    if (w.role === 'touching' || !w.bays || plan.kind === 'modern') continue;
    const bayW = w.len / w.bays;
    if (bayW <= 1.3) continue;
    const mid = (bay: number) => (bay + 0.5) * bayW;
    const shopFront = plan.kind === 'shop' && w.role === 'street';
    for (let fl = 0; fl < floors; fl++) {
      const base = fl * storey;
      for (let bay = 0; bay < w.bays; bay++) {
        const door = fl === 0 && bay === w.door;
        if (!door && !((w.windows >> bay) & 1)) continue;
        if ((fl > 0 && (w.balcony >> bay) & 1) || (fl === 0 && shopFront)) continue;
        if (fl < floors - 1 && (w.balcony >> bay) & 1) continue; // the balcony above shades it
        const open = door
          ? { w: DOOR.w, top: Math.min(DOOR.h, storey - 0.4) + 0.12 }
          : {
              w: Math.min(shape.w, bayW - 0.45),
              top: shape.sill + Math.min(shape.h, storey - shape.sill - 0.45),
            };
        const width = open.w + (door ? 0.6 : 0.4);
        const out = door ? 0.8 : 0.46;
        pieces.box(w, trim, {
          along: mid(bay),
          up: base + open.top + 0.17,
          out: out / 2 - 0.02,
          size: [width, 0.075, out + 0.04],
        });
        if (door)
          for (const k of [1, 2])
            pieces.box(w, CONCRETE, {
              along: mid(bay),
              up: 0.13 / k,
              out: 0.2 * k,
              size: [1.3 + k * 0.1, 0.26 / k, 0.4 * k],
            });
      }
    }
    // Balconies: slab, railing or low wall, and whatever hangs over it.
    for (const { from, n } of runs(w.balcony, w.bays)) {
      const width = n * bayW - (n === w.bays ? 0 : 0.2);
      const along = (from + n / 2) * bayW;
      for (let fl = 1; fl < floors; fl++) {
        const y = fl * storey;
        const slab = { along, up: y - 0.02, out: deep / 2 - 0.03 };
        pieces.box(w, trim, { ...slab, size: [width, 0.15, deep + 0.06] });
        const edge = deep - 0.05;
        if (rail < 0) {
          pieces.box(w, plan.wall, { along, up: y + 0.45, out: edge, size: [width, 0.8, 0.1] });
          for (const end of [-1, 1])
            pieces.box(w, plan.wall, {
              along: along + (end * (width - 0.1)) / 2,
              up: y + 0.45,
              out: deep / 2,
              size: [0.1, 0.8, deep],
            });
          pieces.box(w, trim, { along, up: y + 0.88, out: edge, size: [width + 0.04, 0.06, 0.17] });
        } else {
          const cell = RAIL_CELLS[rail]!;
          pieces.panel(
            w,
            iron,
            cell,
            { along, up: y + 0.5, out: edge, size: [width, 0.92, 1] },
            width / 2.6,
          );
          for (const end of [-1, 1])
            pieces.panel(
              w,
              iron,
              cell,
              {
                along: along + (end * (width - 0.06)) / 2,
                up: y + 0.5,
                out: deep / 2,
                size: [deep, 0.92, 1],
                yaw: Math.PI / 2,
              },
              deep / 2.6,
            );
          pieces.box(w, iron, { along, up: y + 0.98, out: edge, size: [width, 0.05, 0.06] });
        }
        if (rand() < 0.3)
          for (let k = 0; k < 1 + rand() * 3; k++)
            hang(pieces, w, rand, along + (rand() - 0.5) * (width - 1), y + 1.0, edge + 0.05);
        if (rand() < 0.35)
          for (let k = 0; k < 1 + rand() * 3; k++) {
            const at = along + (rand() - 0.5) * (width - 0.5);
            pot(pieces, w, rand, at, y + 0.06, edge - 0.25);
          }
      }
    }
    if (w.role === 'street' && w.len > 2.5 && floors > 1 && !plan.gable)
      pieces.box(w, trim, {
        along: w.len / 2,
        up: floors * storey + 0.03,
        out: 0.2,
        size: [w.len + 0.06, 0.12, 0.5],
      });
    if (shopFront) shopSigns(plan, w, bayW, pieces, rand, collider);
  }
  outsideStairs(plan, pieces, town, rand, collider);
  if (plan.unfinished) nextStorey(plan, pieces, rand);
  else if (floors >= 2 && !plan.gable && plan.kind !== 'modern' && rand() < 0.24)
    washingLine(plan, pieces, rand);
}

/** Itahari Mall stands south of the East-West Highway and has lanes behind it. */
const highwaySide = (plan: HousePlan) =>
  plan.walls.filter((w) => w.role === 'street' && w.nz < -0.6).sort((a, b) => b.len - a.len)[0] ??
  frontWall(plan);

/** The name of a public place: high on a tall glass front, else over its door. */
function nameBoard(plan: HousePlan, cell: number, pieces: Pieces) {
  const high = plan.kind === 'modern';
  const w = high ? highwaySide(plan) : frontWall(plan);
  if (!w) return;
  const width = Math.min(high ? 9 : 3.4, w.len * 0.8);
  const tall = width / 4;
  const at = {
    along: w.door >= 0 && !high ? ((w.door + 0.5) * w.len) / w.bays : w.len / 2,
    up: high ? plan.h - tall / 2 - 0.5 : Math.min(DOOR.h, plan.storey - 0.4) + 0.5 + tall / 2,
    out: 0.24,
  };
  at.along = THREE.MathUtils.clamp(at.along, width / 2, w.len - width / 2);
  pieces.box(w, '#3A3632', { ...at, out: 0.15, size: [width + 0.1, tall + 0.1, 0.14] });
  pieces.panel(w, '#ffffff', cell, { ...at, size: [width, tall, 1] });
}

function hang(
  pieces: Pieces,
  w: Wall,
  rand: () => number,
  along: number,
  top: number,
  out: number,
) {
  const kind = Math.floor(rand() * CLOTH_CELLS.length);
  const [cw, ch] =
    kind === 0 ? [0.7 + rand() * 0.7, 1.0] : kind === 1 ? [0.95, 0.72] : [0.55, 0.95];
  pieces.panel(w, CLOTHES[Math.floor(rand() * CLOTHES.length)]!, CLOTH_CELLS[kind]!, {
    along,
    up: top - ch / 2,
    out,
    size: [cw, ch, 1],
  });
}

function pot(pieces: Pieces, w: Wall, rand: () => number, along: number, up: number, out: number) {
  pieces.plant(
    w.ax + w.tx * along + w.nx * out,
    up,
    w.az + w.tz * along + w.nz * out,
    0.7 + rand() * 0.7,
    LEAVES[Math.floor(rand() * LEAVES.length)]!,
    rand() * 6,
  );
}

/** Signboards over ordinary shops, one to a shop, some a couple of shutters wide. */
function shopSigns(
  plan: HousePlan,
  w: Wall,
  bayW: number,
  pieces: Pieces,
  rand: () => number,
  collider?: CollisionWorld,
) {
  const high = Math.min(2.55, plan.storey - 0.55);
  for (let bay = 0; bay < w.bays;) {
    const n = bay + 1 < w.bays && rand() < 0.4 ? 2 : 1;
    const width = n * bayW - 0.12;
    const along = (bay + n / 2) * bayW;
    const tall = Math.min(0.78, width / 4);
    bay += n;
    if (rand() < 0.08) continue; // an empty shop
    const at = { along, up: high + 0.16 + tall / 2, out: 0.2, pitch: 0.13 };
    pieces.box(w, '#3A3632', { ...at, out: 0.14, size: [width + 0.05, tall + 0.05, 0.07] });
    pieces.panel(w, '#ffffff', Math.floor(rand() * SIGN_CELLS), { ...at, size: [width, tall, 1] });
    if (rand() < 0.34) {
      // Metal or canvas awning over the step.
      const reach = 1.1 + rand() * 0.5;
      pieces.box(w, AWNINGS[Math.floor(rand() * AWNINGS.length)]!, {
        along,
        up: high - 0.02,
        out: reach / 2,
        size: [width, 0.03, reach],
        pitch: 0.2,
      });
    }
    if (rand() < 0.5) {
      // Sacks, crates and tins put out in front.
      for (let k = 0; k < 2 + rand() * 4; k++) {
        const size = 0.28 + rand() * 0.25;
        const out = 0.35 + rand() * 0.35;
        const x = along + (rand() < 0.5 ? -1 : 1) * width * (0.3 + rand() * 0.18);
        pieces.box(
          w,
          ['#C9B07A', '#B7483B', '#4F79A8', '#D8D2C2', '#6E8F57'][Math.floor(rand() * 5)]!,
          {
            along: x,
            up: size / 2 + 0.02,
            out,
            size: [size * 1.2, size, size],
            yaw: (rand() - 0.5) * 0.5,
          },
        );
      }
    }
  }
  void collider;
}

/** A straight concrete flight up a clear side wall, the usual way to an upstairs home. */
function outsideStairs(
  plan: HousePlan,
  pieces: Pieces,
  town: TownIndex,
  rand: () => number,
  collider?: CollisionWorld,
) {
  if (plan.floors < 2 || plan.kind === 'modern' || rand() > 0.2) return;
  const w = plan.walls.find((c) => {
    if (c.role !== 'side' || c.len < 5.4) return false;
    for (let t = 0; t <= 1; t += 0.2)
      for (const o of [0.4, 1.2]) {
        const x = c.ax + c.tx * (0.2 + 4.8 * t) + c.nx * o;
        const z = c.az + c.tz * (0.2 + 4.8 * t) + c.nz * o;
        if (town.building(x, z) || town.onRoad(x, z, 0.3)) return false;
      }
    return true;
  });
  if (!w) return;
  const steps = 14;
  const run = 4 / steps;
  const rise = plan.storey / steps;
  for (let k = 0; k < steps; k++)
    pieces.box(w, CONCRETE, {
      along: 0.3 + run * (k + 0.5),
      up: rise * (k + 1) - 0.13,
      out: 0.5,
      size: [run + 0.02, 0.26, 0.95],
    });
  pieces.box(w, CONCRETE, {
    along: 4.85,
    up: plan.storey - 0.07,
    out: 0.5,
    size: [1.15, 0.14, 1],
  });
  const lean = Math.atan2(plan.storey, 4);
  pieces.box(w, '#3A3A3C', {
    along: 2.3,
    up: plan.storey / 2 + 0.85,
    out: 0.93,
    size: [4 / Math.cos(lean), 0.05, 0.05],
    roll: lean,
  });
  for (let k = 0; k <= 4; k++)
    pieces.box(w, '#3A3A3C', {
      along: 0.4 + k * 0.95,
      up: (plan.storey * (0.1 + k * 0.95)) / 4 + 0.42,
      out: 0.93,
      size: [0.04, 0.84, 0.04],
    });
  collider?.addBox(
    w.ax + w.tx * 2.7 + w.nx * 0.5,
    w.az + w.tz * 2.7 + w.nz * 0.5,
    2.5,
    0.5,
    Math.atan2(w.tz, w.tx),
    0,
    plan.storey,
  );
}

/** Columns, beams and starter bars of a floor that will be finished one day. */
function nextStorey(plan: HousePlan, pieces: Pieces, rand: () => number) {
  const tall = 2.7;
  const top = plan.h + tall;
  const beams = rand() < 0.6;
  const infill = rand() < 0.5;
  for (const w of plan.walls) {
    if (w.len < 1.5) continue;
    const n = Math.max(1, Math.round(w.len / 3.4));
    for (let k = 0; k < n; k++) {
      const along = (k * w.len) / n + 0.15;
      pieces.box(w, CONCRETE, {
        along,
        up: plan.h + tall / 2,
        out: -0.16,
        size: [0.28, tall, 0.28],
      });
      for (const o of [-0.09, 0.09])
        pieces.box(w, '#6B4B38', {
          along: along + o,
          up: top + 0.45,
          out: -0.16 + o,
          size: [0.025, 0.9, 0.025],
        });
      if (infill && rand() < 0.45) {
        const high = 0.6 + rand() * 1.6;
        pieces.box(w, '#A56C55', {
          along: along + w.len / n / 2,
          up: plan.h + high / 2,
          out: -0.12,
          size: [w.len / n - 0.28, high, 0.13],
        });
      }
    }
    if (beams)
      pieces.box(w, CONCRETE, {
        along: w.len / 2,
        up: top - 0.13,
        out: -0.16,
        size: [w.len, 0.28, 0.26],
      });
  }
}

function washingLine(plan: HousePlan, pieces: Pieces, rand: () => number) {
  const w = plan.walls.reduce((a, b) => (b.len > a.len ? b : a));
  if (w.len < 5) return;
  const span = Math.min(6, w.len - 1.6);
  const from = (w.len - span) / 2;
  const inn = -1.1;
  const y = plan.h;
  for (const k of [0, 1])
    pieces.box(w, '#5C4A36', {
      along: from + span * k,
      up: y + 0.95,
      out: inn,
      size: [0.06, 1.9, 0.06],
    });
  pieces.box(w, '#D8D8D2', {
    along: from + span / 2,
    up: y + 1.82,
    out: inn,
    size: [span, 0.015, 0.015],
  });
  for (let t = 0.5; t < span - 0.6; t += 0.75 + rand() * 0.6)
    if (rand() < 0.8) hang(pieces, w, rand, from + t, y + 1.82, inn);
}

/** A clay pot with a bushy plant. */
function plantGeometry() {
  const parts: number[] = [];
  const colours: number[] = [];
  const put = (g: THREE.BufferGeometry, c: [number, number, number]) => {
    const n = g.toNonIndexed();
    const p = n.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      parts.push(p.getX(i), p.getY(i), p.getZ(i));
      colours.push(...c);
    }
    g.dispose();
    n.dispose();
  };
  put(new THREE.CylinderGeometry(0.15, 0.1, 0.22, 7).translate(0, 0.11, 0), [0.62, 0.3, 0.2]);
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4;
    const lean = 0.35 + (k % 3) * 0.28;
    put(
      new THREE.ConeGeometry(0.075, 0.42 + (k % 4) * 0.07, 3)
        .translate(0, 0.24, 0)
        .rotateZ(lean)
        .rotateY(a)
        .translate(0, 0.2, 0),
      [1, 1, 1],
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(parts, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  return geo;
}

/** The town's dressed houses as blocks that come and go with distance. */
export class NearDetails {
  readonly group = new THREE.Group();
  private readonly blocks: { x: number; z: number; group: THREE.Group }[] = [];

  constructor(pieces: Pieces) {
    this.group.name = 'house details';
    const box = new THREE.BoxGeometry(1, 1, 1);
    const plane = new THREE.PlaneGeometry(1, 1);
    const plant = plantGeometry();
    const solid = new THREE.MeshLambertMaterial();
    const cut = panelMaterial();
    const leafy = new THREE.MeshLambertMaterial({ vertexColors: true });
    const bush = crownGeometry(12, 1.1).scale(0.5, 0.42, 0.5).translate(0, 0.36, 0);
    const leaves = leafMaterial();
    const c = new THREE.Color();
    for (const b of pieces.blocks.values()) {
      const group = new THREE.Group();
      const add = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material,
        list: { m: THREE.Matrix4; c: string }[],
        shadows: boolean,
        name: string,
      ) => {
        if (!list.length) return;
        const mesh = new THREE.InstancedMesh(geo, mat, list.length);
        list.forEach((p, i) => {
          mesh.setMatrixAt(i, p.m);
          mesh.setColorAt(i, c.set(p.c));
        });
        mesh.name = name;
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      };
      add(box, solid, b.boxes, true, 'house-boxes');
      if (b.panels.length) {
        const g = plane.clone();
        g.setAttribute(
          'aCell',
          new THREE.InstancedBufferAttribute(
            new Float32Array(b.panels.flatMap((p) => [p.cell, p.repeat])),
            2,
          ),
        );
        add(g, cut, b.panels, false, 'house-panels');
      }
      add(plant, leafy, b.plants, false, 'pot-plants');
      add(bush, leaves, b.bushes, true, 'garden-bushes');
      this.blocks.push({ x: b.x, z: b.z, group });
      this.group.add(group);
    }
  }

  /** Show the blocks within `range` metres of the camera. */
  update(camera: THREE.Vector3, range: number) {
    for (const b of this.blocks) {
      const dx = Math.max(0, Math.abs(camera.x - b.x) - BLOCK / 2);
      const dz = Math.max(0, Math.abs(camera.z - b.z) - BLOCK / 2);
      b.group.visible = Math.hypot(dx, camera.y, dz) < range;
    }
  }
}

/** Pitched metal roofs, measured blue or red from the satellite, rusty on old houses. */
export function buildGables(plans: Iterable<HousePlan>): THREE.Group | null {
  const halves: { m: THREE.Matrix4; c: string }[] = [];
  const ends: number[] = [];
  const endColours: number[] = [];
  const PITCH = 0.2;
  const c = new THREE.Color();
  for (const { gable, h, seed, wall } of plans) {
    if (!gable) continue;
    const { x, z, tx, tz, long, across } = gable.box;
    const slope = (across / 2 + 0.45) / Math.cos(PITCH);
    const lift = (Math.tan(PITCH) * across) / 4;
    const rise = h + 0.04 + lift + (seed % 7) * 0.004;
    for (const side of [-1, 1]) {
      const o = (across / 4 + 0.2) * side;
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(PITCH * side, Math.atan2(-tz, tx), 0, 'YXZ'),
      );
      halves.push({
        m: new THREE.Matrix4().compose(
          new THREE.Vector3(x - tz * o, rise - 0.03, z + tx * o),
          q,
          new THREE.Vector3(long + 0.8, 1, slope),
        ),
        c: gable.colour,
      });
    }
    // The wall carried up to the ridge at both ends.
    c.set(wall).multiplyScalar(0.9);
    for (const end of [-1, 1]) {
      const at = (v: number, y: number) =>
        ends.push(x + tx * (long / 2) * end - tz * v, y, z + tz * (long / 2) * end + tx * v);
      at((-across / 2) * end, h);
      at(0, h + Math.tan(PITCH) * (across / 2));
      at((across / 2) * end, h);
      for (let k = 0; k < 3; k++) endColours.push(c.r, c.g, c.b);
    }
  }
  if (!halves.length) return null;
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vTin;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTin = vec2(position.x * length(instanceMatrix[0].xyz), position.z * length(instanceMatrix[2].xyz));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vTin;
        float tinHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float ribs = smoothstep(0.02, 0.09, fwidth(vTin.x));
        diffuseColor.rgb *= mix(0.86 + 0.24 * sin(vTin.x * 42.0), 0.93, ribs);
        vec2 sheet = floor(vec2(vTin.x / 0.9, vTin.y / 2.4 + 0.5));
        diffuseColor.rgb *= 0.88 + 0.22 * tinHash(sheet);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.24, 0.14), step(0.93, tinHash(sheet + 5.0)) * 0.6);`,
      );
  };
  mat.customProgramCacheKey = () => 'tin-gables-v1';
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 1), mat, halves.length);
  halves.forEach((p, i) => {
    mesh.setMatrixAt(i, p.m);
    mesh.setColorAt(i, c.set(p.c));
  });
  mesh.name = 'tin-gables';
  mesh.castShadow = mesh.receiveShadow = true;
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3));
  walls.setAttribute('color', new THREE.Float32BufferAttribute(endColours, 3));
  walls.computeVertexNormals();
  const gables = new THREE.Mesh(
    walls,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  gables.name = 'gable-ends';
  gables.receiveShadow = true;
  const group = new THREE.Group();
  group.name = 'tin roofs';
  group.add(mesh, gables);
  return group;
}
