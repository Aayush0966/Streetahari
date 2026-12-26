import type * as THREE from 'three';
import { planHouse, type HousePlan } from '../kit/housePlan';
import { buildingBlockGeometry, groupInBlocks } from './buildings';
import type { CityExtras } from './extras';
import type { Fixes } from './fixes';
import type { BuildingRecord, RoadRecord } from './phase0';
import { drawRoadMap, roadLines } from './roadMap';
import type { Steps } from './steps';
import { TownIndex } from './townIndex';

/** What the town looks like from the air, worked out without a screen (see earlyTown.ts). */

export interface EarlyRequest {
  buildings: BuildingRecord[];
  roads: RoadRecord[];
  roofs: CityExtras['roofs'];
  fixes: Fixes;
  /** Buildings with photographed fronts. */
  atlas: Map<string, number> | null;
  lines: ReturnType<typeof roadLines>;
}

interface Field {
  array: THREE.TypedArray;
  stride: number;
  size: number;
  normalized: boolean;
}

export interface EarlyAnswer {
  plans: Map<string, HousePlan>;
  /** The buildings of each block, in order. */
  ids: Map<string, string[]>;
  blocks: {
    key: string;
    attributes: Record<string, Field>;
    index: Uint16Array | Uint32Array | null;
    box: number[];
    sphere: number[];
  }[];
  roadMap: Uint8Array;
}

export function* earlySteps(r: EarlyRequest): Steps<EarlyAnswer> {
  const town = new TownIndex(r.buildings, r.roads);
  const plans: EarlyAnswer['plans'] = new Map();
  let n = 0;
  for (const b of r.buildings) {
    if (r.atlas?.has(b.id)) continue;
    plans.set(b.id, planHouse(b, { town, tin: r.roofs[b.id], fix: r.fixes[b.id] }));
    if (++n % 24 === 0) yield;
  }
  const answer: EarlyAnswer = { plans, ids: new Map(), blocks: [], roadMap: drawRoadMap(r.lines) };
  yield;
  const atlas = r.atlas && { index: r.atlas };
  for (const [key, block] of groupInBlocks(r.buildings)) {
    const g = buildingBlockGeometry(block, atlas, plans);
    const attributes: Record<string, Field> = {};
    for (const [name, a] of Object.entries(g.attributes)) {
      const lace = 'data' in a ? a.data : null;
      attributes[name] = {
        array: (lace ?? (a as THREE.BufferAttribute)).array,
        stride: lace?.stride ?? a.itemSize,
        size: a.itemSize,
        normalized: a.normalized,
      };
    }
    answer.ids.set(
      key,
      block.map((b) => b.id),
    );
    answer.blocks.push({
      key,
      attributes,
      index: (g.index?.array as Uint32Array | undefined) ?? null,
      box: [...g.boundingBox!.min, ...g.boundingBox!.max],
      sphere: [...g.boundingSphere!.center, g.boundingSphere!.radius],
    });
    yield;
  }
  return answer;
}
