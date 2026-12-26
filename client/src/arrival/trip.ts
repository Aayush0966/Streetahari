import * as THREE from 'three';
import { arrive, LAND, momentAt, now, read, REST, VEIL, type Clock, type Pose } from './path';

/** Seconds it takes to rise from the city back into the cloud. */
const RISE = 3.4;
/** How fast the way out runs when Apogee takes over, in seconds of the flight per second. */
const UP = -1.25;
/** The kilometres a second of cloud that keep going by while a flight waits in it. */
const DRIFT = 1.1;

const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);

/** The camera on its way between the clouds and the chowk, in either direction. */
export class Trip {
  private clock: Clock;
  private own = false;
  private gone = 0;
  private readonly from: { s: number; eye: THREE.Vector3; aim: THREE.Vector3 } | null = null;

  private constructor(
    readonly way: 'in' | 'out',
    clock: Clock,
    public clouds: boolean,
    start?: { eye: THREE.Vector3; aim: THREE.Vector3 },
  ) {
    this.clock = clock;
    if (!start) return;
    const p = arrive(clock.s);
    this.own = true;
    this.from = {
      s: clock.s,
      eye: start.eye.clone().sub(new THREE.Vector3(p.x, p.y, p.z)),
      aim: start.aim.clone().sub(new THREE.Vector3(p.tx, p.ty, p.tz)),
    };
  }

  static in(clock: Clock, clouds: boolean) {
    return new Trip('in', clock, clouds);
  }

  static out(eye: THREE.Vector3, aim: THREE.Vector3, fov: number) {
    const s = THREE.MathUtils.clamp(momentAt(eye.y), VEIL.to + 0.3, LAND);
    const clock = { at: now(), s, rate: 0, wind: performance.now() / 1000, flow: 0, drift: 0, fov };
    return new Trip('out', clock, true, { eye, aim });
  }

  /** Apogee's word on where the flight is; after the last one it goes on by itself. */
  steer(clock: Clock, clouds: boolean, last: boolean) {
    if (this.way !== 'in' || this.own) return;
    this.clock = clock;
    this.clouds = clouds;
    if (last) {
      this.clock = read(clock);
      this.own = true;
    }
  }

  /** Move on by `dt` seconds and put the camera there. */
  step(dt: number, camera: THREE.PerspectiveCamera, target: THREE.Vector3): Clock {
    let c = this.clock;
    if (!this.own) c = read(c);
    else {
      // A slow frame makes the flight longer, never a jump.
      const h = Math.min(dt, 0.1);
      c = { ...c, at: now(), s: c.s + h * c.rate, wind: c.wind + h, flow: c.flow + h * c.drift };
      // It may have been handed over while it was still waiting: gather way again.
      if (!this.from) c.rate += (1 - c.rate) * (1 - Math.exp(-2.5 * h));
      if (this.from) {
        this.gone += h;
        const u = this.gone / RISE;
        if (u < 1) {
          // From rest at `from.s` to the speed the way out has inside the cloud.
          const [a, b, m] = [this.from.s, VEIL.hold, UP * RISE];
          c.s = a + (3 * (b - a) - m) * u * u + (2 * (a - b) + m) * u ** 3;
          c.rate = ((3 * (b - a) - m) * 2 * u + (2 * (a - b) + m) * 3 * u * u) / RISE;
        } else if (c.s <= VEIL.from) {
          Object.assign(c, { s: VEIL.from, rate: 0, drift: DRIFT });
        } else c.rate = UP;
      }
      this.clock = c;
    }
    const pose: Pose = arrive(c.s);
    camera.position.set(pose.x, pose.y, pose.z);
    target.set(pose.tx, pose.ty, pose.tz);
    let lean = pose.roll;
    if (this.from) {
      const k = 1 - smooth(0, 0.8, this.gone / RISE);
      camera.position.addScaledVector(this.from.eye, k);
      target.addScaledVector(this.from.aim, k);
      lean *= 1 - k;
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.rotateZ(lean);
    const fov = THREE.MathUtils.lerp(c.fov, REST.fov, smooth(5, LAND, c.s));
    if (Math.abs(fov - camera.fov) > 1e-3) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    return c;
  }

  get landed() {
    return this.way === 'in' && this.clock.s >= LAND;
  }
}
