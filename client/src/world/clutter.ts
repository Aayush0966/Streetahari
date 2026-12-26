import * as THREE from 'three';
import { asset, unpacked } from '../kit/asset';
import { mulberry32 } from '../kit/random';
import { BlockStream, type Budget } from './blockStream';
import { cityDistance } from './cityBounds';
import type { CollisionWorld } from './collision';
import type { RoadRecord } from './phase0';
import type { TownIndex } from './townIndex';
import { run, type Steps } from './steps';

/**
 * What stands about along the streets: plastic chairs, gas cylinders, rice sacks, crates, water
 * jars, fruit on a sloping tray, tyres, bricks and sand of the next storey, and the weeds and
 * litter of every verge. Modelled in Blender (pipeline/blender/props.py) and put, by chance
 * but always the same way, where there is room between the traffic and the walls. All things
 * of a block of town are one mesh, built when the visitor comes near.
 */

const BLOCK = 48;

interface Models {
  parts: Record<string, readonly [number, number, number, number]>;
  position: Int16Array;
  normal: Int8Array;
  colour: Uint8Array;
  index: Uint16Array;
}

/** props.bin as props.py writes it. */
export function readProps(file: ArrayBuffer): Models {
  const from = 4 + new DataView(file).getUint32(0, true);
  const parts = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, from - 4))) as Models['parts']; // prettier-ignore
  const n = Object.values(parts).reduce((sum, p) => sum + p[1], 0);
  return {
    parts,
    position: new Int16Array(file, from, n * 4),
    normal: new Int8Array(file, from + n * 8, n * 4),
    colour: new Uint8Array(file, from + n * 12, n * 4),
    index: new Uint16Array(file, from + n * 16),
  };
}

export async function loadProps(signal?: AbortSignal): Promise<Models | null> {
  try {
    const res = await fetch(asset('/models/props.bin'), { signal });
    if (!res.ok) throw new Error(`props.bin: ${res.status}`);
    return readProps(await unpacked(res));
  } catch (e) {
    if (!signal?.aborted) console.warn('Nothing stands about in the streets.', e);
    return null;
  }
}

interface Kind {
  /** How often, against the others. */
  share: number;
  /** Radius (m) to keep clear, and to bump into; soft things have no `solid`. */
  room: number;
  solid?: number;
  tints?: readonly string[];
  /** How many stand in a row. */
  row?: number;
}

const PLASTIC = ['#E8E6E0', '#C23B2E', '#2F5F9E', '#3E8A56', '#8A5A3C', '#E8E6E0'];
/** Against a wall, in front of shops and houses. */
const GOODS: Record<string, Kind> = {
  chair: { share: 5, room: 0.35, tints: PLASTIC, row: 3 },
  stool: { share: 3, room: 0.3, tints: PLASTIC, row: 3 },
  cylinder: { share: 3, room: 0.45, solid: 0.35 },
  sacks: { share: 3, room: 0.95, solid: 0.6 },
  crates: { share: 4, room: 0.65, solid: 0.45 },
  cartons: { share: 3, room: 0.65, solid: 0.45 },
  jars: { share: 3, room: 0.55, solid: 0.35 },
  drum: { share: 3, room: 0.6, solid: 0.35 },
  tyres: { share: 1.5, room: 0.6, solid: 0.4 },
  fruit: { share: 2.5, room: 1.05, solid: 0.7 },
  board: { share: 2, room: 0.4, tints: ['#FFFFFF', '#FFF2C4', '#C4DCFF'] },
};
/** Left by builders, a little way from the wall. */
const BUILDERS: Record<string, Kind> = {
  bricks: { share: 3, room: 1, solid: 0.6 },
  sand: { share: 2, room: 1.4, solid: 0.9 },
  gravel: { share: 2, room: 1.4, solid: 0.9 },
};

interface Placed {
  kind: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  size: number;
  tint?: string;
}

interface Site {
  /** Highways and lanes. */
  roads: readonly RoadRecord[];
  town: TownIndex;
  collider: CollisionWorld;
  inTraffic: ((x: number, z: number) => boolean) | null;
  /** Vehicles, stalls and whatever else is already there. */
  taken: readonly { x: number; z: number }[];
  /** Footways and other paving, by height. */
  floor: (x: number, z: number) => number;
}

function draw(kinds: Record<string, Kind>, roll: number): [string, Kind] {
  const list = Object.entries(kinds);
  let left = roll * list.reduce((sum, [, k]) => sum + k.share, 0);
  for (const e of list) if ((left -= e[1].share) < 0) return e;
  return list[0]!;
}

/** Decides what stands where; the same every time. */
export const strew = (site: Site) => run(strewSteps(site));

