/**
 * Fixed-time signal plan for the proposed four-way junction at Itahari Chowk.
 *
 * This is an in-game layout, not a record of the real junction's controller. Each
 * approach gets its own green in turn (vehicles circulate the island, so any green
 * conflicts with every crossing), then an exclusive pedestrian phase while every
 * vehicle signal shows red. Every change of right-of-way passes through an all-red
 * clearance interval.
 *
 * Nepal drives on the left: approach order follows the clockwise circulation
 * (north → east → south → west), the same way traffic flows round the island.
 */

export const APPROACHES = ['north', 'east', 'south', 'west'] as const;
export type Approach = (typeof APPROACHES)[number];
export type VehicleAspect = 'red' | 'amber' | 'green';
/** walk = steady green figure; clear = flashing green (finish crossing, don't start); stop = red. */
export type WalkAspect = 'walk' | 'clear' | 'stop';

export interface SignalTiming {
  green: number;
  amber: number;
  allRed: number;
  walk: number;
  clear: number;
}

/** Short enough to see a full cycle while standing at a kerb (about a minute). */
export const DEMO_TIMING: SignalTiming = { green: 9, amber: 3, allRed: 2, walk: 9, clear: 5 };

export interface SignalState {
  vehicle: Record<Approach, VehicleAspect>;
  walk: WalkAspect;
  /** Human-readable phase name, e.g. "north green" or "pedestrians". */
  phase: string;
  /** Seconds left in the current interval. */
  remaining: number;
}

interface Interval {
  seconds: number;
  phase: string;
  green?: Approach;
  amber?: Approach;
  walk?: WalkAspect;
}

export function signalPlan(timing: SignalTiming = DEMO_TIMING): Interval[] {
  const plan: Interval[] = [];
  for (const a of APPROACHES) {
    plan.push({ seconds: timing.green, phase: `${a} green`, green: a });
    plan.push({ seconds: timing.amber, phase: `${a} amber`, amber: a });
    plan.push({ seconds: timing.allRed, phase: 'all red' });
  }
  plan.push({ seconds: timing.walk, phase: 'pedestrians', walk: 'walk' });
  plan.push({ seconds: timing.clear, phase: 'pedestrians clearing', walk: 'clear' });
  plan.push({ seconds: timing.allRed, phase: 'all red' });
  return plan;
}

export function cycleLength(timing: SignalTiming = DEMO_TIMING) {
  return signalPlan(timing).reduce((sum, i) => sum + i.seconds, 0);
}

export function signalState(seconds: number, timing: SignalTiming = DEMO_TIMING): SignalState {
  const plan = signalPlan(timing);
  const cycle = cycleLength(timing);
  let t = ((seconds % cycle) + cycle) % cycle;
  let interval = plan[0]!;
  for (const i of plan) {
    interval = i;
    if (t < i.seconds) break;
    t -= i.seconds;
  }
  const vehicle = Object.fromEntries(APPROACHES.map((a) => [a, 'red'])) as Record<
    Approach,
    VehicleAspect
  >;
  if (interval.green) vehicle[interval.green] = 'green';
  if (interval.amber) vehicle[interval.amber] = 'amber';
  return {
    vehicle,
    walk: interval.walk ?? 'stop',
    phase: interval.phase,
    remaining: Math.max(0, interval.seconds - t),
  };
}
