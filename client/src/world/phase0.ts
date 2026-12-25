import { asset } from '../kit/asset';

/** Phase 0 city data: one JSON file written by pipeline/export_phase0.py. */

export type Ring = number[]; // flat [x0, z0, x1, z1, ...], no closing point
type PolygonRings = Ring[]; // [outer, ...holes]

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
  /** Wall colour override (hex), e.g. from a landmark photo. */
  paint?: string;
  /** Landmark id when this building is part of one. */
  lm?: string;
  /** Roof shape override; default is the Terai flat roof. */
  roof?: 'pyramid';
  /** Facade archetype from pipeline/05_classify.py. */
  a?: 'house' | 'shop' | 'modern' | 'shed' | 'plain';
}

export interface AreaRecord {
  kind: 'water' | 'asphalt' | 'garden';
  polys: PolygonRings[];
}

export interface LandmarkRecord {
  id: string;
  en: string;
  ne?: string;
  kind: string;
  /** from_data | from_photo | needs_check — see pipeline/overrides/landmarks.yaml. */
  status: string;
  x: number;
  z: number;
  /** Height of its tallest building, for placing the label. */
  top: number;
  /** Hand-built model placed at (x, z), e.g. 'itahari_chowk'. */
  monument?: string;
  /** Places beyond the town (north.ts): ground height, and how far off their name shows. */
  y?: number;
  range?: readonly [number, number];
  /** Where to look at it from: metres back and up, and the bearing to stand at. */
  view?: { back: number; up: number; from: number };
}

export interface RoadRecord {
  /** What it is made of, where the map says so. */
  s?: 'paved' | 'earth';
  cls: string;
  /** Width in metres. */
  w: number;
  pts: number[]; // flat [x0, z0, x1, z1, ...]
}

export interface Phase0Data {
  version: 2;
  origin: { lat: number; lon: number };
  attribution: string;
  buildings: BuildingRecord[];
  roads: RoadRecord[];
  areas: AreaRecord[];
  landmarks: LandmarkRecord[];
}

const PHASE0_URL = '/tiles/phase0.json';

export class MissingCityDataError extends Error {}

export async function loadPhase0(url = PHASE0_URL, signal?: AbortSignal): Promise<Phase0Data> {
  const res = await fetch(asset(url), { signal });
  // Vite's dev server answers unknown paths with index.html, so check the type too.
  const isJson = res.headers.get('content-type')?.includes('json');
  if (res.status === 404 || (res.ok && !isJson)) {
    throw new MissingCityDataError(`${url} not found`);
  }
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const data = (await res.json()) as Phase0Data;
  if (data.version !== 2 || !Array.isArray(data.buildings) || !Array.isArray(data.roads)) {
    throw new Error(`${url}: unexpected format (re-run pipeline/export_phase0.py)`);
  }
  data.areas ??= [];
  data.landmarks ??= [];
  return data;
}
