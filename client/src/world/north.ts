import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { crownGeometry, leafMaterial } from '../kit/trees';
import { AIR, AIR_GLSL, airUniforms } from './atmosphere';
import { SKY_MIST } from './sky';
import { MOONLIT_GLSL, NIGHT } from './daylight';
import type { LandmarkRecord } from './phase0';
import { RoadTraffic, STEP } from './roadTraffic';
import { along, FLAT, type RegionData } from './region';
import type { Steps } from './steps';

/**
 * What you see when you rise above Itahari and look north: the Charkose Jhadi, eight
 * kilometres of sal forest with the Koshi Highway cut through it; Dharan at the foot of the
 * hills; the road climbing in hairpins to Bhedetar; and the green ranges behind.
 *
 * The ground is the satellite picture over real heights (region.ts). The forest stands on
 * it as one leafy roof, with single trees along the road where you pass close by. Houses
 * are plain boxes on their real footprints; their colours and floors are guesses.
 */

/** GLSL: tree tops seen from above. `p` in metres; returns shade, tone and the lean (xy). */
const CROWNS_GLSL = /* glsl */ `
float cHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float cNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1, 0)), f.x), mix(cHash(i + vec2(0, 1)), cHash(i + vec2(1, 1)), f.x), f.y);
}
vec4 crowns(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float best = 9.0;
  vec2 to = vec2(0.0);
  float tone = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 r = g + 0.15 + 0.7 * vec2(cHash(i + g), cHash(i + g + 57.0)) - f;
      float size = 0.75 + 0.5 * cHash(i + g + 11.0);
      float d = dot(r, r) / size;
      if (d < best) { best = d; to = r; tone = cHash(i + g + 23.0); }
    }
  return vec4(1.0 - smoothstep(0.04, 0.8, best), tone, -to);
}`;

interface GroundLook {
  picture: THREE.Texture;
  slopes: THREE.Texture;
  wood: THREE.Texture;
  region: RegionData;
}

/** The satellite picture with light on the slopes and, where it is woodland, tree tops. */
function groundMaterial({ picture, slopes, wood, region }: GroundLook, canopy: boolean) {
  const [west, north, east, south] = region.doc.extent;
  const { cell, rows } = region.doc.heights;
  const f = (v: number) => v.toFixed(1);
  const mat = new THREE.MeshLambertMaterial({ map: picture });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uMist = SKY_MIST;
    shader.uniforms.uSlopes = { value: slopes };
    shader.uniforms.uWood = { value: wood };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;',
      )
      .replace(
        '#include <uv_vertex>',
        `vMapUv = vec2((position.x - ${f(west)}) / ${f(east - west)}, (${f(south)} - position.z) / ${f(south - north)});`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${AIR_GLSL}
        ${CROWNS_GLSL}
        ${MOONLIT_GLSL}
        varying vec3 vAt;
        uniform float uMist;
        uniform sampler2D uSlopes;
        uniform sampler2D uWood;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
        float px = length(fwidth(vAt.xz)) * 0.7;
        vec3 land = diffuseColor.rgb;
        float deep = ${
          canopy
            ? '1.0'
            : 'smoothstep(0.42, 0.6, texture2D(uWood, vMapUv).r + (cNoise(vAt.xz / 23.0) - 0.5) * 0.4)'
        };
        // Woodland: sal and its neighbours, from bottle green to the yellow of new leaves.
        // Big crowns with smaller ones between them, none of them round.
        vec2 bent = vAt.xz + 5.0 * vec2(cNoise(vAt.xz / 7.0), cNoise(vAt.xz / 7.0 + 31.0));
        vec4 top = crowns(bent / 15.0);
        vec4 twig = crowns(bent / 6.3 + 40.0);
        float tuft = cNoise(vAt.xz / 1.6);
        float leafy = 1.0 - smoothstep(4.0, 16.0, px);
        float stand = cNoise(vAt.xz / 170.0) * 0.6 + cNoise(vAt.xz / 47.0) * 0.4;
        vec3 leaf = mix(vec3(0.018, 0.058, 0.012), vec3(0.066, 0.125, 0.018), 0.55 * stand + 0.45 * mix(0.5, top.y, leafy));
        leaf = mix(leaf, vec3(0.115, 0.13, 0.02), step(0.965, top.y) * leafy * 0.55);
        leaf *= mix(0.86, (0.4 + 0.72 * top.x) * (0.62 + 0.5 * twig.x) * (0.8 + 0.4 * tuft), leafy);
        // Close by you look down between the crowns, into their shade.
        leaf *= mix(0.42, 1.0, smoothstep(0.15, 1.6, px));
        // The seasons of the real picture still show through.
        leaf *= mix(vec3(1.0), clamp(land / vec3(0.022, 0.062, 0.03), 0.55, 1.9), 0.5);
        // Open land: lift the greens and earths the thin haze over the satellite took away.
        float lum = dot(land, vec3(0.3, 0.55, 0.15));
        vec3 open = max(vec3(0.0), mix(vec3(lum), land, 1.32)) * vec3(1.05, 1.02, 0.84);
        float close = 1.0 - smoothstep(6.0, 26.0, px);
        // Terraces, hedges and paddies too small for the picture.
        float patchy = cHash(floor(vAt.xz / vec2(34.0, 21.0) + cNoise(vAt.xz / 90.0) * 2.0));
        open *= 1.0 + close * ((patchy - 0.5) * 0.34 + (cNoise(vAt.xz / 5.0) - 0.5) * 0.3);
        diffuseColor.rgb = moonlit(mix(open, leaf, deep)) * (1.0 - 0.22 * uWet);`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        /* glsl */ `
        vec2 lean = texture2D(uSlopes, vec2(vMapUv.x, (vAt.z - ${f(north)}) / ${f((rows - 1) * cell)})).rg * 2.0 - 1.0;
        lean *= 1.0 - smoothstep(${f(-FLAT - 400)}, ${f(-FLAT)}, vAt.z);
        lean += (top.zw * 0.62 + twig.zw * 0.4) * leafy * deep;
        vec3 normal = normalize((viewMatrix * vec4(lean.x, sqrt(max(0.12, 1.0 - dot(lean, lean))), lean.y, 0.0)).xyz);
        vec3 nonPerturbedNormal = normal;`,
      )
      .replace(
        '#include <fog_fragment>',
        /* glsl */ `
        // The picture ends somewhere: well before that the air has taken it.
        vec2 rim = min(vAt.xz - vec2(${f(west)}, ${f(north)}), vec2(${f(east)}, ${f(south)}) - vAt.xz);
        float edge = 1.0 - smoothstep(0.0, 6500.0, min(rim.x, rim.y));
        // The tops stand above the warm valley haze and take the blue of the upper sky.
        float ridge = max(0.0, vAt.y) / (max(0.0, vAt.y) + 380.0) * (1.0 - max(uMist, uRain));
        #define FOG_LIFT (1.0 - 0.52 * ridge)
        #define FOG_TINT mix(fogAir, linearToOutputTexel(vec4(uSkyTop * 0.64, 1.0)).rgb, ridge)
        #include <fog_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, edge);`,
      );
  };
  mat.customProgramCacheKey = () => `region-ground-v2-${canopy}`;
  return mat;
}

