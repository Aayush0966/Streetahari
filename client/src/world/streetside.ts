import * as THREE from 'three';
import { bake } from '../kit/bake';
import type { HousePlan } from '../kit/housePlan';
import type { Nameboards } from '../kit/nameboards';
import { mulberry32 } from '../kit/random';
import { Solid } from '../kit/solid';
import * as K from '../kit/streetKit';
import { crownGeometry, leafMaterial } from '../kit/trees';
import { BlockStream, shared, type Budget } from './blockStream';
import { cityDistance, coreDistance } from './cityBounds';
import type { CollisionWorld } from './collision';
import type { Parked } from './parkedVehicles';
import type { RoadRecord } from './phase0';
import type { PlaceRecord } from './places';
import { highwaySamples } from './streetLife';
import type { TownIndex } from './townIndex';

/**
 * What stands along the streets beyond the surveyed middle: concrete poles with their
 * sagging wires, the planted strip down the highways, tea stalls, and motorbikes and cars at
 * the doors. Laid out once by rule, not surveyed; built in blocks near the visitor.
 */

const BLOCK = 160;
const LOCAL = new Set(['residential', 'unclassified', 'living_street', 'tertiary', 'secondary']);

interface Pole {
  x: number;
  z: number;
  yaw: number;
  /** The next one along the line, for the wires. */
  next: Pole | null;
}
interface Median {
  x: number;
  z: number;
  dx: number;
  dz: number;
  half: number;
  n: number;
  /** Half of the whole road, for the lines on it. */
  road: number;
}
export interface Stall {
  x: number;
  z: number;
  /** Unit vector to the street. */
  dx: number;
  dz: number;
}

export class Streetside {
  readonly group = new THREE.Group();
  readonly lamps: THREE.Vector3[] = [];
  readonly parked: Parked[] = [];
  readonly stalls: Stall[] = [];
  private readonly stream: BlockStream;
  private readonly at = new Map<string, { poles: Pole[]; medians: Median[]; stalls: Stall[] }>();
  private readonly pole = K.poleGeometry();
  private readonly plain = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly wire = new THREE.LineBasicMaterial({ color: '#23211F', transparent: true });
  private readonly bush = shared(crownGeometry(11, 1.25, true));
  private readonly crown = shared(crownGeometry(26, 1.05));
  private readonly leaves = leafMaterial();

