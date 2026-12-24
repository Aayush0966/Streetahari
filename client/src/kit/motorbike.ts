import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The visitor's own motorbike and its rider, close enough to the camera to be worth real
 * shapes: a 150 cc commuter of the sort that fills every kerb in Itahari, with turned tyres,
 * cast wheels, a lacquered tank, finned engine, chain, mirrors and a red private plate. It
 * is not a copy of any one make. Faces +x, wheels on y = 0, right-hand side at +z.
 *
 * The bars turn, the wheels spin, the forks dive, the needles move, and the rider's arms and
 * legs are two-bone limbs that follow the grips, the pegs and, at a stop, the ground.
 */

type P3 = readonly [number, number, number];
type Finish = 'paint' | 'metal' | 'dark' | 'cloth';
type Part = { g: THREE.BufferGeometry; colour: string; finish: Finish };

const WHEEL_R = 0.3;
const REAR: P3 = [-0.66, WHEEL_R, 0];
const FRONT: P3 = [0.66, WHEEL_R, 0];
/** Steering head: the bars and forks turn about a line through it, leaning back 25°. */
const HEAD: P3 = [0.375, 0.88, 0];
const RAKE = 0.44;

const PAINT = '#8E1216';
const BLACK = '#17181B';
const STEEL = '#C9CCD0';
const ALLOY = '#8F9499';
const ENGINE = '#5B5F64';

// ------------------------------------------------------------------------------- shapes

/** Skin a run of closed rings (all with the same number of points), with capped ends. */
function skin(rings: THREE.Vector3[][]) {
  const n = rings[0]!.length;
  const pos: number[] = [];
  const index: number[] = [];
  for (const ring of rings) for (const p of ring) pos.push(p.x, p.y, p.z);
  for (let i = 0; i + 1 < rings.length; i++)
    for (let k = 0; k < n; k++) {
      const a = i * n + k;
      const b = i * n + ((k + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  for (const [ring, flip] of [
    [0, true],
    [rings.length - 1, false],
  ] as const) {
    const mid = rings[ring]!.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(n);
    const c = pos.length / 3;
    pos.push(mid.x, mid.y, mid.z);
    for (let k = 0; k < n; k++) {
      const a = ring * n + k;
      const b = ring * n + ((k + 1) % n);
      index.push(...(flip ? [c, b, a] : [c, a, b]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Cross-section of a body panel: where along x, its middle height, half width, half height. */
interface Rib {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 2 is an ellipse, more is boxier. */
  square?: number;
}

/** A smooth body along x through its ribs. */
export function hull(ribs: readonly Rib[], around = 20, between = 4) {
  const at = (key: keyof Rib, t: number) => {
    const i = Math.min(ribs.length - 2, Math.floor(t));
    const v = (k: number) =>
      (ribs[Math.min(ribs.length - 1, Math.max(0, k))]![key] ?? 2.3) as number;
    const [p0, p1, p2, p3] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
    const u = t - i;
    return (
      0.5 *
      (2 * p1 +
        (p2 - p0) * u +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u +
        (3 * p1 - p0 - 3 * p2 + p3) * u ** 3)
    );
  };
  const rings: THREE.Vector3[][] = [];
  const steps = (ribs.length - 1) * between;
  for (let s = 0; s <= steps; s++) {
    const t = s / between;
    const e = 2 / at('square', t);
    const [x, y, w, h] = [
      at('x', t),
      at('y', t),
      Math.max(0.002, at('w', t)),
      Math.max(0.002, at('h', t)),
    ];
    rings.push(
      Array.from({ length: around }, (_, k) => {
        const a = (k / around) * Math.PI * 2;
        const [c, n] = [Math.cos(a), Math.sin(a)];
        return new THREE.Vector3(
          x,
          y + Math.sign(c) * Math.abs(c) ** e * h,
          Math.sign(n) * Math.abs(n) ** e * w,
        );
      }),
    );
  }
  return skin(rings);
}

/** A bent pipe, or anything round that changes thickness along its way. */
export function pipe(
  points: readonly P3[],
  radii: number | readonly number[],
  around = 10,
  steps = 18,
) {
  const v = points.map((p) => new THREE.Vector3(...p));
  const curve = v.length === 2 ? new THREE.LineCurve3(v[0]!, v[1]!) : new THREE.CatmullRomCurve3(v);
  const n = v.length === 2 && typeof radii === 'number' ? 1 : steps;
  const frames = curve.computeFrenetFrames(n);
  const thick = (t: number) => {
    if (typeof radii === 'number') return radii;
    const at = t * (radii.length - 1);
    const i = Math.min(radii.length - 2, Math.floor(at));
    return THREE.MathUtils.lerp(radii[i]!, radii[i + 1]!, at - i);
  };
  const rings = Array.from({ length: n + 1 }, (_, i) => {
    const c = curve.getPointAt(i / n);
    const r = thick(i / n);
    return Array.from({ length: around }, (_, k) => {
      const a = (k / around) * Math.PI * 2;
      return c
        .clone()
        .addScaledVector(frames.normals[i]!, Math.cos(a) * r)
        .addScaledVector(frames.binormals[i]!, Math.sin(a) * r);
    });
  });
  return skin(rings);
}

/** A box with its edges taken off. */
function block([w, h, d]: P3, [x, y, z]: P3, r = 0.012, turn = 0) {
  const s = new THREE.Shape();
  const [a, b] = [w / 2 - r, h / 2 - r];
  s.moveTo(-a, -b).lineTo(a, -b).lineTo(a, b).lineTo(-a, b).closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.001, d - 2 * r),
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: 2,
  });
  return g
    .translate(0, 0, -(d - 2 * r) / 2)
    .rotateZ(turn)
    .translate(x, y, z);
}

/** A flat plate with a drawn outline, in the bike's own side view. */
function plate(
  outline: readonly (readonly [number, number])[],
  thick: number,
  z: number,
  r = 0.01,
) {
  // Corners rounded off by a tight closed curve through the outline.
  const loop = new THREE.CatmullRomCurve3(
    outline.map(([x, y]) => new THREE.Vector3(x, y, 0)),
    true,
    'catmullrom',
    0.32,
  );
  const s = new THREE.Shape(
    loop
      .getPoints(outline.length * 6)
      .slice(0, -1)
      .map((p) => new THREE.Vector2(p.x, p.y)),
  );
  return new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.001, thick - 2 * r),
    bevelThickness: r,
    bevelSize: r,
    bevelOffset: -r,
    bevelSegments: 2,
  }).translate(0, 0, z - (thick - 2 * r) / 2);
}

const drum = (r: number, wide: number, [x, y, z]: P3, seg = 24) =>
  new THREE.CylinderGeometry(r, r, wide, seg).rotateX(Math.PI / 2).translate(x, y, z);
const ball = ([x, y, z]: P3, [a, b, c]: P3, w = 16, h = 12) =>
  new THREE.SphereGeometry(1, w, h).scale(a, b, c).translate(x, y, z);

// ----------------------------------------------------------------------------- materials

const shiny = (o: THREE.MeshPhysicalMaterialParameters) =>
  new THREE.MeshPhysicalMaterial({ vertexColors: true, ...o });

function finishes(): Record<Finish, THREE.Material> {
  return {
    paint: shiny({ roughness: 0.38, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.27, metalness: 0.95 }),
    dark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }),
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 }),
  };
}

