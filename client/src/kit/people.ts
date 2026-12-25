import { asset, unpacked } from './asset';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIR_GLSL, airUniforms } from '../world/atmosphere';
import {
  BONES,
  CLIP_ROW,
  CLIPS,
  Mover,
  moves,
  ROWS,
  type Bone,
  type Body,
  type Clip,
} from './gait';

/**
 * The people of Itahari: twelve modelled bodies with faces, hair and local dress
 * (pipeline/09_people.py), each worn by many in their own colours, size and shade of skin.
 * A walking crowd costs no more than a standing one: the graphics card bends every body from
 * a picture of their movements (gait.ts), and those further off are drawn with fewer triangles.
 */

export const KINDS = ['man', 'sari', 'kurta', 'pupil', 'elder'] as const;
export type Kind = (typeof KINDS)[number];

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

// ------------------------------------------------------------------------------ the bodies

export interface Model {
  name: string;
  kind: Kind;
  height: number;
  /** Close by, across the street, far off. */
  levels: THREE.BufferGeometry[];
  body: Body;
}

const tints = new Map<string, THREE.Color>();

/** A colour by its name, read once: hundreds of people are painted in every frame. */
function tint(name: string) {
  let c = tints.get(name);
  if (!c) tints.set(name, (c = new THREE.Color(name)));
  return c;
}

const VERTEX = 24; // bytes, see figures.py

/** people.bin as figures.py writes it. */
export function readPeople(file: ArrayBuffer): Model[] {
  const view = new DataView(file);
  if (view.getUint32(0) !== 0x49545050) throw new Error('not a file of people');
  const start = 8 + view.getUint32(4, true);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, start - 8))) as {
    bones: string[];
    models: {
      name: string;
      kind: Kind;
      height: number;
      low: [number, number, number];
      size: number;
      joints: [number, number, number][];
      levels: { at: number; vertices: number; triangles: number }[];
    }[];
  };
  if (index.bones.join() !== BONES.join()) throw new Error('people.bin has other bones');
  return index.models.map((m) => {
    let front = 0;
    const palm = { L: new THREE.Vector4(), R: new THREE.Vector4() };
    const hand = { L: BONES.indexOf('handL'), R: BONES.indexOf('handR') };
    const levels = m.levels.map(({ at, vertices, triangles }) => {
      const from = start + at;
      const position = new Float32Array(vertices * 3);
      const normal = new Int8Array(vertices * 3);
      const uv = new Uint16Array(vertices * 2);
      const cloth = new Uint8Array(vertices * 2);
      const bone = new Uint8Array(vertices * 4);
      const load = new Uint8Array(vertices * 4);
      for (let i = 0; i < vertices; i++) {
        const o = from + i * VERTEX;
        for (let k = 0; k < 3; k++) {
          position[i * 3 + k] = (view.getUint16(o + k * 2, true) / 65535) * m.size + m.low[k]!;
          normal[i * 3 + k] = view.getInt8(o + 8 + k);
        }
        const y = position[i * 3 + 1]! / m.height;
        if (y > 0.66 && y < 0.74 && Math.abs(position[i * 3 + 2]!) < 0.1)
          front = Math.max(front, position[i * 3]!);
        cloth[i * 2] = view.getUint16(o + 6, true);
        cloth[i * 2 + 1] = view.getUint8(o + 11);
        uv[i * 2] = view.getUint16(o + 12, true);
        uv[i * 2 + 1] = view.getUint16(o + 14, true);
        for (let k = 0; k < 4; k++) {
          bone[i * 4 + k] = view.getUint8(o + 16 + k);
          load[i * 4 + k] = view.getUint8(o + 20 + k);
        }
        for (const side of ['L', 'R'] as const)
          if (bone[i * 4] === hand[side] && load[i * 4]! > 200) {
            const [x, h, z] = position.subarray(i * 3, i * 3 + 3);
            palm[side].add(new THREE.Vector4(x, h, z, 1));
          }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(normal, 3, true));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
      g.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 2));
      g.setAttribute('aBone', new THREE.BufferAttribute(bone, 4));
      g.setAttribute('aLoad', new THREE.BufferAttribute(load, 4, true));
      const tris = new Uint16Array(triangles * 3);
      for (let i = 0; i < tris.length; i++)
        tris[i] = view.getUint16(from + vertices * VERTEX + i * 2, true);
      g.setIndex(new THREE.BufferAttribute(tris, 1));
      return g;
    });
    const joints = Object.fromEntries(
      BONES.map((b, i) => [b, new THREE.Vector3(...m.joints[i]!)]),
    ) as Record<Bone, THREE.Vector3>;
    const { name, kind, height } = m;
    const middle = (side: 'L' | 'R') => {
      const { x, y, z, w } = palm[side];
      return new THREE.Vector3(x, y, z).divideScalar(w).sub(joints[`hand${side}`]);
    };
    const body = { joints, height, front, palm: { L: middle('L'), R: middle('R') } };
    return { name, kind, height, levels, body };
  });
}

