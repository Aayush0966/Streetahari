import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The monument at the centre of Itahari Chowk, modelled from five Google Street View
 * captures shared by the owner (Dec 2026; used as reference only, never shipped). Sizes are ratios measured on photo 2 (column ≈ 32% of the
 * platform's width, disc ≈ 35%, beam ≈ 50%), scaled by people standing next to it:
 *
 *   - round black platform, ~6.6 m across and 0.75 m high, grey stone top
 *   - white swan planters and a stainless chain railing round the edge
 *   - four white classical columns (~2.3 m) with plants on top
 *   - a dark blue central column in a small basin, under a maroon disc
 *   - four figures in traditional dress standing on the disc, arms raised, holding up
 *     two crossed beams of red brick with rows of holes (one level, one tilted, which is
 *     why it reads as an X from some sides and a T from others)
 *   - a CCTV / floodlight pole beside the platform
 *
 * Built at the origin, +y up; World places it at the junction centre.
 */

export const MONUMENT_HEIGHT = 6.6; // top of the tilted beam, metres

const PLATFORM_R = 3.3;
const PLATFORM_H = 0.75;
const COLUMN_H = 2.1; // central column, platform top → disc
const DISC_R = 1.15;
const DISC_H = 0.25;
const FIGURE_RING = 0.62; // figures stand this far from the centre
const HANDS = 1.95; // figure feet → raised hands
const BEAM_LEN = 3.6;
const BEAM_W = 0.42;
const BEAM_H = 0.48;
const BEAM_TILT = THREE.MathUtils.degToRad(17);

const PALETTE = {
  platform: '#2A2A2D', // black granite band
  platformTop: '#8E8B85',
  basin: '#3A3A3E',
  basinWater: '#3F5558',
  column: '#3C3A85', // the blue-violet central column
  disc: '#8A3B2E',
  marble: '#DAD6CE', // classical columns
  steel: '#C7CACE',
  swan: '#F2F1EC',
  beak: '#D8822E',
  plant: '#4F7F33',
  skin: '#8A5A3C',
  hair: '#1C1612',
  brick: '#B5473A',
  pole: '#9EA2A6',
  lamp: '#E9E7DF',
  camera: '#F4F4F2',
};

type MaterialKey = keyof typeof PALETTE;

/** Red brick beam texture: running bond with light mortar and a row of dark holes. */
function brickTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null; // tests / workers
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#D8C6B2'; // mortar
  g.fillRect(0, 0, 512, 64);
  const rows = 2;
  const brickW = 64;
  const rowH = 64 / rows;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 ? brickW / 2 : 0;
    for (let x = -offset; x < 512; x += brickW) {
      const shade = 0.9 + ((x * 7 + r * 13) % 10) / 50;
      g.fillStyle = `rgb(${Math.round(181 * shade)}, ${Math.round(71 * shade)}, ${Math.round(58 * shade)})`;
      g.fillRect(x + 2, r * rowH + 2, brickW - 4, rowH - 4);
    }
  }
  // The holes run along the middle of each side (photos 2–4).
  g.fillStyle = '#2B1A16';
  for (let x = 32; x < 512; x += 64) {
    g.beginPath();
    g.ellipse(x, 32, 7, 8, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

class Parts {
  readonly group = new THREE.Group();
  private readonly mats = new Map<string, THREE.Material>();

  mat(key: MaterialKey | string, extra: THREE.MeshLambertMaterialParameters = {}) {
    const id = key + JSON.stringify(Object.keys(extra));
    let m = this.mats.get(id);
    if (!m) {
      const colour = key in PALETTE ? PALETTE[key as MaterialKey] : key;
      m = new THREE.MeshLambertMaterial({ color: colour, ...extra });
      this.mats.set(id, m);
    }
    return m;
  }

  add(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    at?: THREE.Vector3Tuple,
    parent?: THREE.Object3D,
  ) {
    const mesh = new THREE.Mesh(geo, mat);
    if (at) mesh.position.set(...at);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (parent ?? this.group).add(mesh);
    return mesh;
  }
}

function platform(p: Parts) {
  const top = PLATFORM_H;
  p.add(
    new THREE.CylinderGeometry(PLATFORM_R, PLATFORM_R, PLATFORM_H - 0.06, 48),
    p.mat('platform'),
    [0, (PLATFORM_H - 0.06) / 2, 0],
  );
  p.add(
    new THREE.CylinderGeometry(PLATFORM_R + 0.04, PLATFORM_R + 0.04, 0.06, 48),
    p.mat('platformTop'),
    [0, top - 0.03, 0],
  );
  // Basin round the central column.
  const basin = new THREE.LatheGeometry(
    [
      new THREE.Vector2(1.3, 0),
      new THREE.Vector2(1.42, 0),
      new THREE.Vector2(1.42, 0.4),
      new THREE.Vector2(1.3, 0.4),
      new THREE.Vector2(1.3, 0.05),
    ],
    40,
  );
  p.add(basin, p.mat('basin'), [0, top, 0]);
  p.add(new THREE.CircleGeometry(1.31, 40).rotateX(-Math.PI / 2), p.mat('basinWater'), [
    0,
    top + 0.3,
    0,
  ]);
}

function centralColumn(p: Parts) {
  const base = PLATFORM_H;
  p.add(new THREE.CylinderGeometry(0.34, 0.38, COLUMN_H - 0.35, 24), p.mat('column'), [
    0,
    base + (COLUMN_H - 0.35) / 2,
    0,
  ]);
  // Flared capital under the disc.
  p.add(new THREE.CylinderGeometry(0.62, 0.34, 0.35, 24), p.mat('column'), [
    0,
    base + COLUMN_H - 0.175,
    0,
  ]);
  const discY = base + COLUMN_H + DISC_H / 2;
  p.add(new THREE.CylinderGeometry(DISC_R, DISC_R - 0.08, DISC_H, 40), p.mat('disc'), [
    0,
    discY,
    0,
  ]);
}

/** A classical column with base, fluted-looking shaft, flared capital and a plant pot. */
function classicalColumn(p: Parts, x: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, PLATFORM_H, z);
  g.scale.set(1, 0.68, 1); // modelled at 3.5 m; the photos put the pots level with the disc
  p.group.add(g);
  const marble = p.mat('marble');
  p.add(new THREE.BoxGeometry(0.5, 0.3, 0.5), marble, [0, 0.15, 0], g);
  p.add(new THREE.CylinderGeometry(0.2, 0.24, 0.15, 16), marble, [0, 0.37, 0], g);
  p.add(new THREE.CylinderGeometry(0.17, 0.2, 2.25, 12), marble, [0, 1.57, 0], g); // 12 sides ≈ fluting
  p.add(new THREE.CylinderGeometry(0.3, 0.17, 0.35, 16), marble, [0, 2.87, 0], g); // capital
  p.add(new THREE.BoxGeometry(0.5, 0.1, 0.5), marble, [0, 3.09, 0], g); // abacus
  p.add(new THREE.CylinderGeometry(0.2, 0.15, 0.25, 10), p.mat('#7B6A5A'), [0, 3.26, 0], g); // pot
  p.add(
    new THREE.IcosahedronGeometry(0.32, 0).scale(1, 0.8, 1),
    p.mat('plant', { flatShading: true }),
    [0, 3.55, 0],
    g,
  );
}

/** White swan planter facing along `heading` (radians, about +y). */
function swan(p: Parts, x: number, z: number, heading: number, withPlant: boolean) {
  const g = new THREE.Group();
  g.position.set(x, PLATFORM_H, z);
  g.rotation.y = heading;
  g.scale.setScalar(1.25); // the planters are big in the photos (~0.9 m long)
  p.group.add(g);
  const white = p.mat('swan');
  p.add(new THREE.SphereGeometry(0.3, 14, 10).scale(1.35, 0.85, 0.9), white, [0, 0.26, 0], g);
  const neck = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.3, 0.32, 0),
    new THREE.Vector3(0.42, 0.55, 0),
    new THREE.Vector3(0.34, 0.75, 0),
    new THREE.Vector3(0.42, 0.88, 0),
  ]);
  p.add(new THREE.TubeGeometry(neck, 10, 0.055, 6), white, undefined, g);
  p.add(new THREE.SphereGeometry(0.08, 10, 8), white, [0.45, 0.9, 0], g);
  p.add(
    new THREE.ConeGeometry(0.035, 0.12, 6).rotateZ(-Math.PI / 2),
    p.mat('beak'),
    [0.56, 0.89, 0],
    g,
  );
  if (withPlant) {
    p.add(
      new THREE.IcosahedronGeometry(0.2, 0),
      p.mat('plant', { flatShading: true }),
      [-0.05, 0.55, 0],
      g,
    );
  }
}

