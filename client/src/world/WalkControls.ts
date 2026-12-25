import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { cityDistance, TOWN_EDGE } from './cityBounds';
import type { CollisionWorld } from './collision';
import { typing } from './FlyKeys';

const EYE_HEIGHT = 1.7;
const WALK_SPEED = 4; // m/s — a brisk game walk; the real 1.4 m/s feels too slow
const RUN_SPEED = 12;
const BOOST_SPEED = 28;
const JUMP_SPEED = 4.4;
const GRAVITY = 12;
const EASE = 12; // 1/s: steps build up and die away instead of snapping
const TURN_SPEED = 1.9; // rad/s with Q / E
const LOOK_SPEED = 0.0042; // rad per pixel dragged
const MAX_PITCH = 1.45;
const MOVE_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
  'KeyQ',
  'KeyE',
]);

/**
 * First-person walk. Mouse: drag to look, or click to hold the mouse (pointer lock, Esc
 * lets go). Touch: drag to look, on-screen stick to move. Keys: WASD / arrows to move,
 * Q / E to turn, Shift to run, tap Ctrl to toggle boost, Space to jump. With a collision
 * world the walker slides along walls, climbs kerbs and steps, and reports the labelled
 * zone (e.g. an approximate interior) it is in.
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
  /** On-screen stick: forward and right, each -1..1. */
  private readonly stick = { f: 0, s: 0, run: false };
  private readonly pace = { f: 0, s: 0 };
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private drag: { id: number; x: number; y: number } | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    this.look = new PointerLockControls(camera, dom);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerEnd);
    dom.addEventListener('pointercancel', this.onPointerEnd);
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

  /** Hold the mouse for looking around; call from a click. */
  lock() {
    if (this.enabled && !this.look.isLocked) this.look.lock();
  }

  setStick(f: number, s: number, run: boolean) {
    Object.assign(this.stick, { f, s, run });
  }

  jump() {
    if (this.enabled && this.jumpVelocity === null) this.jumpVelocity = JUMP_SPEED;
  }

  /** Move to (x, z) without turning; the camera blend makes it a glide. */
  hop(x: number, z: number) {
    if (this.enabled) this.place(x, z);
  }

  private turn(yaw: number, pitch: number) {
    this.euler.setFromQuaternion(this.camera.quaternion);
    this.euler.y += yaw;
    this.euler.x = THREE.MathUtils.clamp(this.euler.x + pitch, -MAX_PITCH, MAX_PITCH);
    this.euler.z = 0;
    this.camera.quaternion.setFromEuler(this.euler);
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
    this.drag = null;
    this.setStick(0, 0, false);
    this.onBlur();
    if (this.zone !== null) {
      this.zone = null;
      this.zoneListener?.(null);
    }
    if (this.look.isLocked) this.look.unlock();
  }

  update(dt: number) {
    if (!this.enabled) return;
    const running = this.stick.run || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = this.boosting ? BOOST_SPEED : running ? RUN_SPEED : WALK_SPEED;
    let { f, s } = this.stick;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    const turn = Number(this.keys.has('KeyQ')) - Number(this.keys.has('KeyE'));
    if (turn) this.turn(turn * TURN_SPEED * dt, 0);
    const size = Math.max(1, Math.hypot(f, s));
    const k = 1 - Math.exp(-EASE * dt);
    this.pace.f += (f / size - this.pace.f) * k;
    this.pace.s += (s / size - this.pace.s) * k;
    const push = Math.hypot(this.pace.f, this.pace.s);
    if (push < 0.02) this.step(0, 0, 0, dt);
    else this.step(this.pace.f, this.pace.s, speed * push, dt);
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
    // The last dozen metres of the town say that it ends here.
    const edge = cityDistance(p.x, p.z) > TOWN_EDGE - 0.012 ? 'edge' : null;
    const zone = this.collider?.zoneAt(p.x, p.z) ?? edge;
    if (zone === this.zone) return;
    this.zone = zone;
    this.zoneListener?.(zone);
  }

  dispose() {
    this.disable();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.dom.removeEventListener('pointerdown', this.onPointerDown);
    this.dom.removeEventListener('pointermove', this.onPointerMove);
    this.dom.removeEventListener('pointerup', this.onPointerEnd);
    this.dom.removeEventListener('pointercancel', this.onPointerEnd);
    this.look.dispose();
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.enabled || this.look.isLocked || this.drag) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    // A locked pointer cannot be captured (and needs no capture).
    if (!document.pointerLockElement) this.dom.setPointerCapture(e.pointerId);
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id || this.look.isLocked) return;
    // A finger steers the view like a game pad; a mouse takes hold of the scene.
    const sign = e.pointerType === 'mouse' ? 1 : -1;
    this.turn(
      sign * (e.clientX - this.drag.x) * LOOK_SPEED,
      sign * (e.clientY - this.drag.y) * LOOK_SPEED,
    );
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
  };

  private onPointerEnd = (e: PointerEvent) => {
    if (e.pointerId === this.drag?.id) this.drag = null;
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled || e.metaKey || e.altKey || typing(e)) return;
    if (e.code === 'Space') {
      // Space still presses a focused button.
      if (e.target instanceof HTMLElement && e.target.closest('button, a[href]')) return;
      e.preventDefault();
      if (!e.repeat) this.jump();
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
