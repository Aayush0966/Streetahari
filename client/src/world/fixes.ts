import { asset } from '../kit/asset';
import { FINISH, type Finish, type HouseFix } from '../kit/housePlan';

/**
 * What people who know a building say it really looks like: colour, wall, storeys, use and
 * roof. Corrections made here are kept on the visitor's device; ones sent in and checked
 * live in `public/fixes/buildings.json` and everybody sees them.
 */
export type Fixes = Record<string, HouseFix>;
export const FIXES_KEY = 'itahari.fixes';

const FINISHES = Object.keys(FINISH) as Finish[];
const KINDS = ['house', 'shop', 'modern', 'shed'] as const;
const ROOFS = ['flat', 'blue', 'red', 'green'] as const;

/** Keeps only what makes sense; the file or the browser's storage may hold anything. */
export function cleanFix(raw: unknown): HouseFix | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const fix: HouseFix = {};
  if (typeof r.wall === 'string' && /^#[0-9a-f]{6}$/i.test(r.wall)) fix.wall = r.wall;
  if (FINISHES.includes(r.finish as Finish)) fix.finish = r.finish as Finish;
  if (Number.isInteger(r.floors) && (r.floors as number) >= 1 && (r.floors as number) <= 14)
    fix.floors = r.floors as number;
  if (KINDS.includes(r.kind as (typeof KINDS)[number])) fix.kind = r.kind as HouseFix['kind'];
  if (ROOFS.includes(r.roof as (typeof ROOFS)[number])) fix.roof = r.roof as HouseFix['roof'];
  return Object.keys(fix).length ? fix : null;
}

export function cleanFixes(raw: unknown): Fixes {
  if (typeof raw !== 'object' || raw === null) return {};
  const list = (raw as { buildings?: unknown }).buildings ?? raw;
  const out: Fixes = {};
  for (const [id, value] of Object.entries(list as object)) {
    const fix = cleanFix(value);
    if (fix && /^[\w-]{4,64}$/.test(id)) out[id] = fix;
  }
  return out;
}

/** Later layers win, value by value: a new storey count leaves a measured colour alone. */
export function layerFixes(...layers: Fixes[]): Fixes {
  const out: Fixes = {};
  for (const layer of layers)
    for (const [id, fix] of Object.entries(layer)) {
      const below = { ...out[id] };
      // Bare brick or cement in a new layer also takes the paint off.
      if (fix.finish && fix.finish !== 'paint' && fix.finish !== 'tile') delete below.wall;
      out[id] = { ...below, ...fix };
    }
  return out;
}

/** Colours read from an openly licensed drone photo, by `pipeline/07_drone_photo.py`. */
export const loadColours = (signal?: AbortSignal) => load('/tiles/colours.json', signal);
export const loadFixes = (signal?: AbortSignal) => load('/fixes/buildings.json', signal);

async function load(url: string, signal?: AbortSignal): Promise<Fixes> {
  try {
    const res = await fetch(asset(url), { signal });
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return {};
    return cleanFixes(await res.json());
  } catch {
    return {}; // the city opens without them
  }
}

/** The file to send in: only ids and looks, nothing about who made it. */
export const fixesFile = (fixes: Fixes) =>
  JSON.stringify({ version: 1, buildings: fixes }, null, 2) + '\n';
