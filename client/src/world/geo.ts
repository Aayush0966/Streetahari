/**
 * Local east-north-up (ENU) coordinates in metres, origin at Itahari Chowk.
 * Three.js convention used throughout: +x = east, +y = up, -z = north.
 *
 * The origin must match pipeline/config.yaml. Once the pipeline runs it writes
 * geo.json next to the tiles; switch to loading that instead of this constant.
 */
export const ORIGIN = {
  // Checked against the Mahendra × Koshi Highway junction in OSM (within ~10 m).
  lat: 26.663,
  lon: 87.2745,
} as const;

const EARTH_RADIUS_M = 6_378_137;
const DEG = Math.PI / 180;

/** Equirectangular approximation: accurate to centimetres over a few km. */
export function lonLatToLocal(lon: number, lat: number): { x: number; z: number } {
  const x = (lon - ORIGIN.lon) * DEG * EARTH_RADIUS_M * Math.cos(ORIGIN.lat * DEG);
  const north = (lat - ORIGIN.lat) * DEG * EARTH_RADIUS_M;
  return { x, z: -north };
}

export function localToLonLat(x: number, z: number): { lon: number; lat: number } {
  const lon = ORIGIN.lon + x / (EARTH_RADIUS_M * Math.cos(ORIGIN.lat * DEG)) / DEG;
  const lat = ORIGIN.lat + -z / EARTH_RADIUS_M / DEG;
  return { lon, lat };
}
