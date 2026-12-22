import * as THREE from 'three';
import type { HousePlan, Wall } from '../kit/housePlan';
import { dress } from '../kit/people';
import { mulberry32 } from '../kit/random';
import { AIR, AIR_GLSL, airUniforms } from './atmosphere';
import { FESTIVAL_NAMES, type FestivalName } from './moods';
import type { Ring } from './phase0';
import type { Person } from './townsfolk';

/**
 * Three festivals the city turns out for. Tihar: strings of lights down the house fronts,
 * oil lamps on the steps, rangoli and marigold garlands at the doors. Holi: coloured powder
 * in the air, on the ground and on everybody. Chhath: offerings to the setting sun at the
 * water's edge, under arches of banana stems, with lamps afloat.
 */
export { FESTIVAL_NAMES as FESTIVALS };
export type Festival = FestivalName;
/** The hour each is at its best, in minutes past midnight. */
export const FESTIVAL_TIME: Record<Festival, number> = {
  tihar: 18 * 60 + 40,
  holi: 11 * 60 + 15,
  chhath: 17 * 60 + 5,
};

const spot = (w: Wall, along: number, out: number): [number, number] => [
  w.ax + w.tx * along + w.nx * out,
  w.az + w.tz * along + w.nz * out,
];

interface Light {
  x: number;
  y: number;
  z: number;
  /** 0–5 a lamp on a coloured string, 6 a flame. */
  hue: number;
}

