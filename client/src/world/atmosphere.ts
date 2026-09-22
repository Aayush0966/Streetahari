import * as THREE from 'three';

/**
 * Values the whole scene shares through shader uniforms: the clock, the sky's colours, the
 * weather and the festivals. World.ts writes them once a frame; materials only read them.
 */
export const AIR = {
  /** Seconds since the page opened. */
  time: { value: 0 },
  /** Itahari time of day in hours, 0–24. */
  hour: { value: 12 },
  sunDir: { value: new THREE.Vector3(-0.6, 0.6, 0.5).normalize() },
  /** 1 in full sun, 0 under cloud or at night: how hard small shadows are drawn. */
  sunPower: { value: 1 },
  skyTop: { value: new THREE.Color('#4F86C6') },
  skyLow: { value: new THREE.Color('#DCD3BF') },
  /** 0 dry … 1 streaming wet. Follows the rain and dries slowly. */
  wet: { value: 0 },
  rain: { value: 0 },
  /** 0 … 1: coloured powder on the ground, and lamps and garlands on the houses. */
  holi: { value: 0 },
  tihar: { value: 0 },
};

/** GLSL uniforms for the values above; pair with `airUniforms`. */
export const AIR_GLSL = /* glsl */ `
uniform float uTime;
uniform float uHour;
uniform vec3 uSunDir;
uniform float uSunPower;
uniform vec3 uSkyTop;
uniform vec3 uSkyLow;
uniform float uWet;
uniform float uRain;
uniform float uHoli;
uniform float uTihar;
vec3 airSky(vec3 d) { return mix(uSkyLow, uSkyTop, smoothstep(0.0, 0.6, d.y)); }
`;

export function airUniforms(uniforms: Record<string, THREE.IUniform>) {
  uniforms.uTime = AIR.time;
  uniforms.uHour = AIR.hour;
  uniforms.uSunDir = AIR.sunDir;
  uniforms.uSunPower = AIR.sunPower;
  uniforms.uSkyTop = AIR.skyTop;
  uniforms.uSkyLow = AIR.skyLow;
  uniforms.uWet = AIR.wet;
  uniforms.uRain = AIR.rain;
  uniforms.uHoli = AIR.holi;
  uniforms.uTihar = AIR.tihar;
}
