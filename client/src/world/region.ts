import { asset } from '../kit/asset';

/**
 * The country between Itahari and the hills: numbers written by pipeline/08_region.py.
 * Heights and forest cover on grids, the Koshi Highway up to Bhedetar, the Budhi Khola and
 * the houses of Dharan. The city still opens without it.
 */

type NumberType = 'int16' | 'uint16' | 'uint8';

export interface RegionPlace {
  id: string;
  x: number;
  z: number;
  kind: 'forest' | 'town' | 'hill' | 'temple' | 'river';
}

export interface RegionDoc {
  version: 1;
  /** West, north, east and south edge in scene metres. */
  extent: [number, number, number, number];
  heights: { cell: number; cols: number; rows: number; step: number };
  forest: { cell: number; cols: number; rows: number };
  horizon: { bearings: [number, number]; angles: [number, number] };
  bin: Record<string, { type: NumberType; at: number; length: number }>;
  /** Flat [x, z, x, z, …] from the chowk to Bhedetar. */
  highway: number[];
  /** [width, x, z, x, z, …] */
  roads: number[][];
  /** Budhi Khola every 25 m downstream: x, z, and metres of bed to the left and right. */
  khola: [number, number, number, number][];
  /** The East–West Highway where it crosses the river: flat [x, z, …]. */
  bridge: number[];
  places: RegionPlace[];
}

const ARRAYS = { int16: Int16Array, uint16: Uint16Array, uint8: Uint8Array } as const;

/** The flat, modelled land round the town reaches this far (outskirts.ts). */
export const FLAT = 8000;

export class RegionData {
  /** Scene heights (m), rows from the north edge down to the flat land. */
  readonly heights: Float32Array;
  private readonly forest: Uint8Array;

  constructor(
    readonly doc: RegionDoc,
    private readonly raw: ArrayBuffer,
  ) {
    const { cols, rows, step } = doc.heights;
    const delta = this.numbers('heights');
    const h = (this.heights = new Float32Array(cols * rows));
    let first = 0;
    for (let r = 0; r < rows; r++) {
      let v = (first += delta[r * cols]!);
      h[r * cols] = v * step;
      for (let c = 1; c < cols; c++) h[r * cols + c] = (v += delta[r * cols + c]!) * step;
    }
    this.forest = this.numbers('forest') as Uint8Array;
  }

  numbers(name: string) {
    const { type, at, length } = this.doc.bin[name]!;
    return new ARRAYS[type](this.raw, at, length);
  }

  /**
   * Ground height (m) at a scene position, on the same triangles the hills are drawn with
   * when every `skip`-th grid line is used.
   */
  height(x: number, z: number, skip = 1): number {
    const { cell, cols, rows } = this.doc.heights;
    const [west, north] = this.doc.extent;
    if (z >= north + (rows - 1) * cell) return 0;
    const size = cell * skip;
    const [nx, nz] = [Math.floor((cols - 1) / skip), Math.floor((rows - 1) / skip)];
    const u = Math.min(nx - 1e-6, Math.max(0, (x - west) / size));
    const v = Math.min(nz - 1e-6, Math.max(0, (z - north) / size));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fx, fz] = [u - i, v - j];
    const at = (a: number, b: number) => this.heights[b * skip * cols + a * skip]!;
    const [ne, sw] = [at(i + 1, j), at(i, j + 1)];
    // Each cell is cut from its north-east to its south-west corner.
    if (fx + fz <= 1) {
      const nw = at(i, j);
      return nw + (ne - nw) * fx + (sw - nw) * fz;
    }
    const se = at(i + 1, j + 1);
    return se + (sw - se) * (1 - fx) + (ne - se) * (1 - fz);
  }

  /** Forest cover, 0–1. */
  wood(x: number, z: number): number {
    const { cell, cols, rows } = this.doc.forest;
    const [west, north] = this.doc.extent;
    const u = Math.min(cols - 1.001, Math.max(0, (x - west) / cell - 0.5));
    const v = Math.min(rows - 1.001, Math.max(0, (z - north) / cell - 0.5));
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fx, fz] = [u - i, v - j];
    const at = (a: number, b: number) => this.forest[b * cols + a]!;
    const top = at(i, j) * (1 - fx) + at(i + 1, j) * fx;
    const low = at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx;
    return (top * (1 - fz) + low * fz) / 15;
  }

  get woodCells() {
    return this.forest;
  }
}

/** Points every `gap` metres along a flat [x, z, …] line, with the direction there. */
export function along(line: readonly number[], gap: number, from = 0) {
  const out: { x: number; z: number; dx: number; dz: number; at: number }[] = [];
  let next = from;
  let run = 0;
  for (let i = 0; i + 3 < line.length; i += 2) {
    const [ax, az, bx, bz] = [line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
    for (; next <= run + len; next += gap) {
      const t = next - run;
      out.push({ x: ax + dx * t, z: az + dz * t, dx, dz, at: next });
    }
    run += len;
  }
  return out;
}

export async function loadRegion(signal?: AbortSignal): Promise<RegionData | null> {
  try {
    const [res, bin] = await Promise.all([
      fetch(asset('/tiles/region.json'), { signal }),
      fetch(asset('/tiles/region.bin'), { signal }),
    ]);
    if (!res.ok || !bin.ok || !bin.body) return null;
    if (!res.headers.get('content-type')?.includes('json')) return null;
    const doc = (await res.json()) as RegionDoc;
    if (doc.version !== 1) return null;
    const plain = bin.body.pipeThrough(new DecompressionStream('deflate'));
    return new RegionData(doc, await new Response(plain).arrayBuffer());
  } catch (err) {
    if (!signal?.aborted) console.warn('the north is not loaded; the city opens without it', err);
    return null;
  }
}
