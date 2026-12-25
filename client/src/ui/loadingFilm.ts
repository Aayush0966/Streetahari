import type { Key } from '../i18n';

/**
 * The film shown while the city loads (public/loading/): a day in and around Itahari, recorded
 * in the city itself from the shots of its own film (world/film.ts). Each scene melts into the
 * next, and the last into the first. Here: from which second on it shows what.
 */
export const SCENES: readonly (readonly [number, Key])[] = [
  [0, 'film.himal'],
  [2.3, 'film.chowk'],
  [4.9, 'film.jhadi'],
  [7.5, 'film.bhedetar'],
  [10.1, 'film.tower'],
  [12.7, 'film.chhath'],
  [15.3, 'film.lamps'],
  [18, 'film.home'],
];
export const FILM_SECONDS = 20.9;