  constructor(o: {
    /** Lanes outside the surveyed middle, and all the highways. */
    lanes: readonly RoadRecord[];
    highways: readonly RoadRecord[];
    plans: Iterable<HousePlan>;
    town: TownIndex;
    collider: CollisionWorld;
    inTraffic: ((x: number, z: number) => boolean) | null;
  }) {
    this.group.name = 'streetside';
    this.stream = new BlockStream('streetside', BLOCK, (i, j) => this.make(BlockStream.key(i, j)));
    this.group.add(this.stream.group);
    const { town, collider, inTraffic } = o;
    const rand = mulberry32(6021);
    const open = (x: number, z: number) =>
      !town.building(x, z) && !collider.insideSolid(x, z) && !inTraffic?.(x, z);
    const file = (x: number, z: number) => {
      const k = this.stream.touch(x, z);
      return this.at.get(k) ?? this.at.set(k, { poles: [], medians: [], stalls: [] }).get(k)!;
    };
    let lit = 0;
    const line = (r: RoadRecord, side: number, out: number, gap: number, every: number) => {
      let left = gap * (0.3 + rand() * 0.4);
      let last: Pole | null = null;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const [ax, az, bx, bz] = r.pts.slice(i, i + 4) as [number, number, number, number];
        const len = Math.hypot(bx - ax, bz - az) || 1;
        const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
        for (; left < len; left += gap) {
          // A little further along when a house, a gate or a corner is in the way.
          for (const slip of [0, 3, -3, 6]) {
            const x = ax + dx * (left + slip) - dz * side * out;
            const z = az + dz * (left + slip) + dx * side * out;
            if (cityDistance(x, z) > 1.03 || coreDistance(x, z) < 1 || !open(x, z)) continue;
            if (town.onRoad(x, z, 0.15)) continue;
            const pole: Pole = { x, z, yaw: Math.atan2(-dz, dx) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), next: null }; // prettier-ignore
            if (last && Math.hypot(last.x - x, last.z - z) < gap * 1.6) last.next = pole;
            last = pole;
            file(x, z).poles.push(pole);
            collider.addCircle(x, z, 0.17, 0, 5, 6);
            if (lit++ % every === 0)
              this.lamps.push(new THREE.Vector3(x + dz * side * 0.55, 7.1, z - dx * side * 0.55));
            break;
          }
        }
        left -= len;
      }
    };
    o.lanes.forEach((r, i) => {
      if (LOCAL.has(r.cls)) line(r, i % 2 ? 1 : -1, r.w / 2 + 0.35, 34, 3);
    });
    let n = 0;
    for (const s of highwaySamples([...o.highways], 0, 0, 1080)) {
      if (s.r < 380 || cityDistance(s.x, s.z) > 1.04) continue;
      n++;
      if (s.median < 0.9 || !town.onRoad(s.x, s.z, 6)) continue;
      file(s.x, s.z).medians.push({
        x: s.x,
        z: s.z,
        dx: s.dx,
        dz: s.dz,
        half: s.median,
        n,
        road: s.half,
      });
      for (const side of [1, -1]) {
        if (n % 12 !== (side > 0 ? 0 : 6)) continue;
        const off = side * (s.half + 1.3);
        const [x, z] = [s.x - s.dz * off, s.z + s.dx * off];
        if (!open(x, z) || town.onRoad(x, z, 0.2)) continue;
        const pole: Pole = { x, z, yaw: Math.atan2(-s.dz, s.dx) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), next: null }; // prettier-ignore
        const before = this.last[side > 0 ? 0 : 1];
        if (before && Math.hypot(before.x - x, before.z - z) < 60) pole.next = before;
        this.last[side > 0 ? 0 : 1] = pole;
        file(x, z).poles.push(pole);
        collider.addCircle(x, z, 0.17, 0, 5, 6);
        this.lamps.push(new THREE.Vector3(x + s.dz * side * 0.55, 7.1, z - s.dx * side * 0.55));
      }
    }
    this.park(o.plans, town, collider, open, rand, file);
  }
  private readonly last: (Pole | null)[] = [null, null];

  /** Motorbikes and cars at the doors, a tea stall here and there. */
  private park(
    plans: Iterable<HousePlan>,
    town: TownIndex,
    collider: CollisionWorld,
    open: (x: number, z: number) => boolean,
    rand: () => number,
    file: (x: number, z: number) => { stalls: Stall[] },
  ) {
    const bikes = ['#1E2A55', '#141414', '#7A1C1C', '#2C2F33', '#D9D9D9', '#1F4E8C'];
    const cars = ['#E9E9E6', '#B7BBC0', '#7D1F22', '#2E3A4A', '#F1F1EE'];
    const pick = (list: readonly string[]) => list[Math.floor(rand() * list.length)]!;
    for (const plan of plans) {
      if (plan.kind === 'shed') continue;
      const w = plan.walls.find((c) => c.role === 'street');
      if (!w || coreDistance(w.ax, w.az) < 1) continue;
      const shop = plan.kind === 'shop';
      const luck = rand();
      const at = (along: number, out: number) =>
        [w.ax + w.tx * along + w.nx * out, w.az + w.tz * along + w.nz * out] as const;
      const free = (x: number, z: number, r: number) =>
        [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => open(x + a!, z + b!)) &&
        (town.road(x, z, 12)?.d ?? 99) > 1.6; // prettier-ignore
      const facing = Math.atan2(-w.nz, w.nx);
      if (luck < (shop ? 0.6 : 0.2)) {
        const n = shop ? 1 + Math.floor(rand() * 4) : 1;
        for (let k = 0; k < n; k++) {
          const [x, z] = at(w.len * 0.25 + k * 0.85, 1.35);
          if (k * 0.85 > w.len * 0.7 || !free(x, z, 0.7)) continue;
          this.parked.push({ kind: 'bike', x, z, yaw: facing + (rand() - 0.5) * 0.5, colour: pick(bikes) }); // prettier-ignore
        }
      } else if (luck < (shop ? 0.68 : 0.255)) {
        const [x, z] = at(w.len / 2, 1.5);
        if (w.len > 5 && free(x, z, 1.5)) {
          this.parked.push({ kind: rand() < 0.25 ? 'tempo' : 'car', x, z, yaw: Math.atan2(-w.tz, w.tx), colour: pick(cars) }); // prettier-ignore
          collider.addBox(x, z, 2, 0.8, Math.atan2(w.tz, w.tx), 0, 1.5);
        }
      } else if (luck > 0.965) {
        const [x, z] = at(w.len * 0.7, 1.6);
        if (!free(x, z, 1.2) || town.onRoad(x, z, 0.6)) continue;
        const s = { x, z, dx: w.nx, dz: w.nz };
        this.stalls.push(s);
        file(x, z).stalls.push(s);
        collider.addBox(x, z, 0.95, 0.5, Math.atan2(w.tz, w.tx), 0, 2);
      }
    }
  }

  /** Blocks near the visitor that are still to be built. */
  get pending() {
    return this.stream.pending;
  }

  set finish(f: (block: THREE.Object3D) => void) {
    this.stream.finish = f;
  }

  update(eye: THREE.Vector3, range: number, budget?: Budget) {
    // From high up a wire is thinner than a pixel, and would only be drawn too thick.
    this.wire.opacity = THREE.MathUtils.clamp(1.25 - eye.y / 110, 0, 1);
    this.wire.visible = this.wire.opacity > 0;
    return this.stream.update(eye, range, budget);
  }

  private make(key: string): THREE.Object3D | null {
    const here = this.at.get(key);
    if (!here) return null;
    const group = new THREE.Group();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    if (here.poles.length) {
      const poles = new THREE.InstancedMesh(this.pole, this.plain, here.poles.length);
      here.poles.forEach((p, i) =>
        poles.setMatrixAt(i, m.makeRotationY(p.yaw).setPosition(p.x, 0, p.z)),
      );
      const solid = bake([poles], 'poles along the lanes');
      poles.dispose();
      if (solid) group.add(solid);
      const pts: number[] = [];
      for (const { x, z, next } of here.poles) {
        if (!next) continue;
        const [dx, dz] = [next.x - x, next.z - z];
        const l = Math.hypot(dx, dz) || 1;
        for (const [o, y] of [
          [-0.85, 7.94],
          [0.3, 7.94],
          [0.85, 7.94],
          [-0.3, 8.84],
          [0.4, 8.84],
          [0, 6.3],
        ] as const) {
          // prettier-ignore
          const sag = 0.35 + l * 0.018 + (y < 7 ? 0.5 : 0);
          const at = (t: number) => pts.push(x + dx * t - (dz / l) * o, y - sag * 4 * t * (1 - t), z + dz * t + (dx / l) * o); // prettier-ignore
          for (let k = 0; k < 6; k++) {
            at(k / 6);
            at((k + 1) / 6);
          }
        }
      }
      if (pts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        const wires = new THREE.LineSegments(g, this.wire);
        wires.name = 'wires along the lanes';
        group.add(wires);
      }
    }
    if (here.medians.length || here.stalls.length) {
      const s = new Solid();
      const lines = new Solid();
      const bushes: THREE.Matrix4[] = [];
      const crowns: THREE.Matrix4[] = [];
      for (const d of here.medians) {
        const rand = mulberry32(d.n * 7919 + Math.round(d.x));
        const yaw = Math.atan2(-d.dz, d.dx);
        const w = Math.min(0.75, d.half * 0.7);
        // Worn lines: along the edges, and dashes between the lanes.
        for (const side of [-1, 1])
          for (const [off, on] of [
            [d.road - 0.55, d.n % 7 !== 3],
            [(d.road + w) / 2, d.n % 3 === 0],
          ] as const)
            if (on) lines.box(d.x - d.dz * side * off, 0.05, d.z + d.dx * side * off, 2.7, 0.006, 0.13, yaw, rand() < 0.4 ? '#A8A79F' : '#C4C2B8'); // prettier-ignore
        s.box(
          d.x,
          0,
          d.z,
          3.02,
          0.24 + (d.n % 2) * 0.004,
          w * 2,
          yaw,
          d.n % 2 ? '#D8D2C2' : '#2C2B29',
        );
        s.box(d.x, 0.2, d.z, 3.02, 0.06, w * 2 - 0.24, yaw, '#6A5B40');
        for (let k = 0; k < 2; k++) {
          const a = (k - 0.5) * 1.5 + (rand() - 0.5) * 0.6;
          const r = 0.42 + rand() * 0.24;
          q.setFromAxisAngle(up, rand() * 6);
          bushes.push(new THREE.Matrix4().compose(new THREE.Vector3(d.x + d.dx * a, 0.24 + r * 0.8, d.z + d.dz * a), q, new THREE.Vector3(r, r, r))); // prettier-ignore
        }
        if (d.n % 6 === 0) {
          const h = 3 + rand() * 1.6;
          s.post(d.x, 0.2, d.z, 0.07, h - 0.6, '#6B4F36');
          crowns.push(new THREE.Matrix4().compose(new THREE.Vector3(d.x, h, d.z), q, new THREE.Vector3(1.1, 1.15, 1.1))); // prettier-ignore
        }
      }
      here.stalls.forEach((t, i) => stall(s, t, i));
      if (!s.empty) group.add(s.mesh('median and stalls'));
      if (!lines.empty) group.add(lines.mesh('lane lines'));
      for (const [geo, list, name] of [
        [this.bush, bushes, 'median shrubs'],
        [this.crown, crowns, 'median trees'],
      ] as const) {
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(geo, this.leaves, list.length);
        const c = new THREE.Color();
        list.forEach((at, i) => {
          mesh.setMatrixAt(i, at);
          mesh.setColorAt(i, c.set(['#7F9F58', '#8AAA5C', '#6F8F4C'][i % 3]!));
        });
        mesh.name = name;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
    }
    return group.children.length ? group : null;
  }
}

