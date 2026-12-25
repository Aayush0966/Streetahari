import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { buildTrees, crownGeometry, leafMaterial, type TreeSpot } from '../kit/trees';
import { NIGHT } from './daylight';
import type { Phase0Data, Ring } from './phase0';

/**
 * Mechi Kali Pokhari, dressed up: a paved walk with steps down into the water all the way
 * round, lotus in flower, marigolds along the edge, lamps that light up in the water after
 * dark, ducks, and trees wherever there is room behind the walk. The shape of the pond and
 * the white pavilion are the real ones (map, photo 13); this garden is how it could look.
 */

const WALK = 0.52; // height of the paved walk (m)
const WIDE = 1.9;

interface Edge {
  x: number;
  z: number;
  /** Unit normal into the pond. */
  nx: number;
  nz: number;
}

/** Mechi Kali Pokhari among the ponds of the city: the one by its mapped name. */
export function mainPond({ areas, landmarks }: Pick<Phase0Data, 'areas' | 'landmarks'>) {
  const at = landmarks.find((lm) => lm.id === 'mechikali_pokhari') ?? { x: 275, z: -12 };
  const far = (ring: Ring) => Math.hypot(ring[0]! - at.x, ring[1]! - at.z);
  return areas
    .filter((a) => a.kind === 'water')
    .flatMap((a) => a.polys.map((p) => p[0]!))
    .sort((a, b) => far(a) - far(b))[0];
}

/** Points every `every` metres round the ring, facing the water. */
export function shore(ring: Ring, every: number): Edge[] {
  const n = ring.length / 2;
  let twice = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    twice += ring[i * 2]! * ring[j * 2 + 1]! - ring[j * 2]! * ring[i * 2 + 1]!;
  }
  const hand = twice > 0 ? 1 : -1;
  const out: Edge[] = [];
  let left = every / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ax, az, bx, bz] = [ring[i * 2]!, ring[i * 2 + 1]!, ring[j * 2]!, ring[j * 2 + 1]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const [nx, nz] = [(-(bz - az) / len) * hand, ((bx - ax) / len) * hand];
    for (; left < len; left += every)
      out.push({ x: ax + ((bx - ax) * left) / len, z: az + ((bz - az) * left) / len, nx, nz });
    left -= len;
  }
  return out;
}

/** Turn every corner of the walk into a gentle bend: normals averaged along the edge. */
function eased(edge: Edge[], reach: number): Edge[] {
  return edge.map((e, i) => {
    let [x, z, nx, nz] = [0, 0, 0, 0];
    for (let k = -reach; k <= reach; k++) {
      const o = edge[(i + k + edge.length) % edge.length]!;
      x += o.x / (2 * reach + 1);
      z += o.z / (2 * reach + 1);
      nx += o.nx;
      nz += o.nz;
    }
    const len = Math.hypot(nx, nz) || 1;
    // Never outside the mapped edge, where the houses begin.
    const slip = Math.max(0, -((x - e.x) * e.nx + (z - e.z) * e.nz));
    return { x: x + e.nx * slip, z: z + e.nz * slip, nx: nx / len, nz: nz / len };
  });
}

export class Pokhari {
  readonly group = new THREE.Group();
  readonly lamps: THREE.Vector3[] = [];
  private readonly ducks: { o: THREE.Object3D; phase: number; path: THREE.Vector2 }[] = [];
  private readonly middle: THREE.Vector2;
  private time = 0;

  constructor(
    ring: Ring,
    private readonly level: number,
    /** True inside a building. */
    solid: (x: number, z: number) => boolean,
    pavilion: { x: number; z: number } | null,
  ) {
    this.group.name = 'Mechi Kali Pokhari';
    const edge = eased(shore(ring, 1.2), 3);
    const rand = mulberry32(262);
    const c = edge.reduce((s, e) => s.add(new THREE.Vector2(e.x, e.z)), new THREE.Vector2());
    this.middle = c.divideScalar(edge.length);
    this.group.add(this.walk(edge), this.posts(edge), this.flowers(edge, rand));
    this.lotus(edge, rand);
    this.garden(edge, solid, rand);
    this.swim(rand);
    if (pavilion) this.lanterns(pavilion);
  }

