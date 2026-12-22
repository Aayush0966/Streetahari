import * as THREE from 'three';
import { mulberry32 } from './random';

/**
 * A row of morning vegetable sellers: a tarpaulin on the ground each, heaps of greens,
 * tomatoes, potatoes and gourds, a basket, a pair of scales.
 */
export interface Stall {
  x: number;
  z: number;
  /** Unit vector towards the customers. */
  dx: number;
  dz: number;
}

const TARPS = ['#2D6CA2', '#C9B98F', '#3F7F5A', '#B9A878', '#2D6CA2'];
const HEAPS = [
  ['#C8372B', 0.045], // tomatoes
  ['#A98A5B', 0.05], // potatoes
  ['#4F8F35', 0.06], // greens
  ['#E9E4D2', 0.055], // radish, cauliflower
  ['#6A2B5E', 0.05], // aubergine
  ['#E08A1E', 0.05], // carrots, oranges
  ['#93B84A', 0.07], // gourds
] as const;

export function buildMarket(stalls: readonly Stall[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'morning market';
  group.visible = false;
  if (!stalls.length) return group;
  const rand = mulberry32(530);
  const boxes: { m: THREE.Matrix4; c: string }[] = [];
  const balls: { m: THREE.Matrix4; c: string }[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const s of stalls) {
    const yaw = Math.atan2(s.dx, s.dz);
    const q = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    // Local x along the row, z towards the customers.
    const at = (x: number, y: number, z: number) =>
      new THREE.Vector3(x, y, z).applyQuaternion(q).add(new THREE.Vector3(s.x, 0, s.z));
    const box = (x: number, y: number, z: number, size: [number, number, number], c: string) =>
      boxes.push({ m: new THREE.Matrix4().compose(at(x, y, z), q, new THREE.Vector3(...size)), c });
    box(0, 0.03, 0.75, [1.9, 0.02, 1.25], TARPS[Math.floor(rand() * TARPS.length)]!);
    for (let k = 0; k < 6; k++) {
      const [c, r] = HEAPS[Math.floor(rand() * HEAPS.length)]!;
      const cx = -0.66 + (k % 3) * 0.66;
      const cz = 0.45 + Math.floor(k / 3) * 0.55;
      for (let i = 0; i < 26; i++) {
        const a = rand() * Math.PI * 2;
        const d = Math.sqrt(rand()) * 0.24;
        const p = at(cx + Math.cos(a) * d, 0.05 + (0.26 - d) * 0.55 * rand(), cz + Math.sin(a) * d);
        const size = r * (0.8 + rand() * 0.5);
        balls.push({
          m: new THREE.Matrix4().compose(p, q, new THREE.Vector3(size, size, size)),
          c,
        });
      }
    }
    box(-1.1, 0.14, 0.25, [0.42, 0.26, 0.42], '#A9834E');
    box(1.12, 0.12, 0.3, [0.3, 0.2, 0.3], '#5F6468');
    box(0, 0.13, -0.05, [0.36, 0.2, 0.3], '#7A6048');
  }
  const c = new THREE.Color();
  for (const [geo, list, name] of [
    [new THREE.BoxGeometry(1, 1, 1), boxes, 'market stalls'],
    [new THREE.IcosahedronGeometry(1, 1), balls, 'vegetables'],
  ] as const) {
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, p.m);
      mesh.setColorAt(i, c.set(p.c).multiplyScalar(0.85 + ((i * 7) % 10) * 0.03));
    });
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
