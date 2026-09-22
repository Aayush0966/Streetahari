import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from './atmosphere';
import { NIGHT } from './daylight';
import { cityDistance } from './cityBounds';
import type { CityExtras } from './extras';

/**
 * The real land round the modelled town: a cloud-free satellite picture 16 km across
 * (Sentinel-2, winter 2023) with the fields, the Charkose forest to the north, the rivers
 * and the rest of the city; the real roads drawn sharply on top; and lamps along them
 * after dark.
 */

const HALF = 8000;

export function buildLand(): THREE.Mesh {
  const map = new THREE.TextureLoader().load('/textures/land.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const mat = new THREE.MeshLambertMaterial({ map });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLand;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLand = (modelMatrix * vec4(position, 1.0)).xz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${AIR_GLSL}
        varying vec2 vLand;
        float lHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float lNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(lHash(i), lHash(i + vec2(1, 0)), f.x), mix(lHash(i + vec2(0, 1)), lHash(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        // One satellite pixel is 10 m: read it softened, so it gives the lie of the land
        // (forest, rivers, fields, built-up ground), and add what fields and scrub look
        // like closer than that. Nothing the picture shows is moved.
        vec3 soft = texture2D(map, vMapUv, 2.6).rgb;
        vec3 sharp = diffuseColor.rgb;
        float lum = dot(soft, vec3(0.3, 0.55, 0.15));
        float detail = dot(sharp, vec3(0.3, 0.55, 0.15)) / max(lum, 0.02);
        // Roofs average out to a chalky lilac from space: read it as earth and gardens.
        float green = smoothstep(-0.02, 0.05, soft.g - max(soft.r, soft.b));
        float built = (1.0 - green) * smoothstep(0.0, 0.03, soft.b - soft.g * 0.86);
        vec3 land = mix(soft, lum * mix(vec3(1.02, 1.03, 0.72), vec3(1.14, 1.04, 0.8), lNoise(vLand * 0.012)), 0.35 + 0.55 * built);
        land *= mix(1.0, clamp(detail, 0.72, 1.3), 0.55);
        float px = length(fwidth(vLand));
        float near = 1.0 - smoothstep(1.5, 9.0, px);
        vec2 p = vLand * mat2(0.97, 0.24, -0.24, 0.97) + (lNoise(vLand * 0.008) - 0.5) * 60.0;
        vec2 plot = p / vec2(46.0, 21.0);
        plot.x += 0.5 * mod(floor(plot.y), 2.0) + 0.3 * lHash(vec2(floor(plot.y), 3.0));
        vec2 q = abs(fract(plot) - 0.5);
        float bund = smoothstep(0.44, 0.49, max(q.x, q.y));
        float tone = lHash(floor(plot));
        float open = 1.0 - built * 0.75;
        float farther = 1.0 - smoothstep(6.0, 30.0, px);
        land *= mix(vec3(1.0), mix(vec3(0.84, 0.9, 0.8), vec3(1.16, 1.1, 1.02), tone), open * farther);
        land = mix(land, land * vec3(0.66, 0.78, 0.55), bund * open * near * 0.7);
        float fine = 1.0 - smoothstep(0.05, 1.2, px);
        land *= 1.0 + (lNoise(vLand * 0.35) - 0.5) * 0.3 * near + (lNoise(vLand * 3.0) - 0.5) * 0.3 * fine;
        diffuseColor.rgb = land * (1.0 - 0.28 * uWet);`,
      );
  };
  mat.customProgramCacheKey = () => 'land-v1';
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2, 96, 96).rotateX(-Math.PI / 2),
    mat,
  );
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  ground.name = 'ground';
  return ground;
}

/** Flat ribbons along polylines: [width, x, z, x, z, …] in metres. */
export function ribbons(
  lines: Iterable<readonly number[]>,
  y: number,
  colour: (width: number, out: THREE.Color) => THREE.Color,
) {
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (const line of lines) {
    const half = line[0]! / 2;
    colour(line[0]!, c);
    const n = (line.length - 1) / 2;
    const at = (i: number) => [line[1 + i * 2]!, line[2 + i * 2]!] as const;
    const base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const [ax, az] = at(Math.max(0, i - 1));
      const [bx, bz] = at(Math.min(n - 1, i + 1));
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / len) * half;
      const nz = ((bx - ax) / len) * half;
      const [x, z] = at(i);
      pos.push(x - nx, y, z - nz, x + nx, y, z + nz);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (i > 0) {
        const k = base + i * 2;
        index.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function buildOutskirts(extras: CityExtras): THREE.Group {
  const group = new THREE.Group();
  group.name = 'outskirts';
  // The town's own streets run a little past its edge; these take over from there.
  const roads = extras.roads
    .map((r) => r.map((v) => v / 10))
    .filter((r) => cityDistance(r[1]!, r[2]!) > 1.05 || r[0]! > 8);
  if (!roads.length) return group;
  const asphalt = new THREE.Color('#77736C');
  const dirt = new THREE.Color('#A79B80');
  const mesh = new THREE.Mesh(
    ribbons(roads, 0.02, (w, out) => out.copy(w > 6 ? asphalt : dirt)),
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -3,
    }),
  );
  mesh.name = 'outer roads';
  mesh.receiveShadow = true;
  group.add(mesh);

  const lamps: number[] = [];
  for (const r of roads) {
    const gap = r[0]! > 8 ? 42 : 58;
    let left = gap * 0.5;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const dx = r[i + 2]! - r[i]!;
      const dz = r[i + 3]! - r[i + 1]!;
      const len = Math.hypot(dx, dz);
      for (; left < len; left += gap) {
        const x = r[i]! + (dx * left) / len;
        const z = r[i + 1]! + (dz * left) / len;
        if (Math.hypot(x, z) < 5200) lamps.push(x, 6, z);
      }
      left -= len;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uNight: NIGHT, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uNight;
        varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = -mv.z;
          float r = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
          vC = mix(vec3(1.0, 0.62, 0.3), vec3(0.85, 0.92, 1.0), step(0.62, r)) * uNight * exp(-d / 3800.0);
          gl_PointSize = clamp(1700.0 / d, 1.4, 7.0);
          gl_Position = uNight < 0.02 ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vC * 1.6 * exp(-r * r * 3.5), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.name = 'outer lamps';
  points.frustumCulled = false;
  group.add(points);
  return group;
}
