import * as THREE from 'three';
import type { Daylight } from './daylight';

/**
 * The northern skyline from Itahari: the forested Chure / Mahabharat hills behind Dharan,
 * and above them the snow wall of the eastern Himalaya, with Everest, Lhotse and Makalu
 * north-north-west and the Kanchenjunga massif north-north-east, at their real compass
 * bearings from the chowk (Everest 347°, 151 km; Kanchenjunga 37°, 144 km).
 *
 * Heights are drawn about twice the angle the real peaks subtend, as the eye remembers
 * them on a clear winter morning. The whole horizon is a terrain shell that
 * rides with the camera, lit by the same sun or moon as the town:
 * pink alpenglow at dusk, silver under the moon, crisp peaks above blue valley haze.
 */

interface Peak {
  name: string;
  bearing: number; // degrees from north
  height: number; // metres in the scene at the crest radius
  width: number; // degrees, half-width of the massif
}

/** Named summits (bearings from 26.663 N, 87.2745 E). */
const PEAKS: readonly Peak[] = [
  { name: 'Cho Oyu', bearing: 339, height: 610, width: 1.6 },
  { name: 'Gyachung Kang', bearing: 343, height: 560, width: 1.0 },
  { name: 'Nuptse', bearing: 345.6, height: 600, width: 0.7 },
  { name: 'Everest', bearing: 347, height: 780, width: 1.1 },
  { name: 'Lhotse', bearing: 348.3, height: 720, width: 0.8 },
  { name: 'Baruntse', bearing: 350.4, height: 560, width: 0.9 },
  { name: 'Makalu', bearing: 352.2, height: 720, width: 1.0 },
  { name: 'Chamlang', bearing: 355, height: 590, width: 1.1 },
  { name: 'Kumbhakarna (Jannu)', bearing: 32.8, height: 620, width: 0.8 },
  { name: 'Kabru', bearing: 39.6, height: 600, width: 1.2 },
  { name: 'Yalung Kang', bearing: 36.2, height: 700, width: 0.7 },
  { name: 'Kanchenjunga', bearing: 37.1, height: 760, width: 1.2 },
  { name: 'Kangbachen', bearing: 35.3, height: 640, width: 0.8 },
  { name: 'Talung', bearing: 38.4, height: 620, width: 0.6 },
];

const RAD = Math.PI / 180;

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, y: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx),
    uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy),
    b = hash(ix + 1, iy),
    c = hash(ix, iy + 1),
    d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** Ridged fractal noise: sharp crests and gullies, 0…~1. */
function ridged(x: number, y: number, octaves = 5) {
  let v = 0,
    amp = 0.5,
    f = 1;
  for (let i = 0; i < octaves; i++) {
    const r = 1 - Math.abs(2 * noise(x * f, y * f) - 1);
    v += amp * r * r;
    f *= 2.03;
    amp *= 0.5;
  }
  return v;
}
const bearingDelta = (a: number, b: number) => ((a - b + 540) % 360) - 180;

interface Layer {
  r0: number;
  r1: number;
  b0: number; // bearing span, degrees (may be negative: west of north)
  b1: number;
  db: number;
  rows: number;
  height: (bearing: number, t: number) => number;
  colour: (y: number, slopeUp: number, bearing: number, out: THREE.Color) => THREE.Color;
  haze: number;
  /** Divide slopes by this much for shading (heights are exaggerated). */
  soften: number;
}

function layerGeometry(L: Layer) {
  const cols = Math.round((L.b1 - L.b0) / L.db);
  const pos: number[] = [];
  for (let j = 0; j <= L.rows; j++) {
    const t = j / L.rows;
    const r = L.r0 + (L.r1 - L.r0) * t;
    for (let i = 0; i <= cols; i++) {
      const b = L.b0 + (L.b1 - L.b0) * (i / cols);
      pos.push(Math.sin(b * RAD) * r, L.height(b, t), -Math.cos(b * RAD) * r);
    }
  }
  const idx: number[] = [];
  const w = cols + 1;
  for (let j = 0; j < L.rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * w + i;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); // counter-clockwise from above: faces up
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  // Heights are exaggerated about twofold; shade with the slopes of the true-scale range
  // so snow lies on the faces and the light falls softly, not on a field of cliffs.
  const position = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let k = 0; k < position.count; k++) position.setY(k, position.getY(k) * L.soften);
  geo.computeVertexNormals(); // (BufferGeometry.scale would re-steepen the normals)
  for (let k = 0; k < position.count; k++) position.setY(k, position.getY(k) / L.soften);
  const n = geo.getAttribute('normal');
  const col = new Float32Array(n.count * 3);
  const haze = new Float32Array(n.count);
  const c = new THREE.Color();
  for (let k = 0; k < n.count; k++) {
    const i = k % w;
    const b = L.b0 + (L.b1 - L.b0) * (i / cols);
    const y = pos[k * 3 + 1]!;
    L.colour(y, n.getY(k), b, c).toArray(col, k * 3);
    haze[k] = L.haze;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aHaze', new THREE.BufferAttribute(haze, 1));
  return geo;
}

