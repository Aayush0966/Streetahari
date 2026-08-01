import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintFor } from '../kit/palette';
import type { BuildingRecord, Ring } from './phase0';

/**
 * Phase 0 buildings: plain extrusions of each footprint to its height, merged into
 * a single mesh (one draw call) with per-vertex colour — paint on the walls, grey
 * concrete on the flat roofs. The building kit (plan §8) replaces this in Phase 1.
 */

function ringToPoints(ring: Ring): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  // Shape space is (east, north); world z is -north.
  for (let i = 0; i < ring.length; i += 2) pts.push(new THREE.Vector2(ring[i]!, -ring[i + 1]!));
  return pts;
}

export function footprintShape([outer, ...holes]: Ring[]): THREE.Shape {
  const shape = new THREE.Shape(ringToPoints(outer!));
  for (const hole of holes) shape.holes.push(new THREE.Path(ringToPoints(hole)));
  return shape;
}

const wallColour = new THREE.Color();
const roofColour = new THREE.Color();

export function buildingGeometry(b: BuildingRecord): THREE.BufferGeometry[] {
  const paint = paintFor(b.seed);
  wallColour.set(paint.wall);
  roofColour.set(paint.roof);
  const out: THREE.BufferGeometry[] = [];
  for (const rings of b.polys) {
    const geo = new THREE.ExtrudeGeometry(footprintShape(rings), {
      depth: b.h,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2); // shape (x, north) → world (x, -z); extrusion → +y
    geo.deleteAttribute('uv'); // untextured for now; keeps the merged mesh small
    const normals = geo.getAttribute('normal');
    const colours = new Float32Array(normals.count * 3);
    for (let i = 0; i < normals.count; i++) {
      const c = normals.getY(i) > 0.5 ? roofColour : wallColour;
      colours[i * 3] = c.r;
      colours[i * 3 + 1] = c.g;
      colours[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    out.push(geo);
  }
  return out;
}

export function buildBuildingsMesh(buildings: BuildingRecord[]): THREE.Mesh {
  const parts = buildings.flatMap(buildingGeometry);
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('could not merge building geometry');
  merged.computeBoundingSphere();

  const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = 'buildings';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
