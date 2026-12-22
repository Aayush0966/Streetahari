/** A name tag on screen: anchored at the middle of its bottom edge. */
export interface Tag {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Lower goes first. */
  rank: number;
}

/** Part of the screen that names stay out of (a button, a panel). */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const GAP = 5;

/**
 * Which tags can show their name without covering a more important one or anything in
 * `keepOut`. The rest shrink to a dot. Returns one flag per tag, in the order given.
 */
export function declutter(tags: readonly Tag[], keepOut: readonly Box[] = []): boolean[] {
  const shown: Tag[] = [];
  const out = tags.map(() => false);
  const order = tags.map((_, i) => i).sort((a, b) => tags[a]!.rank - tags[b]!.rank);
  for (const i of order) {
    const t = tags[i]!;
    const clash =
      shown.some(
        (o) =>
          Math.abs(o.x - t.x) < (o.w + t.w) / 2 + GAP &&
          t.y - t.h < o.y + GAP &&
          o.y - o.h < t.y + GAP,
      ) ||
      keepOut.some(
        (b) =>
          t.x - t.w / 2 < b.right && t.x + t.w / 2 > b.left && t.y - t.h < b.bottom && t.y > b.top,
      );
    if (clash) continue;
    out[i] = true;
    shown.push(t);
  }
  return out;
}