/** A plank tea stall: counter, kettle on the stove, jars, a bench and a tarpaulin. */
function stall(s: Solid, { x, z, dx, dz }: Stall, i: number) {
  const yaw = Math.atan2(dx, dz); // local z towards the street
  const [cx, sx] = [Math.cos(yaw), Math.sin(yaw)];
  const at = (u: number, v: number) => [x + u * cx + v * sx, z - u * sx + v * cx] as const;
  const box = (
    u: number,
    y: number,
    v: number,
    a: number,
    b: number,
    c: number,
    colour: string,
  ) => {
    const [px, pz] = at(u, v);
    s.box(px, y, pz, a, b, c, yaw, colour);
  };
  box(0, 0, 0, 1.8, 0.8, 0.8, ['#3F7F8A', '#8A5A34', '#4F7F4A'][i % 3]!);
  box(0, 0.8, 0.05, 1.95, 0.06, 0.95, '#A98455');
  for (const [u, v] of [
    [-0.95, -0.45],
    [0.95, -0.45],
    [-0.95, 0.75],
    [0.95, 0.75],
  ] as const) {
    // prettier-ignore
    const [px, pz] = at(u, v);
    s.post(px, 0, pz, 0.03, v > 0 ? 2.05 : 2.35, '#7A6A4C');
  }
  const [tx, tz] = at(0, 0.15);
  s.box(tx, 2.16, tz, 2.3, 0.03, 1.55, yaw, ['#2D6CA2', '#C9B98F', '#B8432F'][i % 3]!, 0.24);
  const [kx, kz] = at(-0.5, 0.05);
  s.post(kx, 0.86, kz, 0.17, 0.12, '#33302C');
  s.post(kx, 0.98, kz, 0.13, 0.17, '#A9ADB0');
  for (let k = 0; k < 4; k++) {
    const [jx, jz] = at(0.05 + k * 0.23, 0.2);
    s.post(jx, 0.86, jz, 0.08, 0.2, ['#C98B2B', '#E5D3A2', '#8E4A2B', '#D9C9A2'][k]!);
  }
  box(0, 0, 1.25, 1.7, 0.42, 0.28, '#8A6A45');
}

