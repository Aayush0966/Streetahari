import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import * as K from '../kit/streetKit';
import { pointInPolygon } from './collision';
import type { BuildingRecord, RoadRecord } from './phase0';

/**
 * Street clutter and life around Itahari Chowk, laid out along the two highways the way
 * the owner's reference captures show them: a fenced median with hoardings, bushes and
 * small trees, chevron blocks at the median ends, zebra crossings on all four approaches,
 * neat rows of round-topped trees on the pavements, concrete poles with sagging wires,
 * motorbikes parked in rows along the shopfronts, tempos, buses and microbuses in the
 * lanes, and people on the pavements and crossings.
 *
 * Everything repeated is an InstancedMesh (one draw call per model), and placement is
 * deterministic (seeded) so the street looks the same on every load.
 */

const HIGHWAYS = new Set(['trunk', 'primary']);
const STEP = 3; // metres between samples along a highway
const MAX_R = 380; // clutter radius around the chowk
const JUNCTION_R = 31; // keep the open junction clear
const ZEBRA_R = 36; // zebra crossings this far out on each approach

interface Sample {
  x: number;
  z: number;
  dx: number; // unit direction along the road
  dz: number;
  half: number; // half the paved width, from the median axis to the kerb
  median: number; // half width of the median strip (0 = painted only)
  way: number;
  r: number; // distance from the chowk centre
}

/** Highway axis samples; parallel carriageways mapped as two ways are merged to one axis. */
export function highwaySamples(roads: RoadRecord[], cx: number, cz: number): Sample[] {
  const raw: Sample[] = [];
  roads.forEach((road, way) => {
    if (!HIGHWAYS.has(road.cls)) return;
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i]!;
      const az = p[i + 1]!;
      const len = Math.hypot(p[i + 2]! - ax, p[i + 3]! - az);
      if (len < 0.1) continue;
      const dx = (p[i + 2]! - ax) / len;
      const dz = (p[i + 3]! - az) / len;
      for (let t = 0; t < len; t += STEP) {
        const x = ax + dx * t;
        const z = az + dz * t;
        const r = Math.hypot(x - cx, z - cz);
        if (r > MAX_R) continue;
        raw.push({ x, z, dx, dz, half: road.w / 2, median: 1.0, way, r });
      }
    }
  });
  const grid = new SampleGrid(raw, 20);
  const out: Sample[] = [];
  for (const s of raw) {
    let partner: Sample | null = null;
    let best = Infinity;
    for (const t of grid.near(s.x, s.z)) {
      if (t.way === s.way || Math.abs(s.dx * t.dx + s.dz * t.dz) < 0.9) continue;
      const d = Math.hypot(t.x - s.x, t.z - s.z);
      if (d > 3 && d < 18 && d < best) {
        best = d;
        partner = t;
      }
    }
    if (!partner) {
      out.push(s);
    } else if (s.way < partner.way) {
      out.push({
        ...s,
        x: (s.x + partner.x) / 2,
        z: (s.z + partner.z) / 2,
        half: s.half / 2 + best / 2,
        median: Math.max(1.0, best / 2 - s.half / 2),
      });
    }
  }
  return out;
}