/** One mesh per finish. */
function assemble(parts: readonly Part[], look: Record<Finish, THREE.Material>, name: string) {
  const group = new THREE.Group();
  group.name = name;
  for (const finish of Object.keys(look) as Finish[]) {
    const own = parts.filter((p) => p.finish === finish);
    if (!own.length) continue;
    const g = mergeGeometries(
      own.map((p) => {
        const flat = p.g.index ? p.g.toNonIndexed() : p.g;
        for (const key of Object.keys(flat.attributes))
          if (key !== 'position' && key !== 'normal') flat.deleteAttribute(key);
        const c = new THREE.Color(p.colour);
        const n = flat.getAttribute('position').count;
        const colours = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
        flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
        return flat;
      }),
    );
    const mesh = new THREE.Mesh(g, look[finish]);
    mesh.name = `${name} (${finish})`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

// --------------------------------------------------------------------------------- parts

function wheel(look: Record<Finish, THREE.Material>, rear: boolean) {
  const parts: Part[] = [];
  const add = (g: THREE.BufferGeometry, colour: string, finish: Finish) =>
    parts.push({ g, colour, finish });
  const half = rear ? 0.056 : 0.045;
  const rim = 0.216;
  // Tyre: a turned section, round at the crown.
  const section: [number, number][] = [];
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * Math.PI;
    const crown = Math.sin(a) ** 0.72;
    section.push([rim + (WHEEL_R - rim) * crown, -Math.cos(a) * half * (1 - 0.12 * crown)]);
  }
  section.push([rim - 0.004, half * 0.7], [rim - 0.004, -half * 0.7], section[0]!);
  const turned = (s: [number, number][], seg = 48) =>
    new THREE.LatheGeometry(
      s.map(([r, z]) => new THREE.Vector2(r, z)),
      seg,
    ).rotateX(Math.PI / 2);
  add(turned(section), '#1B1B1C', 'dark');
  // Road tread: slanted grooves cut across the crown.
  for (let k = 0; k < 40; k++)
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.007, 0.006, half * 0.7)
        .rotateY(side * 0.75)
        .rotateX(side * 0.34)
        .translate(0, WHEEL_R - 0.0085, side * half * 0.36)
        .rotateZ(((k + (side > 0 ? 0.5 : 0)) / 40) * Math.PI * 2);
      add(g, '#050506', 'dark');
    }
  add(
    turned([
      [rim + 0.012, -half * 0.74],
      [rim - 0.004, -half * 0.7],
      [rim - 0.02, -half * 0.36],
      [rim - 0.02, half * 0.36],
      [rim - 0.004, half * 0.7],
      [rim + 0.012, half * 0.74],
    ]),
    '#26282B',
    'metal',
  );
  // Five split spokes.
  for (let k = 0; k < 5; k++)
    for (const lean of [-0.16, 0.16]) {
      const a = (k / 5) * Math.PI * 2;
      const [s, c] = [Math.sin(a + lean), Math.cos(a + lean)];
      const [s0, c0] = [Math.sin(a), Math.cos(a)];
      const g = pipe(
        [
          [c0 * 0.03, s0 * 0.03, 0],
          [c * 0.205, s * 0.205, 0],
        ],
        [0.016, 0.0105],
        8,
        3,
      );
      add(g, '#2B2D31', 'metal');
    }
  add(drum(0.042, rear ? 0.15 : 0.12, [0, 0, 0]), '#35383C', 'metal');
  add(drum(0.013, rear ? 0.25 : 0.19, [0, 0, 0], 12), STEEL, 'metal');
  // Brake disc with its drilled ring, front left and rear right.
  const z = rear ? 0.078 : -0.066;
  const disc = new THREE.Shape().absarc(0, 0, rear ? 0.105 : 0.128, 0, Math.PI * 2, false);
  disc.holes.push(new THREE.Path().absarc(0, 0, rear ? 0.07 : 0.088, 0, Math.PI * 2, true));
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    const r = (rear ? 0.087 : 0.108) + (k % 2 ? 0.007 : -0.007);
    disc.holes.push(new THREE.Path().absarc(Math.cos(a) * r, Math.sin(a) * r, 0.0042, 0, 7, true));
  }
  add(
    new THREE.ExtrudeGeometry(disc, {
      depth: 0.004,
      bevelEnabled: false,
      curveSegments: 28,
    }).translate(0, 0, z),
    '#B9BDC2',
    'metal',
  );
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const r = rear ? 0.075 : 0.092;
    add(
      pipe(
        [
          [0, 0, z],
          [Math.cos(a) * r, Math.sin(a) * r, z],
        ],
        0.006,
        6,
      ),
      '#2B2D31',
      'metal',
    );
  }
  if (rear) {
    // Sprocket on the left.
    add(drum(0.092, 0.006, [0, 0, -0.083], 34), '#77736A', 'metal');
  }
  return assemble(parts, look, rear ? 'rear wheel' : 'front wheel');
}

