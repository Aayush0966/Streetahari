import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { VEHICLES, type VehicleKind } from '../sim/traffic';
import { curve } from './coachwork';
import { COLOURS, fleet, MODELS, SEATS, vehicle, type Model } from './vehicles';

const kinds = Object.keys(MODELS) as VehicleKind[];
const all = kinds.flatMap((kind) => MODELS[kind].map((model) => [model, kind] as const));

const box = (g: THREE.BufferGeometry) =>
  new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);

describe('a coachbuilder’s curve', () => {
  it('goes through its points and never beyond them', () => {
    const f = curve([
      [0, 1],
      [1, 1],
      [1.2, 2],
      [3, 2.1],
    ]);
    expect(f(-1)).toBe(1);
    expect(f(1.2)).toBeCloseTo(2);
    expect(f(9)).toBe(2.1);
    for (let x = 0; x < 3; x += 0.05) {
      expect(f(x)).toBeGreaterThanOrEqual(1);
      expect(f(x)).toBeLessThanOrEqual(2.1);
    }
  });
});

describe.each(all)('%s', (model: Model, kind) => {
  const { near, far } = vehicle(model);

  it('stands on the road and keeps to the size the traffic gives it', () => {
    const { length, half } = VEHICLES[kind];
    for (const g of [near, far]) {
      const { min, max } = box(g);
      expect(Math.abs(min.y)).toBeLessThan(0.03);
      expect(max.x - min.x).toBeLessThan(length + 0.35);
      expect(max.x - min.x).toBeGreaterThan(length * 0.8);
      // Mirrors may stick out.
      expect(Math.max(max.z, -min.z)).toBeLessThan(half + 0.24);
    }
  });

  it('is light enough for a laptop, and far lighter across the street', () => {
    const triangles = (g: THREE.BufferGeometry) => g.getAttribute('position').count / 3;
    expect(triangles(near)).toBeLessThan(6000);
    expect(triangles(far)).toBeLessThan(1200);
  });

  it('has sound numbers all over', () => {
    for (const g of [near, far])
      for (const [name, a] of Object.entries(g.attributes))
        expect((a.array as Float32Array).every(Number.isFinite), name).toBe(true);
    const n = near.getAttribute('normal');
    for (let i = 0; i < n.count; i += 7)
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 1);
  });

  it('rolls on wheels that touch the ground, the front ones steering', () => {
    const w = near.getAttribute('aWheel');
    const p = near.getAttribute('position');
    const axles = new Map<string, number>();
    for (let i = 0; i < w.count; i++) {
      const r = w.getY(i);
      if (!r) continue;
      const key = `${w.getX(i).toFixed(2)},${w.getZ(i).toFixed(2)}`;
      axles.set(key, Math.min(axles.get(key) ?? 9, p.getY(i)));
      // Nothing that turns reaches further out than the tyre.
      expect(Math.hypot(p.getX(i) - w.getX(i), p.getY(i) - r)).toBeLessThan(r + 0.002);
      if (w.getW(i)) expect(w.getX(i)).toBeGreaterThan(0);
    }
    expect(axles.size).toBeGreaterThanOrEqual(kind === 'bike' ? 2 : kind === 'tempo' ? 3 : 4);
    for (const low of axles.values()) expect(low).toBeLessThan(0.02);
  });

  it('comes in its own colours, as many as needed', () => {
    expect(COLOURS[model].length).toBeGreaterThan(2);
    const { mesh, drive } = fleet(model, 'far', 5);
    expect(drive.count).toBe(5);
    expect(mesh.count).toBe(0);
    expect(mesh.geometry.getAttribute('position')).toBe(far.getAttribute('position'));
  });
});

it('seats the driver in front, inside, under the roof', () => {
  for (const [model, seats] of Object.entries(SEATS)) {
    const { max, min } = box(vehicle(model as Model).near);
    expect(seats[0]!.x).toBe(Math.max(...seats.map((s) => s.x)));
    for (const s of seats) {
      expect(s.x).toBeGreaterThan(min.x + 0.2);
      expect(Math.abs(s.z) + 0.25).toBeLessThan(max.z);
      expect(s.y + 0.5 + 0.92).toBeLessThan(max.y + 0.05);
    }
  }
});