/** Slopes of the hills and forest cover as small pictures for the ground shader. */
function fields(region: RegionData) {
  const { cols, rows, cell } = region.doc.heights;
  const h = region.heights;
  const lean = new Uint8Array(cols * rows * 2);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const at = (a: number, b: number) =>
        h[Math.min(rows - 1, Math.max(0, b)) * cols + Math.min(cols - 1, Math.max(0, a))]!;
      const gx = (at(c + 1, r) - at(c - 1, r)) / (2 * cell);
      const gz = (at(c, r + 1) - at(c, r - 1)) / (2 * cell);
      const len = Math.hypot(gx, gz, 1);
      lean[(r * cols + c) * 2] = Math.round((0.5 - (0.5 * gx) / len) * 255);
      lean[(r * cols + c) * 2 + 1] = Math.round((0.5 - (0.5 * gz) / len) * 255);
    }
  const slopes = new THREE.DataTexture(lean, cols, rows, THREE.RGFormat);
  const { cols: fc, rows: fr } = region.doc.forest;
  const cover = new Uint8Array(fc * fr);
  // Pictures are read from the bottom up, the grid runs from the north down.
  for (let r = 0; r < fr; r++)
    for (let c = 0; c < fc; c++) cover[(fr - 1 - r) * fc + c] = region.woodCells[r * fc + c]! * 17;
  const wood = new THREE.DataTexture(cover, fc, fr, THREE.RedFormat);
  for (const t of [slopes, wood]) {
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
  }
  return { slopes, wood };
}

function mesh(pos: number[] | Float32Array, index: number[] | Uint32Array, mat: THREE.Material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index instanceof Uint32Array ? new THREE.BufferAttribute(index, 1) : index);
  g.computeBoundingSphere();
  // The normal comes from the slope picture; three.js still wants the attribute.
  const n = new Int8Array(g.getAttribute('position').count * 3);
  for (let i = 1; i < n.length; i += 3) n[i] = 127;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true));
  return new THREE.Mesh(g, mat);
}

/** Hills on every `skip`-th grid line, and the flat plain round the modelled land. */
/**
 * A second, coarser set of triangles on the same grid of points, a quarter as many, for land
 * seen from kilometres away. `North.update` picks one of the two.
 */
function withCoarse(
  m: THREE.Mesh,
  nx: number,
  nz: number,
  solid: (k: number) => boolean = () => true,
) {
  const fine = m.geometry.getIndex()!.array;
  const coarse: number[] = [];
  for (let j = 0; j < nz - 1; j += 2)
    for (let i = 0; i < nx - 1; i += 2) {
      const [r, d] = [Math.min(i + 2, nx - 1), Math.min(j + 2, nz - 1)];
      const [a, b, c, e] = [j * nx + i, d * nx + i, j * nx + r, d * nx + r];
      if (solid(a) || solid(b) || solid(c) || solid(e)) coarse.push(a, b, c, c, b, e);
    }
  const both = new Uint32Array(fine.length + coarse.length);
  both.set(fine);
  both.set(coarse, fine.length);
  m.geometry.setIndex(new THREE.BufferAttribute(both, 1));
  m.geometry.setDrawRange(0, fine.length);
  m.userData.detail = { fine: fine.length, coarse: coarse.length };
  return m;
}

