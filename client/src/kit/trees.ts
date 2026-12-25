import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from '../world/atmosphere';
import { bananaGeometry, palmGeometry, palmMaterial } from './palms';
import { mulberry32 } from './random';

/**
 * Trees where they really stand: position, height and crown width come from the canopy map
 * (world/extras.ts). What kind of tree is not known, so every one is the same plain
 * broadleaf, stretched to its measured size: leafy cards round a trunk that forks into the
 * crown, stirring in the wind.
 */

export interface TreeSpot {
  x: number;
  z: number;
  h: number;
  /** Crown radius. */
  r: number;
  /** A broadleaf unless said otherwise. */
  kind?: 'palm' | 'banana';
}

/** Unpack the flat decimetre list of extras.json. */
export function treeSpots(flat: readonly number[]): TreeSpot[] {
  const out: TreeSpot[] = [];
  for (let i = 0; i + 3 < flat.length; i += 4)
    out.push({
      x: flat[i]! / 10,
      z: flat[i + 1]! / 10,
      h: flat[i + 2]! / 10,
      r: flat[i + 3]! / 10,
    });
  return out;
}

const GREENS = ['#9CB86C', '#8AAA5C', '#A6BE74', '#7F9F58', '#AFC07C', '#90AD62'];

let leaves: THREE.Texture | null = null;
function leafTexture() {
  if (leaves || typeof document === 'undefined') return leaves;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  const rand = mulberry32(12);
  g.strokeStyle = 'rgba(96,78,50,1)';
  g.lineWidth = 2.5;
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2;
    g.beginPath();
    g.moveTo(S / 2, S / 2);
    g.lineTo(S / 2 + Math.cos(a) * 84, S / 2 + Math.sin(a) * 84);
    g.stroke();
  }
  for (let k = 0; k < 190; k++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * 108;
    const tone = 165 + rand() * 90;
    g.save();
    g.translate(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d);
    g.rotate(a + (rand() - 0.5) * 2);
    g.fillStyle = `rgb(${tone * 0.94},${tone},${tone * 0.8})`;
    g.beginPath();
    g.ellipse(0, 0, 7 + rand() * 6, 3 + rand() * 2.5, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  leaves = new THREE.CanvasTexture(c);
  leaves.colorSpace = THREE.SRGBColorSpace;
  leaves.anisotropy = 4;
  return leaves;
}

/** Unit crown (radius 1, centred): leaf cards that share one round shading normal field. */
export function crownGeometry(cards: number, size: number) {
  const rand = mulberry32(cards * 31);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // Evenly spread directions, most cards out near the surface, fewer low down.
    const y = 1 - ((k + 0.5) / cards) * 1.75;
    const a = k * 2.399963;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const reach = 0.62 + rand() * 0.26 + 0.1 * Math.sin(a * 3 + y * 4);
    const c = new THREE.Vector3(Math.cos(a) * ring, y, Math.sin(a) * ring).multiplyScalar(reach);
    q.setFromEuler(new THREE.Euler(rand() * 6.3, rand() * 6.3, rand() * 6.3));
    const s = size * (0.8 + rand() * 0.45);
    const quad = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
    for (let i = 0; i < 12; i += 2) {
      v.set((quad[i]! * s) / 2, (quad[i + 1]! * s) / 2, 0)
        .applyQuaternion(q)
        .add(c);
      pos.push(v.x, v.y, v.z);
      const shade = 0.72 + 0.5 * THREE.MathUtils.clamp(v.length() * 0.62 + v.y * 0.38, 0, 1);
      v.y += 0.35;
      v.normalize();
      nrm.push(v.x, v.y, v.z);
      uv.push(quad[i]! * 0.5 + 0.5, quad[i + 1]! * 0.5 + 0.5);
      col.push(shade, shade, shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/**
 * Crown of a mast tree (false ashoka): a narrow column of drooping leaf cards, radius 1 at
 * its widest and one unit tall, centred. `slim` is width over height as it will be drawn,
 * so the leaves keep their shape when the column is stretched.
 */
export function columnGeometry(cards: number, slim: number) {
  const g = crownGeometry(cards, 1.15);
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const col = g.getAttribute('color');
  const rand = mulberry32(77);
  const v = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    mid.set(0, 0, 0);
    for (let i = 0; i < 6; i++) mid.add(v.fromBufferAttribute(pos, k * 6 + i));
    mid.divideScalar(6);
    const t = (k + 0.5) / cards; // from the tip down
    const wide = Math.min(1, 0.16 + t * 2.1) * (t > 0.86 ? 1 - (t - 0.86) * 3 : 1);
    const a = k * 2.399963 + rand() * 0.5;
    const reach = wide * (0.5 + 0.22 * rand());
    const [cx, cy, cz] = [Math.cos(a) * reach, 0.5 - t * 0.97, Math.sin(a) * reach];
    const size = 0.5 + 0.5 * wide;
    for (let i = 0; i < 6; i++) {
      const n = k * 6 + i;
      v.fromBufferAttribute(pos, n).sub(mid).multiplyScalar(size);
      pos.setXYZ(n, cx + v.x, cy + v.y * slim * 1.7, cz + v.z);
      nrm.setXYZ(n, Math.cos(a) * 0.9, 0.35, Math.sin(a) * 0.9);
      const shade = 0.62 + 0.42 * (1 - t) + 0.22 * Math.hypot(v.x, v.z);
      col.setXYZ(n, shade, shade, shade);
    }
  }
  return g;
}

/** Unit trunk: 1 m tall, 1 m across at the foot, forking into the crown. */
function trunkGeometry() {
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.32, 0.5, 0.72, 6, 1, true).translate(0, 0.36, 0),
  ];
  for (let k = 0; k < 4; k++)
    parts.push(
      new THREE.CylinderGeometry(0.1, 0.24, 0.5, 4, 1, true)
        .translate(0, 0.25, 0)
        .rotateZ(0.5)
        .rotateY(k * 1.7)
        .translate(0, 0.68, 0),
    );
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const p of parts) {
    const n = p.toNonIndexed();
    pos.push(...n.getAttribute('position').array);
    nrm.push(...n.getAttribute('normal').array);
    p.dispose();
    n.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

export function leafMaterial() {
  const mat = new THREE.MeshLambertMaterial({
    map: leafTexture(),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  mat.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nvarying vec3 vLeaf;`)
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vec3 root = vec3(instanceMatrix[3]);
        float gust = sin(uTime * 0.9 + root.x * 0.06 + root.z * 0.04) * 0.5 + 0.5;
        float stir = sin(uTime * 2.3 + root.x + position.x * 4.0 + position.y * 3.0);
        transformed.xz += (0.012 + 0.03 * gust) * stir * (0.6 + 0.4 * position.y);
        vLeaf = (instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${AIR_GLSL}\nvarying vec3 vLeaf;`)
      .replace(
        '#include <normal_fragment_begin>',
        // One soft normal on both faces: cards must not flip to dark when seen from behind.
        'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        // Sun through the leaves when looking towards it.
        float through = pow(max(dot(normalize(vLeaf - cameraPosition), uSunDir), 0.0), 4.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.95, 0.5) * through * uSunPower * 0.5;`,
      );
  };
  mat.customProgramCacheKey = () => 'tree-leaves-v2';
  return mat;
}

/** Roadside tree in leaf, to stand on `trunkGeometry` of streetKit.ts. */
export const roadsideCrown = () =>
  crownGeometry(54, 0.95).scale(1.62, 1.5, 1.62).translate(0, 3.45, 0);

/** The slender ashoka of gates and forecourts, about 7.7 m, without its trunk. */
export const ashokaCrown = () =>
  columnGeometry(110, 0.2).scale(1.05, 6.4, 1.05).translate(0, 4.6, 0);

const bark = () => new THREE.MeshLambertMaterial({ color: '#75634C' });

const BLOCK = 140;
const WIDE = BLOCK * 3;

/**
 * The trees of the city: every leaf of those nearby, a simpler crown for those further off,
 * and from half a kilometre a handful of cards, drawn in larger groups.
 */
export class TownTrees {
  readonly group = new THREE.Group();
  private readonly wide: {
    far: THREE.InstancedMesh;
    cells: { near: THREE.InstancedMesh; wood: THREE.InstancedMesh; mid: THREE.InstancedMesh }[];
  }[] = [];
  /** Palms and bananas, shown between `from` and `to` times the nearness of the trees. */
  private readonly low: { mesh: THREE.InstancedMesh; from: number; to: number }[] = [];

  constructor(spots: readonly TreeSpot[]) {
    this.group.name = 'town trees';
    const broad = spots.filter((t) => !t.kind);
    const by = (size: number, list: readonly TreeSpot[]) => {
      const out = new Map<string, TreeSpot[]>();
      for (const t of list) {
        const k = `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`;
        (out.get(k) ?? out.set(k, []).get(k)!).push(t);
      }
      return out.values();
    };
    const leaf = leafMaterial();
    const wood = bark();
    const crowns = [crownGeometry(64, 0.78), crownGeometry(20, 1.25), crownGeometry(9, 1.75)];
    const trunk = trunkGeometry();
    for (const group of by(WIDE, broad)) {
      const [far] = stand(group, crowns[2]!, null, leaf, wood);
      const cells = [...by(BLOCK, group)].map((list) => {
        const [near, trunks] = stand(list, crowns[0]!, trunk, leaf, wood);
        const [mid] = stand(list, crowns[1]!, null, leaf, wood);
        near!.castShadow = true;
        near!.receiveShadow = trunks!.receiveShadow = true;
        this.group.add(near!, trunks!, mid!);
        return { near: near!, wood: trunks!, mid: mid! };
      });
      this.group.add(far!);
      this.wide.push({ far: far!, cells });
    }
    const palms = palmMaterial();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    for (const [kind, geo, from, to] of [
      ['palm', palmGeometry(), 0, 1],
      ['palm', palmGeometry(true), 1, 5],
      ['banana', bananaGeometry(), 0, 1.4],
    ] as const) {
      for (const list of by(
        BLOCK * 2,
        spots.filter((t) => t.kind === kind),
      )) {
        const mesh = new THREE.InstancedMesh(geo, palms, list.length);
        list.forEach((t, i) => {
          const turn = (t.x * 7.3 + t.z * 3.1) % 6.3;
          const k = t.h / (kind === 'palm' ? 10 : 3);
          q.setFromAxisAngle(up, turn);
          m.compose(new THREE.Vector3(t.x, 0, t.z), q, new THREE.Vector3(1, k, 1));
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(
            i,
            c.setHSL(0.2 + (turn % 1) * 0.04, 0.12, 0.62 + ((turn * 5) % 1) * 0.3),
          );
        });
        mesh.name = `${kind}s`;
        mesh.castShadow = mesh.receiveShadow = from === 0;
        mesh.computeBoundingSphere();
        this.group.add(mesh);
        this.low.push({ mesh, from, to });
      }
    }
  }

  /** `close`: metres within which every leaf is drawn. */
  update(eye: THREE.Vector3, close: number) {
    const away = (o: THREE.InstancedMesh) =>
      o.boundingSphere!.center.distanceTo(eye) - o.boundingSphere!.radius;
    for (const { far, cells } of this.wide) {
      const whole = away(far) > close * 2.2;
      far.visible = whole;
      for (const c of cells) {
        const d = whole ? Infinity : away(c.mid);
        c.near.visible = d < close;
        c.wood.visible = d < close * 1.6;
        c.mid.visible = !whole && d >= close;
      }
    }
    for (const { mesh, from, to } of this.low) {
      const d = away(mesh);
      mesh.visible = (from === 0 || d >= close * from) && d < close * to;
    }
  }
}

/** Countryside trees in large cells, so the ones behind the camera are skipped; or, with
 *  `fine`, a few garden trees with every leaf. */
export function buildTrees(spots: readonly TreeSpot[], fine = false): THREE.Group {
  const group = new THREE.Group();
  group.name = 'countryside trees';
  const crown = fine ? crownGeometry(64, 0.78) : crownGeometry(20, 1.25);
  const trunk = fine
    ? trunkGeometry()
    : new THREE.CylinderGeometry(0.7, 1, 1, 4, 1, true).translate(0, 0.5, 0);
  const leaf = leafMaterial();
  const wood = bark();
  const cells = new Map<string, TreeSpot[]>();
  for (const s of spots) {
    const k = `${Math.floor(s.x / 1300)},${Math.floor(s.z / 1300)}`;
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(s);
  }
  for (const list of cells.values()) group.add(...stand(list, crown, trunk, leaf, wood));
  for (const o of group.children) o.castShadow = o.receiveShadow = fine;
  return group;
}

/** Crowns, and with `trunk` the wood under them, for a group of trees. */
function stand(
  list: readonly TreeSpot[],
  crown: THREE.BufferGeometry,
  trunk: THREE.BufferGeometry | null,
  leaf: THREE.Material,
  wood: THREE.Material,
): THREE.InstancedMesh[] {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const c = new THREE.Color();
  const crowns = new THREE.InstancedMesh(crown, leaf, list.length);
  const trunks = trunk && new THREE.InstancedMesh(trunk, wood, list.length);
  list.forEach((t, i) => {
    const rand = mulberry32((Math.round(t.x * 10) * 73856093) ^ (Math.round(t.z * 10) * 19349663));
    const r = t.r * 1.08;
    const deep = Math.min(t.h * 0.42, Math.max(t.h * 0.3, r * 0.95)); // half the crown's height
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    m.compose(p.set(t.x, t.h - deep * 0.95, t.z), q, s3.set(r, deep, r));
    crowns.setMatrixAt(i, m);
    crowns.setColorAt(i, c.set(GREENS[Math.floor(rand() * GREENS.length)]!));
    if (!trunks) return;
    const thick = 0.12 + t.h * 0.032;
    m.compose(p.set(t.x, 0, t.z), q, s3.set(thick, t.h - deep * 0.9, thick));
    trunks.setMatrixAt(i, m);
  });
  crowns.name = 'tree-leaves';
  crowns.computeBoundingSphere();
  if (!trunks) return [crowns];
  trunks.name = 'tree-wood';
  trunks.computeBoundingSphere();
  return [crowns, trunks];
}