/** Everest really stands some 3° above the horizon here; this leaves it at about 6°. */
const RISE = 0.66;

const SNOW = new THREE.Color('#F4F7FB');
const SNOW_SHADE = new THREE.Color('#D5DFEC');
const ROCK = new THREE.Color('#5E626C');
const SLOPE = new THREE.Color('#4A5A6E'); // bare lower slopes, blue in the distance

/** Smooth 1-D noise along the bearing, −1…1, for the long rise and fall of a range. */
const wave = (b: number, f: number, seed: number) => 2 * noise(b * f + seed, seed * 0.37) - 1;

/**
 * The high Himalaya: one continuous snow wall on an arc 5.6–6.6 km out (about 6° high at
 * Everest), broad massifs on a high serrated base, as from the hills above Dharan on a
 * clear winter morning (owner's reference photo, Dec 2026).
 */
function himalaya(): Layer {
  return {
    r0: 5600,
    r1: 6600,
    b0: -72,
    b1: 72,
    db: 0.086,
    rows: 46,
    haze: 0.24,
    soften: 0.46,
    height(b, t) {
      const near = (c: number, w: number) => Math.exp(-((bearingDelta(b, c) / w) ** 2));
      // A narrow, asymmetric crest sheds spurs towards the viewer. Drift the
      // spurs laterally down the slope so the faces split into glacial valleys.
      const crestAt = 0.57 + 0.07 * wave(b, 0.24, 11);
      const downhill = crestAt - t;
      const axis = b + downhill * (3.2 + 3.6 * wave(b, 0.25, 17));
      let massif = 0;
      for (const peak of PEAKS) {
        const delta = bearingDelta(axis, peak.bearing);
        const flank = delta < 0 ? 1.18 : 0.85;
        const distance = Math.abs(delta) / (peak.width * flank * 3.1);
        massif = Math.max(massif, peak.height * Math.max(0, 1 - distance) ** 1.35);
      }
      const wall =
        355 +
        95 * wave(axis, 0.09, 3) +
        61 * wave(axis, 0.31, 8) +
        125 * Math.max(near(347, 20), near(37, 15));
      const spur = ridged(axis * 0.61 + 11, t * 8.2, 4);
      const crags = ridged(axis * 2.4, t * 24.3, 3);
      const profile = wall + 0.74 * massif + 165 * (spur - 0.42) + 65 * (crags - 0.4);
      const crest = Math.max(0, 1 - Math.abs(downhill) * (downhill > 0 ? 1.63 : 2.1));
      let y = profile * crest ** 1.18;
      y *= Math.min(1, (72 - Math.abs(b)) / 16);
      return y * RISE - 60 * (1 - t);
    },
    colour(y, up, b, out) {
      y /= RISE;
      const line = 393 + 118 * noise(b * 0.84, y * 0.013) + 47 * wave(b, 2.4, 13);
      const snow = THREE.MathUtils.smoothstep(y, line - 25, line + 25);
      // Wind-scoured rock ribs on the steepest faces, snow everywhere else above the line.
      const rib =
        (1 - THREE.MathUtils.smoothstep(up, 0.34, 0.78)) * (0.4 + 0.6 * noise(b * 6, y * 0.05));
      out
        .copy(SNOW_SHADE)
        .lerp(SNOW, THREE.MathUtils.smoothstep(up, 0.6, 0.85))
        .lerp(ROCK, rib * 0.9);
      return out.lerp(SLOPE, 1 - snow);
    },
  };
}

/**
 * One fold of the foothills: a hazy ridge on an arc, serrated along its crest. Layered,
 * each farther ridge paler and bluer, they make the depth of the Nepal hills.
 */
function ridge(r0: number, r1: number, h: number, seed: number, haze: number, span = 95): Layer {
  const base = new THREE.Color('#2F4A44').lerp(new THREE.Color('#3F5670'), haze);
  return {
    r0,
    r1,
    b0: -span,
    b1: span,
    db: 0.3,
    rows: 10,
    haze,
    soften: 0.6,
    height(b, t) {
      const r = ridged(b * 0.28 + seed, t * 2 + seed, 4);
      const crest = Math.exp(-(((t - 0.55) / 0.33) ** 2));
      const y = crest * h * (0.45 + 0.35 * wave(b, 0.05, seed) + 0.55 * r);
      return y * Math.min(1, (span - Math.abs(b)) / 18) - 25 * (1 - t);
    },
    colour: (_y, up, _b, out) => out.copy(base).multiplyScalar(0.75 + 0.35 * up),
  };
}

