import * as THREE from 'three';

/**
 * Where the sun and moon stand over Itahari at a given instant. Low-precision ephemeris
 * (V. Agafonkin's SunCalc, after Astronomical Algorithms): good to a fraction of a degree,
 * far finer than a pixel of shadow. `Date` is an absolute instant, so the sky matches
 * Itahari whatever time zone the viewer's computer is set to.
 */

const ITAHARI = { lat: 26.663, lon: 87.2745 } as const;
const ITAHARI_TZ = 'Asia/Kathmandu';

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

const toDays = (date: Date) => date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;
const rightAscension = (l: number, b: number) =>
  Math.atan2(Math.sin(l) * Math.cos(OBLIQUITY) - Math.tan(b) * Math.sin(OBLIQUITY), Math.cos(l));
const declination = (l: number, b: number) =>
  Math.asin(Math.sin(b) * Math.cos(OBLIQUITY) + Math.cos(b) * Math.sin(OBLIQUITY) * Math.sin(l));
const siderealTime = (d: number, lw: number) => RAD * (280.16 + 360.9856235 * d) - lw;

function sunCoords(d: number) {
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  return { dec: declination(L, 0), ra: rightAscension(L, 0) };
}

function moonCoords(d: number) {
  const L = RAD * (218.316 + 13.176396 * d);
  const M = RAD * (134.963 + 13.064993 * d);
  const F = RAD * (93.272 + 13.22935 * d);
  const l = L + RAD * 6.289 * Math.sin(M);
  const b = RAD * 5.128 * Math.sin(F);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: 385001 - 20905 * Math.cos(M) };
}

export interface SkyBody {
  /** Degrees above the horizon (negative below). */
  altitude: number;
  /** Compass bearing in degrees, clockwise from north. */
  bearing: number;
}

function horizontal(H: number, dec: number): SkyBody {
  const phi = RAD * ITAHARI.lat;
  const alt = Math.asin(
    Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H),
  );
  // Azimuth from south, westward; +180° turns it into a compass bearing.
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  return { altitude: alt / RAD, bearing: (((az / RAD + 180) % 360) + 360) % 360 };
}

export function sunPosition(date: Date): SkyBody {
  const d = toDays(date);
  const c = sunCoords(d);
  return horizontal(siderealTime(d, -RAD * ITAHARI.lon) - c.ra, c.dec);
}

export interface MoonState extends SkyBody {
  /** Lit fraction of the disc, 0 (new) to 1 (full). */
  fraction: number;
  /** 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
  phase: number;
}

export function moonPosition(date: Date): MoonState {
  const d = toDays(date);
  const m = moonCoords(d);
  const body = horizontal(siderealTime(d, -RAD * ITAHARI.lon) - m.ra, m.dec);
  const s = sunCoords(d);
  const sdist = 149598000;
  const phi = Math.acos(
    Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra),
  );
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(
    Math.cos(s.dec) * Math.sin(s.ra - m.ra),
    Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra),
  );
  return {
    ...body,
    fraction: (1 + Math.cos(inc)) / 2,
    phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI,
  };
}

/** Unit vector in scene space (x east, y up, z south) towards a body. */
export function skyDirection(body: SkyBody, out = new THREE.Vector3()) {
  const alt = body.altitude * RAD,
    b = body.bearing * RAD;
  return out.set(Math.sin(b) * Math.cos(alt), Math.sin(alt), -Math.cos(b) * Math.cos(alt));
}

/** Wall-clock time in Itahari, e.g. "18:42". */
export function itahariClock(date: Date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: ITAHARI_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

/** Minutes past local midnight in Itahari (UTC+05:45, no daylight saving). */
export function itahariMinutes(date: Date) {
  return (((Math.floor(date.valueOf() / 60000) + 345) % 1440) + 1440) % 1440;
}

/** The same Itahari calendar day as `date`, at `minutes` past local midnight. */
export function atItahariMinutes(date: Date, minutes: number) {
  return new Date(
    date.valueOf() + (minutes - itahariMinutes(date)) * 60000 - (date.valueOf() % 60000),
  );
}
