import * as THREE from 'three';
import type { BuildingRecord, Ring } from '../world/phase0';
import type { RoadSection } from '../world/roads';
import {
  allocateSignSkins,
  art,
  type Bay,
  type DynamicSignSpec,
  Elev,
  type FaceSpec,
  Lot,
  type LotSpec,
  type RailKind,
  type RoomKind,
  type SignSpec,
  type Skin,
  type Storey,
  type Win,
} from './chowkKit';

export interface SurveyFacade {
  id: string;
  approach: 'north' | 'east' | 'south' | 'west';
  side: 'left' | 'right';
  evidence: string[];
  status: string;
  match: {
    building_id: string;
    osm_ids: string[];
    status: string;
  };
  archetype_hint: string | null;
  appearance: {
    palette: string[];
    visible_storeys: number | null;
    ground_floor_bays_visible_left_to_right: string[];
    bay_sequence_complete: boolean;
    sign_text_visible: string[];
    features: string[];
    bay_widths_ratio?: number[];
    section?: {
      ground: number;
      recess?: number;
      floors: {
        height: number;
        kind: Storey['kind'];
        inset?: number;
        span?: Storey['span'];
        bays?: number;
        tint?: string;
        trim?: string;
      }[];
      roof?: { kind: 'shed' | 'twin-gable'; depth: number; rise: number; colour: string };
      parapet?: number;
    };
    map_estimate?: {
      floors?: number;
      height_m?: number;
      height_source?: string;
    } | null;
  };
  model_hint: string;
  review_note?: string;
}

export interface SurveyRoadFeature {
  id: string;
  anchor: string;
  precise_segment_id: string | null;
  status: string;
  evidence: string[];
  appearance: Record<string, unknown>;
}

export interface SurveyRoadApproach {
  name: string;
  crossing_status: string;
  signal_status: string;
  features: SurveyRoadFeature[];
}

export interface ChowkSurveyDoc {
  $schema_version: number;
  facades: SurveyFacade[];
  roads: Record<'north' | 'east' | 'south' | 'west', SurveyRoadApproach>;
}

export interface SplitFaceOverride {
  dir: readonly [number, number];
  hint?: readonly [number, number];
  row?: string;
  facadeId?: string;
  mode?: 'observed' | 'observed_secondary' | 'plain';
}

export interface SplitRule {
  facadeId: string;
  clip: readonly (readonly [number, number, number])[];
  faces?: SplitFaceOverride[];
  sideDirs?: readonly (readonly [number, number])[];
  row?: string;
}

export interface CornerExtraDir {
  dir: readonly [number, number];
  hint?: readonly [number, number];
  row: string;
  mode: 'observed' | 'observed_secondary' | 'plain';
}

export interface CornerRule {
  row: string;
  primaryDir: readonly [number, number];
  primaryHint?: readonly [number, number];
  extraDirs: CornerExtraDir[];
}

export interface SurveyConfigDoc {
  candidateReview: {
    protectedBuildings?: Record<string, string>;
    rejected: Record<string, string>;
    splits: Record<string, SplitRule[]>;
    cornerFaces: Record<string, CornerRule>;
    frontageRings?: Record<string, Ring>;
  };
  carriageways?: Record<string, readonly RoadSection[]>;
  rows: {
    name: string;
    approach: 'north' | 'east' | 'south' | 'west';
    side: 'left' | 'right';
    curb: (readonly [number, number])[];
    maxWidth?: number;
    finish?: 'dusty' | 'painted';
  }[];
  roadGeometryAnchors: Record<string, Record<string, unknown>>;
}

// ------------------------------------------------------------------ colour & feature helpers

const PALETTE_HEX: Record<string, string> = {
  cream: '#e6dfd0',
  'off white': '#ece8de',
  white: '#efede7',
  'light grey': '#c9cdcf',
  grey: '#b5b9b6',
  tan: '#d4c2a3',
  peach: '#dfa888',
  orange: '#d47a49',
  red: '#b0483b',
  'dark red': '#8b3029',
  brown: '#9c785c',
  'dark brown': '#4e3e33',
  black: '#2a2c2e',
  yellow: '#dfc04a',
  'pale yellow': '#e8dda4',
  green: '#478052',
  'pale green': '#a7cea9',
  teal: '#5a9e95',
  turquoise: '#2a9c97',
  blue: '#3b6ea5',
  'light blue': '#95b7d4',
  'dark grey': '#4d5053',
  silver: '#b8bfc4',
  gold: '#c89b3c',
  terracotta: '#c05e40',
  coral: '#d46e66',
  beige: '#d8cbb4',
  pink: '#dfb3b8',
};

const COLOR_NAMES = Object.keys(PALETTE_HEX).sort((a, b) => b.length - a.length);