function frame(look: Record<Finish, THREE.Material>) {
  const parts: Part[] = [];
  const add = (g: THREE.BufferGeometry, colour: string, finish: Finish) =>
    parts.push({ g, colour, finish });
  const both = (make: (side: 1 | -1) => THREE.BufferGeometry, colour: string, finish: Finish) => {
    for (const side of [1, -1] as const) add(make(side), colour, finish);
  };

  // Tank: broad shoulders, cut away for the knees.
  add(
    hull(
      [
        { x: 0.36, y: 0.905, w: 0.05, h: 0.035 },
        { x: 0.32, y: 0.905, w: 0.112, h: 0.082, square: 2.6 },
        { x: 0.21, y: 0.908, w: 0.158, h: 0.115, square: 2.7 },
        { x: 0.09, y: 0.9, w: 0.15, h: 0.112, square: 2.6 },
        { x: -0.02, y: 0.873, w: 0.112, h: 0.085, square: 2.5 },
        { x: -0.1, y: 0.845, w: 0.09, h: 0.045, square: 2.4 },
        { x: -0.12, y: 0.835, w: 0.05, h: 0.02 },
      ],
      28,
      6,
    ),
    PAINT,
    'paint',
  );
  // Shrouds reaching forward past the forks, with a silver flash.
  both(
    (s) =>
      plate(
        [
          [0.4, 0.86],
          [0.33, 0.93],
          [0.16, 0.9],
          [0.1, 0.8],
          [0.22, 0.7],
          [0.33, 0.71],
        ],
        0.036,
        s * 0.158,
        0.014,
      ),
    PAINT,
    'paint',
  );
  both(
    (s) =>
      plate(
        [
          [0.36, 0.84],
          [0.3, 0.876],
          [0.17, 0.858],
          [0.21, 0.834],
        ],
        0.01,
        s * 0.178,
        0.004,
      ),
    '#D8DADD',
    'paint',
  );
  // Filler cap.
  add(
    new THREE.CylinderGeometry(0.036, 0.038, 0.012, 24).rotateZ(-0.12).translate(0.14, 1.02, 0),
    STEEL,
    'metal',
  );
  // Side panels, tail and rear mudguard.
  both(
    (s) =>
      plate(
        [
          [-0.06, 0.8],
          [-0.1, 0.62],
          [-0.2, 0.55],
          [-0.36, 0.68],
          [-0.34, 0.8],
        ],
        0.03,
        s * 0.112,
        0.012,
      ),
    BLACK,
    'paint',
  );
  add(
    hull(
      [
        { x: -0.3, y: 0.775, w: 0.1, h: 0.04, square: 2.8 },
        { x: -0.5, y: 0.8, w: 0.118, h: 0.046, square: 2.8 },
        { x: -0.72, y: 0.852, w: 0.1, h: 0.04, square: 2.7 },
        { x: -0.88, y: 0.893, w: 0.06, h: 0.028, square: 2.5 },
        { x: -0.905, y: 0.897, w: 0.035, h: 0.014 },
      ],
      22,
      5,
    ),
    PAINT,
    'paint',
  );
  add(
    pipe(
      [
        [-0.79, 0.83, 0],
        [-0.9, 0.74, 0],
        [-0.985, 0.6, 0],
      ],
      [0.04, 0.036, 0.026],
      12,
      10,
    ).scale(1, 1, 1.5),
    BLACK,
    'dark',
  );
  // Seat, stepped for the passenger.
  add(
    hull(
      [
        { x: -0.03, y: 0.838, w: 0.045, h: 0.018 },
        { x: -0.08, y: 0.838, w: 0.09, h: 0.034, square: 3 },
        { x: -0.22, y: 0.826, w: 0.132, h: 0.036, square: 3.2 },
        { x: -0.38, y: 0.838, w: 0.137, h: 0.04, square: 3.2 },
        { x: -0.46, y: 0.874, w: 0.124, h: 0.044, square: 3.2 },
        { x: -0.62, y: 0.896, w: 0.112, h: 0.04, square: 3.2 },
        { x: -0.76, y: 0.918, w: 0.085, h: 0.028, square: 2.8 },
        { x: -0.79, y: 0.92, w: 0.04, h: 0.012 },
      ],
      24,
      5,
    ),
    '#1B1B1D',
    'dark',
  );
  // Grab rails and the passenger's pegs.
  both(
    (s) =>
      pipe(
        [
          [-0.5, 0.86, s * 0.14],
          [-0.68, 0.915, s * 0.142],
          [-0.83, 0.955, s * 0.09],
          [-0.86, 0.96, 0],
        ],
        0.011,
        8,
      ),
    '#3A3D41',
    'metal',
  );
  both(
    (s) =>
      pipe(
        [
          [-0.36, 0.42, s * 0.13],
          [-0.38, 0.415, s * 0.25],
        ],
        0.013,
        8,
      ),
    BLACK,
    'dark',
  );
  // Frame: backbone, downtube, cradle, subframe, swingarm.
  add(
    pipe(
      [
        [0.36, 0.84, 0],
        [0.12, 0.78, 0],
        [-0.14, 0.68, 0],
      ],
      0.024,
    ),
    BLACK,
    'dark',
  );
  add(
    pipe(
      [
        [0.36, 0.8, 0],
        [0.28, 0.56, 0],
        [0.22, 0.32, 0],
      ],
      0.021,
    ),
    BLACK,
    'dark',
  );
  both(
    (s) =>
      pipe(
        [
          [0.22, 0.32, s * 0.02],
          [0.1, 0.24, s * 0.09],
          [-0.14, 0.26, s * 0.1],
          [-0.19, 0.42, s * 0.09],
        ],
        0.014,
      ),
    BLACK,
    'dark',
  );
  both(
    (s) =>
      pipe(
        [
          [-0.12, 0.68, s * 0.06],
          [-0.4, 0.74, s * 0.08],
          [-0.74, 0.83, s * 0.06],
        ],
        0.013,
      ),
    BLACK,
    'dark',
  );
  both(
    (s) =>
      pipe(
        [
          [-0.14, 0.4, s * 0.085],
          [-0.4, 0.35, s * 0.1],
          [REAR[0], REAR[1], s * 0.108],
        ],
        [0.024, 0.021, 0.018],
        10,
      ),
    '#232528',
    'metal',
  );
  // Twin rear shocks with red-brown springs.
  both(
    (s) =>
      pipe(
        [
          [-0.38, 0.74, s * 0.128],
          [-0.56, 0.36, s * 0.128],
        ],
        0.011,
        10,
      ),
    STEEL,
    'metal',
  );
  both(
    (s) => {
      const coil = new THREE.CatmullRomCurve3(
        Array.from({ length: 64 }, (_, i) => {
          const a = (i / 63) * Math.PI * 2 * 8;
          return new THREE.Vector3(
            Math.cos(a) * 0.026,
            -0.13 + (i / 63) * 0.26,
            Math.sin(a) * 0.026,
          );
        }),
      );
      return new THREE.TubeGeometry(coil, 110, 0.0048, 5)
        .rotateZ(-0.442)
        .translate(-0.462, 0.566, s * 0.128);
    },
    '#B12A22',
    'paint',
  );

  // Engine: crankcase, finned barrel and head, covers, carburettor.
  add(
    hull(
      [
        { x: 0.21, y: 0.36, w: 0.04, h: 0.04 },
        { x: 0.17, y: 0.37, w: 0.088, h: 0.088, square: 3 },
        { x: 0.03, y: 0.37, w: 0.098, h: 0.108, square: 3 },
        { x: -0.13, y: 0.385, w: 0.088, h: 0.1, square: 3 },
        { x: -0.18, y: 0.39, w: 0.05, h: 0.05 },
      ],
      18,
      3,
    ),
    ENGINE,
    'metal',
  );
  for (const [z, r, x] of [
    [0.112, 0.088, 0.05],
    [-0.112, 0.08, 0.06],
  ] as const) {
    add(drum(r, 0.05, [x, 0.365, z], 32), '#6A6E73', 'metal');
    add(drum(r * 0.72, 0.062, [x, 0.365, z], 28), '#3C3F43', 'metal');
  }
  const barrel = new THREE.Matrix4().makeRotationZ(-0.24).setPosition(0.115, 0.5, 0);
  const onBarrel = (g: THREE.BufferGeometry) => g.applyMatrix4(barrel);
  add(onBarrel(block([0.13, 0.2, 0.125], [0, 0.07, 0])), ENGINE, 'metal');
  for (let k = 0; k < 9; k++)
    add(onBarrel(block([0.182, 0.0065, 0.178], [0, 0.0 + k * 0.0165, 0], 0.003)), ALLOY, 'metal');
  add(onBarrel(block([0.158, 0.07, 0.15], [0, 0.185, 0], 0.018)), '#4A4D52', 'metal');
  add(
    pipe(
      [
        [0.02, 0.6, 0],
        [-0.06, 0.61, 0],
      ],
      0.028,
      12,
    ),
    '#2A2C2F',
    'dark',
  );
  add(block([0.09, 0.11, 0.07], [-0.09, 0.6, 0]), '#8B8F94', 'metal');
  add(block([0.17, 0.16, 0.14], [-0.22, 0.62, 0], 0.02), BLACK, 'dark');
  // Exhaust: down in front of the engine, under it and out along the right.
  add(
    pipe(
      [
        [0.19, 0.6, 0.02],
        [0.262, 0.55, 0.04],
        [0.272, 0.42, 0.07],
        [0.2, 0.26, 0.105],
        [0.03, 0.225, 0.125],
        [-0.2, 0.24, 0.138],
        [-0.34, 0.285, 0.155],
      ],
      0.0185,
      14,
      48,
    ),
    '#A39A8C',
    'metal',
  );
  add(
    pipe(
      [
        [-0.32, 0.278, 0.155],
        [-0.4, 0.31, 0.16],
        [-0.62, 0.395, 0.17],
        [-0.86, 0.485, 0.176],
        [-0.9, 0.5, 0.177],
      ],
      [0.02, 0.045, 0.05, 0.047, 0.03],
      20,
      30,
    ),
    '#1E1F21',
    'metal',
  );
  add(
    plate(
      [
        [-0.42, 0.335],
        [-0.46, 0.38],
        [-0.74, 0.485],
        [-0.76, 0.45],
        [-0.5, 0.33],
      ],
      0.012,
      0.226,
      0.004,
    ),
    STEEL,
    'metal',
  );
  add(
    pipe(
      [
        [-0.895, 0.498, 0.177],
        [-0.925, 0.51, 0.1775],
      ],
      0.017,
      14,
    ),
    ALLOY,
    'metal',
  );
  // Chain, its guard, gear and brake levers, pegs, stands.
  add(
    pipe(
      [
        [-0.06, 0.4, -0.085],
        [REAR[0], REAR[1] + 0.09, -0.085],
      ],
      0.0065,
      6,
    ),
    '#4B463E',
    'metal',
  );
  add(
    pipe(
      [
        [-0.06, 0.345, -0.085],
        [REAR[0], REAR[1] - 0.09, -0.085],
      ],
      0.0065,
      6,
    ),
    '#4B463E',
    'metal',
  );
  add(
    plate(
      [
        [-0.12, 0.44],
        [-0.14, 0.4],
        [-0.64, 0.4],
        [-0.74, 0.36],
        [-0.7, 0.42],
        [-0.6, 0.445],
      ],
      0.014,
      -0.103,
      0.004,
    ),
    BLACK,
    'dark',
  );
  both(
    (s) =>
      pipe(
        [
          [-0.06, 0.325, s * 0.12],
          [-0.065, 0.32, s * 0.262],
        ],
        0.0155,
        10,
      ),
    '#111213',
    'dark',
  );
  add(
    pipe(
      [
        [-0.05, 0.33, -0.15],
        [0.05, 0.325, -0.158],
        [0.1, 0.33, -0.19],
      ],
      0.0065,
      8,
    ),
    STEEL,
    'metal',
  );
  add(
    pipe(
      [
        [-0.05, 0.3, 0.16],
        [0.06, 0.305, 0.17],
        [0.095, 0.315, 0.2],
      ],
      0.0065,
      8,
    ),
    STEEL,
    'metal',
  );
  add(
    pipe(
      [
        [-0.1, 0.27, -0.11],
        [-0.36, 0.215, -0.14],
      ],
      0.011,
      8,
    ),
    BLACK,
    'dark',
  );
  // Rear lamp stalks and plate holder.
  both(
    (s) =>
      pipe(
        [
          [-0.8, 0.83, s * 0.05],
          [-0.815, 0.825, s * 0.15],
        ],
        0.007,
        8,
      ),
    BLACK,
    'dark',
  );
  add(block([0.008, 0.13, 0.2], [-1.012, 0.655, 0], 0.003, -0.35), BLACK, 'dark');
  return assemble(parts, look, 'motorbike');
}

