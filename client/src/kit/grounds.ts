import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import { pointInPolygon } from '../world/collision';
import type { Parked } from '../world/parkedVehicles';
import type { Ring } from '../world/phase0';
import type { GroundKind, GroundRecord } from '../world/places';
import type { Spot } from '../world/streetLife';
import type { TownIndex } from '../world/townIndex';
import type { Nameboards } from './nameboards';
import { mulberry32 } from './random';
import { Solid } from './solid';

/**
 * The large plots of the city, from their mapped outlines: school yards behind painted walls
 * with a named gate and the flag, the hospital, the stadium with its pitch and stand, the
 * playgrounds, the bus park. What is inside is laid out the usual way, not surveyed. The
 * army's ground is a wall and nothing more.
 */

interface Look {
  wall: string;
  foot: string;
  high: number;
  gate: string;
}
const LOOKS: Partial<Record<GroundKind, Look>> = {
  school: { wall: '#E7D9AE', foot: '#9C4A33', high: 1.8, gate: '#2F5E9A' },
  hospital: { wall: '#E9ECEA', foot: '#4E8CA0', high: 1.8, gate: '#3F7F5A' },
  depot: { wall: '#C9C2B2', foot: '#8E867A', high: 2, gate: '#6A6D70' },
  stadium: { wall: '#D8D4C8', foot: '#3E6FA8', high: 2.3, gate: '#2F5E9A' },
  camp: { wall: '#B9B49E', foot: '#8F8B78', high: 2.4, gate: '#6A6D70' },
};
const BUSES = ['#E9E6DF', '#2C62A8', '#3F8F5A', '#C0392B', '#E3B23C'];

export interface Grounds {
  group: THREE.Group;
  vehicles: Parked[];
  people: Spot[];
}

export function buildGrounds(
  grounds: readonly GroundRecord[],
  town: TownIndex,
  collider: CollisionWorld,
  boards: Nameboards,
): Grounds {
  const group = new THREE.Group();
  group.name = 'grounds';
  const vehicles: Parked[] = [];
  const people: Spot[] = [];
  grounds.forEach((g, i) => {
    const rand = mulberry32(5150 + i * 97);
    const s = new Solid();
    const look = LOOKS[g.k];
    const gate = look && g.k !== 'camp' ? findGate(g.ring, town) : null;
    if (look) fence(s, g.ring, look, gate, town, collider);
    if (gate && look) {
      if (g.n) entrance(s, boards, gate, g.n, g.k, look, collider);
      if (g.k === 'school') yard(s, g.ring, gate, town, people, rand);
    }
    if (g.k === 'pitch' || g.k === 'stadium')
      pitch(s, g.ring, town, people, rand, g.k === 'stadium');
    if (g.k === 'buses') busPark(s, boards, g, collider, vehicles, people, rand);
    if (s.empty) return;
    const mesh = s.mesh(g.n ?? g.k);
    group.add(mesh);
  });
  return { group, vehicles, people };
}

interface Gate {
  /** Middle of the opening, unit vector along the wall, and the way out. */
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}
const GATE = 4.4;

/** Where the outline comes nearest to a road, on a side with room for a gate. */
function findGate(ring: Ring, town: TownIndex): Gate | null {
  let best: Gate | null = null;
  let score = Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az] = [ring[i]!, ring[i + 1]!];
    const [bx, bz] = [ring[(i + 2) % ring.length]!, ring[(i + 3) % ring.length]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < GATE + 1.6) continue;
    const [tx, tz] = [(bx - ax) / len, (bz - az) / len];
    for (let t = GATE / 2 + 0.6; t <= len - GATE / 2 - 0.6; t += 2) {
      const [x, z] = [ax + tx * t, az + tz * t];
      const road = town.road(x, z, 40);
      if (!road || town.building(x, z)) continue;
      const d = road.d - road.half;
      if (d < 0.4 || d >= score) continue;
      let [nx, nz] = [-tz, tx];
      if (pointInPolygon(ring, x + nx, z + nz)) [nx, nz] = [-nx, -nz];
      if ((road.x - x) * nx + (road.z - z) * nz < 0) continue; // the road is on the inside
      score = d;
      best = { x, z, tx, tz, nx, nz };
    }
  }
  return best;
}

