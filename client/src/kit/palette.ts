import { mulberry32, pickWeighted } from './random';

/**
 * Wall paint mix for unsurveyed buildings, weighted by the walls measured in the 2023 drone
 * photo (`pipeline/07_drone_photo.py`): mostly white, cream and bare cement, then sky blue,
 * pink and mint, and few strong colours. Bare brick is commoner than the photo's few walls,
 * since low old houses hide behind others. Measured colours and corrections replace these.
 */
export const WALL_PAINTS = [
  ['#E9E5DC', 27], // white
  ['#E6D8BE', 15], // cream
  ['#B5B0A6', 12], // bare concrete
  ['#A8583E', 6], // exposed brick
  ['#E3C06A', 4], // turmeric yellow
  ['#D9A0A8', 7], // pink
  ['#93BBD0', 12], // sky blue
  ['#A3CBB2', 6], // mint green
  ['#DDAA8C', 5], // peach
  ['#9C8FBE', 1], // violet
  ['#BFCF98', 3], // light green
  ['#D98A7A', 2], // salmon
] as const;

const ROOF_CONCRETE = ['#9E9A92', '#A7A399', '#8F8B84', '#B1ADA4'] as const;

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
