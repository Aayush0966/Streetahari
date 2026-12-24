import * as THREE from 'three';

const SIZE = 512;
const HALF = 3; // metres from the middle of the shadow to its edge

/**
 * The sun's shadow of one moving thing. The city's own shadow map is only redrawn when the
 * view moves on, so the motorbike gets a small picture of its own: its shape pressed flat
 * along the light, drawn on the road under it.
 */
export class BikeShadow {
  readonly mesh: THREE.Mesh;
  private readonly target = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    format: THREE.RedFormat,
    generateMipmaps: false,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly uniforms = {
    uSun: { value: new THREE.Vector2() },
    uAt: { value: new THREE.Vector3() },
  };
  private readonly paint: THREE.ShaderMaterial;
  private readonly clear = new THREE.Color();

  constructor(private readonly thing: THREE.Object3D) {
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform vec2 uSun;
        uniform vec3 uAt;
        void main() {
          vec3 p = (modelMatrix * vec4(position, 1.0)).xyz - uAt;
          vec2 q = p.xz - uSun * max(p.y, 0.0);
          gl_Position = vec4(q / ${HALF.toFixed(1)}, 0.0, 1.0);
        }`,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    });
    this.paint = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -14,
      uniforms: {
        tShape: { value: this.target.texture },
        uSunlit: { value: 0 },
        uTurn: { value: new THREE.Vector2(1, 0) },
        uShift: { value: new THREE.Vector2() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vAt;
        void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tShape;
        uniform float uSunlit;
        uniform vec2 uTurn;
        uniform vec2 uShift;
        varying vec2 vAt;
        void main() {
          vec2 uv = vAt / ${(HALF * 2).toFixed(1)} + 0.5;
          float s = 0.0;
          for (int i = -2; i <= 2; i++)
            for (int j = -2; j <= 2; j++)
              s += texture2D(tShape, uv + vec2(i, j) * 0.0028).r;
          vec2 edge = smoothstep(vec2(0.0), vec2(0.08), uv) * smoothstep(vec2(1.0), vec2(0.92), uv);
          s = s / 25.0 * edge.x * edge.y * uSunlit;
          // What the bike keeps of the sky's light, along its length, sun or no sun.
          vec2 p = vAt + uShift;
          vec2 q = vec2(dot(p, uTurn), dot(p, vec2(-uTurn.y, uTurn.x)));
          float under = 0.5 * exp(-dot(q / vec2(0.85, 0.3), q / vec2(0.85, 0.3)));
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0 - (1.0 - s) * (1.0 - under));
        }`,
    });
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2),
      this.paint,
    );
    this.mesh.renderOrder = 1;
    this.mesh.name = 'shadow of the visitor motorbike';
  }

  /** `strength` is how much of the light on the road is the sun's own. */
  draw(
    renderer: THREE.WebGLRenderer,
    at: { x: number; y: number; z: number; dx: number; dz: number },
    sun: THREE.Vector3,
    strength: number,
  ) {
    // A very low sun would throw it off the edge of its picture.
    const slope = Math.max(sun.y, 0.42);
    const sx = sun.x / slope;
    const sz = sun.z / slope;
    // Keep the shape in the middle: its shadow leans away from the sun.
    const cx = at.x - sx * 0.7;
    const cz = at.z - sz * 0.7;
    this.uniforms.uSun.value.set(sx, sz);
    this.uniforms.uAt.value.set(cx, at.y, cz);
    this.mesh.position.set(cx, at.y + 0.022, cz);
    const u = this.paint.uniforms;
    u.uSunlit!.value = strength;
    (u.uTurn!.value as THREE.Vector2).set(at.dx, at.dz);
    (u.uShift!.value as THREE.Vector2).set(cx - at.x, cz - at.z);
    if (strength < 0.01) return;
    this.thing.updateWorldMatrix(true, true);
    this.scene.children = [this.thing];
    const before = renderer.getRenderTarget();
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(this.clear, alpha);
  }

  dispose() {
    this.target.dispose();
    this.paint.dispose();
    this.mesh.geometry.dispose();
    (this.scene.overrideMaterial as THREE.Material).dispose();
  }
}
