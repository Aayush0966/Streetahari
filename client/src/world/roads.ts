import * as THREE from 'three';
import type { RoadRecord } from './phase0';

export type RoadSection = readonly [readonly [number, number], readonly [number, number]];

/**
 * Phase 0 roads: flat ribbons along each centre line, with round joints so bends
 * and junctions have no gaps. One merged mesh, coloured by road class. Proper
 * lanes, markings and footpaths come in Phase 1.
 */

// Dusty, sun-bleached asphalt as in the chowk photos; earth tones for tracks and paths.
const STYLE: Record<string, { colour: string; rank: number }> = {
  trunk: { colour: '#77746D', rank: 6 },
  primary: { colour: '#7A766F', rank: 5 },
  secondary: { colour: '#7E7A72', rank: 4 },
  tertiary: { colour: '#817C74', rank: 4 },
  residential: { colour: '#8A847A', rank: 3 },
  unclassified: { colour: '#8C867B', rank: 3 },
  living_street: { colour: '#8C867B', rank: 3 },
  service: { colour: '#918A7E', rank: 2 },
  pedestrian: { colour: '#9A9284', rank: 2 },
  track: { colour: '#A08C6C', rank: 1 },
  path: { colour: '#A6926F', rank: 1 },
  footway: { colour: '#A6926F', rank: 1 },
};
const DEFAULT_STYLE = { colour: '#8C867B', rank: 2 };
const JOINT_SEGMENTS = 10;

class Builder {
  positions: number[] = [];
  colours: number[] = [];
  private c = new THREE.Color();

  setColour(hex: string) {
    this.c.set(hex);
  }

  vertex(x: number, y: number, z: number) {
    this.positions.push(x, y, z);
    this.colours.push(this.c.r, this.c.g, this.c.b);
  }

  /** Quad from a→b, `half` metres either side, facing up. */
  segment(ax: number, az: number, bx: number, bz: number, half: number, y: number) {
    const dx = bx - ax;
    const dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;
    // Two triangles, counter-clockwise seen from above (+y).
    this.vertex(ax - nx, y, az - nz);
    this.vertex(ax + nx, y, az + nz);
    this.vertex(bx + nx, y, bz + nz);
    this.vertex(ax - nx, y, az - nz);
    this.vertex(bx + nx, y, bz + nz);
    this.vertex(bx - nx, y, bz - nz);
  }

  disc(x: number, z: number, r: number, y: number) {
    for (let i = 0; i < JOINT_SEGMENTS; i++) {
      const a0 = (i / JOINT_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / JOINT_SEGMENTS) * Math.PI * 2;
      // Counter-clockwise seen from above: angles run east → north (−z).
      this.vertex(x, y, z);
      this.vertex(x + Math.cos(a0) * r, y, z - Math.sin(a0) * r);
      this.vertex(x + Math.cos(a1) * r, y, z - Math.sin(a1) * r);
    }
  }
}

export function buildRoadsMesh(roads: RoadRecord[]): THREE.Mesh {
  const b = new Builder();
  // Draw minor roads first and lift major ones slightly so junctions don't z-fight.
  const sorted = [...roads].sort(
    (r1, r2) => (STYLE[r1.cls] ?? DEFAULT_STYLE).rank - (STYLE[r2.cls] ?? DEFAULT_STYLE).rank,
  );
  for (const road of sorted) {
    const style = STYLE[road.cls] ?? DEFAULT_STYLE;
    const y = 0.02 + style.rank * 0.005; // tiny lift: major roads win at junctions
    const half = road.w / 2;
    b.setColour(style.colour);
    const p = road.pts;
    for (let i = 0; i + 3 < p.length; i += 2) {
      b.segment(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, half, y);
    }
    for (let i = 0; i + 1 < p.length; i += 2) b.disc(p[i]!, p[i + 1]!, half, y);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colours, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    // Drawn over the ground layers (see World.buildEnvironment).
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'roads';
  mesh.receiveShadow = true;
  return mesh;
}

/** Paved surfaces between photographed road edges, over the mapped routing mesh. */
export function buildSurveyCarriageways(
  corridors: Readonly<Record<string, readonly RoadSection[]>>,
): THREE.Mesh | null {
  const positions: number[] = [];
  const colors: number[] = [];
  const asphalt = new THREE.Color(STYLE.trunk!.colour);
  const shoulder = new THREE.Color('#958771');
  const patchDark = new THREE.Color('#696660');
  const fractions = [0, 0.04, 0.12, 0.38, 0.62, 0.88, 0.96, 1];
  const dust = [0.76, 0.42, 0.14, 0.03, 0.03, 0.14, 0.42, 0.76];
  const tint = new THREE.Color();
  for (const [name, slices] of Object.entries(corridors)) {
    // The corner extension meets the existing carriageways and stops at the footways.
    const cornerTurn = name === 'southeastTurn';
    const y = cornerTurn ? 0.055 : 0.06;
    const last = slices.length - 1;
    const vertex = (index: number, column: number) => {
      const [a, b] = slices[index]!;
      const u = fractions[column]!;
      const blend = Math.min(1, index, last - index);
      const rough = Math.sin(index * 2.1 + column * 1.7) * 0.035;
      tint.copy(asphalt).lerp(rough > 0.015 ? patchDark : asphalt, Math.max(0, rough * 1.4));
      if (!cornerTurn) {
        tint.lerp(shoulder, THREE.MathUtils.clamp(blend * dust[column]! + (column < 2 || column > 5 ? rough : 0), 0, 1));
      }
      positions.push(THREE.MathUtils.lerp(a[0], b[0], u), y, THREE.MathUtils.lerp(a[1], b[1], u));
      colors.push(tint.r, tint.g, tint.b);
    };
    for (let i = 1; i < slices.length; i++) {
      for (let j = 1; j < fractions.length; j++) {
        vertex(i - 1, j - 1);
        vertex(i, j - 1);
        vertex(i, j);
        vertex(i - 1, j - 1);
        vertex(i, j);
        vertex(i - 1, j);
      }
    }
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  mesh.name = 'Gol Chowk carriageways and service aprons';
  mesh.receiveShadow = true;
  return mesh;
}
