import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import { cityDistance } from '../world/cityBounds';
import type { Ring } from '../world/phase0';
import { TownIndex } from '../world/townIndex';
import type { Pieces } from './houseDetails';
import { frontWall, type HousePlan } from './housePlan';
import { RAIL_CELLS } from './panelAtlas';
import { mulberry32 } from './random';
import type { TreeSpot } from './trees';
import type { Steps } from '../world/steps';

/**
 * Houses that stand back from their lane get what such houses have in Itahari: a low
 * boundary wall with a gate, and a bit of garden behind it. Which houses stand back, and by
 * how much, is measured; the walls themselves are typical, not surveyed. Nothing is placed
 * on a street, on another building, or where another yard already is.
 */
const HIGH = 1.45;
const GATE = 2.7;
const WALLS = ['#C9BFA8', '#B9B2A4', '#A8705A', '#D8CDB2', '#B7C2B0', '#CFB79A'];
const GATES = ['#2F4F6F', '#5A2A26', '#33513A', '#3A3A3C', '#6E6E70'];
const GREENS = ['#5E8E3C', '#76A548', '#4A7A34', '#8FB55A', '#6B9A3E'];
const FLOWERS = ['#D9482B', '#E8A317', '#D13A8A', '#EDE6DA'];

export interface Yard {
  /** Corners: at the wall left and right of the gate, then back at the house. */
  ring: Ring;
  /** The wall, gate and garden themselves, put up when someone comes near. */
  build: (pieces: Pieces) => void;
  /** A fruit tree behind the wall, in some of them. */
  tree: TreeSpot | null;
}

