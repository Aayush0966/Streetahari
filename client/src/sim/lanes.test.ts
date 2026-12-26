import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../kit/random';
import { LaneSim } from './lanes';
import { VEHICLES } from './traffic';

/** A grid of lanes, 60 m apart. */
const grid = () => {
  const lanes = [];
  for (let i = -8; i <= 8; i++) {
    const [h, v]: number[][] = [[], []];
    for (let k = -8; k <= 8; k++) {
      h!.push(k * 60, i * 60);
      v!.push(i * 60, k * 60);
    }
    lanes.push({ pts: h!, w: 5 }, { pts: v!, w: 5 });
  }
  return lanes;
};
const off = (v: number) => Math.abs(v - Math.round(v / 60) * 60);

describe('traffic in the lanes', () => {
  const sim = new LaneSim(grid(), 34, 100, mulberry32(4));
  const run = (secs: number, x = 0, z = 0) => {
    for (let t = 0; t < secs; t += 0.05) sim.step(0.05, x, z);
  };

  it('is about at once, on the roads and round the visitor', () => {
    run(0.1);
    run(1);
    const out = sim.vehicles.filter((v) => !v.parked);
    expect(out.length).toBeGreaterThan(25);
    for (const v of out) {
      expect(Math.min(off(v.x), off(v.z))).toBeLessThan(2.4);
      expect(Math.hypot(v.x, v.z)).toBeLessThan(330);
    }
  });

  it('keeps left and keeps moving', () => {
    let right = 0;
    let seen = 0;
    const before = sim.vehicles.map((v) => [v.x, v.z] as const);
    for (let k = 0; k < 40; k++) {
      run(1);
      for (const v of sim.vehicles) {
        if (v.parked || Math.abs(v.dx) < 0.98 || off(v.x) < 12) continue;
        seen++;
        // Heading east, left is north (smaller z).
        if ((v.z - Math.round(v.z / 60) * 60) * v.dx > 0.2) right++;
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(right / seen).toBeLessThan(0.02);
    const moved = sim.vehicles.filter(
      (v, i) => Math.hypot(v.x - before[i]![0], v.z - before[i]![1]) > 15,
    );
    expect(moved.length).toBeGreaterThan(20);
  });

  it('comes and goes only where nobody looks', () => {
    // Someone who sees everything within 200 m.
    const eyes = new LaneSim(grid(), 34, 100, mulberry32(9));
    eyes.step(0.05, 0, 0);
    eyes.seen = (x, z) => Math.hypot(x, z) < 200;
    let was = eyes.vehicles.map((v) => ({ ...v }));
    for (let t = 0; t < 240; t += 0.05) {
      if (t > 120) eyes.busy = 0.3;
      eyes.step(0.05, 0, 0);
      eyes.vehicles.forEach((v, i) => {
        const w = was[i]!;
        if (t < 2) return; // the first are there from the start
        if (v.parked !== w.parked) expect(Math.hypot((v.parked ? w : v).x, (v.parked ? w : v).z)).toBeGreaterThan(195);
        if (!v.parked && !w.parked) expect(Math.hypot(v.x - w.x, v.z - w.z)).toBeLessThan(1.2);
      });
      was = eyes.vehicles.map((v) => ({ ...v }));
    }
  });

  it('stops for someone in the way', () => {
    const v = sim.vehicles.find((o) => !o.parked && o.speed > 2 && o.fade === 1)!;
    sim.walker = { x: v.x + v.dx * 9, z: v.z + v.dz * 9, r: 0.35 };
    run(3);
    if (!v.parked)
      expect(Math.hypot(v.x - sim.walker.x, v.z - sim.walker.z)).toBeGreaterThan(
        VEHICLES[v.kind].half + 0.3,
      );
    sim.walker = null;
  });

  it('follows the visitor to another part of town, and thins out at night', () => {
    run(1, 300, 240);
    const out = sim.vehicles.filter((v) => !v.parked);
    expect(out.length).toBeGreaterThan(18);
    run(4, 300, 240);
    for (const v of sim.vehicles)
      if (!v.parked) expect(Math.hypot(v.x - 300, v.z - 240)).toBeLessThan(330);
    sim.busy = 0.2;
    run(4, 300, 240);
    expect(sim.vehicles.filter((v) => !v.parked).length).toBeLessThan(12);
  });
});
