import * as THREE from 'three';
import { createFacadeMaterial } from '../kit/facadeMaterial';
import type { FacadeAtlas } from '../kit/facadeAtlas';
import { buildGables } from '../kit/houseDetails';
import type { HousePlan } from '../kit/housePlan';
import { buildRoofProps } from '../kit/roofProps';
import type { EarlyAnswer, EarlyRequest } from './aerial';
import { blockMesh } from './buildings';
import type { BuildingRecord } from './phase0';
import type { Steps } from './steps';

/**
 * The whole town as it is seen from the air: every wall and tin roof, planned and cut to shape
 * in a worker while the visitor is still above the clouds. Most of it is final and simply
 * stays (houses.ts). Where the hand-built streets come in, the plain blocks dissolve.
 */
export class EarlyTown {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private readonly fading: THREE.MeshLambertMaterial;
  private readonly gone = { value: 0 };
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly roofs = new THREE.Group();
  private readonly known: Map<string, BuildingRecord>;
  private readonly taken = new Set<string>();

  private constructor(
    atlas: FacadeAtlas | null,
    private readonly answer: EarlyAnswer,
    private readonly records: readonly BuildingRecord[],
  ) {
    this.group.name = 'the town from the air';
    this.known = new Map(records.map((b) => [b.id, b]));
    this.material = createFacadeMaterial(atlas);
    this.fading = createFacadeMaterial(atlas);
    const paint = this.fading.onBeforeCompile;
    const key = this.fading.customProgramCacheKey();
    this.fading.onBeforeCompile = (shader, renderer) => {
      paint.call(this.fading, shader, renderer);
      shader.uniforms.uGone = this.gone;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uGone;')
        .replace(
          '#include <clipping_planes_fragment>',
          `#include <clipping_planes_fragment>
          if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < uGone) discard;`,
        );
    };
    this.fading.customProgramCacheKey = () => `${key} fading`;
    this.fading.polygonOffset = true;
    this.fading.polygonOffsetFactor = this.fading.polygonOffsetUnits = -2;
  }

  static *steps(
    records: readonly BuildingRecord[],
    atlas: FacadeAtlas | null,
    answer: EarlyAnswer,
  ): Steps<EarlyTown> {
    const town = new EarlyTown(atlas, answer, records);
    for (const { key, attributes, index, box, sphere } of answer.blocks) {
      const geometry = new THREE.BufferGeometry();
      for (const [name, { array, stride, size, normalized }] of Object.entries(attributes))
        geometry.setAttribute(
          name,
          stride === size
            ? new THREE.BufferAttribute(array, size, normalized)
            : new THREE.InterleavedBufferAttribute(
                new THREE.InterleavedBuffer(array, stride),
                size,
                0,
                normalized,
              ),
        );
      if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
      geometry.boundingBox = new THREE.Box3().setFromArray(box);
      geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3().fromArray(sphere), sphere[3]);
      const mesh = blockMesh(geometry, town.material);
      town.meshes.set(key, mesh);
      town.group.add(mesh);
    }
    yield;
    const { plans } = answer;
    const gables = buildGables(plans.values());
    if (gables) town.roofs.add(gables);
    yield;
    const sheds = records.filter((b) => (plans.get(b.id)?.kind ?? b.a) === 'shed');
    town.roofs.add(buildRoofProps(sheds, plans, null));
    town.group.add(town.roofs);
    return town;
  }

  /** The plan of a house nobody has touched since. */
  standing(b: BuildingRecord): HousePlan | null {
    return this.known.get(b.id) === b ? (this.answer.plans.get(b.id) ?? null) : null;
  }

  /** The walls of a block, if exactly these houses stand in it. */
  take(key: string, block: readonly BuildingRecord[]) {
    const mesh = this.meshes.get(key);
    const ids = this.answer.ids.get(key);
    if (!mesh || ids?.length !== block.length) return null;
    if (!block.every((b, i) => ids[i] === b.id && this.known.get(b.id) === b)) return null;
    this.taken.add(key);
    return mesh.geometry;
  }

  /** Something to have the shader of the dissolving blocks made from, before it is needed. */
  rehearsal() {
    const [any] = this.meshes.values();
    return any ? new THREE.Mesh(any.geometry, this.fading) : null;
  }

  /** The final streets stand: what they did not take over starts to go. */
  retire() {
    this.roofs.removeFromParent();
    this.roofs.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    for (const [key, mesh] of this.meshes) {
      if (this.taken.has(key)) mesh.removeFromParent();
      else {
        mesh.material = this.fading;
        mesh.castShadow = false;
      }
    }
  }

  /** True once nothing is left of it. */
  fade(dt: number) {
    this.gone.value += dt / 1.3;
    if (this.gone.value < 1) return false;
    this.group.removeFromParent();
    for (const [key, mesh] of this.meshes) if (!this.taken.has(key)) mesh.geometry.dispose();
    this.meshes.clear();
    this.fading.dispose();
    return true;
  }
}

/** Has its code fetched and read while the city's data is still on the way. */
export const hireWorker = () =>
  new Worker(new URL('./aerial.worker.ts', import.meta.url), { type: 'module' });

export function askEarlyTown(worker: Worker, request: EarlyRequest): Promise<EarlyAnswer> {
  return new Promise<EarlyAnswer>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<EarlyAnswer>) => resolve(e.data);
    worker.onerror = (e) => reject(new Error(e.message || 'the aerial worker did not start'));
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}
