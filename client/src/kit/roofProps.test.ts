import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BuildingRecord } from '../world/phase0';
import { buildRoofProps } from './roofProps';

const square = (x0: number, z0: number, s: number) => [
  x0,
  z0,
  x0 + s,
  z0,
  x0 + s,
  z0 - s,
  x0,
  z0 - s,
];

const buildings: BuildingRecord[] = Array.from({ length: 60 }, (_, i) => ({
  id: `b${i}`,
  seed: i * 7919,
  floors: 3,
  h: 10,
  hs: 'gob25d',
  polys: [[square(i * 30, 0, 14)]],
  a: 'house',
}));

describe('roof props', () => {
  const group = buildRoofProps(buildings);

  it('instances props, a handful of draw calls for the whole city', () => {
    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.length).toBeLessThanOrEqual(14);
    for (const c of group.children) expect(c).toBeInstanceOf(THREE.InstancedMesh);
  });

  it('keeps props on the roof and inside the footprint', () => {
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const onWalls = new Set(['ac-units', 'drainpipes', 'unfinished-columns', 'bamboo']);
    for (const inst of group.children as THREE.InstancedMesh[]) {
      if (onWalls.has(inst.name) || !(inst instanceof THREE.InstancedMesh)) continue;
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        expect(p.y).toBeGreaterThanOrEqual(10);
        const b = Math.floor((p.x + 1) / 30);
        expect(p.x).toBeGreaterThanOrEqual(b * 30 - 0.5);
        expect(p.x).toBeLessThanOrEqual(b * 30 + 14.5);
      }
    }
  });

  it('gives sheds only a tin roof, and pavilions nothing', () => {
    const sheds = buildRoofProps(buildings.map((b) => ({ ...b, a: 'shed' as const })));
    expect(sheds.children.length).toBe(1);
    expect((sheds.children[0] as THREE.InstancedMesh).count).toBe(buildings.length);
    const plain = buildRoofProps(buildings.map((b) => ({ ...b, a: 'plain' as const })));
    expect(plain.children.length).toBe(0);
  });
});