function buildGround(region: RegionData, mat: THREE.Material, skip: number) {
  const { cell, cols, rows } = region.doc.heights;
  const [west, north, east, south] = region.doc.extent;
  const nx = Math.floor((cols - 1) / skip) + 1;
  const nz = Math.floor((rows - 1) / skip) + 1;
  const pos = new Float32Array(nx * nz * 3);
  const index = new Uint32Array((nx - 1) * (nz - 1) * 6);
  for (let j = 0, k = 0, n = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      pos[k++] = west + i * skip * cell;
      pos[k++] = region.heights[j * skip * cols + i * skip]! - 0.05;
      pos[k++] = north + j * skip * cell;
      if (i === nx - 1 || j === nz - 1) continue;
      const a = j * nx + i;
      index.set([a, a + nx, a + 1, a + 1, a + nx, a + nx + 1], n);
      n += 6;
    }
  const hills = withCoarse(mesh(pos, index, mat), nx, nz);
  hills.name = 'northern hills';

  // Strips west, south and east of the 16 km square that outskirts.ts draws in detail.
  const flat: number[] = [];
  const order: number[] = [];
  const strip = (x0: number, x1: number, z0: number, z1: number) => {
    const [a, b] = [Math.ceil((x1 - x0) / 1500), Math.ceil((z1 - z0) / 1500)];
    const base = flat.length / 3;
    for (let j = 0; j <= b; j++)
      for (let i = 0; i <= a; i++) {
        flat.push(x0 + ((x1 - x0) * i) / a, -0.05, z0 + ((z1 - z0) * j) / b);
        if (i === a || j === b) continue;
        const k = base + j * (a + 1) + i;
        order.push(k, k + a + 1, k + 1, k + 1, k + a + 1, k + a + 2);
      }
  };
  const edge = north + (nz - 1) * skip * cell;
  strip(west, -FLAT, edge, south);
  strip(FLAT, east, edge, south);
  strip(-FLAT, FLAT, FLAT, south);
  if (edge < -FLAT) strip(-FLAT, FLAT, edge, -FLAT);
  const plain = mesh(flat, order, mat);
  plain.name = 'far plain';
  return [hills, plain];
}

/** Where the forest is drawn as a leafy roof: Charkose Jhadi between Tarahara and Dharan. */
const JHADI = { x0: -12000, x1: 16000, z0: -16600, z1: -1500 } as const;
const ROOF = 15; // metres to the tree tops
const VERGE = 13; // from the middle of the highway to the first trees
const CLEAR = 235; // the roof along the highway is laid out to follow the road

