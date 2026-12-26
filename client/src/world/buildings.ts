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
  const own = new Set(rings.flatMap((r) => r.map((_, i) => (i % 2 ? '' : `${r[i]},${r[i + 1]}`))));
  const walls = plan.walls.filter((w) => own.has(`${w.ax},${w.az}`));
  const lid = new THREE.ShapeGeometry(footprintShape(rings));
  const flat = lid.getAttribute('position');
  const roof = lid.index!;
  // Straight into arrays of the right size: there are nearly ten thousand buildings.
  const n = walls.length * 6 + roof.count;
  const geo = new THREE.BufferGeometry();
  const field = (name: string, size: number) => {
    const data = new Float32Array(n * size);
    geo.setAttribute(name, new THREE.BufferAttribute(data, size));
    return data;
  };
  const pos = field('position', 3);
  const nrm = field('normal', 3);
  const col = field('color', 3);
  const aFacade = field('aFacade', 4);
  const u = field('aWallU', 1);
  const wall = field('aWall', 4);
  const look = field('aLook', 4);
  const aTrim = field('aTrim', 3);
  let v = 0;
  for (const w of walls) {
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
    for (let k = 0; k < 6; k++, v++) {
      const end = k === 1 || k === 2 || k === 4;
      pos[v * 3] = end ? bx : w.ax;
      pos[v * 3 + 1] = k === 2 || k > 3 ? plan.h : 0;
      pos[v * 3 + 2] = end ? bz : w.az;
      nrm[v * 3] = w.nx;
      nrm[v * 3 + 2] = w.nz;
      colour.toArray(col, v * 3);
      u[v] = end ? w.len : 0;
      wall.set(aWall, v * 4);
      look.set(aLook, v * 4);
    }
  }
  colour.set(b.roof === 'pyramid' ? plan.wall : plan.roof);
  if (b.roof === 'pyramid') colour.multiplyScalar(0.92);
  for (let i = 0; i < roof.count; i++, v++) {
    const p = roof.getX(i);
    pos[v * 3] = flat.getX(p);
    pos[v * 3 + 1] = plan.h;
    pos[v * 3 + 2] = -flat.getY(p);
    nrm[v * 3 + 1] = 1;
    colour.toArray(col, v * 3);
    look[v * 4 + 2] = plan.tin ? 2 : 0;
  }
  for (v = 0; v < n; v++) {
    aFacade.set(facade, v * 4);
    aTrim.set(trim, v * 3);
  }
  lid.dispose();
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
  const mesh = new THREE.Mesh(buildingsGeometry(buildings, atlas, plans), material);
  mesh.name = 'buildings';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildingsGeometry(
  buildings: readonly BuildingRecord[],
  atlas?: Pick<FacadeAtlas, 'index'> | null,
  plans?: Plans,
) {
  const parts = buildings.flatMap((b) =>
    buildingGeometry(b, atlas?.index.get(b.id), plans?.get(b.id)),
  );
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  if (!merged) throw new Error('could not merge building geometry');
  merged.computeBoundingSphere();
  return merged;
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
export function groupInBlocks(buildings: readonly BuildingRecord[]) {
  const blocks = new Map<string, BuildingRecord[]>();
  for (const building of buildings) {
    const ring = building.polys[0]?.[0];
    if (!ring?.length) continue;
    const key = buildingBlock(ring[0]!, ring[1]!);
    const block = blocks.get(key);
    if (block) block.push(building);
    else blocks.set(key, [building]);
  }
  return blocks;
}

export function buildBuildingBlocks(
  buildings: readonly BuildingRecord[],
  atlas?: FacadeAtlas | null,
  plans?: Plans,
) {
  const blocks = groupInBlocks(buildings);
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

/** What a block's walls look like to the graphics card. Runs in a worker too. */
export function buildingBlockGeometry(
  block: readonly BuildingRecord[],
  atlas: Pick<FacadeAtlas, 'index'> | null | undefined,
  plans?: Plans,
) {
  const geometry = compact(buildingsGeometry(block, atlas, plans));
  geometry.computeBoundingBox();
  return geometry;
}

export function buildingBlockMesh(
  block: readonly BuildingRecord[],
  atlas: FacadeAtlas | null | undefined,
  material: THREE.MeshLambertMaterial,
  plans?: Plans,
) {
  return blockMesh(buildingBlockGeometry(block, atlas, plans), material);
}

export function blockMesh(geometry: THREE.BufferGeometry, material: THREE.Material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'buildings';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