function fence(
  s: Solid,
  ring: Ring,
  look: Look,
  gate: Gate | null,
  town: TownIndex,
  collider: CollisionWorld,
) {
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az] = [ring[i]!, ring[i + 1]!];
    const [bx, bz] = [ring[(i + 2) % ring.length]!, ring[(i + 3) % ring.length]!];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / (gate ? 3 : 8)));
    for (let k = 0; k < n; k++) {
      const at = (t: number) => [ax + (bx - ax) * t, az + (bz - az) * t] as const;
      const [p, q, m] = [at(k / n), at((k + 1) / n), at((k + 0.5) / n)];
      if (gate && Math.hypot(m[0] - gate.x, m[1] - gate.z) < GATE / 2 + 1.2) continue;
      if ([p, q, m].some(([x, z]) => town.onRoad(x, z, 0.1) || town.building(x, z))) continue;
      s.wall(p[0], p[1], q[0], q[1], 0, 0.6, 0.26, look.foot);
      s.wall(p[0], p[1], q[0], q[1], 0.6, look.high - 0.6, 0.18, look.wall);
      s.wall(p[0], p[1], q[0], q[1], look.high, 0.08, 0.28, '#B7B2A6');
      s.box(p[0], 0, p[1], 0.3, look.high + 0.16, 0.3, 0, look.wall);
      collider.addWall(p[0], p[1], q[0], q[1], 0, look.high);
    }
  }
}

function entrance(
  s: Solid,
  boards: Nameboards,
  g: Gate,
  name: string,
  kind: GroundKind,
  look: Look,
  collider: CollisionWorld,
) {
  const yaw = Math.atan2(-g.tz, g.tx);
  const big = kind === 'stadium' || kind === 'hospital' ? 1.35 : 1;
  const high = 3.9 * big;
  for (const side of [-1, 1]) {
    const [x, z] = [g.x + (g.tx * side * GATE) / 2, g.z + (g.tz * side * GATE) / 2];
    s.box(x, 0, z, 0.6 * big, high, 0.6 * big, yaw, look.wall);
    s.box(x, 0, z, 0.68 * big, 0.8, 0.68 * big, yaw, look.foot);
    s.box(x, high, z, 0.8 * big, 0.14, 0.8 * big, yaw, look.foot);
    collider.addCircle(x, z, 0.4 * big, 0, 3, 6);
    // Leaves of the gate, folded back inwards.
    const [px, pz] = [x - g.nx * 0.95, z - g.nz * 0.95];
    s.box(px, 0.12, pz, 0.05, 1.9, 1.8, yaw, look.gate);
  }
  const wide = GATE + 1.6 * big;
  s.box(g.x, high + 0.1, g.z, wide, (wide / 4) * 1.12, 0.22, yaw, look.foot);
  boards.hang(name, kind === 'hospital' ? 'health' : kind === 'school' ? 'school' : 'office', [g.x + g.nx * 0.13, high + 0.1 + wide * 0.14, g.z + g.nz * 0.13], [g.nx, g.nz], wide * 0.95); // prettier-ignore
}

/** Two red pennants with a blue edge, on a pole. */
function flag(s: Solid, x: number, z: number, high: number) {
  s.box(x, 0, z, 1.6, 0.35, 1.6, 0.4, '#C9C3B4');
  s.post(x, 0.35, z, 0.045, high, '#D6D6D2');
  const y = high + 0.3;
  const k = 1.25;
  for (const [grow, colour, out] of [
    [1.09, '#1F3B8A', 0],
    [1, '#C8142F', 0.012],
  ] as const)
    for (const face of [-1, 1]) {
      const at = (u: number, v: number): THREE.Vector3Tuple => [
        x + 0.05 + u * k * grow,
        y - 0.75 * k + (v + 0.75) * k * grow,
        z + 0.1 * Math.sin(u * 4) + face * out,
      ];
      s.tri(at(0, 0), at(0, -0.85), at(1, -0.72), colour);
      s.tri(at(0, -0.6), at(0, -1.5), at(1.05, -1.5), colour);
    }
}

function centre(ring: Ring) {
  let [x, z, a] = [0, 0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    const [ax, az] = [ring[i]!, ring[i + 1]!];
    const [bx, bz] = [ring[(i + 2) % ring.length]!, ring[(i + 3) % ring.length]!];
    const c = ax * bz - bx * az;
    a += c;
    x += (ax + bx) * c;
    z += (az + bz) * c;
  }
  return [x / (3 * a), z / (3 * a)] as const;
}