/** Everything that turns with the bars; built upright about the steering line. */
function steeringParts(look: Record<Finish, THREE.Material>) {
  const parts: Part[] = [];
  const add = (g: THREE.BufferGeometry, colour: string, finish: Finish) =>
    parts.push({ g, colour, finish });
  const fork: Part[] = [];
  const out = 0.085; // half the distance between the fork legs
  const ahead = 0.035;
  for (const s of [1, -1] as const) {
    add(
      pipe(
        [
          [ahead, 0.13, s * out],
          [ahead, -0.42, s * out],
        ],
        0.0165,
        14,
      ),
      STEEL,
      'metal',
    );
    fork.push({
      g: pipe(
        [
          [ahead, -0.3, s * out],
          [ahead, -0.645, s * out],
        ],
        [0.0255, 0.023],
        14,
        2,
      ),
      colour: '#2A2C30',
      finish: 'metal',
    });
    // Grip, lever, bar end and mirror.
    add(
      pipe(
        [
          [-0.02, 0.165, 0],
          [0, 0.185, s * 0.09],
          [0.0, 0.225, s * 0.2],
          [-0.045, 0.22, s * 0.3],
          [-0.068, 0.215, s * 0.37],
        ],
        0.0112,
        10,
        24,
      ),
      '#2D2F32',
      'metal',
    );
    add(
      pipe(
        [
          [-0.036, 0.2205, s * 0.272],
          [-0.07, 0.2145, s * 0.376],
        ],
        0.0175,
        12,
      ),
      '#0F0F10',
      'dark',
    );
    add(
      pipe(
        [
          [-0.005, 0.22, s * 0.235],
          [0.02, 0.222, s * 0.265],
          [-0.006, 0.212, s * 0.37],
        ],
        0.006,
        8,
      ),
      STEEL,
      'metal',
    );
    add(block([0.045, 0.034, 0.05], [-0.018, 0.224, s * 0.232], 0.008), '#0F0F10', 'dark');
    add(
      pipe(
        [
          [-0.01, 0.235, s * 0.225],
          [0.02, 0.32, s * 0.26],
          [0.0, 0.375, s * 0.32],
        ],
        0.0055,
        8,
      ),
      BLACK,
      'dark',
    );
    add(ball([0.004, 0.39, s * 0.345], [0.016, 0.04, 0.064]), BLACK, 'paint');
    add(ball([-0.0045, 0.39, s * 0.345], [0.012, 0.034, 0.057]), '#DDE6EE', 'metal');
    // Indicators.
    add(
      pipe(
        [
          [0.09, 0.02, s * 0.07],
          [0.085, 0.022, s * 0.16],
        ],
        0.007,
        8,
      ),
      BLACK,
      'dark',
    );
  }
  for (const y of [0.1, -0.07])
    add(block([0.085, 0.026, 0.225], [0.018, y, 0], 0.01), '#2A2C30', 'metal');
  // Headlight cowl and the clocks behind it.
  add(
    hull(
      [
        { x: 0.04, y: 0.055, w: 0.075, h: 0.075 },
        { x: 0.09, y: 0.05, w: 0.108, h: 0.098, square: 2.7 },
        { x: 0.16, y: 0.042, w: 0.108, h: 0.092, square: 2.7 },
        { x: 0.178, y: 0.04, w: 0.092, h: 0.078, square: 2.6 },
      ],
      26,
      4,
    ),
    PAINT,
    'paint',
  );
  add(
    hull(
      [
        { x: 0.02, y: 0.17, w: 0.04, h: 0.012 },
        { x: 0.06, y: 0.165, w: 0.09, h: 0.03, square: 3 },
        { x: 0.13, y: 0.17, w: 0.075, h: 0.035, square: 2.6 },
        { x: 0.165, y: 0.155, w: 0.03, h: 0.01 },
      ],
      20,
      4,
    ),
    BLACK,
    'dark',
  );
  // Mudguard over the front wheel, on the sliders.
  const arc: P3[] = [];
  const hub = new THREE.Vector3(ahead, -0.645, 0);
  for (let k = 0; k <= 12; k++) {
    const a = THREE.MathUtils.lerp(0.78, 2.95, k / 12) - RAKE;
    arc.push([hub.x + Math.cos(a) * 0.336, hub.y + Math.sin(a) * 0.336, 0]);
  }
  const guard = skin(
    arc.map(([x, y], k) => {
      const a = Math.atan2(y - hub.y, x - hub.x);
      const taper = Math.sin((Math.min(k, 12 - k) / 12) * Math.PI) ** 0.4 * 0.5 + 0.5;
      const w = 0.066 * taper;
      // A shallow channel: over the crown and back underneath.
      const line = [-1, -0.8, -0.4, 0, 0.4, 0.8, 1];
      const top = line.map(
        (u) => [u * w, 0.018 * (1 - u ** 4) - 0.028 * Math.abs(u) ** 6] as const,
      );
      const all = [...top, ...[...top].reverse().map(([z, h]) => [z * 0.94, h - 0.005] as const)];
      return all.map(([z, h]) => new THREE.Vector3(x + Math.cos(a) * h, y + Math.sin(a) * h, z));
    }),
  );
  fork.push({ g: guard, colour: PAINT, finish: 'paint' });
  fork.push({
    g: block([0.045, 0.075, 0.034], [ahead - 0.075, -0.56, -0.088], 0.01),
    colour: '#8B2A20',
    finish: 'paint',
  });
  add(
    pipe(
      [
        [0.02, 0.2, -0.19],
        [0.07, 0.05, -0.12],
        [0.02, -0.25, -0.1],
        [-0.02, -0.5, -0.1],
      ],
      0.0045,
      6,
    ),
    '#0F0F10',
    'dark',
  );
  return { bars: assemble(parts, look, 'bars'), fork: assemble(fork, look, 'fork sliders') };
}

