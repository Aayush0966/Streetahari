import { asset } from '../kit/asset';

/**
 * How green the city is, spot by spot, from the satellite picture the land is drawn with
 * (Sentinel-2, 10 m to a pixel): roofs, concrete and swept earth reflect much more blue
 * than leaves do. It says where gardens and trees belong between the houses.
 */

const LAND = 16000; // metres the picture covers
const HALF = 1060;

export class Green {
  constructor(
    /** 0–255 per pixel, row by row from the north-west. */
    private readonly level: Uint8ClampedArray,
    readonly size: number,
  ) {}

  /** 0 built over or bare … 1 all leaves, at (x, z). */
  at(x: number, z: number) {
    const i = Math.floor(((x + HALF) / (HALF * 2)) * this.size);
    const j = Math.floor(((z + HALF) / (HALF * 2)) * this.size);
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return 0.6;
    return this.level[j * this.size + i]! / 255;
  }

  /** How green it is round about, for the ear. */
  near(x: number, z: number) {
    let sum = 0;
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) sum += this.at(x + i * 24, z + j * 24);
    return Math.min(1, sum / 25 / 0.6);
  }

  /** The same as the blue of a picture ±1,060 m across, for the ground (groundShading.ts). */
  picture(): HTMLCanvasElement | null {
    const c = document.createElement('canvas');
    c.width = c.height = this.size;
    const g = c.getContext('2d');
    if (!g) return null;
    const data = g.createImageData(this.size, this.size);
    this.level.forEach((v, i) => data.data.set([255, 255, v, 255], i * 4));
    g.putImageData(data, 0, 0);
    return c;
  }
}

/** Greenness from the light a pixel reflects (0–255 each, as stored). */
export function greenness(green: number, blue: number) {
  const ratio = (blue / 255) ** 2.2 / Math.max(0.01, (green / 255) ** 2.2);
  return Math.min(1, Math.max(0, (0.98 - ratio) / 0.46));
}

export async function loadGreen(): Promise<Green | null> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // asked for like the texture of the land, so fetched once
    img.src = asset('/textures/land.webp');
    await img.decode();
    const per = img.width / LAND;
    const size = Math.round(HALF * 2 * per);
    const from = Math.round(img.width / 2 - size / 2);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(img, from, from, size, size, 0, 0, size, size);
    const px = g.getImageData(0, 0, size, size).data;
    const level = new Uint8ClampedArray(size * size);
    for (let i = 0; i < level.length; i++)
      level[i] = greenness(px[i * 4 + 1]!, px[i * 4 + 2]!) * 255;
    return new Green(level, size);
  } catch {
    return null;
  }
}