  private walk(edge: Edge[]) {
    const pos: number[] = [];
    const col: number[] = [];
    const index: number[] = [];
    // [metres in from the edge, height]: up on to the walk, then steps into the water.
    const profile: [number, number, string][] = [
      [0, 0, '#CFC6B4'],
      [0, WALK, '#CFC6B4'],
      [0.28, WALK, '#E9E2D2'],
      [WIDE - 0.3, WALK, '#B4694C'],
      [WIDE, WALK, '#E9E2D2'],
      [WIDE, WALK - 0.17, '#A89F8E'],
      [WIDE + 0.45, WALK - 0.17, '#D5CCBB'],
      [WIDE + 0.45, WALK - 0.34, '#A89F8E'],
      [WIDE + 0.9, WALK - 0.34, '#D5CCBB'],
      [WIDE + 0.9, -0.02, '#7F8A78'],
    ];
    const tint = new THREE.Color();
    for (let k = 1; k < profile.length; k++) {
      const [a, b] = [profile[k - 1]!, profile[k]!];
      const base = pos.length / 3;
      edge.concat(edge[0]!).forEach((e, i) => {
        for (const [d, y] of [a, b]) {
          pos.push(e.x + e.nx * d, y, e.z + e.nz * d);
          // Paving slabs are never quite one colour.
          tint.set(b[2]).multiplyScalar(0.93 + 0.12 * Math.abs(Math.sin(i * 12.9 + k)));
          col.push(tint.r, tint.g, tint.b);
        }
        const q = base + i * 2;
        if (i) index.push(q - 2, q - 1, q, q, q - 1, q + 1);
      });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(
      g,
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    mesh.name = 'walk round the pond';
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /** A low railing on the outside of the walk and globe lamps on its inside. */
  private posts(edge: Edge[]) {
    const items: { m: THREE.Matrix4; c: string }[] = [];
    const box = (e: Edge, d: number, y: number, s: [number, number, number], c: string) => {
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(e.nx, e.nz));
      m.setPosition(e.x + e.nx * d, y, e.z + e.nz * d);
      items.push({ m: m.scale(new THREE.Vector3(...s)), c });
    };
    edge.forEach((e, i) => {
      if (i % 2 === 0) box(e, 0.14, WALK + 0.4, [0.14, 0.8, 0.14], '#F2EEE4');
      box(e, 0.14, WALK + 0.76, [1.28, 0.07, 0.07], '#9C2F2A');
      if (i % 11 === 5) {
        box(e, WIDE - 0.2, WALK + 1.5, [0.09, 3, 0.09], '#2F3B38');
        box(e, WIDE - 0.2, WALK + 3.12, [0.3, 0.3, 0.3], '#F7EBCB');
        this.lamps.push(
          new THREE.Vector3(e.x + e.nx * (WIDE - 0.2), WALK + 3.12, e.z + e.nz * (WIDE - 0.2)),
        );
      }
      // Benches looking over the water.
      if (i % 11 === 0) {
        box(e, 0.55, WALK + 0.42, [1.7, 0.08, 0.45], '#8A5A35');
        for (const lean of [-0.7, 0.7]) {
          const s = { ...e, x: e.x + e.nz * lean, z: e.z - e.nx * lean };
          box(s, 0.55, WALK + 0.2, [0.1, 0.4, 0.4], '#D9D2C2');
        }
      }
    });
    return this.instances(new THREE.BoxGeometry(1, 1, 1), items, 'pond railing');
  }

  private instances(
    geo: THREE.BufferGeometry,
    items: readonly { m: THREE.Matrix4; c: string }[],
    name: string,
    mat: THREE.Material = new THREE.MeshLambertMaterial(),
  ) {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    const c = new THREE.Color();
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      mesh.setColorAt(i, c.set(it.c));
    });
    mesh.count = items.length;
    mesh.name = name;
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** Marigolds, bougainvillea and greens in a bed along the railing. */
  private flowers(edge: Edge[], rand: () => number) {
    const items: { m: THREE.Matrix4; c: string }[] = [];
    const paint = ['#F29A16', '#F5BE1E', '#E8641A', '#D9307E', '#F4F1E6', '#C2263B'];
    edge.forEach((e, i) => {
      if (i % 11 === 0 || i % 11 === 1) return; // a bench
      const bed = paint[Math.floor(i / 5) % paint.length]!;
      for (let k = 0; k < 3; k++) {
        const along = (rand() - 0.5) * 1.2;
        const d = 0.36 + rand() * 0.24;
        const s = 0.2 + rand() * 0.12;
        const at = new THREE.Vector3(
          e.x + e.nx * d + e.nz * along,
          WALK + s * 0.7,
          e.z + e.nz * d - e.nx * along,
        );
        const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * 6.3, 0));
        const m = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(s, s, s));
        items.push({ m, c: rand() < 0.4 ? '#4E8A33' : bed });
      }
    });
    const leaf = leafMaterial();
    return this.instances(crownGeometry(16, 1.0, true), items, 'flower beds', leaf);
  }

  private lotus(edge: Edge[], rand: () => number) {
    const pads: { m: THREE.Matrix4; c: string }[] = [];
    const petals: { m: THREE.Matrix4; c: string }[] = [];
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    for (let bed = 0; bed < 11; bed++) {
      const e = edge[Math.floor(((bed + rand() * 0.6) / 11) * edge.length)]!;
      const out = 7 + rand() * 7;
      const wide = 3.5 + rand() * 3.5;
      for (let i = 0; i < 58; i++) {
        const [a, r] = [rand() * 6.3, Math.sqrt(rand()) * wide];
        const along = Math.cos(a) * r * 1.5;
        const d = Math.max(WIDE + 1.6, out + Math.sin(a) * r);
        const x = e.x + e.nx * d + e.nz * along;
        const z = e.z + e.nz * d - e.nx * along;
        const size = 0.28 + rand() * 0.34;
        q.setFromEuler(new THREE.Euler((rand() - 0.5) * 0.1, rand() * 6.3, (rand() - 0.5) * 0.1));
        pads.push({
          m: new THREE.Matrix4().compose(
            v.set(x, this.level + 0.03 + rand() * 0.03, z),
            q,
            s.set(size, size, size),
          ),
          c: ['#3F7D34', '#4F9140', '#5F9C3F', '#2F6B35'][i % 4]!,
        });
        if (i % 5) continue;
        const bloom = 0.26 + rand() * 0.16;
        q.setFromEuler(new THREE.Euler(0, rand() * 6.3, 0));
        petals.push({
          m: new THREE.Matrix4().compose(
            v.set(x + 0.2, this.level + 0.2 + rand() * 0.14, z),
            q,
            s.set(bloom, bloom, bloom),
          ),
          c: rand() < 0.72 ? '#F08DB4' : '#FBF1F0',
        });
      }
    }
    const pad = new THREE.CircleGeometry(1, 14, 0.18, Math.PI * 2 - 0.36).rotateX(-Math.PI / 2);
    const water = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    this.group.add(
      this.instances(pad, pads, 'lotus leaves', water),
      this.instances(
        lotusFlower(),
        petals,
        'lotus flowers',
        new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true }),
      ),
    );
  }

  /** Trees behind the walk, wherever nothing is built. */
  private garden(edge: Edge[], solid: (x: number, z: number) => boolean, rand: () => number) {
    const spots: TreeSpot[] = [];
    const shrubs: { m: THREE.Matrix4; c: string }[] = [];
    const free = (x: number, z: number, r: number) =>
      [0, 1, 2, 3, 4, 5, 6, 7].every(
        (k) => !solid(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r),
      ) && !solid(x, z);
    edge.forEach((e, i) => {
      // The film looks across the water here (film.ts, 'pond').
      const inView = Math.hypot(e.x - 302, e.z + 17) < 13;
      const at = (d: number) => [e.x - e.nx * d, e.z - e.nz * d] as const;
      const [x, z] = at(2.6 + rand() * 1.2);
      if (i % 6 === 0 && !inView && free(x, z, 2.2)) {
        const h = 5 + rand() * 4;
        spots.push({ x, z, h, r: 1.9 + rand() * 1.1 });
      }
      const [sx, sz] = at(0.9 + rand() * 0.8);
      if (i % 2 === 0 && !inView && free(sx, sz, 0.6)) {
        const s = 0.42 + rand() * 0.4;
        shrubs.push({
          m: new THREE.Matrix4().compose(
            new THREE.Vector3(sx, s * 0.6, sz),
            new THREE.Quaternion(),
            new THREE.Vector3(s, s * 0.85, s),
          ),
          c: rand() < 0.25 ? '#D8437F' : rand() < 0.5 ? '#5E9A3C' : '#477F32',
        });
      }
    });
    this.group.add(
      buildTrees(spots, true),
      this.instances(crownGeometry(30, 0.85, true), shrubs, 'pond shrubs', leafMaterial()),
    );
  }

  /** White ducks going round in twos and threes. */
  private swim(rand: () => number) {
    const white = new THREE.MeshLambertMaterial({ color: '#F6F3EA' });
    const beak = new THREE.MeshLambertMaterial({ color: '#E79A25' });
    const body = new THREE.SphereGeometry(0.2, 10, 7).scale(1, 0.72, 1.55).translate(0, 0.09, 0);
    const tail = new THREE.ConeGeometry(0.1, 0.24, 6).rotateX(-1.1).translate(0, 0.2, -0.33);
    const neck = new THREE.CylinderGeometry(0.045, 0.06, 0.26, 7).translate(0, 0.3, 0.22);
    const head = new THREE.SphereGeometry(0.085, 9, 7).translate(0, 0.45, 0.25);
    const bill = new THREE.ConeGeometry(0.04, 0.13, 6)
      .rotateX(Math.PI / 2)
      .translate(0, 0.44, 0.38);
    for (let i = 0; i < 11; i++) {
      const o = new THREE.Group();
      for (const g of [body, tail, neck, head]) o.add(new THREE.Mesh(g, white));
      o.add(new THREE.Mesh(bill, beak));
      const flock = Math.floor(i / 4);
      const path = new THREE.Vector2(
        13 + flock * 5 + (i % 2) * 1.1,
        17 + flock * 6 + (i % 3) * 0.8,
      );
      this.ducks.push({ o, phase: flock * 2.2 + (i % 4) * 0.085 + rand() * 0.03, path });
      this.group.add(o);
    }
  }

  /** Lanterns under the eaves of the pavilion. */
  private lanterns({ x, z }: { x: number; z: number }) {
    const warm = new THREE.MeshBasicMaterial({ color: '#FFB45C', transparent: true, opacity: 0 });
    warm.onBeforeCompile = (s) => {
      s.uniforms.uNight = NIGHT;
      s.fragmentShader = `uniform float uNight;\n${s.fragmentShader}`.replace(
        '#include <opaque_fragment>',
        'diffuseColor.a = uNight; outgoingLight *= 2.4;\n#include <opaque_fragment>',
      );
    };
    const g = new THREE.SphereGeometry(0.13, 8, 6);
    // The pavilion stands turned 15° from the grid (map).
    const [c, s] = [Math.cos(-0.255), Math.sin(-0.255)];
    for (let i = 0; i < 20; i++) {
      const t = ((i % 5) / 5 - 0.5) * 7;
      const side = Math.floor(i / 5);
      const [u, v] = [
        [t, -3.7],
        [3.7, t],
        [-t, 3.7],
        [-3.7, -t],
      ][side]!;
      const m = new THREE.Mesh(g, warm);
      m.position.set(x + u! * c - v! * s, 3.45, z + u! * s + v! * c);
      this.group.add(m);
      if (i % 5 === 2) this.lamps.push(m.position.clone());
    }
  }

  update(dt: number, eye: THREE.Vector3) {
    this.group.visible = Math.hypot(eye.x - this.middle.x, eye.z - this.middle.y) < 1500;
    if (!this.group.visible) return;
    this.time += dt;
    for (const { o, phase, path } of this.ducks) {
      const a = this.time * 0.021 + phase;
      const wobble = 1 + 0.06 * Math.sin(this.time * 0.13 + phase * 9);
      o.position.set(
        this.middle.x + Math.cos(a) * path.x * wobble,
        this.level + 0.015 * Math.sin(this.time * 1.7 + phase * 30),
        this.middle.y + Math.sin(a) * path.y * wobble,
      );
      o.rotation.y = Math.atan2(-Math.sin(a) * path.x, Math.cos(a) * path.y);
    }
  }
}

