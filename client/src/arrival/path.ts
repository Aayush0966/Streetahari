/**
 * The last stretch of the journey from space, from above the clouds to the opening view over
 * the chowk. Apogee flies the first part of it and Streetahari the rest, and the rendered
 * film of the descent follows it too, so all three must agree on where the camera is at any
 * moment: this file is the same, word for word, in both repositories.
 *
 * Metres and seconds. x runs east, y up, z south, from the middle of Itahari Chowk.
 */

/** Seconds from the start of the shared stretch until the camera rests over the chowk. */
export const LAND = 9;
/** Where the flight ends: the view Streetahari opens with. */
export const REST = { x: 132, y: 116, z: 296, tx: 2, ty: 22, tz: -8, fov: 55 } as const;
/** The layer of cloud the camera falls through. */
export const CLOUD = { base: 2300, top: 3900 } as const;
/** Deep inside the cloud: from here to there one picture may take over from another. */
export const VEIL = { from: 0.88, hold: 1.12, to: 1.26 } as const;
/** The camera is under the cloud, and the city in plain sight, from here on. */
export const CLEAR = 1.9;

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** The point in the middle of the picture. */
  tx: number;
  ty: number;
  tz: number;
  /** Lean of the horizon, radians. */
  roll: number;
}

const DX = REST.x - REST.tx;
const DZ = REST.z - REST.tz;
const BACK = Math.hypot(DX, DZ);
const SIDE = Math.atan2(DX, DZ);

/** Metres above the ground, and metres back from the chowk, `s` seconds into the stretch. */
export function fall(s: number) {
  const left = 1 - Math.min(LAND, Math.max(0, s)) / LAND;
  const x = 1 - left;
  return {
    up: REST.y + 5084 * left ** 2.2 * Math.exp(-1.2 * x),
    back: BACK + 2300 * left ** 2 * Math.exp(-x),
    /** Bearing the camera stands at, radians from south towards east. */
    side: SIDE - 0.3 * left * left,
    roll: -0.05 * Math.sin(Math.PI * x) * left,
  };
}

export function arrive(s: number): Pose {
  const { up, back, side, roll } = fall(s);
  return {
    x: REST.tx + Math.sin(side) * back,
    y: up,
    z: REST.tz + Math.cos(side) * back,
    tx: REST.tx,
    ty: REST.ty,
    tz: REST.tz,
    roll,
  };
}

/** The moment of the stretch at which the camera is `up` metres high. */
export function momentAt(up: number) {
  let [a, b] = [0, LAND];
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (fall(m).up > up) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

/**
 * Both sides draw the same cloud from one clock: at `at` (milliseconds since 1970) the flight
 * stood at `s`, `rate` of its seconds pass in one of ours, and the wind had blown for `wind`.
 */
export interface Clock {
  at: number;
  s: number;
  rate: number;
  wind: number;
  /** Kilometres of cloud that went by while the flight waited, and how many more a second. */
  flow: number;
  drift: number;
  /** Vertical field of view, degrees. */
  fov: number;
}

export const now = () => performance.timeOrigin + performance.now();

export function read(clock: Clock, time = now()): Clock {
  const gone = Math.max(0, time - clock.at) / 1000;
  return {
    ...clock,
    at: time,
    s: clock.s + gone * clock.rate,
    wind: clock.wind + gone,
    flow: clock.flow + gone * clock.drift,
  };
}