/** Painted once: two white-on-black dials. */
function dialFace() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b0d10';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = g.fillStyle = '#f2f4f5';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 13px sans-serif';
  for (const [cx, n, step] of [
    [64, 7, 20],
    [192, 5, 2],
  ] as const)
    for (let k = 0; k <= n * 2; k++) {
      const a = dialAngle(k / (n * 2));
      const [s, co] = [Math.sin(a), -Math.cos(a)];
      const big = k % 2 === 0;
      g.lineWidth = big ? 3 : 1.5;
      g.beginPath();
      g.moveTo(cx + s * 56, 64 + co * 56);
      g.lineTo(cx + s * (big ? 47 : 51), 64 + co * (big ? 47 : 51));
      g.stroke();
      if (big) g.fillText(String((k / 2) * step), cx + s * 36, 64 + co * 36);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const dialAngle = (f: number) => THREE.MathUtils.lerp(-2.2, 2.2, f);

/** Red plate with white letters, as private vehicles carry; no real number on it. */
function numberPlate() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b3141d';
  g.fillRect(0, 0, 256, 160);
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.strokeRect(8, 8, 240, 144);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 62px Mukta, sans-serif';
  g.fillText('इटहरी', 128, 62);
  g.font = '700 34px Mukta, sans-serif';
  g.fillText('नेपाल', 128, 118);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --------------------------------------------------------------------------------- rider

const JACKET = '#4A5868';
const JEANS = '#5C6373';
const UPPER_ARM = 0.285;
const FOREARM = 0.27;
const THIGH = 0.45;
const SHIN = 0.45;

/** Two bones from a shoulder or hip to a hand or foot, bending towards `pole`. */
class Limb {
  readonly group = new THREE.Group();
  private readonly a: THREE.Object3D;
  private readonly b: THREE.Object3D;
  private readonly dir = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly joint = new THREE.Vector3();
  private static readonly DOWN = new THREE.Vector3(0, -1, 0);

  constructor(
    upper: Part[],
    lower: Part[],
    private readonly l1: number,
    private readonly l2: number,
    look: Record<Finish, THREE.Material>,
  ) {
    this.a = assemble(upper, look, 'upper limb');
    this.b = assemble(lower, look, 'lower limb');
    this.group.add(this.a, this.b);
  }

  reach(from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3) {
    const { l1, l2 } = this;
    this.dir.subVectors(to, from);
    const d = Math.min(this.dir.length(), (l1 + l2) * 0.999);
    this.dir.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    this.out.copy(pole).addScaledVector(this.dir, -pole.dot(this.dir)).normalize();
    this.joint.copy(from).addScaledVector(this.dir, along).addScaledVector(this.out, off);
    this.a.position.copy(from);
    this.a.quaternion.setFromUnitVectors(
      Limb.DOWN,
      this.out.subVectors(this.joint, from).normalize(),
    );
    this.b.position.copy(this.joint);
    this.b.quaternion.setFromUnitVectors(
      Limb.DOWN,
      this.out.subVectors(to, this.joint).normalize(),
    );
  }
}

const cloth = (g: THREE.BufferGeometry, colour: string): Part => ({ g, colour, finish: 'cloth' });

/** Creases in worn cloth: a few crossing waves, sharper on one side. */
const crease = (a: number, t: number) => {
  const w =
    Math.sin(a * 2 + t * 9.5) + 0.7 * Math.sin(a * 3 - t * 15 + 1.3) + 0.5 * Math.sin(t * 27 + a);
  return w > 0 ? w * 0.6 : w;
};

/** A sleeve or trouser leg hanging down from the joint, creased a little. */
function sleeve(length: number, r0: number, r1: number, colour: string, swell = 0.1) {
  const rings: THREE.Vector3[][] = [];
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const cap = Math.min(1, Math.sin(Math.min(1, t * 6) * (Math.PI / 2)) * 0.55 + 0.45);
    // Bunched towards the joints at either end.
    const bunch = 0.0016 + 0.0028 * Math.abs(2 * t - 1) ** 2;
    const r = THREE.MathUtils.lerp(r0, r1, t) * (1 + swell * Math.sin(t * Math.PI)) * cap;
    rings.push(
      Array.from({ length: 22 }, (_, k) => {
        const a = (k / 22) * Math.PI * 2;
        const q = r + bunch * crease(a, t * 2.2 + r0 * 40);
        return new THREE.Vector3(Math.cos(a) * q, 0.02 - t * (length + 0.02), -Math.sin(a) * q);
      }),
    );
  }
  return cloth(skin(rings), colour);
}

