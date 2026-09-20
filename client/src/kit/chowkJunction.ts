import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { APPROACHES, type Approach, signalState } from '../sim/signals';
import type { CollisionWorld } from '../world/collision';
import type { ChowkSurveyDoc } from './chowkSurvey';
import surveyJson from '../../../survey/chowk-photo-survey.json';

/**
 * Proposed in-game layout for Itahari Chowk as a signalised four-way junction: one zebra
 * crossing per approach just outside the paved junction, a refuge where the mapped
 * roads show a median or a separate service lane, stop lines across the inbound
 * (left-hand, Nepal drives on the left) lanes, vehicle signal heads facing oncoming
 * traffic, and pedestrian heads at both ends of every crossing. Only the west crossing
 * is seen in the captures (west_left_01, west_right_01); the rest is a proposal, not a
 * record of the real junction. Coordinates are world metres from the chowk origin.
 */

type XZ = readonly [number, number];
export interface CrossingSpec {
  approach: Approach;
  /** Whether the zebra crossing itself is observed in the photo survey vs gameplay-only. */
  surveyStatus: 'observed_in_reference' | 'proposed_gameplay_only';
  /** Kerb ends of the crossing's centre line. */
  a: XZ;
  b: XZ;
  /** Width of the zebra band along the road. */
  band: number;
  /** Refuge islands as distances from `a` (metres). */
  refuges: (readonly [number, number])[];
  stop: { from: XZ; to: XZ };
  /** Vehicle heads: pole position and the direction the lenses face (towards drivers). */
  heads: { at: XZ; facing: XZ }[];
  /** Footpath continuing back from an end that does not meet a footway. */
  apron?: { end: 'a' | 'b'; length: number };
}

export const CROSSINGS: CrossingSpec[] = [
  {
    approach: 'north',
    surveyStatus: 'proposed_gameplay_only',
    a: [-11.7, -40],
    b: [21.7, -40],
    band: 4,
    refuges: [[14.3, 16.9]],
    stop: { from: [5.4, -43.4], to: [20.1, -43.4] },
    heads: [
      { at: [21.3, -43.8], facing: [0, -1] },
      { at: [3.9, -43.6], facing: [0, -1] },
    ],
  },
  {
    approach: 'east',
    surveyStatus: 'proposed_gameplay_only',
    a: [52.9, 15.9],
    b: [46.8, 42.1],
    band: 4,
    refuges: [[20.8, 22.8]],
    stop: { from: [53.6, 27.55], to: [50.1, 42.45] },
    heads: [
      { at: [51.5, 37.95], facing: [0.974, 0.228] },
      { at: [50.4, 43.5], facing: [0.974, 0.228] },
    ],
    apron: { end: 'a', length: 9 },
  },
  {
    approach: 'south',
    surveyStatus: 'proposed_gameplay_only',
    a: [-7.4, 55],
    b: [7.3, 55],
    band: 4,
    refuges: [],
    stop: { from: [-6.9, 58.4], to: [0.2, 58.4] },
    heads: [
      { at: [-8.0, 58.9], facing: [0, 1] },
      { at: [8.7, 58.9], facing: [0, 1] },
    ],
  },
  {
    approach: 'west',
    surveyStatus: 'observed_in_reference',
    a: [-38.5, 15.5],
    b: [-38.5, -17.5],
    band: 4,
    refuges: [],
    stop: { from: [-42.0, -17.2], to: [-42.0, -2.5] },
    heads: [
      { at: [-42.5, -18.5], facing: [-1, 0] },
      { at: [-42.5, 7.6], facing: [-1, 0] },
    ],
  },
];

const PAINT_Y = 0.075;
const REFUGE_Y = 0.15;
const v = (x: number, z: number) => new THREE.Vector2(x, z);

function crossingFrame(c: CrossingSpec) {
  const a = v(...c.a),
    b = v(...c.b);
  const u = b.clone().sub(a);
  const length = u.length();
  u.normalize();
  const r = v(u.y, -u.x); // along the road
  const at = (s: number, t: number) => a.clone().addScaledVector(u, s).addScaledVector(r, t);
  return { a, b, u, r, length, at };
}

