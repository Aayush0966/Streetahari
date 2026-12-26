import { asset } from '../kit/asset';

/**
 * Real recordings, one after the other in one file: where each starts and how long it is, in
 * seconds. All are CC0 (public domain): from OpenGameArt and, through the FSD50K set, from
 * Freesound; collected in the npm package game-sound-effects.
 */
export const CLIPS = {
  voices: [0.1, 15.05],
  night: [15.45, 15.05],
  dog1: [30.8, 0.31],
  dog2: [31.41, 0.37],
  dog3: [32.08, 0.34],
  dog4: [32.72, 0.26],
  dog5: [33.28, 0.29],
} as const satisfies Record<string, readonly [number, number]>;
export type Clip = keyof typeof CLIPS;

/** Fetched once the visitor may hear it, so it never holds up the city. */
export async function loadClips(ctx: BaseAudioContext): Promise<AudioBuffer> {
  const res = await fetch(asset('/sound/city.mp3'));
  if (!res.ok) throw new Error(`sound: ${res.status}`);
  return ctx.decodeAudioData(await res.arrayBuffer());
}
