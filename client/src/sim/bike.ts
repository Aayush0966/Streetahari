/**
 * A 150 cc commuter motorbike the visitor rides: five gears that change themselves, a lean
 * that goes with speed and bend, brakes, kerbs it can climb and walls it cannot. Plain
 * numbers only; kit/motorbike.ts draws it and world/bikeSound.ts gives it a voice.
 *
 * Headings: `heading` 0 faces +x (east) and grows clockwise from above, so turning right
 * is positive.
 */

export interface BikeInput {
  /** 0–1. */
  throttle: number;
  /** 0–1; at a standstill it walks the bike backwards. */
  brake: number;
  /** Both brakes hard, never backwards. */
  handbrake: boolean;
  /** −1 left … 1 right. */
  steer: number;
}

/** What the bike meets on its way. */
export interface BikeGround {
  /** Height of the ground a wheel at `feet` can roll onto. */
  floor(x: number, z: number, feet: number): number;
  /** (x, z) pushed clear of whatever is solid there. */
  clear(x: number, z: number, feet: number): [number, number];
}

const G = 9.81;
export const WHEELBASE = 1.32;
/** Where the two collision circles sit, ahead of and behind the middle. */
const REACH = 0.72;
const IDLE = 1400; // rpm
const REDLINE = 9200;
/** Road speed (m/s) at the red line, and the pull (m/s²), of each gear. */
const GEARS = [
  { top: 9.4, pull: 4.9 },
  { top: 15, pull: 3.7 },
  { top: 20.6, pull: 2.9 },
  { top: 26, pull: 2.3 },
  { top: 32, pull: 1.9 },
] as const;
const SHIFT_TIME = 0.24;
const MAX_LEAN = 0.72; // radians, about 41°
const MAX_LOCK = 0.62; // handlebar angle at walking pace
const MAX_TURN = 1.45; // rad/s
const BRAKE = 7.6;
const HARD_BRAKE = 8.8;
const WALK_BACK = 1.1; // m/s
const STEP = 0.1; // metres per collision step

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

export class Bike {
  x = 0;
  z = 0;
  /** Height of the ground under it, eased over kerbs. */
  y = 0;
  heading = 0;
  /** Metres per second; below zero when walked backwards. */
  speed = 0;
  /** Radians, right is positive. */
  lean = 0;
  /** Handlebar angle, right is positive. */
  bars = 0;
  /** Nose up is positive: squat, dive and kerbs together. */
  pitch = 0;
  /** Radians each wheel has turned. */
  spin = 0;
  gear = 1;
  rpm = IDLE;
  /** How hard the engine is pulling, 0–1. */
  load = 0;
  braking = false;
  /** 0–1: the tyres are sliding. */
  skid = 0;
  /** Seconds left of a gear change. */
  shifting = 0;
  /** Speed lost against something solid in the last step (m/s); 0 when nothing was hit. */
  hit = 0;
  /** Set for one step when the gear changes. */
  clunk = false;
  private turn = 0;
  private steer = 0;
  private floor = 0;
  private bob = 0;
  private bobSpeed = 0;

  constructor(private readonly ground: BikeGround) {}

  place(x: number, z: number, heading: number) {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.speed = this.lean = this.bars = this.pitch = this.turn = this.steer = 0;
    this.load = this.skid = this.shifting = this.hit = this.bob = this.bobSpeed = 0;
    this.gear = 1;
    this.rpm = IDLE;
    this.y = this.floor = this.ground.floor(x, z, 0);
  }

  get dx() {
    return Math.cos(this.heading);
  }

  get dz() {
    return Math.sin(this.heading);
  }

  get kmh() {
    return Math.abs(this.speed) * 3.6;
  }

  update(dt: number, input: BikeInput) {
    if (dt <= 0) return;
    this.hit = 0;
    this.clunk = false;
    const before = this.speed;
    this.engine(dt, input);
    this.steering(dt, input);
    this.roll(dt);
    // The nose dips under the brakes and rises under power.
    const push = clamp((this.speed - before) / dt, -10, 6);
    const slope = this.kerb(dt);
    this.pitch = ease(this.pitch, slope + push * 0.0065, 9, dt);
  }

