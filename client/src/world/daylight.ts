import * as THREE from 'three';
import { moonPosition, skyDirection, sunPosition, type MoonState, type SkyBody } from './celestial';

/**
 * Light, sky and haze for one instant over Itahari: midday glare, the warm low sun of
 * the owner's afternoon captures, an orange-and-violet dusk, then moonlight and stars.
 * Pure: World.ts applies it to the lights, sky shader and fog.
 */

/** 0 by day, 1 in full night; shaders (lit windows, street lamps) read it. */
export const NIGHT = { value: 0 };
/** By moonlight the eye hardly sees green: every piece of open land follows this, or its edge shows. */
export const MOONLIT_GLSL = /* glsl */ `
uniform float uNight;
vec3 moonlit(vec3 land) {
  return mix(land, vec3(dot(land, vec3(0.3, 0.55, 0.15))) * 0.6, 0.72 * uNight);
}`;

export interface Daylight {
  sun: SkyBody;
  moon: MoonState;
  sunDir: THREE.Vector3;
  moonDir: THREE.Vector3;
  /** Direction the shadow-casting light comes from (the sun, or the moon at night). */
  keyDir: THREE.Vector3;
  keyColour: THREE.Color;
  keyIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  horizon: THREE.Color;
  envIntensity: number;
  exposure: number;
  /** 0 day … 1 night. */
  night: number;
  /** Street lamps and windows: people switch them on around sunset, long before it is dark. */
  lamps: number;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const C = (hex: string) => new THREE.Color(hex);

// Dust and smoke of the plain: the Terai sky is pale, and nearly white above the roofs.
const DAY = { top: C('#4A84BE'), mid: C('#A3C0D8'), horizon: C('#D9DDDB') };
const GOLD = { top: C('#5686BC'), mid: C('#B3C1CC'), horizon: C('#EBCDA2') };
const DUSK = { top: C('#2B3F73'), mid: C('#B07A86'), horizon: C('#F09A5E') };
const NIGHT_SKY = { top: C('#03060F'), mid: C('#0A1328'), horizon: C('#18233A') };

function blend(alt: number, key: 'top' | 'mid' | 'horizon', out: THREE.Color) {
  // Night below −12°, dusk around the horizon, gold to 20°, plain day above.
  if (alt <= -12) return out.copy(NIGHT_SKY[key]);
  if (alt < -2) return out.copy(NIGHT_SKY[key]).lerp(DUSK[key], smooth(-12, -2, alt));
  if (alt < 6) return out.copy(DUSK[key]).lerp(GOLD[key], smooth(-2, 6, alt));
  return out.copy(GOLD[key]).lerp(DAY[key], smooth(6, 30, alt));
}

export function daylightAt(date: Date): Daylight {
  const sun = sunPosition(date);
  const moon = moonPosition(date);
  const sunDir = skyDirection(sun);
  const moonDir = skyDirection(moon);
  const alt = sun.altitude;
  const day = smooth(-4, 10, alt);
  // Civil twilight stays bright enough to read the street; full night is moonlit blue.
  const dusk = smooth(-10, 2, alt);
  const night = 1 - smooth(-12, -1, alt);
  const lamps = 1 - smooth(-6, 0.8, alt);

  let keyDir: THREE.Vector3, keyColour: THREE.Color, keyIntensity: number;
  if (alt > -1.5 || moon.altitude < 2) {
    keyDir = sunDir.clone();
    // Deep orange at the horizon to warm white overhead.
    keyColour = C('#FF7A3A')
      .lerp(C('#FFC88E'), smooth(0, 14, alt))
      .lerp(C('#FFF1DE'), smooth(14, 45, alt));
    keyIntensity = 3.5 * smooth(-1.5, 8, alt);
  } else {
    keyDir = moonDir.clone();
    keyColour = C('#9DB4E6');
    keyIntensity = 1.1 * (0.3 + 0.7 * moon.fraction) * smooth(2, 15, moon.altitude) * night;
  }
  // Keep the shadow camera above the ground plane.
  if (keyDir.y < 0.06) keyDir.setY(0.06).normalize();

  return {
    sun,
    moon,
    sunDir,
    moonDir,
    keyDir,
    keyColour,
    keyIntensity,
    hemiSky: C('#7088C0').lerp(C('#9C8FB0'), dusk).lerp(C('#C9D9EC'), day),
    hemiGround: C('#3E3930').lerp(C('#A48D66'), Math.max(day, dusk * 0.6)),
    hemiIntensity: 1.35 + 0.15 * day,
    skyTop: blend(alt, 'top', new THREE.Color()),
    skyMid: blend(alt, 'mid', new THREE.Color()),
    horizon: blend(alt, 'horizon', new THREE.Color()),
    envIntensity: 0.25 + 0.65 * day,
    // The eye opens up as the sun goes down.
    exposure: 1.05 + 0.55 * night + 0.22 * (1 - night) * (1 - smooth(5, 22, alt)),
    night,
    lamps,
  };
}
