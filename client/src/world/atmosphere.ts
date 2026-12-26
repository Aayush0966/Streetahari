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

/**
 * Air between you and things far off, in place of three.js's straight-line fog: it thickens
 * gently, turns the middle distance blue, and only the very far goes all the way to the
 * colour of the horizon. A material may define FOG_LIFT to stand clear of it (hilltops).
 */
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float fogReach = max(0.0, (vFogDepth - fogNear) / (fogFar - fogNear));
  float fogFactor = 1.0 - exp(-fogReach * (1.05 + 4.2 * fogReach * fogReach * fogReach));
  #ifdef FOG_LIFT
    fogFactor *= FOG_LIFT;
  #endif
  vec3 fogAir = mix(fogColor * vec3(0.66, 0.86, 1.16), fogColor, smoothstep(0.3, 1.0, fogFactor));
  #ifdef FOG_TINT
    fogAir = FOG_TINT;
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogAir, fogFactor);
#endif`;
