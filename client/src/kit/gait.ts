import * as THREE from 'three';

/**
 * How people move. Every body has the same seventeen bones but its own proportions, so each
 * gets its own movements: a walk whose feet stay where they are put down, and the ways people
 * stand about, sit, pray and ride. All of it is worked out once when the city loads and handed
 * to the graphics card as one small picture of matrices (people.ts).
 *
 * Metres, facing +x, y up, the right hand at +z.
 */

export const BONES = [
  'hips', 'spine', 'chest', 'neck', 'head',
  'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
] as const; // prettier-ignore
export type Bone = (typeof BONES)[number];
const PARENT: Record<Bone, Bone | null> = {
  hips: null, spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  armL: 'chest', foreL: 'armL', handL: 'foreL', armR: 'chest', foreR: 'armR', handR: 'foreR',
  thighL: 'hips', shinL: 'thighL', footL: 'shinL', thighR: 'hips', shinR: 'thighR', footR: 'shinR',
}; // prettier-ignore

/** A body at rest: where its joints are, how tall it is, how far its chest reaches forward. */
export interface Body {
  joints: Record<Bone, THREE.Vector3>;
  height: number;
  front: number;
  /** From each wrist to the middle of the hand, at rest. */
  palm: { L: THREE.Vector3; R: THREE.Vector3 };
}

/** The movements, with how many pictures each has and how long one round takes (s). */
export const CLIPS = {
  /** One round is two steps; its place comes from the distance walked. */
  walk: { frames: 32, seconds: 1 },
  /** The same with an umbrella in the right hand. */
  walkHold: { frames: 32, seconds: 1 },
  stand: { frames: 32, seconds: 11 },
  hold: { frames: 16, seconds: 7 },
  fold: { frames: 16, seconds: 6 },
  behind: { frames: 16, seconds: 8 },
  phone: { frames: 16, seconds: 7 },
  talk: { frames: 48, seconds: 6.5 },
  cheer: { frames: 32, seconds: 1.7 },
  pray: { frames: 16, seconds: 6 },
  sit: { frames: 32, seconds: 8 },
  seat: { frames: 8, seconds: 6 },
  ride: { frames: 8, seconds: 4 },
  pillion: { frames: 8, seconds: 5 },
} as const;
export type Clip = keyof typeof CLIPS;
export const CLIP_NAMES = Object.keys(CLIPS) as Clip[];

/** First row of each clip; one more row than frames, the first again, so it can loop. */
export const CLIP_ROW = {} as Record<Clip, number>;
export const ROWS = CLIP_NAMES.reduce((at, name) => {
  CLIP_ROW[name] = at;
  return at + CLIPS[name].frames + 1;
}, 0);

/** Metres walked in one round of `walk` by someone 1.65 m tall. */
export const CYCLE = 1.36;
/** The share of a round each foot is on the ground. */
const STANCE = 0.62;

const TAU = Math.PI * 2;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Turns a limb from lying along `dir` with its joint pointing to `pole`. */
function frame(dir: THREE.Vector3, pole: THREE.Vector3) {
  const y = dir.clone().normalize();
  const x = pole.clone().addScaledVector(y, -pole.dot(y));
  if (x.lengthSq() < 1e-8) x.copy(Math.abs(y.x) < 0.9 ? X : Y).addScaledVector(y, -y.x);
  x.normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)),
  );
}

interface Arm {
  /** Where the wrist goes … */
  to?: THREE.Vector3;
  /** … and which way the elbow points; */
  elbow?: THREE.Vector3;
  /** or how the arm hangs: forward swing, bend of the elbow, out from the body (radians). */
  swing?: number;
  bend?: number;
  out?: number;
  /** Turn of the hand about the forearm. */
  twist?: number;
}
interface Leg {
  to: THREE.Vector3;
  /** Toes up. */
  pitch?: number;
  /** Toes out. */
  yaw?: number;
  knee?: THREE.Vector3;
}
interface Stance {
  hips: THREE.Vector3;
  /** Turns: [forward lean, to the left about the vertical, towards the right shoulder]. */
  pelvis?: Turn;
  chest?: Turn;
  head?: Turn;
  L: { arm: Arm; leg: Leg };
  R: { arm: Arm; leg: Leg };
}
type Turn = readonly [number, number, number];

