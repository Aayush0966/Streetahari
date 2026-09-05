import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

const EYE_HEIGHT = 1.7;
const WALK_SPEED = 4; // m/s — a brisk game walk; the real 1.4 m/s feels too slow
const RUN_SPEED = 12;

/**
 * First-person walk: click to look around (pointer lock), WASD / arrow keys to move,
 * Shift to run, Esc to release the mouse. Desktop only for now; the mobile joystick
 * is a separate P0 item. No collisions yet (Phase 0 lets you walk through walls).
 */
export class WalkControls {
  private readonly look: PointerLockControls;
  private readonly keys = new Set<string>();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private enabled = false;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    this.look = new PointerLockControls(camera, dom);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    dom.addEventListener('click', this.onClick);
  }

  get isLocked(): boolean {
    return this.look.isLocked;
  }

  onLockChange(fn: (locked: boolean) => void) {
    this.look.addEventListener('lock', () => fn(true));
    this.look.addEventListener('unlock', () => fn(false));
  }

  /** Stand at (x, z) facing `towards`. */
  enable(x: number, z: number, towards: THREE.Vector3, lookHeight = EYE_HEIGHT) {
    this.enabled = true;
    this.camera.position.set(x, EYE_HEIGHT, z);
    this.camera.lookAt(towards.x, lookHeight, towards.z);
  }

  disable() {
    this.enabled = false;
    this.keys.clear();
    if (this.look.isLocked) this.look.unlock();
  }

  update(dt: number) {
    if (!this.enabled) return;
    const speed =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;
    let f = 0;
    let s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (f === 0 && s === 0) return;

    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    this.forward.normalize();
    this.right.crossVectors(this.forward, this.camera.up).normalize();
    const step = (speed * dt) / Math.hypot(f, s);
    this.camera.position.addScaledVector(this.forward, f * step);
    this.camera.position.addScaledVector(this.right, s * step);
    this.camera.position.y = EYE_HEIGHT;
  }

  dispose() {
    this.disable();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.dom.removeEventListener('click', this.onClick);
    this.look.dispose();
  }

  private onClick = () => {
    if (this.enabled && !this.look.isLocked) this.look.lock();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled || e.target instanceof HTMLInputElement) return;
    this.keys.add(e.code);
    if (e.code.startsWith('Arrow')) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };
}
