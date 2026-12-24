import * as THREE from 'three';
import type { BuildingRecord, Ring } from '../world/phase0';
import type { HousePlan } from './housePlan';
import { paintFor } from './palette';
import { mulberry32 } from './random';

/**
 * Terai rooftop details: stair towers ("mumty"), black
 * plastic water tanks, solar water heaters and rebar stubs left for the next floor.
 * Everything is instanced, so all the props in the city cost a handful of draw calls.
 */

const TANK_R = 0.55;
const TANK_H = 1.15;
const STAIR = { w: 2.6, d: 2.6, h: 2.4 };

function insideRing(x: number, z: number, ring: Ring): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i]!;
    const zi = ring[i + 1]!;
    const xj = ring[j]!;
    const zj = ring[j + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** A spot on the roof where a `w`×`d` box (axis-aligned) fits inside the footprint. */
function findSpot(ring: Ring, w: number, d: number, rand: () => number) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < ring.length; i += 2) {
    minX = Math.min(minX, ring[i]!);
    maxX = Math.max(maxX, ring[i]!);
    minZ = Math.min(minZ, ring[i + 1]!);
    maxZ = Math.max(maxZ, ring[i + 1]!);
  }
  for (let t = 0; t < 12; t++) {
    const x = minX + w / 2 + 0.6 + rand() * Math.max(0, maxX - minX - w - 1.2);
    const z = minZ + d / 2 + 0.6 + rand() * Math.max(0, maxZ - minZ - d - 1.2);
    const corners = [
      [x - w / 2, z - d / 2],
      [x + w / 2, z - d / 2],
      [x + w / 2, z + d / 2],
      [x - w / 2, z + d / 2],
    ];
    if (corners.every(([cx, cz]) => insideRing(cx!, cz!, ring))) return { x, z };
  }
  return null;
}

interface Batch {
  matrices: THREE.Matrix4[];
  colours?: THREE.Color[];
}

/**
 * The building that gets the unfinished floor: a 2-3 storey shopfront on a highway, close
 * to the chowk (deterministic). The reference captures show one such frame near the
 * chowk; its exact footprint isn't pinned yet.
 */