function railing(p: Parts) {
  const posts = 18;
  const r = PLATFORM_R - 0.25;
  const steel = p.mat('steel');
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    p.add(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 8), steel, [x, PLATFORM_H + 0.425, z]);
    p.add(new THREE.SphereGeometry(0.06, 10, 8), steel, [x, PLATFORM_H + 0.88, z]);
    tops.push(new THREE.Vector3(x, PLATFORM_H + 0.72, z));
  }
  // Two sagging chains between each pair of posts.
  for (let i = 0; i < posts; i++) {
    const a = tops[i]!;
    const b = tops[(i + 1) % posts]!;
    for (const drop of [0, 0.32]) {
      const mid = a.clone().add(b).multiplyScalar(0.5);
      mid.y -= 0.14 + drop;
      const curve = new THREE.QuadraticBezierCurve3(
        a.clone().setY(a.y - drop),
        mid,
        b.clone().setY(b.y - drop),
      );
      p.add(new THREE.TubeGeometry(curve, 8, 0.013, 4), steel);
    }
  }
}

interface Costume {
  lower: string; // skirt / dhoti
  upper: string; // blouse / shirt
  trim?: string;
  female: boolean;
}

const COSTUMES: Costume[] = [
  { lower: '#EDEBE4', upper: '#EDEBE4', female: false }, // white dhoti and shirt
  { lower: '#EFEDE6', upper: '#B8302B', trim: '#3C3A85', female: true }, // red blouse, white skirt
  { lower: '#2E3466', upper: '#24233A', trim: '#D8822E', female: true }, // dark blue skirt, orange border
  { lower: '#3B57A8', upper: '#B8302B', female: false }, // red top, blue lungi
];

