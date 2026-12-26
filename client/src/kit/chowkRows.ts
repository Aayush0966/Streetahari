import * as THREE from 'three';
import type { CollisionWorld } from '../world/collision';
import type { BuildingRecord, RoadRecord } from '../world/phase0';
import { buildSurveyCarriageways } from '../world/roads';
import surveyJson from '../../../survey/chowk-photo-survey.json';
import surveyConfigJson from './chowkSurveyConfig.json';
import { crossingEnds } from './chowkJunction';
import {
  Buckets,
  buildLot,
  type DynamicSignSpec,
  type Face,
  type FaceSpec,
  rowPaving,
  type RowSpec,
} from './chowkKit';
import { buildChowkRoadDetails } from './chowkRoadDetails';
import { type AnimatedBillboard, buildCornerLedBillboard } from './cornerLedBillboard';
import {
  type ChowkSurveyDoc,
  collectDynamicSigns,
  compileSurveyLots,
  type SurveyConfigDoc,
} from './chowkSurvey';
import { run } from '../world/steps';

const defaultSurvey = surveyJson as unknown as ChowkSurveyDoc;
const defaultConfig = surveyConfigJson as unknown as SurveyConfigDoc;

export function getSurveyDynamicSigns(
  survey: ChowkSurveyDoc = defaultSurvey,
  config: SurveyConfigDoc = defaultConfig,
): DynamicSignSpec[] {
  return collectDynamicSigns(survey, config);
}

/**
 * Build data-driven storefronts, walkable footways and observed road details around
 * Itahari Chowk from survey/chowk-photo-survey.json plus mapped footprints and roads.
 */
export const buildChowkRows = (...a: Parameters<typeof chowkRowSteps>) => run(chowkRowSteps(...a));

export function* chowkRowSteps(
  buildings: BuildingRecord[],
  map: THREE.Texture,
  collider: CollisionWorld | null,
  roads: readonly RoadRecord[] = [],
  survey: ChowkSurveyDoc = defaultSurvey,
  config: SurveyConfigDoc = defaultConfig,
) {
  const group = new THREE.Group();
  group.name = 'chowk-rows';
  const replaced = new Set<string>();
  const rowsList: RowSpec[] = config.rows.map((r) => ({
    name: r.name,
    curb: r.curb,
    maxWidth: r.maxWidth,
    finish: r.finish,
  }));
  const faces = new Map<string, Face[]>(rowsList.map((r) => [r.name, []]));
  const buckets = new Buckets();
  /** Open shopfronts that lead into a walkable (approximate) room. */
  const entrances: { name: string; kind: string; at: THREE.Vector2; inward: THREE.Vector2 }[] = [];
  let ledBillboard: AnimatedBillboard | null = null;

  for (const { spec, record, ring } of compileSurveyLots(buildings, survey, config)) {
    yield;
    try {
      const { elevs, doors, top } = buildLot(spec, ring, buckets, collider);
      for (const d of doors) entrances.push({ name: spec.name, ...d });
      spec.faces.forEach((f: FaceSpec, i) => {
        if (f.row && elevs[i]) faces.get(f.row)?.push(elevs[i]!.face);
      });
      if (record.id.startsWith('1dcdb25e') && elevs.length >= 2) {
        const eastElev = elevs.find((el) => el.face.out.x > 0.7);
        const northElev = elevs.find((el) => el.face.out.y < -0.7);
        if (eastElev && northElev) {
          ledBillboard = buildCornerLedBillboard(
            eastElev.face,
            northElev.face,
            eastElev.face.width - 2.45 * eastElev.scale,
            northElev.face.width - 0.3 * northElev.scale,
            6.08,
            top + 0.08,
          );
          group.add(ledBillboard.group);
        }
      }
      replaced.add(record.id);
    } catch (err) {
      console.warn(`chowk row: ${spec.name} kept as a plain block`, err);
    }
  }

  yield;
  group.add(...buckets.meshes(map, 'chowk rows'));
  yield;

  const paving = rowsList.flatMap((row) => {
    const list = faces.get(row.name) ?? [];
    if (!list.length) return [];
    const curbStart = row.curb[0];
    const curbEnd = row.curb.at(-1);
    if (!curbStart || !curbEnd) return [rowPaving(row, list, collider, crossingEnds())];
    const axis = new THREE.Vector2(curbEnd[0] - curbStart[0], curbEnd[1] - curbStart[1]).normalize();
    // Survey records are in capture order, which can put a rear or corner face
    // between two street fronts. Sort on the road axis before joining pavement.
    const runs: Face[][] = [];
    let end = -Infinity;
    const entries = list.map((face) => ({
      face,
      start: Math.min(face.a.dot(axis), face.b.dot(axis)),
      end: Math.max(face.a.dot(axis), face.b.dot(axis)),
    })).sort((a, b) => a.start - b.start);
    for (const entry of entries) {
      if (entry.start - end > 3.3) runs.push([]);
      runs.at(-1)!.push(entry.face);
      end = Math.max(end, entry.end);
    }
    return runs.map((run) => rowPaving(row, run, collider, crossingEnds()));
  });
  if (paving.length) {
    const curb = new THREE.Mesh(
      mergeAll(paving),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
    );
    curb.name = 'chowk footways';
    curb.receiveShadow = true;
    group.add(curb);
  }

  yield;
  const turn = config.carriageways?.southeastTurn ?? [];
  if (roads.length) {
    const pavement = buildSurveyCarriageways(config.carriageways ?? {});
    if (pavement) group.add(pavement);
    group.add(buildChowkRoadDetails(roads, survey, config, collider));
  }

  return {
    group,
    replaced,
    entrances,
    turnLane: [
      ...turn.flatMap(([inner]) => inner),
      ...[...turn].reverse().flatMap(([, outer]) => outer),
    ],
    update: (elapsed: number, eye: THREE.Vector3) => ledBillboard?.update(elapsed, eye),
    dispose: () => ledBillboard?.dispose(),
  };
}

function mergeAll(parts: THREE.BufferGeometry[]) {
  const positions: number[] = [],
    colours: number[] = [];
  for (const p of parts) {
    positions.push(...(p.getAttribute('position').array as Float32Array));
    colours.push(...(p.getAttribute('color').array as Float32Array));
    p.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  return geo;
}
