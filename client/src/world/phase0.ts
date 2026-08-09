/** Phase 0 city data: one JSON file written by pipeline/export_phase0.py. */

export type Ring = number[]; // flat [x0, z0, x1, z1, ...], no closing point
export type PolygonRings = Ring[]; // [outer, ...holes]

export interface BuildingRecord {
  id: string;
  seed: number;
  floors: number;
  /** Height in metres. */
  h: number;
  /**
   * Height source: gob25d | gob25d_low (Google Open Buildings 2.5D) | mapped_height |
   * mapped_floors (OSM) | placeholder; later also survey and user_fix.
   */
  hs: string;
  polys: PolygonRings[];
}

export interface RoadRecord {
  cls: string;
  /** Width in metres. */
  w: number;
  pts: number[]; // flat [x0, z0, x1, z1, ...]
}

export interface Phase0Data {
  version: 1;
  origin: { lat: number; lon: number };
  attribution: string;
  buildings: BuildingRecord[];
  roads: RoadRecord[];
}

export const PHASE0_URL = '/tiles/phase0.json';

export class MissingCityDataError extends Error {}

export async function loadPhase0(url = PHASE0_URL, signal?: AbortSignal): Promise<Phase0Data> {
  const res = await fetch(url, { signal });
  // Vite's dev server answers unknown paths with index.html, so check the type too.
  const isJson = res.headers.get('content-type')?.includes('json');
  if (res.status === 404 || (res.ok && !isJson)) {
    throw new MissingCityDataError(`${url} not found`);
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const data = (await res.json()) as Phase0Data;
  if (data.version !== 1 || !Array.isArray(data.buildings) || !Array.isArray(data.roads)) {
    throw new Error(`${url}: unexpected format`);
  }
  return data;
}
