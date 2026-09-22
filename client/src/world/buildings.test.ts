import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBuildingsMesh, buildingGeometry, footprintShape } from './buildings';
import type { BuildingRecord } from './phase0';

// 10 m × 6 m box, east of the origin and north of it (z is -north).
const square = [10, -10, 20, -10, 20, -16, 10, -16];
const building = (over: Partial<BuildingRecord> = {}): BuildingRecord => ({
  id: 'b1',
  seed: 42,
  floors: 3,
  h: 9,
  hs: 'placeholder',
  polys: [[square]],
  ...over,
});

describe('footprintShape', () => {
  it('maps world z to shape north and keeps holes', () => {
    const shape = footprintShape([square, [12, -12, 14, -12, 14, -14, 12, -14]]);
    expect(shape.getPoints()[0]!.toArray()).toEqual([10, 10]);
    expect(shape.holes).toHaveLength(1);
  });
});

describe('buildingGeometry', () => {
  it('extrudes the footprint upward to the building height, in place', () => {
    const [geo] = buildingGeometry(building());
    geo!.computeBoundingBox();
    const box = geo!.boundingBox!;
    expect(box.min.y).toBeCloseTo(0);
    expect(box.max.y).toBeCloseTo(9);
    expect([box.min.x, box.max.x]).toEqual([10, 20]);
    expect([box.min.z, box.max.z]).toEqual([-16, -10]);
  });

  it('colours roofs differently from walls', () => {
    const [geo] = buildingGeometry(building());
    const normal = geo!.getAttribute('normal');
    const colour = geo!.getAttribute('color');
    const roof = new Set<string>();
    const wall = new Set<string>();
    for (let i = 0; i < normal.count; i++) {
      const key = [colour.getX(i), colour.getY(i), colour.getZ(i)].join();
      (normal.getY(i) > 0.5 ? roof : normal.getY(i) < -0.5 ? new Set() : wall).add(key);
    }
    expect(roof.size).toBe(1);
    expect(wall.size).toBe(1);
    expect([...roof][0]).not.toBe([...wall][0]);
  });

  it('makes one part per polygon of a multipolygon building', () => {
    const far = square.map((v, i) => (i % 2 === 0 ? v + 50 : v));
    expect(buildingGeometry(building({ polys: [[square], [far]] }))).toHaveLength(2);
  });
});

describe('buildBuildingsMesh', () => {
  it('merges every building into one mesh', () => {
    const mesh = buildBuildingsMesh([building(), building({ id: 'b2', seed: 7, h: 3 })]);
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.geometry.getAttribute('color')).toBeDefined();
    expect(mesh.castShadow).toBe(true);
  });
});

describe('pyramid roof', () => {
  it('rises from the eaves to a point above the footprint centre, facing up', () => {
    const [walls, roof] = buildingGeometry(building({ roof: 'pyramid', h: 4.5 }));
    expect(walls).toBeDefined();
    roof!.computeBoundingBox();
    expect(roof!.boundingBox!.min.y).toBeCloseTo(4.5);
    expect(roof!.boundingBox!.max.y).toBeCloseTo(7);
    // Overhang: wider than the 10 m wall.
    expect(roof!.boundingBox!.max.x - roof!.boundingBox!.min.x).toBeGreaterThan(10);
    const normals = roof!.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });
});

describe('facade attributes', () => {
  it('tags every vertex with height, floor height, archetype and seed', () => {
    const [geo] = buildingGeometry(building({ a: 'shop', h: 12, seed: 1234 }));
    const facade = geo!.getAttribute('aFacade');
    const u = geo!.getAttribute('aWallU');
    expect(facade.itemSize).toBe(4);
    expect(u.count).toBe(facade.count);
    expect([facade.getX(0), facade.getZ(0)]).toEqual([12, 1]); // shop = 1
    // Four whole storeys under a 0.9 m parapet.
    expect(facade.getY(0)).toBeCloseTo((12 - 0.9) / 4);
    expect(facade.getW(0)).toBeCloseTo(0.234);
  });

  it('runs wall u along the wall in metres', () => {
    const [geo] = buildingGeometry(building());
    const u = geo!.getAttribute('aWallU');
    let max = -Infinity;
    let min = Infinity;
    for (let i = 0; i < u.count; i++) {
      max = Math.max(max, u.getX(i));
      min = Math.min(min, u.getX(i));
    }
    expect(max - min).toBeGreaterThanOrEqual(6); // the box is 10 m × 6 m
  });
});
