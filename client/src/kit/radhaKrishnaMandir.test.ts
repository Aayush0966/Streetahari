import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { buildRadhaKrishnaMandir } from './radhaKrishnaMandir';

/** The temple and the puja market in front (phase0 tile, Dec 2026). */
const rec = (id: string, ring: number[], h: number): BuildingRecord =>
  ({
    id,
    seed: 1,
    floors: 2,
    h,
    hs: 'gob25d',
    polys: [[ring]],
    a: 'house',
  }) as unknown as BuildingRecord;
const BUILDINGS = [
  rec(
    '15fa99cd-temple',
    [103.0, 348.7, 93.9, 346.8, 90.4, 363.5, 97.2, 364.9, 99.4, 354.3, 101.7, 354.7],
    8,
  ),
  rec(
    'b64d4b86-market',
    [87.1, 346.2, 74.2, 346.4, 74.5, 367.5, 84.5, 367.4, 84.4, 354.1, 87.2, 354.1],
    3,
  ),
  rec('dd11a549-neighbour', [78.2, 375.9, 101.8, 376.2, 101.9, 368.1, 78.3, 367.8], 4),
];

describe('Shree Radha Krishna Shiva Mandir', () => {
  const built = buildRadhaKrishnaMandir(BUILDINGS, new THREE.Texture(), new CollisionWorld())!;

  it('replaces the temple and the market, not the neighbours', () => {
    expect([...built.replaced].sort()).toEqual(['15fa99cd-temple', 'b64d4b86-market']);
  });

  it('rises to the shikhara flag and stays on its block', () => {
    const box = new THREE.Box3().setFromObject(built.group);
    expect(box.max.y).toBeGreaterThan(14);
    expect(box.max.y).toBeLessThan(20);
    expect(box.min.x).toBeGreaterThan(68);
    expect(box.max.x).toBeLessThan(116);
    expect(built.top).toBeGreaterThan(14);
  });
});