function body(look: Record<Finish, THREE.Material>) {
  // Torso: rings up the spine from the seat to the collar, leaning a little forward.
  const spine: { x: number; y: number; w: number; d: number }[] = [
    { x: -0.235, y: 0.845, w: 0.12, d: 0.09 },
    { x: -0.235, y: 0.875, w: 0.172, d: 0.128 },
    { x: -0.215, y: 0.97, w: 0.168, d: 0.122 },
    { x: -0.18, y: 1.07, w: 0.162, d: 0.116 },
    { x: -0.135, y: 1.18, w: 0.178, d: 0.126 },
    { x: -0.095, y: 1.28, w: 0.194, d: 0.124 },
    { x: -0.072, y: 1.35, w: 0.178, d: 0.105 },
    { x: -0.054, y: 1.4, w: 0.108, d: 0.078 },
    { x: -0.042, y: 1.43, w: 0.066, d: 0.062 },
  ];
  const rings = (from: number, to: number, grow = 0) => {
    const out: THREE.Vector3[][] = [];
    const n = Math.round((to - from) * 6);
    const pick = (key: 'x' | 'y' | 'w' | 'd', t: number) => {
      const i = Math.min(spine.length - 2, Math.floor(t));
      const u = THREE.MathUtils.smoothstep(t - i, 0, 1) * 0.35 + (t - i) * 0.65;
      return THREE.MathUtils.lerp(spine[i]![key], spine[i + 1]![key], u);
    };
    for (let s = 0; s <= n; s++) {
      const t = from + ((to - from) * s) / n;
      out.push(
        Array.from({ length: 40 }, (_, k) => {
          const a = (k / 40) * Math.PI * 2;
          const fold =
            0.0042 * crease(a, t * 0.42) * (t < 5 ? 1 : Math.max(0.15, 1 - (t - 5) * 0.5));
          const [c, n1] = [Math.cos(a), Math.sin(a)];
          const e = 0.82;
          return new THREE.Vector3(
            pick('x', t) + Math.sign(c) * Math.abs(c) ** e * (pick('d', t) + grow + fold),
            pick('y', t) - c * 0.03,
            -Math.sign(n1) * Math.abs(n1) ** e * (pick('w', t) + grow + fold),
          );
        }),
      );
    }
    return out;
  };
  const parts: Part[] = [
    cloth(skin(rings(0, 1.6)), JEANS),
    cloth(skin(rings(1.4, 8, 0.004)), JACKET),
    cloth(skin(rings(4.55, 4.8, 0.0085)), '#C9CDD2'), // a stripe round the chest
    cloth(skin(rings(7.3, 8, 0.012)), '#35404D'), // collar
  ];
  // Small backpack, with its straps over the shoulders.
  const pack = new THREE.Matrix4().makeRotationZ(-0.36).setPosition(-0.285, 1.17, 0);
  const onBack = (g: THREE.BufferGeometry) => g.applyMatrix4(pack);
  const bag = (x: number, y: number, h: number, w: number, d: number) =>
    onBack(
      hull(
        [
          { x: -h / 2, y: 0, w: w * 0.7, h: d * 0.7, square: 3 },
          { x: -h / 2 + 0.02, y: 0, w: w * 0.97, h: d * 0.95, square: 3.6 },
          { x: 0, y: 0, w, h: d, square: 3.6 },
          { x: h / 2 - 0.05, y: 0, w: w * 0.92, h: d * 0.9, square: 3.2 },
          { x: h / 2, y: 0, w: w * 0.6, h: d * 0.55, square: 2.6 },
        ],
        24,
        4,
      )
        .rotateZ(Math.PI / 2)
        .translate(x, y, 0),
    );
  parts.push(cloth(bag(0, 0, 0.4, 0.135, 0.065), '#4C525B'));
  parts.push(cloth(bag(-0.052, -0.07, 0.2, 0.108, 0.034), '#41464E'));
  parts.push({
    g: onBack(block([0.006, 0.006, 0.2], [-0.064, 0.05, 0], 0.002)),
    colour: '#8f949a',
    finish: 'metal',
  });
  parts.push({
    g: onBack(block([0.004, 0.022, 0.05], [-0.0865, -0.06, 0], 0.0015)),
    colour: '#E0A32E',
    finish: 'dark',
  });
  for (const s of [1, -1] as const)
    parts.push(
      cloth(
        pipe(
          [
            [-0.24, 1.33, s * 0.1],
            [-0.12, 1.405, s * 0.112],
            [0.02, 1.34, s * 0.118],
            [0.025, 1.18, s * 0.128],
            [-0.1, 1.03, s * 0.155],
          ],
          0.0155,
          8,
          26,
        ),
        '#1C1E21',
      ),
    );
  return assemble(parts, look, 'rider');
}

