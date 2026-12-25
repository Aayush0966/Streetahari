import { asset } from '../kit/asset';
import type { Ring } from './phase0';

/**
 * The real places of the city, from open map data (pipeline/10_places.py): shops and offices
 * for the signboards, school yards and other grounds, fields, streams and canals.
 */

export type PlaceKind =
  'temple' | 'school' | 'health' | 'bank' | 'hotel' | 'food' | 'motor' | 'office' | 'shop';

export interface PlaceRecord {
  /** Name. */
  n: string;
  k: PlaceKind;
  x: number;
  z: number;
}

export type GroundKind = 'school' | 'hospital' | 'stadium' | 'pitch' | 'depot' | 'camp' | 'buses';

export interface GroundRecord {
  k: GroundKind;
  ring: Ring;
  n?: string;
}

export interface StreamRecord {
  /** Width of the water, metres. */
  w: number;
  pts: number[];
  n?: string;
}

export interface CityPlaces {
  places: PlaceRecord[];
  grounds: GroundRecord[];
  fields: Ring[];
  streams: StreamRecord[];
}

const NONE: CityPlaces = { places: [], grounds: [], fields: [], streams: [] };

/** The city also stands without them. */
export async function loadPlaces(signal?: AbortSignal): Promise<CityPlaces> {
  try {
    const res = await fetch(asset('/tiles/places.json'), { signal });
    return res.ok ? { ...NONE, ...((await res.json()) as CityPlaces) } : NONE;
  } catch (err) {
    if (!signal?.aborted) console.warn('the real places are not loaded; the city has none', err);
    return NONE;
  }
}
