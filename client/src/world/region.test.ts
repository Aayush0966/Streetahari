import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { cityDistance } from './cityBounds';
import { Festivals } from './festivals';
import { Khola } from './khola';
import type { Phase0Data } from './phase0';
import { Pokhari, shore } from './pokhari';
import { along, RegionData, type RegionDoc } from './region';

const file = (name: string) => readFileSync(new URL(`../../public/tiles/${name}`, import.meta.url));
const doc = JSON.parse(file('region.json').toString()) as RegionDoc;
const plain = inflateSync(file('region.bin'));
const region = new RegionData(
  doc,
  plain.buffer.slice(plain.byteOffset, plain.byteOffset + plain.byteLength) as ArrayBuffer,
);
const place = (id: string) => doc.places.find((p) => p.id === id)!;

describe('the country north of the town', () => {
  it('rises from the plain over Dharan to Bhedetar', () => {
    expect(region.height(0, 0)).toBe(0);
    const [dharan, bhedetar] = [place('dharan'), place('bhedetar')];
    const low = region.height(dharan.x, dharan.z);
    expect(low).toBeGreaterThan(120);
    expect(low).toBeLessThan(450);
    expect(region.height(bhedetar.x, bhedetar.z)).toBeGreaterThan(1200);
  });

  it('has jungle on both sides of the highway between Itahari and Dharan', () => {
    let wood = 0;
    const road = along(doc.highway, 100).filter((p) => p.z < -11000 && p.z > -13500);
    for (const p of road)
      for (const side of [-1, 1])
        wood += region.wood(p.x - p.dz * 160 * side, p.z + p.dx * 160 * side);
    expect(wood / road.length / 2).toBeGreaterThan(0.8);
    // And none in the middle of the town.
    expect(region.wood(0, 0)).toBeLessThan(0.3);
  });

  it('leads the highway from the chowk to Bhedetar', () => {
    const { highway } = doc;
    expect(Math.hypot(highway[0]!, highway[1]!)).toBeLessThan(60);
    const { x, z } = place('bhedetar');
    expect(Math.hypot(highway.at(-2)! - x, highway.at(-1)! - z)).toBeLessThan(400);
  });
});

describe('Chhath', () => {
  const khola = new Khola(doc.khola, doc.bridge, { value: 0 }, false);
  const city = JSON.parse(file('phase0.json').toString()) as Phase0Data;
  const pond = city.areas.find((a) => a.kind === 'water')!.polys[0]![0]!;
  const people = new Festivals([], khola.banks, []).people.filter((p) => p.role === 'chhath');

  it('is kept on the Budhi Khola, not at the pond', () => {
    expect(people.length).toBeGreaterThan(200);
    for (const p of people) {
      expect(Math.hypot(p.x - khola.heart.x, p.z - khola.heart.z)).toBeLessThan(110);
      expect(Math.hypot(p.x - pond[0]!, p.z - pond[1]!)).toBeGreaterThan(700);
    }
    expect(cityDistance(khola.heart.x, khola.heart.z)).toBeGreaterThan(1);
  });

  it('faces the water from both banks and stays above the sand', () => {
    for (const b of khola.banks) {
      const toHeart = (khola.heart.x - b.x) * b.nx + (khola.heart.z - b.z) * b.nz;
      if (Math.hypot(b.x - khola.heart.x, b.z - khola.heart.z) < 25)
        expect(toHeart).toBeGreaterThan(0);
      expect(b.rise(1)).toBeLessThanOrEqual(b.rise(3));
      expect(b.rise(6)).toBeGreaterThan(0);
    }
    expect(khola.banks.some((b) => b.quay)).toBe(true);
  });

  it('leaves the pond its garden, inside the mapped edge', () => {
    const edge = shore(pond, 2);
    const middle = { x: 275, z: -12 };
    const inwards = edge.filter((e) => (middle.x - e.x) * e.nx + (middle.z - e.z) * e.nz > 0);
    expect(inwards.length / edge.length).toBeGreaterThan(0.85);
    const garden = new Pokhari(pond, 0.06, () => false, middle);
    expect(garden.lamps.length).toBeGreaterThan(8);
    garden.update(0.1, { x: 270, y: 10, z: 0 } as never);
    expect(garden.group.visible).toBe(true);
  });
});
