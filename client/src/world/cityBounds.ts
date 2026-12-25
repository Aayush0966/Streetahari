import * as THREE from 'three';
import { insideRing } from '../kit/facadeAtlas';
import type { AreaRecord, BuildingRecord, Phase0Data, RoadRecord } from './phase0';

/**
 * How much of Itahari is modelled: about a kilometre from the chowk on every side (the
 * owner's wish, Dec 2026), from the army ground in the north to the paddy fields in the
 * south-east, the bus park in the west and Budhi Khola in the east. The town ends on a
 * rounded, slightly irregular line, then comes the real land from the satellite, with its
 * real roads and trees (outskirts.ts).
 *
 * The middle, out to Aitabare Path, Golden Chowk, Itahari Mall and Pathibhara Mandir, was
 * surveyed by eye and has hand-built streets (`coreDistance`).
 */
type Limits = Readonly<Record<'north' | 'south' | 'east' | 'west', number>>;
const CITY_LIMITS: Limits = { north: -985, south: 1000, east: 1010, west: -1035 };
const CORE_LIMITS: Limits = { north: -234, south: 338, east: 382, west: -252 };
const SHAPE = 3.2; // superellipse exponent: rounded corners, straight-ish sides
/** Fringe width, as a fraction of the city radius, where small houses still stand. */
const FRINGE = 0.06;

function reach(l: Limits, x: number, z: number) {
  const u = x / (x >= 0 ? l.east : -l.west);
  const w = z / (z >= 0 ? l.south : -l.north);
  const d = (Math.abs(u) ** SHAPE + Math.abs(w) ** SHAPE) ** (1 / SHAPE);
  // Low-frequency wobble so the edge reads as a grown town, not a stencil.
  const a = Math.atan2(z, x);
  return (
    d *
    (1 + 0.045 * Math.sin(3 * a + 0.7) + 0.03 * Math.sin(7 * a + 2.1) + 0.015 * Math.sin(13 * a))
  );
}

/** 0 at the chowk, 1 on the city edge, >1 outside. */
export const cityDistance = (x: number, z: number) => reach(CITY_LIMITS, x, z);

/** The same for the surveyed middle of town. */
export const coreDistance = (x: number, z: number) => reach(CORE_LIMITS, x, z);

/**
 * Where walking and riding end. Dharan, the hills and all the country round are a view: only
 * the town has ground made to stand on, and past it you would sink under the forest.
 */
export const TOWN_EDGE = 1.05;

export const inTown = (x: number, z: number) => cityDistance(x, z) <= TOWN_EDGE;

/** (x, z), or the last spot of the town on the way there from the chowk. */
export function holdInTown(x: number, z: number, edge = TOWN_EDGE): [number, number] {
  const d = cityDistance(x, z); // grows in step with the distance from the chowk
  return d <= edge ? [x, z] : [(x * edge) / d, (z * edge) / d];
}

function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function centroid(ring: readonly number[]): [number, number] {
  let x = 0,
    z = 0;
  for (let i = 0; i < ring.length; i += 2) {
    x += ring[i]!;
    z += ring[i + 1]!;
  }
  const n = ring.length / 2;
  return [x / n, z / n];
}

export function keepBuilding(b: BuildingRecord) {
  const ring = b.polys[0]?.[0];
  if (!ring) return false;
  const d = cityDistance(...centroid(ring));
  if (d <= 1) return true;
  if (d > 1 + FRINGE || b.floors > 3 || b.lm) return false;
  // Thinning houses: about half survive just past the edge, none at the fringe's end.
  return hash(b.id) < 0.55 * (1 - (d - 1) / FRINGE);
}

/**
 * Landmarks the map draws as one building although it is a compound: the outline is a slab
 * over the real buildings, which are mapped inside it. Returns outline id → those buildings.
 */
export function compounds(buildings: readonly BuildingRecord[]) {
  const out = new Map<string, Set<string>>();
  for (const b of buildings) {
    const ring = b.polys[0]?.[0];
    if (!b.lm || !ring || b.floors > 1) continue;
    const inside = buildings.filter((o) => {
      const r = o.polys[0]?.[0];
      return o !== b && r && insideRing(...centroid(r), ring);
    });
    if (inside.length > 2) out.set(b.id, new Set(inside.map((o) => o.id)));
  }
  return out;
}

