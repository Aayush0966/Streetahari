import * as THREE from 'three';
import type { CityExtras } from './extras';
import { FIRST_YEAR, LAST_YEAR } from './growthYears';
import type { BuildingRecord, Ring } from './phase0';

/**
 * Itahari from 2016 to 2023: every mapped building as a plain block that rises in the year
 * it first shows up in Google's yearly height estimates from Sentinel-2, or grows when a
 * floor was added. A picture of measurements, so it looks like a paper model, not the city.
 */

export interface GrowthCount {
  /** New buildings up to and including each year. */
  built: number[];
  raised: number[];
}

export function countGrowth(
  { built, raised }: Pick<CityExtras, 'built' | 'raised'>,
  known: ReadonlySet<string>,
): GrowthCount {
  const upTo = (years: number[]) =>
    Array.from(
      { length: LAST_YEAR - FIRST_YEAR + 1 },
      (_, i) => years.filter((y) => y <= FIRST_YEAR + i).length,
    );
  const of = (r: Record<string, number | [number, number]>) =>
    Object.entries(r)
      .filter(([id]) => known.has(id))
      .map(([, y]) => (typeof y === 'number' ? y : y[0]));
  return { built: upTo(of(built)), raised: upTo(of(raised)) };
}

function block(ring: Ring, holes: Ring[], h: number) {
  const pts = (r: Ring) =>
    Array.from({ length: r.length / 2 }, (_, i) => new THREE.Vector2(r[i * 2]!, -r[i * 2 + 1]!));
  const shape = new THREE.Shape(pts(ring));
  shape.holes = holes.map((r) => new THREE.Path(pts(r)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  return g;
}

export class Growth {
  readonly mesh: THREE.Mesh;
  /** The moment shown, in years: 2019.5 is mid-2019. */
  readonly year = { value: FIRST_YEAR };
  readonly count: GrowthCount;

  constructor(buildings: readonly BuildingRecord[], extras: CityExtras) {
    this.count = countGrowth(extras, new Set(buildings.map((b) => b.id)));
    const geos: THREE.BufferGeometry[] = [];
    let total = 0;
    for (const b of buildings) {
      for (const [outer, ...holes] of b.polys) {
        if (!outer || outer.length < 6) continue;
        const g = block(outer, holes, 1);
        const n = g.getAttribute('position').count;
        const born = extras.built[b.id] ?? 0;
        const [when, gained] = extras.raised[b.id] ?? [0, 0];
        const info = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) info.set([b.h, born, when, Math.min(gained, b.h * 0.8)], i * 4);
        g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
        geos.push(g);
        total += n;
      }
    }
    // Merged by hand: thousands of small geometries, three attributes each.
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [
      ['position', 3],
      ['normal', 3],
      ['aInfo', 4],
    ] as const) {
      const all = new Float32Array(total * size);
      let at = 0;
      for (const g of geos) {
        const a = g.getAttribute(name).array;
        all.set(a as Float32Array, at);
        at += a.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(all, size));
    }
    geos.forEach((g) => g.dispose());
    const mat = new THREE.MeshLambertMaterial({ color: '#E9E3D6' });
    const patch = (shader: THREE.WebGLProgramParametersWithUniforms, colour: boolean) => {
      shader.uniforms.uYear = this.year;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aInfo;
          uniform float uYear;
          varying vec3 vGrow;
          float ease(float t) { t = clamp(t, 0.0, 1.0); return 1.0 - pow(1.0 - t, 3.0); }`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float born = aInfo.y > 0.0 ? ease(uYear - aInfo.y + 1.0) : 1.0;
          float more = aInfo.z > 0.0 ? ease(uYear - aInfo.z + 1.0) : 1.0;
          transformed.y *= (aInfo.x - aInfo.w * (1.0 - more)) * born;
          // How new it is (1 = this year), what kind of change, and whether it stands yet.
          float since = aInfo.y > 0.0 ? uYear - aInfo.y : aInfo.z > 0.0 ? uYear - aInfo.z : 99.0;
          vGrow = vec3(since, aInfo.y > 0.0 ? 1.0 : 0.0, born);
          if (born <= 0.001) transformed *= 0.0;`,
        );
      if (colour)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vGrow;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            float changed = step(-1.0, vGrow.x) * step(vGrow.x, 20.0);
            float fresh = exp(-max(vGrow.x, 0.0) * 1.1);
            vec3 tone = mix(vec3(0.16, 0.42, 0.62), vec3(0.93, 0.33, 0.06), vGrow.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, tone, changed * (0.42 + 0.58 * fresh));`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
            totalEmissiveRadiance += tone * changed * fresh * 0.35;`,
          );
    };
    mat.onBeforeCompile = (s) => patch(s, true);
    mat.customProgramCacheKey = () => 'growth-v1';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => patch(s, false);
    this.mesh = new THREE.Mesh(out, mat);
    this.mesh.customDepthMaterial = depth;
    this.mesh.name = 'growth';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
}