const turned = ([lean, yaw, roll]: Turn = [0, 0, 0]) =>
  new THREE.Quaternion()
    .setFromAxisAngle(Y, yaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(Z, -lean))
    .multiply(new THREE.Quaternion().setFromAxisAngle(X, roll));

export class Mover {
  readonly at = {} as Record<Bone, THREE.Vector3>;
  readonly turn = {} as Record<Bone, THREE.Quaternion>;
  private readonly rest: Record<Bone, THREE.Vector3>;
  /** Size against someone of 1.65 m. */
  readonly k: number;

  constructor(readonly body: Body) {
    this.rest = body.joints;
    this.k = body.height / 1.65;
    for (const b of BONES) {
      this.at[b] = this.rest[b].clone();
      this.turn[b] = new THREE.Quaternion();
    }
  }

  private follow(bone: Bone, turn: THREE.Quaternion) {
    const up = PARENT[bone]!;
    this.turn[bone].copy(turn);
    this.at[bone]
      .copy(this.rest[bone])
      .sub(this.rest[up])
      .applyQuaternion(this.turn[up])
      .add(this.at[up]);
  }

  /** Leg and foot. */
  get leg() {
    const { thighL, shinL, footL } = this.rest;
    return thighL.distanceTo(shinL) + shinL.distanceTo(footL);
  }

  /** Two bones bent so that the end of the second is at `to`. */
  private reach(
    a: Bone,
    b: Bone,
    c: Bone,
    to: THREE.Vector3,
    pole: THREE.Vector3,
    own: THREE.Vector3,
  ) {
    const { rest, at } = this;
    const from = at[a];
    const l1 = rest[a].distanceTo(rest[b]);
    const l2 = rest[b].distanceTo(rest[c]);
    const way = to.clone().sub(from);
    const d = Math.min(Math.max(way.length(), Math.abs(l1 - l2) + 1e-3), (l1 + l2) * 0.9995);
    way.normalize();
    const side = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const joint = from
      .clone()
      .addScaledVector(way, along)
      .addScaledVector(side, Math.sqrt(Math.max(0, l1 * l1 - along * along)));
    const end = from.clone().addScaledVector(way, d);
    this.aim(a, b, joint.clone().sub(from), side, own);
    at[b].copy(joint);
    this.aim(b, c, end.clone().sub(joint), side, own);
    at[c].copy(end);
  }

  private aim(a: Bone, b: Bone, dir: THREE.Vector3, pole: THREE.Vector3, own: THREE.Vector3) {
    const before = frame(this.rest[b].clone().sub(this.rest[a]), own);
    this.turn[a].copy(frame(dir, pole)).multiply(before.invert());
  }