/** Which houses have a yard, and where exactly; by house. */
export function* yardSteps(
  plans: Iterable<HousePlan>,
  town: TownIndex,
  collider?: CollisionWorld,
  /** Whether to put the new walls in the collision world too. */
  solid = true,
): Steps<Map<string, Yard>> {
  const taken = new TownIndex([], []);
  const yards = new Map<string, Yard>();
  let n = 0;
  for (const plan of plans) {
    if (++n % 16 === 0) yield;
    if (plan.kind !== 'house' && plan.kind !== 'modern') continue;
    const front = frontWall(plan);
    if (!front || front.role !== 'street' || front.len < 4) continue;
    const mx = front.ax + (front.tx * front.len) / 2;
    const mz = front.az + (front.tz * front.len) / 2;
    if (cityDistance(mx, mz) > 1) continue;
    const road = town.road(mx, mz, 24);
    if (!road || road.cls === 'trunk' || road.cls === 'primary') continue;
    // Along the lane, in the same sense as the front wall runs, and square to it.
    const sign = road.dx * front.tx + road.dz * front.tz < 0 ? -1 : 1;
    const tx = road.dx * sign;
    const tz = road.dz * sign;
    if (tx * front.tx + tz * front.tz < 0.93) continue;
    const nx = -tz;
    const nz = tx;
    const back = road.d - road.half - 0.55; // free depth between the lane's gutter and the house
    if (back < 1.7 || back > 13) continue;
    const rand = mulberry32(plan.seed ^ 0x51ed27);
    if (rand() < 0.16) continue; // some keep an open forecourt
    const free = (x: number, z: number) =>
      !town.building(x, z) &&
      !town.onRoad(x, z, 0.25) &&
      !taken.building(x, z) &&
      !collider?.insideSolid(x, z);
    // Widen the plot past the house on both sides while there is room.
    const side = (way: 1 | -1) => {
      let w = front.len / 2;
      for (let k = 0; k < 6; k++) {
        const s = (w + 0.8) * way;
        const ok = [0.15, 0.5, 0.98].every((d) =>
          free(mx + tx * s + nx * back * d, mz + tz * s + nz * back * d),
        );
        if (!ok) break;
        w += 0.6;
      }
      return w - 0.1;
    };
    const left = side(-1);
    const right = side(1);
    if (left + right < GATE + 2) continue;
    // The whole wall line has to be free.
    let clear = true;
    for (let s = -left; s <= right && clear; s += 0.7)
      clear =
        free(mx + tx * s + nx * back * 0.97, mz + tz * s + nz * back * 0.97) &&
        free(mx + tx * s + nx * back * 0.5, mz + tz * s + nz * back * 0.5);
    if (!clear) continue;

    // A frame whose origin is the wall line's left end; "out" points to the lane.
    const line = { ax: mx - tx * left + nx * back, az: mz - tz * left + nz * back, tx, tz, nx, nz };
    const width = left + right;
    const gate = Math.min(
      width - GATE - 0.5,
      Math.max(0.5, left - front.len / 2 + (front.door >= 0 ? (front.door + 0.5) * (front.len / front.bays) : front.len / 2) - GATE / 2),
    ); // prettier-ignore
    if (solid && collider) {
      const at = (s: number, d: number) =>
        [line.ax + tx * s - nx * d, line.az + tz * s - nz * d] as const;
      for (const [a, b] of [
        [at(0, 0), at(gate, 0)],
        [at(gate + GATE, 0), at(width, 0)],
        [at(0, back), at(0, 0)],
        [at(width, back), at(width, 0)],
      ] as const)
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 0.15)
          collider.addWall(a[0], a[1], b[0], b[1], 0, HIGH);
    }
    const build = (pieces: Pieces) => {
      const rand = mulberry32(plan.seed ^ 0x2c9f13);
      const colour = WALLS[Math.floor(rand() * WALLS.length)]!;
      const cap = '#A9A296';
      const iron = GATES[Math.floor(rand() * GATES.length)]!;
      const grill = rand() < 0.4; // low wall with iron bars on top
      const tall = grill ? 0.7 : HIGH;
      const wall = (from: number, to: number) => {
        if (to - from < 0.15) return;
        const along = (from + to) / 2;
        pieces.box(line, colour, { along, up: tall / 2, out: 0, size: [to - from, tall, 0.13] });
        pieces.box(line, cap, {
          along,
          up: tall + 0.03,
          out: 0,
          size: [to - from + 0.04, 0.07, 0.2],
        });
        if (grill)
          pieces.panel(
            line,
            iron,
            RAIL_CELLS[0],
            { along, up: tall + 0.42, out: 0, size: [to - from, 0.72, 1] },
            (to - from) / 2.6,
          );
        for (
          let s = from;
          s <= to + 0.01;
          s += Math.max(1.6, (to - from) / Math.max(1, Math.round((to - from) / 2.6)))
        )
          pieces.box(line, colour, {
            along: s,
            up: HIGH / 2 + 0.04,
            out: 0,
            size: [0.24, HIGH + 0.08, 0.24],
          });
      };
      wall(0, gate);
      wall(gate + GATE, width);
      // Sides back to the house line.
      for (const s of [0, width]) {
        const x = line.ax + tx * s;
        const z = line.az + tz * s;
        const flank = { ax: x - nx * back, az: z - nz * back, tx: nx, tz: nz, nx: tx, nz: tz };
        pieces.box(flank, colour, {
          along: back / 2,
          up: HIGH / 2,
          out: 0,
          size: [back, HIGH, 0.12],
        });
      }
      // Gate posts, and two iron leaves: often one of them stands open.
      for (const s of [gate, gate + GATE]) {
        pieces.box(line, colour, { along: s, up: 0.95, out: 0, size: [0.32, 1.9, 0.32] });
        pieces.box(line, cap, { along: s, up: 1.95, out: 0, size: [0.44, 0.1, 0.44] });
      }
      const swing = rand() < 0.5 ? 0.9 + rand() * 0.5 : 0;
      ([1, -1] as const).forEach((way, i) => {
        const hinge = way > 0 ? gate + 0.18 : gate + GATE - 0.18;
        const a = i === 0 ? swing : 0;
        const half = (GATE - 0.36) / 2;
        const along = hinge + (way * Math.cos(a) * half) / 2;
        const out = (-Math.sin(a) * half) / 2;
        pieces.box(line, iron, { along, up: 0.62, out, size: [half, 1.05, 0.035], yaw: a * way });
        pieces.panel(
          line,
          iron,
          RAIL_CELLS[Math.floor(rand() * 4)]!,
          { along, up: 1.45, out, size: [half, 0.62, 1], yaw: a * way },
          0.45,
        );
      });
      // Planting along the walls, a path of slabs from the gate to the door.
      const beds = Math.floor(width * 0.9);
      for (let k = 0; k < beds; k++) {
        const s = 0.4 + rand() * (width - 0.8);
        if (s > gate - 0.4 && s < gate + GATE + 0.4) continue;
        const inn = rand() < 0.7 ? 0.35 + rand() * 0.4 : 0.5 + rand() * (back - 1);
        const x = line.ax + tx * s - nx * inn;
        const z = line.az + tz * s - nz * inn;
        if (!free(x, z)) continue;
        pieces.bush(
          x,
          z,
          0.5 + rand() * 0.9,
          rand() < 0.14
            ? FLOWERS[Math.floor(rand() * FLOWERS.length)]!
            : GREENS[Math.floor(rand() * GREENS.length)]!,
          rand() * 6,
        );
      }
      for (let d = 0.5; d < back - 0.3; d += 0.75)
        pieces.box(line, '#B2AB9C', {
          along: gate + GATE / 2,
          up: 0.03,
          out: -d,
          size: [1.3, 0.05, 0.6],
        });
    };
    const at = (s: number, d: number) => [line.ax + tx * s - nx * d, line.az + tz * s - nz * d];
    const ring = [at(0, 0), at(width, 0), at(width, back), at(0, back)].flat();
    taken.addRing(ring);
    // Mango, guava, litchi: a small tree at the far end from the gate, where there is room.
    let tree: TreeSpot | null = null;
    if (back > 3.4 && rand() < 0.42) {
      const s = gate > width / 2 ? 1.5 : width - 1.5;
      const [x, z] = at(s, back * 0.45) as [number, number];
      if (free(x, z) || taken.building(x, z)) tree = { x, z, h: 3.6 + rand() * 3.2, r: 1.3 + rand() }; // prettier-ignore
    }
    yards.set(plan.id, { ring, build, tree });
  }
  return yards;
}

/** The trodden, half green ground of all the yards. */
export function buildLawns(yards: Iterable<Yard>): THREE.Mesh | null {
  const pos: number[] = [];
  for (const { ring: r } of yards)
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(r[i * 2]!, 0.012, r[i * 2 + 1]!);
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const up = new Float32Array(pos.length);
  for (let i = 1; i < up.length; i += 3) up[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
  const lawns = new THREE.Mesh(
    g,
    new THREE.MeshLambertMaterial({
      color: '#9A8E72',
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -4,
    }),
  );
  lawns.name = 'gardens';
  lawns.receiveShadow = true;
  return lawns;
}
