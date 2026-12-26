import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { mulberry32 } from '../kit/random';
import { LEFT_TURN_DIVIDERS } from '../kit/chowkJunction';
import { trimToCity } from '../world/cityBounds';
import type { Phase0Data } from '../world/phase0';
import { beyondTown, BikeRules } from './bikeRules';
import { buildRoutes, type Route } from './routes';
import { signalState } from './signals';
import { TrafficSim, VEHICLES } from './traffic';

const tile = JSON.parse(
  readFileSync(new URL('../../public/tiles/phase0.json', import.meta.url), 'utf8'),
) as Phase0Data;

describe('traffic through Itahari Chowk', () => {
  let routes: Route[];
  beforeAll(() => {
    routes = buildRoutes(trimToCity(tile).data.roads)!;
  });

  it('finds a route for all twelve movements', () => {
    expect(new Set(routes.map((r) => `${r.from}>${r.to}`)).size).toBe(12);
    for (const r of routes) {
      expect(r.stopAt).toBeGreaterThan(100);
      expect(r.clearAt).toBeGreaterThan(r.stopAt + 20);
      expect(r.path.length).toBeGreaterThan(r.clearAt + 100);
    }
  });

  it('keeps every route clear of the island and without kinks', () => {
    const a: [number, number] = [0, 0];
    const b: [number, number] = [0, 0];
    const c: [number, number] = [0, 0];
    for (const r of routes)
      for (let s = 3; s < r.path.length - 3; s++) {
        r.path.at(s - 3, a);
        r.path.at(s, b);
        r.path.at(s + 3, c);
        expect(Math.hypot(b[0] - 0.1, b[1] - 8.7)).toBeGreaterThan(3.35 + 1.3);
        const u = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const w = Math.atan2(c[1] - b[1], c[0] - b[0]);
        const turn = Math.abs(Math.atan2(Math.sin(w - u), Math.cos(w - u)));
        expect(turn, `${r.from}>${r.to} at ${s}`).toBeLessThan(0.75);
      }
  });

  it('drives on the left: oncoming lanes are always to the right', () => {
    const p: [number, number] = [0, 0];
    const q: [number, number] = [0, 0];
    for (const arm of ['north', 'east', 'south', 'west'] as const) {
      const inbound = routes.find((r) => r.from === arm)!;
      const outbound = routes.find((r) => r.to === arm)!;
      const s = inbound.stopAt - 30;
      inbound.path.at(s, p);
      inbound.path.at(s + 1, q);
      const dx = q[0] - p[0];
      const dz = q[1] - p[1];
      outbound.path.at(outbound.path.nearest(...p), q);
      const left = (q[0] - p[0]) * dz - (q[1] - p[1]) * dx;
      expect(left, arm).toBeLessThan(0);
    }
  });

  it('turns left only from the separate left-hand lane', () => {
    const left = ['north>east', 'east>south', 'south>west', 'west>north'];
    const p: [number, number] = [0, 0];
    for (const r of routes) expect(r.free, `${r.from}>${r.to}`).toBe(left.includes(`${r.from}>${r.to}`));
    // Nobody drives through the ropes: the turning lane runs outside them, the rest inside.
    const ropes = Object.values(LEFT_TURN_DIVIDERS);
    for (const r of routes) {
      let near = Infinity;
      let where = '';
      for (let s = 0; s < r.path.length; s++) {
        r.path.at(s, p);
        for (const rope of ropes)
          for (let i = 1; i < rope.length; i++) {
            const [ax, az] = rope[i - 1]!;
            const [bx, bz] = rope[i]!;
            const len2 = (bx - ax) ** 2 + (bz - az) ** 2;
            const t = Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - az) * (bz - az)) / len2));
            const d = Math.hypot(p[0] - ax - (bx - ax) * t, p[1] - az - (bz - az) * t);
            if (d < near) [near, where] = [d, p.map((v) => v.toFixed(1)).join()];
          }
      }
      expect(near, `${r.from}>${r.to} at ${where}`).toBeGreaterThan(1.1);
    }
  });

  it('keeps the left lanes moving on red and gives way to people crossing', () => {
    const route = routes.find((r) => r.from === 'north' && r.to === 'east')!;
    const run = (from: number) => {
      const sim = new TrafficSim(routes, 0, mulberry32(3));
      const v = new TrafficSim(routes, 1, mulberry32(3)).vehicles[0]!;
      sim.vehicles.push(v);
      sim.place(v, route, route.stopAt - 30);
      for (let t = 0; t < 8; t += 0.05) sim.step(0.05, from + t);
      return v.s > route.stopAt;
    };
    let red = 0;
    while (signalState(red).vehicle.south !== 'green') red++;
    let walk = 0;
    while (signalState(walk).walk !== 'walk') walk++;
    expect(run(red)).toBe(true);
    expect(run(walk)).toBe(false);
  });

  it('runs for minutes without overlaps, red-light running or gridlock', () => {
    const sim = new TrafficSim(routes, 60, mulberry32(7));
    const dt = 1 / 20;
    let trips = 0;
    let overlaps = 0;
    let samples = 0;
    const was = sim.vehicles.map((v) => ({ entered: v.entered, parked: v.parked }));
    for (let t = 0; t < 240; t += dt) {
      sim.step(dt, t);
      const lights = signalState(t).vehicle;
      sim.vehicles.forEach((v, i) => {
        const before = was[i]!;
        if (!before.parked && v.parked) trips++;
        if (before.entered === Infinity && v.entered !== Infinity && v.s < v.route.clearAt)
          expect(v.route.free ? 'free' : lights[v.route.from], `vehicle ${i} at ${t.toFixed(1)} s`).not.toBe('red');
        before.entered = v.entered;
        before.parked = v.parked;
      });
      if (Math.round(t / dt) % 10) continue;
      const live = sim.vehicles.filter((v) => !v.parked);
      for (const a of live)
        for (const b of live) {
          if (a.id >= b.id) continue;
          samples++;
          if (Math.hypot(a.x - b.x, a.z - b.z) < VEHICLES[a.kind].half + VEHICLES[b.kind].half)
            overlaps++;
        }
    }
    expect(trips).toBeGreaterThan(40); // a road is a good kilometre long
    expect(overlaps / samples).toBeLessThan(0.0002);
  }, 30_000); // four simulated minutes take a while on a busy machine

  it('stops for someone standing in the road', () => {
    const sim = new TrafficSim(routes, 0, mulberry32(1));
    const route = routes.find((r) => r.from === 'east')!;
    const car = new TrafficSim(routes, 1, mulberry32(1)).vehicles[0]!;
    sim.vehicles.push(car);
    sim.place(car, route, 40);
    const [x, z] = route.path.at(75, [0, 0]);
    sim.walker = { x, z, r: 0.3 };
    for (let t = 0; t < 20; t += 0.05) sim.step(0.05, 0);
    expect(car.speed).toBeLessThan(0.1);
    expect(car.s + VEHICLES[car.kind].length / 2).toBeLessThan(75);
  });

  it('follows the visitor on the motorbike instead of driving into them', () => {
    const sim = new TrafficSim(routes, 0, mulberry32(1));
    const route = routes.find((r) => r.from === 'east')!;
    const car = new TrafficSim(routes, 1, mulberry32(1)).vehicles[0]!;
    sim.vehicles.push(car);
    sim.place(car, route, 40);
    let s = 70;
    const a: [number, number] = [0, 0];
    const b: [number, number] = [0, 0];
    for (let t = 0; t < 30; t += 0.05) {
      s += 5 * 0.05;
      route.path.at(s, a);
      route.path.at(s + 1, b);
      sim.rider = [{ x: a[0], z: a[1], r: 0.4, vx: 5 * (b[0] - a[0]), vz: 5 * (b[1] - a[1]) }];
      sim.step(0.05, 0);
      expect(car.s + VEHICLES[car.kind].length / 2).toBeLessThan(s - 0.4);
    }
    expect(car.speed).toBeGreaterThan(4);
    expect(car.speed).toBeLessThan(6);
  });

  describe('riding rules', () => {
    const north = () => routes.find((r) => r.from === 'south' && r.to === 'north' && !r.free)!;
    /** Ride along a route, or back against it, and collect what the rider is told. */
    const ride = (from: number, to: number, clock: number) => {
      const rules = new BikeRules(routes);
      const heard = new Set<string>();
      const way = Math.sign(to - from);
      const a: [number, number] = [0, 0];
    const b: [number, number] = [0, 0];
      for (let s = from; way * (to - s) > 0; s += way * 0.4) {
        north().path.at(s, a);
        north().path.at(s + way, b);
        const at = { x: a[0], z: a[1], dx: b[0] - a[0], dz: b[1] - a[1], speed: 8 };
        const note = rules.watch(0.05, clock, at);
        if (note) heard.add(note);
      }
      return [...heard];
    };
    const when = (aspect: string) => {
      let t = 0;
      while (signalState(t).vehicle.south !== aspect) t += 0.5;
      return t + 0.5;
    };

    it('says nothing to someone who keeps left and goes on green', () => {
      const { stopAt } = north();
      expect(ride(stopAt - 200, stopAt + 5, when('green'))).toEqual([]);
    });
    it('notices a red light', () => {
      const { stopAt } = north();
      expect(ride(stopAt - 60, stopAt + 5, when('red'))).toEqual(['redLight']);
    });
    it('notices the wrong side of the road', () => {
      const { stopAt } = north();
      expect(ride(stopAt - 20, stopAt - 150, when('green'))).toEqual(['wrongSide']);
    });
    it('knows where the town ends', () => {
      expect(beyondTown(0, 0)).toBe(0);
      expect(beyondTown(0, 700)).toBe(0);
      expect(beyondTown(0, 1200)).toBeGreaterThan(100);
    });
  });
});
