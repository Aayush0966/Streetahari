import * as THREE from 'three';
import { hull, pipe } from './motorbike';
import { merge } from './streetKit';

/**
 * The motorbikes of the street, a lighter cousin of the visitor's own (motorbike.ts): round
 * enough to stand beside, about a thousand triangles, one mesh for all of them. White parts
 * take each bike's own colour. Same size and place as `motorbikeGeometry`.
 */
type Parts = Parameters<typeof merge>[0];

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

function wheel(x: number): Parts {
  const r = 0.3;
  const tyre = new THREE.LatheGeometry(
    [
      [0.212, -0.036],
      [0.262, -0.046],
      [r, -0.018],
      [r, 0.018],
      [0.262, 0.046],
      [0.212, 0.036],
    ].map(([a, z]) => new THREE.Vector2(a, z)),
    20,
  )
    .rotateX(Math.PI / 2)
    .translate(x, r, 0);
  const parts: Parts = [[tyre, '#18181A']];
  for (let k = 0; k < 5; k++)
    parts.push([
      box(0.215, 0.026, 0.02, 0.107, 0, 0)
        .rotateZ((k / 5) * Math.PI * 2 + 0.3)
        .translate(x, r, 0),
      '#3A3D42',
    ]);
  parts.push([
    new THREE.CylinderGeometry(0.1, 0.1, 0.012, 14).rotateX(Math.PI / 2).translate(x, r, 0.05),
    '#9DA1A6',
  ]);
  return parts;
}