  pose(s: Stance) {
    const { at, turn, rest } = this;
    const pelvis = turned(s.pelvis);
    const chest = turned(s.chest);
    at.hips.copy(s.hips);
    turn.hips.copy(pelvis);
    this.follow('spine', pelvis.clone().slerp(chest, 0.5));
    this.follow('chest', chest);
    const head = turned(s.head);
    this.follow('neck', chest.clone().slerp(head, 0.5));
    this.follow('head', head);
    for (const side of ['L', 'R'] as const) {
      const out = side === 'R' ? 1 : -1;
      const { arm, leg } = s[side];
      // Legs.
      const thigh: Bone = `thigh${side}`;
      const foot: Bone = `foot${side}`;
      this.follow(thigh, pelvis);
      const yaw = (leg.yaw ?? 0) * -out;
      const knee = leg.knee ?? v3(Math.cos(yaw), 0.05, -Math.sin(yaw));
      this.reach(thigh, `shin${side}`, foot, leg.to, knee, X);
      turn[foot]
        .setFromAxisAngle(Y, yaw)
        .multiply(new THREE.Quaternion().setFromAxisAngle(Z, leg.pitch ?? 0));
      // Arms.
      const upper: Bone = `arm${side}`;
      const fore: Bone = `fore${side}`;
      const hand: Bone = `hand${side}`;
      this.follow(upper, chest);
      const own = v3(-1, 0, 0);
      if (arm.to) {
        this.reach(upper, fore, hand, arm.to, arm.elbow ?? v3(-1, -0.6, out * 0.5), own);
      } else {
        const { swing = 0, bend = 0.2, out: wide = 0.12 } = arm;
        const dir = (a: number, o: number) =>
          v3(
            Math.sin(a) * Math.cos(o),
            -Math.cos(a) * Math.cos(o),
            Math.sin(o) * out,
          ).applyAxisAngle(Y, (s.chest?.[1] ?? 0) * 0.6);
        const u = dir(swing, wide);
        const f = dir(swing + bend, wide * 0.25);
        const pole = v3(-1, 0, 0);
        this.aim(upper, fore, u, pole, own);
        at[fore].copy(at[upper]).addScaledVector(u, rest[upper].distanceTo(rest[fore]));
        this.aim(fore, hand, f, pole, own);
        at[hand].copy(at[fore]).addScaledVector(f, rest[fore].distanceTo(rest[hand]));
      }
      // The hand carries on where the forearm points, nearly.
      const f = at[hand].clone().sub(at[fore]).normalize();
      const rested = this.body.palm[side].clone().normalize();
      const elbow = v3(-1, 0, 0).applyQuaternion(turn[fore]);
      turn[hand].copy(turn[fore]).slerp(frame(f, elbow).multiply(frame(rested, own).invert()), 0.8);
      if (arm.twist) {
        const axis = at[hand].clone().sub(at[fore]).normalize();
        const by = new THREE.Quaternion().setFromAxisAngle(axis, arm.twist * out);
        turn[hand].premultiply(by);
        turn[fore].premultiply(new THREE.Quaternion().slerp(by, 0.5));
      }
    }
  }

  /** The clip at `t` (0–1 of its round). */
  play(clip: Clip, t: number) {
    this.pose(CAST[clip](this, t));
  }

  /** Three rows of a matrix per bone, for the graphics card. */
  write(out: Float32Array, offset: number) {
    const m = new THREE.Matrix4();
    BONES.forEach((bone, i) => {
      const e = m.makeRotationFromQuaternion(this.turn[bone]).elements;
      const { x, y, z } = this.rest[bone];
      const p = this.at[bone];
      for (let r = 0; r < 3; r++) {
        const o = offset + i * 12 + r * 4;
        const [a, b, c] = [e[r]!, e[4 + r]!, e[8 + r]!];
        out[o] = a;
        out[o + 1] = b;
        out[o + 2] = c;
        out[o + 3] = p.getComponent(r) - (a * x + b * y + c * z);
      }
    });
  }

  /** Height of the hips with both legs nearly straight. */
  get tall() {
    return this.ankle + this.leg * 0.994 + (this.rest.hips.y - this.rest.thighL.y);
  }
  get ankle() {
    return this.rest.footL.y;
  }
}

/** The ball of the foot and the heel, from the ankle (m, for 1.65 m). */
const BALL = 0.125;
const HEEL = -0.045;

/** One foot at `t` of its round, from where it lands: ankle and pitch, hips above x = 0. */
export function step(t: number, ankle: number, k: number) {
  const cycle = CYCLE * k;
  const land = 0.35 * k;
  const pitchAt = (u: number) =>
    u < 0.16 ? 0.33 * (1 - smooth(u / 0.16)) : u < 0.58 ? 0 : -0.92 * smooth((u - 0.58) / 0.5);
  const planted = (at: number) => {
    const pitch = pitchAt(at / STANCE);
    // Rolls over the heel, stands, rolls over the ball; the point on the ground stays put.
    const pivot = (pitch > 0 ? HEEL : BALL) * k;
    const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
    return {
      x: land - cycle * at + pivot - pivot * c - ankle * s,
      y: ankle * c - pivot * s,
      pitch,
    };
  };
  const p = ((t % 1) + 1) % 1;
  if (p <= STANCE) return planted(p);
  const v = (p - STANCE) / (1 - STANCE);
  const a = planted(STANCE);
  const b = planted(0);
  const m = -cycle * (1 - STANCE); // leaves and lands at the speed of the ground
  const [v2, v33] = [v * v, v * v * v];
  const x =
    (2 * v33 - 3 * v2 + 1) * a.x +
    (v33 - 2 * v2 + v) * m +
    (3 * v2 - 2 * v33) * b.x +
    (v33 - v2) * m;
  return {
    x,
    y: a.y + (b.y - a.y) * smooth(v) + Math.sin(Math.PI * v) * 0.028 * k,
    pitch: a.pitch + (b.pitch - a.pitch) * smooth(v * 1.12),
  };
}