function helmet(look: Record<Finish, THREE.Material>) {
  const parts: Part[] = [];
  // Shell: a sphere drawn in at the chin and out at the back.
  const shell = new THREE.SphereGeometry(1, 40, 28);
  const p = shell.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const low = Math.max(0, -y);
    const chin = x > 0 ? 1 + 0.16 * low : 1 - 0.1 * low;
    p.setXYZ(
      i,
      x * 0.148 * chin,
      y < -0.72 ? -0.72 * 0.146 : y * 0.146,
      z * 0.124 * (1 - 0.1 * low),
    );
  }
  shell.computeVertexNormals();
  parts.push({ g: shell, colour: '#ECEDEE', finish: 'paint' });
  // Visor: a band of a slightly larger shell.
  parts.push({
    g: new THREE.SphereGeometry(
      1,
      30,
      10,
      Math.PI * 0.66,
      Math.PI * 0.68,
      Math.PI * 0.33,
      Math.PI * 0.25,
    ).scale(0.153, 0.149, 0.1275),
    colour: '#08090C',
    finish: 'paint',
  });
  // Racing stripe and rear vent.
  parts.push({
    g: new THREE.TorusGeometry(0.1475, 0.008, 6, 40, Math.PI * 0.86)
      .scale(1, 0.994, 2.6)
      .rotateZ(Math.PI * 0.3),
    colour: PAINT,
    finish: 'paint',
  });
  parts.push({
    g: block([0.02, 0.02, 0.07], [-0.143, 0.03, 0], 0.006),
    colour: BLACK,
    finish: 'dark',
  });
  parts.push(
    cloth(new THREE.CylinderGeometry(0.056, 0.064, 0.12, 14).translate(-0.02, -0.13, 0), '#6B4630'),
  );
  return assemble(parts, look, 'helmet');
}

const hand = (): Part[] => [
  // Glove closed round the grip.
  { g: ball([0, -FOREARM - 0.012, 0], [0.04, 0.042, 0.047]), colour: '#1A1B1D', finish: 'dark' },
  { g: ball([0.012, -FOREARM - 0.03, 0], [0.036, 0.026, 0.05]), colour: '#26282B', finish: 'dark' },
];

function shoe(): THREE.BufferGeometry {
  return hull(
    [
      { x: -0.1, y: 0.045, w: 0.026, h: 0.026 },
      { x: -0.085, y: 0.052, w: 0.036, h: 0.045 },
      { x: -0.02, y: 0.052, w: 0.041, h: 0.05 },
      { x: 0.07, y: 0.038, w: 0.047, h: 0.034 },
      { x: 0.145, y: 0.031, w: 0.041, h: 0.024 },
      { x: 0.17, y: 0.028, w: 0.02, h: 0.012 },
    ],
    16,
    4,
  );
}

// ------------------------------------------------------------------------- the whole thing

export interface BikePose {
  lean: number;
  bars: number;
  pitch: number;
  spin: number;
  speed: number;
  kmh: number;
  rpm: number;
  braking: boolean;
}

export class Motorbike {
  /** At the ground between the wheels; faces +x. */
  readonly root = new THREE.Group();
  /** Where the lamps are, in the leaning bike's own space. */
  readonly lamp = new THREE.Object3D();
  readonly tail = new THREE.Object3D();
  readonly eye = new THREE.Object3D();
  private readonly tilt = new THREE.Group();
  private readonly chassis = new THREE.Group();
  private readonly steer = new THREE.Group();
  private readonly fork = new THREE.Group();
  private readonly wheels: [THREE.Object3D, THREE.Object3D];
  private readonly rider = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly torso: THREE.Object3D;
  private readonly arms: [Limb, Limb];
  private readonly legs: [Limb, Limb];
  private readonly shoes: [THREE.Object3D, THREE.Object3D];
  private readonly needles: THREE.Mesh[] = [];
  private readonly look = finishes();
  private readonly headGlass: THREE.MeshStandardMaterial;
  private readonly tailGlass: THREE.MeshStandardMaterial;
  private readonly dial: THREE.MeshStandardMaterial;
  private readonly textures: THREE.Texture[] = [];
  private readonly headAt = new THREE.Vector3(...HEAD);
  private readonly forkAt = new THREE.Vector3();
  private stand = 1;
  /** 0 by day, 1 after dark: how bright the lamps and clocks are. */
  night = 0;
  private readonly v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;