export function streetBikeGeometry(): THREE.BufferGeometry {
  const parts: Parts = [...wheel(0.65), ...wheel(-0.65)];
  const add = (g: THREE.BufferGeometry, colour: string) => parts.push([g, colour]);
  add(
    hull(
      [
        { x: 0.35, y: 0.9, w: 0.06, h: 0.05 },
        { x: 0.22, y: 0.905, w: 0.15, h: 0.11, square: 2.6 },
        { x: 0.08, y: 0.9, w: 0.145, h: 0.108, square: 2.6 },
        { x: -0.1, y: 0.845, w: 0.09, h: 0.05, square: 2.4 },
      ],
      12,
      2,
    ),
    '#FFFFFF',
  );
  add(
    hull(
      [
        { x: -0.28, y: 0.78, w: 0.1, h: 0.05, square: 2.8 },
        { x: -0.6, y: 0.82, w: 0.11, h: 0.05, square: 2.8 },
        { x: -0.9, y: 0.89, w: 0.05, h: 0.025 },
      ],
      10,
      2,
    ),
    '#FFFFFF',
  );
  add(
    hull(
      [
        { x: -0.04, y: 0.84, w: 0.05, h: 0.02 },
        { x: -0.2, y: 0.835, w: 0.13, h: 0.04, square: 3 },
        { x: -0.45, y: 0.875, w: 0.128, h: 0.045, square: 3 },
        { x: -0.78, y: 0.92, w: 0.07, h: 0.022 },
      ],
      10,
      2,
    ),
    '#1B1B1D',
  );
  // Engine block with its fins, air box and frame.
  add(
    hull(
      [
        { x: 0.2, y: 0.37, w: 0.07, h: 0.07 },
        { x: 0.02, y: 0.37, w: 0.12, h: 0.11, square: 3 },
        { x: -0.18, y: 0.39, w: 0.08, h: 0.08 },
      ],
      10,
      1,
    ),
    '#6A6E73',
  );
  for (let k = 0; k < 4; k++)
    add(box(0.17, 0.018, 0.17, 0.14 + k * 0.01, 0.52 + k * 0.045, 0), '#868B90');
  add(box(0.2, 0.17, 0.2, -0.2, 0.63, 0), '#1E1F22');
  add(
    pipe(
      [
        [0.34, 0.82, 0],
        [0.27, 0.56, 0],
        [0.18, 0.27, 0],
        [-0.16, 0.27, 0],
      ],
      0.022,
      5,
      6,
    ),
    '#1A1B1D',
  );
  for (const s of [1, -1]) {
    add(
      pipe(
        [
          [-0.14, 0.4, s * 0.09],
          [-0.65, 0.3, s * 0.09],
        ],
        0.018,
        5,
      ),
      '#26282B',
    );
    add(
      pipe(
        [
          [-0.4, 0.76, s * 0.12],
          [-0.56, 0.36, s * 0.12],
        ],
        0.021,
        6,
      ),
      '#7E2A24',
    );
    add(
      pipe(
        [
          [0.36, 0.95, s * 0.085],
          [0.65, 0.3, s * 0.085],
        ],
        [0.016, 0.024],
        6,
        2,
      ),
      '#A7ABB0',
    );
    // Bars, mirrors, indicators.
    add(
      pipe(
        [
          [0.34, 1.02, s * 0.03],
          [0.3, 1.09, s * 0.2],
          [0.22, 1.08, s * 0.37],
        ],
        0.014,
        5,
        6,
      ),
      '#1C1D1F',
    );
    add(
      pipe(
        [
          [0.29, 1.09, s * 0.23],
          [0.28, 1.25, s * 0.31],
        ],
        0.006,
        4,
      ),
      '#1C1D1F',
    );
    add(
      new THREE.SphereGeometry(1, 8, 6).scale(0.014, 0.036, 0.058).translate(0.28, 1.27, s * 0.33),
      '#2A2C2F',
    );
    for (const x of [0.47, -0.82])
      add(
        new THREE.SphereGeometry(1, 6, 4)
          .scale(0.026, 0.018, 0.03)
          .translate(x, x > 0 ? 0.88 : 0.83, s * 0.17),
        '#D8821F',
      );
  }
  // Exhaust along the right.
  add(
    pipe(
      [
        [0.24, 0.58, 0.04],
        [0.27, 0.4, 0.08],
        [0.12, 0.23, 0.13],
        [-0.3, 0.27, 0.15],
      ],
      0.019,
      6,
      9,
    ),
    '#A79F92',
  );
  add(
    pipe(
      [
        [-0.28, 0.265, 0.15],
        [-0.42, 0.32, 0.165],
        [-0.86, 0.48, 0.175],
      ],
      [0.022, 0.05, 0.044],
      8,
      4,
    ),
    '#2B2D30',
  );
  // Mudguards, headlight, tail light and a red plate.
  for (const [cx, from, to] of [
    [0.65, 0.6, 2.75],
    [-0.65, 1.1, 2.8],
  ] as const) {
    // A strip of a cylinder: its angles start at the bottom, a quarter turn behind ours.
    const g = new THREE.CylinderGeometry(
      0.33,
      0.33,
      0.11,
      9,
      1,
      true,
      from + Math.PI / 2,
      to - from,
    );
    g.rotateX(Math.PI / 2);
    const inner = g.clone().scale(0.985, 0.985, 1);
    inner.setIndex([...inner.index!.array].reverse());
    for (const shell of [g, inner])
      add(shell.translate(cx, 0.3, 0), cx > 0 ? '#FFFFFF' : '#1A1B1D');
  }
  add(
    new THREE.SphereGeometry(1, 12, 8).scale(0.09, 0.1, 0.11).translate(0.47, 0.93, 0),
    '#FFFFFF',
  );
  add(
    new THREE.SphereGeometry(1, 12, 6).scale(0.05, 0.08, 0.088).translate(0.525, 0.93, 0),
    '#F0EFE8',
  );
  add(box(0.09, 0.05, 0.16, 0.38, 1.05, 0), '#141517');
  add(box(0.03, 0.045, 0.12, -0.905, 0.87, 0), '#B4161A');
  add(box(0.012, 0.11, 0.18, -0.96, 0.67, 0), '#A8141B');
  return merge(parts);
}