class SampleGrid<T extends { x: number; z: number }> {
  private cells = new Map<string, T[]>();
  constructor(
    items: T[],
    private size: number,
  ) {
    for (const it of items) {
      const k = this.key(it.x, it.z);
      const list = this.cells.get(k) ?? [];
      list.push(it);
      this.cells.set(k, list);
    }
  }
  private key(x: number, z: number) {
    return `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
  }
  *near(x: number, z: number): Generator<T> {
    const cx = Math.floor(x / this.size);
    const cz = Math.floor(z / this.size);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) yield* this.cells.get(`${cx + i},${cz + j}`) ?? [];
    }
  }
}

/** Point-in-footprint test against all buildings, through a coarse grid. */
class Footprints {
  private grid = new Map<string, number[][]>();
  constructor(buildings: BuildingRecord[]) {
    for (const b of buildings) {
      for (const rings of b.polys) {
        const r = rings[0]!;
        let x0 = Infinity;
        let x1 = -Infinity;
        let z0 = Infinity;
        let z1 = -Infinity;
        for (let i = 0; i < r.length; i += 2) {
          x0 = Math.min(x0, r[i]!);
          x1 = Math.max(x1, r[i]!);
          z0 = Math.min(z0, r[i + 1]!);
          z1 = Math.max(z1, r[i + 1]!);
        }
        for (let gx = Math.floor(x0 / 10); gx <= Math.floor(x1 / 10); gx++) {
          for (let gz = Math.floor(z0 / 10); gz <= Math.floor(z1 / 10); gz++) {
            const k = `${gx},${gz}`;
            const list = this.grid.get(k) ?? [];
            list.push(r);
            this.grid.set(k, list);
          }
        }
      }
    }
  }
  /** True when (x, z) is inside a footprint or within `pad` metres of one. */
  blocked(x: number, z: number, pad = 0.6): boolean {
    for (const [ox, oz] of [
      [0, 0],
      [pad, 0],
      [-pad, 0],
      [0, pad],
      [0, -pad],
    ] as const) {
      const px = x + ox;
      const pz = z + oz;
      for (const r of this.grid.get(`${Math.floor(px / 10)},${Math.floor(pz / 10)}`) ?? []) {
        let hit = false;
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const xi = r[i]!;
          const zi = r[i + 1]!;
          const xj = r[j]!;
          const zj = r[j + 1]!;
          if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) hit = !hit;
        }
        if (hit) return true;
      }
    }
    return false;
  }
}

/** Collects instance transforms (and optional colours) for one model. */
class Batch {
  matrices: THREE.Matrix4[] = [];
  colours: THREE.Color[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  add(
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale = 1,
    colour?: string | THREE.Color,
    tilt = 0,
  ) {
    this.q.setFromEuler(this.e.set(0, yaw, tilt, 'YXZ'));
    this.m.compose(this.p.set(x, y, z), this.q, this.s.setScalar(scale));
    this.matrices.push(this.m.clone());
    if (colour) this.colours.push(new THREE.Color(colour));
  }

  mesh(
    geo: THREE.BufferGeometry,
    material: THREE.Material,
    name: string,
    castShadow = true,
  ): THREE.InstancedMesh | null {
    if (!this.matrices.length) return null;
    const inst = new THREE.InstancedMesh(geo, material, this.matrices.length);
    inst.name = name;
    this.matrices.forEach((mm, i) => inst.setMatrixAt(i, mm));
    if (this.colours.length === this.matrices.length) {
      this.colours.forEach((c, i) => inst.setColorAt(i, c));
    }
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    return inst;
  }
}

const yawOf = (dx: number, dz: number) => Math.atan2(-dz, dx); // model +x → (dx, dz)

const pick = <T>(rand: () => number, items: readonly T[]) =>
  items[Math.floor(rand() * items.length)]!;

const GREENS = ['#4E7F35', '#5A8A3A', '#466F2E', '#638F41'];
const CLOTHES = [
  '#E9E6DE',
  '#2F3B57',
  '#7B2D2D',
  '#3F5F3A',
  '#C98B2B',
  '#5B5F66',
  '#D7A1A8',
  '#273036',
  '#8E6A4A',
];
const BIKES = ['#1E2A55', '#141414', '#7A1C1C', '#2C2F33', '#D9D9D9', '#1F4E8C'];
const CARS = ['#E9E9E6', '#B7BBC0', '#7D1F22', '#2E3A4A', '#F1F1EE'];

export interface StreetLife {
  group: THREE.Group;
  /** Zebra-crossing positions (x, z, dx, dz, half width) for tests / debugging. */
  zebras: { x: number; z: number; dx: number; dz: number; half: number }[];
}

export function buildStreetLife(
  roads: RoadRecord[],
  buildings: BuildingRecord[],
  center: { x: number; z: number },
  seed = 2024,
  /**
   * Fixed street furniture (median, kerbs, zebras, poles and wires, pavement trees,
   * corner trees) starts this far from the chowk: inside it the photo survey's own
   * road details (kit/chowkRoadDetails.ts, kit/chowkJunction.ts) are authoritative.
   * Traffic, people and parked motorbikes are placed everywhere.
   */
  furnitureFrom = 0,
  turnLane: number[] = [],
): StreetLife {
  const rand = mulberry32(seed);
  const samples = highwaySamples(roads, center.x, center.z);
  const blocked = new Footprints(buildings);
  const roadGrid = new SampleGrid(samples, 25);
  const onRoad = (x: number, z: number, pad = 1.5) => {
    for (const s of roadGrid.near(x, z)) {
      const ox = x - s.x;
      const oz = z - s.z;
      const along = ox * s.dx + oz * s.dz;
      const across = Math.abs(-ox * s.dz + oz * s.dx);
      if (Math.abs(along) < STEP && across < s.half + pad) return true;
    }
    return Math.hypot(x - center.x, z - center.z) < JUNCTION_R + 4;
  };

  const b = {
    pole: new Batch(),
    trunk: new Batch(),
    crown: new Batch(),
    palm: new Batch(),
    bush: new Batch(),
    fence: new Batch(),
    chevron: new Batch(),
    kerb: new Batch(),
    drain: new Batch(),
    cone: new Batch(),
    tripod: new Batch(),
    stripe: new Batch(),
    tempo: new Batch(),
    bus: new Batch(),
    microbus: new Batch(),
    car: new Batch(),
    bike: new Batch(),
    body: new Batch(),
    head: new Batch(),
    hoarding: {
      energy: new Batch(),
      kajaria_blue: new Batch(),
      kajaria_white: new Batch(),
      rose: new Batch(),
      cafe: new Batch(),
    } as Record<K.HoardingKind, Batch>,
  };
  const wires: number[] = [];
  const poleTops = new Map<string, { x: number; z: number; yaw: number }[]>();

  const person = (x: number, z: number, yaw: number) => {
    const s = 0.92 + rand() * 0.14;
    b.body.add(x, 0, z, yaw, s, pick(rand, CLOTHES));
    b.head.add(x, 0, z, yaw, s);
  };

  // Brand runs along the median change every ~30 m, as in the captures.
  const brandAt = (s: Sample): K.HoardingKind => {
    const h = mulberry32(Math.floor(s.x / 30) * 7919 + Math.floor(s.z / 30) * 104729)();
    if (h < 0.45) return 'energy';
    if (h < 0.85) return 'kajaria_blue';
    return h < 0.93 ? 'rose' : 'cafe';
  };

  const zebraDone = new Set<number>();
  const zebras: StreetLife['zebras'] = [];
  samples.forEach((s, i) => {
    const nx = -s.dz; // right of the direction of travel
    const nz = s.dx;
    const yaw = yawOf(s.dx, s.dz);
    const inJunction = s.r < JUNCTION_R;
    const furniture = s.r >= furnitureFrom;

    // --- Median --------------------------------------------------------------------
    if (!inJunction && furniture) {
      if (s.r < 58) {
        b.chevron.add(s.x, 0, s.z, yaw, 1); // chevron blocks at the median ends
        b.chevron.add(s.x + s.dx * 1.5, 0, s.z + s.dz * 1.5, yaw, 1);
      } else {
        b.fence.add(s.x, 0, s.z, yaw);
        const brand = brandAt(s);
        if (brand === 'kajaria_blue' && i % 2)
          b.hoarding.kajaria_white.add(s.x + nx * 0.05, 0, s.z + nz * 0.05, yaw);
        else b.hoarding[brand].add(s.x + nx * 0.05, 0, s.z + nz * 0.05, yaw);
        b.hoarding[brand === 'kajaria_blue' && i % 2 ? 'kajaria_white' : brand].add(
          s.x - nx * 0.05,
          0,
          s.z - nz * 0.05,
          yaw + Math.PI,
        );
        for (let k = 0; k < 2; k++) {
          const o = (rand() - 0.5) * s.median * 1.4;
          b.bush.add(
            s.x + nx * o + s.dx * rand() * STEP,
            0,
            s.z + nz * o + s.dz * rand() * STEP,
            rand() * 6,
            0.7 + rand() * 0.6,
            pick(rand, GREENS),
          );
        }
        if (i % 5 === 0) {
          b.trunk.add(s.x, 0, s.z, rand() * 6, 0.9);
          b.crown.add(s.x, 0, s.z, rand() * 6, 0.85 + rand() * 0.3, pick(rand, GREENS));
        }
      }
      // Painted kerb along both median edges near the junction.
      if (s.r < 90) {
        for (const side of [1, -1]) {
          b.kerb.add(s.x + nx * side * s.median, 0, s.z + nz * side * s.median, yaw, 1);
          b.kerb.add(
            s.x + nx * side * s.median + s.dx * 1.5,
            0,
            s.z + nz * side * s.median + s.dz * 1.5,
            yaw,
            1,
          );
        }
      }
    }

    // Kerb and covered drain along both outer road edges near the chowk.
    if (!inJunction && furniture && s.r < 220) {
      for (const side of [1, -1]) {
        const ex = s.x + nx * side * (s.half + 0.35);
        const ez = s.z + nz * side * (s.half + 0.35);
        if (blocked.blocked(ex, ez, 0.2)) continue;
        for (const t of [0, 1, 2]) {
          b.drain.add(ex + s.dx * t, 0, ez + s.dz * t, side > 0 ? yaw + Math.PI : yaw);
        }
      }
    }

    // --- Zebra crossing on each approach ----------------------------------------------
    const arm = Math.round(Math.atan2(s.z - center.z, s.x - center.x) / (Math.PI / 2));
    if (furnitureFrom <= 0 && !zebraDone.has(arm) && Math.abs(s.r - ZEBRA_R) < STEP / 2) {
      zebraDone.add(arm);
      zebras.push({ x: s.x, z: s.z, dx: s.dx, dz: s.dz, half: s.half });
      for (let o = -s.half + 0.6; o <= s.half - 0.4; o += 1.1) {
        if (Math.abs(o) < s.median) continue;
        b.stripe.add(s.x + nx * o, 0, s.z + nz * o, yaw);
      }
      for (let k = 0; k < 3; k++) {
        const o = (rand() * 2 - 1) * (s.half - 1);
        person(s.x + nx * o, s.z + nz * o, yaw + Math.PI / 2 + (rand() < 0.5 ? 0 : Math.PI));
      }
      // Cones and tripod barriers where the crossing meets the junction.
      for (let k = 0; k < 6; k++) {
        const o = (k / 5) * 2 - 1;
        const x = s.x + nx * o * s.half * 0.9 + s.dx * Math.sign(-(s.r - JUNCTION_R)) * 4;
        const z = s.z + nz * o * s.half * 0.9 + s.dz * Math.sign(-(s.r - JUNCTION_R)) * 4;
        if (k % 2) b.cone.add(x, 0, z, rand() * 6);
        else b.tripod.add(x, 0, z, rand() * 6);
      }
    }

    // --- Pavements on both sides ---------------------------------------------------------
    for (const side of [1, -1]) {
      const px = s.x + nx * side * (s.half + 2.4);
      const pz = s.z + nz * side * (s.half + 2.4);
      if (inJunction || blocked.blocked(px, pz, 0.8)) continue;
      // Neat rows of small round-topped trees.
      if (furniture && i % 4 === (side > 0 ? 0 : 2) && s.r > 40) {
        b.trunk.add(px, 0, pz, rand() * 6, 1);
        b.crown.add(px, 0, pz, rand() * 6, 0.9 + rand() * 0.25, pick(rand, GREENS));
      }
      // Concrete poles every ~33 m, wires strung between neighbours on the same side.
      if (furniture && i % 11 === 0 && s.r > 34) {
        const ox = s.x + nx * side * (s.half + 1.2);
        const oz = s.z + nz * side * (s.half + 1.2);
        b.pole.add(ox, 0, oz, yaw + Math.PI / 2, 1, undefined, (rand() - 0.5) * 0.05);
        const key = `${s.way}:${side}`;
        const list = poleTops.get(key) ?? [];
        list.push({ x: ox, z: oz, yaw });
        poleTops.set(key, list);
      }
      // People walking on the pavement.
      if (rand() < 0.12 && s.r > 34) {
        const o = s.half + 1.5 + rand() * 4;
        const wx = s.x + nx * side * o;
        const wz = s.z + nz * side * o;
        if (!blocked.blocked(wx, wz, 0.3)) person(wx, wz, yaw + (rand() < 0.5 ? 0 : Math.PI));
      }
      // Motorbikes parked in rows along the shopfronts.
      if (rand() < 0.22 && s.r > 40) {
        const n = 2 + Math.floor(rand() * 5);
        for (let k = 0; k < n; k++) {
          const o = s.half + 5.2 + rand() * 0.6;
          const along = (k - n / 2) * 0.85;
          const bx = s.x + nx * side * o + s.dx * along;
          const bz = s.z + nz * side * o + s.dz * along;
          if (blocked.blocked(bx, bz, 0.9) || (bx > 45 && bx < 64 && bz > 262 && bz < 284)) continue;
          const angle = yaw + (side * Math.PI) / 2 + (rand() - 0.5) * 0.3;
          const color = pick(rand, BIKES);
          if (!pointInPolygon(turnLane, bx, bz)) b.bike.add(bx, 0, bz, angle, 1, color);
        }
      }
    }

    // --- Traffic in the lanes (left-hand traffic: travel along d on the -n side) ------
    if (!inJunction && s.r > 40) {
      const roll = rand();
      const side = rand() < 0.5 ? 1 : -1;
      const lane = s.median + 1.4 + rand() * Math.max(0.5, s.half - s.median - 3);
      const x = s.x + nx * side * lane;
      const z = s.z + nz * side * lane;
      const heading = side < 0 ? yaw : yaw + Math.PI;
      if (roll < 0.06) b.tempo.add(x, 0, z, heading, 1, rand() < 0.8 ? '#3E9A4E' : '#2F67B0');
      else if (roll < 0.11) {
        b.bike.add(x, 0, z, heading, 1, pick(rand, BIKES));
        person(x - 0.15, z, heading); // rider (standing pose, close enough at road scale)
      } else if (roll < 0.13) b.car.add(x, 0, z, heading, 1, pick(rand, CARS));
      else if (roll < 0.14) b.bus.add(x, 0, z, heading);
      else if (roll < 0.155) b.microbus.add(x, 0, z, heading, 1, '#E7B820');
    }
  });

  // Wires: 4 per span with a catenary sag, plus a few drops across the street.
  const addWire = (
    ax: number,
    az: number,
    ay: number,
    bx: number,
    bz: number,
    by: number,
    sag: number,
  ) => {
    const N = 8;
    for (let k = 0; k < N; k++) {
      for (const t of [k / N, (k + 1) / N]) {
        wires.push(
          ax + (bx - ax) * t,
          ay + (by - ay) * t - sag * 4 * t * (1 - t),
          az + (bz - az) * t,
        );
      }
    }
  };
  for (const list of poleTops.values()) {
    for (let k = 1; k < list.length; k++) {
      const a = list[k - 1]!;
      const c = list[k]!;
      if (Math.hypot(c.x - a.x, c.z - a.z) > 45) continue;
      for (const [y, sag] of [
        [8.65, 0.55],
        [8.65, 0.7],
        [7.75, 0.6],
        [7.75, 0.9],
        [6.4, 1.3],
      ] as const) {
        addWire(a.x, a.z, y, c.x, c.z, y, sag + rand() * 0.3);
      }
      // A service drop to the nearest shopfront now and then.
      if (rand() < 0.5) {
        const ang = rand() * Math.PI * 2;
        addWire(c.x, c.z, 6.4, c.x + Math.cos(ang) * 9, c.z + Math.sin(ang) * 9, 5.5, 0.4);
      }
    }
  }

  // Big spreading trees, palms and one red-flowering gulmohar round the chowk corners.
  let placed = furnitureFrom > 0 ? 7 : 0; // the survey kit models the corners
  for (let k = 0; k < 36 && placed < 7; k++) {
    const a = (k / 36) * Math.PI * 2 + 0.08;
    const r = 44 + (k % 3) * 6;
    const x = center.x + Math.cos(a) * r;
    const z = center.z + Math.sin(a) * r;
    if (onRoad(x, z, 2.5) || blocked.blocked(x, z, 2.5)) continue;
    if (placed === 1 || placed === 4) {
      b.palm.add(x, 0, z, rand() * 6, 1);
    } else {
      b.trunk.add(x, 0, z, rand() * 6, 2.3);
      b.crown.add(x, 0, z, rand() * 6, 2.2, placed === 2 ? '#C8432C' : '#3F6A2C');
    }
    placed++;
  }

  // --- Meshes ---------------------------------------------------------------------------
  const group = new THREE.Group();
  group.name = 'street-life';
  const lambert = (opts: THREE.MeshLambertMaterialParameters = {}) =>
    new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  const meshes: (THREE.Object3D | null)[] = [
    b.pole.mesh(K.poleGeometry(), lambert(), 'poles'),
    b.trunk.mesh(K.trunkGeometry(), lambert(), 'tree-trunks'),
    b.crown.mesh(K.crownGeometry(), lambert(), 'tree-crowns'),
    b.palm.mesh(K.palmGeometry(), lambert({ flatShading: true }), 'palms'),
    b.bush.mesh(K.bushGeometry(), lambert({ flatShading: true }), 'bushes', false),
    b.fence.mesh(K.fenceGeometry(), lambert(), 'median-fence', false),
    b.cone.mesh(K.coneGeometry(), lambert(), 'cones', false),
    b.tripod.mesh(K.tripodGeometry(), lambert(), 'tripods', false),
    b.stripe.mesh(
      K.stripeGeometry(),
      lambert({ polygonOffset: true, polygonOffsetUnits: -6 }),
      'zebra-crossings',
      false,
    ),
    b.tempo.mesh(K.tempoGeometry(), lambert(), 'tempos'),
    b.bus.mesh(K.busGeometry(), lambert(), 'buses'),
    b.microbus.mesh(K.microbusGeometry(), lambert(), 'microbuses'),
    b.car.mesh(K.carGeometry(), lambert(), 'cars'),
    b.bike.mesh(K.motorbikeGeometry(), lambert(), 'motorbikes', false),
    b.body.mesh(K.personBodyGeometry(), lambert(), 'people', false),
    b.head.mesh(K.personHeadGeometry(), lambert(), 'people-heads', false),
    b.chevron.mesh(
      K.chevronGeometry(),
      new THREE.MeshLambertMaterial({ map: K.chevronTexture() }),
      'chevrons',
    ),
    b.drain.mesh(K.drainGeometry(), lambert(), 'drains', false),
    b.kerb.mesh(
      K.kerbGeometry(),
      new THREE.MeshLambertMaterial({ map: K.kerbTexture() }),
      'kerbs',
      false,
    ),
    ...(Object.entries(b.hoarding) as [K.HoardingKind, Batch][]).map(([kind, batch]) =>
      batch.mesh(
        K.hoardingGeometry(),
        new THREE.MeshLambertMaterial({ map: K.hoardingTexture(kind) }),
        `hoardings-${kind}`,
      ),
    ),
  ];
  for (const m of meshes) if (m) group.add(m);

  if (wires.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#202020' }));
    lines.name = 'wires';
    group.add(lines);
  }
  return { group, zebras };
}

/**
 * Shop signboards on the highway-facing fronts of shop buildings near the chowk, with
 * the names seen in the reference captures. Which building carries which sign is
 * approximate: the captures don't pin every shop to a footprint yet.
 */
export function buildShopSigns(
  buildings: BuildingRecord[],
  roads: RoadRecord[],
  center: { x: number; z: number },
  radius = 170,
): THREE.InstancedMesh | null {
  const tex = K.signAtlasTexture();
  if (!tex) return null;
  const samples = highwaySamples(roads, center.x, center.z);
  const grid = new SampleGrid(samples, 40);
  const items: { m: THREE.Matrix4; cell: number }[] = [];
  let cell = 0;
  for (const b of buildings) {
    if (b.a !== 'shop' || b.lm) continue;
    const r = b.polys[0]?.[0];
    if (!r) continue;
    // Find the edge whose outward side faces the nearest highway axis.
    let best: { mx: number; mz: number; nx: number; nz: number; len: number; d: number } | null =
      null;
    const n = r.length / 2;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += r[i * 2]! / n;
      cz += r[i * 2 + 1]! / n;
    }
    if (Math.hypot(cx - center.x, cz - center.z) > radius) continue;
    for (let i = 0; i < n; i++) {
      const ax = r[i * 2]!;
      const az = r[i * 2 + 1]!;
      const bx = r[((i + 1) % n) * 2]!;
      const bz = r[((i + 1) % n) * 2 + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 3) continue;
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      if ((mx - cx) * nx + (mz - cz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      for (const s of grid.near(mx, mz)) {
        const d = Math.hypot(s.x - mx, s.z - mz);
        const facing = ((s.x - mx) * nx + (s.z - mz) * nz) / d;
        if (facing > 0.8 && d < 40 && (!best || d < best.d)) best = { mx, mz, nx, nz, len, d };
      }
    }
    if (!best) continue;
    const w = Math.min(best.len - 0.6, 7);
    const yaw = Math.atan2(best.nx, best.nz); // plane faces +z by default
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(best.mx + best.nx * 0.12, 3.35, best.mz + best.nz * 0.12),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(w, 0.9, 1),
    );
    items.push({ m, cell: cell++ % K.SHOP_SIGNS.length });
  }
  if (!items.length) return null;
  const geo = new THREE.PlaneGeometry(1, 1);
  const cells = new Float32Array(items.length);
  items.forEach((it, i) => (cells[i] = it.cell));
  geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
  const mat = new THREE.MeshLambertMaterial({ map: tex });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vMapUv = (vec2(mod(aCell, ${K.SIGN_COLS}.0), floor(aCell / ${K.SIGN_COLS}.0)) + vec2(uv.x, 1.0 - uv.y)) /
          vec2(${K.SIGN_COLS}.0, ${K.SIGN_ROWS}.0);
        vMapUv.y = 1.0 - vMapUv.y;`,
      );
  };
  mat.customProgramCacheKey = () => 'shop-signs';
  const inst = new THREE.InstancedMesh(geo, mat, items.length);
  inst.name = 'shop-signs';
  items.forEach((it, i) => inst.setMatrixAt(i, it.m));
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  return inst;
}

