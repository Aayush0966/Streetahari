import { asset } from '../kit/asset';
import type { Tin } from '../kit/housePlan';

/**
 * Measured extras (pipeline/06_surroundings.py): real trees, roof colours, the year each
 * building appeared, and the land round the town. The city still opens without them.
 */
export interface CityExtras {
  version: 1;
  years: number[];
  /** Building id → first year it stands. Absent: already there in the first year. */
  built: Record<string, number>;
  /** Building id → [year it grew, metres gained]. */
  raised: Record<string, [number, number]>;
  roofs: Record<string, Tin>;
  /** Flat [x, z, height, crown radius] in decimetres. */
  trees: number[];
  farTrees: number[];
  barriers: ['wall' | 'fence', ...number[]][];
  /** [width, x, z, x, z, …] in decimetres. */
  roads: number[][];
}

const EMPTY: CityExtras = {
  version: 1,
  years: [],
  built: {},
  raised: {},
  roofs: {},
  trees: [],
  farTrees: [],
  barriers: [],
  roads: [],
};

export async function loadExtras(signal?: AbortSignal): Promise<CityExtras> {
  try {
    const res = await fetch(asset('/tiles/extras.json'), { signal });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return EMPTY;
    const data = (await res.json()) as CityExtras;
    return data.version === 1 ? { ...EMPTY, ...data } : EMPTY;
  } catch (err) {
    if (!signal?.aborted) console.warn('extras not loaded; the city opens without them', err);
    return EMPTY;
  }
}
