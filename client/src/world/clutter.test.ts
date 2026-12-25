import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Clutter, floorOf, readProps, strew } from './clutter';
import { CollisionWorld } from './collision';
import type { RoadRecord } from './phase0';
import { TownIndex } from './townIndex';

const file = readFileSync(new URL('../../public/models/props.bin', import.meta.url));
const models = readProps(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer); // prettier-ignore

const roads = [{ id: 'r', w: 8, cls: 'secondary', pts: [100, 60, 300, 60] }] as unknown as RoadRecord[]; // prettier-ignore
const town = new TownIndex([{ polys: [[[100, 70, 300, 70, 300, 80, 100, 80]]] }], roads);
const lay = (extra: Partial<Parameters<typeof strew>[0]> = {}) =>
  strew({
    roads,
    town,
    collider: new CollisionWorld(),
    inTraffic: null,
    taken: [],
    floor: () => 0,
    ...extra,
  });
const soft = /grass|weeds|litter/;

describe('things on the street', () => {
  it('reads the models Blender wrote', () => {
    for (const [v0, vn, i0, n] of Object.values(models.parts)) {
      expect((v0 + vn) * 4).toBeLessThanOrEqual(models.position.length);
      const own = models.index.subarray(i0, i0 + n);
      expect(own.length).toBe(n);
      expect(Math.max(...own)).toBeLessThan(vn);
    }
  });

  it('puts the same things in the same places every time', () => {
    expect(lay()).toEqual(lay());
    expect(lay().filter((p) => !soft.test(p.kind)).length).toBeGreaterThan(8);
  });

  it('knows a model for all it puts out', () => {
    for (const p of lay()) expect(models.parts[p.kind], p.kind).toBeDefined();
  });

  it('keeps the road, the houses and the traffic lanes free', () => {
    const closed = (x: number) => x < 200;
    for (const p of lay({ inTraffic: closed }).filter((q) => !soft.test(q.kind))) {
      expect(town.building(p.x, p.z)).toBeNull();
      expect(Math.abs(p.z - 60)).toBeGreaterThan(4);
      expect(p.x).toBeGreaterThanOrEqual(200);
    }
  });

  it('leaves room around what already stands there', () => {
    const bike = lay().find((p) => !soft.test(p.kind))!;
    for (const p of lay({ taken: [bike] }).filter((q) => !soft.test(q.kind)))
      expect(Math.hypot(p.x - bike.x, p.z - bike.z)).toBeGreaterThan(1.1);
  });

  it('stands on the footway', () => {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 6));
    slab.position.set(20, 0.1, 20);
    const floor = floorOf([slab]);
    expect(floor(20, 20)).toBeCloseTo(0.2);
    expect(floor(30, 20)).toBe(0);
  });

  it('draws a block as one mesh, only when someone is near', () => {
    const clutter = new Clutter(models, lay());
    clutter.update(new THREE.Vector3(5000, 0, 5000), 100);
    expect(clutter.group.children).toHaveLength(0);
    clutter.update(new THREE.Vector3(200, 0, 60), 60);
    expect(clutter.group.children.length).toBeGreaterThan(0);
    clutter.dispose();
  });
});