export function resolveColor(name: string | undefined, fallback = '#cfc8b8'): string {
  if (!name) return fallback;
  const key = name.trim().toLowerCase();
  if (/^#[0-9a-f]{3,8}$/i.test(key)) return key;
  return PALETTE_HEX[key] ?? fallback;
}

function darken(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

const LIGHT_WALLS = [
  'cream',
  'beige',
  'peach',
  'off-white',
  'white',
  'grey',
  'gray',
  'pink',
  'light blue',
  'yellow',
  'blue',
];

function resolveUpperWallColor(facade: SurveyFacade): string {
  const p = facade.appearance.palette;
  const f = facade.appearance.features;
  if (hasFeature(f, 'pale green slabs')) {
    const nonGreen = p.find((c) => !c.toLowerCase().includes('green'));
    if (nonGreen) return resolveColor(nonGreen);
  }
  if (hasFeature(f, 'dark fascia')) {
    const light = p.find((c) => LIGHT_WALLS.some((lw) => c.toLowerCase().includes(lw)));
    if (light) return resolveColor(light);
  }
  return resolveColor(p[0]);
}

function hasFeature(features: readonly string[], needle: string): boolean {
  const n = needle.toLowerCase();
  return features.some((f) => f.toLowerCase().includes(n));
}

function findFeatureColor(features: readonly string[], keyword: string): string | undefined {
  const kw = keyword.toLowerCase();
  for (const feat of features) {
    const low = feat.toLowerCase();
    const idx = low.indexOf(kw);
    if (idx < 0) continue;
    const prefix = low.slice(Math.max(0, idx - 22), idx + kw.length);
    for (const c of COLOR_NAMES) {
      if (prefix.includes(c)) return resolveColor(c);
    }
  }
  return undefined;
}

/** Outward street normal for a lot on (approach, side), facing away from Chowk. */
export function streetDirection(
  approach: SurveyFacade['approach'],
  side: SurveyFacade['side'],
): readonly [number, number] {
  switch (approach) {
    case 'north':
      return side === 'left' ? [1, 0] : [-1, 0];
    case 'south':
      return side === 'left' ? [-1, 0] : [1, 0];
    case 'west':
      return side === 'left' ? [0, -1] : [0, 1];
    case 'east':
      return side === 'left' ? [0, 1] : [0, -1];
  }
}

// ------------------------------------------------------------------ dynamic signs

function signStyleFor(facade: SurveyFacade, text: string): { bg: string; fg: string; border?: string } {
  const f = facade.appearance.features;
  const p = facade.appearance.palette.map((c) => c.toLowerCase());
  const lowText = text.toLowerCase();

  if (hasFeature(f, 'red signboard') && hasFeature(f, 'yellow text')) {
    return { bg: '#c63720', fg: '#f8d54a', border: '#f0b030' };
  }
  if (hasFeature(f, 'dark fascia') && hasFeature(f, 'gold lettering')) {
    return { bg: '#1c1c1e', fg: '#e8d084' };
  }
  if (hasFeature(f, 'yellow-on-dark')) {
    return { bg: '#252420', fg: '#e6cd52', border: '#4e6f3a' };
  }
  if (hasFeature(f, 'green shop fascia') || hasFeature(f, 'green fascia')) {
    return { bg: '#2e6a3b', fg: '#f3efdc' };
  }
  if (lowText.includes('planet fitness')) {
    return { bg: '#292a27', fg: '#e4bd3f' };
  }
  if (lowText.includes('oasis') || lowText.includes('kanchanjunga')) {
    return { bg: '#1f2224', fg: '#ece8dc' };
  }
  if (lowText.includes('evergreen collection')) {
    return { bg: '#3d7563', fg: '#e8ede4' };
  }
  if (lowText.includes('royal')) {
    return { bg: '#c8342a', fg: '#ffffff' };
  }
  if (lowText.includes('gorakha')) {
    return { bg: '#73351e', fg: '#ffdb65', border: '#a2662d' };
  }
  if (lowText.includes('nic asia') || lowText.includes('pathibhara') || lowText.includes('hongshi') || lowText.includes('सहारा')) {
    return { bg: '#c8342a', fg: '#ffffff' };
  }
  if (lowText.includes('metlife')) {
    return { bg: '#f1f3f5', fg: '#235a9c', border: '#3569a4' };
  }
  if (lowText.includes('xiaomi')) {
    return { bg: '#e56e28', fg: '#ffffff' };
  }
  if (lowText.includes('kundalini') || lowText.includes('coffee')) {
    return { bg: '#efeae0', fg: '#b53429', border: '#c8452e' };
  }
  if (lowText.includes('skill') || lowText.includes('work & study')) {
    return { bg: '#f2efe7', fg: '#23364c', border: '#3b6ea5' };
  }
  if (lowText.includes('सनराइज') || lowText.includes('कुमारी') || lowText.includes('joy education')) {
    return { bg: '#2668b2', fg: '#f4f6f8', border: '#e5c33e' };
  }
  if (lowText.includes('prime') || lowText.includes('central') || lowText.includes('prime bank')) {
    return { bg: '#232528', fg: '#e8e4da' };
  }
  if (lowText.includes('medical') || lowText.includes('samsung') || lowText.includes('worldlink') || hasFeature(f, 'blue fascia')) {
    return { bg: '#24529a', fg: '#ffffff' };
  }
  if (lowText.includes('mobile')) {
    return { bg: '#f1efe9', fg: '#232528', border: '#3569a4' };
  }
  if (lowText.includes('बजार') || lowText.includes('bazaar')) {
    return { bg: '#f3f0e8', fg: '#b3201f', border: '#b3201f' };
  }
  if (lowText.includes('study in canada')) {
    return { bg: '#f1eee5', fg: '#a52c36' };
  }
  if (lowText.includes('aakesh')) {
    return { bg: '#2b62ae', fg: '#f4f6f8', border: '#e5c33e' };
  }
  if (lowText.includes('pari')) {
    return { bg: '#3a2923', fg: '#ead7ae' };
  }
  if (hasFeature(f, 'red fascia')) {
    return { bg: '#b83226', fg: '#ffffff' };
  }
  if (p.includes('blue')) return { bg: '#24529a', fg: '#ffffff' };
  if (p.includes('red') || p.includes('dark red')) return { bg: '#b83226', fg: '#ffffff' };
  if (p.includes('green')) return { bg: '#2e6a3b', fg: '#f3efdc' };
  if (p.includes('black') || p.includes('dark brown')) return { bg: '#1f2124', fg: '#eae6da' };
  return { bg: '#e8e4da', fg: '#242628' };
}

function unlabelledBoardSpec(facade: SurveyFacade): DynamicSignSpec | null {
  const f = facade.appearance.features;
  if (hasFeature(f, 'yellow-on-dark')) {
    return { key: `${facade.id}:board`, text: '', ...signStyleFor(facade, ''), wide: true };
  }
  if (hasFeature(f, 'green shop fascia') || hasFeature(f, 'green fascia')) {
    return { key: `${facade.id}:board`, text: '', bg: '#2e6a3b', fg: '#f3efdc', wide: true };
  }
  if (hasFeature(f, 'red fascia')) {
    return { key: `${facade.id}:board`, text: '', bg: '#b83226', fg: '#f6ede4' };
  }
  if (hasFeature(f, 'blue fascia')) {
    return { key: `${facade.id}:board`, text: '', bg: '#24529a', fg: '#e4ecf2' };
  }
  return null;
}

const PROTECTED_LANDMARKS = new Set([
  'central_plaza',
  'hotel_swagat',
  'kids_house',
  'mechikali_pokhari',
  'city_office',
]);

function isProtectedBuildingId(bid: string, config: SurveyConfigDoc, lm?: string): boolean {
  if (lm && PROTECTED_LANDMARKS.has(lm)) return true;
  const prot = config.candidateReview.protectedBuildings;
  if (!prot) return false;
  return Boolean(prot[bid] || prot[bid.slice(0, 8)]);
}

export function isFacadeActive(facade: SurveyFacade, config: SurveyConfigDoc): boolean {
  if (facade.status !== 'observed') return false;
  if (facade.model_hint === 'curated_keep' || facade.model_hint === 'review_only') return false;
  if (isProtectedBuildingId(facade.match.building_id, config)) return false;
  if (facade.match.status === 'unresolved') return false;
  if (facade.match.status === 'candidate' && facade.id in config.candidateReview.rejected) {
    return false;
  }
  return true;
}

export function collectDynamicSigns(
  survey: ChowkSurveyDoc,
  config: SurveyConfigDoc,
): DynamicSignSpec[] {
  const list: DynamicSignSpec[] = [];
  for (const facade of survey.facades) {
    if (!isFacadeActive(facade, config)) continue;
    for (const raw of facade.appearance.sign_text_visible) {
      const text = raw.trim();
      if (!text) continue;
      list.push({
        key: `${facade.id}:${text}`,
        text,
        ...signStyleFor(facade, text),
      });
    }
    if (facade.appearance.sign_text_visible.length === 0) {
      const extra = unlabelledBoardSpec(facade);
      if (extra) list.push(extra);
    }
  }
  return list;
}

// ------------------------------------------------------------------ face compiler

function buildBays(
  facade: SurveyFacade,
  width: number,
  skinMap: Map<string, Skin>,
  includeSigns = true,
): {
  bays: Bay[];
  pier: string;
  fascia: string;
  plinth: string;
  recess: number;
} {
  const f = facade.appearance.features;
  const p = facade.appearance.palette;
  const wall = resolveUpperWallColor(facade);
  const accent = resolveColor(p[1] ?? p[0]);

  const rawTokens = facade.appearance.ground_floor_bays_visible_left_to_right;
  const tokens = rawTokens.length ? rawTokens : ['shutter'];

  const targetCount =
    facade.appearance.bay_sequence_complete
      ? tokens.length
      : facade.archetype_hint === 'pavilion'
      ? Math.max(1, Math.min(3, Math.round(width / 3.4)))
      : Math.max(1, Math.round(width / 3.4));

  const expanded: string[] = [];
  for (let i = 0; i < targetCount; i++) {
    expanded.push(tokens[i % tokens.length]!);
  }

  const shutterFromFeat = findFeatureColor(f, 'shutter');
  const darkLower = hasFeature(f, 'dark lower') || hasFeature(f, 'dark ground');
  const palePiers = hasFeature(f, 'pale ground piers') || hasFeature(f, 'pale piers');
  const fasciaBase = hasFeature(f, 'dark fascia')
    ? resolveColor(p.find((c) => c.toLowerCase().includes('dark') || c.toLowerCase().includes('brown')) ?? p[0])
    : wall;
  const pier =
    findFeatureColor(f, 'ground band') ??
    findFeatureColor(f, 'pier') ??
    (palePiers ? resolveColor('cream') : p[0]?.toLowerCase() === 'black' ? '#2b2c2d' : darken(fasciaBase, 0.8));
  const fascia =
    findFeatureColor(f, 'roof edge') ??
    findFeatureColor(f, 'fascia') ??
    (p[0]?.toLowerCase() === 'black' ? '#232425' : darken(pier, 0.92));
  const plinth = hasFeature(f, 'red entry steps')
    ? '#b0483b'
    : hasFeature(f, 'stepped black plinth')
      ? '#242527'
      : '#9c9589';

  const hasSteps = hasFeature(f, 'stepped black plinth') ? 2 : hasFeature(f, 'steps') ? 1 : 0;
  const roomHint: RoomKind =
    facade.id.includes('pari') || facade.id.includes('aakesh') ? 'clothes' : 'goods';

  const ratios = facade.appearance.bay_widths_ratio;
  const bayWeight = (tok: string, idx: number) => {
    if (ratios && ratios[idx] && ratios[idx]! > 0) return ratios[idx]!;
    const low = tok.toLowerCase();
    if (low.includes('stair') || low.includes('entry') || low.includes('narrow')) return 0.64;
    if (low.includes('open') || low.includes('wide') || low.includes('glazed')) return 1.32;
    return expanded.length > 2 ? (idx % 2 === 0 ? 1.14 : 0.88) : 1.0;
  };
  const weights = expanded.map((tok, i) => bayWeight(tok, i));
  const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
  const bays: Bay[] = expanded.map((tok, i) => {
    const low = tok.toLowerCase();
    const bayW = (weights[i]! * width) / weightSum;
    let kind: Bay['kind'] = 'shutter';
    let tint = shutterFromFeat ?? '#a2a7a4';
    let room: RoomKind | undefined;
    let steps = hasSteps;

    if (low.includes('blank')) {
      kind = 'blank';
    } else if (low.includes('open')) {
      kind = 'open';
      room = roomHint;
    } else if (low.includes('entry')) {
      kind = low.includes('recessed') ? 'open' : 'door';
      room = 'lobby';
      steps = Math.max(steps, 1);
    } else if (low.includes('glazed')) {
      kind = 'glass';
      tint = '#45515c';
    } else if (low.includes('obscured')) {
      kind = i % 2 === 0 ? 'shutter' : 'blank';
      tint = darkLower ? '#4a4e52' : '#9a968e';
    } else if (low.includes('shutter') || low.includes('shopfront')) {
      kind = 'shutter';
      if (low.includes('blue')) tint = '#4876a8';
      else if (low.includes('teal')) tint = '#3f8f95';
      else if (low.includes('orange')) tint = '#d47039';
      else if (low.includes('dark') || darkLower) tint = '#46494c';
      else if (shutterFromFeat) tint = shutterFromFeat;
      else if (accent !== wall && p[0]?.toLowerCase() !== 'cream') tint = '#8d928f';
    }

    const bay: Bay = { w: bayW, kind, tint };
    if (steps > 0 && kind !== 'blank') bay.steps = steps;
    if (room) bay.room = room;
    return bay;
  });

  // Ground-floor signs & canopies from JSON
  if (includeSigns) {
    const texts = facade.appearance.sign_text_visible;
    const nonRoofTexts = texts.filter(
      (t) =>
        !t.toLowerCase().includes('planet fitness') &&
        !t.toLowerCase().includes('न्यू आकेश') &&
        !t.toLowerCase().includes('gorakha hotel') &&
        !t.toLowerCase().includes('टिकटक') &&
        !t.toLowerCase().includes('sahara') &&
        !t.toLowerCase().includes('सहारा'),
    );
    if (hasFeature(f, 'dense staggered') || hasFeature(f, 'stacked fascia')) {
      // Spread verified sign texts across bays; use generic boards only where dense signage is explicitly noted.
      const extras = [art.boardRed, art.boardBlue, art.boardYellow];
      bays.forEach((b, idx) => {
        const t = nonRoofTexts[idx];
        if (t) {
          const skin = skinMap.get(`${facade.id}:${t}`);
          if (skin) b.sign = skin;
        } else if (idx % 2 === 1) {
          b.sign = extras[idx % extras.length];
        }
      });
    } else if (nonRoofTexts.length > 0 && !hasFeature(f, 'arched glazed central bay')) {
      const primaryIdx = Math.min(bays.length - 1, Math.floor(bays.length / 2));
      const skin = skinMap.get(`${facade.id}:${nonRoofTexts[0]!}`);
      if (skin && !hasFeature(f, 'stacked white-framed')) {
        bays[primaryIdx]!.sign = skin;
      }
      if (nonRoofTexts.length > 1) {
        const s2 = skinMap.get(`${facade.id}:${nonRoofTexts[1]!}`);
        const secondIdx = primaryIdx === 0 ? Math.min(bays.length - 1, 1) : 0;
        if (s2 && bays[secondIdx] && !bays[secondIdx]!.sign) bays[secondIdx]!.sign = s2;
      }
    } else if (facade.appearance.sign_text_visible.length === 0 && hasFeature(f, 'green shop fascia')) {
      const board = skinMap.get(`${facade.id}:board`);
      if (board && bays[0]) bays[0].sign = board;
    }
  }

  if (bays.length > 0) {
    if (hasFeature(f, 'striped awning')) {
      for (const b of bays) {
        if (b.kind !== 'blank') {
          b.canopy = '#3a4654';
          b.canopyStripe = '#ebe6d9';
          b.canopyDrop = 0.72;
        }
      }
    } else if (hasFeature(f, 'orange awning') || hasFeature(f, 'orange canopy')) {
      for (const b of bays) {
        b.canopy = '#d46a29';
        b.canopyDrop = 0.65;
      }
    } else if (hasFeature(f, 'horizontal canopy')) {
      const cover = hasFeature(f, 'full canopy') ? bays.length : 1;
      for (let i = 0; i < cover; i++) {
        bays[i]!.canopy = darken(fascia, 0.85);
      }
    }
  }

  const recess =
    facade.archetype_hint === 'pavilion'
      ? 0.5
      : hasFeature(f, 'deep column-fronted')
        ? 1.5
        : hasFeature(f, 'recessed')
          ? 1.3
          : 1.1;

  return { bays, pier, fascia, plinth, recess };
}

function winRow(width: number, count: number, o: Partial<Win> = {}): Win[] {
  const pad = Math.min(0.9, width * 0.1);
  const usable = Math.max(1.2, width - pad * 2);
  const step = usable / count;
  const w = Math.max(0.8, Math.min(2.8, step * 0.68));
  return Array.from({ length: count }, (_, i) => ({
    x: pad + i * step + (step - w) / 2,
    w,
    ...o,
  }));
}

function buildStoreys(
  facade: SurveyFacade,
  width: number,
  upperCount: number,
  skinMap: Map<string, Skin>,
  includeSigns = true,
): {
  floors: Storey[];
  roofSigns: SignSpec[];
  billboard?: LotSpec['billboard'];
  roofRail?: RailKind | 'none';
  roofRailColour?: string;
  extra?: (e: Elev, top: number) => void;
} {
  const f = facade.appearance.features;
  const p = facade.appearance.palette;
  const wall = resolveUpperWallColor(facade);
  const accent = resolveColor(p[1] ?? p[0]);

  const slabColor =
    findFeatureColor(f, 'slab') ??
    (p[0]?.toLowerCase() === 'black' ? '#2b2c2e' : resolveColor(p[1] ?? 'cream'));
  const railColor =
    findFeatureColor(f, 'rail') ??
    findFeatureColor(f, 'balustrade') ??
    '#52504b';
  const surroundColor =
    findFeatureColor(f, 'white-framed') ??
    (hasFeature(f, 'white-framed') || hasFeature(f, 'white-mullioned') ? '#f2f0ea' : '#d8d2c4');

  const isGlazed =
    facade.archetype_hint === 'glazed_commercial' ||
    hasFeature(f, 'dark horizontal bands') ||
    hasFeature(f, 'reflective blue glazing');
  const isBalcony =
    facade.archetype_hint === 'balcony_block' ||
    hasFeature(f, 'balcony') ||
    hasFeature(f, 'balconies');

  const glassSkin: Skin = hasFeature(f, 'blue glazing') || p[0]?.toLowerCase() === 'blue'
    ? art.blueGlass
    : p[0]?.toLowerCase() === 'black'
      ? art.darkGlass
      : art.glass;
  const glassTint = hasFeature(f, 'pink upper glazing') ? '#e8b5bd' : '#ffffff';

  const winCols = Math.max(1, Math.min(5, Math.round(width / 3.4)));
  const gridCols = hasFeature(f, 'white-mullioned') ? 3 : 2;
  const gridRows = hasFeature(f, 'white-mullioned') || hasFeature(f, 'bay windows') ? 2 : 1;
  const winFrame = hasFeature(f, 'white-mullioned') || hasFeature(f, 'white-framed') ? '#f0eee8' : '#737068';

  const floors: Storey[] = [];
  for (let i = 0; i < upperCount; i++) {
    if (hasFeature(f, 'arched glazed central bay')) {
      const sideW = Math.max(1.2, Math.min(2.5, width * 0.22));
      floors.push({
        kind: 'windows',
        slab: slabColor,
        wins: [
          { x: 0.6, w: sideW, frame: winFrame },
          { x: width - sideW - 0.6, w: sideW, frame: winFrame },
        ],
      });
      continue;
    }

    if (isGlazed) {
      const isTopSetback = i === upperCount - 1 && (p[0]?.toLowerCase() === 'black' || hasFeature(f, 'setback top'));
      if (isTopSetback && !hasFeature(f, 'setback curtain')) {
        floors.push({
          kind: 'windows',
          inset: 1.15,
          slab: '#f1efe9',
          wins: winRow(width, winCols, { frame: '#8f908a' }),
        });
      } else {
        const piers = hasFeature(f, 'vertical pilasters')
          ? [0, ...(width > 7 ? [width * 0.28, width * 0.56, width * 0.78] : [width * 0.5]), width - 0.28]
          : undefined;
        floors.push({
          kind: 'curtain',
          skin: glassSkin,
          slab: slabColor,
          inset: isTopSetback ? 1.15 : undefined,
          piers,
          pierColour: resolveColor(hasFeature(f, 'silver') ? 'silver' : 'cream'),
        });
      }
      continue;
    }

    const useTopGlazedStrip = i === upperCount - 1 && hasFeature(f, 'glazed upper strip');
    if (useTopGlazedStrip) {
      floors.push({ kind: 'curtain', skin: art.glass, slab: slabColor });
      continue;
    }

    const useWideDisplay = i === 0 && (hasFeature(f, 'display glazing') || hasFeature(f, 'band of glazed'));
    if (useWideDisplay) {
      floors.push({
        kind: 'windows',
        slab: slabColor,
        surround: surroundColor,
        shade: hasFeature(f, 'bay windows') ? wall : accent,
        wins: [{ x: 0.7, w: Math.max(1.8, width - 1.4), h: 1.5, cols: Math.max(3, Math.round(width / 1.4)), frame: winFrame }],
      });
      continue;
    }

    const topInset = i === upperCount - 1 && hasFeature(f, 'setback top') ? 1.1 : undefined;
    const useBalcony = isBalcony && (i === 0 || i % 2 === 0 || hasFeature(f, 'stacked narrow'));
    if (useBalcony) {
      const railKind: RailKind = hasFeature(f, 'wide pale balcony band') ? 'panel' : 'bars';
      floors.push({
        kind: 'balcony',
        inset: topInset,
        slab: slabColor,
        rail: railColor,
        railKind,
        wins: winRow(width, winCols, { cols: gridCols, rows: gridRows, frame: winFrame, tint: glassTint }),
      });
      continue;
    }

    floors.push({
      kind: 'windows',
      inset: topInset,
      slab: slabColor,
      surround: surroundColor,
      shade: hasFeature(f, 'bay windows') ? wall : undefined,
      wins: winRow(width, winCols, { cols: gridCols, rows: gridRows, frame: winFrame, tint: glassTint }),
    });
  }

  // Upper floor / roof signs
  const roofSigns: SignSpec[] = [];
  let billboard: LotSpec['billboard'];
  const texts = facade.appearance.sign_text_visible;

  if (includeSigns && floors.length > 0) {
    if (hasFeature(f, 'arched glazed central bay') && texts[0]) {
      const skin = skinMap.get(`${facade.id}:${texts[0]}`);
      if (skin) {
        const sw = Math.min(4.6, width * 0.42);
        floors[0]!.signs = [{ x: (width - sw) / 2, w: sw, skin, y: 0.7, h: 0.9, z: 0.28 }];
      }
    } else if (hasFeature(f, 'stacked white-framed') && texts[0]) {
      const skin = skinMap.get(`${facade.id}:${texts[0]}`);
      if (skin) {
        floors[0]!.signs = [{ x: 0.35, w: Math.max(2.5, width - 0.7), skin, y: 0.2, h: 1.0, z: 0.32 }];
      }
    } else if (hasFeature(f, 'green shop fascia')) {
      const board = skinMap.get(`${facade.id}:board`);
      if (board) {
        floors[0]!.signs = [{ x: 0.8, w: Math.max(2.5, width - 1.6), skin: board, y: 0.2, h: 0.95, z: 0.48 }];
      }
    } else if (texts.some((t) => t.toLowerCase().includes('oasis')) && texts[0]) {
      const oasisSkin = skinMap.get(`${facade.id}:${texts.find((t) => t.toLowerCase().includes('oasis'))!}`);
      if (oasisSkin) {
        floors[0]!.signs = [{ x: 0.4, w: Math.min(5.6, width - 0.8), skin: oasisSkin, y: 0.25, h: 0.85, z: 0.48 }];
      }
    } else if (hasFeature(f, 'red signboard') && texts[0]) {
      const skin = skinMap.get(`${facade.id}:${texts[0]}`);
      if (skin) {
        floors[0]!.signs = [{ x: 0.6, w: Math.min(11.0, width - 1.2), skin, y: 0.25, h: 1.05, z: 0.35 }];
      }
    } else if (texts.some((t) => t.toLowerCase().includes('न्यू आकेश') || t.toLowerCase().includes('टिकटक'))) {
      const upperTxt = texts.find((t) => t.toLowerCase().includes('न्यू आकेश') || t.toLowerCase().includes('टिकटक'))!;
      const upperSkin = skinMap.get(`${facade.id}:${upperTxt}`);
      if (upperSkin) {
        floors[0]!.signs = [{ x: 0.4, w: Math.max(2.6, width - 0.8), skin: upperSkin, y: 0.16, h: 0.86, z: 0.48 }];
      }
    } else if (hasFeature(f, 'dense staggered') && !hasFeature(f, 'stacked white-framed')) {
      const extraSkin = texts[1] ? skinMap.get(`${facade.id}:${texts[1]}`) : art.boardBlue;
      if (extraSkin) {
        const sw = Math.min(4.8, width * 0.34);
        floors[0]!.signs = [
          { x: Math.max(0.6, width * 0.56 - sw * 0.5), w: sw, skin: extraSkin, y: 0.18, h: 0.88, z: 0.36 },
        ];
      }
    } else if (texts[0] && (hasFeature(f, 'upper floor sign') || hasFeature(f, 'upper fascia'))) {
      const s = skinMap.get(`${facade.id}:${texts[0]}`);
      if (s) {
        const fi = Math.min(floors.length - 1, hasFeature(f, 'top-floor sign') ? floors.length - 1 : 1);
        floors[fi]!.signs = [{ x: 0.5, w: Math.max(2.4, width - 1.0), skin: s, y: 0.25, h: 0.85, z: 0.38 }];
      }
    }
  }

  if (includeSigns) {
    for (const t of texts) {
      if (t.toLowerCase().includes('planet fitness') || t.toLowerCase().includes('sahara') || t.toLowerCase().includes('सहारा')) {
        const skin = skinMap.get(`${facade.id}:${t}`);
        if (skin) {
          roofSigns.push({ x: 0.4, w: Math.max(3.0, width - 0.8), skin, y: 0.15, h: 1.05 });
        }
      }
    }
    if (texts.length === 0 && hasFeature(f, 'yellow-on-dark')) {
      const board = skinMap.get(`${facade.id}:board`);
      if (board) roofSigns.push({ x: 0.2, w: Math.max(2.4, width - 0.4), skin: board, y: 0.1, h: 1.15, frame: '#4e6f3a' });
    }
  }
  if (hasFeature(f, 'large rooftop board')) {
    billboard = {
      x: Math.max(0.4, width * 0.12),
      w: Math.max(3.0, Math.min(9.5, width * 0.62)),
      h: 2.8,
      skin: hasFeature(f, 'red rooftop board') ? art.boardRed : hasFeature(f, 'green rooftop board') ? art.boardGreen : art.billboardSea,
      depth: 1.8,
    };
  }

  let roofRail: RailKind | 'none' = 'panel';
  let roofRailColour = wall;
  if (hasFeature(f, 'flat parapet rail')) {
    roofRail = 'bars';
    roofRailColour = railColor;
  } else if (hasFeature(f, 'low decorative balustrade')) {
    roofRail = 'baluster';
    roofRailColour = '#ece8de';
  } else if (hasFeature(f, 'roof canopy') || hasFeature(f, 'overhanging roof') || roofSigns.length > 0) {
    roofRail = hasFeature(f, 'yellow-on-dark') ? 'none' : 'bars';
    roofRailColour = '#cfd3d4';
  }

  const extra = (e: Elev, top: number) => {
    if (hasFeature(f, 'raised forecourt') && hasFeature(f, 'low decorative balustrade')) {
      const gap = Math.min(2.2, e.W * 0.24);
      const wing = (e.W - gap) / 2;
      if (wing > 0.6) {
        e.railing(-0.2, 0.22, 2.4, wing, 0.82, '#ece8de', 'baluster');
        e.railing(wing + gap + 0.2, 0.22, 2.4, wing, 0.82, '#ece8de', 'baluster');
        e.solid(-0.2, 2.3, wing, 0.2, 0, 1.0);
        e.solid(wing + gap + 0.2, 2.3, wing, 0.2, 0, 1.0);
      }
      e.box(0, top - 0.15, -0.6, e.W, 0.28, 0.7, findFeatureColor(f, 'roof edge') ?? '#b0483b');
    }
    if (hasFeature(f, 'round logo')) {
      const lx = e.W * 0.78;
      const ly = Math.min(top - 1.4, Math.max(5.0, top * 0.74));
      e.discLogo(lx, ly, -0.05, 0.65, '#1b1c1d', '#dcd8cc');
    }
    if (hasFeature(f, 'rounded glazed bay') && e.W > 5 && upperCount >= 2) {
      e.curvedBay(e.W * 0.5, 4.0, 0.05, 1.25, Math.max(3, top - 4.5), '#d9d6cf');
    }
    if (hasFeature(f, 'narrow arched glazed central bay') && e.W > 6) {
      const cw = Math.min(4.0, e.W * 0.36);
      const cx = (e.W - cw) / 2;
      e.glass(cx, 4.5, -0.05, cw, Math.max(2.5, top - 4.42), 3, Math.max(2, upperCount), art.glass, '#dfe5ea', '#7fa9d6');
      for (const px of [cx - 0.3, cx + cw]) e.box(px, 3.5, -0.18, 0.3, top - 3.3, 0.4, '#f2f0eb');
      e.box(cx - 0.3, top + 0.08, -0.18, cw + 0.6, 0.85, 0.36, '#f2f0eb');
      e.arch(cx - 0.3, top + 0.93, -0.18, cw + 0.6, 1.15, '#f2f0eb', 0.36, '#7fa9d6');
    }
    if (hasFeature(f, 'arched openings') && !hasFeature(f, 'narrow arched glazed central bay')) {
      const aw = Math.min(3.2, e.W * 0.54);
      const ax = (e.W - aw) / 2;
      for (let k = 0; k < Math.min(2, upperCount); k++) {
        const ay = 3.5 + k * 3.0 + 2.1;
        if (ay < top - 0.3) e.arch(ax, ay, -0.25, aw, 0.6, '#f2e1cf');
      }
    }
    if (hasFeature(f, 'white triangular trim') && upperCount >= 1) {
      e.diagonalTrim(0.6, 5.4, 0.12, Math.max(2, e.W - 1.2), 0.75, Math.round(e.W / 1.4), '#f2f0ea');
    }
    if (hasFeature(f, 'black-framed white panel')) {
      e.billboardPanel(0.28, 5.4, -0.04, e.W - 0.56, Math.max(2.6, top - 5.2), 0.36, '#1c1e20', '#eae6dc');
    }
    if (hasFeature(f, 'corrugated terrace shed') || hasFeature(f, 'pitched roof crown')) {
      const roofCol = findFeatureColor(f, 'roof') ?? '#3e5466';
      e.trussRoof(0.18, top, -1.6, e.W - 0.36, 2.1, 2.2, roofCol, '#36383b');
    }
    if (hasFeature(f, 'vertical blade sign')) {
      const bladeTxt = texts.find((t) => t.toLowerCase().includes('gorakha hotel') || t.toLowerCase().includes('nic')) ?? texts[0];
      const bSkin = bladeTxt ? skinMap.get(`${facade.id}:${bladeTxt}`) : undefined;
      if (bSkin) {
        e.bladeSign(e.W - 0.25, 5.2, 0.15, 1.0, Math.min(5.2, top - 5.2), bSkin, '#2d2c2a');
      }
    }
    if (hasFeature(f, 'projecting overhang canopy')) {
      e.box(-0.25, top + 0.08, -0.4, e.W + 0.5, 0.22, 2.5, '#3b4147');
    } else if (hasFeature(f, 'projecting roof canopy') || hasFeature(f, 'overhanging roof') || hasFeature(f, 'roof canopy')) {
      e.box(-0.15, top + 0.05, -0.4, e.W + 0.3, 0.18, 1.25, slabColor);
    }
  };

  return { floors, roofSigns, billboard, roofRail, roofRailColour, extra };
}

// Photo-specific cladding. Generate the panes and seams in geometry rather than using the reference image.
function gorkhaGlass(e: Elev, ground: number, top: number, side: boolean) {
  const W = e.W;
  const start = ground + 0.12;
  const rows = Math.max(4, Math.round((top - start) / 1.05));
  const columns = Math.max(5, Math.round(W / (side ? 1.18 : 0.77)));
  const pane = (W - 0.12) / columns;
  const row = (top - start - 0.24) / rows;
  const colors = side
    ? ['#617587', '#6d8296', '#8293a2', '#768792']
    : ['#8b9ca6', '#a2b5bf', '#becace', '#a0b5c3', '#becaca'];
  const projection = (u: number) => {
    if (side) return 0.09;
    const centre = Math.max(0, 1 - Math.abs(u - 0.50) / 0.34);
    return 0.07 + 0.56 * Math.sin(centre * Math.PI / 2);
  };
  for (let c = 0; c < columns; c++) {
    const x0 = 0.06 + c * pane, x1 = x0 + pane;
    const z0 = projection(c / columns), z1 = projection((c + 1) / columns);
    for (let r = 0; r < rows; r++) {
      const y = start + r * row;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([
        x0, y, z0, x1, y, z1, x1, y + row, z1,
        x0, y, z0, x1, y + row, z1, x0, y + row, z0,
      ], 3));
      g.computeVertexNormals();
      e.put(g, colors[(c * 3 + r * 7 + Math.floor((r + c * 0.6) / 4)) % colors.length]!, 'glazing');
      const seam = new THREE.BoxGeometry(Math.hypot(pane, z1 - z0), 0.028, 0.04)
        .rotateY(-Math.atan2(z1 - z0, pane))
        .translate((x0 + x1) / 2, y, (z0 + z1) / 2 + 0.018);
      e.put(seam, '#70818b');
    }
    e.box(x0 - 0.02, start, z0 - 0.012, 0.041, rows * row, 0.085, c % 4 === 0 ? '#88949b' : '#516477');
  }
  e.box(0, ground - 0.14, -0.03, W, 0.57, side ? 0.23 : 0.72, '#355777');
  for (let c = 0; c < columns; c++) {
    const x = c * W / columns;
    const z = projection((c + 0.5) / columns);
    e.box(x, top - 0.35, -0.12, W / columns + 0.015, 0.19, z + 0.20, '#aeb7b7');
    e.box(x, top - 0.17, -0.12, W / columns + 0.015, 0.55, z + 0.15, '#8b999a');
  }
  if (!side) {
    e.box(0.22, top, -2.65, W * 0.30, 2.3, 2.2, '#77868f');
    e.box(0.12, top + 2.3, -2.75, W * 0.33, 0.15, 2.4, '#aeb7b7');
    e.railing(0.16, top + 0.4, 0.05, W - 0.32, 0.55, '#bbc2c0', 'baluster');
  }
}

function cornerArcadeDetails(e: Elev, top: number, side: boolean, studySign?: Skin) {
  const W = e.W;
  // Thin floor edges and balcony rails wrap the corner above the recessed shops.
  for (let floor = 0; floor < 3; floor++) {
    const y = top - (3 - floor) * (top - 3.6) / 3;
    e.box(0.04, y + 0.08, 0.15, W - 0.08, 0.19, 0.59, '#668788');
    e.railing(W * 0.05, y + 0.29, 0.66, W * (side ? 0.8 : 0.68), 0.66, '#b2c0b5', 'bars');
    const bays = side ? 7 : 8;
    for (let b = 0; b < bays; b++) {
      const span = W / bays;
      e.glass(span * (b + 0.12), y + 0.66, 0.09, span * (b % 3 === 1 ? 0.81 : 0.69), 1.64, 2, 2,
        art.glass, '#d1d9d5', b % 3 ? '#80949a' : '#b6c6cb');
      if ((floor + b * 3) % 7 === 0) {
        e.box(span * (b + 0.58), y + 0.48, 0.27, 0.66, 0.41, 0.3, '#b7bdb5');
        e.box(span * (b + 0.64), y + 0.54, 0.56, 0.3, 0.27, 0.03, '#677172');
      }
    }
  }
  // The reference shows a low, thin shelter rather than a thick black roof cap.
  e.box(0, top + 0.18, -2.45, W, 0.12, 3.04, '#535e60');
  for (const x of [W * 0.1, W * 0.51, W * 0.9]) e.box(x, top - 0.42, 0.42, 0.08, 0.6, 0.08, '#63716d');
  if (studySign) e.sign(W * 0.34, 7.26, 0.77, Math.min(6.2, W * 0.46), 1.45, studySign, '#bbb9ad');
}

function compileFaceSpec(
  facade: SurveyFacade,
  lot: Lot,
  dir: readonly [number, number],
  hint: readonly [number, number] | undefined,
  row: string | undefined,
  upperCount: number,
  skinMap: Map<string, Skin>,
  mode: 'observed' | 'observed_secondary' | 'plain' = 'observed',
): FaceSpec {
  const f = lot.face(dir, hint, 0.72);
  if (mode === 'plain') {
    const p = facade.appearance.palette;
    const wall = resolveUpperWallColor(facade);
    return {
      dir,
      hint,
      minDot: 0.72,
      row,
      recess: 0.3,
      pier: darken(wall, 0.82),
      bays: [{ w: f.width, kind: 'blank' }],
      floors: Array.from({ length: upperCount }, () => ({
        kind: 'blank' as const,
        slab: resolveColor(p[1] ?? p[0]),
      })),
    };
  }
  const includeSigns = mode !== 'observed_secondary';
  const groundBuilt = buildBays(facade, f.width, skinMap, includeSigns);
  const upperBuilt = buildStoreys(facade, f.width, upperCount, skinMap, includeSigns);
  const section = facade.appearance.section;
  if (section) {
    groundBuilt.recess = section.recess ?? groundBuilt.recess;
    upperBuilt.floors = section.floors.slice(0, upperCount).map((floor, i) => {
      const { kind, inset, span, bays = 2, tint, trim } = floor;
      const width = span ? f.width * (span[1] - span[0]) : f.width;
      const bayWidth = width / bays;
      return {
        kind, inset, span, slab: trim ?? '#b7aa96',
        skin: tint === 'blue' ? art.blueGlass : tint === 'dark' ? art.darkGlass : art.glass,
        rail: trim ?? '#817f75',
        railKind: hasFeature(facade.appearance.features, 'balustrade') ? 'baluster' : 'bars',
        signs: upperBuilt.floors[i]?.signs,
        piers: kind === 'frame' ? Array.from({ length: bays + 1 }, (_, k) => Math.min(width - 0.28, bayWidth * k)) : undefined,
        pierColour: trim,
        wins: kind === 'windows' || kind === 'balcony'
          ? Array.from({ length: bays }, (_, k) => ({
            x: bayWidth * (k + 0.12), w: bayWidth * 0.76,
            sill: kind === 'balcony' ? 0.55 : 0.72, h: Math.min(floor.height - 1.05, 1.85),
            cols: bayWidth < 2 ? 2 : 3, rows: 2, frame: trim, tint: tint && resolveColor(tint),
          }))
          : undefined,
      };
    });
    if (section.roof && includeSigns) {
      const roof = section.roof;
      const details = upperBuilt.extra;
      upperBuilt.roofRail = 'none';
      upperBuilt.extra = (e, top) => {
        details?.(e, top);
        const crown = section.floors.at(-1);
        const [start, end] = crown?.span ?? [0, 1];
        const x = e.W * start;
        const width = e.W * (end - start);
        const front = -(crown?.inset ?? 0.2) + 0.23;
        const depth = Math.min(roof.depth, lot.depthAt(e.face, e.face.width * (start + end) / 2) + front - 0.25);
        if (depth < 0.9) return;
        if (roof.kind === 'twin-gable') {
          e.gabledShelter(x, top, front - depth, width / 2, depth, roof.rise, roof.colour);
          e.gabledShelter(x + width / 2, top, front - depth, width / 2, depth, roof.rise, roof.colour);
        } else {
          e.trussRoof(x + 0.1, top, front - depth, width - 0.2, roof.rise, depth, roof.colour);
        }
      };
    }
  }

  if (facade.id === 'gorkha_department_store') {
    const sign = skinMap.get(`${facade.id}:GORAKHA DEPARTMENT STORE`);
    groundBuilt.bays = includeSigns ? [
      { w: f.width * 0.16, kind: 'glass', tint: '#41494d', steps: 5 },
      { w: f.width * 0.68, kind: 'open', room: 'lobby', steps: 5 },
      { w: f.width * 0.16, kind: 'glass', tint: '#41494d', steps: 5 },
    ] : [{ w: f.width, kind: 'blank' }];
    groundBuilt.pier = '#625b54';
    groundBuilt.fascia = '#693921';
    groundBuilt.plinth = '#353232';
    groundBuilt.recess = includeSigns ? section?.recess ?? 1.6 : 0.15;
    upperBuilt.floors = [];
    upperBuilt.roofRail = 'none';
    upperBuilt.extra = (e, top) => {
      const g = section?.ground ?? 3.78;
      gorkhaGlass(e, g, top, !includeSigns);
      if (includeSigns) {
        e.box(0, g - 0.58, -0.05, e.W, 0.58, 0.68, '#8b6d43');
        if (sign) e.sign(0.1, g - 0.76, 0.61, e.W - 0.2, 0.60, sign, '#73351e');
      }
    };
  } else if (facade.id === 'aakesh_arcade') {
    groundBuilt.bays = [
      { w: f.width * 0.22, kind: 'open', room: 'clothes', canopy: '#666f63' },
      { w: f.width * 0.17, kind: 'shutter', tint: '#5c6558', canopy: '#a09a6f' },
      { w: f.width * 0.23, kind: 'glass', tint: '#71817f' },
      { w: f.width * 0.25, kind: 'open', room: 'goods', canopy: '#718380' },
      { w: f.width * 0.13, kind: 'shutter', tint: '#747669' },
    ];
    const label = skinMap.get(`${facade.id}:न्यू आकेश कलेक्सन`);
    if (label && includeSigns) groundBuilt.bays[0]!.sign = label;
    groundBuilt.pier = '#8c9686';
    groundBuilt.fascia = '#626f68';
    upperBuilt.floors = Array.from({ length: upperCount }, () => ({ kind: 'blank', inset: 0.13, slab: '#668788' }));
    upperBuilt.roofRail = 'none';
    upperBuilt.extra = (e, top) => cornerArcadeDetails(e, top, !includeSigns,
      includeSigns ? skinMap.get(`${facade.id}:Study in Canada`) : undefined);
  } else if (facade.id === 'planet_fitness_west') {
    const sign = skinMap.get(`${facade.id}:PLANET FITNESS & SPA`);
    upperBuilt.roofSigns = [];
    if (sign && upperBuilt.floors.length) {
      upperBuilt.floors[upperBuilt.floors.length - 1]!.signs = [
        { x: f.width * 0.08, w: f.width * 0.84, skin: sign, y: 2.04, h: 0.56, z: -0.23 },
      ];
    }
    const detail = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      detail?.(e, top);
      e.box(0.03, top - 2.93, -0.32, e.W - 0.06, 0.29, 0.71, '#315779');
      e.box(0.03, top - 2.68, 0.29, e.W - 0.06, 0.07, 0.16, '#668bab');
    };
  } else if (facade.id === 'fitness_south') {
    // The dark bays end at the surveyed wall depth. Their connection to the interior is unknown.
    groundBuilt.recess = 2.05;
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'shutter', tint: '#474b4a' },
      { w: f.width * 0.38, kind: 'recess', tint: '#302d28' },
      { w: f.width * 0.34, kind: 'recess', tint: '#393630' },
    ];
    const sign = skinMap.get(`${facade.id}:PLANET FITNESS & SPA`);
    upperBuilt.roofSigns = [];
    if (sign && upperBuilt.floors.length) {
      upperBuilt.floors[upperBuilt.floors.length - 1]!.signs = [
        { x: f.width * 0.08, w: f.width * 0.84, skin: sign, y: 2.13, h: 0.48, z: -0.13 },
      ];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      e.billboardPanel(e.W * 0.04, top - 0.04, -0.86, e.W * 0.43, 1.62, 0.26, '#a84e43', '#9b774e');
      e.billboardPanel(e.W * 0.52, top - 0.04, -0.86, e.W * 0.45, 1.44, 0.26, '#a84e43', '#9b774e');
    };
  } else if (facade.id === 'oasis_fitness') {
    // Its sign is on the upper frontage, not repeated on a ground-floor bay.
    for (const bay of groundBuilt.bays) bay.sign = undefined;
    const previousExtra = upperBuilt.extra;
    const board = skinMap.get(`${facade.id}:HONGSHI`);
    const sign = skinMap.get(`${facade.id}:OASIS FITNESS`);
    for (const floor of upperBuilt.floors) floor.signs = undefined;
    if (sign && upperBuilt.floors[1]) {
      upperBuilt.floors[1].signs = [
        { x: f.width * 0.06, w: f.width * 0.88, skin: sign, y: 0.08, h: 0.52, z: -0.16, frame: '#302d27' },
      ];
    }
    upperBuilt.extra = (e, top) => {
      previousExtra?.(e, top);
      e.box(-0.06, top - 0.19, -1.05, e.W + 0.12, 0.28, 1.38, '#c16339');
      e.box(0.04, top - 2.67, -0.74, e.W - 0.08, 0.53, 0.69, '#302d27');
      for (const x of [0.1, e.W - 0.23]) e.box(x, top - 2.38, -0.2, 0.13, 2.19, 0.28, '#b66a42');
      if (!board) return;
      const w = Math.min(e.W * 0.9, 7.5);
      const x = (e.W - w) / 2;
      e.box(x + w * 0.16, top, -1.1, 0.12, 1.1, 0.12, '#68615b');
      e.box(x + w * 0.84, top, -1.1, 0.12, 1.1, 0.12, '#68615b');
      e.sign(x, top + 0.8, -1.0, w, 1.55, board, '#d34c36');
    };
  } else if (facade.id === 'south_left_06_glazed_tower' && section) {
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      const base = section.ground - 0.05;
      for (const x of [0.11, 0.43, 0.77]) {
        e.box(e.W * x, base, -0.29, e.W * 0.09, top - base, 0.63, '#c7c9c2');
      }
      e.box(e.W * 0.20, base, -0.30, e.W * 0.23, top - base, 0.54, '#294867');
      e.box(e.W * 0.23, base, 0.24, e.W * 0.03, top - base, 0.035, '#697d87');
    };
  } else if (facade.id === 'south_left_07_white_block') {
    for (const bay of groundBuilt.bays) bay.sign = undefined;
    const sign = skinMap.get(`${facade.id}:PRIME BANK`);
    if (sign && upperBuilt.floors.length) {
      for (const floor of upperBuilt.floors) floor.signs = undefined;
      upperBuilt.floors[0]!.signs = [
        { x: f.width * 0.1, w: f.width * 0.8, skin: sign, y: 0.3, h: 0.65, z: 0.48 },
      ];
    }
  } else if (facade.id === 'west_work_and_study' && section) {
    const detail = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      detail?.(e, top);
      for (const u of [0.01, 0.31, 0.68, 0.95]) {
        e.box(e.W * u, section.ground - 0.04, -0.20, e.W * 0.045,
          top - section.ground + 0.18, 0.39, '#d0ccc1');
      }
    };
  }
  return {
    dir,
    hint,
    minDot: 0.72,
    row,
    recess: groundBuilt.recess,
    drawGround: facade.id !== 'gorkha_department_store' || includeSigns,
    fullWidthSteps: facade.id === 'gorkha_department_store' && includeSigns ? 5 : undefined,
    pier: groundBuilt.pier,
    fascia: groundBuilt.fascia,
    plinth: groundBuilt.plinth,
    bays: groundBuilt.bays,
    floors: upperBuilt.floors,
    roofRail: upperBuilt.roofRail,
    roofRailColour: upperBuilt.roofRailColour,
    roofSigns: upperBuilt.roofSigns,
    extra: upperBuilt.extra,
  };
}