/** A standing figure with both arms raised; feet at y=0, facing +x. Hands reach HANDS. */
function figure(p: Parts, c: Costume): THREE.Group {
  const g = new THREE.Group();
  const lowerH = 0.95;
  const lower = c.female
    ? new THREE.CylinderGeometry(0.17, 0.32, lowerH, 14)
    : new THREE.CylinderGeometry(0.17, 0.22, lowerH, 12);
  p.add(lower, p.mat(c.lower), [0, lowerH / 2, 0], g);
  if (c.trim) {
    p.add(new THREE.CylinderGeometry(0.325, 0.33, 0.1, 14), p.mat(c.trim), [0, 0.06, 0], g);
  }
  p.add(new THREE.CylinderGeometry(0.2, 0.17, 0.58, 12), p.mat(c.upper), [0, lowerH + 0.29, 0], g);
  const skin = p.mat('skin');
  p.add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), skin, [0, lowerH + 0.63, 0], g); // neck
  p.add(
    new THREE.SphereGeometry(0.12, 14, 10).scale(0.95, 1.15, 0.95),
    skin,
    [0, lowerH + 0.8, 0],
    g,
  );
  p.add(
    new THREE.SphereGeometry(0.125, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    p.mat('hair'),
    [-0.015, lowerH + 0.83, 0],
    g,
  );
  // Raised arms: shoulder → hands just under the beam.
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Vector3(0, lowerH + 0.52, side * 0.21);
    const hand = new THREE.Vector3(0.02, HANDS, side * 0.16);
    const len = shoulder.distanceTo(hand);
    const arm = p.add(
      new THREE.CylinderGeometry(0.045, 0.06, len, 8),
      p.mat(c.female ? 'skin' : c.upper),
      undefined,
      g,
    );
    arm.position.copy(shoulder).add(hand).multiplyScalar(0.5);
    arm.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      hand.clone().sub(shoulder).normalize(),
    );
    p.add(new THREE.SphereGeometry(0.055, 8, 6), skin, [hand.x, hand.y, hand.z], g);
  }
  return g;
}

function figuresAndBeams(p: Parts, brick: THREE.Texture | null) {
  const feetY = PLATFORM_H + COLUMN_H + DISC_H;
  // Figures stand at the four ends of the cross, facing out.
  COSTUMES.forEach((c, i) => {
    const a = (i / 4) * Math.PI * 2;
    const f = figure(p, c);
    f.position.set(Math.cos(a) * FIGURE_RING, feetY, Math.sin(a) * FIGURE_RING);
    f.rotation.y = -a;
    p.group.add(f);
  });

  const brickMat = (repeat: number) => {
    if (!brick) return p.mat('brick');
    const tex = brick.clone();
    tex.needsUpdate = true;
    tex.repeat.set(repeat, 1);
    return new THREE.MeshLambertMaterial({ map: tex });
  };
  const beamY = feetY + HANDS + BEAM_H / 2;
  // Level beam along x, held by the figures at ±x.
  p.add(new THREE.BoxGeometry(BEAM_LEN, BEAM_H, BEAM_W), brickMat(BEAM_LEN / 1.25), [0, beamY, 0]);
  // Tilted beam across it, resting on the level one and the figures at ±z. Built along x
  // like the first so the bricks run lengthwise, then tilted (Rz) and turned (Ry).
  const tilted = p.add(new THREE.BoxGeometry(BEAM_LEN, BEAM_H, BEAM_W), brickMat(BEAM_LEN / 1.25), [
    0,
    beamY + BEAM_H * 0.9,
    0,
  ]);
  tilted.rotation.set(0, Math.PI / 2, BEAM_TILT);
}

