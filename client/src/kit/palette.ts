import { mulberry32, pickWeighted } from './random';

/**
 * Wall paint mix for unsurveyed buildings, weighted from the reference board
 * (docs/reference-board.md): mostly white and cream, a lot of bare brick and
 * concrete, then the turmeric / pink / blue / mint / violet accents (plan §8).
 * Survey data and user fixes will replace these per building later.
 */
export const WALL_PAINTS = [
  ['#EDEAE2', 18], // white
  ['#E9DCC0', 14], // cream
  ['#B5B0A6', 12], // bare concrete
  ['#A8583E', 12], // exposed brick
  ['#E2B240', 9], // turmeric yellow
  ['#E39AB0', 7], // pink
  ['#8DB8D8', 7], // sky blue
  ['#A6D3B5', 6], // mint green
  ['#E8935A', 5], // peach orange
  ['#9C86C8', 4], // violet
  ['#BFD58A', 4], // light green
  ['#E07A6A', 2], // salmon
] as const;

export const ROOF_CONCRETE = ['#9E9A92', '#A7A399', '#8F8B84', '#B1ADA4'] as const;

export interface BuildingPaint {
  wall: string;
  roof: string;
}

export function paintFor(seed: number): BuildingPaint {
  const rand = mulberry32(seed);
  const wall = pickWeighted(rand, WALL_PAINTS);
  const roof = ROOF_CONCRETE[Math.floor(rand() * ROOF_CONCRETE.length)]!;
  return { wall, roof };
}