/** Kerb points where a footway should drop to road level for a crossing. */
export function crossingEnds() {
  return CROSSINGS.flatMap((c) => [
    { at: v(...c.a), band: c.band },
    { at: v(...c.b), band: c.band },
  ]);
}

class Parts {
  readonly list: THREE.BufferGeometry[] = [];
  add(geo: THREE.BufferGeometry, colour: string) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    const c = new THREE.Color(colour);
    const rgb = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < rgb.length; i += 3) c.toArray(rgb, i);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.list.push(g);
  }
  /** Flat quad on the ground from four (x, z) corners. */
  quad(p: THREE.Vector2[], y: number, colour: string) {
    const g = new THREE.BufferGeometry();
    const [a, b, c, d] = p as [THREE.Vector2, THREE.Vector2, THREE.Vector2, THREE.Vector2];
    // Wind both triangles to face up whatever order the corners come in.
    const up = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0;
    const order = up ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((q) => [q.x, y, q.y]), 3));
    g.computeVertexNormals();
    this.add(g, colour);
  }
  /** Box standing on the ground at (x, z), rotated to `angle` about y. */
  box(x: number, z: number, y: number, w: number, h: number, d: number, angle: number, colour: string) {
    const g = new THREE.BoxGeometry(w, h, d).rotateY(angle).translate(x, y + h / 2, z);
    this.add(g, colour);
  }
  mesh(material: THREE.Material, name: string, shadows = true) {
    const m = new THREE.Mesh(mergeGeometries(this.list), material);
    this.list.forEach((g) => g.dispose());
    m.name = name;
    m.castShadow = shadows;
    m.receiveShadow = true;
    return m;
  }
}