function resolveHeightPlan(facades: readonly SurveyFacade[], record: BuildingRecord): {
  ground: number;
  levels: number[];
} {
  const section = facades[0]?.appearance.section;
  if (section) return { ground: section.ground, levels: section.floors.map((floor) => floor.height) };
  if (facades[0]?.archetype_hint === 'corner_garden') {
    return { ground: 0.31, levels: [] };
  }
  const observedStoreys = facades
    .map((f) => f.appearance.visible_storeys)
    .find((n): n is number => typeof n === 'number' && n > 0);
  const floorCount = observedStoreys ?? Math.max(1, record.floors || facades[0]?.appearance.map_estimate?.floors || 1);
  const measuredH = record.h || facades[0]?.appearance.map_estimate?.height_m || 0;
  const minPhotoH = observedStoreys ? observedStoreys * 3.1 : 3.2;
  const totalH = Math.max(3.2, measuredH, minPhotoH);
  if (floorCount <= 1) {
    return { ground: Math.min(4.0, totalH), levels: [] };
  }
  const ground = Math.min(3.8, Math.max(3.1, totalH / floorCount + 0.35));
  const upperCount = floorCount - 1;
  const upperH = Math.max(2.7, (totalH - ground) / upperCount);
  return {
    ground,
    levels: Array.from({ length: upperCount }, () => upperH),
  };
}

