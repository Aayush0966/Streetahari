import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { footprintShape } from './buildings';
import type { AreaRecord, Ring } from './phase0';

/**
 * Flat areas: ponds (photo 13), paved junctions such as the chowk (one open sheet of
 * asphalt, owner's photos) and gardens (a low kerbed island with grass, shrubs and a
 * few small trees). Flat areas sit between the town ground and the roads in the
 * polygon-offset stack.
 */

/** Pond surface (m): a touch above the paving, so lens.ts can tell it from the ground. */
export const WATER_LEVEL = 0.06;
const WATER = '#5F8A86'; // grey-green pond water, as in photo 13
const ASPHALT = '#77746D'; // dusty light-grey asphalt, as in the chowk photos
const GRASS = '#6F9A43';
const KERB = '#D9D4C7';
const KERB_HEIGHT = 0.3;

function flatShapeGeometry(rings: Ring[], y: number): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(footprintShape(rings));
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y, 0);
  return geo;
}

function flatMesh(areas: AreaRecord[], colour: string, name: string, y = 0.01): THREE.Mesh | null {
  const parts = areas.flatMap((a) => a.polys.map((rings) => flatShapeGeometry(rings, y)));
  if (!parts.length) return null;
  const material = new THREE.MeshLambertMaterial({
    color: colour,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: -3, // above the town ground (-2), below roads (-4)
  });
  const mesh = new THREE.Mesh(mergeOrFirst(parts), material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

function mergeOrFirst(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!;
  // Avoid pulling in BufferGeometryUtils for a handful of ponds: concatenate by hand.
  const merged = new THREE.BufferGeometry();
  const pos: number[] = [];
  const nrm: number[] = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
    nrm.push(...(ng.getAttribute('normal').array as Float32Array));
    g.dispose();
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return merged;
}

/** Points inside the polygon, deterministic for a given seed. */
function scatterInside(rings: Ring[], count: number, seed: number, margin = 0.8) {
  const shape = footprintShape(rings);
  const outer = shape.getPoints();
  const box = new THREE.Box2().setFromPoints(outer);
  const holes = shape.holes.map((h) => h.getPoints());
  const inside = (p: THREE.Vector2, poly: THREE.Vector2[]) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!;
      const b = poly[j]!;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        hit = !hit;
      }
    }
    return hit;
  };
  const near = (p: THREE.Vector2, poly: THREE.Vector2[]) =>
    poly.some((a, i) => {
      const b = poly[(i + 1) % poly.length]!;
      const ab = b.clone().sub(a);
      const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
      return a.clone().addScaledVector(ab, t).distanceTo(p) < margin;
    });
  const rand = mulberry32(seed);
  const out: THREE.Vector2[] = [];
  for (let tries = 0; out.length < count && tries < count * 50; tries++) {
    const p = new THREE.Vector2(
      box.min.x + rand() * (box.max.x - box.min.x),
      box.min.y + rand() * (box.max.y - box.min.y),
    );
    if (inside(p, outer) && !holes.some((h) => inside(p, h)) && !near(p, outer)) out.push(p);
  }
  return out; // shape space: (east, north)
}

