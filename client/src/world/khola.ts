import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { waterMaterial } from './areas';
import { along } from './region';
import { RoadTraffic, STEP, type RoadPoint } from './roadTraffic';

/**
 * Budhi Khola, the river east of the town, where Itahari keeps Chhath: a wide bed of sand
 * with a narrow stream wandering in it, kans grass in flower on the banks, the East–West
 * Highway bridge, and the bathing steps just above the bridge on the town side.
 *
 * Course, width and bridge are from the map (pipeline/08_region.py). The steps, the shape of
 * the bridge and where the stream runs within its bed are not measured.
 */

/** River surface (m). The land round it is flat, so the banks stand up instead. */
export const RIVER_LEVEL = 0.1;
const CREST = 0.95; // top of the bank
const QUAY = 1.18; // top of the bathing steps
const TREAD = 0.55;
const RISER = 0.18;
const DECK = 3.3; // bridge surface
const TOWN_TRAFFIC = 14; // metres past the middle of the bridge where the town's traffic ends
const DECK_WIDTH = 11;
const GAP = 25; // metres between the river sections in the data

/** A spot at the water's edge; (nx, nz) points into the river. */
export interface Bank {
  x: number;
  z: number;
  nx: number;
  nz: number;
  /** Height of the ground this many metres back from the edge. */
  rise: (back: number) => number;
  /** On the bathing steps rather than on the sand. */
  quay: boolean;
}

interface Section {
  at: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Offsets to the right of the middle line, looking downstream. */
  left: number;
  right: number;
  /** The stream between them. */
  wet: [number, number];
}

const stairs = (back: number) =>
  back < 0 ? RIVER_LEVEL : Math.min(QUAY, RIVER_LEVEL + RISER * Math.ceil(back / TREAD));

export class Khola {
  readonly group = new THREE.Group();
  /** Both sides of the water by the steps: where the puja is. */
  readonly banks: Bank[] = [];
  readonly lamps: THREE.Vector3[] = [];
  /** The middle of the stream at the steps, and which way it runs. */
  readonly heart: { x: number; z: number; dx: number; dz: number };
  private readonly sections: Section[] = [];
  private readonly traffic: RoadTraffic;
  private readonly road: ReturnType<typeof along>;
  private readonly crossing: ReturnType<typeof along>[number];
  /** Metres downstream to the bridge and to the middle of the steps. */
  private readonly bridgeAt: number;
  private readonly ghatAt: number;

  constructor(
    course: readonly (readonly number[])[],
    highway: readonly number[],
    windTime: THREE.IUniform<number>,
    fine: boolean,
  ) {
    this.group.name = 'Budhi Khola';
    const road = along(highway, 2);
    let best = Infinity;
    let bridgeAt = 0;
    let crossing = road[0]!;
    course.forEach(([x, z], i) => {
      for (const p of road) {
        const d = Math.hypot(p.x - x!, p.z - z!);
        if (d < best) [best, bridgeAt, crossing] = [d, i * GAP, p];
      }
    });
    this.bridgeAt = bridgeAt;
    this.road = road;
    this.crossing = crossing;
    this.ghatAt = bridgeAt - 88;
    this.survey(course, fine);
    this.group.add(this.bed(), this.kans(fine), this.steps(), this.bridge(road, crossing.at));
    this.group.add(this.water(windTime, fine ? this.lamps : []));
    // In town the highway has its own traffic (trafficView.ts), as far as the river.
    const path = road
      .filter((p, i) => i % (STEP / 2) === 0 && p.x > crossing.x + TOWN_TRAFFIC)
      .map((p): RoadPoint => ({ ...p, y: this.deck(p.at - crossing.at) + 0.05 }));
    this.traffic = new RoadTraffic(
      path,
      fine ? 14 : 8,
      'traffic on the bridge',
      (eye) => Math.hypot(eye.x - crossing.x, eye.z - crossing.z) < 2600,
    );
    this.group.add(this.traffic.mesh);
    for (const right of [true, false])
      for (let d = -62; d <= 62; d += 3.1) this.banks.push(this.bank(this.ghatAt + d, right));
    const s = this.section(this.ghatAt);
    const mid = (s.wet[0] + s.wet[1]) / 2;
    this.heart = { x: s.x - s.dz * mid, z: s.z + s.dx * mid, dx: s.dx, dz: s.dz };
  }