function figureTexture(walking: boolean, colour: string): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = g.strokeStyle = colour;
  g.lineCap = 'round';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(32, 12, 6.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  if (walking) {
    g.moveTo(31, 22); // body leaning into a stride
    g.lineTo(28, 40);
    g.moveTo(28, 40);
    g.lineTo(18, 57);
    g.moveTo(28, 40);
    g.lineTo(40, 56);
    g.moveTo(30, 26);
    g.lineTo(19, 36);
    g.moveTo(30, 26);
    g.lineTo(42, 34);
  } else {
    g.moveTo(32, 22); // standing still, arms by the sides
    g.lineTo(32, 42);
    g.moveTo(32, 42);
    g.lineTo(26, 58);
    g.moveTo(32, 42);
    g.lineTo(38, 58);
    g.moveTo(32, 24);
    g.lineTo(23, 40);
    g.moveTo(32, 24);
    g.lineTo(41, 40);
  }
  g.stroke();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Lamp = 'red' | 'amber' | 'green';
const LIT: Record<Lamp, string> = { red: '#ff3a2c', amber: '#ffb11a', green: '#36ff8f' };
const DIM: Record<Lamp, string> = { red: '#3a1411', amber: '#3a2a0c', green: '#0e3420' };

export function buildJunction(
  collider: CollisionWorld | null,
  survey: ChowkSurveyDoc = surveyJson as unknown as ChowkSurveyDoc,
) {
  const group = new THREE.Group();
  group.name = 'chowk-junction';

  const verifiedGroup = new THREE.Group();
  verifiedGroup.name = 'photo-verified-crossings';
  verifiedGroup.userData.surveyStatus = 'observed_in_reference';

  const gameplayGroup = new THREE.Group();
  gameplayGroup.name = 'proposed-gameplay-crossings-and-signals';
  gameplayGroup.userData.surveyStatus = 'proposed_gameplay_only';

  group.add(verifiedGroup, gameplayGroup);

  const verifiedPaint = new Parts(),
    gameplayPaint = new Parts(),
    kerbs = new Parts(),
    hardware = new Parts();
  const lamps = Object.fromEntries(
    APPROACHES.map((a) => [
      a,
      Object.fromEntries(
        (['red', 'amber', 'green'] as const).map((l) => [l, new THREE.MeshBasicMaterial({ color: DIM[l] })]),
      ),
    ]),
  ) as Record<Approach, Record<Lamp, THREE.MeshBasicMaterial>>;
  const pedStop = new THREE.MeshBasicMaterial({ map: figureTexture(false, '#ff3a2c'), color: '#ffffff' });
  const pedWalk = new THREE.MeshBasicMaterial({ map: figureTexture(true, '#3dff96'), color: '#333333' });
  const lensGeo = new THREE.CircleGeometry(0.105, 18);
  const pedGeo = new THREE.PlaneGeometry(0.24, 0.24);

  const pole = (x: number, z: number, h: number) => {
    const g = new THREE.CylinderGeometry(0.065, 0.075, h, 10).translate(x, h / 2, z);
    hardware.add(g, '#2f3133');
    for (let y = 0.15; y < 1.4; y += 0.5)
      hardware.add(new THREE.CylinderGeometry(0.078, 0.078, 0.25, 10).translate(x, y, z), '#e2b52a');
    collider?.addCircle(x, z, 0.12, 0, h, 8);
  };

  /** Three-aspect head on a pole, lenses facing `facing`. */
  const vehicleHead = (approach: Approach, x: number, z: number, facing: THREE.Vector2) => {
    pole(x, z, 3.7);
    const angle = Math.atan2(facing.x, facing.y); // local +z → facing
    const head = new THREE.Group();
    head.position.set(x, 0, z);
    head.rotation.y = angle;
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 1.0, 0.26),
      new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.6 }),
    );
    housing.position.set(0, 3.05, 0.2);
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 1.22, 0.03),
      new THREE.MeshStandardMaterial({ color: '#111213' }),
    );
    plate.position.set(0, 3.05, 0.06);
    head.add(housing, plate);
    (['red', 'amber', 'green'] as const).forEach((l, i) => {
      const lens = new THREE.Mesh(lensGeo, lamps[approach][l]);
      lens.position.set(0, 3.37 - i * 0.32, 0.335);
      const hood = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.03, 0.16),
        new THREE.MeshStandardMaterial({ color: '#141516' }),
      );
      hood.position.set(0, 3.5 - i * 0.32, 0.41);
      head.add(lens, hood);
    });
    housing.castShadow = plate.castShadow = true;
    gameplayGroup.add(head);
  };

  /** Pedestrian head: red standing figure above a green walking one. */
  const pedHead = (x: number, z: number, facing: THREE.Vector2, withPole = true) => {
    if (withPole) pole(x, z, 2.9);
    const head = new THREE.Group();
    head.position.set(x, 0, z);
    head.rotation.y = Math.atan2(facing.x, facing.y);
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.62, 0.2),
      new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.6 }),
    );
    housing.position.set(0, 2.45, 0.16);
    housing.castShadow = true;
    const stop = new THREE.Mesh(pedGeo, pedStop);
    stop.position.set(0, 2.6, 0.265);
    const walk = new THREE.Mesh(pedGeo, pedWalk);
    walk.position.set(0, 2.3, 0.265);
    head.add(housing, stop, walk);
    gameplayGroup.add(head);
  };

  const westVerified =
    survey.roads.west.crossing_status === 'observed_in_reference' &&
    survey.roads.west.features.some((f) => f.id === 'west_zebra_crossing' && f.status === 'observed');

  for (const c of CROSSINGS) {
    const { u, r, length, at } = crossingFrame(c);
    const half = c.band / 2;
    const inRefuge = (s: number) => c.refuges.some(([s0, s1]) => s > s0 - 0.3 && s < s1 + 0.3);
    const isVerifiedZebra = c.surveyStatus === 'observed_in_reference' && westVerified;
    const zebraTarget = isVerifiedZebra ? verifiedPaint : gameplayPaint;
    // Zebra: bars parallel to the traffic, 0.5 m wide on 1 m centres.
    for (let s = 0.7; s < length - 0.6; s += 1.0) {
      if (inRefuge(s) || inRefuge(s + 0.5)) continue;
      zebraTarget.quad([at(s, -half), at(s + 0.5, -half), at(s + 0.5, half), at(s, half)], PAINT_Y, '#ebe9e1');
    }
    // Stop line across the inbound lanes, set back from the crossing (gameplay-only signalisation).
    const f = v(...c.stop.from),
      t = v(...c.stop.to);
    const along = t.clone().sub(f).normalize();
    const n = v(-along.y, along.x).multiplyScalar(0.2);
    gameplayPaint.quad([f.clone().sub(n), t.clone().sub(n), t.clone().add(n), f.clone().add(n)], PAINT_Y, '#ebe9e1');

    // Refuge islands: raised kerbed halves either side of a cut-through at road level.
    for (const [s0, s1] of c.refuges) {
      for (const side of [-1, 1]) {
        const t0 = side * half,
          t1 = side * (half + 2.6);
        const corners = [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)];
        const centre = at((s0 + s1) / 2, (t0 + t1) / 2);
        kerbs.box(centre.x, centre.y, 0, s1 - s0, REFUGE_Y, Math.abs(t1 - t0), -Math.atan2(u.y, u.x), '#cfcabd');
        kerbs.quad(corners, REFUGE_Y + 0.012, '#6f8f45');
        collider?.addFloor(corners.flatMap((p) => [p.x, p.y]), REFUGE_Y);
        // Bollards either side of the cut-through.
        for (const s of [s0 + 0.25, s1 - 0.25]) {
          const b = at(s, side * (half + 0.25));
          hardware.box(b.x, b.y, REFUGE_Y, 0.14, 0.85, 0.14, 0, '#e8e4da');
          hardware.box(b.x, b.y, REFUGE_Y + 0.55, 0.15, 0.12, 0.15, 0, '#2b2b2b');
          collider?.addCircle(b.x, b.y, 0.1, 0, 1, 6);
        }
      }
      // Refuge pedestrian heads, back to back, beside the cut-through.
      const p = at((s0 + s1) / 2, half + 0.45);
      pole(p.x, p.y, 2.9);
      pedHead(p.x, p.y, u.clone(), false);
      pedHead(p.x, p.y, u.clone().negate(), false);
    }

    // Tactile paving at both kerbs; an apron where no footway meets the crossing.
    for (const [s, dir] of [
      [0, -1],
      [length, 1],
    ] as const) {
      const mid = at(s + dir * 0.3, 0);
      kerbs.box(mid.x, mid.y, 0, 0.6, 0.13, c.band + 0.6, -Math.atan2(u.y, u.x), '#d8b43c');
      const p = at(s + dir * 0.4, -(half + 0.5));
      pedHead(p.x, p.y, dir < 0 ? u.clone() : u.clone().negate());
    }
    if (c.apron) {
      const s = c.apron.end === 'a' ? 0 : length,
        dir = c.apron.end === 'a' ? -1 : 1;
      const path = [at(s + dir * 0.6, -1.4), at(s + dir * 0.6, 1.4), at(s + dir * c.apron.length, 1.4), at(s + dir * c.apron.length, -1.4)];
      kerbs.quad(path, 0.06, '#b2a99c');
      collider?.addFloor(path.flatMap((p) => [p.x, p.y]), 0.06);
    }

    for (const h of c.heads) vehicleHead(c.approach, h.at[0], h.at[1], v(...h.facing).normalize());
    void r;
  }

  const paintMaterial = new THREE.MeshLambertMaterial({
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -8,
  });
  if (verifiedPaint.list.length) {
    verifiedGroup.add(verifiedPaint.mesh(paintMaterial, 'verified zebra paint', false));
  }
  if (gameplayPaint.list.length) {
    gameplayGroup.add(gameplayPaint.mesh(paintMaterial, 'gameplay crossing paint', false));
  }
  gameplayGroup.add(
    kerbs.mesh(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetUnits: -6 }),
      'refuges and kerbs',
    ),
  );
  gameplayGroup.add(
    hardware.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 'signal poles'),
  );

  let lastKey = '';
  const update = (seconds: number) => {
    const s = signalState(seconds);
    const blinkOn = seconds % 1 < 0.55;
    const walkLit = s.walk === 'walk' || (s.walk === 'clear' && blinkOn);
    const key = APPROACHES.map((a) => s.vehicle[a]).join() + s.walk + walkLit;
    if (key === lastKey) return s;
    lastKey = key;
    for (const a of APPROACHES)
      for (const l of ['red', 'amber', 'green'] as const)
        lamps[a][l].color.set(s.vehicle[a] === l ? LIT[l] : DIM[l]);
    pedStop.color.set(s.walk === 'stop' ? '#ffffff' : '#2a2a2a');
    pedWalk.color.set(walkLit ? '#ffffff' : '#2a2a2a');
    return s;
  };
  update(0);
  return { group, update };
}
