import * as THREE from 'three';
import type { TreeSpot } from '../kit/trees';
import { mulberry32 } from '../kit/random';
import { waterMaterial } from './areas';
import { cityDistance } from './cityBounds';
import { splitMesh } from '../kit/split';
import { ribbonMesh } from './laneRoads';
import type { StreamRecord } from './places';
import type { TownIndex } from './townIndex';

/**
 * Tengra Khola and the irrigation canals and ditches: water between low earth banks with
 * tall grass, passing under every road through a culvert with whitewashed parapets.
 */

const STEP = 4;
const LEVEL = 0.035;

interface Row {
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Metres from the start. */
  at: number;
  /** Under a road or a house. */
  covered: boolean;
}

/** The line in steps of a few metres, softened, with what covers it. */
function rows(s: StreamRecord, town: TownIndex): Row[] {
  const line: [number, number][] = [];
  for (let i = 0; i + 3 < s.pts.length; i += 2) {
    const [ax, az, bx, bz] = s.pts.slice(i, i + 4) as [number, number, number, number];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / STEP));
    for (let k = 0; k < n; k++) line.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  line.push([s.pts.at(-2)!, s.pts.at(-1)!]);
  const soft = line.map((p, i) => {
    const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
    return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] as const;
  });
  let at = 0;
  return soft.map(([x, z], i) => {
    const a = soft[Math.max(0, i - 1)]!;
    const b = soft[Math.min(soft.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    if (i) at += Math.hypot(x - soft[i - 1]![0], z - soft[i - 1]![1]);
    return {
      x,
      z,
      dx: (b[0] - a[0]) / l,
      dz: (b[1] - a[1]) / l,
      at,
      covered: town.onRoad(x, z, 0.4) || !!town.building(x, z),
    };
  });
}

export interface Streams {
  group: THREE.Group;
  /** Trees along the banks. */
  trees: TreeSpot[];
  /** Middle points of the open water, for the sound of it. */
  heard: { x: number; z: number; w: number }[];
}

export function buildStreams(
  streams: readonly StreamRecord[],
  town: TownIndex,
  windTime: THREE.IUniform<number>,
): Streams {
  const group = new THREE.Group();
  group.name = 'streams';
  const rand = mulberry32(818);
  const water = {
    pos: [] as number[],
    run: [] as number[],
    flow: [] as number[],
    index: [] as number[],
  };
  const bank = { pos: [] as number[], col: [] as number[], index: [] as number[] };
  const walls = { pos: [] as number[], col: [] as number[], index: [] as number[] };
  const grass: number[] = [];
  const blades: number[] = [];
  const trees: TreeSpot[] = [];
  const heard: Streams['heard'] = [];
  const c = new THREE.Color();
  const soil = new THREE.Color('#7A6A4C');
  const damp = new THREE.Color('#4E4633');
  const green = new THREE.Color('#5F7838');
  for (const s of streams) {
    const big = s.w > 3;
    const half = s.w / 2;
    // From the outside in: foot of the bank, its crest, the water's edge, under the water.
    const shape = big
      ? ([[half + 3.2, 0, green], [half + 1.5, 0.55, green], [half + 0.8, 0.5, soil], [half, 0.03, damp], [half - 0.7, 0.02, damp]] as const) // prettier-ignore
      : ([[half + 1, 0, green], [half + 0.45, 0.22, green], [half + 0.2, 0.2, soil], [half, 0.03, damp], [half - 0.25, 0.02, damp]] as const); // prettier-ignore
    const line = rows(s, town);
    let before = false;
    line.forEach((r, i) => {
      const open = !r.covered && cityDistance(r.x, r.z) < 1.4;
      const last = line[i - 1];
      if (open) {
        const link = before && !!last;
        const [nx, nz] = [-r.dz, r.dx];
        const wob = 0.25 * Math.sin(r.at * 0.21) * (big ? 1 : 0.3);
        for (let k = 0; k < 3; k++) {
          const off = (k - 1) * half + wob;
          water.pos.push(r.x + nx * off, LEVEL, r.z + nz * off);
          water.run.push((k - 1) * 0.97, off, r.at);
          water.flow.push(r.dx, r.dz);
          const q = water.pos.length / 3 - 1;
          if (link && k) water.index.push(q - 4, q - 3, q - 1, q - 3, q, q - 1);
        }
        for (const side of [-1, 1]) {
          shape.forEach(([off, y, tint], k) => {
            const lump = k < 3 ? 1 + 0.35 * Math.sin(r.at * 0.37 + side * 2 + k) : 1;
            const o = side * off + wob;
            bank.pos.push(r.x + nx * o, y * lump, r.z + nz * o);
            c.copy(tint)
              .multiplyScalar(0.85 + rand() * 0.25)
              .toArray(bank.col, bank.col.length);
            const q = bank.pos.length / 3 - 1;
            const back = shape.length * 2;
            if (link && k)
              if (side > 0) bank.index.push(q - back - 1, q - 1, q - back, q - back, q - 1, q);
              else bank.index.push(q - back - 1, q - back, q - 1, q - back, q, q - 1);
          });
          if (big && rand() < 0.16)
            trees.push({ x: r.x + nx * side * (half + 4.2), z: r.z + nz * side * (half + 4.2), h: 4 + rand() * 6, r: 1.6 + rand() * 1.8 }); // prettier-ignore
          const tufts = big ? 7 : 2;
          for (let k = 0; k < tufts; k++) {
            const o = side * (half + 0.3 + rand() * (big ? 2.4 : 0.8)) + wob;
            const a = (rand() - 0.5) * STEP;
            tuft(grass, blades, r.x + nx * o + r.dx * a, r.z + nz * o + r.dz * a, big ? 0.7 + rand() * 0.9 : 0.35 + rand() * 0.4, rand, big && rand() < 0.3); // prettier-ignore
          }
        }
        if (big && i % 12 === 0) heard.push({ x: r.x, z: r.z, w: s.w });
      }
      // Culvert: a parapet on either side of the road the stream goes under.
      if (last && open !== before && town.onRoad(open ? last.x : r.x, open ? last.z : r.z, 0.4)) {
        const edge = open ? r : last;
        const road = town.road(edge.x, edge.z, 24);
        if (road) parapet(walls, edge, road, half + 1.6, big ? 0.85 : 0.5);
      }
      before = open;
    });
  }
  const add = (
    part: { pos: number[]; index: number[] },
    more: Record<string, [number[], number]>,
    material: THREE.Material,
    name: string,
  ) => {
    if (!part.index.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
    for (const [k, [list, n]] of Object.entries(more))
      g.setAttribute(k, new THREE.Float32BufferAttribute(list, n));
    g.setIndex(part.index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  };
  const paint = () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const river = waterMaterial(windTime, true);
  river.color.set('#5E7567');
  const wet = add(water, { aRun: [water.run, 3], aFlow: [water.flow, 2] }, river, 'stream water');
  if (wet) {
    wet.renderOrder = 2;
    group.add(splitMesh(wet, 420));
  }
  const earth = paint();
  earth.polygonOffset = true;
  earth.polygonOffsetFactor = 0;
  earth.polygonOffsetUnits = -3;
  const banks = add(bank, { color: [bank.col, 3] }, earth, 'stream banks');
  if (banks) group.add(splitMesh(banks, 300));
  const stone = add(walls, { color: [walls.col, 3] }, paint(), 'culvert parapets');
  if (stone) {
    stone.castShadow = true;
    group.add(stone);
  }
  if (grass.length) group.add(splitMesh(ribbonMesh(grass, blades, 'bank grass'), 110, 130));
  return { group, trees, heard };
}

/** Three or four blades leaning out of one spot; kans grass carries a white plume. */
function tuft(
  pos: number[],
  col: number[],
  x: number,
  z: number,
  high: number,
  rand: () => number,
  plume: boolean,
) {
  const g = 0.8 + rand() * 0.4;
  for (let k = 0; k < 3; k++) {
    const a = rand() * 6.3;
    const [ux, uz] = [Math.cos(a), Math.sin(a)];
    const lean = high * (0.2 + rand() * 0.35);
    const w = 0.035 + high * 0.03;
    pos.push(x - uz * w, 0.02, z + ux * w, x + uz * w, 0.02, z - ux * w);
    pos.push(x + ux * lean, high, z + uz * lean);
    col.push(0.09 * g, 0.15 * g, 0.03 * g, 0.09 * g, 0.15 * g, 0.03 * g);
    if (plume) col.push(0.78, 0.74, 0.62);
    else col.push(0.27 * g, 0.36 * g, 0.11 * g);
  }
}

/** A low whitewashed wall along the edge of the road, over the stream. */
function parapet(
  out: { pos: number[]; col: number[]; index: number[] },
  at: { x: number; z: number },
  road: { x: number; z: number; dx: number; dz: number; half: number },
  reach: number,
  high: number,
) {
  const side = Math.sign((at.x - road.x) * -road.dz + (at.z - road.z) * road.dx) || 1;
  const [nx, nz] = [-road.dz * side, road.dx * side];
  const off = road.half + 0.35;
  const cx = road.x + nx * off;
  const cz = road.z + nz * off;
  const box = new THREE.BoxGeometry(reach * 2, high, 0.24);
  const p = box.getAttribute('position');
  const base = out.pos.length / 3;
  for (let i = 0; i < p.count; i++) {
    const [u, y, v] = [p.getX(i), p.getY(i) + high / 2, p.getZ(i)];
    out.pos.push(cx + road.dx * u + nx * v, y, cz + road.dz * u + nz * v);
    const shade = y > high * 0.6 ? 0.72 : 0.5;
    out.col.push(shade, shade * 0.97, shade * 0.88);
  }
  for (let i = 0; i < box.index!.count; i++) out.index.push(base + box.index!.getX(i));
  box.dispose();
}
