import * as THREE from 'three';

/**
 * One smooth move from wherever the camera was to wherever the controls now put it. The
 * controls keep running underneath, so the destination may itself be moving (a tempo, a
 * walker who has already set off).
 */
export class CameraBlend {
  private readonly fromPos = new THREE.Vector3();
  private readonly fromQuat = new THREE.Quaternion();
  private readonly toPos = new THREE.Vector3();
  private readonly toQuat = new THREE.Quaternion();
  private readonly via = new THREE.Vector3();
  private t = 1;
  private seconds = 1;

  constructor(private readonly camera: THREE.Camera) {}

  get active() {
    return this.t < 1;
  }

  /** Remember the view on screen now, before the controls move the camera. */
  capture() {
    this.fromPos.copy(this.camera.position);
    this.fromQuat.copy(this.camera.quaternion);
    this.t = 1;
  }

  /** Start moving from the captured view. Call after the controls have placed the camera. */
  start(seconds: number) {
    this.t = 0;
    this.seconds = seconds;
    this.settle();
  }

  private settle() {
    this.toPos.copy(this.camera.position);
    this.toQuat.copy(this.camera.quaternion);
  }

  stop() {
    if (!this.active) return;
    this.restore();
    this.t = 1;
  }

  /** Put the camera where the controls left it, before they run again. */
  restore() {
    if (!this.active) return;
    this.camera.position.copy(this.toPos);
    this.camera.quaternion.copy(this.toQuat);
  }

  /** After the controls: show the in-between view. */
  apply(dt: number) {
    if (!this.active) return;
    this.settle();
    this.t = Math.min(1, this.t + dt / this.seconds);
    if (this.t >= 1) return;
    const k = this.t < 0.5 ? 4 * this.t ** 3 : 1 - (-2 * this.t + 2) ** 3 / 2;
    blendVia(this.fromPos, this.toPos, this.via);
    const u = 1 - k;
    this.camera.position
      .copy(this.fromPos)
      .multiplyScalar(u * u)
      .addScaledVector(this.via, 2 * u * k)
      .addScaledVector(this.toPos, k * k);
    this.camera.quaternion.slerpQuaternions(this.fromQuat, this.toQuat, k);
  }
}

/** Bezier control point that keeps the move above the roofs. */
export function blendVia(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3) {
  const drop = from.y - to.y;
  const flat = Math.hypot(to.x - from.x, to.z - from.z);
  if (drop > 12) return out.set(to.x, to.y + Math.max(18, drop * 0.35), to.z); // land from above
  if (drop < -12) return out.set(from.x, from.y + Math.max(18, -drop * 0.35), from.z); // lift off
  // Street to street: glide along it when close, hop over the houses when far.
  const lift = flat < 90 ? 0 : Math.min(90, flat * 0.4);
  return out.set((from.x + to.x) / 2, (from.y + to.y) / 2 + lift, (from.z + to.z) / 2);
}
