/**
 * The day in Itahari: how busy the pavements, roads and shops are at each hour. Shapes are
 * the ordinary rhythm of a Terai market town (early market, office and school rush, quiet
 * after lunch, a long evening on the street), not counts.
 */
type Curve = readonly (readonly [hour: number, level: number])[];

const CURVES = {
  /** People out and about. */
  crowd: [
    [0, 0.03], [4.5, 0.06], [6, 0.32], [8, 0.55], [10, 0.9], [13, 0.6], [15, 0.65], [17.5, 1], [19.5, 0.7], [21, 0.28], [22.5, 0.07],
  ],
  traffic: [
    [0, 0.1], [4.5, 0.14], [6.5, 0.5], [9.5, 1], [13, 0.72], [17, 1], [19.5, 0.7], [21.5, 0.3], [23, 0.12],
  ],
  /** Shutters up, keepers at the front. */
  shops: [
    [0, 0], [6.3, 0], [7.5, 0.5], [9.5, 1], [19, 1], [20.5, 0.35], [21.5, 0],
  ],
  /** Vegetable sellers on the ground at first light. */
  market: [
    [0, 0], [5, 0], [5.8, 1], [8.6, 1], [9.6, 0],
  ],
  pupils: [
    [0, 0], [8.8, 0], [9.3, 1], [9.9, 1], [10.3, 0], [15.4, 0], [15.8, 1], [16.6, 1], [17.1, 0],
  ],
} satisfies Record<string, Curve>; // prettier-ignore

export type Pulse = Record<keyof typeof CURVES, number>;

function at(curve: Curve, hour: number) {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 0; i < curve.length; i++) {
    const [a, la] = curve[i]!;
    const [b, lb] = curve[i + 1] ?? [24 + curve[0]![0], curve[0]![1]];
    if (h >= a && h < b) return la + ((lb - la) * (h - a)) / (b - a);
  }
  return curve[0]![1];
}

/** `weekday` 0 Sunday … 6 Saturday, the weekly holiday: no school. */
export function pulse(hour: number, weekday: number): Pulse {
  const out = {} as Pulse;
  for (const key of Object.keys(CURVES) as (keyof Pulse)[]) out[key] = at(CURVES[key], hour);
  if (weekday === 6) {
    out.pupils = 0;
    out.traffic *= 0.75;
  }
  return out;
}