/** Squares of side 512 m of road points, to find how far the highway is. */
function roadDistance(line: readonly number[]) {
  const cells = new Map<string, { x: number; z: number }[]>();
  const size = 512;
  for (const p of along(line, 12)) {
    const k = `${Math.floor(p.x / size)},${Math.floor(p.z / size)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(p);
  }
  return (x: number, z: number) => {
    let best = Infinity;
    const [i, j] = [Math.floor(x / size), Math.floor(z / size)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const p of cells.get(`${a},${b}`) ?? [])
          best = Math.min(best, Math.hypot(p.x - x, p.z - z));
    return best;
  };
}

function buildCanopy(region: RegionData, mat: THREE.Material, skip: number, hills: number) {
  const size = 50 * skip;
  const away = roadDistance(region.doc.highway);
  const nx = Math.round((JHADI.x1 - JHADI.x0) / size) + 1;
  const nz = Math.round((JHADI.z1 - JHADI.z0) / size) + 1;
  const rand = mulberry32(400);
  const pos = new Float32Array(nx * nz * 3);
  const tall = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = JHADI.x0 + i * size;
      const z = JHADI.z0 + j * size;
      const cover = region.wood(x, z);
      const k = j * nx + i;
      const up = THREE.MathUtils.smoothstep(cover, 0.35, 0.8);
      const clear = up > 0 && away(x, z) < CLEAR;
      tall[k] = up > 0 && !clear ? 1 : 0;
      pos[k * 3] = x + (rand() - 0.5) * size * 0.4;
      pos[k * 3 + 1] =
        region.height(x, z, hills) + (tall[k] ? up * (ROOF - 3 + rand() * 6) - (1 - up) * 2 : -8);
      pos[k * 3 + 2] = z + (rand() - 0.5) * size * 0.4;
    }
  const index: number[] = [];
  for (let j = 0; j + 1 < nz; j++)
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      if (tall[a]! + tall[a + 1]! + tall[a + nx]! + tall[a + nx + 1]! === 0) continue;
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  const bulk = withCoarse(mesh(pos, index, mat), nx, nz, (k) => tall[k] === 1);
  bulk.name = 'Charkose Jhadi';

  // Along the highway the roof is a strip each side that starts right at the verge.
  const steps = [VERGE, VERGE + 1.5, 34, 80, 140, 200, CLEAR + 60 * skip];
  const rise = [0, 0.5, 0.66, 0.72, 0.75, 0.9, 0.85]; // single trees stand out of it here
  const side: number[] = [];
  const order: number[] = [];
  const road = along(region.doc.highway, 30).filter((p) => p.z < JHADI.z1 && p.z > JHADI.z0);
  for (const hand of [-1, 1]) {
    const base = side.length / 3;
    road.forEach((p, i) => {
      steps.forEach((s, j) => {
        const x = p.x - p.dz * s * hand;
        const z = p.z + p.dx * s * hand;
        const look = Math.max(s, 65);
        const cover = region.wood(p.x - p.dz * look * hand, p.z + p.dx * look * hand);
        const up = THREE.MathUtils.smoothstep(cover, 0.4, 0.85);
        const y = up > 0.02 ? up * rise[j]! * (ROOF - 2 + rand() * 4.5) : -8;
        side.push(x, region.height(x, z, hills) + y, z);
        if (!i || !j) return;
        const a = base + i * steps.length + j;
        const [b, c, d] = [a - 1, a - steps.length, a - steps.length - 1];
        order.push(...(hand > 0 ? [d, c, b, b, c, a] : [d, b, c, b, a, c]));
      });
    });
  }
  const verge = mesh(side, order, mat);
  verge.name = 'forest along the highway';
  (verge.material as THREE.Material).side = THREE.DoubleSide;
  return [bulk, verge];
}

interface Grove {
  crowns: THREE.Matrix4[];
  trunks: THREE.Matrix4[];
  tints: THREE.Color[];
}

/** Trees with a leafy crown up close and a handful of leaf cards from further off. */
export class Woods {
  readonly group = new THREE.Group();
  private readonly cells = new Map<string, Grove>();
  private readonly near: { fine: THREE.Object3D[]; rough: THREE.Object3D; at: THREE.Sphere }[] = [];
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly rand: () => number,
    /** Drawn within this distance (m), with every leaf within `close`. */
    private readonly range: number,
    private readonly close: number,
  ) {}

  add(cell: string, x: number, y: number, z: number, h: number, r: number) {
    const g =
      this.cells.get(cell) ??
      this.cells.set(cell, { crowns: [], trunks: [], tints: [] }).get(cell)!;
    const { q, v, s, rand } = this;
    q.setFromAxisAngle(this.up, rand() * 6.3);
    g.crowns.push(new THREE.Matrix4().compose(v.set(x, y + h * 0.7, z), q, s.set(r, h * 0.31, r)));
    g.trunks.push(new THREE.Matrix4().compose(v.set(x, y - 0.5, z), q, s.set(1, h * 0.72, 1)));
    g.tints.push(
      new THREE.Color().setHSL(0.235 + rand() * 0.08, 0.36 + rand() * 0.2, 0.17 + rand() * 0.13),
    );
  }

  /** A garden tree: a low, broad crown of two or three rounded masses on a short trunk. */
  bushy(cell: string, x: number, z: number, h: number, r: number) {
    this.add(cell, x, 0, z, h, r);
    const g = this.cells.get(cell)!;
    const { q, v, s, rand } = this;
    const deep = h * 0.4;
    g.crowns.at(-1)!.compose(v.set(x, h - deep, z), q, s.set(r, deep, r));
    g.trunks
      .at(-1)!
      .compose(v.set(x, -0.3, z), q, s.set(0.55 + h * 0.04, h * 0.6, 0.55 + h * 0.04));
    const tint = g.tints.at(-1)!;
    const turn = rand() * 6.3;
    for (let i = 0; i < (h > 5 ? 2 : 1); i++) {
      const a = turn + i * (2 + rand());
      const k = 0.62 + rand() * 0.2;
      v.set(x + Math.cos(a) * r * 0.75, h * (0.42 + rand() * 0.14), z + Math.sin(a) * r * 0.75);
      g.crowns.push(new THREE.Matrix4().compose(v, q, s.set(r * k, deep * k, r * k)));
      g.tints.push(tint.clone().multiplyScalar(0.84 + rand() * 0.2));
    }
  }

  build() {
    const fine = crownGeometry(84, 0.62);
    const rough = crownGeometry(15, 1.35);
    const trunk = new THREE.CylinderGeometry(0.2, 0.36, 1, 5, 1, true).translate(0, 0.5, 0);
    const leaf = leafMaterial();
    const bark = new THREE.MeshLambertMaterial({ color: '#6E604C' });
    for (const g of this.cells.values()) {
      const make = (geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Matrix4[]) => {
        const o = new THREE.InstancedMesh(geo, mat, at.length);
        at.forEach((m, i) => o.setMatrixAt(i, m));
        if (mat === leaf) g.tints.forEach((c, i) => o.setColorAt(i, c));
        o.computeBoundingSphere();
        this.group.add(o);
        return o;
      };
      const far = make(rough, leaf, g.crowns);
      this.near.push({
        fine: [make(fine, leaf, g.crowns), make(trunk, bark, g.trunks)],
        rough: far,
        at: far.boundingSphere!,
      });
    }
    return this;
  }

  update(eye: THREE.Vector3) {
    for (const { fine, rough, at } of this.near) {
      const d = at.center.distanceTo(eye) - at.radius;
      rough.visible = d < this.range && d >= this.close;
      for (const o of fine) o.visible = d < this.close;
    }
  }
}

/** Sal trees along the highway, standing out of the leafy roof on both sides. */
function buildRoadside(region: RegionData, hills: number, fine: boolean) {
  const rand = mulberry32(52);
  const woods = new Woods(rand, fine ? 1900 : 1300, fine ? 170 : 90);
  woods.group.name = 'trees along the highway';
  const deep = fine ? 210 : 45;
  const gap = fine ? 10.5 : 13;
  for (const p of along(region.doc.highway, gap)) {
    if (p.z > -4000 || p.z < JHADI.z0) continue;
    for (const hand of [-1, 1])
      for (let row = VERGE - 1; row < deep; row += gap * (row < 40 ? 0.8 : 1.15)) {
        const off = row + (rand() - 0.4) * 6;
        const x = p.x - p.dz * off * hand + p.dx * (rand() - 0.5) * gap;
        const z = p.z + p.dx * off * hand + p.dz * (rand() - 0.5) * gap;
        const look = Math.max(65, off);
        const [h, r] = [14 + rand() * 8, 3.4 + rand() * 2.4];
        if (region.wood(p.x - p.dz * look * hand, p.z + p.dx * look * hand) < 0.55) continue;
        woods.add(`${Math.floor(p.at / 260)}`, x, region.height(x, z, hills), z, h, r);
      }
  }
  return woods.build();
}

/** Gardens between the houses of Dharan and Bhedetar. */
function buildGardens(region: RegionData, hills: number, fine: boolean) {
  const rand = mulberry32(61);
  const woods = new Woods(rand, fine ? 6500 : 3000, 120);
  woods.group.name = 'gardens of Dharan and Bhedetar';
  const [hx, hz] = [region.numbers('houseX'), region.numbers('houseZ')];
  for (let i = 0; i < hx.length; i += fine ? 3 : 9) {
    const a = rand() * 6.3;
    const x = hx[i]! / 2 + Math.cos(a) * 11;
    const z = hz[i]! / 2 - 20000 + Math.sin(a) * 11;
    const cell = `${Math.floor(x / 900)},${Math.floor(z / 900)}`;
    woods.add(cell, x, region.height(x, z, hills), z, 7 + rand() * 8, 3.2 + rand() * 3);
  }
  return woods.build();
}

/** The hill top of Bhedetar is seen from close by: single trees stand on it. */
function buildHilltop(region: RegionData, hills: number, fine: boolean) {
  const rand = mulberry32(73);
  const woods = new Woods(rand, fine ? 2600 : 1400, 110);
  woods.group.name = 'trees of Bhedetar';
  const spot = region.doc.places.find((p) => p.id === 'bhedetar');
  if (!spot) return woods.build();
  const road = along(region.doc.highway, 8).filter(
    (p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 560,
  );
  const [hx, hz] = [region.numbers('houseX'), region.numbers('houseZ')];
  const built: [number, number][] = [[spot.x, spot.z]];
  for (let i = 0; i < hx.length; i++) {
    const [x, z] = [hx[i]! / 2, hz[i]! / 2 - 20000];
    if (Math.hypot(x - spot.x, z - spot.z) < 560) built.push([x, z]);
  }
  const gap = fine ? 9 : 15;
  for (let u = -520; u < 520; u += gap)
    for (let v = -520; v < 520; v += gap) {
      const x = spot.x + u + (rand() - 0.5) * gap;
      const z = spot.z + v + (rand() - 0.5) * gap;
      const far = Math.hypot(u, v);
      if (far > 520 || rand() > 1.25 - far / 640) continue;
      if (region.wood(x, z) < 0.3 + rand() * 0.35) continue;
      if (road.some((p) => Math.hypot(p.x - x, p.z - z) < 13)) continue;
      if (built.some(([a, b]) => Math.hypot(a - x, b - z) < 15)) continue;
      const cell = `${Math.floor(x / 260)},${Math.floor(z / 260)}`;
      woods.add(cell, x, region.height(x, z, hills), z, 8 + rand() * 7, 3 + rand() * 2.4);
    }
  return woods.build();
}

/** Ribbons laid over the hills; `lines` are [width, x, z, …]. */
function drape(
  region: RegionData,
  lines: readonly number[][],
  hills: number,
  lift: number,
  /** Half the width that has to clear the hillside. */
  bed?: number,
) {
  const pos: number[] = [];
  const index: number[] = [];
  for (const line of lines) {
    const half = line[0]! / 2;
    const wide = bed ?? half;
    along(line.slice(1), 24).forEach((p, i) => {
      const [ax, az] = [p.x - p.dz * half, p.z + p.dx * half];
      const [bx, bz] = [p.x + p.dz * half, p.z - p.dx * half];
      // A road is level across: cut into the hill on one side, banked up on the other.
      const ground = (s: number) => region.height(p.x + p.dz * s, p.z - p.dx * s, hills);
      const y = Math.max(ground(-wide), ground(0), ground(wide)) + lift;
      const k = pos.length / 3;
      pos.push(ax, y, az, bx, y, bz);
      if (i) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function buildRoads(region: RegionData, hills: number) {
  const beyond: number[] = [];
  for (const p of along(region.doc.highway, 12)) if (p.z < -FLAT + 15) beyond.push(p.x, p.z);
  const make = (lines: number[][], colour: string, lift: number, bed?: number) => {
    const m = new THREE.Mesh(
      drape(region, lines, hills, lift, bed),
      new THREE.MeshLambertMaterial({
        color: colour,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -4,
      }),
    );
    return m;
  };
  const verge = make([[17, ...beyond]], '#8E8468', 0.35, 6);
  const main = make([[11, ...beyond]], '#625F5B', 0.6, 6);
  const line = make([[0.3, ...beyond]], '#D9D4C2', 0.72, 6);
  const rest = make(region.doc.roads, '#7E7A72', 0.4);
  main.name = 'Koshi Highway to Bhedetar';
  rest.name = 'roads of the north';
  return [verge, main, line, rest];
}

// prettier-ignore
const WALLS = [
  '#D6CCB9', '#CDB48E', '#B98A74', '#93ABB6', '#CDB978', '#AFA08C', '#DDD8CC', '#9C8E83',
  '#C9C2B4', '#8FA38D', '#BFB3A6', '#A8604A',
];
const HOUSE_CELL = 1500;
const HOMES_SEEN = 11000; // metres; further off the satellite picture is enough

/** Dharan, Bhedetar and the hamlets between: boxes on real footprints. */
function buildHouses(region: RegionData, hills: number, fine: boolean) {
  const group = new THREE.Group();
  group.name = 'houses of Dharan and Bhedetar';
  const get = (n: string) => region.numbers(n);
  const [hx, hz, hw, hd] = [get('houseX'), get('houseZ'), get('houseW'), get('houseD')];
  const [turn, floors] = [get('houseTurn'), get('houseFloors')];
  const cells = new Map<string, number[]>();
  for (let i = 0; i < hx.length; i++) {
    if (!fine && (hw[i]! * hd[i]!) / 4 < 95) continue;
    const k = `${Math.floor(hx[i]! / 2 / HOUSE_CELL)},${Math.floor(hz[i]! / 2 / HOUSE_CELL)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(i);
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  // No floor under a house.
  for (const name of ['position', 'normal', 'uv']) {
    const a = box.getAttribute(name) as THREE.BufferAttribute;
    const n = a.itemSize * 6;
    const kept = [...a.array.slice(0, n * 3), ...a.array.slice(n * 4)];
    box.setAttribute(name, new THREE.Float32BufferAttribute(kept, a.itemSize));
  }
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.uniforms.uNight = NIGHT;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSize; varying vec3 vOn; varying float vTop; varying float vLuck;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vOn = position * vSize;
        vTop = step(0.5, normal.y);
        vLuck = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${AIR_GLSL}
        uniform float uNight;
        varying vec3 vSize; varying vec3 vOn; varying float vTop; varying float vLuck;
        float glass;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        glass = 0.0;
        if (vTop > 0.5) {
          vec3 roof = vLuck < 0.66 ? vec3(0.27, 0.255, 0.235) * (0.75 + vLuck) : vLuck < 0.8 ? vec3(0.07, 0.17, 0.33) : vLuck < 0.91 ? vec3(0.3, 0.085, 0.055) : vec3(0.38, 0.4, 0.4);
          vec2 rim = min(vOn.xz + vSize.xz * 0.5, vSize.xz * 0.5 - vOn.xz);
          diffuseColor.rgb = roof * (min(rim.x, rim.y) < 0.35 ? 1.25 : 0.95);
        } else {
          // Three metres to a floor, a window every two and a half.
          float across = abs(vOn.x) > vSize.x * 0.499 ? vOn.z : vOn.x;
          vec2 at = vec2(across / 2.6 + 0.5, (vOn.y - 3.0) / 3.1);
          vec2 in2 = abs(fract(at) - vec2(0.5, 0.55));
          float px = fwidth(vOn.y) + fwidth(across);
          float sharp = 1.0 - smoothstep(0.7, 2.6, px);
          float pane = step(in2.x, 0.23) * step(in2.y, 0.25);
          glass = mix(0.2, pane, sharp);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.08, 0.1), glass * 0.8);
          diffuseColor.rgb *= 1.0 - 0.35 * sharp * step(fract(at.y), 0.07);
          float lit = step(0.52, fract(sin(dot(floor(at) + vLuck * 40.0, vec2(12.9, 78.2))) * 43758.5));
          glass *= mix(0.45, lit, sharp);
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += mix(vec3(1.0, 0.62, 0.28), vec3(0.8, 0.9, 1.0), step(0.75, vLuck)) * glass * uNight * 0.85;`,
      );
  };
  mat.customProgramCacheKey = () => 'region-houses-v1';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const [p, s, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  for (const list of cells.values()) {
    const rand = mulberry32(list[0]! + 7);
    const o = new THREE.InstancedMesh(box, mat, list.length);
    list.forEach((i, k) => {
      const [x, z] = [hx[i]! / 2, hz[i]! / 2 - 20000];
      q.setFromAxisAngle(up, (-turn[i]! / 255) * Math.PI);
      // Three metres of foundation, so nothing floats on a slope.
      m.compose(
        p.set(x, region.height(x, z, hills) - 3, z),
        q,
        s.set(hw[i]! / 2, floors[i]! * 3.1 + 3.6 + rand() * 0.8, hd[i]! / 2),
      );
      o.setMatrixAt(k, m);
      o.setColorAt(k, c.set(WALLS[Math.floor(rand() * WALLS.length)]!));
    });
    o.computeBoundingSphere();
    group.add(o);
  }
  return group;
}

/** Lamps of the towns and the highway: points of light, seen from Itahari on a clear night. */
function buildLamps(region: RegionData, hills: number) {
  const at: number[] = [];
  for (const p of along(region.doc.highway, 70))
    if (p.z < -FLAT && region.wood(p.x, p.z - 200) < 0.9)
      at.push(p.x + p.dz * 7, region.height(p.x, p.z, hills) + 8, p.z - p.dx * 7);
  const [hx, hz] = [region.numbers('houseX'), region.numbers('houseZ')];
  for (let i = 0; i < hx.length; i += 7) {
    const [x, z] = [hx[i]! / 2 + 6, hz[i]! / 2 - 20000];
    at.push(x, region.height(x, z, hills) + 7, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uNight: NIGHT, uMist: SKY_MIST, uRain: AIR.rain },
      vertexShader: /* glsl */ `
        uniform float uNight;
        uniform float uMist;
        uniform float uRain;
        varying vec3 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = max(1.0, -mv.z);
          float r = fract(sin(dot(position.xz, vec2(12.9898, 78.233))) * 43758.5453);
          // At the foot of the hills many lamps share a pixel. Temper their
          // combined light at a distance, and let rain or mist close the view.
          float veil = max(uMist, uRain);
          float light = mix(0.038, 1.0, exp(-d / 3500.0)) * (1.0 - veil * smoothstep(100.0, 3500.0, d));
          vC = mix(vec3(1.0, 0.62, 0.3), vec3(0.85, 0.92, 1.0), step(0.62, r)) * uNight * light;
          gl_PointSize = clamp(2100.0 / d, 1.2, 9.0);
          gl_Position = uNight < 0.02 ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vC * 1.5 * exp(-r * r * 3.5), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.name = 'lamps of the north';
  points.frustumCulled = false;
  return points;
}

/** The look-out tower of Bhedetar and Dharan's clock tower. Both by memory, not measured. */
function buildTowers(region: RegionData, hills: number) {
  const group = new THREE.Group();
  group.name = 'towers of the north';
  const plaster = new THREE.MeshLambertMaterial({ color: '#F1E8D6' });
  const trim = new THREE.MeshLambertMaterial({ color: '#A8372B' });
  const dark = new THREE.MeshLambertMaterial({ color: '#3B4650' });
  const put = (
    into: THREE.Group,
    g: THREE.BufferGeometry,
    mat: THREE.Material,
    y: number,
    x = 0,
    z = 0,
  ) => {
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    into.add(m);
    return m;
  };
  const place = (id: string) => region.doc.places.find((p) => p.id === id);

  const hill = place('bhedetar');
  if (hill) {
    const t = new THREE.Group();
    put(t, new THREE.CylinderGeometry(2.6, 3.4, 26, 8), plaster, 13 - 3);
    for (let k = 0; k < 4; k++) {
      const y = 5 + k * 5.4;
      put(t, new THREE.CylinderGeometry(4.6, 4.6, 0.35, 8), trim, y);
      put(t, new THREE.CylinderGeometry(4.5, 4.5, 1, 8, 1, true), plaster, y + 0.7);
    }
    put(t, new THREE.CylinderGeometry(5.4, 5.4, 0.4, 8), plaster, 23.4);
    put(t, new THREE.CylinderGeometry(5.3, 5.3, 1.1, 8, 1, true), trim, 24.1);
    for (let k = 0; k < 8; k++)
      put(
        t,
        new THREE.CylinderGeometry(0.16, 0.16, 3.2, 6),
        dark,
        25.2,
        Math.cos((k * Math.PI) / 4) * 4.8,
        Math.sin((k * Math.PI) / 4) * 4.8,
      );
    put(t, new THREE.ConeGeometry(6.3, 3, 8), trim, 28.2);
    put(t, new THREE.ConeGeometry(0.35, 2.6, 6), plaster, 30.8);
    t.position.set(hill.x, region.height(hill.x, hill.z, hills), hill.z);
    group.add(t);
  }
  const town = place('dharan');
  if (town) {
    const t = new THREE.Group();
    put(t, new THREE.BoxGeometry(6, 5, 6), trim, 2);
    put(t, new THREE.BoxGeometry(4, 20, 4), plaster, 13);
    put(t, new THREE.BoxGeometry(5, 0.6, 5), trim, 23.2);
    put(t, new THREE.BoxGeometry(4.4, 5, 4.4), plaster, 26);
    for (let k = 0; k < 4; k++) {
      const face = put(t, new THREE.CylinderGeometry(1.5, 1.5, 0.2, 24), dark, 26);
      face.position.x = Math.sin((k * Math.PI) / 2) * 2.25;
      face.position.z = Math.cos((k * Math.PI) / 2) * 2.25;
      face.rotation.set(Math.PI / 2, 0, (k * Math.PI) / 2);
      if (k % 2) face.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    }
    put(t, new THREE.ConeGeometry(3.8, 4.6, 4).rotateY(Math.PI / 4), trim, 30.8);
    t.position.set(town.x, region.height(town.x, town.z, hills), town.z);
    group.add(t);
  }
  return group;
}

const NAMES: Record<string, Pick<LandmarkRecord, 'en' | 'ne' | 'range' | 'view' | 'top'>> = {
  itahari: {
    en: 'Itahari',
    ne: 'इटहरी',
    top: 60,
    range: [1500, 60000],
    view: { back: 330, up: 240, from: 160 },
  },
  budhi_khola: {
    en: 'Budhi Khola',
    ne: 'बुढी खोला',
    top: 12,
    range: [0, 5000],
    view: { back: 118, up: 40, from: 48 },
  },
  charkose_jhadi: {
    en: 'Charkose Jhadi',
    ne: 'चारकोसे झाडी',
    top: 40,
    range: [300, 40000],
    view: { back: 3300, up: 780, from: 186 },
  },
  dharan: {
    en: 'Dharan',
    ne: 'धरान',
    top: 40,
    range: [300, 60000],
    view: { back: 2300, up: 640, from: 190 },
  },
  budhasubba: {
    en: 'Budhasubba Mandir',
    ne: 'बुढासुब्बा मन्दिर',
    top: 14,
    range: [0, 6000],
    view: { back: 700, up: 260, from: 190 },
  },
  bhedetar: {
    en: 'Bhedetar',
    ne: 'भेडेटार',
    top: 40,
    range: [120, 60000],
    view: { back: 760, up: 190, from: 196 },
  },
};

export class North {
  readonly group = new THREE.Group();
  /** Places to fly to, with their names. */
  readonly places: LandmarkRecord[];
  private far = false;
  private readonly homes: { o: THREE.Object3D; at: THREE.Sphere }[] = [];
  private readonly traffic: RoadTraffic;

  /** `fine`: everything on a computer; a lighter country on a phone. */
  static *steps(region: RegionData, picture: THREE.Texture, fine: boolean): Steps<North> {
    picture.colorSpace = THREE.SRGBColorSpace;
    picture.anisotropy = 8;
    const skip = fine ? 1 : 2;
    const look: GroundLook = { picture, ...fields(region), region };
    yield;
    const woods = [buildRoadside(region, skip, fine)];
    yield;
    woods.push(buildGardens(region, skip, fine));
    yield;
    woods.push(buildHilltop(region, skip, fine));
    yield;
    const houses = buildHouses(region, skip, fine);
    yield;
    const parts: THREE.Object3D[] = buildGround(region, groundMaterial(look, false), skip);
    yield;
    parts.push(...buildCanopy(region, groundMaterial(look, true), skip, skip));
    yield;
    parts.push(...buildRoads(region, skip), ...woods.map((w) => w.group), houses);
    yield;
    parts.push(buildLamps(region, skip), buildTowers(region, skip));
    yield;
    return new North(region, skip, fine, [picture, look.slopes, look.wood], woods, houses, parts);
  }

  private constructor(
    private readonly region: RegionData,
    /** Every how many grid lines the hills are drawn on; heights must be asked for the same. */
    private readonly skip: number,
    fine: boolean,
    private readonly textures: THREE.Texture[],
    private readonly woods: Woods[],
    houses: THREE.Object3D,
    parts: THREE.Object3D[],
  ) {
    this.group.name = 'the north';
    this.traffic = new RoadTraffic(
      along(region.doc.highway, STEP)
        .filter((p) => p.z < -1155) // nearer, the highway has its own (trafficView.ts)
        .map((p) => ({ ...p, y: this.height(p.x, p.z) + (p.z < -FLAT ? 0.75 : 0.05) })),
      fine ? 90 : 36,
      'traffic to Dharan',
      (eye) => eye.z < -900 || eye.y > 400,
    );
    this.group.add(...parts, this.traffic.mesh);
    this.places = [
      this.place('itahari', 0, 0),
      ...region.doc.places.map((p) => this.place(p.id, p.x, p.z)),
    ];
    for (const o of houses.children)
      this.homes.push({ o, at: (o as THREE.InstancedMesh).boundingSphere! });
  }

  private place(id: string, x: number, z: number): LandmarkRecord {
    return { id, kind: 'far', status: 'from_data', x, z, y: this.height(x, z), ...NAMES[id]! };
  }

  /** Ground height at a scene position. */
  height(x: number, z: number) {
    return this.region.height(x, z, this.skip);
  }

  /** The lowest a flying visitor may be: over the ground, and in the forest over its roof. */
  above(x: number, z: number) {
    const trees = THREE.MathUtils.smoothstep(this.region.wood(x, z), 0.05, 0.4);
    const hills = THREE.MathUtils.smoothstep(-z, FLAT - 400, FLAT);
    return this.height(x, z) + 3 + 11 * hills + (ROOF + 9) * trees;
  }

  update(dt: number, eye: THREE.Vector3) {
    // From the town the hills are 15 km away and the forest 5: a quarter of the triangles do.
    const far = eye.z > -2600 && eye.y < 900;
    if (far !== this.far) {
      this.far = far;
      for (const o of this.group.children) {
        const d = o.userData.detail as { fine: number; coarse: number } | undefined;
        if (d) (o as THREE.Mesh).geometry.setDrawRange(far ? d.fine : 0, far ? d.coarse : d.fine);
      }
    }
    for (const { o, at } of this.homes)
      o.visible = at.center.distanceTo(eye) - at.radius < HOMES_SEEN;
    for (const w of this.woods) w.update(eye);
    this.traffic.update(dt, eye);
  }

  dispose() {
    for (const t of this.textures) t.dispose();
  }
}