function cornerGardenSpec(id: string, primary: SurveyFacade, ring: Ring): LotSpec {
  const lot = new Lot(ring);
  const edges = lot.edges();
  const gardenExtra = (e: Elev, top: number) => {
    const soil = lot.ring.reduce((p, _point, k) => edges[k]!.behind(p, 0.28), lot.ring);
    e.B.extrude(soil.length >= 3 ? soil : lot.ring, top + 0.02, top + 0.19, '#55563d');
    for (const edge of edges) {
      const rail = new Elev(edge, e.B, e.col);
      rail.solid(0, -0.2, edge.width, 0.15, 0, top + 0.72);
      rail.railing(0.09, top + 0.06, -0.13, edge.width - 0.18, 0.72, '#2f5549', 'lattice');
    }
    for (const [i, tx, tz, tall] of [
      [0, -27.3, -27.4, 0], [1, -23.7, -24.4, 1], [2, -20.7, -27.0, 0],
      [3, -15.1, -23.9, 0], [4, -29.1, -30.9, 0],
    ] as const) {
      const p = new THREE.Vector2(tx, tz).sub(e.face.a);
      const x = p.dot(e.face.dir) / e.scale, z = p.dot(e.face.out);
      const h = tall ? 3.45 : 1.45 + i * 0.10;
      if (tall) {
        e.cylinder(x, top + 0.15, z, 1.02, 0.42, '#785747', 16);
        e.cylinder(x, top + 0.55, z, 1.08, 0.11, '#8c7a68', 16);
        e.cylinder(x, top + 0.65, z, 0.88, 0.018, '#514936', 16);
      }
      e.cylinder(x, top + (tall ? 0.65 : 0.13), z, tall ? 0.19 : 0.09, h, '#494639', 8);
      for (let j = 0; j < (tall ? 10 : 6); j++) {
        const a = j * 2.39 + i * 0.47;
        const l = tall ? 1.56 : 0.58;
        const width = tall ? 1.22 : 0.48;
        const g = new THREE.DodecahedronGeometry(1, 1)
          .scale(width, tall ? 0.9 : 0.86, width * 0.9)
          .rotateY(a)
          .translate(x + Math.cos(a) * l, top + h + 0.44 + (j % 3) * 0.52, z + Math.sin(a) * l);
        e.put(g, ['#3c5634', '#53623b', '#637547', '#4a6340'][((i + j) % 4)]!);
      }
    }
  };
  return {
    id, name: primary.id, ground: 0.31, levels: [],
    wall: '#4a8f87', sideWall: '#3d8079', parapet: 0,
    faces: edges.map((edge, i) => ({
      dir: [edge.out.x, edge.out.y], hint: [edge.a.x, edge.a.y],
      minDot: 0.97, recess: 0, pier: '#4a8f87', fascia: '#4a8f87',
      bays: [{ w: edge.width, kind: 'blank' }], floors: [], roofRail: 'none',
      extra: i === 0 ? gardenExtra : undefined,
    })),
  };
}

