import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR_GLSL, airUniforms } from '../world/atmosphere';

/**
 * People as they dress in Itahari: shirt and trousers, sari, kurta suruwal with a shawl,
 * school uniform, and an older man in waistcoat and dhaka topi. Feet at y = 0, facing +x,
 * about 1.65 m tall. Each kind is one instanced mesh; legs and arms swing in the vertex
 * shader, so a walking crowd costs no more than a standing one.
 */

export const KINDS = ['man', 'sari', 'kurta', 'pupil', 'elder'] as const;
export type Kind = (typeof KINDS)[number];

const OWN = 0;
const TOP = 1; // main garment, tinted per person
const LOWER = 2; // second garment
const SKIN = 3;
const BODY = 0;
const LEGS = [1, 2] as const;
const ARMS = [3, 4] as const;
const SKIRT = 5;

type Piece = { g: THREE.BufferGeometry; colour?: string; tint?: number; limb?: number };
type Point = [number, number, number];

/** Round body part from [radius, height] pairs, flattened front to back. */
const turned = (profile: [number, number][], depth = 0.62, seg = 9) =>
  new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    seg,
  ).scale(depth, 1, 1);

function limb(a: Point, b: Point, r0: number, r1: number, seg = 6) {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const len = from.distanceTo(to);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    to.clone().sub(from).normalize(),
  );
  return new THREE.CylinderGeometry(r1, r0, len, seg, 1)
    .applyQuaternion(q)
    .translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}
const ball = (r: Point, at: Point, w = 8, h = 6) =>
  new THREE.SphereGeometry(1, w, h).scale(...r).translate(...at);
const slab = (s: Point, at: Point, turn: Point = [0, 0, 0]) =>
  new THREE.BoxGeometry(...s)
    .rotateX(turn[0])
    .rotateY(turn[1])
    .rotateZ(turn[2])
    .translate(...at);

const HAIR = '#1B1512';
const SHOE = '#2A2522';

const head = (): Piece[] => [
  { g: limb([-0.005, 1.4, 0], [0.005, 1.52, 0], 0.052, 0.046), tint: SKIN },
  { g: ball([0.094, 0.122, 0.082], [0.012, 1.585, 0], 9, 7), tint: SKIN },
  { g: ball([0.018, 0.024, 0.014], [0.108, 1.575, 0], 5, 4), tint: SKIN },
];
const hair = (back = 0): Piece[] => [
  {
    g: new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.56)
      .scale(0.103, 0.118, 0.092)
      .rotateZ(0.42)
      .translate(-0.006, 1.6, 0),
    colour: HAIR,
  },
  ...(back ? [{ g: ball([0.05, 0.055, 0.055], [-0.11, 1.57, 0], 6, 5), colour: HAIR }] : []),
];
const legs = (tint: number, colour: string, wide = 1): Piece[] =>
  ([1, -1] as const).flatMap((s, i) => [
    {
      g: limb([0, 0.9, 0.075 * s], [0, 0.07, 0.085 * s], 0.088 * wide, 0.056 * wide),
      tint,
      colour,
      limb: LEGS[i],
    },
    {
      g: ball([0.115, 0.045, 0.045], [0.045, 0.045, 0.085 * s], 7, 4),
      colour: SHOE,
      limb: LEGS[i],
    },
  ]);
/** `sleeve`: how much of the arm the garment covers, 0–1. */
const arms = (tint: number, sleeve: number, wide = 1): Piece[] =>
  ([1, -1] as const).flatMap((s, i) => {
    const shoulder: Point = [0, 1.365, 0.185 * s];
    const elbow: Point = [-0.01, 1.11, 0.225 * s];
    const wrist: Point = [0.07, 0.88, 0.215 * s];
    const out: Piece[] = [
      { g: ball([0.058 * wide, 0.06, 0.055], shoulder, 6, 5), tint, limb: ARMS[i] },
      { g: limb(shoulder, elbow, 0.05 * wide, 0.043 * wide), tint, limb: ARMS[i] },
      {
        g: limb(elbow, wrist, sleeve > 0.6 ? 0.044 * wide : 0.036, sleeve > 0.6 ? 0.036 : 0.026),
        tint: sleeve > 0.6 ? tint : SKIN,
        limb: ARMS[i],
      },
      { g: ball([0.04, 0.045, 0.022], [0.085, 0.845, 0.213 * s], 6, 4), tint: SKIN, limb: ARMS[i] },
    ];
    return out;
  });

