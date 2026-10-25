import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEXTURED_CODE, type FacadeAtlas } from '../kit/facadeAtlas';
import { ARCHETYPE_CODE, createFacadeMaterial } from '../kit/facadeMaterial';
import { paintFor } from '../kit/palette';
import type { BuildingRecord, Ring } from './phase0';

/**
 * Buildings: each footprint extruded to its height and merged into one mesh (one draw
 * call). Per-vertex colour carries the paint (walls) and concrete (roofs); per-vertex
 * facade data drives the procedural windows, slabs and shutters (kit/facadeMaterial.ts).
 */

const FLOOR_HEIGHT = 3.0;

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

const PYRAMID_RISE = 2.5; // metres from eaves to apex
const PYRAMID_OVERHANG = 1.15; // eaves stick out 15% past the walls

/**
 * Hipped roof rising to a point over the footprint's outer ring (for pavilions and
 * shrines). The ring is counter-clockwise in (east, north), so faces point out and up.
 */
export function pyramidRoof(
  outer: Ring,
  eaves: number,
  colour: THREE.Color,
  facade: [number, number, number, number] = [0, FLOOR_HEIGHT, ARCHETYPE_CODE.plain, 0],
) {
  const n = outer.length / 2;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += outer[i * 2]! / n;
    cz += outer[i * 2 + 1]! / n;
  }
  const pos: number[] = [];
  const at = (i: number) => {
    const x = outer[(i % n) * 2]!;
    const z = outer[(i % n) * 2 + 1]!;
    return [cx + (x - cx) * PYRAMID_OVERHANG, eaves, cz + (z - cz) * PYRAMID_OVERHANG];
  };
  for (let i = 0; i < n; i++) pos.push(...at(i), ...at(i + 1), cx, eaves + PYRAMID_RISE, cz);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const colours = new Float32Array(pos.length);
  for (let i = 0; i < colours.length; i += 3) colour.toArray(colours, i);
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  setFacadeAttributes(geo, facade, null);
  return geo;
}

/** Facade attributes (see kit/facadeMaterial.ts); `u` is metres along each wall. */
function setFacadeAttributes(
  geo: THREE.BufferGeometry,
  facade: [number, number, number, number],
  u: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null,
) {
  const n = geo.getAttribute('position').count;
  const f = new Float32Array(n * 4);
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    f.set(facade, i * 4);
    w[i] = u ? u.getX(i) : 0;
  }
  geo.setAttribute('aFacade', new THREE.BufferAttribute(f, 4));
  geo.setAttribute('aWallU', new THREE.BufferAttribute(w, 1));
}

export function buildingGeometry(
  b: BuildingRecord,
  texturedIndex?: number,
): THREE.BufferGeometry[] {
  const paint = paintFor(b.seed);
  wallColour.set(b.paint ?? paint.wall);
  roofColour.set(paint.roof);
  if (b.roof === 'pyramid') roofColour.copy(wallColour).multiplyScalar(0.92);
  const kind =
    texturedIndex !== undefined
      ? TEXTURED_CODE + texturedIndex
      : (ARCHETYPE_CODE[b.a ?? 'house'] ?? ARCHETYPE_CODE.house);
  const facade: [number, number, number, number] = [
    b.h,
    FLOOR_HEIGHT,
    kind,
    (b.seed % 1000) / 1000,
  ];
  const out: THREE.BufferGeometry[] = [];
  for (const rings of b.polys) {
    const geo = new THREE.ExtrudeGeometry(footprintShape(rings), {
      depth: b.h,
      bevelEnabled: false,
    });
    geo.rotateX(-Math.PI / 2); // shape (x, north) → world (x, -z); extrusion → +y
    // Side-wall UVs from ExtrudeGeometry run along the wall in metres: keep u, drop uv.
    setFacadeAttributes(geo, facade, geo.getAttribute('uv'));
    geo.deleteAttribute('uv');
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
    if (b.roof === 'pyramid') out.push(pyramidRoof(rings[0]!, b.h, roofColour));
  }
  return out;
}

export function buildBuildingsMesh(
  buildings: BuildingRecord[],
  atlas?: FacadeAtlas | null,
  material = createFacadeMaterial(atlas),
): THREE.Mesh {
  const parts = buildings.flatMap((b) => buildingGeometry(b, atlas?.index.get(b.id)));
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('could not merge building geometry');
  merged.computeBoundingSphere();

  const mesh = new THREE.Mesh(merged, material);
  mesh.name = 'buildings';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Merge nearby buildings so the renderer can skip whole blocks outside the view. */
export function buildBuildingBlocks(buildings: BuildingRecord[], atlas?: FacadeAtlas | null) {
  const blockSize = 100;
  const blocks = new Map<string, BuildingRecord[]>();
  for (const building of buildings) {
    const ring = building.polys[0]?.[0];
    if (!ring?.length) continue;
    const key = `${Math.floor(ring[0]! / blockSize)},${Math.floor(ring[1]! / blockSize)}`;
    const block = blocks.get(key);
    if (block) block.push(building);
    else blocks.set(key, [building]);
  }
  const material = createFacadeMaterial(atlas);
  return Array.from(blocks.values(), (block) => {
    const mesh = buildBuildingsMesh(block, atlas, material);
    mesh.geometry.computeBoundingBox();
    return mesh;
  });
}
