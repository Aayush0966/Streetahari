/**
 * How much the renderer spends per frame. The city opens at Medium, everywhere. Until the
 * visitor chooses for themselves it watches how smoothly it runs, and goes down to Low where
 * Medium is too much.
 */

export type Quality = 'high' | 'medium' | 'low';
export const QUALITIES: readonly Quality[] = ['high', 'medium', 'low'];

export interface Tier {
  /** Upper limit on device pixels per CSS pixel. */
  ratio: number;
  /** And on pixels altogether, in millions: a 4K screen on a laptop asks for four times the work. */
  most: number;
  /** Draw at least this finely, for smoother edges on an ordinary screen. */
  finer?: number;
  /** Multisampling in the effect composer; 0 = draw straight to the canvas, no effects. */
  samples: 0 | 2 | 4;
  /** Samples for the soft shade in corners and lanes (occlusion.ts); 0 = none. */
  shade: number;
  shadowMap: number;
  /** Fog distances and building cut-off at street level (m). */
  walkFog: readonly [number, number];
  walkBuildings: number;
  /** Balconies, signs and washing are drawn within this distance (m). */
  details: number;
}

const NEAR = { walkFog: [120, 290], walkBuildings: 430 } as const;
const FAR = { walkFog: [170, 1100], walkBuildings: Infinity } as const;

/** Best first. */
export const TIERS: readonly Tier[] = [
  { ratio: 2, most: 9, finer: 1.5, samples: 4, shade: 20, shadowMap: 4096, ...FAR, details: 440 },
  { ratio: 1.5, most: 5.6, samples: 4, shade: 14, shadowMap: 4096, ...FAR, details: 320 },
  { ratio: 1.25, most: 3.7, samples: 4, shade: 10, shadowMap: 2048, ...FAR, details: 230 },
  { ratio: 1, most: 2.8, samples: 2, shade: 6, shadowMap: 2048, ...FAR, details: 170 },
  { ratio: 1.5, most: 2.8, samples: 0, shade: 0, shadowMap: 2048, ...NEAR, details: 130 },
  { ratio: 1, most: 2.1, samples: 0, shade: 0, shadowMap: 1024, ...NEAR, details: 90 },
  { ratio: 0.7, most: 1.2, samples: 0, shade: 0, shadowMap: 1024, ...NEAR, details: 60 },
];

/** Where a choice starts. Phones have no effects at Medium. */
export function startTier(quality: Quality, desktop: boolean) {
  return { high: 0, medium: desktop ? 2 : 4, low: 5 }[quality];
}

/** Device pixels per CSS pixel for a view of w × h CSS pixels. */
export function pixelRatio(tier: Tier, screen: number, w: number, h: number) {
  const fits = Math.sqrt((tier.most * 1e6) / Math.max(1, w * h));
  return Math.min(Math.max(Math.min(screen, tier.ratio), tier.finer ?? 0), fits);
}

const WINDOW = 2; // seconds of frames per decision
const TOO_SLOW = 38; // fps
const SMOOTH = 56;

/** Watches frame times and says when to change tier. */
export class FrameWatch {
  private frames: number[] = [];
  private elapsed = 0;
  private goodWindows = 0;
  private slowWindows = 0;

  constructor(
    public tier: number,
    /** Best tier worth trying; raised past any tier that proves too slow. */
    private ceiling = 0,
  ) {}

  /** Forget what was measured, e.g. after loading or a change of view. */
  reset() {
    this.frames = [];
    this.elapsed = 0;
    this.goodWindows = this.slowWindows = 0;
  }

  /** Feed one frame's duration; returns the new tier when it should change. */
  frame(seconds: number): number | null {
    if (seconds <= 0) return null;
    this.frames.push(seconds);
    this.elapsed += seconds;
    if (this.elapsed < WINDOW || this.frames.length < 3) return null;
    // The median ignores one-off hitches (texture uploads, a tab switch).
    const sorted = this.frames.sort((a, b) => a - b);
    const fps = 1 / sorted[Math.floor(sorted.length / 2)]!;
    const [good, slow] = [this.goodWindows, this.slowWindows];
    this.reset();
    const last = TIERS.length - 1;
    if (fps < TOO_SLOW && this.tier < last) {
      // Another program may have been busy: only what lasts counts, unless it is hopeless.
      if (!slow && fps >= TOO_SLOW / 2) {
        this.slowWindows = 1;
        return null;
      }
      this.ceiling = this.tier + 1;
      this.tier = Math.min(last, this.tier + (fps < TOO_SLOW / 2 ? 2 : 1));
      return this.tier;
    }
    if (fps >= SMOOTH && this.tier > this.ceiling) {
      this.goodWindows = good + 1;
      if (this.goodWindows >= 4) {
        this.goodWindows = 0;
        return --this.tier;
      }
    }
    return null;
  }
}