const MODELS: Record<Kind, () => Piece[]> = {
  man: () => [
    ...head(),
    ...hair(),
    ...legs(LOWER, '#ffffff'),
    ...arms(TOP, 0.4),
    {
      g: turned([
        [0.0, 0.84], [0.158, 0.84], [0.163, 0.95], [0.158, 1.08], [0.178, 1.25], [0.176, 1.35], [0.11, 1.425], [0.05, 1.44],
      ]), // prettier-ignore
      tint: TOP,
    },
    { g: slab([0.02, 0.5, 0.018], [0.107, 1.12, 0]), tint: TOP, colour: '#d8d8d8' },
  ],
  sari: () => [
    ...head(),
    ...hair(1),
    ...arms(LOWER, 0.3),
    {
      g: turned([[0.13, 1.0], [0.136, 1.1], [0.165, 1.24], [0.158, 1.34], [0.1, 1.42], [0.05, 1.435]], 0.7), // prettier-ignore
      tint: LOWER,
    },
    {
      g: turned(
        [[0.245, 0.03], [0.235, 0.12], [0.205, 0.45], [0.2, 0.75], [0.196, 0.88], [0.15, 1.0], [0.13, 1.04]],
        0.8,
        12,
      ), // prettier-ignore
      tint: TOP,
      limb: SKIRT,
    },
    // Pleats in front, the end of the cloth over the left shoulder and down the back.
    {
      g: slab([0.03, 0.86, 0.12], [0.172, 0.48, 0.02], [0, 0, 0.05]),
      tint: TOP,
      colour: '#e2e2e2',
      limb: SKIRT,
    },
    { g: slab([0.025, 0.52, 0.15], [0.112, 1.18, -0.01], [0.62, 0, 0.04]), tint: TOP },
    { g: slab([0.2, 0.025, 0.12], [0.0, 1.415, -0.125], [-0.25, 0, 0]), tint: TOP },
    {
      g: slab([0.02, 0.72, 0.24], [-0.135, 1.06, -0.07], [0, 0, -0.06]),
      tint: TOP,
      colour: '#e8e8e8',
    },
    ...([1, -1] as const).map((s) => ({
      g: ball([0.09, 0.03, 0.04], [0.1, 0.03, 0.07 * s], 6, 3),
      tint: SKIN,
    })),
  ],
  kurta: () => [
    ...head(),
    ...hair(1),
    { g: limb([-0.115, 1.55, 0], [-0.125, 1.12, 0], 0.03, 0.018, 5), colour: HAIR },
    ...legs(LOWER, '#ffffff', 1.12),
    ...arms(TOP, 0.9),
    {
      g: turned(
        [[0.225, 0.48], [0.205, 0.68], [0.188, 0.86], [0.146, 1.04], [0.168, 1.24], [0.16, 1.34], [0.1, 1.42], [0.05, 1.435]],
        0.68,
        11,
      ), // prettier-ignore
      tint: TOP,
      limb: SKIRT,
    },
    // Shawl: over the chest, both ends hanging behind.
    { g: slab([0.03, 0.09, 0.3], [0.105, 1.33, 0], [0, 0, 0.35]), tint: LOWER },
    ...([1, -1] as const).flatMap((s) => [
      { g: slab([0.17, 0.03, 0.08], [0.01, 1.42, 0.12 * s], [0.35 * s, 0, 0]), tint: LOWER },
      {
        g: slab([0.02, 0.62, 0.09], [-0.13, 1.1, 0.12 * s], [0, 0, -0.05]),
        tint: LOWER,
        colour: '#ececec',
      },
    ]),
  ],
  pupil: () => [
    ...head(),
    ...hair(),
    ...legs(LOWER, '#ffffff'),
    ...arms(TOP, 0.4),
    {
      g: turned([[0.0, 0.84], [0.15, 0.84], [0.152, 1.0], [0.166, 1.25], [0.162, 1.35], [0.1, 1.42], [0.05, 1.44]]), // prettier-ignore
      tint: TOP,
    },
    { g: slab([0.014, 0.3, 0.05], [0.108, 1.22, 0]), tint: LOWER },
    { g: ball([0.1, 0.2, 0.15], [-0.17, 1.14, 0], 8, 6), colour: '#3C4A78' },
    ...([1, -1] as const).map((s) => ({
      g: slab([0.015, 0.36, 0.035], [0.108, 1.22, 0.1 * s], [0, 0, 0.12]),
      colour: '#2F3A60',
    })),
  ],
  elder: () => [
    ...head(),
    ...legs(LOWER, '#ffffff', 1.05),
    ...arms(TOP, 0.9),
    {
      g: turned([[0.2, 0.66], [0.186, 0.8], [0.17, 0.95], [0.168, 1.1], [0.178, 1.26], [0.17, 1.35], [0.1, 1.42], [0.05, 1.44]]), // prettier-ignore
      tint: TOP,
      limb: SKIRT,
    },
    // Waistcoat, open in front.
    {
      g: new THREE.CylinderGeometry(0.186, 0.182, 0.5, 10, 1, true, 0.45, Math.PI * 2 - 0.9)
        .rotateY(Math.PI / 2)
        .scale(0.68, 1, 1)
        .translate(0, 1.13, 0),
      colour: '#3B352E',
    },
    // Dhaka topi: higher at one side, creased along the top.
    {
      g: new THREE.CylinderGeometry(0.066, 0.1, 0.095, 9)
        .scale(1.05, 1, 0.9)
        .rotateX(0.12)
        .translate(-0.004, 1.71, 0),
      colour: '#B4505F',
    },
    {
      g: new THREE.CylinderGeometry(0.1, 0.101, 0.03, 9)
        .scale(1.05, 1, 0.9)
        .translate(-0.004, 1.665, 0),
      colour: '#2C2A3A',
    },
    { g: slab([0.02, 0.05, 0.1], [0.098, 1.535, 0]), colour: '#D9D5CC' },
  ],
};