function yard(
  s: Solid,
  ring: Ring,
  gate: Gate,
  town: TownIndex,
  people: Spot[],
  rand: () => number,
) {
  const [cx, cz] = centre(ring);
  // The flag stands on the way in, where there is room.
  for (const t of [0.35, 0.5, 0.25, 0.7]) {
    const [x, z] = [gate.x + (cx - gate.x) * t, gate.z + (cz - gate.z) * t];
    if (town.building(x, z) || town.onRoad(x, z, 2) || !pointInPolygon(ring, x, z)) continue;
    flag(s, x, z, 7);
    break;
  }
  for (let k = 0; k < 26; k++) {
    const a = rand() * 6.3;
    const r = Math.sqrt(rand()) * 24;
    const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
    if (!pointInPolygon(ring, x, z) || town.building(x, z)) continue;
    const turn = rand() * 6.3;
    people.push({ x, z, dx: Math.cos(turn), dz: Math.sin(turn), reach: rand() < 0.5 ? 3 : 0 });
  }
}

/** The longest side of the outline, and how large a field fits along it. */
function field(ring: Ring) {
  let [tx, tz, longest] = [1, 0, 0];
  for (let i = 0; i < ring.length; i += 2) {
    const dx = ring[(i + 2) % ring.length]! - ring[i]!;
    const dz = ring[(i + 3) % ring.length]! - ring[i + 1]!;
    const l = Math.hypot(dx, dz);
    if (l > longest) [tx, tz, longest] = [dx / l, dz / l, l];
  }
  const [cx, cz] = centre(ring);
  let half = [60, 40];
  for (let k = 0; k < 14; k++) {
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + tx * half[0]! * a! - tz * half[1]! * b!, cz + tz * half[0]! * a! + tx * half[1]! * b!]); // prettier-ignore
    if (corners.every(([x, z]) => pointInPolygon(ring, x!, z!))) break;
    half = half.map((h) => h * 0.88);
  }
  return { cx, cz, tx, tz, long: half[0]!, wide: half[1]! };
}

function pitch(
  s: Solid,
  ring: Ring,
  town: TownIndex,
  people: Spot[],
  rand: () => number,
  stadium: boolean,
) {
  const f = field(ring);
  if (f.long < 14) return;
  // Mown grass from wall to wall.
  if (stadium) {
    const line: THREE.Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2) line.push(new THREE.Vector2(ring[i]!, ring[i + 1]!));
    for (const t of THREE.ShapeUtils.triangulateShape(line, [])) {
      const [a, b, c] = t.map((i): THREE.Vector3Tuple => [line[i]!.x, 0.05, line[i]!.y]);
      const up = (b![0] - a![0]) * (c![2] - a![2]) - (b![2] - a![2]) * (c![0] - a![0]) < 0;
      s.tri(a!, up ? b! : c!, up ? c! : b!, '#5D7840');
    }
  }
  const at = (u: number, v: number) =>
    [f.cx + f.tx * u - f.tz * v, f.cz + f.tz * u + f.tx * v] as const;
  const yaw = Math.atan2(-f.tz, f.tx);
  const [l, w] = [f.long * 0.9, Math.min(f.wide * (stadium ? 0.7 : 0.9), f.long * 0.62)];
  // Mown in bands, light and dark.
  if (stadium)
    for (let k = 0; k < 10; k += 2) {
      const [x, z] = at(-l + ((k + 0.5) * l) / 5, 0);
      s.box(x, 0.052, z, l / 5, 0.002, w * 2, yaw, '#6A8648');
    }
  const line = (u0: number, v0: number, u1: number, v1: number) => {
    const [a, b] = [at(u0, v0), at(u1, v1)];
    s.wall(
      a[0],
      a[1],
      b[0],
      b[1],
      stadium ? 0.06 : 0.012,
      0.012,
      0.12,
      stadium ? '#E9E7DC' : '#C9C3AC',
    );
  };
  line(-l, -w, l, -w);
  line(-l, w, l, w);
  line(0, -w, 0, w);
  for (const e of [-1, 1]) {
    line(e * l, -w, e * l, w);
    const box = Math.min(w * 0.6, 16);
    line(e * l, -box, e * (l - box * 0.7), -box);
    line(e * l, box, e * (l - box * 0.7), box);
    line(e * (l - box * 0.7), -box, e * (l - box * 0.7), box);
    for (const v of [-2.6, 2.6]) {
      const [x, z] = at(e * l, v);
      s.post(x, 0, z, 0.06, 2.3, '#ECEAE2');
    }
    const [x, z] = at(e * l, 0);
    s.box(x, 2.3, z, 0.1, 0.1, 5.3, yaw, '#ECEAE2');
  }
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * 6.2832;
    const r = Math.min(9, w * 0.35);
    line(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a + 0.32) * r, Math.sin(a + 0.32) * r);
  }
  // A game going on, and a few who watch.
  for (let k = 0; k < (stadium ? 18 : 12); k++) {
    const [x, z] = at((rand() - 0.5) * l * 1.5, (rand() - 0.5) * w * 1.6);
    const turn = rand() * 6.3;
    if (!town.building(x, z))
      people.push({ x, z, dx: Math.cos(turn), dz: Math.sin(turn), reach: 4 + rand() * 6 });
  }
  if (!stadium) return;
  // The covered stand along one side: concrete steps under a tin roof on steel posts.
  const side = town.road(...at(0, f.wide), 90) ? 1 : -1;
  const base = Math.min(f.wide - 8, w + 7);
  for (let k = 0; k < 7; k++) {
    const [x, z] = at(0, side * (base + k * 0.95));
    s.box(x, 0, z, 46, 0.45 * (k + 1), 0.95, yaw, k % 2 ? '#B9B4A8' : '#A9A498');
    for (let u = -21; k % 2 && u < 22; u += 1.6)
      if (rand() < 0.28) {
        const [px, pz] = at(u, side * (base + k * 0.95));
        s.box(px, 0.45 * (k + 1), pz, 0.45, 0.42, 0.4, yaw, ['#2C62A8', '#C0392B', '#E3B23C'][k % 3]!); // prettier-ignore
      }
  }
  for (let u = -22; u <= 22; u += 7.3)
    for (const [v, high] of [
      [base + 0.2, 6.4],
      [base + 6.6, 7.4],
    ] as const) {
      // prettier-ignore
      const [x, z] = at(u, side * v);
      s.post(x, 0, z, 0.11, high, '#6F7F8F');
    }
  const [x, z] = at(0, side * (base + 3.2));
  s.box(x, 6.85, z, 48, 0.09, 9.2, yaw, '#2F6DB0', -side * 0.15);
}

