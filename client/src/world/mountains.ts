import * as THREE from 'three';
import type { Daylight } from './daylight';
import type { RegionData } from './region';

/**
 * The horizon from Itahari: range behind range up to the snow wall of the eastern
 * Himalaya, with Everest, Lhotse and Makalu north-north-west and Kanchenjunga
 * north-north-east. The shapes are the real ones, ray-cast from the elevation model into a
 * strip by compass bearing (pipeline/08_region.py), drawn taller than they stand, as the eye
 * remembers them on a clear winter morning.
 *
 * The strip rides with the camera and is painted right after the sky, so it never fights
 * with the hills in front (region.ts). It is lit by the same sun or moon as the town: long
 * shadows in the gullies, pink alpenglow at dusk, silver under the moon.
 */

const RADIUS = 1000;
/** How far away the ranges stand, for how they sink as the camera climbs. */
const AWAY = 120_000;
/** The strip carries on below its picture, as haze, for views from high up. */
const FOOT = -16;
const RAD = Math.PI / 180;

export class Mountains {
  readonly group = new THREE.Group();
  private readonly uniforms = {
    uStrip: { value: null as THREE.Texture | null },
    uSkyline: { value: null as THREE.Texture | null },
    uSpan: { value: new THREE.Vector4() },
    uKeyDir: { value: new THREE.Vector3(0, 1, 0) },
    uKey: { value: new THREE.Color() },
    uSky: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uHaze: { value: new THREE.Color() },
    uMist: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uNight: { value: 0 },
    /** 1: lost behind rain or fog. */
    uVeil: { value: 0 },
  };
  private readonly material = new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    // Drawn with the solid things, straight after the sky, yet soft along the skyline.
    blending: THREE.CustomBlending,
    vertexShader: /* glsl */ `
      attribute vec2 aAngle;
      varying vec2 vAngle;
      void main() {
        vAngle = aAngle;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uStrip;
      uniform sampler2D uSkyline;
      uniform vec4 uSpan; // bearings and angles covered, in degrees
      uniform vec3 uKeyDir;
      uniform vec3 uKey;
      uniform vec3 uSky;
      uniform vec3 uGround;
      uniform vec3 uHaze;
      uniform vec3 uMist;
      uniform vec3 uGlow;
      uniform float uNight;
      uniform float uVeil;
      varying vec2 vAngle;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      // One of the four grey pictures stacked in the strip.
      float plane(float k, vec2 at) {
        float t = clamp(at.y, 0.002, 0.998);
        return texture2D(uStrip, vec2(at.x, 1.0 - (k + 1.0 - t) * 0.25)).r;
      }
      void main() {
        vec2 at = vec2((vAngle.x - uSpan.x) / (uSpan.y - uSpan.x), (vAngle.y - uSpan.z) / (uSpan.w - uSpan.z));
        float top = texture2D(uSkyline, vec2(at.x, 0.5)).r;
        float soft = max(fwidth(at.y), 0.0008);
        // The ends of the strip sink into the plain's haze.
        float ends = smoothstep(0.0, 0.05, at.x) * smoothstep(1.0, 0.95, at.x);
        float cover = 1.0 - smoothstep(top - soft, top + soft * 0.6, at.y);
        if (cover < 0.004) discard;
        // Right on the skyline the picture blends into empty sky: read just below it.
        at.y = min(at.y, top - 14.0 / float(textureSize(uStrip, 0).y));
        vec2 slope = vec2(plane(0.0, at), plane(1.0, at)) * 2.0 - 1.0;
        float height = plane(2.0, at) * 8900.0;
        float away = plane(3.0, at);
        // Crags finer than the elevation model holds, only up where the rock is bare.
        float alpine = smoothstep(3400.0, 5200.0, height);
        vec2 q = vAngle * vec2(9.0, 7.0);
        float crag = abs(n(q + n(q * 0.7) * 2.0) - 0.5) + 0.5 * abs(n(q * 2.7 + 9.0) - 0.5);
        slope.x += (n(q * 1.9 + 31.0) - 0.5) * 0.5 * alpine;
        slope *= 1.15;
        vec3 normal = normalize(vec3(-slope.x, sqrt(max(0.06, 1.0 - dot(slope, slope))), -slope.y));
        float steep = 1.0 - normal.y;
        // Forest, then brown alp, then rock and snow.
        vec3 wood = mix(vec3(0.045, 0.105, 0.05), vec3(0.09, 0.15, 0.06), n(q * 1.3));
        vec3 alp = mix(vec3(0.15, 0.15, 0.09), vec3(0.2, 0.17, 0.13), n(q * 2.1 + 5.0));
        vec3 rock = vec3(0.2, 0.2, 0.235);
        vec3 c = mix(wood, alp, smoothstep(2700.0, 3900.0, height + crag * 700.0));
        c = mix(c, rock, smoothstep(3900.0, 4700.0, height + crag * 400.0));
        float line = 4350.0 + 900.0 * smoothstep(0.35, 0.8, steep) - 700.0 * crag;
        float snow = smoothstep(line, line + 420.0, height) * (1.0 - 0.78 * smoothstep(0.26, 0.58, steep + (crag - 0.35) * 0.3));
        c = mix(c, vec3(0.8, 0.84, 0.9), snow);
        float lit = max(dot(normal, uKeyDir), 0.0);
        vec3 sky = mix(uGround, uSky, normal.y * 0.5 + 0.5);
        // Snow in shade is lit by the sky alone and turns blue.
        sky = mix(sky, sky * vec3(0.62, 0.8, 1.12), snow * (1.0 - lit));
        c *= sky * mix(0.4, 0.2, snow) + uKey * lit * mix(0.46, 0.4, snow);
        c *= 1.0 - 0.3 * uNight;
        // Alpenglow: the summits stay sunlit, pink, while the plain is already in dusk.
        c += (0.25 + 0.75 * snow) * uGlow * smoothstep(3600.0, 7200.0, height) * (0.45 + 0.55 * lit);
        // Blue air between the ranges; the summits stand clear above most of it.
        float air = 1.0 - exp(-(0.75 + 1.3 * away));
        air *= 1.0 - 0.62 * smoothstep(2500.0, 7500.0, height);
        c = mix(c, uHaze, air);
        float foot = 1.0 - smoothstep(-0.5, 2.6, vAngle.y);
        c = mix(c, uMist, max(max(foot * 0.9, 1.0 - ends), uVeil));
        gl_FragColor = vec4(c, cover * mix(1.0, ends, step(0.0, vAngle.y)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

  constructor() {
    this.group.name = 'northern skyline';
    this.group.visible = false;
  }

  /** The real skyline, once its picture and numbers have arrived. */
  set(region: RegionData, strip: THREE.Texture) {
    const { bearings, angles } = region.doc.horizon;
    strip.colorSpace = THREE.NoColorSpace;
    strip.generateMipmaps = false;
    strip.minFilter = strip.magFilter = THREE.LinearFilter;
    this.uniforms.uStrip.value = strip;
    const line = region.numbers('skyline');
    const half = new Uint16Array(line.length);
    for (let i = 0; i < line.length; i++) half[i] = THREE.DataUtils.toHalfFloat(line[i]! / 65535);
    const skyline = new THREE.DataTexture(
      half,
      half.length,
      1,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    skyline.minFilter = skyline.magFilter = THREE.LinearFilter;
    skyline.needsUpdate = true;
    this.uniforms.uSkyline.value = skyline;
    this.uniforms.uSpan.value.set(...bearings, ...angles);

    const cols = 96;
    const pos: number[] = [];
    const ang: number[] = [];
    const index: number[] = [];
    const rows = [FOOT, angles[0], 2, 6, angles[1]];
    // The summits stand broad rather than as needles.
    const drawn = (a: number) => (a > 2 ? 2 + (a - 2) * 0.92 : a);
    rows.forEach((a, j) => {
      for (let i = 0; i <= cols; i++) {
        const b = bearings[0] + ((bearings[1] - bearings[0]) * i) / cols;
        pos.push(
          Math.sin(b * RAD) * RADIUS,
          Math.tan(drawn(a) * RAD) * RADIUS,
          -Math.cos(b * RAD) * RADIUS,
        );
        ang.push(b, a);
        if (!i || !j) continue;
        const k = j * (cols + 1) + i;
        index.push(k - cols - 2, k - cols - 1, k - 1, k - 1, k - cols - 1, k);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aAngle', new THREE.Float32BufferAttribute(ang, 2));
    g.setIndex(index);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.9; // right after the sky
    this.group.add(mesh);
  }

  /** Follow the camera and take the hour's light. */
  update(camera: THREE.Camera, light?: Daylight, veil = 0) {
    const { x, y, z } = camera.position;
    this.group.position.set(x, y - (y / AWAY) * RADIUS * 1.6, z);
    this.group.visible =
      this.group.children.length > 0 &&
      (light ? (this.uniforms.uVeil.value = veil) : this.uniforms.uVeil.value) < 0.995;
    if (!light) return;
    const u = this.uniforms;
    u.uKeyDir.value.copy(light.keyDir);
    u.uKey.value.copy(light.keyColour).multiplyScalar(light.keyIntensity);
    u.uSky.value.copy(light.hemiSky).multiplyScalar(light.hemiIntensity);
    u.uGround.value.copy(light.hemiGround).multiplyScalar(light.hemiIntensity);
    // Blue distance haze by day, the sky's own dusk and night colours otherwise.
    u.uHaze.value.copy(light.skyMid).lerp(light.skyTop, 0.42).lerp(light.horizon, 0.12);
    u.uMist.value.copy(light.horizon);
    // Strongest from just before sunset until the sun is ~5° down (and the same at dawn).
    const alt = light.sun.altitude;
    const glow =
      THREE.MathUtils.smoothstep(alt, -6, -1) * (1 - THREE.MathUtils.smoothstep(alt, 2, 11));
    u.uGlow.value.set('#FF8458').multiplyScalar(1.05 * glow);
    u.uNight.value = light.night;
  }

  dispose() {
    for (const o of this.group.children) (o as THREE.Mesh).geometry.dispose();
    this.uniforms.uStrip.value?.dispose();
    this.uniforms.uSkyline.value?.dispose();
    this.material.dispose();
  }
}
