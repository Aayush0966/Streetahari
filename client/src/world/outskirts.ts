import { fillPicture } from '../kit/picture';
import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from './atmosphere';
import { MOONLIT_GLSL, NIGHT } from './daylight';
import type { CityExtras } from './extras';
import type { RoadRecord } from './phase0';

/**
 * The real land round the modelled town: a cloud-free satellite picture 16 km across
 * (Sentinel-2, winter 2023) with the fields, the Charkose forest to the north, the rivers
 * and the rest of the city; the real roads drawn sharply on top; and lamps along them
 * after dark.
 */

const HALF = 8000;

export function buildLand() {
  const map = new THREE.Texture();
  const arrived = fillPicture(map, '/textures/land.webp')
    .catch((err: unknown) => console.warn('the land is not loaded', err))
    .then(() => map);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const mat = new THREE.MeshLambertMaterial({ map });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.uniforms.uNight = NIGHT;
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
        ${MOONLIT_GLSL}
        float lHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float lNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(lHash(i), lHash(i + vec2(1, 0)), f.x), mix(lHash(i + vec2(0, 1)), lHash(i + vec2(1, 1)), f.x), f.y);
        }
        vec2 lUv(vec2 p) { return vec2(p.x, -p.y) / ${(HALF * 2).toFixed(1)} + 0.5; }
        // Rows of plots lying along the roads here: centre of the plot at p (xy) and the
        // distance to its edge (z), in metres.
        vec3 lPlot(vec2 p, vec2 size, float turn) {
          float c = cos(turn), s = sin(turn);
          vec2 q = vec2(c * p.x + s * p.y, c * p.y - s * p.x);
          float row = floor(q.y / size.y);
          float shift = lHash(vec2(row, turn)) * size.x;
          vec2 mid = vec2((floor((q.x + shift) / size.x) + 0.5) * size.x - shift, (row + 0.5) * size.y);
          // Some plots are split across or along, so the rows never read as brickwork.
          float cut = lHash(floor(mid) + 0.5);
          vec2 half2 = size * (cut < 0.35 ? vec2(0.25, 0.5) : cut < 0.6 ? vec2(0.5, 0.25) : vec2(0.5));
          mid += (0.5 * size - half2) * mix(vec2(-1.0), vec2(1.0), step(mid, q));
          vec2 e = half2 - abs(q - mid);
          return vec3(c * mid.x - s * mid.y, s * mid.x + c * mid.y, min(e.x, e.y));
        }
        // The same land from close by: grass worn to earth, beds in rows, paddies, hedges and
        // trodden paths, with nothing ruler-straight. "house": 1 among the houses, 0 in fields.
        vec3 lNear(vec2 p, float px, float lum, float house) {
          vec2 bend = vec2(lNoise(p * 0.055), lNoise(p * 0.055 + 31.0)) - 0.5;
          vec2 q = p + bend * 9.0;
          vec3 plot = lPlot(q, mix(vec2(46.0, 24.0), vec2(31.0, 23.0), step(0.5, house)), 0.24);
          float kind = lHash(floor(plot.xy) + 1.7), tone = lHash(floor(plot.xy) + 9.1);
          float broad = lNoise(p * 0.028), mid = lNoise(p * 0.16 + 7.0), small = lNoise(p * 0.9);
          vec3 earth = mix(vec3(0.235, 0.185, 0.12), vec3(0.3, 0.245, 0.17), mid);
          vec3 grass = mix(vec3(0.085, 0.145, 0.036), vec3(0.15, 0.19, 0.06), mid);
          float worn = smoothstep(0.42, 0.7, 0.45 * broad + 0.3 * mid + 0.25 * small + 0.16 * (tone - 0.5));
          vec3 c = mix(grass, earth, worn * mix(0.35, 0.85, house));
          // Vegetable beds and paddies: rows that melt away before they can shimmer.
          float bed = step(mix(0.38, 0.68, house), kind);
          float wave = dot(q, tone < 0.5 ? vec2(0.97, 0.24) : vec2(-0.24, 0.97)) * 4.2;
          float row = mix(0.55, smoothstep(-0.35, 0.5, sin(wave)), 1.0 - smoothstep(0.25, 0.7, px));
          vec3 leaf = mix(vec3(0.05, 0.12, 0.022), vec3(0.12, 0.185, 0.04), tone);
          leaf = mix(leaf, vec3(0.32, 0.25, 0.06), step(0.86, tone) * 0.8);
          vec3 crops = mix(mix(earth * 0.72, leaf, 0.35 + 0.3 * mid), leaf * (0.85 + 0.35 * small), row);
          c = mix(c, crops, bed * smoothstep(0.7, 1.9, plot.z));
          // Between plots: a hedge here, a bund or a footpath there, gaps in all of them.
          float side = lNoise(plot.xy * 0.37 + q * 0.03);
          float blur = max(px, 0.25);
          float path = (1.0 - smoothstep(0.6, 0.6 + blur, plot.z)) * smoothstep(0.35, 0.5, side);
          c = mix(c, earth * 1.12, path * 0.6);
          float hedge = (1.0 - smoothstep(0.35 + mid, 0.55 + mid + blur, plot.z)) * smoothstep(0.52, 0.4, side) * smoothstep(0.3, 0.5, mid);
          c = mix(c, vec3(0.03, 0.06, 0.018), hedge * 0.8);
          // As light or dark as the satellite saw this part of the land.
          return c * clamp(0.72 + (lum - 0.06) * 2.6, 0.7, 1.12);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        // One satellite pixel is 10 m, a smear when seen from close by. So the land is laid
        // out in plots, each in the one colour the satellite saw at its middle: small ones
        // where the ground is built up, fields elsewhere. The plot lines are drawn in; the
        // colours, and so the forest, rivers, fields and town, are where they really are.
        float px = length(fwidth(vLand));
        // Close by, the plots are gardens, beds and yards; from afar, roofs and fields.
        float away = smoothstep(650.0, 1500.0, distance(vLand, cameraPosition.xz) + cameraPosition.y * 1.4);
        vec3 wide = textureLod(map, lUv(vLand), 3.0).rgb;
        // Roofs and concrete reflect far more blue than crops, soil or forest do.
        vec3 area = 0.5 * (wide + textureLod(map, lUv(vLand), 4.0).rgb);
        float built = smoothstep(0.56, 0.72, area.b / max(0.01, area.g)) * smoothstep(0.1, 0.16, area.g);
        float town = step(0.4, built + (lNoise(vLand * 0.021) - 0.5) * 0.3);
        float turn = 0.24 + 0.5 * (lHash(floor(vLand / 370.0)) - 0.5) * (1.0 - town);
        vec3 plot = lPlot(vLand, mix(vec2(44.0, 22.0), vec2(19.0, 15.0), town), turn);
        vec3 seen = textureLod(map, lUv(plot.xy), 0.0).rgb;
        float crisp = 1.0 - smoothstep(4.0, 13.0, px);
        vec3 land = mix(diffuseColor.rgb, mix(wide, seen, 0.62), crisp);
        // Roofs and yards average out to a chalky lilac from space: read it as earth, tin,
        // concrete and gardens. Only a roof with a clear colour of its own keeps it.
        float lum = dot(land, vec3(0.3, 0.55, 0.15));
        float bare = smoothstep(-0.03, 0.02, max(land.r, land.b * 1.05) - land.g);
        float tint = max(land.r, land.b) - land.g;
        vec3 plain = lum * mix(vec3(0.86, 1.0, 0.62), vec3(1.14, 1.0, 0.76), lHash(floor(plot.xy)));
        // Between houses there is swept earth, cement and dust, with gardens and trees.
        float house = smoothstep(0.2, 0.7, built);
        float garden = smoothstep(0.3, 0.7, 0.6 * lHash(floor(plot.xy) + 3.0) + 0.55 * lNoise(vLand * 0.09) - 0.05);
        vec3 yard = mix(vec3(1.1, 1.0, 0.76), vec3(0.6, 0.98, 0.3), garden);
        vec3 lot = mix(lum * yard, land * vec3(1.02, 0.97, 0.9), 0.12 + 0.5 * smoothstep(0.05, 0.14, abs(tint)));
        // Fields after the monsoon: deep green, with here and there a plot of ripening rice.
        vec3 crop = max(vec3(0.0), mix(vec3(lum), mix(land, plain, bare), 1.24)) * vec3(1.0, 1.04, 0.8);
        float ripe = step(0.8, lHash(floor(plot.xy) + 11.0)) * (1.0 - smoothstep(0.18, 0.3, lum)) * crisp;
        crop = mix(crop, lum * vec3(1.62, 1.3, 0.42), ripe * 0.7);
        land = mix(crop, lot * mix(0.86, 0.74, garden), house);
        land *= mix(vec3(0.92, 0.92, 0.8), vec3(1.0), house) * mix(1.0, 0.9 + 0.2 * lHash(floor(plot.xy) + 7.0), crisp);
        // From the air each built-up plot shows its roof: concrete, or blue and rust-red tin.
        float luck = lHash(floor(plot.xy) + 5.0);
        vec2 off = vLand - plot.xy;
        off = vec2(cos(turn) * off.x + sin(turn) * off.y, cos(turn) * off.y - sin(turn) * off.x);
        off -= (vec2(luck, lHash(floor(plot.xy) + 8.0)) - 0.5) * 2.4;
        vec2 size = mix(vec2(3.1, 2.7), vec2(5.4, 4.2), lHash(floor(plot.xy) + 13.0));
        vec2 lap = smoothstep(-0.5 * max(px, 0.3), 0.5 * max(px, 0.3), size - abs(off));
        vec2 shade = smoothstep(-0.8, 0.8, size - abs(off + vec2(-1.6, 1.3)));
        float roofed = step(0.24, luck) * step(0.55, built) * away * (1.0 - smoothstep(3.5, 9.0, px));
        vec3 roof = luck < 0.6 ? vec3(0.4, 0.385, 0.35) : luck < 0.76 ? vec3(0.1, 0.24, 0.45) : luck < 0.9 ? vec3(0.4, 0.13, 0.08) : vec3(0.56, 0.55, 0.5);
        roof *= 0.8 + 0.4 * lHash(floor(plot.xy) + 17.0);
        land *= 1.0 - 0.45 * roofed * shade.x * shade.y;
        land = mix(land, roof, roofed * lap.x * lap.y);
        float edge = (1.0 - smoothstep(0.3, 0.3 + max(0.9, px), plot.z)) * (1.0 - smoothstep(1.0, 5.0, px));
        // Fields have dark bunds between them; built-up lots have trodden, paler lanes.
        vec3 line = mix(mix(vec3(0.055, 0.075, 0.03), wide * 0.62, 0.45), dot(wide, vec3(0.33)) * vec3(1.16, 1.06, 0.9), house);
        land = mix(land, line, edge * mix(0.6, 0.35, house));
        if (away < 1.0) land = mix(lNear(vLand, px, dot(area, vec3(0.3, 0.55, 0.15)), house), land, away);
        float near = 1.0 - smoothstep(1.5, 9.0, px);
        float fine = 1.0 - smoothstep(0.05, 1.2, px);
        land *= 1.0 + (lNoise(vLand * 0.35) - 0.5) * 0.34 * near + (lNoise(vLand * 3.0) - 0.5) * 0.34 * fine;
        diffuseColor.rgb = moonlit(land) * (1.0 - 0.28 * uWet);`,
      );
  };
  mat.customProgramCacheKey = () => 'land-v13';
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2, 96, 96).rotateX(-Math.PI / 2),
    mat,
  );
  ground.renderOrder = 1; // after the town, which hides much of it
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  ground.name = 'ground';
  return { land: ground, arrived };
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

/** `town`: the streets inside, whose own lamps are too small to be seen from far off. */
export function buildOutskirts(
  extras: CityExtras,
  town: readonly Pick<RoadRecord, 'w' | 'pts'>[] = [],
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'outskirts';
  // The town's own streets run a little past its edge; these take over from there.
  const roads = extras.roads.map((r) => r.map((v) => v / 10));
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
  const inside: number[] = [];
  const streets = new Set(town.map((r) => [r.w, ...r.pts]));
  for (const r of [...roads, ...streets]) {
    const own = streets.has(r) ? 1 : 0;
    const gap = r[0]! > 8 ? 42 : 58;
    let left = gap * 0.5;
    for (let i = 1; i + 3 < r.length; i += 2) {
      const dx = r[i + 2]! - r[i]!;
      const dz = r[i + 3]! - r[i + 1]!;
      const len = Math.hypot(dx, dz);
      for (; left < len; left += gap) {
        const x = r[i]! + (dx * left) / len;
        const z = r[i + 1]! + (dz * left) / len;
        if (Math.hypot(x, z) > 5200) continue;
        lamps.push(x, 6, z);
        inside.push(own);
      }
      left -= len;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  g.setAttribute('inside', new THREE.Float32BufferAttribute(inside, 1));
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uNight: NIGHT, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uNight;
        attribute float inside;
        varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = -mv.z;
          float r = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
          vC = mix(vec3(1.0, 0.62, 0.3), vec3(0.85, 0.92, 1.0), step(0.62, r)) * uNight * exp(-d / 3800.0);
          vC *= mix(1.0, smoothstep(350.0, 1000.0, d), inside);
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
