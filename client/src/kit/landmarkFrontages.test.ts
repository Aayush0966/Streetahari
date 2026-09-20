import { describe, expect, it } from 'vitest';
import type { BuildingRecord } from '../world/phase0';
import { CollisionWorld } from '../world/collision';
import { Buckets, buildLot } from './chowkKit';
import { compileSurveyLots, type ChowkSurveyDoc, type SurveyConfigDoc } from './chowkSurvey';
import config from './chowkSurveyConfig.json';
import survey from '../../../survey/chowk-photo-survey.json';

const targets = ['gorkha_department_store', 'aakesh_arcade', 'corner_garden'] as const;
const doc = survey as unknown as ChowkSurveyDoc;

// The three mapped tile records are copied as fixtures so CI does not need the generated tile.
const records: BuildingRecord[] = [
  {
    id: '32cf1003-e91a-43b2-bd35-d424c4c1fc9b',
    seed: 464465523,
    floors: 5,
    h: 15.5,
    hs: 'gob25d',
    polys: [[[-5.0, -106.7, -59.8, -106.1, -59.7, -94.4, -22.8, -94.8, -22.9, -99.0, -4.9, -99.2]]],
    lm: 'gorkha_department_store',
    a: 'shop',
  },
  {
    id: '4e14ceb0-4141-4eb1-bee7-76f8f5c925cf',
    seed: 614620926,
    floors: 3,
    h: 10.5,
    hs: 'gob25d',
    polys: [[[-11.5, -59.7, -33.8, -58.7, -32.7, -35.5, -10.5, -36.5]]],
    a: 'shop',
  },
  {
    id: '549a1fcb-6210-4be2-bfa7-fbd223f5fcc8',
    seed: 2091892636,
    floors: 1,
    h: 3.0,
    hs: 'gob25d_low',
    polys: [
      [
        [
          -17.1, -30.8, -19.9, -28.3, -28.7, -34.8, -35.8, -25.4, -23.9, -16.6, -20.4, -21.3, -16.7,
          -17.4, -10.2, -23.4,
        ],
      ],
    ],
    a: 'shop',
  },
];
const specs = compileSurveyLots(records, doc, config as unknown as SurveyConfigDoc);

describe('photo-matched Gol Chowk landmarks', () => {
  it('builds cladding on both visible sides of each shop block', () => {
    for (const id of targets.slice(0, 2)) {
      const { spec, ring } = specs.find(({ spec }) => spec.name === id)!;
      expect(spec.faces).toHaveLength(2);
      expect(spec.faces.every((face) => typeof face.extra === 'function')).toBe(true);
      const buckets = new Buckets();
      const lot = buildLot(spec, ring, buckets, new CollisionWorld());
      expect(lot.top).toBeGreaterThan(10);
      expect(buckets.parts.masonry.length).toBeGreaterThan(200);
    }
  });

  it('keeps the garden at curb height instead of building a tall wall', () => {
    const { spec, ring } = specs.find(({ spec }) => spec.name === 'corner_garden')!;
    const buckets = new Buckets();
    const lot = buildLot(spec, ring, buckets, new CollisionWorld());
    expect(lot.top).toBeLessThan(0.4);
    expect(spec.levels).toHaveLength(0);
    expect(buckets.parts.masonry.length).toBeGreaterThan(50);
  });
});