function walking(m: Mover, t: number, hold: boolean): Stance {
  const { k, ankle, body } = m;
  const l = step(t, ankle, k);
  const r = step(t + 0.5, ankle, k);
  const swing = Math.cos(TAU * t); // left foot in front
  const over = Math.sin(TAU * t); // standing on the left
  // As high as the leg that has just landed allows, a little higher over the standing leg.
  const { thighL, hips } = body.joints;
  const leg = m.leg * 0.994;
  const first = step(0, ankle, k);
  const low = first.y + Math.sqrt(leg * leg - first.x * first.x) + (hips.y - thighL.y);
  const y = low + 0.017 * k * (1 - Math.cos(2 * TAU * t));
  const narrow = 0.052 * k;
  const arm = (a: number): Arm => ({ swing: 0.03 + a * 0.4, bend: 0.24 + Math.max(0, a) * 0.32, out: 0.13 }); // prettier-ignore
  return {
    hips: v3(0.012 * k, y, -0.017 * k * over),
    pelvis: [0.05, -0.11 * swing, -0.045 * over],
    chest: [0.055, 0.1 * swing, 0.022 * over],
    head: [0.03, 0.02 * swing, 0],
    L: { leg: { to: v3(l.x, l.y, -narrow), pitch: l.pitch, yaw: 0.1 }, arm: arm(-swing) },
    R: {
      leg: { to: v3(r.x, r.y, narrow), pitch: r.pitch, yaw: 0.1 },
      arm: hold ? umbrella(m) : arm(swing),
    },
  };
}
const umbrella = (m: Mover): Arm => ({
  to: v3(m.body.front + 0.08, 1.12, 0.15).multiply(v3(1, m.k, m.k)),
  elbow: v3(-0.3, -1, 0.35),
});

/** Feet on the ground, weight moving slowly from one to the other. */
function standing(
  m: Mover,
  t: number,
  shift: number,
  more: Partial<Stance> & { arms?: [Arm, Arm] } = {},
): Stance {
  const { k, ankle } = m;
  const w = Math.sin(TAU * t) * shift;
  const breath = Math.sin(TAU * t * 2) * 0.006;
  const foot = (side: number, ahead: number): Leg => ({
    to: v3(ahead * k, ankle, side * 0.088 * k),
    yaw: 0.2,
  });
  const [armL, armR] = more.arms ?? [
    { swing: 0.02 + breath, bend: 0.2, out: 0.13 },
    { swing: 0.05 - breath, bend: 0.24, out: 0.13 },
  ];
  return {
    hips: v3(-0.012 * k, m.tall - (0.012 + 0.012 * Math.abs(w)) * k, 0.036 * w * k),
    pelvis: [0, 0.04 * w, 0.045 * w],
    chest: [breath * 2, -0.03 * w, -0.03 * w],
    head: [0.03, 0.12 * Math.sin(TAU * t + 1), -0.02 * w],
    ...more,
    L: { leg: foot(-1, 0.035), arm: armL },
    R: { leg: foot(1, -0.02), arm: armR },
  };
}

/** Points given for someone of 1.65 m, `x` counted from the front of the chest. */
const near = (m: Mover, x: number, y: number, z: number) =>
  v3(m.body.front + x * m.k, y * m.k, z * m.k);