export class Mountains {
  readonly group = new THREE.Group();
  private readonly uniforms = {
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

  constructor() {
    this.group.name = 'northern skyline';
    // Beyond the edge of the land, so that from high up no field lies behind the hills.
    this.group.scale.setScalar(3);
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 color;
        attribute float aHaze;
        varying vec3 vN;
        varying vec3 vCol;
        varying float vHaze;
        varying float vMist;
        varying float vY;
        varying vec3 vTerrain;
        void main() {
          vN = normal;
          vTerrain = position;
          vY = position.y;
          vCol = color;
          // Valleys sink into the blue haze; the summits stand clear above it.
          vHaze = aHaze * (1.0 - 0.7 * smoothstep(0.0, 650.0, position.y));
          // A band of valley mist along the foot of every ridge, the colour of the plain's haze.
          vMist = 1.0 - smoothstep(-20.0, 40.0 + 70.0 * aHaze, position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uKeyDir;
        uniform vec3 uKey;
        uniform vec3 uSky;
        uniform vec3 uGround;
        uniform vec3 uHaze;
        uniform vec3 uMist;
        uniform vec3 uGlow;
        uniform float uNight;
        uniform float uVeil;
        varying vec3 vN;
        varying vec3 vCol;
        varying float vHaze;
        varying float vMist;
        varying float vY;
        varying vec3 vTerrain;
        void main() {
          vec3 n = normalize(vN);
          // Preserve sharp lit edges on the high snowfields. Softer, lower
          // ridges retain their interpolated normals and recede into the mist.
          float alpine = smoothstep(310.0, 540.0, vY);
          vec3 face = normalize(cross(dFdx(vTerrain), dFdy(vTerrain)));
          n = normalize(mix(n, face, 0.34 * alpine));
          float diff = max(dot(n, uKeyDir), 0.0);
          vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
          vec3 c = vCol * (amb * 0.42 + uKey * 0.36 * diff);
          // Cool skylight fills shaded snow gullies, warm light catches their lips.
          float snow = smoothstep(0.26, 0.8, vCol.b) * alpine;
          c *= mix(vec3(1.0), vec3(0.66, 0.8, 1.05), snow * (1.0 - diff));
          c += uKey * snow * pow(diff, 3.0) * 0.12;
          c *= 1.0 - 0.26 * uNight;
          // Alpenglow: the snow summits stay sunlit, pink, while the plain is already in dusk.
          c += vCol * uGlow * smoothstep(380.0, 900.0, vY);
          c = mix(c, uHaze, clamp(vHaze, 0.0, 1.0));
          c = mix(c, uMist, max(clamp(vMist, 0.0, 1.0) * 0.75, uVeil));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    // Farthest first; each fold of hills nearer, darker and less hazy.
    const layers = [
      himalaya(),
      ridge(4800, 5300, 360, 41, 0.6),
      ridge(4100, 4600, 280, 23, 0.48),
      ridge(3400, 3900, 200, 7, 0.36),
      ridge(2700, 3100, 120, 61, 0.24, 80),
    ];
    for (const layer of layers) {
      const mesh = new THREE.Mesh(layerGeometry(layer), material);
      mesh.frustumCulled = false; // the sky (renderOrder −1, no depth write) draws first
      this.group.add(mesh);
    }
  }

  /** Follow the camera and take the hour's light. */
  update(camera: THREE.Camera, light?: Daylight, veil = 0) {
    this.group.position.set(camera.position.x, 0, camera.position.z);
    this.group.visible =
      (light ? (this.uniforms.uVeil.value = veil) : this.uniforms.uVeil.value) < 0.995;
    if (!light) return;
    const u = this.uniforms;
    u.uKeyDir.value.copy(light.keyDir);
    u.uKey.value.copy(light.keyColour).multiplyScalar(light.keyIntensity);
    u.uSky.value.copy(light.hemiSky).multiplyScalar(light.hemiIntensity);
    u.uGround.value.copy(light.hemiGround).multiplyScalar(light.hemiIntensity);
    // Blue distance haze by day, the sky's own dusk and night colours otherwise.
    u.uHaze.value.copy(light.skyMid).lerp(light.skyTop, 0.25).lerp(light.horizon, 0.2);
    u.uMist.value.copy(light.horizon);
    // Strongest from just before sunset until the sun is ~5° down (and the same at dawn).
    const alt = light.sun.altitude;
    const glow =
      THREE.MathUtils.smoothstep(alt, -6, -1) * (1 - THREE.MathUtils.smoothstep(alt, 2, 9));
    u.uGlow.value.set('#FF8A7A').multiplyScalar(1.6 * glow);
    u.uNight.value = light.night;
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    (
      (this.group.children[0] as THREE.Mesh | undefined)?.material as THREE.Material | undefined
    )?.dispose();
  }
}