/** Everyone, with their pictures. */
export interface People {
  models: Model[];
  skins: THREE.Texture[];
}

export async function loadPeople(signal?: AbortSignal, anisotropy = 4): Promise<People> {
  const res = await fetch(asset('/people/people.bin'), { signal });
  if (!res.ok) throw new Error(`people.bin: ${res.status}`);
  const models = readPeople(await unpacked(res));
  const loader = new THREE.TextureLoader();
  const skins = await Promise.all(
    models.map(async ({ name }) => {
      const t = await loader.loadAsync(asset(`/people/${name}.webp`));
      t.flipY = false;
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(4, anisotropy);
      return t;
    }),
  );
  return { models, skins };
}

// ------------------------------------------------------------------------------ the material

/** Bends a body: shared by its picture and its shadow. */
export const BEND = /* glsl */ `
attribute vec2 aCloth; // 0 as it is, 1 main garment, 2 second garment, 3 skin; open to the sky
attribute vec4 aBone;
attribute vec4 aLoad;
attribute vec3 aPose; // two rows of the picture of movements, how much of the second
uniform highp sampler2D tMoves;
uniform vec2 uMoves;
vec4 moveRow(float bone, float r, float row) {
  return texture2D(tMoves, vec2((bone * 3.0 + r + 0.5) * uMoves.x, (row + 0.5) * uMoves.y));
}
void moveRows(float row, out vec4 x, out vec4 y, out vec4 z) {
  x = y = z = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    float w = aLoad[i];
    if (w > 0.0) {
      x += moveRow(aBone[i], 0.0, row) * w;
      y += moveRow(aBone[i], 1.0, row) * w;
      z += moveRow(aBone[i], 2.0, row) * w;
    }
  }
}
void bend(out vec4 x, out vec4 y, out vec4 z) {
  moveRows(aPose.x, x, y, z);
  if (aPose.z > 0.001) {
    vec4 a, b, c;
    moveRows(aPose.y, a, b, c);
    x = mix(x, a, aPose.z);
    y = mix(y, b, aPose.z);
    z = mix(z, c, aPose.z);
  }
}`;

interface Moves {
  tMoves: THREE.IUniform<THREE.Texture>;
  uMoves: THREE.IUniform<THREE.Vector2>;
}

