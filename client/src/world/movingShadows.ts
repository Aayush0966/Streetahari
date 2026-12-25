import * as THREE from 'three';
import { BEND, type Bent } from '../kit/people';

/**
 * The sun's shadows of everything that moves. The city's own shadow map is only redrawn when
 * the view moves on, so people and vehicles get a second, small one of their own: each frame
 * they are drawn once, seen from the sun and pressed flat on the ground, keeping their height.
 * Whatever lies lower along the same ray is in their shadow: road, pavement, other people.
 */

const SIZE = 1024;

export const movingUniforms = {
  tMovers: { value: null as THREE.DepthTexture | null },
  /** Middle of the picture (x, z), one over its half width, how strong; 0 = no sun. */
  uMovers: { value: new THREE.Vector4(0, 0, 1 / 40, 0) },
  /** How far a shadow leans per metre of height. */
  uMoversLean: { value: new THREE.Vector2() },
};

/** How much of the sun is left at `p`, for bounce.ts to put in every lit material. */
export const MOVING_READ = /* glsl */ `
uniform highp sampler2DShadow tMovers;
uniform vec4 uMovers;
uniform vec2 uMoversLean;
#ifndef MOVER_BIAS
  #define MOVER_BIAS 0.07
#endif
float moverLight(vec3 p) {
  if (uMovers.w <= 0.0 || p.y > 5.0) return 1.0;
  vec2 q = (p.xz - uMoversLean * p.y - uMovers.xy) * uMovers.z;
  vec2 e = abs(q);
  float edge = max(e.x, e.y);
  if (edge > 0.99) return 1.0;
  vec2 at = (q * 0.5 + 0.5) * ${SIZE.toFixed(1)} - 0.5;
  vec2 f = fract(at);
  // A soft edge three texels wide: sixteen comparisons, which the hardware does in four reads.
  vec2 i = at - f + 0.5;
  vec2 a = 2.0 - f, b = 1.0 + f;
  vec2 lo = (i - 1.0 + 1.0 / a) / ${SIZE.toFixed(1)}, hi = (i + 1.0 + f / b) / ${SIZE.toFixed(1)};
  float h = 0.5 - (p.y + MOVER_BIAS) / 32.0;
  float s = 9.0 - texture(tMovers, vec3(lo, h)) * a.x * a.y - texture(tMovers, vec3(hi.x, lo.y, h)) * b.x * a.y
    - texture(tMovers, vec3(lo.x, hi.y, h)) * a.x * b.y - texture(tMovers, vec3(hi, h)) * b.x * b.y;
  return 1.0 - s / 9.0 * uMovers.w * (1.0 - smoothstep(0.9, 0.99, edge));
}`;

export class MovingShadows {
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    format: THREE.RedFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly solid: THREE.ShaderMaterial;
  private readonly bent = new Map<Bent, THREE.ShaderMaterial>();
  private readonly clear = new THREE.Color();
  private readonly focus = new THREE.Vector3();

  constructor() {
    const depth = new THREE.DepthTexture(SIZE, SIZE, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.target.depthTexture = depth;
    movingUniforms.tMovers.value = depth;
    this.scene.matrixWorldAutoUpdate = false;
    this.solid = this.paint('', '');
  }

  private paint(pars: string, body: string, own: Record<string, THREE.IUniform> = {}) {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        ...own,
        uMovers: movingUniforms.uMovers,
        uMoversLean: movingUniforms.uMoversLean,
      },
      vertexShader: /* glsl */ `
        uniform vec4 uMovers;
        uniform vec2 uMoversLean;
        ${pars}
        void main() {
          vec4 p = vec4(position, 1.0);
          ${body}
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          p = modelMatrix * p;
          vec2 q = (p.xz - uMoversLean * p.y - uMovers.xy) * uMovers.z;
          gl_Position = vec4(q, -p.y / 16.0, 1.0);
        }`,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', // only the depth counts
    });
  }

  private shapeOf(mesh: Bent) {
    let mat = this.bent.get(mesh);
    if (!mat) {
      mat = this.paint(
        BEND,
        'vec4 bx, by, bz; bend(bx, by, bz); p.xyz = vec3(dot(bx, p), dot(by, p), dot(bz, p));',
        { ...mesh.userData.moves },
      );
      this.bent.set(mesh, mat);
    }
    return mat;
  }

  /** Have the shaders made while the city loads, not when the first car drives by. */
  prepare(renderer: THREE.WebGLRenderer, people: readonly Bent[], things: readonly THREE.Mesh[]) {
    const all = [...people, ...things];
    const own = all.map((mesh) => mesh.material);
    people.forEach((mesh) => (mesh.material = this.shapeOf(mesh)));
    things.forEach((mesh) => (mesh.material = this.solid));
    this.scene.children = all;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.compile(this.scene, this.camera);
    renderer.setRenderTarget(before);
    this.scene.children = [];
    all.forEach((mesh, i) => (mesh.material = own[i]!));
  }

  /**
   * Draw them for this frame. `half`: metres from the middle to the edge; `power` 0–1: how
   * much sun there is. Meshes keep their own materials.
   */
  draw(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    sun: THREE.Vector3,
    power: number,
    people: readonly Bent[],
    things: readonly THREE.Mesh[],
  ) {
    const u = movingUniforms.uMovers.value;
    u.w = sun.y > 0.05 ? power : 0;
    if (u.w < 0.02 || camera.position.y > 260) {
      u.w = 0;
      return;
    }
    // Round the point the eye rests on, finer the closer it is to the street.
    camera.getWorldDirection(this.focus);
    const { x, y, z } = camera.position;
    const half = THREE.MathUtils.clamp(26 + y * 1.1, 30, 150);
    const down = this.focus.y < -0.05 ? Math.min(y / -this.focus.y, half * 3) : half * 0.72;
    const flat = Math.hypot(this.focus.x, this.focus.z) || 1;
    const ahead = Math.max(0, Math.min(down * flat, half * 0.72 + y));
    const texel = (half * 2) / SIZE;
    const snap = (v: number) => Math.round(v / texel) * texel;
    u.set(
      snap(x + (this.focus.x / flat) * ahead),
      snap(z + (this.focus.z / flat) * ahead),
      1 / half,
      u.w,
    );
    // A very low sun would throw them out of the picture.
    const slope = Math.max(sun.y, 0.26);
    movingUniforms.uMoversLean.value.set(sun.x / slope, sun.z / slope);

    const kept: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const list: THREE.Object3D[] = [];
    // From the street, those drawn plain are too far off for their shadows to be seen.
    const street = y < 14;
    const take = (mesh: THREE.Mesh, mat: THREE.Material) => {
      if (!mesh.visible || (street && mesh.userData.plain)) return;
      kept.push([mesh, mesh.material]);
      mesh.material = mat;
      list.push(mesh);
    };
    for (const mesh of people) take(mesh, this.shapeOf(mesh));
    for (const mesh of things) take(mesh, this.solid);
    this.scene.children = list; // borrowed, not moved: their parents stay as they are
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(this.clear, alpha);
    this.scene.children = [];
    for (const [mesh, mat] of kept) mesh.material = mat;
  }

  dispose() {
    movingUniforms.uMovers.value.w = 0;
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.solid.dispose();
    for (const m of this.bent.values()) m.dispose();
  }
}
