import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import type { CollisionWorld } from './collision';

const EYE_HEIGHT = 1.7;
const WALK_SPEED = 4; // m/s — a brisk game walk; the real 1.4 m/s feels too slow
const RUN_SPEED = 12;
const BOOST_SPEED = 28;
const JUMP_SPEED = 4.4;
const GRAVITY = 12;
const MOVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
]);

/**
 * First-person walk: click to look around (pointer lock), WASD / arrow keys to move,
 * Shift to run, tap Ctrl to toggle boost, Space to jump, Esc to release the mouse. Desktop only for now; the mobile joystick
 * is a separate P0 item. With a collision world the walker slides along walls, climbs
 * kerbs and steps, and reports the labelled zone (e.g. an approximate interior) it is in.
 */
export class WalkControls {
  private readonly look: PointerLockControls;
  private readonly keys = new Set<string>();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private enabled = false;
  private boosting = false;
  private collider: CollisionWorld | null = null;
  private feet = 0;
  private jumpVelocity: number | null = null;
  private zone: string | null = null;
  private zoneListener: ((zone: string | null) => void) | null = null;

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
    this.look.addEventListener('unlock', () => {
      this.onBlur();
      fn(false);
    });
  }

  setCollider(collider: CollisionWorld | null) {
    this.collider = collider;
    if (this.enabled) this.place(this.camera.position.x, this.camera.position.z);
  }

  onZoneChange(fn: (zone: string | null) => void) {
    this.zoneListener = fn;
  }

  /** Feet height of the walker (0 on the street, higher on kerbs, steps and floors). */
  get floor(): number {
    return this.feet;
  }

  /** Stand at (x, z) facing `towards`. */
  enable(x: number, z: number, towards: THREE.Vector3, lookHeight = EYE_HEIGHT) {
    this.enabled = true;
    this.place(x, z);
    this.camera.lookAt(towards.x, lookHeight, towards.z);
  }

  private place(x: number, z: number) {
    // Never start inside a wall: step out to the nearest open ground.
    if (this.collider) [x, z] = this.collider.freeSpot(x, z);
    this.feet = this.collider?.floorAt(x, z, 0) ?? 0;
    this.jumpVelocity = null;
    this.camera.position.set(x, this.feet + EYE_HEIGHT, z);
    this.updateZone();
  }

  disable() {
    this.enabled = false;
    this.onBlur();
    if (this.zone !== null) {
      this.zone = null;
      this.zoneListener?.(null);
    }
    if (this.look.isLocked) this.look.unlock();
  }

  update(dt: number) {
    if (!this.enabled) return;
    const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = this.boosting ? BOOST_SPEED : running ? RUN_SPEED : WALK_SPEED;
    let f = 0;
    let s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    this.step(f, s, speed, dt);
  }

  /** Advance one frame of walking input: `f` forward, `s` right, each -1..1. */
  step(f: number, s: number, speed: number, dt: number) {
    const pos = this.camera.position;
    if (f !== 0 || s !== 0) {
      this.camera.getWorldDirection(this.forward);
      this.forward.y = 0;
      this.forward.normalize();
      this.right.crossVectors(this.forward, this.camera.up).normalize();
      const step = (speed * dt) / Math.hypot(f, s);
      const dx = (this.forward.x * f + this.right.x * s) * step;
      const dz = (this.forward.z * f + this.right.z * s) * step;
      if (this.collider) {
        const airborne = this.jumpVelocity !== null;
        [pos.x, pos.z] = this.collider.move(pos.x, pos.z, dx, dz, this.feet, airborne);
        if (!airborne) this.feet = this.collider.floorAt(pos.x, pos.z, this.feet);
      } else {
        pos.x += dx;
        pos.z += dz;
      }
      this.updateZone();
    }
    if (this.jumpVelocity !== null) {
      const nextFeet = this.feet + this.jumpVelocity * dt - 0.5 * GRAVITY * dt * dt;
      this.jumpVelocity -= GRAVITY * dt;
      const landing = this.collider?.floorAt(pos.x, pos.z, this.feet, 0) ?? 0;
      if (this.jumpVelocity <= 0 && nextFeet <= landing) {
        this.feet = landing;
        this.jumpVelocity = null;
      } else {
        this.feet = nextFeet;
      }
      pos.y = this.feet + EYE_HEIGHT;
      return;
    }
    // Ease the eye up and down kerbs and stairs instead of snapping a riser at a time.
    const eye = this.feet + EYE_HEIGHT;
    pos.y += (eye - pos.y) * Math.min(1, dt * 14);
    if (Math.abs(eye - pos.y) < 0.002) pos.y = eye;
  }

  private updateZone() {
    const p = this.camera.position;
    const zone = this.collider?.zoneAt(p.x, p.z) ?? null;
    if (zone === this.zone) return;
    this.zone = zone;
    this.zoneListener?.(zone);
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
    if (!this.enabled) return;
    if (
      !this.look.isLocked &&
      e.target instanceof HTMLElement &&
      e.target.closest('button, input, select, textarea, a[href], [contenteditable]')
    ) {
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat && this.jumpVelocity === null) this.jumpVelocity = JUMP_SPEED;
      return;
    }
    // A tap lets WASD work without holding Ctrl over a browser shortcut such as Ctrl+W.
    if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
      if (!e.repeat) this.boosting = !this.boosting;
      return;
    }
    if (MOVE_KEYS.has(e.code)) {
      this.keys.add(e.code);
      e.preventDefault();
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      this.keys.add(e.code);
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
    this.boosting = false;
  };
}