// --- Facade clutter: flex banners, hanging signs and AC units ---------------------------

interface Front {
  ax: number;
  az: number;
  dx: number; // unit vector along the wall, left → right seen from the street
  dz: number;
  nx: number; // outward normal
  nz: number;
  len: number;
}

/** The footprint edge that faces the nearest highway, or null. */
function roadFront(b: BuildingRecord, grid: SampleGrid<Sample>): Front | null {
  const r = b.polys[0]?.[0];
  if (!r) return null;
  const n = r.length / 2;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += r[i * 2]! / n;
    cz += r[i * 2 + 1]! / n;
  }
  let best: (Front & { d: number }) | null = null;
  for (let i = 0; i < n; i++) {
    const ax = r[i * 2]!;
    const az = r[i * 2 + 1]!;
    const bx = r[((i + 1) % n) * 2]!;
    const bz = r[((i + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 3) continue;
    let nx = (bz - az) / len;
    let nz = -(bx - ax) / len;
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    if ((mx - cx) * nx + (mz - cz) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    for (const s of grid.near(mx, mz)) {
      const d = Math.hypot(s.x - mx, s.z - mz);
      const facing = ((s.x - mx) * nx + (s.z - mz) * nz) / d;
      if (facing > 0.75 && d < 45 && (!best || d < best.d)) {
        // Run left → right as seen from the road: right of the viewer is (-nz, nx)·(-1).
        let dx = (bx - ax) / len;
        let dz = (bz - az) / len;
        let sx = ax;
        let sz = az;
        if (dx * nz - dz * nx < 0) {
          dx = -dx;
          dz = -dz;
          sx = bx;
          sz = bz;
        }
        best = { ax: sx, az: sz, dx, dz, nx, nz, len, d };
      }
    }
  }
  return best;
}

/**
 * The layer of signage that covers every shopfront in the reference captures: vinyl flex
 * banners on the upper floors (institutes, consultancies, collections, mobile shops),
 * hanging vertical boards and AC units. Wording is generic trade wording of the kind seen
 * in the captures, not the real tenants (those are on the survey kit's own boards).
 * Three instanced meshes in all.
 */
export function buildFacadeClutter(
  buildings: BuildingRecord[],
  roads: RoadRecord[],
  center: { x: number; z: number },
  exclude: Set<string>,
  radius = 175,
  /** Lots modelled by the survey kit: their own surveyed signs stand, so no banners. */
  surveyed: Set<string> = new Set(),
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'facade-clutter';
  const samples = highwaySamples(roads, center.x, center.z);
  const grid = new SampleGrid(samples, 45);
  const banners: { m: THREE.Matrix4; cell: number }[] = [];
  const acs = new Batch();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  for (const b of buildings) {
    if (exclude.has(b.id) || b.a === 'plain' || b.a === 'shed' || b.h < 5.5) continue;
    const r = b.polys[0]?.[0];
    if (!r) continue;
    if (Math.hypot(r[0]! - center.x, r[1]! - center.z) > radius) continue;
    const f = roadFront(b, grid);
    if (!f) continue;
    const rand = mulberry32(b.seed ^ 0x9e3779b9);
    const yaw = Math.atan2(f.nx, f.nz); // plane faces +z by default
    q.setFromAxisAngle(up, yaw);
    const floors = Math.max(1, Math.min(b.floors, Math.floor((b.h - 0.8) / 3)));
    const at = (t: number, y: number, out: number) =>
      pos.set(f.ax + f.dx * t + f.nx * out, y, f.az + f.dz * t + f.nz * out);

    // Flex banners: most upper floors carry at least one, some two side by side.
    for (let fl = surveyed.has(b.id) ? floors : 1; fl < floors; fl++) {
      if (rand() > 0.62) continue;
      const pieces = f.len > 9 && rand() < 0.45 ? 2 : 1;
      for (let k = 0; k < pieces; k++) {
        const w = Math.min(9, f.len / pieces) * (0.55 + rand() * 0.4);
        const h = 0.8 + rand() * 0.9;
        const slot = f.len / pieces;
        const t = slot * k + slot / 2 + (rand() - 0.5) * (slot - w) * 0.8;
        const y = fl * 3 + 0.3 + rand() * (2.6 - h) + h / 2;
        m.compose(at(t, y, 0.42 + k * 0.01), q, scl.set(w, h, 1));
        banners.push({ m: m.clone(), cell: Math.floor(rand() * BANNERS.length) });
      }
    }
    // Hanging vertical board at one end of some shopfronts.
    if (!surveyed.has(b.id) && rand() < 0.35 && floors >= 2) {
      const t = rand() < 0.5 ? 0.5 : f.len - 0.5;
      const yaw2 = yaw + Math.PI / 2;
      m.compose(
        pos.set(f.ax + f.dx * t + f.nx * 0.75, 4.6, f.az + f.dz * t + f.nz * 0.75),
        new THREE.Quaternion().setFromAxisAngle(up, yaw2),
        scl.set(0.9, 2.6, 1),
      );
      banners.push({ m: m.clone(), cell: BANNERS.length + Math.floor(rand() * 4) });
    }
    // AC units on the upper floors.
    for (let fl = 1; fl < floors; fl++) {
      if (rand() > 0.4) continue;
      const t = 0.8 + rand() * Math.max(0.1, f.len - 1.6);
      acs.add(
        f.ax + f.dx * t + f.nx * 0.28,
        fl * 3 + 0.9 + rand() * 1.2,
        f.az + f.dz * t + f.nz * 0.28,
        Math.atan2(-f.dz, f.dx),
      );
    }
  }

  if (banners.length) {
    const geo = new THREE.PlaneGeometry(1, 1);
    const cells = new Float32Array(banners.map((b) => b.cell));
    geo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cells, 1));
    const inst = new THREE.InstancedMesh(geo, bannerMaterial(), banners.length);
    inst.name = 'flex-banners';
    banners.forEach((b, i) => inst.setMatrixAt(i, b.m));
    inst.receiveShadow = true;
    inst.castShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  }
  const ac = acs.mesh(
    K.merge([
      [new THREE.BoxGeometry(0.85, 0.58, 0.3), '#E4E3DE'],
      [
        new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14)
          .rotateX(Math.PI / 2)
          .translate(0.12, 0, 0.16),
        '#8E918F',
      ],
      [new THREE.BoxGeometry(0.9, 0.04, 0.42).translate(0, -0.31, -0.05), '#6E6A62'],
    ]),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
    'ac-units',
    false,
  );
  if (ac) group.add(ac);
  return group;
}

