import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import { FILM_SECONDS, SCENES } from './loadingFilm';

const file = (name: string) => new URL(`../../public/loading/${name}`, import.meta.url);

describe('the film shown while the city loads', () => {
  it('names each scene in turn, before it ends', () => {
    expect(SCENES[0]![0]).toBe(0);
    SCENES.forEach(([from, key], i) => {
      expect(en[key], key).toBeTruthy();
      expect(from).toBeLessThan(FILM_SECONDS);
      if (i) expect(from).toBeGreaterThan(SCENES[i - 1]![0]);
    });
  });

  it('is light enough not to hold up the city itself', () => {
    expect(statSync(file('poster.jpg')).size).toBeLessThan(120_000);
    expect(statSync(file('film.mp4')).size).toBeLessThan(2_600_000);
  });

  it('starts before it has arrived whole', () => {
    const mp4 = readFileSync(file('film.mp4'));
    expect(mp4.indexOf('moov')).toBeLessThan(mp4.indexOf('mdat'));
  });
});