  constructor() {
    this.root.name = 'visitor motorbike';
    this.root.add(this.tilt);
    this.tilt.add(this.chassis);
    this.chassis.add(frame(this.look), this.steer, this.rider);

    // Steering: tilted back by the rake, turning about its own upright.
    const rake = new THREE.Group();
    rake.position.set(...HEAD);
    rake.rotation.z = RAKE;
    this.chassis.add(rake);
    rake.add(this.steer);
    const { bars, fork } = steeringParts(this.look);
    const front = wheel(this.look, false);
    front.position.set(0.035, -0.645, 0);
    this.fork.add(fork, front);
    this.steer.add(bars, this.fork);
    const rear = wheel(this.look, true);
    rear.position.set(...REAR);
    this.tilt.add(rear);
    this.wheels = [front, rear];
    // Put the front axle exactly where the wheelbase says.
    this.root.updateMatrixWorld(true);
    const at = front.getWorldPosition(new THREE.Vector3());
    const slip = new THREE.Vector3(FRONT[0] - at.x, FRONT[1] - at.y, 0).applyAxisAngle(
      new THREE.Vector3(0, 0, 1),
      -RAKE,
    );
    this.forkAt.copy(slip);

    // Lamps.
    this.headGlass = new THREE.MeshStandardMaterial({
      color: '#f4f6f8',
      roughness: 0.12,
      metalness: 0.2,
      emissive: '#fff1d0',
      emissiveIntensity: 0.25,
    });
    const lens = new THREE.Mesh(
      hull(
        [
          { x: 0.172, y: 0.04, w: 0.088, h: 0.074, square: 2.6 },
          { x: 0.186, y: 0.038, w: 0.08, h: 0.066, square: 2.6 },
          { x: 0.194, y: 0.036, w: 0.045, h: 0.036, square: 2.4 },
        ],
        24,
        3,
      ),
      this.headGlass,
    );
    this.lamp.position.set(0.2, 0.036, 0);
    this.steer.add(lens, this.lamp);
    this.tailGlass = new THREE.MeshStandardMaterial({
      color: '#7d0d10',
      roughness: 0.2,
      emissive: '#ff1a12',
      emissiveIntensity: 0.4,
    });
    const stop = new THREE.Mesh(
      block([0.03, 0.045, 0.125], [-0.9, 0.876, 0], 0.012, -0.2),
      this.tailGlass,
    );
    this.tail.position.set(-0.93, 0.876, 0);
    this.chassis.add(stop, this.tail);
    const amber = new THREE.MeshStandardMaterial({
      color: '#d9771a',
      roughness: 0.25,
      emissive: '#a34a08',
      emissiveIntensity: 0.25,
    });
    for (const s of [1, -1]) {
      this.chassis.add(
        new THREE.Mesh(ball([-0.818, 0.825, s * 0.172], [0.026, 0.017, 0.03]), amber),
      );
      this.steer.add(new THREE.Mesh(ball([0.088, 0.022, s * 0.182], [0.026, 0.017, 0.03]), amber));
    }

    // Plate and clocks.
    const paper = (map: THREE.Texture | null) => {
      if (map) this.textures.push(map);
      return map;
    };
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.19, 0.12)
        .rotateY(-Math.PI / 2)
        .rotateZ(-0.35)
        .translate(-1.0185, 0.6545, 0),
      new THREE.MeshStandardMaterial({ map: paper(numberPlate()), roughness: 0.5 }),
    );
    this.chassis.add(tag);
    const face = paper(dialFace());
    this.dial = new THREE.MeshStandardMaterial({
      map: face,
      roughness: 0.35,
      emissive: '#ffffff',
      emissiveMap: face,
      emissiveIntensity: 0.15,
    });
    const clocks = new THREE.Group();
    clocks.position.set(0.058, 0.2, 0);
    // Lying back towards the rider's eyes.
    clocks.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0.88, 0.475, 0),
        new THREE.Vector3(-0.475, 0.88, 0),
      ),
    );
    clocks.add(new THREE.Mesh(new THREE.PlaneGeometry(0.148, 0.074), this.dial));
    for (const s of [-1, 1]) {
      const n = new THREE.Mesh(
        new THREE.PlaneGeometry(0.0026, 0.03).translate(0, 0.012, 0),
        new THREE.MeshBasicMaterial({ color: '#ff4a22' }),
      );
      n.position.set(s * 0.037, 0, 0.002);
      clocks.add(n);
      this.needles.push(n);
    }
    this.steer.add(clocks);

    // Rider.
    this.torso = body(this.look);
    this.head.add(helmet(this.look));
    this.head.position.set(-0.01, 1.555, 0);
    const arm = () =>
      new Limb(
        [sleeve(UPPER_ARM, 0.066, 0.05, JACKET)],
        [sleeve(FOREARM, 0.052, 0.036, JACKET), ...hand()],
        UPPER_ARM,
        FOREARM,
        this.look,
      );
    const leg = () =>
      new Limb(
        [sleeve(THIGH, 0.092, 0.066, JEANS)],
        [sleeve(SHIN - 0.03, 0.068, 0.05, JEANS, 0.14)],
        THIGH,
        SHIN,
        this.look,
      );
    this.arms = [arm(), arm()];
    this.legs = [leg(), leg()];
    const boot = () =>
      assemble(
        [
          { g: shoe(), colour: '#8F908C', finish: 'dark' },
          {
            g: block([0.27, 0.018, 0.088], [0.035, 0.009, 0], 0.006),
            colour: '#2A2B2D',
            finish: 'dark',
          },
        ],
        this.look,
        'shoe',
      );
    this.shoes = [boot(), boot()];
    this.rider.add(
      this.torso,
      this.head,
      ...this.arms.map((l) => l.group),
      ...this.legs.map((l) => l.group),
      ...this.shoes,
    );
    this.eye.position.set(-0.27, 1.56, 0);
    this.chassis.add(this.eye);
    // It is always near the camera; never let a stale box hide it.
    this.root.traverse((o) => (o.frustumCulled = false));
    this.pose(0, {
      lean: 0,
      bars: 0,
      pitch: 0,
      spin: 0,
      speed: 0,
      kmh: 0,
      rpm: 1400,
      braking: false,
    });
  }

  /** Through the rider's own eyes there is no helmet or chest in the way. */
  inside(on: boolean) {
    this.head.visible = this.torso.visible = !on;
  }

  private light(night: number, braking: boolean) {
    this.headGlass.emissiveIntensity = 0.3 + 5 * night;
    this.tailGlass.emissiveIntensity = (braking ? 3.2 : 0.35) + 0.9 * night;
    this.dial.emissiveIntensity = 0.12 + 0.75 * night;
  }

  pose(dt: number, b: BikePose) {
    const still = THREE.MathUtils.clamp(1.6 - Math.abs(b.speed), 0, 1);
    this.stand = dt === 0 ? still : this.stand + (still - this.stand) * (1 - Math.exp(-7 * dt));
    const down = this.stand;
    this.tilt.rotation.x = b.lean - 0.055 * down;
    // Dive and squat about the rear axle's height; the front wheel stays on the road.
    this.chassis.rotation.z = b.pitch;
    const nose = Math.sin(b.pitch) * FRONT[0];
    this.chassis.position.y = -nose * 0.2;
    this.fork.position.copy(this.forkAt);
    this.fork.position.y -= nose * 0.75;
    this.steer.rotation.y = -b.bars;
    for (const w of this.wheels) w.rotation.z = -b.spin;
    this.needles[0]!.rotation.z = -dialAngle(Math.min(1, b.kmh / 140));
    this.needles[1]!.rotation.z = -dialAngle(Math.min(1, b.rpm / 10000));
    this.light(this.night, b.braking);

    // The rider goes with the bike but holds the head level.
    const tuck = THREE.MathUtils.clamp((b.kmh - 50) / 60, 0, 1) * 0.1;
    // Bent forward at the hips.
    const [hx, hy] = [-0.2, 0.86];
    const [c, n] = [Math.cos(tuck), Math.sin(tuck)];
    this.torso.rotation.z = -tuck;
    this.torso.position.set(hx - (hx * c + hy * n), hy - (hy * c - hx * n), 0);
    this.head.position.set(-0.012 + tuck * 0.68, 1.555 - tuck * 0.12, 0);
    this.head.rotation.set(
      -this.tilt.rotation.x * 0.62,
      -b.bars * 0.55 - b.lean * 0.25,
      tuck * 0.4 - 0.05,
    );

    this.steer.updateMatrix();
    const [from, to, pole] = this.v;
    this.arms.forEach((limb, i) => {
      const s = i ? -1 : 1;
      from.set(-0.085 + tuck * 0.46, 1.315 - tuck * 0.06, s * 0.178);
      // The grip, turned with the bars and tilted with the rake; the wrist is just short of it.
      to.set(-0.066, 0.236, s * 0.322).applyMatrix4(this.steer.matrix);
      to.applyAxisAngle(Z, RAKE).add(this.headAt);
      to.addScaledVector(pole.subVectors(from, to).normalize(), 0.03);
      limb.reach(from, to, pole.set(-0.25, -0.75, s * 0.75));
    });
    this.legs.forEach((limb, i) => {
      const s = i ? -1 : 1;
      from.set(-0.2, 0.89, s * 0.098);
      const out = i ? down : 0; // the left foot goes down
      to.set(
        THREE.MathUtils.lerp(-0.075, 0.0, out),
        THREE.MathUtils.lerp(0.425, 0.112, out),
        s * THREE.MathUtils.lerp(0.205, 0.335, out),
      );
      limb.reach(from, to, pole.set(1, 0.35, s * 0.3));
      const shoe = this.shoes[i]!;
      shoe.position.set(to.x + 0.03, to.y - 0.088, to.z);
      shoe.rotation.set(out * 0.05, s * -0.12, THREE.MathUtils.lerp(-0.1, 0.02, out));
    });
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
  }
}

const Z = new THREE.Vector3(0, 0, 1);
