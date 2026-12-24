import * as THREE from 'three';
import { LEFT_LANES } from '../sim/routes';

/**
 * The left-turn lanes on the ground: a strip of asphalt from where each one leaves the
 * highway to where it joins the next, a painted edge, arrows every few metres, and a blue
 * board at the mouth telling drivers to use it. The vehicles follow the same lines
 * (LEFT_LANES in sim/routes.ts).
 */

const HALF = 2.05;
const SURFACE_Y = 0.063;
const PAINT_Y = 0.07;

type Station = { x: number; z: number; dx: number; dz: number };

function stations(via: readonly (readonly [number, number])[], step = 1): Station[] {
  const curve = new THREE.CatmullRomCurve3(
    via.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  const n = Math.ceil(curve.getLength() / step);
  curve.arcLengthDivisions = n * 4;
  curve.updateArcLengths();
  return Array.from({ length: n + 1 }, (_, i) => {
    const p = curve.getPointAt(i / n);
    const t = curve.getTangentAt(i / n);
    const len = Math.hypot(t.x, t.z) || 1;
    return { x: p.x, z: p.z, dx: t.x / len, dz: t.z / len };
  });
}

class Flat {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();

  tri(points: readonly (readonly [number, number])[], y: number, colour: string) {
    const [a, b, c] = points as [[number, number], [number, number], [number, number]];
    const up = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0;
    this.c.set(colour);
    for (const p of up ? [a, b, c] : [a, c, b]) {
      this.pos.push(p[0], y, p[1]);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  quad(p: readonly (readonly [number, number])[], y: number, colour: string) {
    this.tri([p[0]!, p[1]!, p[2]!], y, colour);
    this.tri([p[0]!, p[2]!, p[3]!], y, colour);
  }

  mesh(name: string, units: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(
      g,
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: 0,
        polygonOffsetUnits: units,
      }),
    );
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Point `along` metres ahead of a station and `left` metres to the driver's left. */
const off = (s: Station, along: number, left: number): [number, number] => [
  s.x + s.dx * along + s.dz * left,
  s.z + s.dz * along - s.dx * left,
];

/** Painted arrow that goes ahead, then bends to the left. */
function arrow(paint: Flat, s: Station) {
  const white = '#efece2';
  paint.quad(
    [off(s, -1.5, -0.12), off(s, -1.5, 0.1), off(s, 0.5, 0.1), off(s, 0.5, -0.12)],
    PAINT_Y,
    white,
  );
  paint.quad(
    [off(s, 0.28, 0.1), off(s, 0.5, -0.12), off(s, 0.92, 0.5), off(s, 0.66, 0.62)],
    PAINT_Y,
    white,
  );
  paint.tri([off(s, 0.34, 0.86), off(s, 1.24, 0.28), off(s, 1.1, 1.2)], PAINT_Y, white);
}

function boardTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const paint = () => {
    const g = c.getContext('2d');
    if (!g) return;
    g.fillStyle = '#0f4fa8';
    g.fillRect(0, 0, 512, 384);
    g.strokeStyle = g.fillStyle = '#ffffff';
    g.lineWidth = 9;
    g.strokeRect(14, 14, 484, 356);
    g.lineWidth = 34;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(318, 196);
    g.lineTo(318, 112);
    g.lineTo(212, 112);
    g.stroke();
    g.beginPath();
    g.moveTo(216, 52);
    g.lineTo(216, 172);
    g.lineTo(134, 112);
    g.fill();
    g.textAlign = 'center';
    g.font = "700 74px Mukta, 'Noto Sans Devanagari', sans-serif";
    g.fillText('बायाँ मोड', 256, 276);
    g.font = '700 44px Mukta, sans-serif';
    g.fillText('LEFT TURN LANE', 256, 340);
    t.needsUpdate = true;
  };
  paint();
  // Once the web font is in, letter it again.
  void document.fonts?.load('700 74px Mukta', 'बायाँ').then(paint, () => {});
  return t;
}

export function buildLeftLanes() {
  const group = new THREE.Group();
  group.name = 'left-turn lanes';
  const road = new Flat();
  const paint = new Flat();
  const boards: Station[] = [];
  for (const lane of LEFT_LANES) {
    const line = stations(lane.via);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      // Taper into the highway at either end.
      const wide = (k: number) => HALF * Math.min(1, 0.35 + Math.min(k, line.length - 1 - k) / 14);
      const ha = wide(i - 1);
      const hb = wide(i);
      const tone = ['#77746d', '#7a766f', '#74716a'][Math.floor(i / 9) % 3]!;
      road.quad([off(a, 0, ha), off(a, 0, -ha), off(b, 0, -hb), off(b, 0, hb)], SURFACE_Y, tone);
      if (i > 12 && i < line.length - 12 && i % 5 < 3)
        paint.quad(
          [
            off(a, 0, HALF - 0.05),
            off(a, 0, HALF - 0.17),
            off(b, 0, HALF - 0.17),
            off(b, 0, HALF - 0.05),
          ],
          PAINT_Y,
          '#e3c65a',
        );
    }
    for (let i = 16; i < line.length - 20; i += 24) arrow(paint, line[i]!);
    boards.push(line[10]!);
  }
  const surface = road.mesh('left-turn lane asphalt', -5);
  group.add(surface, paint.mesh('left-turn arrows', -9));

  const posts = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.05, 0.06, 3, 8).translate(0, 1.5, 0),
    new THREE.MeshLambertMaterial({ color: '#8d9195' }),
    boards.length,
  );
  const face = new THREE.MeshLambertMaterial({ map: boardTexture() });
  const back = new THREE.MeshLambertMaterial({ color: '#7d8084' });
  const faces = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.44, 1.08, 0.04).translate(0, 2.62, 0.07),
    [back, back, back, back, face, back],
    boards.length,
  );
  const m = new THREE.Matrix4();
  const spots = boards.map((s, i) => {
    const [x, z] = off(s, 0, HALF + 0.75);
    m.makeRotationY(Math.atan2(-s.dx, -s.dz)).setPosition(x, 0, z); // faces the drivers
    posts.setMatrixAt(i, m);
    faces.setMatrixAt(i, m);
    return { x, z };
  });
  posts.name = 'left-turn board posts';
  faces.name = 'left-turn boards';
  posts.castShadow = faces.castShadow = true;
  group.add(posts, faces);
  return { group, surface, posts: spots };
}