/** Someone riding one: shirt tinted, jeans, arms to the bars, helmet. */
export function streetRiderGeometry(): THREE.BufferGeometry {
  const parts: Parts = [];
  const add = (g: THREE.BufferGeometry, colour: string) => parts.push([g, colour]);
  const torso = hull(
    [
      { x: 0.86, y: 0.22, w: 0.16, h: 0.12 },
      { x: 1.02, y: 0.19, w: 0.16, h: 0.12, square: 2.5 },
      { x: 1.2, y: 0.12, w: 0.18, h: 0.12, square: 2.5 },
      { x: 1.34, y: 0.075, w: 0.17, h: 0.1 },
      { x: 1.43, y: 0.05, w: 0.06, h: 0.06 },
    ],
    12,
    2,
  );
  // The hull runs along x; stand it up.
  torso.rotateZ(Math.PI / 2);
  add(torso, '#FFFFFF');
  for (const s of [1, -1]) {
    add(
      pipe(
        [
          [-0.06, 1.33, s * 0.17],
          [0.02, 1.12, s * 0.3],
          [0.21, 1.1, s * 0.33],
        ],
        [0.06, 0.05, 0.036],
        7,
        5,
      ),
      '#FFFFFF',
    );
    add(new THREE.SphereGeometry(0.043, 7, 5).translate(0.24, 1.1, s * 0.34), '#7E5237');
    add(
      pipe(
        [
          [-0.2, 0.9, s * 0.1],
          [0.17, 0.78, s * 0.2],
          [-0.03, 0.4, s * 0.21],
        ],
        [0.095, 0.075, 0.052],
        8,
        7,
      ),
      '#33384A',
    );
    add(
      new THREE.SphereGeometry(1, 8, 5).scale(0.13, 0.045, 0.045).translate(0.03, 0.355, s * 0.21),
      '#26221F',
    );
  }
  add(new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8).translate(-0.04, 1.45, 0), '#7E5237');
  add(
    new THREE.SphereGeometry(1, 14, 10).scale(0.146, 0.146, 0.125).translate(-0.01, 1.57, 0),
    '#24272C',
  );
  add(
    new THREE.SphereGeometry(
      1,
      8,
      4,
      Math.PI * 0.68,
      Math.PI * 0.64,
      Math.PI * 0.34,
      Math.PI * 0.24,
    )
      .scale(0.151, 0.15, 0.129)
      .translate(-0.01, 1.57, 0),
    '#8FA3AE',
  );
  return merge(parts);
}

const NEAR = 45; // metres
const MOVED = 6;

/**
 * Parked bikes close by, drawn round; the plain ones far off stay as they are. Which are
 * close is worked out again only when the visitor has moved a few metres.
 */
export class NearBikes {
  readonly mesh: THREE.InstancedMesh;
  private readonly at: THREE.Matrix4[] = [];
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);
  private hidden: number[] = [];

  constructor(
    private readonly plain: THREE.InstancedMesh,
    count = 40,
  ) {
    for (let i = 0; i < plain.count; i++) {
      const m = new THREE.Matrix4();
      plain.getMatrixAt(i, m);
      this.at.push(m);
    }
    this.mesh = new THREE.InstancedMesh(streetBikeGeometry(), streetBikeMaterial(), count);
    this.mesh.name = 'motorbikes close by';
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color());
  }

  update(eye: THREE.Vector3) {
    if (this.eye.distanceToSquared(eye) < MOVED * MOVED) return;
    this.eye.copy(eye);
    const { plain, mesh, at } = this;
    const found: [number, number][] = [];
    if (eye.y < NEAR)
      at.forEach((m, i) => {
        const d = Math.hypot(m.elements[12] - eye.x, m.elements[14] - eye.z);
        if (d < NEAR) found.push([d, i]);
      });
    if (!found.length && !this.hidden.length) return;
    for (const i of this.hidden) plain.setMatrixAt(i, at[i]!);
    found.sort((a, b) => a[0] - b[0]).splice(mesh.instanceMatrix.count);
    this.hidden = found.map(([, i]) => i);
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    const c = new THREE.Color();
    this.hidden.forEach((i, k) => {
      mesh.setMatrixAt(k, at[i]!);
      if (plain.instanceColor) plain.getColorAt(i, c);
      mesh.setColorAt(k, c);
      plain.setMatrixAt(i, none);
    });
    mesh.count = found.length;
    mesh.instanceMatrix.needsUpdate = plain.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}

/** Lacquer and metal, near enough, for all their parts at once. */
export const streetBikeMaterial = () =>
  new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
