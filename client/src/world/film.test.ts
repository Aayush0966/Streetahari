import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { insideRing } from '../kit/facadeAtlas';
import { Film, SHOTS, shots } from './film';
import type { Phase0Data } from './phase0';

const stage = {
  river: { x: 1235, z: 306, dx: -0.47, dz: 0.88 },
  hills: true,
};

describe('film', () => {
  it('has every shot, and stays in the town without the river and the hills', () => {
    expect(shots(stage).map((s) => s.id)).toEqual([...SHOTS]);
    const town = shots({ river: null, hills: false });
    expect(town.map((s) => s.id)).toEqual(['chowk', 'pond', 'home']);
    expect(town.every((s) => Math.hypot(...s.path[0]!) < 1000)).toBe(true);
  });

  it('is short, and sees the pond from the air', () => {
    const all = shots(stage);
    expect(all.reduce((t, s) => t + s.seconds, 0)).toBeLessThan(80);
    const pond = all.find((s) => s.id === 'pond')!;
    expect(Math.min(...pond.path.map(([, y]) => y))).toBeGreaterThan(40);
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
    const film = new Film(shots(stage));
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
