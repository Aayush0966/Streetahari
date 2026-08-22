import * as THREE from 'three';
import type { BuildingRecord, Ring } from '../world/phase0';
import { paintFor } from './palette';
import { mulberry32 } from './random';

/**
 * Terai rooftop details (plan §8, "local details"): stair towers ("mumty"), black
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

export function buildRoofProps(buildings: BuildingRecord[]): THREE.Group {
  const stairs: Batch = { matrices: [], colours: [] };
  const tanks: Batch = { matrices: [] };
  const panels: Batch = { matrices: [] };
  const heaterTanks: Batch = { matrices: [] };
  const rebar: Batch = { matrices: [] };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();

  for (const b of buildings) {
    if (b.a === 'plain' || b.a === 'shed' || b.roof || b.h < 5) continue;
    const ring = b.polys[0]?.[0];
    if (!ring) continue;
    const rand = mulberry32(b.seed ^ 0x5bd1e995);

    // Stair tower on most buildings of 2+ floors, painted like the walls.
    if (b.floors >= 2 && rand() < 0.65) {
      const spot = findSpot(ring, STAIR.w, STAIR.d, rand);
      if (spot) {
        m.compose(pos.set(spot.x, b.h + STAIR.h / 2, spot.z), q, one);
        stairs.matrices.push(m.clone());
        stairs.colours!.push(new THREE.Color(b.paint ?? paintFor(b.seed).wall));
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
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, batch: Batch, shadows = true) => {
    if (!batch.matrices.length) return;
    const inst = new THREE.InstancedMesh(geo, mat, batch.matrices.length);
    batch.matrices.forEach((mm, i) => inst.setMatrixAt(i, mm));
    batch.colours?.forEach((c, i) => inst.setColorAt(i, c));
    inst.castShadow = shadows;
    inst.receiveShadow = true;
    group.add(inst);
  };
  add(new THREE.BoxGeometry(STAIR.w, STAIR.h, STAIR.d), new THREE.MeshLambertMaterial(), stairs);
  add(
    new THREE.CylinderGeometry(TANK_R, TANK_R * 0.92, TANK_H, 8),
    new THREE.MeshLambertMaterial({ color: '#1C1C1E' }),
    tanks,
  );
  add(
    new THREE.BoxGeometry(2.0, 0.06, 1.2),
    new THREE.MeshLambertMaterial({ color: '#1E2733' }),
    panels,
  );
  add(
    new THREE.CylinderGeometry(0.28, 0.28, 2.0, 6).rotateZ(Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: '#E8E8E4' }),
    heaterTanks,
  );
  add(
    new THREE.CylinderGeometry(0.02, 0.02, 1.0, 3, 1, true),
    new THREE.MeshLambertMaterial({ color: '#5A4636' }),
    rebar,
    false,
  );
  return group;
}