/** Keep the parts of a polyline with `distance` <= limit (edge points interpolated). */
export function clipPolyline(
  pts: readonly number[],
  limit: number,
  distance = cityDistance,
): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  const inside = (i: number) => distance(pts[i]!, pts[i + 1]!) <= limit;
  const edge = (i: number, j: number) => {
    let a = 0,
      b = 1;
    const ai = inside(i);
    for (let k = 0; k < 18; k++) {
      const m = (a + b) / 2;
      const x = pts[i]! + (pts[j]! - pts[i]!) * m,
        z = pts[i + 1]! + (pts[j + 1]! - pts[i + 1]!) * m;
      if (distance(x, z) <= limit === ai) a = m;
      else b = m;
    }
    const m = (a + b) / 2;
    return [pts[i]! + (pts[j]! - pts[i]!) * m, pts[i + 1]! + (pts[j + 1]! - pts[i + 1]!) * m];
  };
  for (let i = 0; i < pts.length; i += 2) {
    const inNow = inside(i);
    if (i > 0 && inNow !== inside(i - 2)) {
      run.push(...edge(i - 2, i));
      if (!inNow) {
        runs.push(run);
        run = [];
      }
    }
    if (inNow) run.push(pts[i]!, pts[i + 1]!);
  }
  if (run.length) runs.push(run);
  return runs.filter((r) => r.length >= 4);
}

const HIGHWAYS = new Set(['trunk', 'primary']);

function clipRoads(
  roads: readonly RoadRecord[],
  minorLimit: number,
  highwayLimit: number,
  distance = cityDistance,
) {
  return roads.flatMap((r) =>
    clipPolyline(r.pts, HIGHWAYS.has(r.cls) ? highwayLimit : minorLimit, distance).map((pts) => ({
      ...r,
      pts,
    })),
  );
}

export interface TrimmedCity {
  data: Phase0Data;
  /** Roads inside the edge only: street life and clutter stay in town. */
  townRoads: RoadRecord[];
  /** Those of the surveyed middle, which has its own street furniture. */
  coreRoads: RoadRecord[];
}

export function trimToCity(data: Phase0Data): TrimmedCity {
  const keepArea = (a: AreaRecord) => {
    const ring = a.polys[0]?.[0];
    return !!ring && cityDistance(...centroid(ring)) <= 1.15;
  };
  const yards = compounds(data.buildings);
  const within = new Set([...yards.values()].flatMap((ids) => [...ids]));
  const known = new Set(data.buildings.filter((b) => yards.has(b.id)).map((b) => b.lm));
  return {
    data: {
      ...data,
      // A landmark compound is worth the few steps past the edge of town.
      buildings: data.buildings.filter(
        (b) => !yards.has(b.id) && (within.has(b.id) || keepBuilding(b)),
      ),
      roads: clipRoads(data.roads, 1.4, 2.6),
      areas: data.areas.filter(keepArea),
      landmarks: data.landmarks.filter(
        (lm) => cityDistance(lm.x, lm.z) <= 1.08 || known.has(lm.id),
      ),
    },
    townRoads: clipRoads(data.roads, 1.0, 1.0),
    coreRoads: clipRoads(data.roads, 1.0, 1.0, coreDistance),
  };
}

// ---------------------------------------------------------------- town ground and countryside

const EARTH = new THREE.Color('#B9AE8C');
const VERGE = new THREE.Color('#A3A070');
const FIELD = new THREE.Color('#7E8F4E');

/** Vertex tint for the town plane: dusty earth fading through scrub to the fields. */
export function townGroundColour(x: number, z: number, out = new THREE.Color()) {
  const d = cityDistance(x, z);
  if (d <= 0.97) return out.copy(EARTH);
  if (d <= 1.12) return out.copy(EARTH).lerp(VERGE, (d - 0.97) / 0.15);
  return out.copy(VERGE).lerp(FIELD, Math.min(1, (d - 1.12) / 0.14));
}