export function pickUnfinished(buildings: readonly BuildingRecord[]): BuildingRecord | undefined {
  let best: BuildingRecord | undefined;
  let bestD = Infinity;
  for (const b of buildings) {
    if (b.a !== 'shop' || b.lm || b.floors < 2 || b.floors > 3) continue;
    const r = b.polys[0]?.[0];
    if (!r) continue;
    const d = Math.abs(Math.hypot(r[0]! + 70, r[1]! - 10) - 0);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

const lambert = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial(o);

type Model = readonly [THREE.BufferGeometry, THREE.MeshLambertMaterial];
/** The models, made once: blocks of roofs come and go. */
const models = () => ({
  stairs: [new THREE.BoxGeometry(STAIR.w, STAIR.h, STAIR.d), lambert()] as Model,
  parapets: [new THREE.BoxGeometry(1, 1, 0.18), lambert()] as Model,
  tinRoofs: [new THREE.BoxGeometry(1, 0.05, 1), lambert()] as Model,
  acUnits: [new THREE.BoxGeometry(0.8, 0.55, 0.3), lambert({ color: '#E6E5E0' })] as Model,
  pipes: [new THREE.CylinderGeometry(0.05, 0.05, 1, 5), lambert({ color: '#5E6266' })] as Model,
  dishes: [
    new THREE.ConeGeometry(0.45, 0.2, 10, 1, true).rotateZ(Math.PI / 2 - 0.6).translate(0, 0.9, 0),
    lambert({ color: '#E2E2DE', side: THREE.DoubleSide }),
  ] as Model,
  columns: [new THREE.BoxGeometry(0.3, 3, 0.3), lambert({ color: '#A8A49A' })] as Model,
  bamboo: [new THREE.CylinderGeometry(0.04, 0.05, 3.2, 4), lambert({ color: '#B89B5E' })] as Model,
  tanks: [
    new THREE.CylinderGeometry(TANK_R, TANK_R * 0.92, TANK_H, 8),
    lambert({ color: '#1C1C1E' }),
  ] as Model,
  panels: [new THREE.BoxGeometry(2.0, 0.06, 1.2), lambert({ color: '#1E2733' })] as Model,
  heaterTanks: [
    new THREE.CylinderGeometry(0.28, 0.28, 2.0, 6).rotateZ(Math.PI / 2),
    lambert({ color: '#E8E8E4' }),
  ] as Model,
  rebar: [
    new THREE.CylinderGeometry(0.02, 0.02, 1.0, 3, 1, true),
    lambert({ color: '#5A4636' }),
  ] as Model,
});
let made: ReturnType<typeof models> | null = null;

export function buildRoofProps(
  buildings: readonly BuildingRecord[],
  plans?: ReadonlyMap<string, HousePlan>,
  /** The one building with an open concrete frame on top; null for none. */
  unfinished: BuildingRecord | null = pickUnfinished(buildings) ?? null,
): THREE.Group {
  const stairs: Batch = { matrices: [], colours: [] };
  const tanks: Batch = { matrices: [] };
  const panels: Batch = { matrices: [] };
  const heaterTanks: Batch = { matrices: [] };
  const rebar: Batch = { matrices: [] };
  const parapets: Batch = { matrices: [], colours: [] };
  const acUnits: Batch = { matrices: [] };
  const dishes: Batch = { matrices: [] };
  const pipes: Batch = { matrices: [] };
  const tinRoofs: Batch = { matrices: [], colours: [] };
  const columns: Batch = { matrices: [] };
  const bamboo: Batch = { matrices: [] };
  let frameSlab: { ring: Ring; y: number } | null = null;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();

  const edges = (ring: Ring) => {
    const out: {
      ax: number;
      az: number;
      bx: number;
      bz: number;
      len: number;
      nx: number;
      nz: number;
    }[] = [];
    const n = ring.length / 2;
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += ring[i * 2]! / n;
      cz += ring[i * 2 + 1]! / n;
    }
    for (let i = 0; i < n; i++) {
      const ax = ring[i * 2]!;
      const az = ring[i * 2 + 1]!;
      const bx = ring[((i + 1) % n) * 2]!;
      const bz = ring[((i + 1) % n) * 2 + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.8) continue;
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      if (((ax + bx) / 2 - cx) * nx + ((az + bz) / 2 - cz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      out.push({ ax, az, bx, bz, len, nx, nz });
    }
    return out;
  };
  const yawQ = (dx: number, dz: number, tilt = 0) =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-dz, dx), tilt, 'YXZ'));

  for (const record of buildings) {
    const plan = plans?.get(record.id);
    // Someone may have put the height or the use right (world/fixes.ts).
    const b = plan ? { ...record, h: plan.h, a: plan.kind } : record;
    const ring = b.polys[0]?.[0];
    if (!ring || b.roof || b.a === 'plain') continue;
    const rand = mulberry32(b.seed ^ 0x5bd1e995);

    // Sheds and small one-storey houses: a corrugated tin roof with a slight fall,
    // instead of a perfect flat box top.
    if (b.a === 'shed') {
      const es = edges(ring);
      const long = es.reduce((a, e) => (e.len > a.len ? e : a), es[0]!);
      if (!long) continue;
      const dx = (long.bx - long.ax) / long.len;
      const dz = (long.bz - long.az) / long.len;
      // Extents along / across the long edge.
      let u0 = Infinity,
        u1 = -Infinity,
        v0 = Infinity,
        v1 = -Infinity;
      for (let i = 0; i < ring.length; i += 2) {
        const u = (ring[i]! - long.ax) * dx + (ring[i + 1]! - long.az) * dz;
        const v = (ring[i]! - long.ax) * -dz + (ring[i + 1]! - long.az) * dx;
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      const cu = (u0 + u1) / 2;
      const cv = (v0 + v1) / 2;
      m.compose(
        pos.set(long.ax + dx * cu - dz * cv, b.h + 0.25, long.az + dz * cu + dx * cv),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.09, Math.atan2(-dz, dx), 0, 'YXZ')),
        new THREE.Vector3(u1 - u0 + 0.5, 1, v1 - v0 + 0.5),
      );
      tinRoofs.matrices.push(m.clone());
      tinRoofs.colours!.push(
        new THREE.Color(rand() < 0.55 ? '#8C6A4E' : rand() < 0.6 ? '#7E8A90' : '#3F6EA3'),
      );
      continue;
    }
    if (plan?.gable || plan?.unfinished) continue; // the roof is another shape altogether
    if (b.h < 5) continue;
    const wallColour = plan?.wall ?? b.paint ?? paintFor(b.seed).wall;

    // Uneven parapet walls round most flat roofs (0.6-1.1 m, wall colour).
    if (rand() < 0.7) {
      const colour = new THREE.Color(wallColour);
      for (const e of edges(ring)) {
        const ph = 0.6 + rand() * 0.5;
        m.compose(
          pos.set((e.ax + e.bx) / 2 - e.nx * 0.08, b.h + ph / 2, (e.az + e.bz) / 2 - e.nz * 0.08),
          yawQ((e.bx - e.ax) / e.len, (e.bz - e.az) / e.len),
          new THREE.Vector3(e.len, ph, 1),
        );
        parapets.matrices.push(m.clone());
        parapets.colours!.push(colour);
      }
    }
    // AC units hung on the walls of upper floors.
    for (const e of edges(ring)) {
      if (e.len < 4 || rand() > 0.22) continue;
      const t = 0.2 + rand() * 0.6;
      const fl = 1 + Math.floor(rand() * Math.max(1, b.floors - 1));
      m.compose(
        pos.set(
          e.ax + (e.bx - e.ax) * t + e.nx * 0.2,
          fl * 3 + 1.0,
          e.az + (e.bz - e.az) * t + e.nz * 0.2,
        ),
        yawQ((e.bx - e.ax) / e.len, (e.bz - e.az) / e.len),
        one,
      );
      acUnits.matrices.push(m.clone());
    }
    // Drainpipe down one corner.
    if (rand() < 0.35) {
      const e = edges(ring)[0];
      if (e) {
        m.compose(
          pos.set(e.ax + e.nx * 0.12, b.h / 2, e.az + e.nz * 0.12),
          q,
          new THREE.Vector3(1, b.h, 1),
        );
        pipes.matrices.push(m.clone());
      }
    }
    // Satellite dish on some roofs.
    if (rand() < 0.18) {
      const spot = findSpot(ring, 1.2, 1.2, rand);
      if (spot) {
        m.compose(
          pos.set(spot.x, b.h, spot.z),
          yawQ(Math.cos(rand() * 6), Math.sin(rand() * 6)),
          one,
        );
        dishes.matrices.push(m.clone());
      }
    }
    // One building with an unfinished exposed-concrete floor going up on top: columns,
    // slab, rebar and bamboo props, as on the street-level reference captures.
    if (b === unfinished) {
      const top = b.h + 3.0;
      for (const e of edges(ring)) {
        const n = Math.max(1, Math.round(e.len / 3.5));
        for (let k = 0; k < n; k++) {
          const t = k / n;
          const x = e.ax + (e.bx - e.ax) * t - e.nx * 0.15;
          const z = e.az + (e.bz - e.az) * t - e.nz * 0.15;
          m.compose(pos.set(x, b.h + 1.5, z), q, one);
          columns.matrices.push(m.clone());
          m.compose(pos.set(x, top + 0.7, z), q, one);
          rebar.matrices.push(m.clone());
          m.compose(
            pos.set(x + 0.4, b.h + 1.5, z + 0.4),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(rand() * 0.2 - 0.1, 0, rand() * 0.2 - 0.1),
            ),
            one,
          );
          bamboo.matrices.push(m.clone());
        }
      }
      frameSlab = { ring, y: top };
    }

    // Stair tower on most buildings of 2+ floors, painted like the walls.
    if (b.floors >= 2 && rand() < 0.65) {
      const spot = findSpot(ring, STAIR.w, STAIR.d, rand);
      if (spot) {
        m.compose(pos.set(spot.x, b.h + STAIR.h / 2, spot.z), q, one);
        stairs.matrices.push(m.clone());
        stairs.colours!.push(new THREE.Color(wallColour));
        if (rand() < 0.5) {
          // Tank on top of the stair tower, very common in the Terai.
          m.compose(pos.set(spot.x, b.h + STAIR.h + TANK_H / 2, spot.z), q, one);
          tanks.matrices.push(m.clone());
        }
      }
    }
    // Water tank(s) on the roof itself.
    const nTanks = rand() < 0.75 ? (rand() < 0.25 ? 2 : 1) : 0;
    for (let i = 0; i < nTanks; i++) {
      const spot = findSpot(ring, TANK_R * 2, TANK_R * 2, rand);
      if (spot) {
        m.compose(pos.set(spot.x, b.h + TANK_H / 2, spot.z), q, one);
        tanks.matrices.push(m.clone());
      }
    }
    // Solar water heater on some roofs: tilted panel facing south (+z) and a white tank.
    if (rand() < 0.2) {
      const spot = findSpot(ring, 2.0, 1.4, rand);
      if (spot) {
        const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.55);
        m.compose(pos.set(spot.x, b.h + 0.55, spot.z), tilt, one);
        panels.matrices.push(m.clone());
        m.compose(pos.set(spot.x, b.h + 1.05, spot.z - 0.45), q, one);
        heaterTanks.matrices.push(m.clone());
      }
    }
    // Rebar stubs at the corners: "next floor someday".
    if (rand() < 0.3) {
      for (let i = 0; i < ring.length; i += 2) {
        for (const [dx, dz] of [
          [0.25, 0.25],
          [-0.25, 0.25],
        ] as const) {
          const x = ring[i]! + dx * (rand() - 0.5);
          const z = ring[i + 1]! + dz * (rand() - 0.5);
          m.compose(pos.set(x, b.h + 0.5, z), q, one);
          rebar.matrices.push(m.clone());
        }
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'roof-props';
  const kit = (made ??= models());
  const add = (name: string, [geo, mat]: Model, batch: Batch, shadows = true) => {
    if (!batch.matrices.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, batch.matrices.length);
    inst.name = name;
    batch.matrices.forEach((mm, i) => inst.setMatrixAt(i, mm));
    batch.colours?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = shadows;
    inst.receiveShadow = true;
    group.add(inst);
  };
  add('stair-towers', kit.stairs, stairs);
  add('parapets', kit.parapets, parapets);
  add('tin-roofs', kit.tinRoofs, tinRoofs);
  add('ac-units', kit.acUnits, acUnits);
  add('drainpipes', kit.pipes, pipes, false);
  add('dishes', kit.dishes, dishes);
  add('unfinished-columns', kit.columns, columns);
  add('bamboo', kit.bamboo, bamboo, false);
  if (frameSlab) {
    const { ring, y } = frameSlab;
    const shape = new THREE.Shape();
    for (let i = 0; i < ring.length; i += 2) {
      if (i === 0) shape.moveTo(ring[i]!, -ring[i + 1]!);
      else shape.lineTo(ring[i]!, -ring[i + 1]!);
    }
    const slab = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false })
        .rotateX(-Math.PI / 2)
        .translate(0, y, 0),
      new THREE.MeshLambertMaterial({ color: '#9F9B92' }),
    );
    slab.name = 'unfinished-slab';
    slab.castShadow = slab.receiveShadow = true;
    group.add(slab);
  }
  add('water-tanks', kit.tanks, tanks);
  add('solar-panels', kit.panels, panels);
  add('solar-tanks', kit.heaterTanks, heaterTanks);
  add('rebar', kit.rebar, rebar, false);
  return group;
}
