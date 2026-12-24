import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import { Bike, type BikeInput } from './bike';

const NOTHING: BikeInput = { throttle: 0, brake: 0, handbrake: false, steer: 0 };

function bikeIn(world = new CollisionWorld()) {
  const bike = new Bike({
    floor: (x, z, feet) => world.floorAt(x, z, feet, 0.25),
    clear: (x, z, feet) => world.resolve(x, z, feet, 0.25),
  });
  bike.place(0, 0, 0);
  const ride = (seconds: number, input: Partial<BikeInput>, each?: () => void) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      bike.update(1 / 60, { ...NOTHING, ...input });
      each?.();
    }
  };
  return { bike, ride };
}

describe('the motorbike', () => {
  it('pulls away through the gears like a 150', () => {
    const { bike, ride } = bikeIn();
    let to60 = 0;
    ride(20, { throttle: 1 }, () => {
      if (bike.kmh < 60) to60 += 1 / 60;
    });
    expect(to60).toBeGreaterThan(4);
    expect(to60).toBeLessThan(8);
    expect(bike.gear).toBe(5);
    expect(bike.kmh).toBeGreaterThan(80);
    expect(bike.kmh).toBeLessThan(115);
  });

  it('does not hunt between gears at a steady throttle', () => {
    for (const throttle of [0.25, 0.4, 0.6, 0.75, 1]) {
      const { bike, ride } = bikeIn();
      ride(40, { throttle });
      let changes = 0;
      ride(20, { throttle }, () => (changes += +bike.clunk));
      expect(changes, `throttle ${throttle}`).toBeLessThan(2);
    }
  });

  it('stops from 50 km/h in a believable distance and stays put', () => {
    const { bike, ride } = bikeIn();
    while (bike.kmh < 50) ride(1 / 60, { throttle: 1 });
    const from = bike.x;
    ride(4, { handbrake: true });
    expect(bike.speed).toBe(0);
    expect(bike.x - from).toBeGreaterThan(8);
    expect(bike.x - from).toBeLessThan(16);
    ride(2, {});
    expect(bike.speed).toBe(0);
  });

  it('walks backwards out of a corner', () => {
    const { bike, ride } = bikeIn();
    ride(3, { brake: 1 });
    expect(bike.x).toBeLessThan(-1);
    ride(1, {});
    expect(bike.speed).toBe(0);
  });

  it('turns right for right, leans into the bend, and less sharply at speed', () => {
    const radius = (throttle: number, seconds: number) => {
      const { bike, ride } = bikeIn();
      ride(seconds, { throttle });
      ride(0.8, { throttle: throttle * 0.6, steer: 1 });
      const [h, x, z] = [bike.heading, bike.x, bike.z];
      let run = 0;
      let [px, pz] = [x, z];
      ride(0.5, { throttle: throttle * 0.6, steer: 1 }, () => {
        run += Math.hypot(bike.x - px, bike.z - pz);
        [px, pz] = [bike.x, bike.z];
      });
      expect(bike.heading).toBeGreaterThan(h);
      expect(bike.z).toBeGreaterThan(z);
      expect(bike.lean).toBeGreaterThan(0.05);
      expect(bike.lean).toBeLessThan(0.75);
      return run / (bike.heading - h);
    };
    expect(radius(1, 1)).toBeLessThan(10);
    expect(radius(1, 8)).toBeGreaterThan(25);
  });

  it('stops at a wall, however fast, and slides along one it brushes', () => {
    const world = new CollisionWorld();
    world.addWall(60, -50, 60, 50, 0, 4);
    const head = bikeIn(world);
    let worst = 0;
    head.ride(8, { throttle: 1 }, () => (worst = Math.max(worst, head.bike.hit)));
    expect(head.bike.x).toBeLessThan(59.1);
    expect(worst).toBeGreaterThan(5);

    const side = new CollisionWorld();
    side.addWall(5, 1.6, 200, 1.6, 0, 4);
    const brush = bikeIn(side);
    brush.bike.place(0, 0, 0.12);
    brush.ride(4, { throttle: 0.8 });
    expect(brush.bike.x).toBeGreaterThan(15);
    expect(brush.bike.z).toBeLessThan(1.35);
  });

  it('climbs a kerb and comes down again', () => {
    const world = new CollisionWorld();
    world.addFloor([10, -5, 20, -5, 20, 5, 10, 5], 0.2);
    const { bike, ride } = bikeIn(world);
    let highest = 0;
    ride(6, { throttle: 0.6 }, () => (highest = Math.max(highest, bike.y)));
    expect(highest).toBeGreaterThan(0.18);
    expect(highest).toBeLessThan(0.3);
    expect(Math.abs(bike.y)).toBeLessThan(0.02);
  });
});
