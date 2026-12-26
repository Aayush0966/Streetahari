import { asset } from '../kit/asset';

/**
 * Real recordings, one after the other in one file: where each starts and how long it is, in
 * seconds. Birds and insects go round without a seam. All are CC0 or public domain; the README
 * names who made them.
 */
export const CLIPS = {
  birds: [0.4, 44],
  insects: [45.3, 36],
  pass1: [81.9, 14.5],
  pass2: [96.7, 14.5],
  horn1: [111.5, 0.45],
  horn2: [112.25, 0.71],
  dog1: [113.26, 0.28],
  dog2: [113.84, 0.33],
  dog3: [114.47, 0.29],
} as const satisfies Record<string, readonly [number, number]>;
export type Clip = keyof typeof CLIPS;

/** Nothing in the file is higher than this many samples a second can hold: a third less memory. */
const RATE = 32000;

/** Fetched once the visitor may hear it, so it never holds up the city. */
export async function loadClips(): Promise<AudioBuffer> {
  const res = await fetch(asset('/sound/city.mp3'));
  if (!res.ok) throw new Error(`sound: ${res.status}`);
  return new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer());
}
