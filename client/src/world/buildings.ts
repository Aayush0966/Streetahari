import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEXTURED_CODE, type FacadeAtlas } from '../kit/facadeAtlas';
import { ARCHETYPE_CODE, createFacadeMaterial } from '../kit/facadeMaterial';
import { FINISH, planHouse, type HousePlan } from '../kit/housePlan';
import { paintFor } from '../kit/palette';
import type { BuildingRecord, Ring } from './phase0';

/**
 * Buildings: each footprint extruded to its height and merged into one mesh (one draw
 * call). Per-vertex colour carries the paint (walls) and concrete (roofs); per-vertex
 * facade data from its house plan (kit/housePlan.ts) drives the openings, materials and
 * shop interiors the wall shader draws (kit/facadeMaterial.ts).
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
function pyramidRoof(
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
  geo.setAttribute('aWall', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  geo.setAttribute('aLook', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
  geo.setAttribute('aTrim', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
}

const colour = new THREE.Color();

/** Walls and flat roof of one polygon of a planned house. */
function plannedGeometry(b: BuildingRecord, rings: Ring[], plan: HousePlan) {
  const kind = ARCHETYPE_CODE[plan.kind];
  const facade = [plan.h, plan.storey, kind, (b.seed % 1000) / 1000];
  const trim = new THREE.Color(plan.trim).toArray();
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const u: number[] = [];
  const wall: number[] = [];
  const look: number[] = [];
  const own = new Set(rings.flatMap((r) => r.map((_, i) => (i % 2 ? '' : `${r[i]},${r[i + 1]}`))));
  for (const w of plan.walls) {
    if (!own.has(`${w.ax},${w.az}`)) continue;
    const bx = w.ax + w.tx * w.len;
    const bz = w.az + w.tz * w.len;
    colour.set(w.colour);
    const aWall = [w.len, w.bays + 16 * (w.door + 1), w.windows, w.balcony];
    const aLook = [
      FINISH[w.finish] + 8 * plan.window,
      plan.dado ? 1 : 0,
      w.role === 'street' ? 1 : 0,
      0,
    ];
    for (const [end, y] of [
      [0, 0],
      [1, 0],
      [1, plan.h],
      [0, 0],
      [1, plan.h],
      [0, plan.h],
    ] as const) {
      pos.push(end ? bx : w.ax, y, end ? bz : w.az);
      nrm.push(w.nx, 0, w.nz);
      col.push(colour.r, colour.g, colour.b);
      u.push(end * w.len);
      wall.push(...aWall);
      look.push(...aLook);
    }
  }
  const lid = new THREE.ShapeGeometry(footprintShape(rings)).toNonIndexed();
  const flat = lid.getAttribute('position');
  colour.set(b.roof === 'pyramid' ? plan.wall : plan.roof);
  if (b.roof === 'pyramid') colour.multiplyScalar(0.92);
  for (let i = 0; i < flat.count; i++) {
    pos.push(flat.getX(i), plan.h, -flat.getY(i));
    nrm.push(0, 1, 0);
    col.push(colour.r, colour.g, colour.b);
    u.push(0);
    wall.push(0, 0, 0, 0);
    look.push(0, 0, plan.tin ? 2 : 0, 0);
  }
  lid.dispose();
  const n = u.length;
  const geo = new THREE.BufferGeometry();
  const set = (name: string, data: number[] | Float32Array, size: number) =>
    geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  const each = (value: number[]) =>
    Float32Array.from({ length: n * value.length }, (_, i) => value[i % value.length]!);
  set('position', pos, 3);
  set('normal', nrm, 3);
  set('color', col, 3);
  set('aFacade', each(facade), 4);
  set('aWallU', u, 1);
  set('aWall', wall, 4);
  set('aLook', look, 4);
  set('aTrim', each(trim), 3);
  return geo;
}