export function* strewSteps(site: Site): Steps<Placed[]> {
  const { roads, town, collider, inTraffic, taken, floor } = site;
  const out: Placed[] = [];
  const cells = new Map<string, { x: number; z: number; r: number }[]>();
  const near = (x: number, z: number, r: number) => {
    const [i, j] = [Math.floor(x / 4), Math.floor(z / 4)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const o of cells.get(`${a},${b}`) ?? [])
          if (Math.hypot(o.x - x, o.z - z) < o.r + r) return true;
    return false;
  };
  const note = (x: number, z: number, r: number) => {
    const k = `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push({ x, z, r });
  };
  for (const t of taken) note(t.x, t.z, 1.1);
  const clear = (x: number, z: number, r: number, road: number) =>
    !near(x, z, r) &&
    !town.onRoad(x, z, road) &&
    [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => !town.building(x + a!, z + b!) && !collider.insideSolid(x + a!, z + b!) && !inTraffic?.(x + a!, z + b!)); // prettier-ignore
  const put = (
    kind: string,
    k: Kind | null,
    x: number,
    z: number,
    yaw: number,
    rand: () => number,
    soft = 0,
  ) => {
    // prettier-ignore
    const y = floor(x, z);
    const tint = k?.tints?.[Math.floor(rand() * k.tints.length)];
    out.push({ kind, x, y, z, yaw, size: soft ? soft * (0.7 + rand() * 0.6) : 1, ...(tint ? { tint } : {}) }); // prettier-ignore
    if (!k) return;
    note(x, z, k.room);
    if (k.solid) collider.addCircle(x, z, k.solid, 0, 1, 6);
  };
  for (const r of roads) {
    yield;
    const busy = r.w >= 10 ? 1 : r.w >= 6 ? 0.6 : 0.36;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const [ax, az, bx, bz] = r.pts.slice(i, i + 4) as [number, number, number, number];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 2) continue;
      const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
      const rand = mulberry32((Math.round(ax * 9) * 73856093) ^ (Math.round(az * 9) * 19349663));
      for (let s = 1 + rand() * 2; s < len; s += 2.6 + rand() * 1.6)
        for (const side of [-1, 1]) {
          const [nx, nz] = [-dz * side, dx * side]; // away from the road
          const at = (o: number, along = 0) =>
            [ax + dx * (s + along) + nx * o, az + dz * (s + along) + nz * o] as const;
          const edge = r.w / 2;
          const [ex, ez] = at(edge + 0.8);
          if (cityDistance(ex, ez) > 1.02) continue;
          // How far to the first wall.
          let wall = 0;
          for (let o = edge + 0.4; o < edge + 13 && !wall; o += 0.4)
            if (town.building(...at(o))) wall = o;
          const roll = rand();
          if (wall && roll < 0.72 * busy) {
            const [kind, k] = draw(GOODS, rand());
            const o = wall - k.room - 0.3 - rand() * 0.25;
            const back = Math.atan2(-nx, -nz); // its face (-z in Blender's -y) to the street
            const row = k.row ? 1 + Math.floor(rand() * k.row) : 1;
            for (let n = 0; n < row; n++) {
              const [x, z] = at(o - rand() * 0.2, n * 0.72);
              if (clear(x, z, k.room * (row > 1 ? 0.8 : 1), 0.25)) put(kind, k, x, z, back + (rand() - 0.5) * (row > 1 ? 0.9 : 0.25), rand); // prettier-ignore
            }
          } else if (wall - edge > 3.4 && roll > 0.975) {
            const [kind, k] = draw(BUILDERS, rand());
            const [x, z] = at(wall - k.room - 0.5);
            if (clear(x, z, k.room, 0.3)) put(kind, k, x, z, rand() * 6, rand);
          }
          // The verge: dust, scraps, and weeds where no one treads.
          const bare = busy > 0.9 ? 0.3 : 0.55;
          for (let n = 0; n < 3; n++) {
            const foot = wall && rand() < 0.45;
            const [x, z] = at(foot ? wall - 0.12 - rand() * 0.15 : edge + rand() * (wall ? Math.min(3, wall - edge) : 3.5), (rand() - 0.5) * 3); // prettier-ignore
            const what = rand();
            const grows = what < bare;
            if (!grows && what > bare + 0.12) continue;
            if (town.onRoad(x, z, grows ? 0.05 : -0.5) || town.building(x, z) || collider.insideSolid(x, z)) continue; // prettier-ignore
            const y = floor(x, z);
            if (grows && y > 0.03 && !foot) continue; // not out of the paving
            put(grows ? (rand() < 0.72 ? 'grass' : 'weeds') : 'litter', null, x, z, rand() * 6, rand, grows ? 0.9 : 0.8); // prettier-ignore
          }
        }
    }
  }
  return out;
}

/** The highest level paving at any spot of the surveyed middle, from the meshes themselves. */
export function floorOf(meshes: readonly THREE.Mesh[]): (x: number, z: number) => number {
  const [x0, z0, step, nx, nz] = [-260, -245, 0.5, 1300, 1180];
  const top = new Float32Array(nx * nz);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const p = m.geometry.getAttribute('position');
    const ix = m.geometry.index;
    const n = ix?.count ?? p.count;
    for (let i = 0; i < n; i += 3) {
      [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k).applyMatrix4(m.matrixWorld)); // prettier-ignore
      const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
      const y = Math.max(a.y, b.y, c.y);
      if (Math.abs(area) < 1e-5 || y > 0.6 || y - Math.min(a.y, b.y, c.y) > 0.12) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(a.x, b.x, c.x) - x0) / step - 0.2));
      const i1 = Math.min(nx - 1, Math.floor((Math.max(a.x, b.x, c.x) - x0) / step + 0.2));
      const j0 = Math.max(0, Math.ceil((Math.min(a.z, b.z, c.z) - z0) / step - 0.2));
      const j1 = Math.min(nz - 1, Math.floor((Math.max(a.z, b.z, c.z) - z0) / step + 0.2));
      for (let j = j0; j <= j1; j++)
        for (let k = i0; k <= i1; k++) {
          const [x, z] = [x0 + k * step, z0 + j * step];
          const u = ((b.x - x) * (c.z - z) - (c.x - x) * (b.z - z)) / area;
          const v = ((c.x - x) * (a.z - z) - (a.x - x) * (c.z - z)) / area;
          if (u < -0.02 || v < -0.02 || u + v > 1.02) continue;
          top[j * nx + k] = Math.max(top[j * nx + k]!, y);
        }
    }
  }
  return (x, z) => {
    const [i, j] = [Math.round((x - x0) / step), Math.round((z - z0) / step)];
    return i < 0 || j < 0 || i >= nx || j >= nz ? 0 : top[j * nx + i]!;
  };
}

/** sRGB bytes to linear light, 16 bits. */
const LINEAR = Uint16Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 65535);
});

export class Clutter {
  readonly group: THREE.Group;
  private readonly stream: BlockStream;
  private readonly at = new Map<string, Placed[]>();
  private readonly look = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  constructor(
    private readonly models: Models,
    placed: readonly Placed[],
  ) {
    this.stream = new BlockStream('street things', BLOCK, (i, j) => this.make(BlockStream.key(i, j))); // prettier-ignore
    this.group = this.stream.group;
    // Blades of grass are single leaves: the same light on both faces.
    this.look.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      );
    };
    this.look.customProgramCacheKey = () => 'street-things';
    for (const p of placed) {
      if (!models.parts[p.kind]) continue;
      const k = this.stream.touch(p.x, p.z);
      (this.at.get(k) ?? this.at.set(k, []).get(k)!).push(p);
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
    return this.stream.update(eye, range, budget);
  }

  private make(key: string): THREE.Object3D | null {
    const here = this.at.get(key);
    if (!here) return null;
    const { parts, position, normal, colour, index } = this.models;
    let [nv, ni] = [0, 0];
    for (const { kind } of here) {
      nv += parts[kind]![1];
      ni += parts[kind]![3];
    }
    const pos = new Float32Array(nv * 3);
    const nrm = new Int8Array(nv * 4);
    const col = new Uint16Array(nv * 4);
    const idx = new Uint32Array(ni);
    const tint = new THREE.Color();
    let [v, t] = [0, 0];
    for (const p of here) {
      const [v0, vn, i0, n] = parts[p.kind]!;
      const [c, s, k] = [Math.cos(p.yaw), Math.sin(p.yaw), p.size / 4096];
      tint.set(p.tint ?? '#ffffff');
      for (let i = 0; i < n; i++) idx[t++] = index[i0 + i]! + v;
      for (let i = v0; i < v0 + vn; i++, v++) {
        const [x, y, z] = [position[i * 4]! * k, position[i * 4 + 1]! * k, position[i * 4 + 2]! * k]; // prettier-ignore
        pos[v * 3] = p.x + x * c + z * s;
        pos[v * 3 + 1] = p.y + y;
        pos[v * 3 + 2] = p.z - x * s + z * c;
        const [a, b] = [normal[i * 4]!, normal[i * 4 + 2]!];
        nrm[v * 4] = a * c + b * s;
        nrm[v * 4 + 1] = normal[i * 4 + 1]!;
        nrm[v * 4 + 2] = -a * s + b * c;
        col[v * 4] = LINEAR[colour[i * 4]!]! * tint.r;
        col[v * 4 + 1] = LINEAR[colour[i * 4 + 1]!]! * tint.g;
        col[v * 4 + 2] = LINEAR[colour[i * 4 + 2]!]! * tint.b;
        col[v * 4 + 3] = 65535;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(g, this.look);
    mesh.name = 'things on the street';
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  dispose() {
    this.stream.clear();
    this.look.dispose();
  }
}
