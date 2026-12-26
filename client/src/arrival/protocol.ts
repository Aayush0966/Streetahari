import type { Clock } from './path';

/**
 * What Apogee and the city in its frame say to each other. Like path.ts this file is the same
 * in both repositories. Every hand-over waits for one of these, never for a timer.
 */
export const PROTOCOL = 1;

/** How far the city has come. Each is said once, in this order. */
export const SIGNALS = [
  /** Everything the view from the air needs has been downloaded. */
  'assets-ready',
  /** Land, roads, water and hills stand. */
  'terrain-ready',
  /** So do the buildings; shaders are made and everything is on the graphics card. */
  'aerial-view-ready',
  /** The city has drawn a picture of the flight. */
  'first-frame-rendered',
  /** Detailed streets and houses are in and the visitor can go anywhere. */
  'interactive-ready',
  /** Traffic, people, animals and small things too. */
  'full-world-ready',
] as const;
export type Signal = (typeof SIGNALS)[number];

export type FromCity =
  | { city: 'hello'; protocol: number }
  | { city: 'signal'; name: Signal }
  /** A picture of this moment of the flight is on the screen. */
  | { city: 'drawn'; s: number }
  /** The camera came to rest over the chowk. */
  | { city: 'landed' }
  /** The visitor is on the way out; this is where, once a frame. */
  | { city: 'leaving'; clock: Clock }
  | { city: 'parked' }
  | { city: 'error'; message: string };

export type FromApogee =
  | { apogee: 'hello'; protocol: number }
  /** Build in small bites: something else is being drawn. */
  | { apogee: 'gentle'; on: boolean }
  /** Where the flight is. After the one marked `last` the city flies on by itself. */
  | { apogee: 'clock'; clock: Clock; clouds: boolean; last: boolean }
  /** Rise and leave, as if the visitor had zoomed all the way out. */
  | { apogee: 'leave' }
  /** Nobody sees the city any more: stop drawing, keep everything. */
  | { apogee: 'park' };
