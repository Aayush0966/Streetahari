import * as THREE from 'three';
import type { Pace } from './steps';

/** A layer no camera of the city looks at otherwise. */
const BACKSTAGE = 6;

interface Waiting {
  o: THREE.Object3D;
  mask: number;
  culled: boolean;
  bytes: number;
}

/**
 * New parts of the city wait out of sight until their shaders are made and their geometry and
 * pictures have gone to the graphics card a little at a time. Only then do they step into the
 * scene, all in the same frame, which costs that frame nothing.
 */
export class Admission {
  private queue: Waiting[] = [];
  private done: (() => void) | null = null;
  private fed = 0;
  private readonly known = new WeakSet<object>();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    /** What the city is drawn into: shaders differ by it. */
    private readonly target: () => THREE.WebGLRenderTarget | null,
    private readonly pace: Pace,
    private readonly signal: AbortSignal,
  ) {}

  /** A place to put new things that nobody should see yet. */
  backstage() {
    const group = new THREE.Group();
    group.name = 'backstage';
    group.visible = false;
    this.scene.add(group);
    return group;
  }

  /** Shaders are ordered from the driver, which makes them while the city goes on. */
  async compile(root: THREE.Object3D) {
    for (const part of root.children.length ? [...root.children] : [root])
      await this.pace.once(() => {
        this.renderer.setRenderTarget(this.target());
        this.renderer.compile(part, this.camera, this.scene);
        this.renderer.setRenderTarget(null);
      });
    this.renderer.getContext().flush();
  }

  /** Until the driver is done, or is clearly not going to say so. */
  async compiled(most = 12) {
    const until = performance.now() + most * 1000;
    for (;;) {
      this.signal.throwIfAborted();
      const all = (this.renderer.info.programs ?? []) as unknown as { isReady(): boolean }[];
      if (all.every((p) => p.isReady()) || performance.now() > until) return;
      await new Promise((next) => setTimeout(next, 30));
    }
  }

  async textures(root: THREE.Object3D) {
    const maps = new Set<THREE.Texture>();
    const add = (v: unknown) => {
      if (v instanceof THREE.Texture && v.image && !v.isRenderTargetTexture) maps.add(v);
    };
    root.traverse((o) => {
      const { material } = o as THREE.Mesh;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        Object.values(m).forEach(add);
        if (m instanceof THREE.ShaderMaterial)
          for (const u of Object.values(m.uniforms)) add((u as THREE.IUniform | undefined)?.value);
      }
    });
    await this.pace.each(maps, (map) => this.renderer.initTexture(map));
  }

  /** Make everything under `group` ready, and let it into the scene. */
  async admit(group: THREE.Object3D) {
    await this.compile(group);
    await this.textures(group);
    await this.compiled();
    await this.upload(group);
    this.scene.add(...group.children);
    group.removeFromParent();
  }

  private upload(group: THREE.Object3D) {
    const { known } = this;
    const list: Waiting[] = [];
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line))
        return;
      const g = o.geometry as THREE.BufferGeometry;
      let bytes = 2000;
      const count = (a?: { array: ArrayLike<number> } | null) => {
        if (!a || known.has(a)) return;
        known.add(a);
        bytes += (a.array as Uint8Array).byteLength;
      };
      count(g.index);
      for (const a of Object.values(g.attributes)) count('data' in a ? a.data : a);
      if (o instanceof THREE.InstancedMesh) {
        count(o.instanceMatrix);
        count(o.instanceColor);
      }
      list.push({ o, mask: o.layers.mask, culled: o.frustumCulled, bytes });
      o.layers.mask = 0;
      o.frustumCulled = false;
    });
    this.scene.traverse((o) => {
      if (o instanceof THREE.Light) o.layers.enable(BACKSTAGE);
    });
    group.visible = true; // on no layer the camera looks at
    this.queue = [...list];
    return new Promise<void>((resolve) => {
      // A page nobody sees has no frames to do it in.
      const alone = window.setInterval(() => {
        if (performance.now() - this.fed > 200) this.hand(4e6);
      }, 50);
      this.done = () => {
        window.clearInterval(alone);
        for (const { o, mask, culled } of list) {
          o.layers.mask = mask;
          o.frustumCulled = culled;
        }
        resolve();
      };
      if (!list.length) this.hand(0);
    });
  }

  /** Once a frame, before the picture is drawn: hand over up to `limit` bytes. */
  feed(limit: number) {
    this.fed = performance.now();
    this.hand(limit);
  }

  private hand(limit: number) {
    if (!this.done) return;
    const { renderer, camera, scene } = this;
    const batch: Waiting[] = [];
    let bytes = 0;
    while (this.queue.length && (bytes < limit || !batch.length) && batch.length < 80) {
      const next = this.queue.pop()!;
      bytes += next.bytes;
      batch.push(next);
    }
    if (batch.length) {
      const { autoClear, shadowMap } = renderer;
      const { needsUpdate } = shadowMap;
      const mask = camera.layers.mask;
      const target = this.target();
      const size = renderer.getSize(new THREE.Vector2());
      for (const { o } of batch) o.layers.set(BACKSTAGE);
      camera.layers.set(BACKSTAGE);
      renderer.autoClear = shadowMap.needsUpdate = false;
      renderer.setRenderTarget(target);
      if (!target) {
        renderer.setViewport(0, 0, 1, 1);
        renderer.setScissor(0, 0, 1, 1);
        renderer.setScissorTest(true);
      }
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.setScissor(0, 0, size.x, size.y);
      renderer.autoClear = autoClear;
      shadowMap.needsUpdate = needsUpdate;
      camera.layers.mask = mask;
      for (const { o } of batch) o.layers.mask = 0;
    }
    if (this.queue.length) return;
    const { done } = this;
    this.done = null;
    done();
  }
}