function buildLotSpecForGroup(
  id: string,
  facades: SurveyFacade[],
  record: BuildingRecord,
  ring: Ring,
  config: SurveyConfigDoc,
  skinMap: Map<string, Skin>,
  clip?: readonly (readonly [number, number, number])[],
  splitRow?: string,
  splitSideDirs?: readonly (readonly [number, number])[],
  splitFaces?: readonly SplitFaceOverride[],
): LotSpec {
  const primary = facades[0]!;
  if (primary.archetype_hint === 'corner_garden' && !clip) {
    return cornerGardenSpec(id, primary, ring);
  }
  const lot = new Lot(ring, clip);
  const { ground, levels } = resolveHeightPlan(facades, record);
  const wall = primary.id === 'gorkha_department_store' ? '#52697b'
    : primary.id === 'aakesh_arcade' ? '#648582' : resolveUpperWallColor(primary);
  const sideWall = darken(wall, 0.92);

  const faces: FaceSpec[] = [];
  if (splitFaces && splitFaces.length > 0) {
    for (const sf of splitFaces) {
      const fSrc = (sf.facadeId ? facades.find((item) => item.id === sf.facadeId) : undefined) ?? primary;
      faces.push(
        compileFaceSpec(
          fSrc,
          lot,
          sf.dir,
          sf.hint,
          sf.row ?? splitRow,
          levels.length,
          skinMap,
          sf.mode ?? 'observed',
        ),
      );
    }
  } else {
    for (const facade of facades) {
      const cornerRule = config.candidateReview.cornerFaces[facade.id];
      if (cornerRule && !clip) {
        faces.push(
          compileFaceSpec(
            facade,
            lot,
            cornerRule.primaryDir,
            cornerRule.primaryHint,
            cornerRule.row,
            levels.length,
            skinMap,
          ),
        );
        for (const extra of cornerRule.extraDirs) {
          faces.push(
            compileFaceSpec(
              facade,
              lot,
              extra.dir,
              extra.hint,
              extra.row,
              levels.length,
              skinMap,
              extra.mode,
            ),
          );
        }
      } else {
        const dir = streetDirection(facade.approach, facade.side);
        const row = splitRow ?? `${facade.approach}-${facade.side}`;
        faces.push(compileFaceSpec(facade, lot, dir, undefined, row, levels.length, skinMap));
        if (splitSideDirs) {
          for (const sdir of splitSideDirs) {
            const mode = facade.appearance.section ? 'observed_secondary' : 'observed';
            faces.push(compileFaceSpec(facade, lot, sdir, undefined, undefined, levels.length, skinMap, mode));
          }
        }
      }
    }
  }

  let billboard: LotSpec['billboard'];
  const billboardSrc = facades.find((fc) => hasFeature(fc.appearance.features, 'large rooftop board'));
  if (billboardSrc && faces[0]) {
    const w = lot.face(faces[0].dir, faces[0].hint, faces[0].minDot ?? 0.72).width;
    billboard = {
      x: Math.max(0.4, w * 0.18),
      w: Math.max(3.0, Math.min(9.0, w * 0.45)),
      h: 2.8,
      skin: hasFeature(billboardSrc.appearance.features, 'red rooftop board') ? art.boardRed : art.billboardSea,
      depth: 2.0,
    };
    if (primary.id === 'planet_fitness_west') {
      billboard = { ...billboard, x: w * 0.065, w: w * 0.87, depth: 1.45 };
    }
  }

  return {
    id,
    name: primary.id,
    clip,
    ground,
    levels,
    wall,
    sideWall,
    fullUpperShell: primary.id === 'gorkha_department_store',
    topFloorClip: primary.id === 'gorkha_department_store' ? [[-1, 0, 22.9]] : undefined,
    plainReturns: Boolean(primary.appearance.section),
    parapet: primary.appearance.section?.parapet ?? (primary.archetype_hint === 'pavilion' ? 0.85 : 0.95),
    faces,
    billboard,
  };
}

