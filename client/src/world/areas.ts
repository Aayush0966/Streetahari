import * as THREE from 'three';
import { AIR_GLSL, airUniforms } from './atmosphere';
import { NIGHT } from './daylight';
import { mulberry32 } from '../kit/random';
import { crownGeometry, leafMaterial } from '../kit/trees';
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
  const shrubMat = leafMaterial();
  shrubMat.color.set('#88b066');
  const leafMat = leafMaterial();
  leafMat.color.set('#93b96c');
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

  const shrubGeo = crownGeometry(18, 1.1, true).scale(0.7, 0.7, 0.7);
  const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubs.length);
  shrubs.forEach((mat, i) => shrubMesh.setMatrixAt(i, mat));
  shrubMesh.castShadow = true;
  group.add(shrubMesh);

  // Small trees: trunk + crown, both instanced with the same matrices.
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.16, 2.2, 6).translate(0, 1.1, 0);
  const crownGeo = crownGeometry(54, 0.95).scale(1.45, 1.35, 1.45).translate(0, 3.0, 0);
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

/**
 * Still pond water: looking down you see into it; looking across, it mirrors the far bank
 * and the sky, broken by a breeze that comes and goes in patches. A river runs the ripples
 * downstream and thins out over the sand at its edges; its geometry says where the water is
 * (`aRun`: −1…1 across, metres across, metres along) and which way it flows (`aFlow`).
 */
export function waterMaterial(
  windTime: THREE.IUniform<number>,
  river = false,
  /** Lamps near the water; after dark each draws a broken streak across it. */
  lamps: readonly THREE.Vector3[] = [],
) {
  const material = new THREE.MeshLambertMaterial({
    color: river ? '#6E8F86' : WATER,
    transparent: river,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    polygonOffsetUnits: river ? -8 : -3, // above the town ground (-2), below roads (-4)
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = windTime;
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uLamps = { value: lamps };
    airUniforms(shader.uniforms);
    shader.vertexShader =
      `varying vec3 vLake;
      ${river ? 'attribute vec3 aRun; attribute vec2 aFlow; varying vec3 vRun; varying vec2 vFlow;' : ''}
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLake = (modelMatrix * vec4(position, 1.)).xyz;
        ${river ? 'vRun = aRun; vFlow = aFlow;' : ''}`,
      );
    shader.fragmentShader =
      `varying vec3 vLake; uniform float windTime;
      ${lamps.length ? `uniform float uNight; uniform vec3 uLamps[${lamps.length}];` : ''}
      ${river ? 'varying vec3 vRun; varying vec2 vFlow;' : ''}
      ${AIR_GLSL}` +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        vec2 p = ${river ? 'vec2(vRun.y, vRun.z - windTime * 0.85)' : 'vLake.xz'};
        // Bent a little, so the ripples never line up in rows.
        p += 0.8 * vec2(sin(p.y * 0.29 + 0.7 * sin(p.x * 0.13)), sin(p.x * 0.23 + 1.3 * sin(p.y * 0.11)));
        vec3 eye = normalize(cameraPosition - vLake);
        float px = length(fwidth(vLake.xz));
        float breeze = 0.45 + 0.55 * sin(p.x * 0.11 + 0.6 * sin(p.y * 0.17) + windTime * 0.16);
        vec2 slope = vec2(0.0);
        float turn = 0.4, len = 1.7, tall = ${river ? '0.042' : '0.034'};
        for (int i = 0; i < 5; i++) {
          vec2 d = vec2(cos(turn), sin(turn));
          float k = 6.2832 / len;
          float seen = 1.0 - smoothstep(0.25, 1.1, px / len);
          slope += d * cos(dot(p + 0.35 * slope, d) * k + windTime * sqrt(9.8 * k) * 0.45) * tall * seen;
          turn += 2.1; len *= 0.61; tall *= 0.94;
        }
        ${river ? 'slope = vec2(-vFlow.y, vFlow.x) * slope.x + vFlow * slope.y;' : ''}
        vec3 n = normalize(vec3(-slope.x * breeze, 1.0, -slope.y * breeze));
        vec3 r = reflect(-eye, n);
        float fresnel = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 5.0);
        vec3 sky = airSky(vec3(r.x, max(r.y, 0.0), r.z));
        float light = dot(outgoingLight, vec3(0.33));
        vec3 bank = mix(vec3(0.36, 0.33, 0.27), vec3(0.2, 0.26, 0.16), 0.5 + 0.5 * sin(p.x * 0.4 + p.y * 0.3)) * light * 1.3;
        vec3 mirror = mix(bank, sky, smoothstep(0.02, ${river ? '0.09' : '0.17'}, r.y));
        outgoingLight = mix(outgoingLight * 0.62, mirror, clamp(fresnel * 1.15 + 0.06, 0.0, 0.92));
        float glint = pow(max(dot(r, uSunDir), 0.0), 420.0) * (1.0 - smoothstep(0.02, 0.3, px));
        ${
          river
            ? `float deep = 1.0 - vRun.x * vRun.x;
        diffuseColor.a = smoothstep(0.0, 0.3, deep) * mix(0.72, 1.0, smoothstep(0.1, 0.9, deep + fresnel));`
            : ''
        }
        outgoingLight += vec3(1.0, 0.78, 0.5) * glint * uSunPower * 2.2;
        ${
          lamps.length
            ? `if (uNight > 0.02) for (int i = 0; i < ${lamps.length}; i++) {
          vec3 to = uLamps[i] - vLake;
          float far2 = dot(to, to);
          float hit = max(dot(to, r), 0.0) / sqrt(far2);
          outgoingLight += vec3(1.0, 0.62, 0.26) * uNight * (pow(hit, 420.0) * 1.7 + pow(hit, 40.0) * 0.022) * exp(-far2 / 9000.0);
        }`
            : ''
        }
        #include <opaque_fragment>
      `,
      );
  };
  material.customProgramCacheKey = () => `${river ? 'river' : 'pond'}-v6-${lamps.length}`;
  return material;
}

export function buildAreas(
  areas: AreaRecord[],
  windTime = { value: 0 },
  lamps: readonly THREE.Vector3[] = [],
): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const water = flatMesh(
    areas.filter((a) => a.kind === 'water'),
    WATER,
    'water',
    WATER_LEVEL,
  );
  if (water) {
    water.material = waterMaterial(windTime, false, lamps);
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