function peopleMaterial(map: THREE.Texture, own: Moves) {
  const mat = new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.45 });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${BEND}
        attribute vec4 aWear; // the second garment's colour, who
        varying vec3 vDye;
        varying vec3 vOpen; // open to the sky, skin, who
        varying vec3 vSelf;`,
      )
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
        float skin = step(2.5, aCloth.x);
        vDye = skin > 0.5 ? mix(vec3(1.16, 1.13, 1.1), vec3(0.66, 0.6, 0.55), fract(aWear.w * 7.31))
          : aCloth.x > 1.5 ? aWear.rgb : aCloth.x > 0.5 ? instanceColor.rgb : vec3(1.0);
        vOpen = vec3(aCloth.y / 255.0, skin, aWear.w);
        vSelf = position;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        vec4 bx, by, bz;
        bend(bx, by, bz);
        vec3 objectNormal = vec3(dot(bx.xyz, normal), dot(by.xyz, normal), dot(bz.xyz, normal));`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec4 at = vec4(position, 1.0);
        vec3 transformed = vec3(dot(bx, at), dot(by, at), dot(bz, at));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        ${AIR_GLSL}
        varying vec3 vDye;
        varying vec3 vOpen;
        varying vec3 vSelf;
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
        /* glsl */ `
        {
          // Cloth is stored undyed; what has a colour of its own, a gold border, keeps it.
          vec3 k = diffuseColor.rgb;
          float hi = max(k.r, max(k.g, k.b)), lo = min(k.r, min(k.g, k.b));
          float own = smoothstep(0.12, 0.3, (hi - lo) / max(hi, 0.02)) * (1.0 - vOpen.y);
          diffuseColor.rgb = mix(k * vDye, k, own);
        }
        if (uHoli > 0.01) {
          // Thrown powder: a few big smudges of colour on everybody.
          vec3 q = vSelf * 5.0 + vOpen.z * 50.0;
          for (int i = 0; i < 3; i++) {
            float k = float(i);
            float m = smoothstep(0.56, 0.7, pNoise(q + k * 17.0));
            float hue = fract(vOpen.z * 3.7 + k * 0.31);
            vec3 dye = clamp(abs(fract(hue + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
            diffuseColor.rgb = mix(diffuseColor.rgb, dye * 0.8 + 0.04, m * uHoli * 0.9);
          }
        }`,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        // Under the chin, between arm and body: less of the sky, and a little of the sun's.
        float shade = vOpen.x;
        reflectedLight.indirectDiffuse *= shade;
        reflectedLight.directDiffuse *= mix(1.0, shade, 0.45);