/** Three rings of cupped petals round a yellow heart, one metre across. */
function lotusFlower() {
  const pos: number[] = [];
  const col: number[] = [];
  const petal = (turn: number, lean: number, long: number, wide: number, tone: number) => {
    const p = (across: number, t: number) => {
      const out = Math.sin(lean) * long * t * (1 - 0.18 * t);
      const y = Math.cos(lean) * long * t + 0.1 * t * t;
      return [
        Math.cos(turn) * out - Math.sin(turn) * across,
        y,
        Math.sin(turn) * out + Math.cos(turn) * across,
      ];
    };
    const [a, b, c, d] = [p(0, 0), p(-wide, 0.55), p(wide, 0.55), p(0, 1)];
    pos.push(...a!, ...b!, ...c!, ...b!, ...d!, ...c!);
    const shade = [1.15, tone, tone, tone, tone * 0.8, tone];
    for (const s of shade) col.push(s, s, s);
  };
  for (let i = 0; i < 8; i++) petal((i / 8) * 6.283, 1.25, 1, 0.3, 1);
  for (let i = 0; i < 8; i++) petal(((i + 0.5) / 8) * 6.283, 0.85, 0.95, 0.28, 1.05);
  for (let i = 0; i < 6; i++) petal((i / 6) * 6.283, 0.42, 0.8, 0.24, 1.1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