export function buildingGeometry(
  b: BuildingRecord,
  texturedIndex?: number,
  plan: HousePlan = planHouse(b),
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  if (texturedIndex === undefined) {
    for (const rings of b.polys) {
      out.push(plannedGeometry(b, rings, plan));
      roofColour.set(plan.wall).multiplyScalar(0.92);
      if (b.roof === 'pyramid') out.push(pyramidRoof(rings[0]!, b.h, roofColour));
    }
    return out;
  }
  // Named buildings with a painted facade: the atlas shader wants the wall coordinate
  // ExtrudeGeometry gives (see facadeAtlas.ts).
  const paint = paintFor(b.seed);
  wallColour.set(b.paint ?? paint.wall);
  roofColour.set(paint.roof);
  const facade: [number, number, number, number] = [
    b.h,
    FLOOR_HEIGHT,
    TEXTURED_CODE + texturedIndex,
    (b.seed % 1000) / 1000,
  ];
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
      c.toArray(colours, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    out.push(geo);
  }
  return out;
}

export type Plans = ReadonlyMap<string, HousePlan>;

export function buildBuildingsMesh(
  buildings: BuildingRecord[],
  atlas?: FacadeAtlas | null,
  material = createFacadeMaterial(atlas),
  plans?: Plans,
): THREE.Mesh {
  const parts = buildings.flatMap((b) =>
    buildingGeometry(b, atlas?.index.get(b.id), plans?.get(b.id)),
  );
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

/** Bytes where bytes will do: the walls of ten thousand houses are the city's largest data. */
function compact(geo: THREE.BufferGeometry) {
  const bytes = (name: string, scale: number, signed = false) => {
    const from = geo.getAttribute(name);
    const n = from.itemSize;
    const data = signed ? new Int8Array(from.count * 4) : new Uint8Array(from.count * 4);
    for (let i = 0; i < from.count; i++)
      for (let k = 0; k < n; k++) data[i * 4 + k] = Math.round(from.getComponent(i, k) * scale);
    // Four bytes to a vertex, as graphics cards like it; the shader reads `n` of them.
    geo.setAttribute(
      name,
      new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(data, 4), n, 0, scale > 1),
    );
  };
  bytes('normal', 127, true);
  bytes('color', 255);
  bytes('aTrim', 255);
  bytes('aLook', 1);
  return geo;
}

const NEAR_BLOCK = 100; // metres
const FAR_BLOCK = 200;
const NEAR_HALF = 400;

/** Merge nearby buildings so the renderer can skip whole blocks outside the view. */
export function buildBuildingBlocks(
  buildings: readonly BuildingRecord[],
  atlas?: FacadeAtlas | null,
  plans?: Plans,
) {
  const blocks = new Map<string, BuildingRecord[]>();
  for (const building of buildings) {
    const ring = building.polys[0]?.[0];
    if (!ring?.length) continue;
    const key = buildingBlock(ring[0]!, ring[1]!);
    const block = blocks.get(key);
    if (block) block.push(building);
    else blocks.set(key, [building]);
  }
  const material = createFacadeMaterial(atlas);
  return new Map(
    Array.from(blocks, ([key, block]) => [key, buildingBlockMesh(block, atlas, material, plans)]),
  );
}

/** The block a building belongs to, by its first corner. */
export function buildingBlock(x: number, z: number) {
  const near = Math.abs(x) < NEAR_HALF && Math.abs(z) < NEAR_HALF;
  const size = near ? NEAR_BLOCK : FAR_BLOCK;
  return `${near ? 'n' : 'f'}${Math.floor(x / size)},${Math.floor(z / size)}`;
}

export function buildingBlockMesh(
  block: BuildingRecord[],
  atlas: FacadeAtlas | null | undefined,
  material: THREE.MeshLambertMaterial,
  plans?: Plans,
) {
  const mesh = buildBuildingsMesh(block, atlas, material, plans);
  compact(mesh.geometry);
  mesh.geometry.computeBoundingBox();
  return mesh;
}