const CAST: Record<Clip, (m: Mover, t: number) => Stance> = {
  walk: (m, t) => walking(m, t, false),
  walkHold: (m, t) => walking(m, t, true),
  stand: (m, t) => standing(m, t, 1),
  hold: (m, t) => standing(m, t, 0.6, { arms: [{ bend: 0.2 }, umbrella(m)] }),
  fold: (m, t) =>
    standing(m, t, 0.6, {
      arms: [
        { to: near(m, 0.035, 1.1, 0.1), elbow: v3(-0.25, -1, -0.75), twist: 0.5 },
        { to: near(m, 0.06, 1.13, -0.09), elbow: v3(-0.25, -1, 0.75), twist: 0.5 },
      ],
    }),
  behind: (m, t) =>
    standing(m, t, 0.7, {
      chest: [-0.03, 0, 0],
      arms: [
        { to: v3(-0.165, 0.985, -0.015).multiplyScalar(m.k), elbow: v3(-0.5, 0, -1), twist: -0.8 },
        { to: v3(-0.185, 0.96, 0.025).multiplyScalar(m.k), elbow: v3(-0.5, 0, 1), twist: -0.8 },
      ],
    }),
  phone: (m, t) =>
    standing(m, t, 0.5, {
      head: [0.42, 0.05, 0],
      chest: [0.06, 0, 0],
      arms: [
        { to: near(m, 0.03, 1.02, 0.03), elbow: v3(-0.3, -1, -0.6), twist: 0.6 },
        { to: near(m, 0.17, 1.16, 0.045), elbow: v3(-0.2, -1, 0.5), twist: 0.9 },
      ],
    }),
  talk: (m, t) => {
    const beat = Math.sin(TAU * t * 3) * 0.5 + Math.sin(TAU * t * 5 + 1) * 0.3;
    const up = smooth(1.6 - Math.abs(t - 0.45) * 5); // speaks, then listens
    const other = smooth(1.3 - Math.abs(t - 0.6) * 7);
    const hang = (s: number) => v3(0.05, 0.8, 0.25 * s).multiplyScalar(m.k);
    return standing(m, t, 0.8, {
      chest: [0.03 + 0.03 * up, 0.06 * Math.sin(TAU * t), 0],
      head: [0.03 + 0.05 * beat * up, 0.16 * Math.sin(TAU * t + 2), 0.03 * beat],
      arms: [
        { to: hang(-1).lerp(near(m, 0.2, 1.05 + 0.05 * beat, -0.16), other), elbow: v3(-0.8, -1, -0.5), twist: 0.7 * other }, // prettier-ignore
        { to: hang(1).lerp(near(m, 0.22, 1.12 + 0.07 * beat, 0.15 + 0.05 * beat), up), elbow: v3(-0.8, -1, 0.5), twist: 0.9 * up }, // prettier-ignore
      ],
    });
  },
  cheer: (m, t) => {
    const a = Math.sin(TAU * t);
    const high = (s: number, w: number) => v3(0.16 + 0.1 * w, 1.62 + 0.14 * w, s * (0.36 + 0.06 * w)).multiplyScalar(m.k); // prettier-ignore
    const pose = standing(m, t, 1.4, {
      chest: [-0.04, 0.12 * a, 0.05 * a],
      head: [-0.12, 0.1 * a, 0],
      arms: [
        { to: high(-1, a), elbow: v3(-0.4, -0.6, -1) },
        { to: high(1, -a), elbow: v3(-0.4, -0.6, 1) },
      ],
    });
    pose.hips.y -= 0.03 * m.k * (1 + Math.cos(2 * TAU * t));
    return pose;
  },
  pray: (m, t) =>
    standing(m, t, 0.25, {
      head: [0.3, 0, 0],
      chest: [0.05, 0, 0],
      arms: [
        { to: near(m, 0.1, 1.15, -0.028), elbow: v3(-0.2, -1, -0.9), twist: 0.2 },
        { to: near(m, 0.1, 1.15, 0.028), elbow: v3(-0.2, -1, 0.9), twist: 0.2 },
      ],
    }),
  /** On a low stool behind the vegetables, sorting them. */
  sit: (m, t) => {
    const { k, ankle } = m;
    const busy = Math.sin(TAU * t);
    const leg = (s: number): Leg => ({ to: v3(0.3 * k, ankle, s * 0.12 * k), yaw: 0.25, knee: v3(0.7, 1, s * 0.35) }); // prettier-ignore
    return {
      hips: v3(-0.06 * k, 0.33 * k, 0),
      pelvis: [-0.12, 0, 0],
      chest: [0.26 + 0.04 * busy, 0.08 * busy, 0],
      head: [0.22 - 0.14 * busy, -0.2 * busy, 0],
      L: { leg: leg(-1), arm: { to: v3(0.34, 0.5, -0.17).multiplyScalar(k), elbow: v3(-0.4, -0.7, -1) } }, // prettier-ignore
      R: { leg: leg(1), arm: { to: v3(0.42 + 0.06 * busy, 0.42, 0.08 + 0.07 * busy).multiplyScalar(k), elbow: v3(-0.4, -0.5, 1) } }, // prettier-ignore
    };
  },
  /** On a bench: hips over x = 0, y = 0.5 above whatever the feet stand on. */
  seat: (m, t) => {
    const { ankle } = m;
    const nod = Math.sin(TAU * t) * 0.03;
    const leg = (s: number): Leg => ({ to: v3(0.4, ankle, s * 0.1), knee: v3(0.6, 1, s * 0.1) });
    const arm = (s: number): Arm => ({ to: v3(0.3, 0.63, s * 0.12), elbow: v3(-0.5, -0.4, s) });
    return {
      hips: v3(0, 0.5, 0),
      pelvis: [-0.1, 0, 0],
      chest: [0.02, 0, 0],
      head: [nod, nod * 4, 0],
      L: { leg: leg(-1), arm: arm(-1) },
      R: { leg: leg(1), arm: arm(1) },
    };
  },
  /** On the street motorbike (vehicles.ts), in its own coordinates. */
  ride: (_, t) => {
    const look = Math.sin(TAU * t);
    const leg = (s: number): Leg => ({ to: v3(-0.05, 0.43, s * 0.2), pitch: -0.08, yaw: 0.12, knee: v3(1, 0.5, s * 0.35) }); // prettier-ignore
    const arm = (s: number): Arm => ({ to: v3(0.165, 1.13, s * 0.33), elbow: v3(-0.7, -0.6, s * 0.9), twist: -0.3 }); // prettier-ignore
    return {
      hips: v3(-0.27, 1.0, 0),
      pelvis: [0.0, 0, 0],
      chest: [0.14, 0, 0],
      head: [0.02, 0.1 * look, 0],
      L: { leg: leg(-1), arm: arm(-1) },
      R: { leg: leg(1), arm: arm(1) },
    };
  },
  pillion: (m, t) => {
    const look = Math.sin(TAU * t);
    const leg = (s: number): Leg => ({ to: v3(-0.42, 0.47, s * 0.22), pitch: -0.12, yaw: 0.2, knee: v3(1, 0.5, s * 0.5) }); // prettier-ignore
    const arm = (s: number): Arm => ({ to: v3(-0.36, 1.12, s * 0.17), elbow: v3(-0.6, -0.5, s) });
    return {
      hips: v3(-0.66, 1.06, 0),
      pelvis: [-0.05, 0, 0],
      chest: [0.08, 0, 0],
      head: [0.0, 0.35 + 0.15 * look, 0.05],
      L: { leg: leg(-1), arm: arm(-1) },
      R: { leg: leg(1), arm: arm(1) },
    };
  },
};

/** Every movement of every body: `BONES × 3` texels wide, `ROWS` rows for each body. */
export function moves(bodies: readonly Body[]) {
  const width = BONES.length * 3;
  const out = new Float32Array(width * 4 * ROWS * bodies.length);
  bodies.forEach((body, b) => {
    const m = new Mover(body);
    for (const clip of CLIP_NAMES) {
      const { frames } = CLIPS[clip];
      for (let i = 0; i <= frames; i++) {
        m.play(clip, (i % frames) / frames);
        m.write(out, (b * ROWS + CLIP_ROW[clip] + i) * width * 4);
      }
    }
  });
  return { data: out, width, height: ROWS * bodies.length };
}
