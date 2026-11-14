import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { buildPoliceStation } from './policeStation';

/** The mapped footprints round the Area Police Office (phase0 tile, Dec 2026). */
const rec = (id: string, ring: number[], h: number): BuildingRecord =>
  ({
    id,
    seed: 1,
    floors: 2,
    h,
    hs: 'osm',
    polys: [[ring]],
    a: 'shop',
  }) as unknown as BuildingRecord;
const BUILDINGS = [
  rec('6b6ffe4e-police', [274.8, 50.0, 266.1, 49.4, 265.6, 56.4, 274.2, 57.0], 9),
  rec('dda393aa-notice', [282.3, 51.0, 280.1, 67.1, 286.3, 67.9, 288.4, 51.8], 6),
  rec('48722df8-shed', [267.2, 67.8, 267.9, 64.4, 264.7, 63.8, 264.0, 67.1], 3),
  rec('02bc9880-neighbour', [301.4, 71.3, 304.1, 50.9, 290.4, 49.1, 287.6, 69.4], 7),
];

describe('Area Police Office', () => {
  const col = new CollisionWorld();
  const built = buildPoliceStation(BUILDINGS, new THREE.Texture(), col)!;
  const box = new THREE.Box3().setFromObject(built.group);

  it('replaces the barracks, the notice block and the forecourt shed, nothing else', () => {
    expect([...built.replaced].sort()).toEqual([
      '48722df8-shed',
      '6b6ffe4e-police',
      'dda393aa-notice',
    ]);
  });

  it('stays on its lots and the forecourt, below the barrack roof ridge', () => {
    expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
    expect(box.max.y).toBeLessThan(16); // the tall forecourt tree
    expect(box.min.x).toBeGreaterThan(255);
    expect(box.max.x).toBeLessThan(296);
    expect(box.min.z).toBeGreaterThan(38);
    expect(box.max.z).toBeLessThan(80); // north edge of the Mahendra Highway
  });

  it('puts the name panel in the gap between the two blocks, facing the highway', () => {
    // The entrance pillars block walking; the opening between them does not.
    expect(col.move(280.3, 60, 0, -4, 0, false)[1]).toBeLessThan(57);
    expect(col.move(277, 60, 0, -4, 0, false)[1]).toBeGreaterThan(57);
  });

  it('bakes into a handful of meshes', () => {
    let meshes = 0,
      triangles = 0;
    built.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      const g = o.geometry as THREE.BufferGeometry;
      triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    expect(meshes).toBeLessThanOrEqual(6);
    expect(triangles).toBeLessThan(40_000);
  });
});