/** Flex banner designs: [background, accent, main text, small text, font colour]. */
const BANNERS: [string, string, string, string, string][] = [
  ['#1F5FAE', '#F2C230', 'कोरियन भाषा इन्स्टिच्युट', 'EPS-TOPIK CLASSES', '#FFFFFF'],
  ['#C8262B', '#FFFFFF', 'जापानी भाषा', 'Study in Japan · JLPT N5-N3', '#FFFFFF'],
  ['#F4F1E8', '#1F5FAE', 'STUDY ABROAD', 'Australia · Canada · UK', '#1F3B72'],
  ['#2B8A3E', '#F4D03F', 'शैक्षिक परामर्श केन्द्र', 'EDUCATION CONSULTANCY', '#FFFFFF'],
  ['#F2B705', '#B3201F', 'मोबाइल सेन्टर', 'Repair · Recharge · Accessories', '#7A1414'],
  ['#5B2C83', '#F2C230', 'फेन्सी कलेक्सन', 'Ladies · Gents · Kids', '#FFFFFF'],
  ['#0E7C86', '#FFFFFF', 'डेन्टल क्लिनिक', 'Dental & Orthodontic Care', '#FFFFFF'],
  ['#E8E5DC', '#C8262B', 'होटल एण्ड लज', 'Fooding · Lodging', '#B3201F'],
  ['#D35400', '#FFFFFF', 'ट्राभल्स एण्ड टुर्स', 'Air · Bus · Tours', '#FFFFFF'],
  ['#1B1B1E', '#E6B800', 'GYM & FITNESS', 'Cardio · Yoga · Zumba', '#E6B800'],
  ['#F0EEE8', '#2B8A3E', 'कृषि सहकारी', 'Saving & Credit Co-operative', '#1E6B30'],
  ['#2C3E50', '#E74C3C', 'COMPUTER INSTITUTE', 'Basic · Accounting · Graphics', '#FFFFFF'],
];