`,
      );
  };
  mat.customProgramCacheKey = () => 'people-v2';
  return mat;
}

/** The same body drawn by something else than its own material, such as its shadow. */
export type Bent = THREE.InstancedMesh & { userData: { moves: Moves } };

// ------------------------------------------------------------------------------ the crowd

const wood = (g: THREE.BufferGeometry, shade: number) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  const c = new Float32Array(n.getAttribute('position').count * 3).fill(shade);
  n.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return n;
};
function umbrellaGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  // Eight panels pulled down between the ribs.
  const canopy = new THREE.SphereGeometry(0.62, 32, 5, 0, Math.PI * 2, 0, Math.PI * 0.36);
  const p = canopy.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i)) / 0.56;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const dip = 1 - 0.07 * r * r * Math.abs(Math.sin(a * 4));
    p.setXYZ(i, p.getX(i) * dip, (p.getY(i) - 0.62) * 0.72 * (2 - dip) + 0.62, p.getZ(i) * dip);
  }
  canopy.computeVertexNormals();
  parts.push(wood(canopy.translate(0.2, 1.5, 0.1), 1));
  parts.push(
    wood(new THREE.CylinderGeometry(0.008, 0.008, 1.12, 5).translate(0.2, 1.59, 0.13), 0.1),
  );
  parts.push(
    wood(new THREE.CylinderGeometry(0.014, 0.014, 0.11, 6).translate(0.2, 1.06, 0.13), 0.06),
  );
  return mergeGeometries(parts, false)!;
}
/** A helmet with its visor, round the middle of the head. */
export function helmetGeometry() {
  const shell = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.74);
  shell.scale(0.148, 0.15, 0.127);
  const p = shell.getAttribute('position');
  // Open in front, lower behind.
  for (let i = 0; i < p.count; i++)
    if (p.getY(i) < -0.02 && p.getX(i) > 0.02) p.setX(i, p.getX(i) * 0.9);
  shell.computeVertexNormals();
  const visor = new THREE.SphereGeometry(1, 14, 5, Math.PI * 0.67, Math.PI * 0.66, Math.PI * 0.33, Math.PI * 0.27); // prettier-ignore
  visor.scale(0.153, 0.153, 0.132);
  return mergeGeometries([wood(shell, 1), wood(visor, 0.05)], false)!;
}
const HELMETS = ['#1C1D20', '#1C1D20', '#8E1D22', '#C9CBCE', '#23407A', '#1C1D20', '#3A3D42'];

const UMBRELLAS = ['#23262B', '#2D4F7A', '#8A2F3A', '#23262B', '#3E6B4F', '#B98A45'];

/** Who can be whom, and how often. */
const PARTS: Record<string, number> = { dai: 4, bhai: 4, kaka: 3, winter: 1, didi: 2, aama: 1, bahini: 4, bhauju: 3, nani: 2, schoolboy: 1, schoolgirl: 1, baje: 1 }; // prettier-ignore
const JEANS = ['#41557A', '#2B3550', '#5D7296', '#23262B'];
const WAYS: Record<Kind, readonly Clip[]> = {
  man: ['stand', 'talk', 'fold', 'phone', 'stand', 'behind', 'talk'],
  sari: ['stand', 'talk', 'fold', 'stand', 'talk'],
  kurta: ['talk', 'phone', 'stand', 'fold', 'stand'],
  pupil: ['stand', 'talk', 'stand', 'phone'],
  elder: ['behind', 'stand', 'behind', 'talk'],
};

export interface Pose {
  /** Radians of the walking cycle … */
  phase?: number;
  /** … and the length of the stride, 0 standing … 1 walking briskly. */
  stride?: number;
  /** What they do while they stand; by who they are when left out. */
  clip?: Clip;
  /** 0–1 while they come and go. */
  grown?: number;
  umbrella?: boolean;
}

interface Slot {
  mesh: Bent;
  n: number;
}

/**
 * Draws whoever is about. Call `begin`, then `put` each visible person, then `end`; only
 * the people actually put are sent to the graphics card.
 */
export class Crowd {
  readonly group = new THREE.Group();
  /** Everyone's bodies, for their shadows (movingShadows.ts). */
  readonly bodies: Bent[] = [];
  private slots: Slot[][] = [];
  private models: Model[] = [];
  private byKind = new Map<Kind, number[]>();
  private readonly umbrellas: THREE.InstancedMesh;
  private readonly phones: THREE.InstancedMesh;
  private readonly helmets: THREE.InstancedMesh;
  private heads = new Map<string, THREE.Matrix4>();
  private covered = 0;
  /** Soft patch of shade under each. */
  private readonly shade: THREE.InstancedMesh;
  private standing = 0;
  private open = 0;
  private calls = 0;
  private time = 0;
  private near = 12;
  private mid = 42;
  private readonly eye = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly flat = new THREE.Matrix4();
  private readonly c = new THREE.Color();

  /** `most`: how many can be about at once. */
  constructor(
    private readonly most: number,
    people?: People | null,
  ) {
    this.group.name = 'people';
    this.umbrellas = this.extra(umbrellaGeometry(), 'umbrellas');
    this.phones = this.extra(wood(new THREE.BoxGeometry(0.075, 0.15, 0.01), 1), 'phones');
    this.helmets = this.extra(helmetGeometry(), 'helmets');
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
      most,
    );
    this.shade.name = 'people contact shadows';
    this.shade.frustumCulled = false;
    this.shade.renderOrder = 1;
    this.group.add(this.shade);
    if (people) this.meet(people);
  }

  private extra(g: THREE.BufferGeometry, name: string) {
    const mesh = new THREE.InstancedMesh(
      g,
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
      this.most,
    );
    mesh.setColorAt(0, this.c.set('#1b1c20'));
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private meet({ models, skins }: People) {
    this.models = models;
    const { data, width, height } = moves(models.map((m) => m.body));
    const half = new Uint16Array(data.length);
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]!);
    const picture = new THREE.DataTexture(
      half,
      width,
      height,
      THREE.RGBAFormat,
      THREE.HalfFloatType,
    );
    picture.magFilter = picture.minFilter = THREE.LinearFilter; // from one row to the next
    picture.needsUpdate = true;
    const own: Moves = {
      tMoves: { value: picture },
      uMoves: { value: new THREE.Vector2(1 / width, 1 / height) },
    };
    this.slots = models.map((model, i) => {
      const mat = peopleMaterial(skins[i]!, own);
      const share = Math.min(this.most, Math.ceil(this.most / 2) + 8);
      return model.levels.map((g, level) => {
        const n = level === 0 ? Math.min(24, this.most) : share;
        const wear = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        const pose = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        g.setAttribute('aWear', wear.setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('aPose', pose.setUsage(THREE.DynamicDrawUsage));
        const mesh = Object.assign(new THREE.InstancedMesh(g, mat, n), {
          userData: { moves: own, plain: level === 2 },
        });
        mesh.setColorAt(0, this.c.set('#fff'));
        mesh.name = `people: ${model.name} ${level}`;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.count = 0;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        this.bodies.push(mesh);
        return { mesh, n: 0 };
      });
    });
    models.forEach((m, i) => {
      const list = this.byKind.get(m.kind) ?? [];
      for (let k = 0; k < (PARTS[m.name] ?? 1); k++) list.push(i);
      this.byKind.set(m.kind, list);
    });
  }

  /** `sharp` 1 on an ordinary laptop; more draws people finely from further off. */
  begin(eye: THREE.Vector3, time: number, sharp = 1) {
    this.eye.copy(eye);
    this.time = time;
    this.near = 11 * sharp;
    this.mid = 32 * sharp;
    this.standing = this.open = this.calls = this.covered = 0;
    for (const levels of this.slots) for (const s of levels) s.n = 0;
  }

  /** The body `look` has; each person keeps theirs. */
  private who(look: Look) {
    const list = this.byKind.get(look.kind);
    return list ? list[Math.floor(look.who * 7919) % list.length]! : -1;
  }

  put(look: Look, x: number, y: number, z: number, dx: number, dz: number, pose: Pose = {}) {
    const i = this.who(look);
    if (i < 0) return;
    const { phase = 0, stride = 0, grown = 1, umbrella = false } = pose;
    const s = (look.size * grown * 1.65) / this.models[i]!.height;
    // Local +x along the heading, +z to its right.
    this.m.set(dx * s, 0, -dz * s, x, 0, s, 0, y, dz * s, 0, dx * s, z, 0, 0, 0, 1);
    const up = umbrella && look.umbrella;
    const ways = WAYS[look.kind];
    let clip = pose.clip ?? ways[Math.floor(look.who * 6007) % ways.length]!;
    if (up && !pose.clip) clip = 'hold';
    this.draw(i, look, this.m, up ? 'walkHold' : 'walk', phase / (Math.PI * 2), clip, 1 - stride);
    if (this.standing < this.most) {
      const r = (clip === 'sit' ? 1 : 0.62) * look.size * grown;
      this.flat.set(r, 0, 0, x, 0, 1, 0, y + 0.085, 0, 0, r, z, 0, 0, 0, 1);
      this.shade.setMatrixAt(this.standing++, this.flat);
    }
    const k = look.size * grown;
    this.m.set(dx * k, 0, -dz * k, x, 0, k, 0, y, dz * k, 0, dx * k, z, 0, 0, 0, 1);
    if (up && this.open < this.most) {
      this.umbrellas.setMatrixAt(this.open, this.m);
      this.umbrellas.setColorAt(
        this.open++,
        tint(UMBRELLAS[Math.floor(look.who * 997) % UMBRELLAS.length]!),
      );
    } else if (clip === 'phone' && stride < 0.1 && this.calls < this.most) {
      const { front } = this.models[i]!.body;
      const px = (front * 1.65) / this.models[i]!.height + 0.205;
      this.flat.makeRotationZ(0.75).setPosition(px, 1.24, 0.03);
      this.phones.setMatrixAt(this.calls++, this.flat.premultiply(this.m));
    }
  }

  /** Someone in or on something that moves; `m` places its clip (seat, ride, pillion). */
  place(look: Look, m: THREE.Matrix4, clip: Clip, helmet = false) {
    const i = this.who(look);
    if (i < 0) return;
    this.draw(i, look, m, clip, 0, clip, 1);
    if (!helmet || this.covered >= this.most) return;
    this.flat.multiplyMatrices(m, this.head(i, clip));
    this.helmets.setMatrixAt(this.covered, this.flat);
    const c = HELMETS[Math.floor(look.who * 4409) % HELMETS.length]!;
    this.helmets.setColorAt(this.covered++, tint(c));
  }

  /** The middle of the head, holding still in `clip`. */
  private head(i: number, clip: Clip) {
    const name = `${i} ${clip}`;
    let at = this.heads.get(name);
    if (!at) {
      const { body, height } = this.models[i]!;
      const m = new Mover(body);
      m.play(clip, 0);
      const up = new THREE.Vector3(0.012, height - 0.118 - body.joints.head.y, 0);
      up.applyQuaternion(m.turn.head).add(m.at.head);
      at = new THREE.Matrix4().makeRotationFromQuaternion(m.turn.head).setPosition(up);
      this.heads.set(name, at);
    }
    return at;
  }

  private draw(
    i: number,
    look: Look,
    m: THREE.Matrix4,
    a: Clip,
    turn: number,
    b: Clip,
    mix: number,
  ) {
    const e = m.elements;
    const far = Math.hypot(e[12] - this.eye.x, e[13] + 1 - this.eye.y, e[14] - this.eye.z);
    const levels = this.slots[i]!;
    let level = far < this.near ? 0 : far < this.mid ? 1 : 2;
    while (level < 2 && levels[level]!.n >= levels[level]!.mesh.instanceMatrix.count) level++;
    const slot = levels[level]!;
    if (slot.n >= slot.mesh.instanceMatrix.count) return;
    const n = slot.n++;
    slot.mesh.setMatrixAt(n, m);
    slot.mesh.setColorAt(n, tint(look.a));
    const g = slot.mesh.geometry;
    const jeans = this.models[i]!.name === 'nani';
    const lower = tint(jeans ? JEANS[Math.floor(look.who * 503) % JEANS.length]! : look.b);
    (g.getAttribute('aWear') as THREE.BufferAttribute).setXYZW(
      n, lower.r, lower.g, lower.b, look.who,
    ); // prettier-ignore
    const row = (clip: Clip, t: number) =>
      i * ROWS + CLIP_ROW[clip] + (t - Math.floor(t)) * CLIPS[clip].frames;
    // Everybody at their own moment, some a little slower than others.
    const t = this.time / (CLIPS[b].seconds * (0.9 + 0.3 * look.who)) + look.who * 37;
    (g.getAttribute('aPose') as THREE.BufferAttribute).setXYZ(n, row(a, turn), row(b, t), mix);
  }

  end() {
    for (const levels of this.slots)
      for (const { mesh, n } of levels) {
        mesh.count = n;
        mesh.visible = n > 0;
        if (!n) continue;
        const { aWear, aPose } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
        for (const a of [mesh.instanceMatrix, mesh.instanceColor!, aWear!, aPose!]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, n * a.itemSize);
          a.needsUpdate = true;
        }
      }
    for (const [mesh, n] of [
      [this.shade, this.standing],
      [this.umbrellas, this.open],
      [this.phones, this.calls],
      [this.helmets, this.covered],
    ] as const) {
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const levels of this.slots)
      for (const { mesh } of levels) {
        mesh.geometry.dispose();
        const mat = mesh.material as THREE.MeshLambertMaterial;
        mat.map?.dispose();
        mat.dispose();
        mesh.userData.moves.tMoves.value.dispose();
        mesh.dispose();
      }
  }
}