function busPark(
  s: Solid,
  boards: Nameboards,
  g: GroundRecord,
  collider: CollisionWorld,
  vehicles: Parked[],
  people: Spot[],
  rand: () => number,
) {
  const f = field(g.ring);
  const at = (u: number, v: number) =>
    [f.cx + f.tx * u - f.tz * v, f.cz + f.tz * u + f.tx * v] as const;
  const yaw = Math.atan2(-f.tz, f.tx);
  // Buses side by side, noses to the lane down the middle.
  for (let u = -f.long + 5; u < f.long - 4; u += 4.1)
    for (const e of [-1, 1]) {
      if (rand() < 0.3) continue;
      const [x, z] = at(u, e * (f.wide - 6.5));
      vehicles.push({ kind: 'bus', x, z, yaw: yaw + (e > 0 ? Math.PI / 2 : -Math.PI / 2), colour: BUSES[Math.floor(rand() * BUSES.length)]! }); // prettier-ignore
      collider.addBox(x, z, 1.3, 5, -yaw, 0, 3.2);
    }
  // Ticket counters under a long tin roof.
  const [x, z] = at(0, 0);
  const long = Math.min(30, f.long * 1.1);
  s.box(x, 0, z, long, 0.18, 6, yaw, '#B9B4A8');
  for (let u = -long / 2 + 1; u <= long / 2; u += long / 6)
    for (const v of [-2.6, 2.6]) {
      const [px, pz] = at(u, v);
      s.post(px, 0.18, pz, 0.08, 3.4, '#6F7F8F');
    }
  s.box(x, 3.5, z, long + 1.5, 0.08, 7.4, yaw, '#2F6DB0');
  s.box(x, 0.18, z, long * 0.6, 2.7, 2.4, yaw, '#E2C88A');
  collider.addBox(x, z, long * 0.3, 1.2, -yaw, 0, 3);
  const [nx, nz] = [-f.tz, f.tx];
  for (const e of [-1, 1])
    boards.hang(g.n ?? 'Bus Park', 'office', [x + nx * e * 3.8, 4.35, z + nz * e * 3.8], [nx * e, nz * e], 6); // prettier-ignore
  for (let k = 0; k < 40; k++) {
    const [px, pz] = at((rand() - 0.5) * long * 1.3, (rand() < 0.5 ? -1 : 1) * (1.8 + rand() * 5));
    const turn = rand() * 6.3;
    people.push({ x: px, z: pz, dx: Math.cos(turn), dz: Math.sin(turn), reach: rand() < 0.4 ? 5 : 0 }); // prettier-ignore
  }
}
