import { describe, expect, it } from 'vitest';
import { Film, SHOTS, shots } from './film';

const stage = { market: { x: 10, z: 60, dx: 1, dz: 0 } };

describe('film', () => {
  it('has every shot, and leaves out the market when there is none', () => {
    expect(shots(stage).map((s) => s.id)).toEqual([...SHOTS]);
    expect(shots({ market: null }).some((s) => s.id === 'market')).toBe(false);
  });

  it('runs through to the end, fading in and out', () => {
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

  it('stands still while paused and can skip', () => {
    const film = new Film(shots(stage));
    film.playing = false;
    const before = film.position.clone();
    film.step(2);
    expect(film.position.equals(before)).toBe(true);
    expect(film.go(1)).toBe(true);
    expect(film.shot.id).toBe('chowk');
  });
});