  private grass?: THREE.Object3D;

  update(dt: number, eye: THREE.Vector3) {
    this.traffic.update(dt, eye);
    // Blades of grass are far too thin to see from the town.
    if (this.grass)
      this.grass.visible = Math.hypot(eye.x - this.heart.x, eye.y, eye.z - this.heart.z) < 1500;
  }

  private survey(course: readonly (readonly number[])[], fine: boolean) {
    const curve = new THREE.CatmullRomCurve3(
      course.map((s) => new THREE.Vector3(s[0], 0, s[1])),
      false,
      'centripetal',
    );
    const [p, q] = [new THREE.Vector3(), new THREE.Vector3()];
    const n = course.length - 1;
    for (let d = 0; d < n * GAP;) {
      const t = d / GAP;
      const [a, b] = [course[Math.floor(t)]!, course[Math.floor(t) + 1]!];
      const f = t - Math.floor(t);
      curve.getPoint(t / n, p);
      curve.getPoint(Math.min(1, (t + 0.05) / n), q);
      const len = p.distanceTo(q) || 1;
      const left = -(a[2]! + (b[2]! - a[2]!) * f);
      const right = a[3]! + (b[3]! - a[3]!) * f;
      const half = (right - left) / 2;
      const wide = THREE.MathUtils.clamp(half * 0.34 + 2.5 * Math.sin(d / 61), 7, 22);
      const stray = half * 0.3 * Math.sin(d / 95) + half * 0.12 * Math.sin(d / 37 + 2);
      // By the steps the stream runs close under the town bank.
      const near = Math.exp(-(((d - this.ghatAt) / 85) ** 4));
      const mid = THREE.MathUtils.lerp((left + right) / 2 + stray, right - 13 - wide, near);
      this.sections.push({
        at: d,
        x: p.x,
        z: p.z,
        dx: (q.x - p.x) / len,
        dz: (q.z - p.z) / len,
        left,
        right,
        wet: [mid - wide, mid + wide],
      });
      // Finely where the puja is, coarser up and down the river.
      d += Math.abs(d - this.ghatAt) < 260 ? 3 : fine ? 8 : 14;
    }
  }

  private section(at: number): Section {
    const i = Math.max(
      1,
      this.sections.findIndex((s) => s.at >= at),
    );
    const [a, b] = [this.sections[i - 1]!, this.sections[i]!];
    const f = THREE.MathUtils.clamp((at - a.at) / (b.at - a.at), 0, 1);
    const mix = (u: number, v: number) => u + (v - u) * f;
    return {
      at,
      x: mix(a.x, b.x),
      z: mix(a.z, b.z),
      dx: mix(a.dx, b.dx),
      dz: mix(a.dz, b.dz),
      left: mix(a.left, b.left),
      right: mix(a.right, b.right),
      wet: [mix(a.wet[0], b.wet[0]), mix(a.wet[1], b.wet[1])],
    };
  }

  /** Sand from the water up to the crest of the bank. */
  private static sand(back: number, wide: number) {
    const t = THREE.MathUtils.clamp(back / Math.max(2, wide), 0, 1);
    return RIVER_LEVEL - 0.04 + (CREST - RIVER_LEVEL) * (0.42 * t + 0.58 * t ** 5);
  }

  private bank(at: number, right: boolean): Bank {
    const s = this.section(at);
    const off = right ? s.wet[1] : s.wet[0];
    const hand = right ? -1 : 1;
    const wide = right ? s.right - s.wet[1] : s.wet[0] - s.left;
    const quay = right && Math.abs(at - this.ghatAt) < 42;
    return {
      x: s.x - s.dz * off,
      z: s.z + s.dx * off,
      nx: -s.dz * hand,
      nz: s.dx * hand,
      rise: quay ? stairs : (back) => Khola.sand(back, wide),
      quay,
    };
  }