function gardenGroup(areas: AreaRecord[]): THREE.Group | null {
  if (!areas.length) return null;
  const group = new THREE.Group();
  group.name = 'gardens';

  const kerbMat = new THREE.MeshLambertMaterial({ color: KERB });
  const grassMat = new THREE.MeshLambertMaterial({ color: GRASS });
  const shrubMat = new THREE.MeshLambertMaterial({ color: '#3F6B2E', flatShading: true });
  const leafMat = new THREE.MeshLambertMaterial({ color: '#4E7F35', flatShading: true });
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#6B4F36' });

  const shrubs: THREE.Matrix4[] = [];
  const trees: THREE.Matrix4[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();

  areas.forEach((area, ai) => {
    for (const rings of area.polys) {
      // Raised island: kerb-coloured sides, grass on top.
      const geo = new THREE.ExtrudeGeometry(footprintShape(rings), {
        depth: KERB_HEIGHT,
        bevelEnabled: false,
      });
      geo.rotateX(-Math.PI / 2);
      const island = new THREE.Mesh(geo, [grassMat, kerbMat]);
      island.receiveShadow = true;
      group.add(island);

      const area2 = Math.abs(THREE.ShapeUtils.area(footprintShape(rings).getPoints()));
      const pts = scatterInside(rings, Math.round(area2 / 6), 1000 + ai, 1.0);
      pts.forEach((p, i) => {
        const rand = mulberry32(i * 7919 + ai);
        if (i % 9 === 0) {
          const s = 0.8 + rand() * 0.4;
          m.compose(new THREE.Vector3(p.x, KERB_HEIGHT, -p.y), q, new THREE.Vector3(s, s, s));
          trees.push(m.clone());
        } else {
          const s = 0.5 + rand() * 0.5;
          m.compose(
            new THREE.Vector3(p.x, KERB_HEIGHT + s * 0.35, -p.y),
            q,
            new THREE.Vector3(s, s * 0.7, s),
          );
          shrubs.push(m.clone());
        }
      });
    }
  });

  const shrubGeo = new THREE.IcosahedronGeometry(0.7, 0);
  const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubs.length);
  shrubs.forEach((mat, i) => shrubMesh.setMatrixAt(i, mat));
  shrubMesh.castShadow = true;
  group.add(shrubMesh);

  // Small trees: trunk + crown, both instanced with the same matrices.
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 2.2, 6).translate(0, 1.1, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1.4, 0).translate(0, 3.0, 0);
  for (const [g, mat] of [
    [trunkGeo, trunkMat],
    [crownGeo, leafMat],
  ] as const) {
    const inst = new THREE.InstancedMesh(g, mat, trees.length);
    trees.forEach((t, i) => inst.setMatrixAt(i, t));
    inst.castShadow = true;
    group.add(inst);
  }
  return group;
}

export function buildAreas(areas: AreaRecord[], windTime = { value: 0 }): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const water = flatMesh(
    areas.filter((a) => a.kind === 'water'),
    WATER,
    'water',
    WATER_LEVEL,
  );
  if (water) {
    // Two travelling wave trains break up the reflected sky at grazing angles.
    const material = water.material as THREE.MeshLambertMaterial;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.windTime = windTime;
      shader.vertexShader =
        'varying vec3 vLake;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvLake = (modelMatrix * vec4(position, 1.)).xyz;',
        );
      shader.fragmentShader =
        'varying vec3 vLake; uniform float windTime;\n' +
        shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `
          vec2 p = vLake.xz;
          vec2 eddy = sin(p.yx * vec2(0.83, 1.72) + 0.43 * windTime + sin(p * 2.8));
          p += 0.38 * eddy + 0.1 * sin(p.yx * 4.7 - windTime);
          float a = dot(p, vec2(1.3, 5.2)) + windTime * 1.3;
          float b = dot(p, vec2(-3.6, 2.4)) - windTime * 1.8;
          float swell = sin(a + sin(b * 0.4)) + 0.52 * sin(b + sin(a * 0.65));
          vec3 eye = normalize(cameraPosition - vLake);
          float fresnel = pow(1.0 - abs(eye.y), 3.0);
          float ripple = 1.0 - smoothstep(0.4, 2.4, fwidth(a));
          outgoingLight *= 0.84 + 0.12 * swell * ripple;
          #ifdef USE_FOG
            outgoingLight = mix(outgoingLight, fogColor, fresnel * (0.42 + 0.09 * swell * ripple));
            outgoingLight += fogColor * smoothstep(1.32, 1.52, swell) * ripple * (0.09 + 0.08 * eddy.x);
          #endif
          #include <opaque_fragment>
        `,
        );
    };
    out.push(water);
  }
  const asphalt = flatMesh(
    areas.filter((a) => a.kind === 'asphalt'),
    ASPHALT,
    'junction',
  );
  if (asphalt) out.push(asphalt);
  const gardens = gardenGroup(areas.filter((a) => a.kind === 'garden'));
  if (gardens) out.push(gardens);
  return out;
}