/** Points of light that twinkle (strings) or flicker (oil lamps). */
function lights(list: readonly Light[], level: THREE.IUniform<number>, name: string) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      list.flatMap((l) => [l.x, l.y, l.z]),
      3,
    ),
  );
  g.setAttribute(
    'aHue',
    new THREE.Float32BufferAttribute(
      list.map((l) => l.hue),
      1,
    ),
  );
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uLevel: level },
    vertexShader: /* glsl */ `
      ${AIR_GLSL}
      uniform float uLevel;
      attribute float aHue;
      varying vec3 vC;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float who = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        vec3 c = aHue > 5.5 ? vec3(1.0, 0.5, 0.12)
          : aHue > 4.5 ? vec3(1.0, 0.78, 0.42)
          : aHue > 3.5 ? vec3(0.95, 0.15, 0.5)
          : aHue > 2.5 ? vec3(0.15, 0.4, 1.0)
          : aHue > 1.5 ? vec3(0.12, 0.9, 0.3)
          : aHue > 0.5 ? vec3(1.0, 0.12, 0.08) : vec3(1.0, 0.62, 0.1);
        float beat = aHue > 5.5
          ? 0.75 + 0.25 * sin(uTime * 9.0 + who * 40.0) * sin(uTime * 5.3 + who * 70.0)
          : 0.55 + 0.45 * step(0.25, fract(uTime * 0.35 + who * 4.0));
        float d = max(-mv.z, 0.5);
        vC = c * beat * uLevel * exp(-d / 700.0);
        gl_PointSize = clamp((aHue > 5.5 ? 150.0 : 105.0) / d, 1.5, 16.0);
        gl_Position = uLevel < 0.01 ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = exp(-r * r * 10.0) * 1.15 + exp(-r * r * 2.6) * 0.16;
        gl_FragColor = vec4(vC * a * (1.0 - smoothstep(0.8, 1.0, r)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  airUniforms(mat.uniforms);
  const points = new THREE.Points(g, mat);
  points.name = name;
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/** Rangoli: rings of petals in rice powder, drawn once per design. */
function rangoliTexture() {
  if (typeof document === 'undefined') return null;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * 4;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) return null;
  const sets = [
    ['#E8443A', '#F6C83B', '#FFFFFF', '#2F9E5B'],
    ['#D13A8A', '#FFFFFF', '#F6A13B', '#3B6FD4'],
    ['#F6C83B', '#E8443A', '#7A3BB0', '#FFFFFF'],
    ['#FFFFFF', '#2F9E9E', '#E8443A', '#F6C83B'],
  ];
  sets.forEach((set, k) => {
    g.save();
    g.translate(S * k + S / 2, S / 2);
    const petals = [8, 12, 6, 10][k]!;
    [0.94, 0.72, 0.5, 0.28].forEach((r, ring) => {
      g.fillStyle = set[ring]!;
      const R = (S / 2) * r;
      for (let i = 0; i < petals; i++) {
        g.save();
        g.rotate(((i + (ring % 2) / 2) / petals) * Math.PI * 2);
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(R * 0.34, -R * 0.62, 0, -R);
        g.quadraticCurveTo(-R * 0.34, -R * 0.62, 0, 0);
        g.fill();
        g.restore();
      }
      g.beginPath();
      g.arc(0, 0, R * 0.5, 0, Math.PI * 2);
      g.fill();
    });
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function instanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: readonly { m: THREE.Matrix4; c?: string }[],
  name: string,
) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const c = new THREE.Color();
  items.forEach(({ m, c: colour }, i) => {
    mesh.setMatrixAt(i, m);
    if (colour) mesh.setColorAt(i, c.set(colour));
  });
  mesh.count = items.length;
  mesh.name = name;
  mesh.computeBoundingSphere();
  return mesh;
}

const at = (x: number, y: number, z: number, yaw = 0, s: [number, number, number] = [1, 1, 1]) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(...s),
  );

/** Walls the town looks at: the street fronts of ordinary houses. */
const fronts = (plans: Iterable<HousePlan>) => {
  const out: { plan: HousePlan; wall: Wall }[] = [];
  for (const plan of plans) {
    if (plan.kind === 'shed' || plan.kind === 'plain') continue;
    for (const wall of plan.walls)
      if (wall.role === 'street' && wall.len > 2.6 && wall.bays) out.push({ plan, wall });
  }
  return out;
};

function tihar(plans: Iterable<HousePlan>, level: THREE.IUniform<number>) {
  const group = new THREE.Group();
  const rand = mulberry32(1031);
  const list: Light[] = [];
  const rangoli: { m: THREE.Matrix4 }[] = [];
  const flowers: { m: THREE.Matrix4; c: string }[] = [];
  const cells: number[] = [];
  for (const { plan, wall } of fronts(plans)) {
    if (rand() < 0.14) continue; // one house in seven keeps it to oil lamps
    const top = plan.floors * plan.storey + 0.5;
    const out = wall.balcony && plan.floors > 1 ? 1.32 : 0.34;
    const mono = rand() < 0.5 ? Math.floor(rand() * 6) : -1;
    const hue = (k: number) => (mono >= 0 ? mono : k % 5);
    if (rand() < 0.62) {
      // Curtains of light hung from the roof edge.
      const n = Math.max(2, Math.round(wall.len / (0.9 + rand() * 0.5)));
      const drop = Math.min(top - 2.7, 1.6 + rand() * (top - 2.7));
      for (let i = 0; i <= n; i++) {
        const [x, z] = spot(wall, (i / n) * wall.len, out);
        const len = drop * (0.75 + 0.25 * rand());
        for (let y = 0; y < len; y += 0.36) list.push({ x, y: top - y, z, hue: hue(i) });
      }
    } else {
      // Swags along every floor.
      for (let fl = 1; fl <= plan.floors; fl++) {
        const n = Math.round(wall.len / 0.3);
        for (let i = 0; i <= n; i++) {
          const sag = Math.abs(Math.sin((i / n) * Math.PI * Math.max(1, wall.bays)));
          const [x, z] = spot(wall, (i / n) * wall.len, out);
          list.push({ x, y: fl * plan.storey + 0.55 - sag * 0.45, z, hue: hue(i) });
        }
      }
    }
    // Oil lamps along the step.
    const n = Math.min(14, Math.floor(wall.len / 0.8));
    for (let i = 0; i < n; i++) {
      const [x, z] = spot(wall, (i + 0.5) * (wall.len / n), 0.42);
      list.push({ x, y: 0.12, z, hue: 6 });
    }
    // Rangoli and a garland at the door, or at one shop in two.
    const bay = wall.len / wall.bays;
    const doors = wall.door >= 0 ? [wall.door] : plan.kind === 'shop' ? [0, 2, 4] : [];
    for (const d of doors) {
      if (d >= wall.bays) continue;
      const mid = (d + 0.5) * bay;
      const [x, z] = spot(wall, mid, 1.55);
      const s = 0.95 + rand() * 0.5;
      rangoli.push({ m: at(x, 0.025, z, rand() * 6, [s, 1, s]) });
      cells.push(Math.floor(rand() * 4));
      const wide = wall.door >= 0 ? 1.3 : bay - 0.3;
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const [fx, fz] = spot(wall, mid + (t - 0.5) * wide, 0.24);
        const sag = Math.sin(t * Math.PI) * 0.16;
        flowers.push({ m: at(fx, 2.42 - sag, fz), c: i % 3 ? '#E8890C' : '#F2B90F' });
        if (i % 12 === 0)
          for (let y = 0.12; y < 0.75; y += 0.12)
            flowers.push({ m: at(fx, 2.42 - y, fz), c: '#E8890C' });
      }
    }
  }
  const disc = new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2);
  disc.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(cells), 1));
  const mat = new THREE.MeshLambertMaterial({
    map: rangoliTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -8,
  });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        '#include <uv_vertex>\nvMapUv.x = (vMapUv.x + aCell) / 4.0;',
      );
  };
  group.add(
    lights(list, level, 'festival lights'),
    instanced(disc, mat, rangoli, 'rangoli'),
    instanced(
      new THREE.IcosahedronGeometry(0.075, 0),
      new THREE.MeshLambertMaterial(),
      flowers,
      'marigolds',
    ),
  );
  return group;
}

/** Bursts of coloured powder where people are throwing it. */
function holi(crowds: readonly [number, number][], level: THREE.IUniform<number>) {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const seed: number[] = [];
  const rand = mulberry32(77);
  crowds.forEach(([x, z], who) => {
    for (let k = 0; k < 16; k++) {
      pos.push(x + (rand() - 0.5) * 1.4, 1.2 + rand() * 0.5, z + (rand() - 0.5) * 1.4);
      seed.push(rand(), rand(), rand(), who * 0.618 + Math.floor(k / 16));
    }
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uLevel: level },
    vertexShader: /* glsl */ `
      ${AIR_GLSL}
      uniform float uLevel;
      attribute vec4 aSeed;
      varying vec4 vC;
      void main() {
        // Every group throws in turn; the cloud swells, drifts and thins.
        float t = fract(uTime * 0.16 + aSeed.w);
        float age = t * 6.0;
        vec3 v = vec3(aSeed.x - 0.5, 0.0, aSeed.y - 0.5) * 3.2;
        float slow = 1.0 - exp(-age * 1.8);
        vec3 p = position + v * slow + vec3(0.25, 0.0, 0.1) * age;
        p.y += (1.2 + aSeed.z * 1.6) * slow - 0.16 * age;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = max(-mv.z, 0.4);
        float hue = fract(floor(uTime * 0.16 + aSeed.w) * 0.37 + aSeed.w * 5.0 + aSeed.x * 0.08);
        vec3 dye = clamp(abs(fract(hue + vec3(0.0, 0.67, 0.33)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
        float lit = 0.35 + 0.65 * uSunPower;
        vC = vec4((dye * 0.85 + 0.1) * lit, uLevel * smoothstep(0.0, 0.12, age) * exp(-age * 0.75) * 0.55 * smoothstep(0.6, 3.0, d));
        gl_PointSize = clamp((420.0 + 900.0 * slow) / d, 2.0, 240.0);
        gl_Position = uLevel < 0.01 ? vec4(0.0, 0.0, -2.0, 1.0) : projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec4 vC;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float r = length(q) * 2.0;
        float lump = 0.75 + 0.25 * sin(q.x * 21.0 + vC.r * 9.0) * sin(q.y * 17.0);
        float a = vC.a * smoothstep(1.0, 0.1, r) * lump;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vC.rgb, a);
        #include <colorspace_fragment>
      }`,
  });
  airUniforms(mat.uniforms);
  const points = new THREE.Points(g, mat);
  points.name = 'holi powder';
  points.frustumCulled = false;
  points.renderOrder = 7;
  return points;
}

/** The bank a festival crowd stands on: points along the pond's edge, facing the water. */
export function shore(ring: Ring, every: number) {
  let cx = 0;
  let cz = 0;
  const n = ring.length / 2;
  for (let i = 0; i < n; i++) {
    cx += ring[i * 2]! / n;
    cz += ring[i * 2 + 1]! / n;
  }
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  let left = every / 2;
  for (let i = 0; i < n; i++) {
    const ax = ring[i * 2]!;
    const az = ring[i * 2 + 1]!;
    const bx = ring[((i + 1) % n) * 2]!;
    const bz = ring[((i + 1) % n) * 2 + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    for (; left < len; left += every) {
      const x = ax + ((bx - ax) * left) / len;
      const z = az + ((bz - az) * left) / len;
      // Inward normal: whichever side the middle of the pond is on.
      let nx = -(bz - az) / len;
      let nz = (bx - ax) / len;
      if ((cx - x) * nx + (cz - z) * nz < 0) [nx, nz] = [-nx, -nz];
      out.push({ x, z, nx, nz });
    }
    left -= len;
  }
  return out;
}

function chhath(pond: Ring | null, water: number, level: THREE.IUniform<number>) {
  const group = new THREE.Group();
  const people: Person[] = [];
  if (!pond) return { group, people };
  const rand = mulberry32(6);
  const list: Light[] = [];
  const stems: { m: THREE.Matrix4; c: string }[] = [];
  const leaves: { m: THREE.Matrix4; c: string }[] = [];
  const goods: { m: THREE.Matrix4; c: string }[] = [];
  const bank = shore(pond, 3.6);
  const yellow = ['#E8A317', '#E2711D', '#F0C02E', '#D9482B', '#E8A317'];
  bank.forEach((s, i) => {
    const yaw = Math.atan2(s.nx, s.nz);
    const put = (along: number, inn: number): [number, number] => [
      s.x + s.nx * inn + s.nz * along,
      s.z + s.nz * inn - s.nx * along,
    ];
    // An arch of banana stems over each family's place, bunting between.
    if (i % 2 === 0) {
      for (const side of [-1.35, 1.35]) {
        const [x, z] = put(side, 0.35);
        stems.push({ m: at(x, water + 1.25, z, 0, [1, 1, 1]), c: '#8FB04F' });
        for (let k = 0; k < 6; k++) {
          const m = at(x, water + 2.45, z, k * 1.05 + rand());
          m.multiply(new THREE.Matrix4().makeRotationZ(0.75 + rand() * 0.5));
          leaves.push({ m, c: rand() < 0.5 ? '#6FA23C' : '#86B24A' });
        }
      }
      for (let k = 0; k <= 9; k++) {
        const t = k / 9 - 0.5;
        const [x, z] = put(t * 2.7, 0.35);
        goods.push({
          m: at(x, water + 2.32 - Math.cos(t * Math.PI) * 0.16, z, yaw, [0.14, 0.17, 0.02]),
          c: ['#E8443A', '#F0C02E', '#2F9E5B', '#D13A8A', '#F4F0E4'][k % 5]!,
        });
      }
    }
    // Lamps and baskets of fruit along the edge, more lamps drifting on the water.
    for (let k = 0; k < 4; k++) {
      const [x, z] = put((k - 1.5) * 0.8, 0.12);
      list.push({ x, y: water + 0.36, z, hue: 6 });
      if (k % 2) {
        const [bx, bz] = put((k - 1.5) * 0.8 + 0.3, -0.15);
        goods.push({ m: at(bx, water + 0.34, bz, rand() * 3, [0.4, 0.1, 0.3]), c: '#B98B4E' });
        for (const [dx, c] of [
          [-0.09, '#E2711D'],
          [0.02, '#F0C02E'],
          [0.12, '#7FA33A'],
        ] as const)
          goods.push({ m: at(bx + dx, water + 0.43, bz + dx * 0.5, 0, [0.09, 0.09, 0.09]), c });
      }
    }
    for (let k = 0; k < 2; k++) {
      const [x, z] = put((rand() - 0.5) * 4, 1.6 + rand() * rand() * 14);
      list.push({ x, y: water + 0.07, z, hue: 6 });
    }
    // Women who are fasting stand in the water and face the low sun; family on the bank.
    for (let k = 0; k < 2; k++) {
      const [x, z] = put((k - 0.5) * 1.3 + (rand() - 0.5) * 0.5, 0.75 + rand() * 0.5);
      const look = dress(rand, 'sari');
      look.a = yellow[Math.floor(rand() * yellow.length)]!;
      look.umbrella = false;
      const sun = new THREE.Vector2(-0.92, 0.39);
      people.push({
        x,
        z,
        y: water - 0.42,
        dx: sun.x,
        dz: sun.y,
        reach: 0,
        role: 'chhath',
        look,
        shy: 0.2 + rand() * 0.3,
      });
      const [fx, fz] = put((k - 0.5) * 1.6 + (rand() - 0.5), -0.9 - rand() * 1.2);
      people.push({
        x: fx,
        z: fz,
        dx: s.nx,
        dz: s.nz,
        reach: 0,
        role: 'chhath',
        look: dress(rand, rand() < 0.35 ? 'sari' : undefined),
        shy: 0.2 + rand() * 0.5,
      });
    }
  });
  const leaf = new THREE.PlaneGeometry(0.34, 1.25, 1, 3).translate(0, 0.62, 0);
  const p = leaf.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, -((p.getY(i) / 1.25) ** 2) * 0.42);
  leaf.computeVertexNormals();
  const cloth = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  group.add(
    instanced(new THREE.CylinderGeometry(0.07, 0.1, 2.5, 7), cloth, stems, 'banana stems'),
    instanced(leaf, cloth, leaves, 'banana leaves'),
    instanced(new THREE.BoxGeometry(1, 1, 1), cloth, goods, 'offerings'),
    lights(list, level, 'lamps on the water'),
  );
  return { group, people };
}

export class Festivals {
  readonly group = new THREE.Group();
  /** Whoever turns out for them; they join the townsfolk. */
  readonly people: Person[] = [];
  /** 0–1 for each, easing in and out. */
  readonly level = { tihar: AIR.tihar, holi: AIR.holi, chhath: { value: 0 } };
  /** After dark the lamps count; by day they hardly show. */
  private readonly glow = { value: 0 };
  private readonly flames = { value: 0 };
  private current: Festival | null = null;
  private readonly parts: Record<Festival, THREE.Object3D>;

  constructor(
    plans: Iterable<HousePlan>,
    pond: Ring | null,
    water: number,
    /** Open places where people gather to throw colour. */
    squares: readonly [number, number][],
  ) {
    this.group.name = 'festivals';
    const rand = mulberry32(414);
    const throwers: [number, number][] = [];
    for (const [x, z] of squares) {
      const n = 4 + Math.floor(rand() * 4);
      throwers.push([x, z]);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + rand() * 0.5;
        const r = 1.1 + rand() * 0.7;
        this.people.push({
          x: x + Math.cos(a) * r,
          z: z + Math.sin(a) * r,
          dx: -Math.cos(a),
          dz: -Math.sin(a),
          reach: 0,
          role: 'holi',
          look: { ...dress(rand), a: rand() < 0.6 ? '#F1EFE9' : '#C9D6E6' },
          shy: 0.3 + rand() * 0.4,
        });
      }
    }
    const water2 = chhath(pond, water, this.flames);
    this.people.push(...water2.people);
    this.parts = {
      tihar: tihar(plans, this.glow),
      holi: holi(throwers, this.level.holi),
      chhath: water2.group,
    };
    for (const f of FESTIVAL_NAMES) {
      this.parts[f].visible = false;
      this.group.add(this.parts[f]);
    }
  }

  get now() {
    return this.current;
  }

  set(festival: Festival | null, settle = false) {
    this.current = festival;
    if (settle) for (const f of FESTIVAL_NAMES) this.level[f].value = +(f === festival);
  }

  update(dt: number, night: number) {
    for (const f of FESTIVAL_NAMES) {
      const l = this.level[f];
      const to = f === this.current ? 1 : 0;
      l.value += THREE.MathUtils.clamp(to - l.value, -dt / 1.6, dt / 1.6);
      this.parts[f].visible = l.value > 0.005;
    }
    this.glow.value = this.level.tihar.value * (0.12 + 0.88 * night);
    this.flames.value = this.level.chhath.value * (0.45 + 0.55 * night);
  }
}