/**
 * Hang the real names on the houses that stand where the map has the places: on the wall to
 * the street over the ground floor, or on the balcony rail in front of it.
 */
export function hangNames(
  boards: Nameboards,
  places: readonly PlaceRecord[],
  plans: Iterable<HousePlan>,
) {
  const cells = new Map<string, HousePlan[]>();
  for (const p of plans) {
    if (p.kind === 'shed' || p.landmark) continue;
    const w = p.walls[0];
    if (!w) continue;
    const k = `${Math.floor(w.ax / 30)},${Math.floor(w.az / 30)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(p);
  }
  const used = new Map<string, number>();
  let hung = 0;
  for (const place of places) {
    let best: { plan: HousePlan; wall: HousePlan['walls'][number]; d: number } | null = null;
    const [i, j] = [Math.floor(place.x / 30), Math.floor(place.z / 30)];
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const plan of cells.get(`${i + a},${j + b}`) ?? [])
          for (const wall of plan.walls) {
            if (wall.role !== 'street' || wall.len < 3.2) continue;
            const [mx, mz] = [wall.ax + (wall.tx * wall.len) / 2, wall.az + (wall.tz * wall.len) / 2]; // prettier-ignore
            const full = used.get(plan.id) ?? 0;
            const d = Math.hypot(mx - place.x, mz - place.z) + full * 9 + (plan.kind === 'shop' ? 0 : 4); // prettier-ignore
            if (d < 34 && full < 3 && (!best || d < best.d)) best = { plan, wall, d };
          }
    if (!best) continue;
    const { plan, wall: w } = best;
    const level = used.get(plan.id) ?? 0;
    used.set(plan.id, level + 1);
    const wide = Math.min(6.4, Math.max(2.6, w.len * 0.72));
    const tall = wide / 4;
    const floors = Math.max(1, plan.floors);
    // One over the other, floor by floor; above the roof edge on a single storey.
    const y = level + 1 < floors ? plan.storey * (level + 1) + 0.42 + tall / 2 : plan.h + 0.25 + tall * (0.5 + (level + 1 - floors) * 1.1); // prettier-ignore
    const out = w.balcony && level + 1 < floors ? 1.22 : 0.16;
    boards.hang(place.n, place.k, [w.ax + (w.tx * w.len) / 2 + w.nx * out, y, w.az + (w.tz * w.len) / 2 + w.nz * out], [w.nx, w.nz], wide); // prettier-ignore
    hung++;
  }
  return hung;
}