function cctvPole(p: Parts, x: number, z: number) {
  const g = new THREE.Group();
  g.name = 'cctv-pole';
  g.position.set(x, 0, z);
  p.group.add(g);
  const steel = p.mat('pole');
  p.add(new THREE.CylinderGeometry(0.09, 0.16, 11, 10), steel, [0, 5.5, 0], g);
  p.add(new THREE.BoxGeometry(0.4, 0.6, 0.4), p.mat('#55595D'), [0, 0.3, 0], g); // base box
  // Floodlight cluster on a cross arm at the top.
  p.add(new THREE.BoxGeometry(1.6, 0.08, 0.08), steel, [0, 10.9, 0], g);
  for (const sx of [-0.7, 0.7]) {
    const lamp = p.add(new THREE.BoxGeometry(0.42, 0.32, 0.12), p.mat('lamp'), [sx, 11.15, 0], g);
    lamp.rotation.x = -0.5;
  }
  // CCTV cameras on short arms, two heights (photos 1 and 5).
  for (const [y, a] of [
    [6.2, 0.3],
    [6.2, 2.4],
    [7.6, 4.4],
    [4.8, 1.3],
  ] as const) {
    const arm = new THREE.Group();
    arm.position.set(0, y, 0);
    arm.rotation.y = a;
    g.add(arm);
    p.add(new THREE.BoxGeometry(0.45, 0.05, 0.05), steel, [0.22, 0, 0], arm);
    p.add(
      new THREE.CylinderGeometry(0.09, 0.09, 0.32, 10).rotateZ(Math.PI / 2),
      p.mat('camera'),
      [0.52, -0.06, 0],
      arm,
    );
  }
}

/**
 * Bake a modelled group into one mesh per material (~15 draw calls instead of ~200).
 * Named sub-groups are kept as separate groups so tests and tools can still find them.
 */
function bakeByMaterial(root: THREE.Group, splitNamed = true): THREE.Group {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const collect = (obj: THREE.Object3D) => {
    if (obj instanceof THREE.Mesh) {
      let geo = (obj.geometry as THREE.BufferGeometry).clone();
      geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, obj.matrixWorld));
      if (geo.index) geo = geo.toNonIndexed();
      for (const name of Object.keys(geo.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
      }
      const list = byMaterial.get(obj.material as THREE.Material) ?? [];
      list.push(geo);
      byMaterial.set(obj.material as THREE.Material, list);
    }
  };
  const out = new THREE.Group();
  out.name = root.name;
  for (const child of root.children) {
    if (splitNamed && child.name) {
      // Bake named parts on their own (e.g. the pole) and keep their name.
      const wrapper = new THREE.Group();
      wrapper.add(child.clone());
      const baked = bakeByMaterial(wrapper, false);
      baked.name = child.name;
      out.add(baked);
    } else {
      child.traverse(collect);
    }
  }
  for (const [material, geos] of byMaterial) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

export function buildChowkMonument(): THREE.Group {
  const p = new Parts();
  p.group.name = 'itahari-chowk-monument';
  platform(p);
  centralColumn(p);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    classicalColumn(p, Math.cos(a) * 2.15, Math.sin(a) * 2.15);
  }
  const swans = 12;
  for (let i = 0; i < swans; i++) {
    const a = (i / swans) * Math.PI * 2 + 0.13;
    // Face along the rim, alternating direction, as the planters sit in the photos.
    swan(
      p,
      Math.cos(a) * 2.6,
      Math.sin(a) * 2.6,
      -a + (i % 2 ? Math.PI / 2 : -Math.PI / 2),
      i % 3 !== 1,
    );
  }
  railing(p);
  figuresAndBeams(p, brickTexture());
  cctvPole(p, -PLATFORM_R - 0.6, 0.8);
  return bakeByMaterial(p.group);
}
