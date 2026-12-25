import * as THREE from 'three';
import { standStill } from '../kit/still';

/**
 * Small things that only exist near the visitor. The city is cut into square blocks; what
 * stands in a block is built when someone comes close, a block or two per frame so that no
 * frame is long, and thrown away again when they are well past. The cost of a frame, and the
 * memory, then depend on how far one can see detail and not on how big the city is.
 */

/** Milliseconds this frame may still spend on building, shared by all the streams. */
export interface Budget {
  until: number;
}

interface Block {
  x: number;
  z: number;
  /** Null: not built. */
  group: THREE.Object3D | null;
  asked: boolean;
}

export class BlockStream {
  readonly group = new THREE.Group();
  private readonly blocks = new Map<string, Block>();
  private waiting = 0;
  /** Last touches to a block that has just been put up, such as its surfaces. */
  finish?: (block: THREE.Object3D) => void;

  constructor(
    name: string,
    readonly size: number,
    /** Everything standing in the block `size` metres wide from (i, j) · size. */
    private readonly make: (i: number, j: number) => THREE.Object3D | null,
  ) {
    this.group.name = name;
  }

  static key(i: number, j: number) {
    return `${i},${j}`;
  }

  /** Something stands at (x, z): its block will have to be built. */
  touch(x: number, z: number) {
    const i = Math.floor(x / this.size);
    const j = Math.floor(z / this.size);
    const k = BlockStream.key(i, j);
    if (!this.blocks.has(k))
      this.blocks.set(k, {
        x: (i + 0.5) * this.size,
        z: (j + 0.5) * this.size,
        group: null,
        asked: false,
      });
    return k;
  }

  /** Metres from the eye to the nearest edge of the block. */
  private away(b: Block, eye: THREE.Vector3) {
    const dx = Math.max(0, Math.abs(eye.x - b.x) - this.size / 2);
    const dz = Math.max(0, Math.abs(eye.z - b.z) - this.size / 2);
    return Math.hypot(dx, eye.y, dz);
  }

  /**
   * Show what is within `range`, build what is missing while the budget lasts, nearest
   * first. True when something new has appeared, so that shadows can be drawn again.
   */
  update(eye: THREE.Vector3, range: number, budget?: Budget): boolean {
    const wanted: { b: Block; k: string; d: number }[] = [];
    for (const [k, b] of this.blocks) {
      const d = this.away(b, eye);
      if (b.group) {
        b.group.visible = d < range;
        if (d > range * 1.5 + 120) this.drop(b);
      } else if (!b.asked && d < range + 40) wanted.push({ b, k, d });
    }
    this.waiting = wanted.length;
    if (!wanted.length) return false;
    wanted.sort((a, b) => a.d - b.d);
    let shown = false;
    for (const { b, k, d } of wanted) {
      if (budget && performance.now() >= budget.until) break;
      const [i, j] = k.split(',').map(Number) as [number, number];
      const made = this.make(i, j);
      this.waiting--;
      if (!made) {
        b.asked = true; // nothing here after all
        continue;
      }
      b.group = made;
      made.visible = d < range;
      shown ||= made.visible;
      this.group.add(made);
      standStill(made);
      this.finish?.(made);
    }
    return shown;
  }

  /** Blocks in reach that are still to be built. */
  get pending() {
    return this.waiting;
  }

  /** Build this one again: what stands there has changed. */
  refresh(x: number, z: number) {
    const b = this.blocks.get(this.touch(x, z))!;
    if (b.group) this.drop(b);
    b.asked = false;
  }

  clear() {
    for (const b of this.blocks.values()) if (b.group) this.drop(b);
    this.blocks.clear();
  }

  private drop(b: Block) {
    b.group!.removeFromParent();
    b.group!.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.LineSegments)) return;
      if (!o.geometry.userData.shared) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    b.group = null;
  }
}

/** A geometry used by many blocks, to be left alone when one of them goes. */
export function shared<G extends THREE.BufferGeometry>(geo: G): G {
  geo.userData.shared = true;
  return geo;
}
