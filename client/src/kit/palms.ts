import * as THREE from 'three';
import { mulberry32 } from './random';

/**
 * The betel-nut and coconut palms and the banana clumps of the gardens of the eastern Terai:
 * a slim trunk with feather leaves, or broad torn leaves straight from the ground.
 */

let leaf: THREE.Texture | null = null;
/** Left half: a feather leaf; right half: a banana leaf; the strip on top is solid. */
function leafTexture() {
  if (leaf || typeof document === 'undefined') return leaf;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  const rand = mulberry32(44);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 128, 10);
  for (let y = 18; y < 250; y += 5)
    for (const s of [-1, 1]) {
      const reach = 28 * Math.sin(Math.PI * Math.min(1, 0.16 + ((250 - y) / 232) * 0.86)) + 3;
      const tone = 170 + rand() * 80;
      g.strokeStyle = `rgb(${tone * 0.95},${tone},${tone * 0.8})`;
      g.lineWidth = 3.4;
      g.beginPath();
      g.moveTo(32, y);
      g.lineTo(32 + s * reach, y - 9 - rand() * 5);
      g.stroke();
    }
  g.fillStyle = '#e9e6c0';
  g.fillRect(30, 14, 4, 240);
  g.fillStyle = '#dfe8c8';
  g.beginPath();
  g.ellipse(96, 134, 27, 118, 0, 0, Math.PI * 2);
  g.fill();
  g.globalCompositeOperation = 'destination-out';
  g.lineWidth = 2.5;
  for (let k = 0; k < 15; k++) {
    const y = 40 + rand() * 190;
    const s = rand() < 0.5 ? -1 : 1;
    g.beginPath();
    g.moveTo(96 + s * (5 + rand() * 9), y);
    g.lineTo(96 + s * 30, y - 5);
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#fbf9de';
  g.fillRect(94, 14, 4, 240);
  leaf = new THREE.CanvasTexture(c);
  leaf.colorSpace = THREE.SRGBColorSpace;
  leaf.anisotropy = 4;
  return leaf;
}

class Shape {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  private readonly c = new THREE.Color();

  tri(p: THREE.Vector3[], uv: number[][], colour: string, n: THREE.Vector3) {
    this.c.set(colour);
    p.forEach((v, i) => {
      this.pos.push(v.x, v.y, v.z);
      this.nrm.push(n.x, n.y, n.z);
      this.uv.push(...uv[i]!);
      this.col.push(this.c.r, this.c.g, this.c.b);
    });
  }

  /** A leaf that rises at `lift` and then hangs, `long` metres, from (0, y, 0). */
  leaf(
    y: number,
    turn: number,
    lift: number,
    long: number,
    wide: number,
    u: number,
    colour: string,
    steps = 4,
  ) {
    const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
    const rows: THREE.Vector3[][] = [];
    let [out, up, a] = [0.05, y, lift];
    for (let k = 0; k <= steps; k++) {
      const half = (wide / 2) * (k === 0 ? 0.55 : k === steps ? 0.6 : 1);
      rows.push(
        [-1, 1].map((s) => new THREE.Vector3(dx * out - dz * half * s, up - half * 0.25, dz * out + dx * half * s)), // prettier-ignore
      );
      out += (Math.cos(a) * long) / steps;
      up += (Math.sin(a) * long) / steps;
      a -= (0.62 + lift * 0.42) * (0.7 + k * 0.2) * (4 / steps);
    }
    const n = new THREE.Vector3(dx * 0.35, 0.9, dz * 0.35).normalize();
    for (let k = 0; k < steps; k++) {
      const [v0, v1] = [0.02 + (k / steps) * 0.9, 0.02 + ((k + 1) / steps) * 0.9];
      const [a0, b0] = rows[k]!;
      const [a1, b1] = rows[k + 1]!;
      this.tri([a0!, b0!, b1!], [[u, v0], [u + 0.5, v0], [u + 0.5, v1]], colour, n); // prettier-ignore
      this.tri(
        [a0!, b1!, a1!],
        [
          [u, v0],
          [u + 0.5, v1],
          [u, v1],
        ],
        colour,
        n,
      );
    }
  }

  trunk(high: number, r0: number, r1: number, colour: string, sides = 5, x = 0, z = 0) {
    const at = (k: number, y: number, r: number) =>
      new THREE.Vector3(
        x + Math.cos((k / sides) * 6.2832) * r,
        y,
        z + Math.sin((k / sides) * 6.2832) * r,
      );
    const uv = [[0.1, 0.99], [0.1, 0.99], [0.1, 0.99]]; // prettier-ignore
    for (let k = 0; k < sides; k++) {
      const n = at(k + 0.5, 0, 1).sub(new THREE.Vector3(x, 0, z));
      this.tri([at(k, 0, r0), at(k, high, r1), at(k + 1, high, r1)], uv, colour, n);
      this.tri([at(k, 0, r0), at(k + 1, high, r1), at(k + 1, 0, r0)], uv, colour, n);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

/** Ten metres tall; its instances are stretched to their own height. `plain` from afar. */
export function palmGeometry(plain = false) {
  const s = new Shape();
  if (plain) {
    s.trunk(9.8, 0.16, 0.12, '#8B8A6C', 3);
    for (let k = 0; k < 6; k++)
      s.leaf(9.7, k * 2.4, k < 3 ? 0.95 : 0.4, 2.5, 1.35, 0, '#5F8238', 2);
    return s.build();
  }
  s.trunk(8.9, 0.13, 0.085, '#8F8877');
  s.trunk(1.1, 0.1, 0.07, '#7C9A4E'); // the green neck under the leaves
  for (let i = s.pos.length - 30 * 3 + 1; i < s.pos.length; i += 3) s.pos[i]! += 8.7;
  for (let k = 0; k < 10; k++)
    s.leaf(9.7, k * 2.4, k < 4 ? 1.05 : k < 7 ? 0.62 : 0.15, 2.5, 0.95, 0, k < 7 ? '#5F8238' : '#7A8A3E'); // prettier-ignore
  return s.build();
}

/** A clump of three stems, about three metres. */
export function bananaGeometry() {
  const s = new Shape();
  for (const [x, z, k] of [
    [0, 0, 1],
    [0.55, 0.3, 0.76],
    [-0.35, 0.5, 0.6],
  ] as const) {
    const from = s.pos.length;
    s.trunk(1.7 * k, 0.13, 0.09, '#8E9A5C', 5);
    for (let i = 0; i < 7; i++)
      s.leaf(1.65 * k, i * 2.4 + x * 5, i < 3 ? 1.25 : 0.8, 2.1 * k, 0.6 * k, 0.5, i < 5 ? '#6FA03C' : '#93A548'); // prettier-ignore
    for (let i = from; i < s.pos.length; i += 3) {
      s.pos[i]! += x;
      s.pos[i + 2]! += z;
    }
  }
  return s.build();
}

export function palmMaterial() {
  return new THREE.MeshLambertMaterial({
    map: leafTexture(),
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
}