  private bed() {
    const pos: number[] = [];
    const lie: number[] = [];
    const index: number[] = [];
    const across = 12;
    this.sections.forEach((s, i) => {
      const [a, b] = s.wet;
      const [lw, rw] = [a - s.left, s.right - b];
      const put = (off: number, y: number, edge: number, wet: number) => {
        pos.push(s.x - s.dz * off, y, s.z + s.dx * off);
        lie.push(edge, wet);
      };
      // Out of the fields, over the bank, down the sand, under the water and up again.
      put(s.left - 13, -0.05, 0, lw + 9);
      put(s.left - 5, CREST * 0.8, 0.8, lw + 5);
      for (const t of [1, 0.55, 0.12]) put(a - lw * t, Khola.sand(lw * t, lw), 1, lw * t);
      put(a + 2.5, 0.0, 1, -1);
      put(b - 2.5, 0.0, 1, -1);
      for (const t of [0.12, 0.55, 1]) put(b + rw * t, Khola.sand(rw * t, rw), 1, rw * t);
      put(s.right + 5, CREST * 0.8, 0.8, rw + 5);
      put(s.right + 13, -0.05, 0, rw + 9);
      if (i)
        for (let k = 0; k < across - 1; k++) {
          const q = i * across + k;
          index.push(q - across, q, q - across + 1, q - across + 1, q, q + 1);
        }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aLie', new THREE.Float32BufferAttribute(lie, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -6,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec2 aLie;\nvarying vec2 vLie, vAt;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLie = aLie; vAt = position.xz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          varying vec2 vLie, vAt;
          float kHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float kNoise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(kHash(i), kHash(i + vec2(1, 0)), f.x), mix(kHash(i + vec2(0, 1)), kHash(i + vec2(1, 1)), f.x), f.y);
          }`,
        )
        .replace(
          '#include <color_fragment>',
          /* glsl */ `
          float px = length(fwidth(vAt));
          float broad = kNoise(vAt * 0.045) * 0.6 + kNoise(vAt * 0.17) * 0.4;
          float mid = kNoise(vAt * 0.9);
          float grain = mix(kNoise(vAt * 7.0), 0.5, smoothstep(0.05, 0.3, px));
          // Pale river sand, darker where the water has just been, grey with pebbles in bars.
          vec3 sand = mix(vec3(0.47, 0.405, 0.29), vec3(0.62, 0.55, 0.42), broad) * (0.86 + 0.16 * mid + 0.12 * grain);
          float bar = smoothstep(0.52, 0.72, kNoise(vAt * vec2(0.06, 0.035) + 9.0));
          float stone = smoothstep(0.62, 0.78, kNoise(vAt * 5.5)) * (1.0 - smoothstep(0.04, 0.2, px));
          sand = mix(sand, vec3(0.4, 0.375, 0.33) * (0.85 + 0.55 * stone), bar * 0.55);
          sand *= mix(0.52, 1.0, smoothstep(0.0, 2.6, vLie.y + mid));
          // Grass creeps down from the top of the bank.
          float tuft = kNoise(vAt * 2.7) * 0.6 + mid * 0.4;
          float grow = smoothstep(6.0, 30.0, vLie.y) * 0.75 + (kNoise(vAt * 0.07 + 4.0) - 0.5) * 0.9;
          float green = smoothstep(0.35, 0.75, grow + (tuft - 0.5) * 0.7);
          green = max(green * 0.8, 1.0 - smoothstep(0.82, 0.97, vLie.x + (tuft - 0.5) * 0.12));
          vec3 turf = mix(vec3(0.13, 0.2, 0.05), vec3(0.24, 0.31, 0.09), mid) * (0.8 + 0.4 * grain);
          diffuseColor.rgb = mix(sand, turf, green);
          diffuseColor.a = smoothstep(0.02, 0.5, vLie.x + (mid - 0.5) * 0.3 * step(vLie.x, 0.9));`,
        );
    };
    mat.customProgramCacheKey = () => 'khola-bed-v1';
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'river bed';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    return mesh;
  }

  private water(windTime: THREE.IUniform<number>, lamps: readonly THREE.Vector3[]) {
    const pos: number[] = [];
    const run: number[] = [];
    const flow: number[] = [];
    const index: number[] = [];
    const across = 5;
    this.sections.forEach((s, i) => {
      const [a, b] = s.wet;
      for (let k = 0; k < across; k++) {
        const u = (k / (across - 1)) * 2 - 1;
        const off = (a + b) / 2 + ((b - a) / 2 + 0.6) * u;
        pos.push(s.x - s.dz * off, RIVER_LEVEL, s.z + s.dx * off);
        run.push(u, off, s.at);
        flow.push(s.dx, s.dz);
        const q = i * across + k;
        if (i && k) index.push(q - across - 1, q - across, q - 1, q - across, q, q - 1);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aRun', new THREE.Float32BufferAttribute(run, 3));
    g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, waterMaterial(windTime, true, lamps));
    mesh.name = 'river water';
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    return mesh;
  }

  /** Kans grass: from Dashain to Chhath the river banks stand white with its plumes. */
  private kans(fine: boolean) {
    const rand = mulberry32(77);
    const pos: number[] = [];
    const col: number[] = [];
    const [stem, tip, plume] = [
      new THREE.Color('#5F7A2C'),
      new THREE.Color('#A3A85A'),
      new THREE.Color('#F3EDDD'),
    ];
    const tri = (v: number[], c: THREE.Color[]) => {
      pos.push(...v);
      for (const k of c) col.push(k.r, k.g, k.b);
    };
    for (let i = 0; i < 15; i++) {
      const [a, lean, h] = [rand() * 6.3, 0.15 + rand() * 0.5, 0.8 + rand() * 0.7];
      const [x, z] = [Math.cos(a) * 0.12, Math.sin(a) * 0.12];
      const [tx, tz] = [Math.cos(a) * lean, Math.sin(a) * lean];
      const [sx, sz] = [-Math.sin(a) * 0.035, Math.cos(a) * 0.035];
      tri([x - sx, 0, z - sz, x + sx, 0, z + sz, tx, h, tz], [stem, stem, tip]);
      if (i % 3) continue;
      const top = h + 0.45;
      const [px, pz] = [tx * 1.3, tz * 1.3];
      for (const [wx, wz] of [
        [0.07, 0],
        [0, 0.07],
      ] as const) {
        tri(
          [tx, h - 0.15, tz, px - wx, h + 0.2, pz - wz, px + wx, h + 0.2, pz + wz],
          [tip, plume, plume],
        );
        tri(
          [px - wx, h + 0.2, pz - wz, px + wx, h + 0.2, pz + wz, px * 1.2, top, pz * 1.2],
          [plume, plume, plume],
        );
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    // Lit like the ground it stands on, whichever way a blade faces.
    geo.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(
        pos.map((_, i) => (i % 3 === 1 ? 1 : 0)),
        3,
      ),
    );
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const items: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const range = fine ? 520 : 300;
    for (let d = this.ghatAt - range; d < this.ghatAt + range; d += fine ? 1.2 : 2.6) {
      const s = this.section(d);
      const [a, b] = s.wet;
      for (const right of [true, false]) {
        const wide = right ? s.right - b : a - s.left;
        // In drifts; the puja has its own stretch cleared.
        if (Math.sin(d / 17 + (right ? 0 : 2)) + rand() < 0.35) continue;
        if (Math.abs(d - this.bridgeAt) < 9) continue;
        const middle = wide * (0.35 + rand() * 0.75);
        for (let k = 0; k < (fine ? 5 : 3); k++) {
          const back = Math.max(2, middle + (rand() - 0.5) * 5);
          if (Math.abs(d - this.ghatAt) < 72 && back < (right ? 99 : 19)) continue;
          const off = right ? b + back : a - back;
          const step = (rand() - 0.5) * 4;
          const size = 0.8 + rand() * 1.1;
          q.setFromAxisAngle(up, rand() * 6.3);
          m.compose(
            new THREE.Vector3(
              s.x - s.dz * off + s.dx * step,
              Khola.sand(back, wide) - 0.05,
              s.z + s.dx * off + s.dz * step,
            ),
            q,
            new THREE.Vector3(size, size, size),
          );
          items.push(m.clone());
        }
      }
    }
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach((k, i) => mesh.setMatrixAt(i, k));
    mesh.name = 'kans grass';
    this.grass = mesh;
    mesh.computeBoundingSphere();
    return mesh;
  }

  /** The bathing steps and the paved terrace above them, in short straight lengths. */
  private steps() {
    const items: THREE.Matrix4[] = [];
    const box = new THREE.BoxGeometry(1, 1, 1);
    const count = Math.round((QUAY - RIVER_LEVEL) / RISER);
    const add = (at: number, back: number, y: number, size: [number, number, number]) => {
      const b = this.bank(at, true);
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(b.nx, b.nz));
      m.setPosition(b.x - b.nx * back, y, b.z - b.nz * back);
      items.push(m.scale(new THREE.Vector3(...size)));
    };
    for (let d = -40; d <= 40; d += 4) {
      const at = this.ghatAt + d;
      for (let k = -1; k < count; k++) {
        const top = RIVER_LEVEL + RISER * (k + 1);
        add(at, TREAD * (k + 0.5), top / 2 - 0.1, [4.15, top + 0.2, TREAD]);
      }
      add(at, TREAD * count + 5, QUAY / 2 - 0.1, [4.3, QUAY + 0.2, 10]);
      // Low posts along the water.
      if (d % 8 === 0) {
        add(at, 0.2, RIVER_LEVEL + 0.45, [0.22, 0.75, 0.22]);
        this.lamp(at, TREAD * count + 8.6);
        add(at, TREAD * count + 8.6, QUAY + 2.5, [0.12, 5, 0.12]);
      }
    }
    const mesh = new THREE.InstancedMesh(
      box,
      new THREE.MeshLambertMaterial({ color: '#B9B1A2' }),
      items.length,
    );
    const tint = new THREE.Color();
    const rand = mulberry32(4);
    items.forEach((m, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, tint.setScalar(0.86 + rand() * 0.16));
    });
    mesh.name = 'bathing steps';
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    return mesh;
  }

  private lamp(at: number, back: number) {
    const b = this.bank(at, true);
    this.lamps.push(new THREE.Vector3(b.x - b.nx * back, QUAY + 5, b.z - b.nz * back));
  }

  /** Height of the highway this far along from the middle of the bridge. */
  private deck(along: number) {
    const past = Math.max(0, Math.abs(along) - this.span / 2);
    return 0.02 + (DECK - 0.02) * (1 - THREE.MathUtils.smoothstep(past, 0, 95));
  }

  /** Height of the road at (x, z): 0 on the plain, up the ramp and over the bridge. */
  surface(x: number, z: number) {
    const [ox, oz] = [x - this.crossing.x, z - this.crossing.z];
    if (Math.hypot(ox, oz) > this.span / 2 + 120) return 0;
    let best = Infinity;
    let at = 0;
    for (const p of this.road) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d >= best) continue;
      best = d;
      at = p.at + (x - p.x) * p.dx + (z - p.z) * p.dz;
    }
    return best < DECK_WIDTH ** 2 ? this.deck(at - this.crossing.at) : 0;
  }

  /** Metres of bridge between the banks. */
  private get span() {
    const s = this.section(this.bridgeAt);
    return s.right - s.left + 14;
  }

  private bridge(road: ReturnType<typeof along>, middle: number) {
    const group = new THREE.Group();
    group.name = 'Budhi Khola bridge';
    const reach = this.span / 2;
    const on = road.filter((p) => Math.abs(p.at - middle) < reach + 96);
    const pos: number[] = [];
    const col: number[] = [];
    const index: number[] = [];
    const [asphalt, paint, earth, kerb] = ['#4C4A48', '#E8E4D8', '#7C7350', '#A8A296'].map(
      (c) => new THREE.Color(c),
    ) as [THREE.Color, THREE.Color, THREE.Color, THREE.Color];
    // A strip between two offsets from the middle of the road, following the deck.
    const strip = (
      a: [number, number],
      b: [number, number],
      c: THREE.Color,
      keep: (d: number) => boolean = () => true,
      foot = false,
    ) => {
      let last = -1;
      for (const p of on) {
        const d = p.at - middle;
        if (!keep(d)) {
          last = -1;
          continue;
        }
        const y = this.deck(d);
        const k = pos.length / 3;
        pos.push(p.x - p.dz * a[0], y + a[1], p.z + p.dx * a[0]);
        pos.push(p.x - p.dz * b[0], foot ? -0.05 : y + b[1], p.z + p.dx * b[0]);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
        if (last >= 0) index.push(last, k, last + 1, last + 1, k, k + 1);
        last = k;
      }
    };
    const half = DECK_WIDTH / 2;
    const ramp = (d: number) => Math.abs(d) > reach - 1;
    const over = (d: number) => Math.abs(d) <= reach + 1;
    strip([-half, 0], [half, 0], asphalt);
    strip([-0.1, 0.03], [0.1, 0.03], paint, (d) => Math.abs(d % 9) < 4.5);
    for (const side of [-1, 1]) {
      strip([side * (half - 1.45), 0.03], [side * (half - 1.3), 0.03], paint);
      strip([side * half, 0], [side * (half + 7), 0], earth, ramp, true);
      // Footway kerb and the edge beam under it.
      strip([side * (half - 1), 0], [side * (half - 1), 0.2], kerb, over);
      strip([side * (half - 1), 0.2], [side * (half + 0.3), 0.2], kerb, over);
      strip([side * (half + 0.3), 0.2], [side * (half + 0.3), -1.25], kerb, over);
      strip([side * (half + 0.3), -1.25], [0, -1.25], kerb, over);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    const surface = new THREE.Mesh(
      g,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: -8,
      }),
    );
    surface.castShadow = surface.receiveShadow = true;

    // Piers in the bed, and a railing of concrete posts and two rails.
    const boxes: { m: THREE.Matrix4; c: string }[] = [];
    const box = (
      p: (typeof on)[number],
      off: number,
      y: number,
      size: [number, number, number],
      c: string,
    ) => {
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(p.dx, p.dz));
      m.setPosition(p.x - p.dz * off, y, p.z + p.dx * off);
      boxes.push({ m: m.scale(new THREE.Vector3(...size)), c });
    };
    on.forEach((p, i) => {
      const d = p.at - middle;
      if (Math.abs(d) > reach) return;
      const y = this.deck(d);
      if (i % 9 === 0 && Math.abs(d) < reach - 6) {
        box(p, 0, y - 1.5, [DECK_WIDTH - 0.6, 0.6, 1.5], '#A29C90');
        for (const off of [-3.2, 3.2]) box(p, off, (y - 1.6) / 2, [1.1, y - 1.6, 1.1], '#9C968A');
      }
      for (const side of [-half - 0.1, half + 0.1]) {
        box(p, side, y + 0.7, [0.2, 1.05, 0.2], i % 2 ? '#2B2B2B' : '#ECE8DC');
        for (const up of [0.65, 1.1]) box(p, side, y + up, [0.1, 0.1, 2.02], '#ECE8DC');
        if (i % 12 === 6)
          this.lamps.push(new THREE.Vector3(p.x - p.dz * side, y + 6, p.z + p.dx * side));
        if (i % 12 === 6) box(p, side, y + 3, [0.12, 6, 0.12], '#8B8D8E');
      }
    });
    const solid = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial(),
      boxes.length,
    );
    const tint = new THREE.Color();
    boxes.forEach(({ m, c }, i) => {
      solid.setMatrixAt(i, m);
      solid.setColorAt(i, tint.set(c));
    });
    solid.castShadow = solid.receiveShadow = true;
    solid.computeBoundingSphere();
    group.add(surface, solid);
    return group;
  }
}