  private engine(dt: number, input: BikeInput) {
    const throttle = input.handbrake ? 0 : clamp(input.throttle, 0, 1);
    const brake = input.handbrake ? 1 : clamp(input.brake, 0, 1);
    const gear = GEARS[this.gear - 1]!;
    this.shifting = Math.max(0, this.shifting - dt);
    const v = this.speed;
    const turning = (Math.max(0, v) / gear.top) * REDLINE;
    // Below walking pace in first the clutch slips and the engine revs on its own.
    const slip = this.gear === 1 ? IDLE + throttle * 2600 : IDLE;
    const wish = this.shifting > 0 ? turning * 0.9 : Math.max(turning, slip);
    this.rpm = ease(this.rpm, Math.max(IDLE, wish), 14, dt);
    this.load = ease(this.load, this.shifting > 0 ? 0 : throttle, 12, dt);

    let a = 0;
    if (throttle > 0 && this.shifting === 0 && brake < 0.5) {
      const r = turning / REDLINE;
      // Strongest at two thirds of the revs, nothing left at the red line.
      a += throttle * gear.pull * (r > 1 ? 0 : 0.72 + 1.15 * r - 1.15 * r * r) * (r > 0.96 ? 0.3 : 1);
    }
    const moving = Math.abs(v) > 0.05;
    if (moving) a -= Math.sign(v) * (0.16 + 0.0019 * v * v + (throttle > 0 ? 0 : 0.7));
    this.braking = brake > 0.05 && v > 0.1;
    if (brake > 0 && v > 0) a -= brake * (input.handbrake ? HARD_BRAKE : BRAKE);
    const slides = this.braking && brake > 0.85 && v > 7 && input.handbrake;
    this.skid = ease(this.skid, slides ? 1 : 0, slides ? 6 : 12, dt);

    const next = v + a * dt;
    // Brakes and drag only ever stop it.
    const stops = throttle === 0 && (!moving || Math.sign(next) !== Math.sign(v));
    this.speed = stops || (v > 0 && next < 0) ? 0 : next;
    if (brake > 0 && !input.handbrake && throttle === 0 && this.speed <= 0.05)
      this.speed = ease(this.speed, -WALK_BACK * brake, 3, dt);

    if (this.shifting > 0) return;
    const r = Math.max(0, this.speed) / gear.top;
    const up = throttle > 0.7 ? 0.9 : 0.62;
    const down = throttle > 0.7 ? 0.42 : 0.3;
    if (r > up && this.gear < GEARS.length) this.shift(1);
    else if (this.gear > 1 && Math.max(0, this.speed) / GEARS[this.gear - 2]!.top < down + 0.12)
      this.shift(-1);
  }

  private shift(by: 1 | -1) {
    this.gear += by;
    this.shifting = SHIFT_TIME;
    this.clunk = true;
  }

  private steering(dt: number, input: BikeInput) {
    this.steer = ease(this.steer, clamp(input.steer, -1, 1), input.steer === 0 ? 9 : 5.5, dt);
    const v = Math.abs(this.speed);
    // Slowly it turns by its bars, faster by leaning: whichever allows less.
    const byBars = (v * Math.tan(MAX_LOCK)) / WHEELBASE;
    const byLean = v > 0.5 ? (G * Math.tan(MAX_LEAN)) / v : MAX_TURN;
    const most = Math.min(byBars, byLean, MAX_TURN);
    this.turn = ease(this.turn, this.steer * most, 8, dt);
    this.heading += this.turn * dt * (this.speed < 0 ? -1 : 1);
    this.lean = ease(this.lean, Math.atan((v * this.turn) / G), 10, dt);
    const lock =
      v < 0.6 ? this.steer * MAX_LOCK : Math.atan((WHEELBASE * this.turn) / Math.max(v, 0.6));
    this.bars = ease(this.bars, clamp(lock, -MAX_LOCK, MAX_LOCK), 12, dt);
  }

  /** Move along the heading; walls turn the bike along them and take their share of speed. */
  private roll(dt: number) {
    const distance = this.speed * dt;
    if (distance === 0) return;
    this.spin += distance / 0.3;
    const n = Math.max(1, Math.ceil(Math.abs(distance) / STEP));
    const [x0, z0] = [this.x, this.z];
    const [dx0, dz0] = [this.dx, this.dz];
    let touched = false;
    for (let i = 0; i < n; i++) {
      this.x += (this.dx * distance) / n;
      this.z += (this.dz * distance) / n;
      touched = this.squeeze() || touched;
    }
    if (!touched) return;
    // What is left of the speed is what it really covered.
    const made = ((this.x - x0) * dx0 + (this.z - z0) * dz0) / dt;
    const kept = this.speed > 0 ? clamp(made, 0, this.speed) : clamp(made, this.speed, 0);
    this.hit = Math.abs(this.speed - kept);
    this.speed = kept;
  }

  /** Push both ends clear of walls; true when something was in the way. */
  private squeeze() {
    const fx = this.x + this.dx * REACH;
    const fz = this.z + this.dz * REACH;
    const bx = this.x - this.dx * REACH;
    const bz = this.z - this.dz * REACH;
    const [ax, az] = this.ground.clear(fx, fz, this.floor);
    const [cx, cz] = this.ground.clear(bx, bz, this.floor);
    if (ax === fx && az === fz && cx === bx && cz === bz) return false;
    this.x = (ax + cx) / 2;
    this.z = (az + cz) / 2;
    if (Math.hypot(ax - cx, az - cz) > 0.2) this.heading = near(Math.atan2(az - cz, ax - cx), this.heading);
    return true;
  }

  /** Ride up and down kerbs on the springs; returns the slope between the wheels. */
  private kerb(dt: number) {
    const half = WHEELBASE / 2;
    const front = this.ground.floor(this.x + this.dx * half, this.z + this.dz * half, this.floor);
    const back = this.ground.floor(this.x - this.dx * half, this.z - this.dz * half, this.floor);
    const floor = (front + back) / 2;
    const step = floor - this.floor;
    this.floor = floor;
    if (Math.abs(step) > 0.02) this.bobSpeed += clamp(step * this.speed * 1.6, -1.2, 1.2);
    this.bobSpeed += (-190 * this.bob - 13 * this.bobSpeed) * dt;
    this.bob = clamp(this.bob + this.bobSpeed * dt, -0.09, 0.09);
    this.y = ease(this.y, floor, 18, dt) + this.bob * 0.25;
    return Math.atan2(front - back, WHEELBASE);
  }
}

/** The angle equal to `a` that lies closest to `to`. */
function near(a: number, to: number) {
  return a + Math.round((to - a) / (2 * Math.PI)) * 2 * Math.PI;
}