export function compileSurveyLots(
  buildings: BuildingRecord[],
  survey: ChowkSurveyDoc,
  config: SurveyConfigDoc,
): { spec: LotSpec; record: BuildingRecord; ring: Ring }[] {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const signs = collectDynamicSigns(survey, config);
  const skinMap = allocateSignSkins(signs);

  const activeFacades = survey.facades.filter((f) => isFacadeActive(f, config));
  const byBuilding = new Map<string, SurveyFacade[]>();
  for (const f of activeFacades) {
    const bid = f.match.building_id;
    const list = byBuilding.get(bid) ?? [];
    list.push(f);
    byBuilding.set(bid, list);
  }

  const out: { spec: LotSpec; record: BuildingRecord; ring: Ring }[] = [];
  for (const [bid, facades] of byBuilding) {
    const record = byId.get(bid);
    const prefix = bid.slice(0, 8);
    const ring = config.candidateReview.frontageRings?.[prefix] ?? record?.polys[0]?.[0];
    if (!record || !ring || isProtectedBuildingId(bid, config, record.lm)) continue;
    const splits = config.candidateReview.splits[prefix];
    if (splits && splits.length > 0) {
      for (const split of splits) {
        const subFacade = facades.find((f) => f.id === split.facadeId);
        if (!subFacade) continue;
        // The split's own facade controls its mass and materials; the other
        // facades are available only for explicitly mapped secondary faces.
        const groupFacades = split.faces?.length && prefix === '1dcdb25e'
          ? [subFacade, ...facades.filter((f) => f !== subFacade)]
          : split.faces?.length ? facades : [subFacade];
        out.push({
          spec: buildLotSpecForGroup(
            `${prefix}-${split.facadeId}`,
            groupFacades,
            record,
            ring,
            config,
            skinMap,
            split.clip,
            split.row,
            split.sideDirs,
            split.faces,
          ),
          record,
          ring,
        });
      }
      continue;
    }

    out.push({
      spec: buildLotSpecForGroup(prefix, facades, record, ring, config, skinMap),
      record,
      ring,
    });
  }
  return out;
}
