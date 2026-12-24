import * as THREE from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** Is the key press meant for a text box or another control rather than the city? */
export function typing(e: KeyboardEvent) {
  return (
    e.target instanceof HTMLElement &&
    !!e.target.closest('input, select, textarea, [contenteditable]')
  );
}

const KEYS: Record<string, 'f' | 'b' | 'l' | 'r' | 'tl' | 'tr' | 'in' | 'out'> = {
  KeyW: 'f',
  ArrowUp: 'f',
  KeyS: 'b',
  ArrowDown: 'b',
  KeyA: 'l',
  ArrowLeft: 'l',
  KeyD: 'r',
  ArrowRight: 'r',
  KeyQ: 'tl',
  KeyE: 'tr',
  KeyR: 'in',
  Equal: 'in',
  NumpadAdd: 'in',
  KeyF: 'out',
  Minus: 'out',
  NumpadSubtract: 'out',
};
const EASE = 7; // 1/s: how quickly the glide picks up and dies away
const RANGE = 1450; // metres from the chowk, or the way north, the view may wander
/** From the chowk through the forest and Dharan to Bhedetar, and east to the Budhi Khola. */
const WAYS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, 1000, -16500],
  [1000, -16500, 4460, -22000],
  [0, 0, 1430, 0],
];

/**
 * Fly the aerial view from the keyboard: WASD or arrows glide over the city, Q / E turn
 * round the point in view, R / F (or + / −) move closer and further. Speeds grow with height.
 */
export class FlyKeys {
  enabled = true;
  private readonly held = new Set<string>();
  private readonly v = { f: 0, s: 0, turn: 0, zoom: 0 };
  /** Turn (rad) and zoom (log scale) still to be made for the on-screen buttons. */
  private readonly rest = { turn: 0, zoom: 0 };
  private readonly forward = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly camera: THREE.Camera,
    private readonly orbit: OrbitControls,
    /** Called when the visitor takes over with a key. */
    private readonly onInput: () => void,
  ) {
    window.addEventListener('keydown', this.down);
    window.addEventListener('keyup', this.up_);
    window.addEventListener('blur', this.clear);
  }

  private down = (e: KeyboardEvent) => {
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (!KEYS[e.code]) return;
    this.held.add(e.code);
    e.preventDefault(); // arrows would scroll
    this.onInput();
  };
  private up_ = (e: KeyboardEvent) => this.held.delete(e.code);
  private clear = () => this.held.clear();

  /** Turn and scale the view smoothly, for the on-screen buttons. */
  ease(turn: number, scale: number) {
    this.rest.turn += turn;
    this.rest.zoom += Math.log(scale);
  }

  /** Turn (radians, positive swings the view left) and scale (< 1 closer) at once. */
  nudge(turn: number, scale: number) {
    this.arm.subVectors(this.camera.position, this.orbit.target).applyAxisAngle(this.up, turn);
    this.arm.setLength(
      THREE.MathUtils.clamp(
        this.arm.length() * scale,
        this.orbit.minDistance,
        this.orbit.maxDistance,
      ),
    );
    this.camera.position.copy(this.orbit.target).add(this.arm);
  }

  update(dt: number) {
    const on = (name: string) =>
      this.enabled && [...this.held].some((code) => KEYS[code] === name) ? 1 : 0;
    const k = 1 - Math.exp(-EASE * dt);
    const v = this.v;
    v.f += (on('f') - on('b') - v.f) * k;
    v.s += (on('r') - on('l') - v.s) * k;
    v.turn += (on('tr') - on('tl') - v.turn) * k;
    v.zoom += (on('out') - on('in') - v.zoom) * k;
    if (Math.abs(v.f) + Math.abs(v.s) + Math.abs(v.turn) + Math.abs(v.zoom) > 0.002) {
      const dist = this.camera.position.distanceTo(this.orbit.target);
      this.forward.subVectors(this.orbit.target, this.camera.position).setY(0).normalize();
      this.side.crossVectors(this.forward, this.up);
      const step = THREE.MathUtils.clamp(dist * 0.75, 25, 6000) * dt;
      this.arm
        .copy(this.forward)
        .multiplyScalar(v.f * step)
        .addScaledVector(this.side, v.s * step);
      this.orbit.target.add(this.arm);
      this.camera.position.add(this.arm);
      this.nudge(-v.turn * 1.1 * dt, Math.exp(v.zoom * 1.3 * dt));
      this.rest.turn = this.rest.zoom = 0;
    }
    const { rest } = this;
    if (Math.abs(rest.turn) + Math.abs(rest.zoom) > 0.001) {
      this.nudge(rest.turn * k, Math.exp(rest.zoom * k));
      rest.turn *= 1 - k;
      rest.zoom *= 1 - k;
    }
    this.keepNear();
  }

  /** Stay over the city and the way to Bhedetar however far someone pans. */
  private keepNear() {
    const t = this.orbit.target;
    let d = Infinity;
    let [px, pz] = [0, 0];
    for (const [ax, az, bx, bz] of WAYS) {
      const [dx, dz] = [bx - ax, bz - az];
      const k = THREE.MathUtils.clamp(
        ((t.x - ax) * dx + (t.z - az) * dz) / (dx * dx + dz * dz),
        0,
        1,
      );
      const [qx, qz] = [ax + dx * k, az + dz * k];
      const e = Math.hypot(t.x - qx, t.z - qz);
      if (e < d) [d, px, pz] = [e, qx, qz];
    }
    // The higher you are, the more of the country is worth a look.
    const range = RANGE + Math.max(0, this.camera.position.distanceTo(t) - 900) * 0.6;
    if (d <= range) return;
    const x = (t.x - px) * (range / d - 1);
    const z = (t.z - pz) * (range / d - 1);
    t.x += x;
    t.z += z;
    this.camera.position.x += x;
    this.camera.position.z += z;
  }

  dispose() {
    window.removeEventListener('keydown', this.down);
    window.removeEventListener('keyup', this.up_);
    window.removeEventListener('blur', this.clear);
  }
}
