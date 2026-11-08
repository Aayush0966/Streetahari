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
  lavender: '#c5c0ce',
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

  // Rooftop brand boards keep their own colours even when the shop signs on the same
  // facade are yellow-on-dark (Oasis Fitness: red HONGSHI board, Oct 2022 panoramas).
  if (lowText.includes('hongshi')) {
    return { bg: '#c8342a', fg: '#ffffff' };
  }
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
  if (lowText.includes('xiaomi')) {
    return { bg: '#f4f2ee', fg: '#e2622b', border: '#e2622b' };
  }
  if (lowText.includes('jaymapal')) {
    return { bg: '#b51f28', fg: '#ffffff', border: '#f1d35a' };
  }
  if (lowText === 'luminous') {
    return { bg: '#f3f1ec', fg: '#1d3f8c' };
  }
  if (lowText === 'to-let') {
    return { bg: '#ffffff', fg: '#c32026', border: '#2a5ea8' };
  }
  if (lowText.includes('planet fitness')) {
    return { bg: '#222422', fg: '#ebc43f' };
  }
  if (lowText.includes('denim')) {
    return { bg: '#1e2124', fg: '#f0cf4b', border: '#27599d' };
  }
  if (lowText.includes('rct')) {
    return { bg: '#ebe7de', fg: '#b82824', border: '#2c2e30' };
  }
  if (lowText.includes('cloth house')) {
    return { bg: '#eceaf5', fg: '#392e7d', border: '#4b3f96' };
  }
  if (lowText.includes('hotel management')) {
    return { bg: '#eef3f9', fg: '#1e5aa8', border: '#2b6cb8' };
  }
  if (lowText.includes('हरिसिद्धि') || lowText.includes('muskan') || lowText.includes('शिलालेख')) {
    return { bg: '#e8d044', fg: '#1f2326', border: '#c48f20' };
  }
  if (lowText.includes('harisiddhi')) {
    return { bg: '#dfd0a2', fg: '#4c3a25', border: '#755c3c' };
  }
  if (lowText.includes('gayatri') || lowText.includes('nail art') || lowText.includes('unleash')) {
    return { bg: '#191b1d', fg: '#f4f2ec' };
  }
  if (lowText.includes('लक्ष्मी वस्त्रालय')) {
    return { bg: '#b7db48', fg: '#1e4c2a' };
  }
  if (lowText.includes('डि. एश.')) {
    return { bg: '#1e4e9b', fg: '#ffffff', border: '#ebd048' };
  }
  if (lowText.includes('s.t. carpet') || lowText.includes('saima') || lowText.includes('japan')) {
    return { bg: '#f3f1eb', fg: '#b52924', border: '#2b6a48' };
  }
  if (lowText.includes('आरुष')) {
    return { bg: '#3e2d24', fg: '#ecd7ac' };
  }
  if (lowText.includes('konka')) {
    return { bg: '#cfc8b8', fg: '#5b5346' };
  }
  if (lowText.includes('सगुन') || lowText.includes('जयपुर')) {
    return { bg: '#c82b20', fg: '#ffffff', border: '#eed152' };
  }
  if (lowText.includes('अटल फार्मेसी') || lowText.includes('goldstar') || lowText.includes('न्यू इन्द्र')) {
    return { bg: '#2056a2', fg: '#ffffff', border: '#dce4ef' };
  }
  if (lowText.includes('sigma abroad')) {
    return { bg: '#e6ea46', fg: '#1e2c52', border: '#21549e' };
  }
  if (lowText.includes('global study')) {
    return { bg: '#dce3dc', fg: '#1f5732', border: '#8cb840' };
  }
  if (lowText.includes('garima')) {
    return { bg: '#2a9cb8', fg: '#ffffff', border: '#e8f4f8' };
  }
  if (lowText.includes('samsung')) {
    return { bg: '#16386e', fg: '#ffffff' };
  }
  if (lowText === 'all it solution') {
    return { bg: '#e5e1d8', fg: '#27416e', border: '#3c5581' };
  }
  if (lowText.includes('aramex')) {
    return { bg: '#f2f0eb', fg: '#d43628', border: '#75787b' };
  }
  if (lowText.includes('new dolly') || lowText.includes('औषधी पसल') || lowText.includes('डल्फिन फार्मेसी') || lowText.includes('fuji institute')) {
    return { bg: '#277045', fg: '#ffffff', border: '#e5eee8' };
  }
  if (lowText.includes('lmc')) {
    return { bg: '#1b1d1f', fg: '#e86820', border: '#5c5e60' };
  }
  if (lowText.includes('m collection')) {
    return { bg: '#212326', fg: '#f4f0e8', border: '#8f4d5e' };
  }
  if (lowText.includes('हिमाल औषधी') || lowText.includes('सोहन कुर्ता') || lowText.includes('इटहरी गहना') || lowText.includes('अष्टलक्ष्मी') || lowText.includes('drown momo') || lowText.includes('शुभलक्ष्मी') || lowText.includes('गृहलक्ष्मी') || lowText.includes('लक्ष्मी भण्डार') || lowText.includes('स्वर्ण लक्ष्मी') || lowText.includes('ॐ आभूषण') || lowText.includes('बुद्ध सुब्बा') || lowText.includes('डाइमण्ड') || lowText.includes('न्यू बजरंग')) {
    return { bg: '#b82824', fg: '#f8f0d8', border: '#ecd058' };
  }
  if (lowText.includes('शंकर ज्वेलर्स')) {
    return { bg: '#221814', fg: '#f4d25a', border: '#b83226' };
  }
  if (lowText.includes('फुजि एकेडेमी') || lowText.includes('golden') || lowText.includes('न्यू गणेश') || lowText.includes('मनकामना') || lowText.includes('कुसुम')) {
    return { bg: '#ecd244', fg: '#1e2c52', border: '#b82c26' };
  }
  if (lowText.includes('पप्पु टेलर्स') || lowText.includes('म म कर्नर')) {
    return { bg: '#f2efe8', fg: '#b52822', border: '#316a46' };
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
    if (hasFeature(f, 'black-framed white panel') && !hasFeature(f, 'corner led screen')) {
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

function saharaRooftopFrame(e: Elev, top: number) {
  const x = 0.13;
  const width = e.W - 0.26;
  const y = top + 0.76;
  const height = 3.5;
  const rim = 0.32;
  const green = '#397e70';
  const z = 0.45;

  e.box(x, y, -0.56, width, height, 0.71, '#495250');
  e.glass(
    x + rim, y + rim, z + 0.01, width - 2 * rim, height - 2 * rim,
    Math.max(5, Math.round(width / 0.9)), 4, art.glass, '#32383c', '#8f9598',
  );
  for (const edge of [x, x + width - rim]) {
    e.box(edge, y, z - 0.44, rim, height, 0.56, green);
  }
  for (const edge of [y, y + height - rim]) {
    e.box(x, edge, z - 0.44, width, rim, 0.56, green);
  }
  for (const position of [0.08, 0.38, 0.62, 0.92]) {
    const support = x + width * position;
    e.box(support, top, -0.21, 0.09, 0.81, 0.11, '#434642');
    const brace = new THREE.BoxGeometry(0.065, 0.97, 0.07);
    brace.rotateZ(position < 0.5 ? -0.55 : 0.55);
    brace.translate(support, top + 0.38, -0.12);
    e.put(brace, '#454842');
  }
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
  } else if (facade.id === 'north_left_05_xiaomi' && includeSigns) {
    // Owner photo of the Gorkha front: south → north, two orange Xiaomi shutters, the dark
    // Jaymapal lodge entry, a white LUMINOUS shutter, a blue shutter, then Gorkha's stair.
    const skin = (t: string) => skinMap.get(`${facade.id}:${t}`);
    groundBuilt.bays = [
      { w: 2.5, kind: 'shutter', tint: '#e2622b' },
      { w: 2.5, kind: 'shutter', tint: '#e5672e' },
      { w: 2.1, kind: 'door', tint: '#24302f' },
      { w: 2.6, kind: 'shutter', tint: '#d9d6cf' },
      { w: 2.4, kind: 'shutter', tint: '#4a78b4' },
      { w: 1.4, kind: 'blank' },
    ];
    groundBuilt.pier = '#efe9e2';
    groundBuilt.fascia = '#f0ece4';
    groundBuilt.plinth = '#9c968c';
    upperBuilt.roofRail = 'bars';
    upperBuilt.roofRailColour = '#eeede8';
    upperBuilt.extra = (e, top) => {
      const g = section?.ground ?? 3.45;
      const total = 13.5;
      const at = (m: number) => (m / total) * e.W;
      const board = (t: string, x0: number, x1: number, y: number, h: number, frame = '#d8d4cc') => {
        const s = skin(t);
        if (s) e.sign(at(x0), y, 0.12, at(x1) - at(x0), h, s, frame);
      };
      board('Xiaomi | mi', 0.15, 5.0, g - 0.66, 0.6);
      board('Jaymapal Hotel (Lodge)', 4.75, 7.45, g - 0.98, 0.92, '#8d1c22');
      board('LUMINOUS', 7.3, 9.6, g - 0.66, 0.6);
      // First floor: four framed poster panels on the pink wall, under a white fascia band.
      e.box(0, g - 0.08, -0.05, e.W, 0.26, 0.42, '#f2eee8');
      const panels = [art.clothes, art.salon, art.clothes, art.goods] as const;
      for (let i = 0; i < 4; i++) {
        const w = e.W * 0.2;
        const x = e.W * (0.05 + i * 0.235);
        e.box(x - 0.12, g + 0.42, 0.02, w + 0.24, 2.1, 0.14, '#c2465f');
        e.skin(x, g + 0.54, 0.165, w, 1.86, panels[i]!, i % 2 ? '#f4dbe2' : '#ffffff');
      }
      e.box(0, top - 0.24, -0.05, e.W, 0.24, 0.3, '#f0ece4');
      // Open roof terrace under a dark sheet canopy on thin posts, TO-LET board on the rail.
      e.trussRoof(0.2, top + 0.05, -6.2, e.W - 0.4, 2.55, 6.0, '#2b2d30', '#2f3134');
      const toLet = skin('TO-LET');
      if (toLet) e.sign(e.W - 2.35, top + 0.28, 0.16, 1.7, 0.55, toLet, '#2a5ea8');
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
  } else if (hasFeature(facade.appearance.features, 'teal-framed rooftop glazing')) {
    const wrapsCorner = mode === 'observed_secondary';
    const panels = Math.max(3, Math.round(f.width / 1.2));
    const samsung = skinMap.get(`${facade.id}:SAMSUNG Galaxy`);
    const allIT = skinMap.get(`${facade.id}:ALL IT Solution`);
    const clinic = skinMap.get(`${facade.id}:सहारा डेन्टल`);
    const floor = upperBuilt.floors[0];
    groundBuilt.pier = '#6b665f';
    groundBuilt.fascia = '#4c4945';
    groundBuilt.plinth = '#79736b';
    for (const bay of groundBuilt.bays) bay.sign = undefined;
    upperBuilt.roofSigns = [];
    upperBuilt.roofRail = 'none';
    if (floor) {
      upperBuilt.floors[0] = { kind: 'blank', inset: 0.55, slab: '#696764' };
    }
    upperBuilt.extra = (e, top) => {
      const width = e.W;
      const ground = section?.ground ?? 3.8;
      const boardWidth = Math.min(3.2, width * 0.47);
      const fasciaDepth = 0.7;
      e.box(0, ground - 0.19, -0.17, width, 0.22, fasciaDepth + 0.18, '#77716a');
      e.glass(
        0.1, ground + 0.3, -0.37, width - 0.2, top - ground - 0.75,
        panels, 2, art.glass, '#a8a6a0', '#7e8688',
      );
      e.railing(0.035, ground + 0.045, 0.54, width - 0.07, 0.89, '#4d4a45', 'bars');
      e.box(0, top - 0.37, -0.08, width, 0.27, fasciaDepth, '#645f58');
      e.box(0, top - 0.1, 0.35, width, 0.66, 0.27, '#827771');
      for (let i = 0; i < 4; i++) {
        e.box(width * (i + 0.17) / 4, top + 0.015, 0.619, width * 0.15, 0.35, 0.015,
          i % 2 === 0 ? '#95837e' : '#a39489');
      }
      if (wrapsCorner) {
        saharaRooftopFrame(e, top);
        if (allIT) e.sign(width * 0.13, top - 0.09, 0.64, boardWidth, 0.64, allIT, '#d0ccc3');
        if (samsung) e.sign(width * 0.49, ground - 0.63, 0.71, boardWidth, 0.66, samsung, '#313748');
      } else {
        e.railing(0.12, top + 0.49, 0.1, width - 0.24, 0.65, '#767772', 'bars');
        if (facade.id === 'se_corner_south') {
          e.box(0.2, top + 1.75, -2.2, width * 0.47, 0.12, 2.2, '#515754');
          for (const x of [0.22, width * 0.46]) {
            e.box(x, top, -0.11, 0.09, 1.75, 0.09, '#6d6e65');
          }
        }
        if (clinic) e.sign(width * 0.24, ground - 0.67, 0.56, boardWidth, 0.57, clinic, '#393333');
      }
    };
  } else if (facade.id === 'fitness_west') {
    groundBuilt.bays = [
      { w: f.width * 0.19, kind: 'shutter', tint: '#3b3e42', canopy: '#9a3630', canopyDrop: 0.72 },
      { w: f.width * 0.21, kind: 'shutter', tint: '#333639', canopy: '#dfd9cc', canopyDrop: 0.72 },
      { w: f.width * 0.22, kind: 'shutter', tint: '#2d3033', sign: skinMap.get(`${facade.id}:KANCHANJUNGA`) },
      { w: f.width * 0.20, kind: 'open', room: 'goods', canopy: '#cbbda5', canopyDrop: 0.72 },
      { w: f.width * 0.18, kind: 'shutter', tint: '#42454a', canopy: '#2d5c40', canopyStripe: '#ece8dc', canopyDrop: 0.72 },
    ];
    groundBuilt.pier = '#dad6cc';
    groundBuilt.fascia = '#212326';
    upperBuilt.roofSigns = [];
    const detail = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      detail?.(e, top);
      e.discLogo(Math.min(e.W - 1.1, 8.6), 4.65, -0.05, 0.54, '#1b1d20', '#ece8de');
      e.railing(0.05, 3.48, 0.08, e.W - 0.1, 0.55, '#2b2d30', 'bars');
    };
  } else if (facade.id === 'corner_led_koshi') {
    groundBuilt.recess = 1.1;
    groundBuilt.pier = '#3c3936';
    groundBuilt.fascia = '#1e2022';
    groundBuilt.bays = [
      { w: f.width * 0.21, kind: 'open', room: 'goods', canopy: '#8c2b29', canopyDrop: 0.72 },
      { w: f.width * 0.25, kind: 'shutter', tint: '#404347', canopy: '#c8bda7', canopyDrop: 0.85 },
      { w: f.width * 0.28, kind: 'open', room: 'clothes', canopy: '#dfd9cc', canopyDrop: 0.85 },
      { w: f.width * 0.26, kind: 'shutter', tint: '#383b3e', canopy: '#d4cec2', canopyDrop: 0.82 },
    ];
    upperBuilt.roofSigns = [];
    const detail = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      detail?.(e, top);
      // Exposed brick pier & open 1F gallery under green translucent pergola + external black spiral staircase (south seam x = 0..2.4)
      const g = section?.ground ?? 3.35;
      e.box(2.12, 0.22, -0.95, 0.42, g - 0.22, 1.05, '#8c4836');
      e.box(0.04, g - 0.08, -0.35, 2.38, 0.22, 1.55, '#232528');
      e.railing(0.06, g + 0.14, 1.12, 2.34, 0.96, '#232629', 'bars');
      e.spiralStair(1.22, 0.02, 0.62, 0.82, g + 0.15, 0.9, 14, '#222427');
      e.discLogo(2.26, g + 1.35, 0.18, 0.36, '#1f2124', '#dcd8cc');
      // Translucent olive-green corrugated pergola roof over the spiral stair terrace (Photo 2)
      const pergolaSlope = new THREE.BoxGeometry(2.65, 0.06, 2.05);
      pergolaSlope.rotateX(0.22).translate(1.28, 5.95, 0.72);
      e.put(pergolaSlope, '#79a464');
      for (let rx = 0.15; rx <= 2.45; rx += 0.55) {
        const rib = new THREE.BoxGeometry(0.055, 0.09, 2.05);
        rib.rotateX(0.22).translate(rx, 5.90, 0.72);
        e.put(rib, '#26292c');
      }
      // 1F dark glass strip balustrade below the corner LED screen
      e.box(2.42, g - 0.04, -0.25, e.W - 2.42, 0.24, 0.42, '#1d1f21');
      e.railing(2.45, g + 0.20, 0.12, e.W - 2.5, 0.62, '#24272a', 'bars');
    };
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
    groundBuilt.recess = 2.0;
    groundBuilt.pier = '#dcd8ce';
    groundBuilt.fascia = '#2b558c';
    groundBuilt.bays = [
      { w: f.width * 0.24, kind: 'open', room: 'clothes', canopy: '#752934', canopyDrop: 0.66 },
      { w: f.width * 0.21, kind: 'shutter', tint: '#4e5256', canopy: '#2b593c', canopyStripe: '#ede9dc', canopyDrop: 0.66 },
      { w: f.width * 0.16, kind: 'recess', tint: '#1f1e1c' },
      { w: f.width * 0.20, kind: 'shutter', tint: '#484d52', sign: skinMap.get(`${facade.id}:R 15 DENIM`) },
      { w: f.width * 0.19, kind: 'shutter', tint: '#4b5055' },
    ];
    const topSign = skinMap.get(`${facade.id}:PLANET FITNESS & SPA`);
    const rctSign = skinMap.get(`${facade.id}:RCT Market`);
    upperBuilt.roofSigns = [];
    const g = section?.ground ?? 3.45;
    const f1H = section?.floors[0]?.height ?? 3.15;
    if (rctSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [
        { x: f.width * 0.42, w: Math.min(4.2, f.width * 0.30), skin: rctSign, y: f1H - 0.32, h: 0.56, z: 0.38, frame: '#2a2c2f' },
      ];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      // Recessed open concrete interior staircase treads in bay 2 (x ~ 0.45..0.61 W)
      const stX = e.W * 0.46;
      const stW = e.W * 0.13;
      for (let s = 0; s < 8; s++) {
        e.box(stX + 0.15, 0.25 + s * 0.28, -1.9 + s * 0.16, stW - 0.3, 0.22, 0.22, '#625e57');
      }
      // Authentic RCT Market 1F masonry balustrade piers & low dwarf concrete wall along the balcony front
      const postFrac = [0.02, 0.24, 0.45, 0.61, 0.81, 0.97];
      e.box(0.06, g + 0.22, 0.42, e.W - 0.12, 0.36, 0.16, '#e2ded4');
      for (const frac of postFrac) {
        e.box(e.W * frac - 0.11, g + 0.22, 0.36, 0.22, 1.08, 0.26, '#e5e1d7');
      }
      // 2F bold white horizontal eyebrow cornice beams + full-width dark glazing mullions
      e.box(0, g + f1H - 0.08, -0.5, e.W, 0.28, 1.15, '#e8e4da');
      e.box(0, top - 0.18, -0.5, e.W, 0.28, 1.15, '#edeae0');
      const cols = Math.max(8, Math.round(e.W / 1.15));
      for (let c = 1; c < cols; c++) {
        e.box((e.W * c) / cols - 0.025, g + f1H + 0.2, -0.36, 0.05, top - (g + f1H) - 0.36, 0.06, '#565b61');
      }
      if (topSign) {
        const sw = Math.min(8.6, e.W * 0.62);
        e.sign((e.W - sw) / 2, top + 0.1, 0.52, sw, 1.02, topSign, '#222422');
        e.discLogo(e.W / 2, top + 1.24, 0.54, 0.28, '#222422', '#ebc43f');
      }
      // Twin terracotta-framed billboard structures behind top roof
      e.billboardPanel(e.W * 0.06, top + 0.06, -1.35, e.W * 0.41, 1.65, 0.26, '#b04d3e', '#a47e54');
      e.billboardPanel(e.W * 0.53, top + 0.06, -1.35, e.W * 0.41, 1.48, 0.26, '#b04d3e', '#a47e54');
    };
  } else if (facade.id === 'oasis_fitness') {
    for (const bay of groundBuilt.bays) bay.sign = undefined;
    groundBuilt.bays.forEach((bay) => {
      bay.canopy = '#b6b0a2';
      bay.canopyDrop = 0.58;
    });
    const previousExtra = upperBuilt.extra;
    const board = skinMap.get(`${facade.id}:HONGSHI`);
    const sign = skinMap.get(`${facade.id}:OASIS FITNESS`);
    const changeSign = skinMap.get(`${facade.id}:change`);
    for (const floor of upperBuilt.floors) floor.signs = undefined;
    if (changeSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [
        { x: 0.15, w: f.width - 0.3, skin: changeSign, y: 2.15, h: 0.62, z: 0.32, frame: '#1f2123' },
      ];
    }
    if (sign && upperBuilt.floors[1]) {
      upperBuilt.floors[1].signs = [
        { x: 0.3, w: f.width - 0.6, skin: sign, y: 0.12, h: 0.6, z: 0.26, frame: '#242628' },
      ];
    }
    upperBuilt.extra = (e, top) => {
      previousExtra?.(e, top);
      const g = section?.ground ?? 3.4;
      const f1H = section?.floors[0]?.height ?? 2.9;
      // 1F dark blue shutters + row of dense small rectangular shop signs on the 1F balcony rail
      e.glass(0.2, g + 0.15, -0.5, e.W - 0.4, f1H - 0.65, 3, 1, art.shutter, '#33373a', '#3b5c7d');
      const railBoards = [art.boardBlue, art.boardRed, art.boardBlue, art.boardYellow];
      const bw = (e.W - 0.8) / 4;
      for (let i = 0; i < 4; i++) {
        e.sign(0.25 + i * (bw + 0.12), g + 0.22, 0.38, bw - 0.04, 0.64, railBoards[i]!, '#252729');
      }
      // 2F bold orange terracotta portal U-frame enclosing green-tinted glass
      e.box(-0.08, top - 0.32, -0.95, e.W + 0.16, 0.36, 1.38, '#d46333');
      for (const px of [0.02, e.W - 0.36]) {
        e.box(px, g + f1H, -0.35, 0.34, top - (g + f1H), 0.72, '#d46333');
      }
      e.box(0.08, g + f1H + 0.7, 0.28, e.W - 0.16, 0.05, 0.06, '#40454a');
      if (!board) return;
      const w = Math.min(e.W * 0.88, 7.2);
      const x = (e.W - w) / 2;
      e.box(x + w * 0.16, top, -1.1, 0.12, 1.15, 0.12, '#68615b');
      e.box(x + w * 0.84, top, -1.1, 0.12, 1.15, 0.12, '#68615b');
      e.sign(x, top + 0.85, -1.0, w, 1.65, board, '#d43f2b');
    };
  } else if (facade.id === 'south_right_03_blue_glass') {
    groundBuilt.recess = 0.95;
    groundBuilt.pier = '#c9c4ba';
    groundBuilt.fascia = '#284d85';
    groundBuilt.bays = [
      { w: f.width * 0.26, kind: 'open', room: 'lobby', canopy: '#28589a', canopyDrop: 0.7 },
      { w: f.width * 0.74, kind: 'shutter', tint: '#792f29', canopy: '#28589a', canopyDrop: 0.7 },
    ];
    const previousExtra = upperBuilt.extra;
    upperBuilt.roofRail = 'none';
    upperBuilt.extra = (e, top) => {
      previousExtra?.(e, top);
      const g = section?.ground ?? 3.35;
      // Full-height light-blue concrete portal piers & top header beam framing dark 4x6 grid curtain glass
      for (const px of [0, e.W - 0.28]) {
        e.box(px, g - 0.04, -0.35, 0.28, top - g + 0.24, 0.62, '#6c92ba');
      }
      e.box(0, top - 0.18, -0.35, e.W, 0.34, 0.64, '#6c92ba');
      e.glass(0.28, g + 0.18, -0.22, e.W - 0.56, top - g - 0.38, 4, 7, art.glass, '#465058', '#89adc9');
      // Small white business placard at 1F bottom right above the blue awning (Photo 5)
      e.box(e.W * 0.22, g + 0.18, -0.14, e.W * 0.56, 0.42, 0.12, '#eceae2');
    };
  } else if (facade.id === 'cream_balcony_block') {
    groundBuilt.recess = 1.35;
    groundBuilt.pier = '#dbd5c6';
    groundBuilt.fascia = '#2d4d3a';
    const clothSkin = skinMap.get(`${facade.id}:CLOTH HOUSE`);
    const coffeeSkin = skinMap.get(`${facade.id}:COFFEE SHOP`);
    const skillSkin = skinMap.get(`${facade.id}:SKILL CAMPUS`);
    const hotelSkin = skinMap.get(`${facade.id}:HOTEL MANAGEMENT COLLEGE`);
    groundBuilt.bays = [
      { w: f.width * 0.32, kind: 'open', room: 'clothes', sign: clothSkin, canopy: '#346848', canopyDrop: 0.68 },
      { w: f.width * 0.34, kind: 'open', room: 'clothes', canopy: '#2e5d3f', canopyStripe: '#ece8dc', canopyDrop: 0.68 },
      { w: f.width * 0.34, kind: 'open', room: 'goods', canopy: '#2a583b', canopyDrop: 0.68 },
    ];
    for (const fl of upperBuilt.floors) fl.signs = undefined;
    if (coffeeSkin && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [
        { x: f.width * 0.22, w: f.width * 0.72, skin: coffeeSkin, y: 0.52, h: 0.62, z: 0.48, frame: '#e6e2da' },
      ];
    }
    if (skillSkin && upperBuilt.floors[1]) {
      upperBuilt.floors[1].signs = [
        { x: f.width * 0.22, w: f.width * 0.72, skin: skillSkin, y: 1.85, h: 0.68, z: 0.46, frame: '#e8e4dc' },
      ];
    }
    if (hotelSkin && upperBuilt.floors[2]) {
      upperBuilt.floors[2].signs = [
        { x: f.width * 0.20, w: f.width * 0.76, skin: hotelSkin, y: 1.55, h: 0.92, z: 0.46, frame: '#e5ebf2' },
      ];
    }
    const previousExtra = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      previousExtra?.(e, top);
      const g = section?.ground ?? 3.3;
      // Prominent vertical portrait CLOTH HOUSE banner on south/left front pier column (Photo 5 & south_right_06_front)
      if (clothSkin) {
        e.portraitSign(0.06, g + 0.35, 0.32, 0.72, 3.65, clothSkin, '#eae6f2');
      }
      // Dense hanging greenery planters on 1F Coffee Shop railing + south terrace roof pergola
      for (let px = e.W * 0.28; px < e.W - 0.6; px += 0.72) {
        e.box(px, g + 0.9, 0.36, 0.42, 0.26, 0.26, '#3e6d36');
      }
    };
  } else if (facade.id === 'harisiddhi_emporium') {
    const groundSign = skinMap.get(`${facade.id}:हरिसिद्धि इम्पोरियम`);
    const upperSign = skinMap.get(`${facade.id}:HARISIDDHI`);
    groundBuilt.pier = '#dbd5c7';
    groundBuilt.fascia = '#2e2b27';
    groundBuilt.bays = [{ w: f.width, kind: 'open', room: 'clothes', sign: groundSign, canopy: '#c0bcb3', canopyDrop: 0.92 }];
    if (upperSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: 0.35, w: f.width - 0.7, skin: upperSign, y: 1.55, h: 0.85, z: 0.25 }];
    }
  } else if (facade.id === 'gayatri_store') {
    const gSign = skinMap.get(`${facade.id}:GAYATRI STORE`);
    const uSign = skinMap.get(`${facade.id}:Gayatri`);
    groundBuilt.pier = '#efece5';
    groundBuilt.fascia = '#205298';
    groundBuilt.bays = [
      { w: f.width * 0.58, kind: 'glass', tint: '#e4e2dc', sign: gSign },
      { w: f.width * 0.42, kind: 'open', room: 'goods', canopy: '#dcd6c8', canopyDrop: 0.75 },
    ];
    if (uSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: 0.3, w: f.width - 0.6, skin: uSign, y: 1.85, h: 0.65, z: 0.35, frame: '#e6e4de' }];
    }
  } else if (facade.id === 'south_right_low_shop_row') {
    const limeSign = skinMap.get(`${facade.id}:लक्ष्मी वस्त्रालय`);
    groundBuilt.pier = '#b8ad9d';
    groundBuilt.fascia = '#7a7063';
    groundBuilt.bays = [
      { w: f.width * 0.48, kind: 'open', room: 'clothes', sign: limeSign },
      { w: f.width * 0.52, kind: 'open', room: 'goods' },
    ];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      const g = section?.ground ?? 3.2;
      // Draped grey-beige cloth shade over the right bay shopfront (Images 1 & 2)
      e.box(e.W * 0.50, g - 1.35, 0.14, e.W * 0.48, 1.18, 0.16, '#cfc7b7');
      // Lush bougainvillea bushes along left 1F concrete balcony slab
      for (let x = 0.2; x < e.W * 0.48; x += 0.55) {
        e.box(x, g + 0.35, 0.22, 0.46, 0.42, 0.38, '#3d6d31');
      }
      // Tilted rooftop solar thermal collector panel visible in Images 1 & 2
      const solar = new THREE.BoxGeometry(1.75, 0.08, 1.35);
      solar.rotateX(0.45).translate(e.W * 0.45, top + 0.55, -1.6);
      e.put(solar, '#263a52');
    };
  } else if (facade.id === 'muskan_trade') {
    const sign = skinMap.get(`${facade.id}:MUSKAN TRADE`);
    groundBuilt.pier = '#cfc8b8';
    groundBuilt.fascia = '#2b2a27';
    groundBuilt.bays = [
      { w: f.width * 0.26, kind: 'recess', tint: '#22201e' },
      { w: f.width * 0.74, kind: 'open', room: 'clothes', sign },
    ];
    upperBuilt.floors = [{ kind: 'windows', inset: 0.22, slab: '#d8d2c3', surround: '#e4dfd2', wins: [{ x: 0.25, w: Math.max(2, f.width - 0.5), h: 1.85, sill: 0.5, cols: 6, rows: 2, frame: '#d6d4cc' }] }];
  } else if (facade.id === 'south_right_07_tin_roof_row') {
    const dsSign = skinMap.get(`${facade.id}:डि. एश. सुटिङ्ग`);
    groundBuilt.pier = '#d5cfc2';
    groundBuilt.fascia = '#3d6938';
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'open', room: 'lobby' },
      { w: f.width * 0.72, kind: 'open', room: 'clothes' },
    ];
    if (dsSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: 0.15, w: f.width - 0.3, skin: dsSign, y: 0.15, h: 2.35, z: 0.32, frame: '#1e4e9b' }];
    }
  } else if (facade.id === 'south_right_twin_gable') {
    const stSign = skinMap.get(`${facade.id}:S.T. Carpet`);
    const arSign = skinMap.get(`${facade.id}:आरुष कस्मेटिक`);
    const konkaSign = skinMap.get(`${facade.id}:KONKA`);
    groundBuilt.pier = '#a9a295';
    groundBuilt.fascia = '#8f8779';
    groundBuilt.bays = [
      { w: f.width * 0.14, kind: 'recess', tint: '#24221f' },
      { w: f.width * 0.32, kind: 'open', room: 'goods', sign: stSign, canopy: '#2d665b' },
      { w: f.width * 0.31, kind: 'shutter', tint: '#635c55', sign: arSign },
      { w: f.width * 0.23, kind: 'shutter', tint: '#8f9396' },
    ];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      if (konkaSign) e.sign(e.W * 0.22, top - 0.42, 0.36, e.W * 0.56, 0.56, konkaSign, '#8d8577');
      e.box(e.W * 0.46, 3.65, 0.36, 0.68, 0.62, 0.34, '#b8bab8');
    };
  } else if (facade.id === 'sagun_jewellers') {
    const sign = skinMap.get(`${facade.id}:सगुन ज्वेलर्स`);
    groundBuilt.pier = '#d8d3c8';
    groundBuilt.fascia = '#cfc8ba';
    groundBuilt.bays = [
      { w: f.width * 0.48, kind: 'shutter', tint: '#4674a6' },
      { w: f.width * 0.52, kind: 'shutter', tint: '#5a8ab8', sign },
    ];
  } else if (facade.id === 'south_right_08_blue_shutter_frame') {
    const nailSign = skinMap.get(`${facade.id}:Nail Art`);
    groundBuilt.pier = '#e4e0d6';
    groundBuilt.fascia = '#d4cfc4';
    groundBuilt.bays = [
      { w: f.width * 0.31, kind: 'shutter', tint: '#4e79a8' },
      { w: f.width * 0.32, kind: 'shutter', tint: '#4672a0' },
      { w: f.width * 0.37, kind: 'open', room: 'goods', canopy: '#2558a4', canopyDrop: 0.9 },
    ];
    if (nailSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [
        { x: f.width * 0.08, w: f.width * 0.28, skin: art.boardRed, y: 2.18, h: 0.56, z: 0.42 },
        { x: f.width * 0.38, w: f.width * 0.28, skin: art.boardRed, y: 2.18, h: 0.56, z: 0.42 },
        { x: f.width * 0.68, w: f.width * 0.28, skin: nailSign, y: 2.18, h: 0.56, z: 0.42 },
      ];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      const g = section?.ground ?? 3.3;
      e.spiralStair(e.W * 0.56, 0.02, 0.45, 0.66, g + 0.12, 0.85, 13, '#222528');
      // Crimson red fascia edge along high corrugated pergola roof (Images 4, 5, 6)
      e.box(0, top + 1.82, 0.16, e.W, 0.22, 0.18, '#a02a2e');
    };
  } else if (facade.id === 'south_right_09_white_jeweller') {
    const sign = skinMap.get(`${facade.id}:जयपुर ज्वेलर्स`);
    groundBuilt.pier = '#ece9e1';
    groundBuilt.fascia = '#e2dfd6';
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'recess', tint: '#23211e' },
      { w: f.width * 0.72, kind: 'shutter', tint: '#a5aab0', sign },
    ];
  } else if (facade.id === 'south_right_09_bold_red') {
    const shilaSign = skinMap.get(`${facade.id}:शिलालेख / ताम्रपत्र`);
    groundBuilt.pier = '#eae6dc';
    groundBuilt.fascia = '#2b4f82';
    groundBuilt.bays = [
      { w: f.width * 0.36, kind: 'shutter', tint: '#46566a', canopy: '#2a4a7a' },
      { w: f.width * 0.44, kind: 'shutter', tint: '#5a5f66', sign: shilaSign },
      { w: f.width * 0.20, kind: 'open', room: 'lobby' },
    ];
    upperBuilt.roofRail = 'none';
    const g = section?.ground ?? 3.2;
    upperBuilt.floors = [{ kind: 'blank', inset: 0.18, slab: '#b83028' }];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      // Crimson brick-red upper wall with dark timber casement shutters + central balcony niche
      e.box(0, g, -0.15, e.W, top - g + 0.25, 0.24, '#b83028');
      e.window(0.45, g + 0.85, 0.08, Math.max(1.0, e.W * 0.24), 1.35, { cols: 2, rows: 2, frame: '#5e4332', surround: '#d87066' });
      e.window(e.W * 0.56, g + 0.85, 0.08, Math.max(1.0, e.W * 0.22), 1.35, { cols: 2, rows: 2, frame: '#5e4332', surround: '#d87066' });
      if (shilaSign) {
        e.portraitSign(e.W - 0.82, g + 0.15, 0.24, 0.72, 2.75, shilaSign, '#ede9df');
        e.sign(e.W * 0.22, top + 0.12, -0.12, Math.min(4.2, e.W * 0.65), 1.15, shilaSign, '#e6e2d8');
      }
    };
  } else if (facade.id === 'south_right_09_billboard_shop') {
    const unleashSign = skinMap.get(`${facade.id}:UNLEASH YOUR CALIBER`);
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#222426';
    groundBuilt.bays = [
      { w: f.width * 0.16, kind: 'shutter', tint: '#7a7e83' },
      { w: f.width * 0.44, kind: 'glass', tint: '#191b1d', sign: unleashSign },
      { w: f.width * 0.40, kind: 'shutter', tint: '#9ea2a6' },
    ];
    upperBuilt.floors = [{ kind: 'windows', inset: 0.22, slab: '#df9eba', surround: '#eab8ce', wins: [{ x: 0.35, w: Math.max(1.2, f.width * 0.24), h: 1.25, sill: 0.7, cols: 2, frame: '#4a4843' }, { x: f.width * 0.35, w: Math.max(1.2, f.width * 0.22), h: 1.25, sill: 0.7, cols: 2, frame: '#4a4843' }, { x: f.width * 0.65, w: Math.max(1.2, f.width * 0.24), h: 1.25, sill: 0.7, cols: 2, frame: '#4a4843' }] }];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      e.box(e.W * 0.16, 0.22, -0.68, e.W * 0.44, 2.95, 0.78, '#1a1c1e');
      if (unleashSign) e.sign(e.W * 0.18, 2.25, 0.14, e.W * 0.40, 0.72, unleashSign, '#151718');
    };
  } else if (facade.id === 'south_right_saima_traders') {
    const saimaSign = skinMap.get(`${facade.id}:SAIMA TRADERS`);
    groundBuilt.pier = '#e6e1d6';
    groundBuilt.fascia = '#ece8df';
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'recess', tint: '#201e1c' },
      { w: f.width * 0.72, kind: 'shutter', tint: '#2d7a47', sign: saimaSign },
    ];
  } else if (facade.id === 'south_right_japan_academy') {
    const japanSign = skinMap.get(`${facade.id}:JAPAN`);
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#e6e2da';
    groundBuilt.bays = [
      { w: f.width * 0.45, kind: 'shutter', tint: '#5a5e63' },
      { w: f.width * 0.55, kind: 'glass', tint: '#465059' },
    ];
    if (japanSign && upperBuilt.floors[1]) {
      upperBuilt.floors[1].signs = [{ x: 0.35, w: f.width - 0.7, skin: japanSign, y: 1.1, h: 1.05, z: 0.24, frame: '#b83028' }];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      for (let x = 0.25; x < e.W - 0.4; x += 0.75) {
        e.box(x, top + 0.08, 0.12, 0.48, 0.36, 0.32, '#3d6f32');
      }
    };
  } else if (facade.id === 'south_right_concrete_frame') {
    const atalSign = skinMap.get(`${facade.id}:अटल फार्मेसी`);
    groundBuilt.pier = '#7c766a';
    groundBuilt.fascia = '#6e685d';
    groundBuilt.bays = [
      { w: f.width * 0.38, kind: 'shutter', tint: '#3f6d9e', sign: atalSign },
      { w: f.width * 0.22, kind: 'recess', tint: '#272522' },
      { w: f.width * 0.40, kind: 'shutter', tint: '#8d9298' },
    ];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      e.bambooScaffold(0.18, 0.35, 0.36, e.W - 0.36, top - 0.55, 5, 4, '#9c8353');
    };
  } else if (facade.id === 'south_right_last_white_tower') {
    groundBuilt.pier = '#f0eee8';
    groundBuilt.fascia = '#eae7df';
    groundBuilt.bays = [
      { w: f.width * 0.31, kind: 'shutter', tint: '#9ea2a6' },
      { w: f.width * 0.25, kind: 'shutter', tint: '#969b9f' },
      { w: f.width * 0.14, kind: 'recess', tint: '#262421' },
      { w: f.width * 0.30, kind: 'shutter', tint: '#9ea2a6' },
    ];
    if (upperBuilt.floors[0]) {
      upperBuilt.floors[0] = {
        kind: 'windows',
        inset: 0.42,
        slab: '#ece9e1',
        wins: [
          { x: 0.28, w: f.width * 0.28, h: 2.1, sill: 0.1, cols: 1, rows: 1, skin: art.shutter, tint: '#8d9298', frame: '#4b5056' },
          { x: f.width * 0.35, w: f.width * 0.28, h: 2.1, sill: 0.1, cols: 1, rows: 1, skin: art.shutter, tint: '#868b91', frame: '#4b5056' },
          { x: f.width * 0.67, w: f.width * 0.28, h: 2.1, sill: 0.1, cols: 1, rows: 1, skin: art.shutter, tint: '#8d9298', frame: '#4b5056' },
        ],
      };
    }
    for (const fl of upperBuilt.floors.slice(1)) {
      fl.railKind = 'glass';
      fl.rail = '#2c333a';
      fl.slab = '#f2f0ea';
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      // Exposed crimson exterior side staircase rising up from rear-left toward 1F corner (Images 8 & 9 far left)
      const g = section?.ground ?? 3.25;
      for (let i = 0; i < 11; i++) {
        const sy = (i + 0.5) * (g / 11);
        e.box(-0.92, sy - 0.14, -5.6 + i * 0.42, 0.92, 0.22, 0.44, '#9b332b');
      }
      e.box(-0.94, g * 0.55, -5.8, 0.06, 0.9, 4.6, '#872922');
    };
  } else if (facade.id === 'south_right_m_collection') {
    const mSign = skinMap.get(`${facade.id}:M Collection`);
    const bajSign = skinMap.get(`${facade.id}:न्यू बजरंग ज्वेलर्स`);
    groundBuilt.pier = '#d5d2cc';
    groundBuilt.fascia = '#292b2e';
    groundBuilt.bays = [
      { w: f.width * 0.36, kind: 'shutter', tint: '#79a49c', sign: mSign },
      { w: f.width * 0.24, kind: 'recess', tint: '#1f1e1c' },
      { w: f.width * 0.40, kind: 'shutter', tint: '#7b8a88', sign: bajSign },
    ];
    upperBuilt.floors = [{ kind: 'balcony', inset: 0.72, slab: '#dcd9d2', rail: '#d8d4cc', railKind: 'baluster', wins: [{ x: 0.35, w: f.width - 0.7, h: 1.55, sill: 0.65, cols: 3, frame: '#5e5a54', tint: '#a6acb4' }] }];
    upperBuilt.roofRail = 'none';
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      // Stepped geometric triangular parapet crowning M Collection (Image 1)
      e.box(0, top, -0.05, e.W, 0.22, 0.22, '#cfccc6');
      for (let x = 0.2; x < e.W - 0.6; x += Math.max(1.8, (e.W - 0.4) / 3)) {
        const pw = Math.min(2.1, (e.W - 0.8) / 3);
        e.box(x, top + 0.22, -0.05, pw, 0.55, 0.16, '#dad7d0');
        e.box(x + pw * 0.22, top + 0.77, -0.05, pw * 0.56, 0.36, 0.16, '#dad7d0');
      }
    };
  } else if (facade.id === 'south_right_blue_awning_2f') {
    groundBuilt.pier = '#dfd4bf';
    groundBuilt.fascia = '#2259a2';
    groundBuilt.bays = [
      { w: f.width, kind: 'shutter', tint: '#7a7e83', canopy: '#2060b2', canopyDrop: 0.72 },
    ];
  } else if (facade.id === 'south_right_himal_medical') {
    const hSign = skinMap.get(`${facade.id}:हिमाल औषधी पसल`);
    const oSign = skinMap.get(`${facade.id}:औषधी पसल`);
    groundBuilt.pier = '#dfd6cb';
    groundBuilt.fascia = '#c8342a';
    groundBuilt.bays = [
      { w: f.width * 0.34, kind: 'shutter', tint: '#5a5f66' },
      { w: f.width * 0.20, kind: 'recess', tint: '#1f1e1c', sign: hSign },
      { w: f.width * 0.46, kind: 'open', room: 'goods', canopy: '#2a6b3d', canopyDrop: 0.85, sign: oSign },
    ];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      e.box(e.W * 0.14, section?.ground ?? 3.35, -6.0, e.W * 0.76, 5.6, 5.4, '#e2d7ce');
      e.box(e.W * 0.14, (section?.ground ?? 3.35) + 2.85, -5.75, e.W * 0.76, 0.24, 5.8, '#d46b62');
    };
  } else if (facade.id === 'south_right_rear_blue_grid_4f') {
    groundBuilt.pier = '#b5b4b0';
    groundBuilt.fascia = '#8d8b86';
    for (const fl of upperBuilt.floors) {
      fl.kind = 'windows';
      fl.slab = '#b8b7b2';
      fl.wins = [
        { x: 0.45, w: Math.max(1.1, f.width * 0.22), h: 1.65, sill: 0.55, cols: 2, frame: '#5e6268', tint: '#2d64aa' },
        { x: f.width * 0.36, w: Math.max(1.1, f.width * 0.22), h: 1.65, sill: 0.55, cols: 2, frame: '#5e6268', tint: '#2d64aa' },
        { x: f.width * 0.68, w: Math.max(1.1, f.width * 0.22), h: 1.65, sill: 0.55, cols: 2, frame: '#5e6268', tint: '#2d64aa' },
      ];
    }
  } else if (facade.id === 'south_right_yellow_completed') {
    groundBuilt.pier = '#dbd6c6';
    groundBuilt.fascia = '#c8c0ae';
    groundBuilt.bays = [
      { w: f.width * 0.34, kind: 'shutter', tint: '#797d82' },
      { w: f.width * 0.33, kind: 'shutter', tint: '#6f7479' },
      { w: f.width * 0.33, kind: 'open', room: 'goods' },
    ];
    for (const fl of upperBuilt.floors) {
      fl.slab = '#efe2a8';
      fl.wins = [
        { x: 0.55, w: Math.max(1.4, f.width * 0.34), h: 1.45, sill: 0.65, cols: 3, rows: 2, frame: '#5c4132', tint: '#383d44' },
        { x: f.width * 0.54, w: Math.max(1.4, f.width * 0.34), h: 1.45, sill: 0.65, cols: 3, rows: 2, frame: '#5c4132', tint: '#383d44' },
      ];
    }
  } else if (facade.id === 'south_right_intersection_nw_podium') {
    const goldSign = skinMap.get(`${facade.id}:Golden`);
    groundBuilt.pier = '#cfc9bf';
    groundBuilt.fascia = '#b8b1a5';
    groundBuilt.bays = [
      { w: f.width * 0.36, kind: 'shutter', tint: '#6e7378', sign: goldSign },
      { w: f.width * 0.28, kind: 'open', room: 'goods', canopy: '#2d6e4c', canopyDrop: 0.7 },
      { w: f.width * 0.36, kind: 'shutter', tint: '#74797e' },
    ];
  } else if (facade.id === 'south_right_shankar_jewellers') {
    const shSign = skinMap.get(`${facade.id}:शंकर ज्वेलर्स`);
    const fuSign = skinMap.get(`${facade.id}:फुजि एकेडेमी`);
    groundBuilt.pier = '#8f724e';
    groundBuilt.fascia = '#221814';
    groundBuilt.bays = [
      { w: f.width * 0.48, kind: 'shutter', tint: '#7d6844', sign: shSign, canopy: '#8c2d26', canopyDrop: 0.65 },
      { w: f.width * 0.52, kind: 'shutter', tint: '#75603e', canopy: '#8c2d26', canopyDrop: 0.65 },
    ];
    if (fuSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: 0.22, w: f.width - 0.44, skin: fuSign, y: 0.55, h: 1.75, z: 0.45, frame: '#9e322b' }];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      e.box(0, (section?.ground ?? 3.35) + 0.1, -0.05, e.W, 0.22, 0.72, '#a8342a');
    };
  } else if (facade.id === 'side_west_pink_balcony') {
    const fjSign = skinMap.get(`${facade.id}:Fuji Institute`);
    groundBuilt.pier = '#d8cfd4';
    groundBuilt.fascia = '#c8bfc4';
    groundBuilt.bays = [
      { w: f.width * 0.36, kind: 'shutter', tint: '#73787d' },
      { w: f.width * 0.38, kind: 'shutter', tint: '#6e7378', canopy: '#3d745a', canopyDrop: 0.65 },
      { w: f.width * 0.26, kind: 'recess', tint: '#262321' },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'baluster';
      fl.rail = '#ece6ea';
      fl.slab = '#eab0bf';
    }
    if (fjSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: f.width * 0.25, w: f.width * 0.55, skin: fjSign, y: 0.35, h: 0.68, z: 0.36 }];
    }
  } else if (facade.id === 'south_left_06_glazed_tower' && section) {
    const sigmaSign = skinMap.get(`${facade.id}:SIGMA ABROAD STUDY`);
    const budSign = skinMap.get(`${facade.id}:बुद्ध सुब्बा ज्वेलरी`);
    groundBuilt.pier = '#dbd3c2';
    groundBuilt.fascia = '#c83228';
    groundBuilt.bays = [
      { w: f.width * 0.34, kind: 'shutter', tint: '#5f4038', sign: budSign },
      { w: f.width * 0.30, kind: 'recess', tint: '#201e1b' },
      { w: f.width * 0.36, kind: 'shutter', tint: '#6e7278' },
    ];
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      const base = section.ground - 0.05;
      // Full cobalt-blue curtain glass facade with metallic corner piers (Images 14 & 15)
      e.glass(0.24, base, -0.08, e.W - 0.48, top - base - 0.35, 5, 4, art.blueGlass, '#d6d4cc', '#1c4a9c');
      e.box(0.02, base, -0.06, 0.24, top - base, 0.32, '#d6d4cc');
      e.box(e.W - 0.26, base, -0.06, 0.24, top - base, 0.32, '#d6d4cc');
      if (sigmaSign) e.sign(0.28, base + 0.15, 0.12, e.W - 0.56, 1.05, sigmaSign, '#205298');
    };
  } else if (facade.id === 'south_left_07_white_block') {
    for (const bay of groundBuilt.bays) bay.sign = undefined;
    const sign = skinMap.get(`${facade.id}:न्यू शुभ लाभ स्टोर`) ?? skinMap.get(`${facade.id}:PRIME BANK`);
    groundBuilt.pier = '#eae7df';
    groundBuilt.fascia = '#c82b24';
    groundBuilt.bays = [
      { w: f.width * 0.48, kind: 'shutter', tint: '#63686d', sign },
      { w: f.width * 0.52, kind: 'shutter', tint: '#595e63', canopy: '#d4d0c5', canopyDrop: 0.72 },
    ];
  } else if (facade.id === 'south_left_blue_balconies') {
    const ganSign = skinMap.get(`${facade.id}:न्यू गणेश ज्वेलर्स`);
    const shubhSign = skinMap.get(`${facade.id}:शुभलक्ष्मी स्टोर`);
    const grihSign = skinMap.get(`${facade.id}:गृहलक्ष्मी ज्वेलर्स`);
    groundBuilt.pier = '#dfd9ce';
    groundBuilt.fascia = '#b82a24';
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'shutter', tint: '#4b2d26', sign: ganSign, canopy: '#9e382e', canopyDrop: 0.78 },
      { w: f.width * 0.36, kind: 'shutter', tint: '#696e74', sign: shubhSign, canopy: '#686d72', canopyDrop: 0.78 },
      { w: f.width * 0.36, kind: 'shutter', tint: '#64696f', sign: grihSign, canopy: '#686d72', canopyDrop: 0.78 },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'baluster';
      fl.rail = '#ece8df';
      fl.slab = '#5e85b4';
    }
    upperBuilt.roofRail = 'baluster';
    upperBuilt.roofRailColour = '#ece8df';
  } else if (facade.id === 'south_left_green_balconies') {
    const japSign = skinMap.get(`${facade.id}:Japan`);
    const laxSign = skinMap.get(`${facade.id}:लक्ष्मी भण्डार ज्वेलर्स`);
    const swaSign = skinMap.get(`${facade.id}:स्वर्ण लक्ष्मी ज्वेलर्स`);
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#b82c26';
    groundBuilt.bays = [
      { w: f.width * 0.35, kind: 'shutter', tint: '#63686e', sign: laxSign, canopy: '#75797d', canopyDrop: 0.75 },
      { w: f.width * 0.35, kind: 'shutter', tint: '#5f646a', sign: swaSign, canopy: '#75797d', canopyDrop: 0.75 },
      { w: f.width * 0.30, kind: 'open', room: 'goods', canopy: '#686d72', canopyDrop: 0.75 },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'baluster';
      fl.rail = '#ece8df';
      fl.slab = '#219673';
    }
    if (japSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: f.width * 0.32, w: f.width * 0.56, skin: japSign, y: 0.35, h: 0.65, z: 0.42, frame: '#b83028' }];
    }
    upperBuilt.roofRail = 'baluster';
    upperBuilt.roofRailColour = '#ece8df';
  } else if (facade.id === 'south_left_drown_momo') {
    const momoSign = skinMap.get(`${facade.id}:DROWN MOMO HOUSE`);
    groundBuilt.pier = '#cfc8ba';
    groundBuilt.fascia = '#2e7552';
    groundBuilt.bays = [
      { w: f.width * 0.55, kind: 'shutter', tint: '#5a5e64', canopy: '#20729c', canopyDrop: 0.85 },
      { w: f.width * 0.45, kind: 'open', room: 'goods' },
    ];
    if (momoSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: 0.25, w: f.width - 0.5, skin: momoSign, y: 1.9, h: 0.68, z: 0.38 }];
    }
  } else if (facade.id === 'south_left_global_tower') {
    const globSign = skinMap.get(`${facade.id}:Global STUDY ABROAD`);
    const gariSign = skinMap.get(`${facade.id}:Garima Bikas Bank`);
    const omSign = skinMap.get(`${facade.id}:ॐ आभूषण ज्वेलर्स`);
    const samSign = skinMap.get(`${facade.id}:SAMSUNG Galaxy`);
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#207898';
    groundBuilt.bays = [
      { w: f.width * 0.28, kind: 'shutter', tint: '#797e83', sign: gariSign },
      { w: f.width * 0.26, kind: 'shutter', tint: '#63473e', sign: omSign },
      { w: f.width * 0.24, kind: 'open', room: 'lobby', sign: samSign },
      { w: f.width * 0.22, kind: 'shutter', tint: '#e0c64e' },
    ];
    const g = section?.ground ?? 3.35;
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      // Silver ACP cladding paneled tower + reflective blue grid tiles (Image 11)
      e.box(0.28, g, -0.05, e.W - 0.56, top - g, 0.16, '#b8bdc4');
      e.glass(0.45, g + 0.25, 0.12, e.W - 0.9, top - g - 0.55, 6, 4, art.blueGlass, '#6f747b', '#2b5ea8');
      e.box(0.02, g, -0.04, 0.28, top - g + 0.3, 0.34, '#cfd4d9');
      e.box(e.W - 0.30, g, -0.04, 0.28, top - g + 0.3, 0.34, '#cfd4d9');
      if (globSign) e.sign(e.W * 0.15, top + 0.2, -0.1, e.W * 0.52, 1.55, globSign, '#8eb844');
    };
  } else if (facade.id === 'south_left_pink_balcony_3f') {
    groundBuilt.pier = '#dfd5d8';
    groundBuilt.fascia = '#2d683b';
    groundBuilt.bays = [
      { w: f.width * 0.54, kind: 'open', room: 'clothes', canopy: '#2b6a3b', canopyDrop: 0.78 },
      { w: f.width * 0.46, kind: 'shutter', tint: '#797d82' },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'baluster';
      fl.rail = '#ecdde2';
      fl.slab = '#e292a7';
    }
    upperBuilt.roofRail = 'baluster';
    upperBuilt.roofRailColour = '#ecdde2';
  } else if (facade.id === 'south_left_aramex_dolly') {
    const araSign = skinMap.get(`${facade.id}:aramex`);
    const dolSign = skinMap.get(`${facade.id}:New Dolly Emporium`);
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#222426';
    groundBuilt.bays = [
      { w: f.width * 0.45, kind: 'shutter', tint: '#797e83' },
      { w: f.width * 0.55, kind: 'open', room: 'clothes', sign: dolSign, canopy: '#348a46', canopyStripe: '#e5422e', canopyDrop: 0.85 },
    ];
    if (araSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: f.width * 0.22, w: f.width * 0.48, skin: araSign, y: 0.42, h: 0.92, z: 0.42, frame: '#d6d2c9' }];
    }
  } else if (facade.id === 'south_left_goldstar_3f') {
    const gsSign = skinMap.get(`${facade.id}:GoldStar`);
    const papSign = skinMap.get(`${facade.id}:इटहरी पप्पु टेलर्स`);
    groundBuilt.pier = '#eae7df';
    groundBuilt.fascia = '#21489e';
    groundBuilt.bays = [
      { w: f.width * 0.22, kind: 'recess', tint: '#1f1e1c' },
      { w: f.width * 0.39, kind: 'shutter', tint: '#72777d', sign: gsSign, canopy: '#2055aa', canopyDrop: 0.78 },
      { w: f.width * 0.39, kind: 'shutter', tint: '#6d7278', canopy: '#2055aa', canopyDrop: 0.78 },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'bars';
      fl.rail = '#245aa8';
      fl.slab = '#b83028';
    }
    if (papSign && upperBuilt.floors[0]) {
      upperBuilt.floors[0].signs = [{ x: f.width * 0.16, w: f.width * 0.72, skin: papSign, y: 2.05, h: 0.65, z: 0.44 }];
    }
  } else if (facade.id === 'south_left_kusum_2f') {
    const kSign = skinMap.get(`${facade.id}:कुसुम गिफ्ट`);
    groundBuilt.pier = '#dbd1c0';
    groundBuilt.fascia = '#b8ad9c';
    groundBuilt.bays = [
      { w: f.width * 0.33, kind: 'shutter', tint: '#73787d', sign: kSign, canopy: '#dce0e6', canopyDrop: 0.72 },
      { w: f.width * 0.34, kind: 'shutter', tint: '#6f7479', canopy: '#3b6ea5', canopyDrop: 0.72 },
      { w: f.width * 0.33, kind: 'shutter', tint: '#73787d', canopy: '#285296', canopyDrop: 0.72 },
    ];
    if (upperBuilt.floors[0]) {
      upperBuilt.floors[0].railKind = 'bars';
      upperBuilt.floors[0].rail = '#245aa8';
      upperBuilt.floors[0].slab = '#d8c7af';
    }
  } else if (facade.id === 'south_left_itahari_gahana') {
    const itSign = skinMap.get(`${facade.id}:इटहरी गहना गृह`);
    const moSign = skinMap.get(`${facade.id}:म म कर्नर`);
    groundBuilt.pier = '#ede5d2';
    groundBuilt.fascia = '#282623';
    groundBuilt.bays = [
      { w: f.width * 0.35, kind: 'open', room: 'lobby', sign: itSign },
      { w: f.width * 0.32, kind: 'open', room: 'goods', sign: moSign },
      { w: f.width * 0.33, kind: 'shutter', tint: '#6a6f75' },
    ];
  } else if (facade.id === 'south_left_ashtalaxmi') {
    const ashSign = skinMap.get(`${facade.id}:अष्टलक्ष्मी साडी`);
    const manSign = skinMap.get(`${facade.id}:मनकामना ज्वेलर्स`);
    groundBuilt.pier = '#dfd2c4';
    groundBuilt.fascia = '#9e3830';
    groundBuilt.bays = [
      { w: f.width * 0.56, kind: 'open', room: 'clothes', sign: ashSign, canopy: '#c8322a', canopyDrop: 0.78 },
      { w: f.width * 0.44, kind: 'shutter', tint: '#7b8086', sign: manSign },
    ];
  } else if (facade.id === 'south_left_indradeep_cloth' || facade.id === 'south_left_sohan_kurta') {
    const signKey = facade.id === 'south_left_indradeep_cloth' ? 'न्यू इन्द्र क्लोथ' : 'सोहन कुर्ता हाउस';
    const bSign = skinMap.get(`${facade.id}:${signKey}`);
    groundBuilt.pier = '#e4dfd6';
    groundBuilt.fascia = facade.id === 'south_left_sohan_kurta' ? '#b82824' : '#21549e';
    groundBuilt.bays = facade.id === 'south_left_indradeep_cloth'
      ? [{ w: f.width, kind: 'open', room: 'clothes', sign: bSign, canopy: '#c6baa8', canopyStripe: '#3a342c', canopyDrop: 0.85 }]
      : [
          { w: f.width * 0.68, kind: 'shutter', tint: '#6e7379', sign: bSign, canopy: '#c43a40', canopyDrop: 0.8 },
          { w: f.width * 0.32, kind: 'recess', tint: '#201e1b' },
        ];
    if (upperBuilt.floors[1]) {
      upperBuilt.floors[1] = {
        kind: 'curtain',
        inset: 0.14,
        slab: '#eceae4',
        skin: art.blueGlass,
        wins: [{ x: 0.18, w: f.width - 0.36, h: 2.35, sill: 0.1, cols: 4, frame: '#ebe8e0', tint: '#2864b8' }],
      };
    }
    upperBuilt.roofRail = 'baluster';
    upperBuilt.roofRailColour = '#ece8df';
  } else if (facade.id === 'south_left_lmc_diamond') {
    const dSign = skinMap.get(`${facade.id}:डाइमण्ड ज्वेलरी`);
    const lSign = skinMap.get(`${facade.id}:LMC`);
    const pSign = skinMap.get(`${facade.id}:डल्फिन फार्मेसी`);
    groundBuilt.pier = '#727579';
    groundBuilt.fascia = '#212326';
    groundBuilt.bays = [
      { w: f.width * 0.34, kind: 'shutter', tint: '#333742', sign: dSign },
      { w: f.width * 0.34, kind: 'shutter', tint: '#63686f', sign: lSign },
      { w: f.width * 0.32, kind: 'shutter', tint: '#6e7278', sign: pSign, canopy: '#2d7552', canopyDrop: 0.72 },
    ];
    for (const fl of upperBuilt.floors) {
      fl.railKind = 'bars';
      fl.rail = '#24272a';
      fl.slab = '#666b71';
    }
    if (upperBuilt.floors[1]) {
      upperBuilt.floors[1].wins = [
        { x: 0.35, w: Math.max(1.2, f.width * 0.24), h: 1.45, sill: 0.55, cols: 2, frame: '#d8dadf', tint: '#2960ab' },
        { x: f.width * 0.36, w: Math.max(1.2, f.width * 0.22), h: 1.45, sill: 0.55, cols: 2, frame: '#d8dadf', tint: '#2960ab' },
        { x: f.width * 0.67, w: Math.max(1.2, f.width * 0.24), h: 1.45, sill: 0.55, cols: 2, frame: '#d8dadf', tint: '#2960ab' },
      ];
    }
    const details = upperBuilt.extra;
    upperBuilt.extra = (e, top) => {
      details?.(e, top);
      const g = section?.ground ?? 3.25;
      // Crimson I-beam apron between ground & 1F (Images 6 & 7)
      e.box(0, g + 2.75, 0.24, e.W, 0.24, 0.32, '#9e2824');
    };
  } else if (facade.id === 'south_left_post_arch_corner') {
    groundBuilt.pier = '#dbd6ca';
    groundBuilt.fascia = '#28645d';
    groundBuilt.bays = [
      { w: f.width * 0.50, kind: 'shutter', tint: '#384c52', canopy: '#266a62', canopyDrop: 0.72 },
      { w: f.width * 0.50, kind: 'shutter', tint: '#46585e', canopy: '#266a62', canopyDrop: 0.72 },
    ];
  } else if (facade.id === 'south_left_post_arch_tall') {
    groundBuilt.pier = '#8f9397';
    groundBuilt.fascia = '#75797d';
    for (const fl of upperBuilt.floors) {
      fl.kind = 'windows';
      fl.slab = '#9a9ea2';
      fl.wins = [
        { x: 0.4, w: Math.max(1.1, f.width * 0.24), h: 1.4, sill: 0.65, cols: 2, frame: '#45484c', tint: '#2962ad' },
        { x: f.width * 0.36, w: Math.max(1.1, f.width * 0.24), h: 1.4, sill: 0.65, cols: 2, frame: '#45484c', tint: '#2962ad' },
        { x: f.width * 0.69, w: Math.max(1.1, f.width * 0.24), h: 1.4, sill: 0.65, cols: 2, frame: '#45484c', tint: '#2962ad' },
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
  if (primary.id === 'south_right_fenced_lot') {
    const lot = new Lot(ring, clip);
    return {
      id,
      name: primary.id,
      clip,
      ground: 0.14,
      levels: [],
      wall: '#557836',
      sideWall: '#4b6b2f',
      parapet: 0,
      faces: lot.edges().map((edge) => ({
        dir: [edge.out.x, edge.out.y],
        hint: [edge.a.x, edge.a.y],
        minDot: 0.97,
        row: edge.out.x > 0.7 ? 'south-right' : undefined,
        recess: 0,
        pier: '#557836',
        fascia: '#557836',
        bays: [{ w: edge.width, kind: 'blank' }],
        floors: [],
        roofRail: 'none',
      })),
    };
  }
  if (primary.archetype_hint === 'corner_garden' && !clip) {
    return cornerGardenSpec(id, primary, ring);
  }
  const lot = new Lot(ring, clip);
  const { ground, levels } = resolveHeightPlan(facades, record);
  const wall = primary.id === 'gorkha_department_store' ? '#52697b'
    : primary.id === 'aakesh_arcade' ? '#648582'
      : primary.id === 'north_left_05_xiaomi' ? '#d98aa0' : resolveUpperWallColor(primary);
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
        // The split's own facade controls its mass and materials; only include
        // sibling facades explicitly referenced by split.faces (plus 10b47d89's shared mass).
        const referencedIds = new Set(split.faces?.map((sf) => sf.facadeId).filter(Boolean) ?? []);
        const groupFacades = prefix === '10b47d89' && split.faces?.length
          ? facades
          : [subFacade, ...facades.filter((f) => f !== subFacade && referencedIds.has(f.id))];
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
