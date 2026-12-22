import * as THREE from 'three';
import { WEATHER_NAMES, type WeatherName } from './moods';
import { AIR, AIR_GLSL, airUniforms } from './atmosphere';
import type { Daylight } from './daylight';

/**
 * Weather over the Terai: clear, a monsoon downpour that leaves the roads shining, or the
 * dense winter fog that sits on the plain from December to January. Everything eases from
 * one to the next, and the ground dries slowly after rain.
 */
export { WEATHER_NAMES as WEATHERS };
export type Weather = WeatherName;

const DROPS = 5200;
const BOX = new THREE.Vector3(34, 20, 34); // the rain falls in this box round the camera

/** Fog distances (m): on the street and from the air, by how thick the weather is. */
const HAZE = {
  rain: { street: [18, 420], air: [120, 3400] },
  fog: { street: [3, 95], air: [30, 760] },
} as const;

const mix = THREE.MathUtils.lerp;

export class WeatherShow {
  /** Falling rain; follows the camera. */
  readonly rain: THREE.Mesh;
  private target: Weather = 'clear';
  /** Each 0–1. */
  readonly now = { rain: 0, fog: 0, wet: 0 };
  private readonly at = { value: new THREE.Vector3() };
  private readonly grey = new THREE.Color();

  constructor() {
    const rand = (i: number, k: number) => {
      const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(DROPS * 4);
    for (let i = 0; i < DROPS; i++) for (let k = 0; k < 4; k++) seeds[i * 4 + k] = rand(i, k);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uAt: this.at },
      vertexShader: /* glsl */ `
        ${AIR_GLSL}
        uniform vec3 uAt;
        attribute vec4 aSeed;
        varying float vA;
        void main() {
          vec3 box = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)});
          vec3 fall = vec3(1.1, -11.0 - 4.0 * aSeed.w, 0.5);
          // Each drop keeps its place in the world while it falls; the box wraps round you.
          vec3 p = aSeed.xyz * box + fall * uTime;
          p = mod(p - uAt + box * 0.5, box) + uAt - box * 0.5;
          vec3 toEye = cameraPosition - p;
          vec3 along = normalize(fall);
          vec3 side = normalize(cross(along, toEye));
          float d = length(toEye);
          float wide = 0.0035 + d * 0.0006;
          vec3 v = p + side * position.x * wide - along * position.y * (0.35 + 0.4 * aSeed.w);
          vA = step(aSeed.w * 0.9, uRain) * smoothstep(0.7, 2.5, d) * (1.0 - smoothstep(12.0, 17.0, d)) * (0.35 + 0.65 * position.y) * step(0.02, v.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(v, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${AIR_GLSL}
        varying float vA;
        void main() {
          gl_FragColor = vec4(uSkyLow * 1.05 + 0.05, vA * 0.34);
          #include <colorspace_fragment>
        }`,
    });
    airUniforms(mat.uniforms);
    this.rain = new THREE.Mesh(g, mat);
    this.rain.name = 'rain';
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 8;
    this.rain.visible = false;
  }

  get kind() {
    return this.target;
  }

  /** `settle` skips the change-over, for links that open in the rain. */
  set(kind: Weather, settle = false) {
    this.target = kind;
    if (settle) {
      this.now.rain = this.now.wet = +(kind === 'rain');
      this.now.fog = +(kind === 'fog');
    }
  }

  /** Returns true while the sky is still changing. */
  update(dt: number, camera: THREE.Vector3) {
    const n = this.now;
    const towards = (v: number, to: number, seconds: number) =>
      v + THREE.MathUtils.clamp(to - v, -dt / seconds, dt / seconds);
    const before = n.rain + n.fog * 2;
    n.rain = towards(n.rain, +(this.target === 'rain'), 3.5);
    n.fog = towards(n.fog, +(this.target === 'fog'), 4);
    n.wet = towards(n.wet, this.target === 'rain' ? 1 : 0, this.target === 'rain' ? 5 : 26);
    AIR.rain.value = n.rain;
    AIR.wet.value = Math.max(n.wet, n.fog * 0.12);
    this.rain.visible = n.rain > 0.01 && camera.y < 260;
    this.at.value.copy(camera);
    return Math.abs(before - n.rain - n.fog * 2) > 1e-6;
  }

  /** Fog [near, far] for the clear-day distances given. */
  haze(clear: readonly [number, number], street: boolean): [number, number] {
    let [near, far] = clear;
    for (const k of ['rain', 'fog'] as const) {
      const [a, b] = HAZE[k][street ? 'street' : 'air'];
      near = mix(near, Math.min(a, near), this.now[k]);
      far = mix(far, Math.min(b, far), Math.sqrt(this.now[k]));
    }
    return [near, far];
  }

  /** Overcast light: grey sky, soft shadows, everything a little darker. */
  tint(L: Daylight): Daylight {
    const { rain, fog } = this.now;
    if (rain + fog < 0.001) return L;
    const day = 1 - L.night;
    const cover = Math.max(rain, fog * 0.92);
    const shade = (c: THREE.Color, hex: string, by: number) => {
      const lum = 0.35 + 0.65 * day;
      c.lerp(this.grey.set(hex).multiplyScalar(day * lum + (1 - day) * 0.06), by);
    };
    for (const [c, storm, mist] of [
      [L.skyTop, '#7F8A94', '#C9CBC8'],
      [L.skyMid, '#99A2A8', '#CDCEC9'],
      [L.horizon, '#A9AFB0', '#CFCFC8'],
    ] as const) {
      shade(c, storm, rain * 0.94);
      shade(c, mist, fog * 0.96);
    }
    L.keyIntensity *= 1 - 0.9 * cover;
    L.keyColour.lerp(this.grey.set('#ffffff'), cover * 0.6 * day);
    L.hemiSky.lerp(this.grey.set('#C4CDD4'), cover * 0.7 * day);
    L.hemiIntensity *= 1 + 0.15 * cover * day;
    L.envIntensity *= 1 - 0.12 * cover;
    return L;
  }
}
