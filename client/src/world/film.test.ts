import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { insideRing } from '../kit/facadeAtlas';
import { Film, SHOTS, shots } from './film';
import type { Phase0Data } from './phase0';

const stage = {
  market: { x: 10, z: 60, dx: 1, dz: 0 },
  river: { x: 1235, z: 306, dx: -0.47, dz: 0.88 },
  ground: () => 0,
};

describe('film', () => {
  it('has every shot, and leaves out the market when there is none', () => {
    expect(shots(stage).map((s) => s.id)).toEqual([...SHOTS]);
    expect(shots({ ...stage, market: null }).some((s) => s.id === 'market')).toBe(false);
    // Without the river and the hills it stays in the town.
    const town = shots({ market: null, river: null, ground: null });
    expect(town.map((s) => s.id)).not.toContain('chhath');
    expect(town.every((s) => Math.hypot(...s.path[0]!) < 1000)).toBe(true);
  });

  it('comes out of the dark, melts from shot to shot and runs to the end', () => {
    const film = new Film(shots(stage));
    expect(film.light).toBe(0);
    let next = 0;
    let state: ReturnType<Film['step']> = null;
    for (let i = 0; i < 4000 && state !== 'end'; i++) {
      state = film.step(0.05);
      if (state === 'next') next++;
      expect(film.position.y).toBeGreaterThan(0.8);
    }
    expect(state).toBe('end');
    expect(next).toBe(SHOTS.length - 1);
  });

  it('never flies through a building', () => {
    const file = new URL('../../public/tiles/phase0.json', import.meta.url);
    const { buildings } = JSON.parse(readFileSync(file).toString()) as Phase0Data;
    // The market's place is made up here; its shot is set from the stalls in the town.
    const film = new Film(shots({ ...stage, market: null }));
    for (let state = film.step(0); state !== 'end'; state = film.step(0.1)) {
      const { x, y, z } = film.position;
      const hit = buildings.find(
        (b) => y < (b.h || 9) && b.polys.some((rings) => insideRing(x, z, rings[0]!)),
      );
      expect(hit, `${film.shot.id} at ${film.hour.toFixed(2)} h`).toBeUndefined();
    }
  });

  it('stands still while paused and can skip', () => {
    const film = new Film(shots(stage));
    film.playing = false;
    const before = film.position.clone();
    film.step(2);
    expect(film.position.equals(before)).toBe(true);
    expect(film.go(1)).toBe(true);
    expect(film.shot.id).toBe(SHOTS[1]);
  });
});
