import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../world/collision';
import type { BuildingRecord } from '../world/phase0';
import { BAZAAR_BOARDS, buildBishalBazaar } from './bishalBazaar';
import { packBoards } from './aitabareBoards';

/** Mapped footprints of the bazaar, the CG block and two Galli lots (phase0 tile, Dec 2026). */
const rec = (id: string, ring: number[], h: number): BuildingRecord =>
  ({
    id,
    seed: 1,
    floors: 3,
    h,
    hs: 'gob25d',
    polys: [[ring]],
    a: 'shop',
  }) as unknown as BuildingRecord;
const BUILDINGS = [
  rec(
    '29d38f52-bazaar',
    [
      -119.4, -116.8, -125.3, -117.3, -126.4, -103.8, -128.1, -104.0, -132.7, -50.9, -112.0, -49.2,
      -106.5, -112.3, -119.7, -113.5,
    ],
    6,
  ),
  rec('f9b8c54e-cg', [-87.1, -124.8, -99.4, -125.8, -106.0, -47.0, -93.7, -45.9], 11.5),
  rec('6b2cd297-galli-west', [-95.7, 22.0, -95.3, 11.5, -104.3, 11.1, -104.7, 21.6], 10.5),
  rec('3cf6f1d7-galli-east', [-80.2, 28.7, -92.2, 28.5, -92.3, 36.2, -80.3, 36.4], 14),
  rec('bb6b0923-kiosk', [-94.1, 4.5, -104.2, 4.1, -104.4, 9.1, -94.3, 9.5], 2),
  rec('e04c49b6-far', [-133.4, 16.8, -138.6, 16.8, -138.5, 22.5, -133.3, 22.4], 3),
];

describe('Bishal Bazaar, CG building and National Galli', () => {
  const col = new CollisionWorld();
  const built = buildBishalBazaar(BUILDINGS, new THREE.Texture(), col);

  it('replaces the bazaar, the CG block and the Galli frontages, not kiosks or far lots', () => {
    expect([...built.replaced].sort()).toEqual([
      '29d38f52-bazaar',
      '3cf6f1d7-galli-east',
      '6b2cd297-galli-west',
      'f9b8c54e-cg',
    ]);
  });

  it('stays near its lots and below the CG parapet height plus roof props', () => {
    const box = new THREE.Box3().setFromObject(built.group);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.5);
    expect(box.max.y).toBeLessThan(20);
    expect(box.min.x).toBeGreaterThan(-140);
    expect(box.max.x).toBeLessThan(-75);
  });

  it('fits every board in the atlas at a legible scale', () => {
    expect(packBoards(BAZAAR_BOARDS).scale).toBeGreaterThanOrEqual(60);
  });
});