export function personGeometry(kind: Kind): THREE.BufferGeometry {
  const colour = new THREE.Color();
  const parts = MODELS[kind]().map(({ g, colour: own, tint = OWN, limb: part = BODY }) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    const n = ng.getAttribute('position').count;
    const nrm = ng.getAttribute('normal');
    const col = new Float32Array(n * 3);
    const body = new Float32Array(n * 2);
    colour.set(own ?? '#ffffff');
    for (let i = 0; i < n; i++) {
      const shade = 0.9 + 0.1 * nrm.getY(i);
      col.set([colour.r * shade, colour.g * shade, colour.b * shade], i * 3);
      body.set([tint, part], i * 2);
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ng.setAttribute('aBody', new THREE.BufferAttribute(body, 2));
    return ng;
  });
  const out = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!out) throw new Error(`could not merge ${kind}`);
  return out;
}

function peopleMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        attribute vec2 aBody;
        attribute vec3 aPace; // phase of the step, length of the stride, who
        attribute vec3 aWear;
        uniform float uTime;
        varying vec4 vBody;
        mat2 gSwing;
        float gPivot;`,
      )
      .replace(
        '#include <color_vertex>',
        /* glsl */ `#include <color_vertex>
        vColor.rgb = color;
        if (aBody.x > 2.5) vColor.rgb *= mix(vec3(0.44, 0.235, 0.13), vec3(0.255, 0.125, 0.068), fract(aPace.z * 7.31));
        else if (aBody.x > 1.5) vColor.rgb *= aWear;
        else if (aBody.x > 0.5) vColor.rgb *= instanceColor.rgb;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `#include <beginnormal_vertex>
        float stride = sin(aPace.x) * aPace.y;
        float a = 0.0;
        gPivot = 0.0;
        if (aBody.y > 4.5) a = stride * 0.07;
        else if (aBody.y > 2.5) { a = (aBody.y > 3.5 ? 0.5 : -0.5) * stride; gPivot = 1.36; }
        else if (aBody.y > 0.5) { a = (aBody.y > 1.5 ? -0.52 : 0.52) * stride; gPivot = 0.88; }
        gSwing = mat2(cos(a), sin(a), -sin(a), cos(a));
        objectNormal.xy = gSwing * objectNormal.xy;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        float skirt = step(4.5, aBody.y);
        float pivot = mix(gPivot, 1.0, skirt);
        transformed.xy = gSwing * (transformed.xy - vec2(0.0, pivot)) + vec2(0.0, pivot);
        transformed.y += abs(cos(aPace.x)) * 0.035 * aPace.y;
        // Nobody stands perfectly still.
        float idle = 1.0 - aPace.y;
        transformed.z += sin(uTime * 0.7 + aPace.z * 40.0) * 0.012 * idle * transformed.y;
        transformed.x += sin(uTime * 0.5 + aPace.z * 90.0) * 0.008 * idle * transformed.y;
        vBody = vec4(position, aPace.z + aBody.x * 0.1);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${AIR_GLSL}
        varying vec4 vBody;
        float pHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float pNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(pHash(i), pHash(i + vec3(1, 0, 0)), f.x), mix(pHash(i + vec3(0, 1, 0)), pHash(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(pHash(i + vec3(0, 0, 1)), pHash(i + vec3(1, 0, 1)), f.x), mix(pHash(i + vec3(0, 1, 1)), pHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `#include <color_fragment>
        if (uHoli > 0.01) {
          // Thrown powder: a few big smudges of colour on everybody.
          vec3 q = vBody.xyz * 5.0 + vBody.w * 50.0;
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            float m = smoothstep(0.56, 0.7, pNoise(q + k * 17.0));
            float hue = fract(vBody.w * 3.7 + k * 0.31);
            vec3 dye = clamp(abs(fract(hue + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, dye * 0.8 + 0.04, m * uHoli * 0.9);
          }
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'people-v1';
  return mat;
}

export interface Look {
  kind: Kind;
  /** Main garment and second garment. */
  a: string;
  b: string;
  size: number;
  umbrella: boolean;
  who: number;
}

const pickOf = <T>(rand: () => number, list: readonly T[]) =>
  list[Math.floor(rand() * list.length)]!;
const SHIRTS = [
  '#DAD7CE',
  '#5E6F93',
  '#8A4A46',
  '#58755A',
  '#B98A45',
  '#6C7076',
  '#3E4752',
  '#9FB2C4',
];
const TROUSERS = ['#2B2F3A', '#4A4238', '#5C6470', '#23262B', '#7A6B55'];
const SARIS = [
  '#B3273A',
  '#C8443A',
  '#1F7A5A',
  '#C98B2B',
  '#7A2E68',
  '#2D5F9A',
  '#D8693F',
  '#A83A6B',
];
const BLOUSES = ['#6B1E2A', '#2B3B2E', '#8C6A24', '#3A2440'];
const KURTAS = [
  '#C46A86',
  '#3E8F8A',
  '#E0B24A',
  '#8A5CA8',
  '#D9D2C2',
  '#B5473E',
  '#5C7FB5',
  '#7A9A4E',
];
const SHAWLS = ['#F0E6CF', '#A83A4B', '#2F4F6F', '#D98A3A', '#F0E6CF'];

/** Someone, dressed; `kind` when it matters who they are. */
export function dress(rand: () => number, kind?: Kind): Look {
  const r = rand();
  const k = kind ?? (r < 0.46 ? 'man' : r < 0.66 ? 'sari' : r < 0.9 ? 'kurta' : 'elder');
  const [a, b] =
    k === 'man'
      ? [pickOf(rand, SHIRTS), pickOf(rand, TROUSERS)]
      : k === 'sari'
        ? [pickOf(rand, SARIS), pickOf(rand, BLOUSES)]
        : k === 'kurta'
          ? [pickOf(rand, KURTAS), pickOf(rand, SHAWLS)]
          : k === 'pupil'
            ? [rand() < 0.5 ? '#EDEEF0' : '#BFD2E6', rand() < 0.6 ? '#26305A' : '#6A2A34']
            : [
                pickOf(rand, ['#E6E1D3', '#CFC8B4', '#D9D9D4']),
                pickOf(rand, ['#E6E1D3', '#BDB49E']),
              ];
  const size =
    k === 'pupil'
      ? 0.7 + rand() * 0.2
      : k === 'sari' || k === 'kurta'
        ? 0.91 + rand() * 0.08
        : 0.97 + rand() * 0.1;
  return { kind: k, a, b, size, umbrella: rand() < 0.62, who: rand() };
}

function umbrellaGeometry() {
  const canopy = new THREE.ConeGeometry(0.56, 0.2, 9, 1, true).translate(0.05, 2.04, 0.1);
  const stick = new THREE.CylinderGeometry(0.01, 0.01, 1.05, 4).translate(0.05, 1.58, 0.1);
  const parts = [canopy, stick].map((g, i) => {
    const n = g.toNonIndexed();
    n.deleteAttribute('uv');
    const c = new Float32Array(n.getAttribute('position').count * 3).fill(i ? 0.12 : 1);
    n.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return n;
  });
  return mergeGeometries(parts, false)!;
}
const UMBRELLAS = ['#23262B', '#2D4F7A', '#8A2F3A', '#23262B', '#3E6B4F', '#B98A45'];

/**
 * Draws whoever is about. Call `begin`, then `put` each visible person, then `end`; only
 * the people actually put are sent to the graphics card.
 */
export class Crowd {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<Kind, { mesh: THREE.InstancedMesh; n: number }>();
  private readonly umbrellas: THREE.InstancedMesh;
  /** Soft patch of shade under each: the shadow map is not redrawn for people. */
  private readonly shade: THREE.InstancedMesh;
  private standing = 0;
  private open = 0;
  private readonly m = new THREE.Matrix4();
  private readonly flat = new THREE.Matrix4();
  private readonly c = new THREE.Color();

  constructor(counts: Record<Kind, number>) {
    this.group.name = 'people';
    const mat = peopleMaterial();
    let all = 0;
    for (const kind of KINDS) {
      const n = Math.max(1, counts[kind]);
      all += n;
      const g = personGeometry(kind);
      for (const name of ['aPace', 'aWear'])
        g.setAttribute(
          name,
          new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(
            THREE.DynamicDrawUsage,
          ),
        );
      const mesh = new THREE.InstancedMesh(g, mat, n);
      mesh.setColorAt(0, this.c.set('#fff'));
      mesh.name = `people: ${kind}`;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes.set(kind, { mesh, n: 0 });
      this.group.add(mesh);
    }
    this.umbrellas = new THREE.InstancedMesh(
      umbrellaGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      all,
    );
    this.umbrellas.setColorAt(0, this.c);
    this.umbrellas.name = 'umbrellas';
    this.umbrellas.frustumCulled = false;
    this.group.add(this.umbrellas);
    const dark = new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetUnits: -10,
    });
    dark.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vAt;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position.xz * 2.0;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vAt;')
        .replace(
          '#include <color_fragment>',
          'diffuseColor.a = 0.5 * pow(max(0.0, 1.0 - length(vAt)), 1.4);',
        );
    };
    this.shade = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      dark,
      all,
    );
    this.shade.name = 'people contact shadows';
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 1;
    this.group.add(this.shade);
  }

  begin() {
    this.standing = 0;
    for (const m of this.meshes.values()) m.n = 0;
    this.open = 0;
  }

  /** `phase` in radians of the walking cycle, `stride` 0 standing … 1 walking briskly. */
  put(
    look: Look,
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    phase: number,
    stride: number,
    grown = 1,
    umbrella = false,
  ) {
    const slot = this.meshes.get(look.kind)!;
    if (slot.n >= slot.mesh.instanceMatrix.count) return;
    const i = slot.n++;
    const s = look.size * grown;
    // Local +x along the heading, +z to its right.
    this.m.set(dx * s, 0, -dz * s, x, 0, s, 0, y, dz * s, 0, dx * s, z, 0, 0, 0, 1);
    slot.mesh.setMatrixAt(i, this.m);
    if (y >= 0) {
      this.flat.set(0.62 * s, 0, 0, x, 0, 1, 0, 0.085, 0, 0, 0.62 * s, z, 0, 0, 0, 1);
      this.shade.setMatrixAt(this.standing++, this.flat);
    }
    slot.mesh.setColorAt(i, this.c.set(look.a));
    const g = slot.mesh.geometry;
    (g.getAttribute('aPace') as THREE.BufferAttribute).setXYZ(i, phase, stride, look.who);
    this.c.set(look.b);
    (g.getAttribute('aWear') as THREE.BufferAttribute).setXYZ(i, this.c.r, this.c.g, this.c.b);
    if (umbrella && look.umbrella) {
      this.umbrellas.setMatrixAt(this.open, this.m);
      this.umbrellas.setColorAt(
        this.open++,
        this.c.set(UMBRELLAS[Math.floor(look.who * 997) % UMBRELLAS.length]!),
      );
    }
  }

  end() {
    for (const { mesh, n } of this.meshes.values()) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
      mesh.geometry.getAttribute('aPace').needsUpdate = true;
      mesh.geometry.getAttribute('aWear').needsUpdate = true;
    }
    this.shade.count = this.standing;
    this.shade.visible = this.standing > 0;
    this.shade.instanceMatrix.needsUpdate = true;
    this.umbrellas.count = this.open;
    this.umbrellas.visible = this.open > 0;
    this.umbrellas.instanceMatrix.needsUpdate = this.umbrellas.instanceColor!.needsUpdate = true;
  }
}