function bannerMaterial(): THREE.MeshStandardMaterial {
  const cols = 4;
  const n = BANNERS.length + 4; // 4 vertical boards after the banners
  const rows = Math.ceil(n / cols);
  const cw = 512;
  const ch = 192;
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, side: THREE.DoubleSide });
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = cw * cols;
    c.height = ch * rows;
    const g = c.getContext('2d')!;
    const font = (w: string, s: number) =>
      `${w} ${s}px "FreeSans", "Liberation Sans", Arial, sans-serif`;
    BANNERS.forEach(([bg, accent, main, small, ink], i) => {
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      g.fillStyle = bg;
      g.fillRect(x, y, cw, ch);
      g.fillStyle = accent;
      g.fillRect(x, y + ch - 34, cw, 34);
      g.fillRect(x + 14, y + 18, 90, 110); // photo / logo panel
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.arc(x + 59, y + 60, 26, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = ink;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.font = font('bold', 46);
      g.fillText(main, x + 120, y + 60, cw - 134);
      g.font = font('bold', 24);
      g.fillText(small, x + 120, y + 118, cw - 134);
      g.fillStyle = bg;
      g.font = font('bold', 20);
      g.fillText('९८५२०XXXXX · ०२५-५८XXXX', x + 20, y + ch - 17, cw - 40);
    });
    // Vertical boards (rendered sideways in the cell; the quad is portrait).
    for (let k = 0; k < 4; k++) {
      const i = BANNERS.length + k;
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      const [bg, accent, main] = BANNERS[(k * 5 + 2) % BANNERS.length]!;
      g.fillStyle = bg;
      g.fillRect(x, y, cw, ch);
      g.fillStyle = accent;
      g.fillRect(x, y, 20, ch);
      g.fillRect(x + cw - 20, y, 20, ch);
      g.save();
      g.translate(x + cw / 2, y + ch / 2);
      g.fillStyle = accent;
      g.font = font('bold', 64);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(main.split(' ')[0]!, 0, 0, cw - 60);
      g.restore();
    }
    // Weathering: sun-bleach, dust and creases.
    g.fillStyle = 'rgba(230,220,200,0.14)';
    g.fillRect(0, 0, c.width, c.height);
    for (let k = 0; k < 900; k++) {
      g.fillStyle = `rgba(40,35,30,${0.04 + Math.random() * 0.08})`;
      g.fillRect(
        Math.random() * c.width,
        Math.random() * c.height,
        1 + Math.random() * 30,
        1 + Math.random() * 2,
      );
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    mat.map = tex;
  }
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #ifdef USE_MAP
        float bc = aCell;
        vec2 cuv = uv;
        if (bc >= ${BANNERS.length}.0) cuv = vec2(1.0 - uv.y, uv.x); // portrait board
        vMapUv = (vec2(mod(bc, ${cols}.0), floor(bc / ${cols}.0)) + vec2(cuv.x, 1.0 - cuv.y)) /
          vec2(${cols}.0, ${rows}.0);
        vMapUv.y = 1.0 - vMapUv.y;
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'flex-banners';
  return mat;
}
