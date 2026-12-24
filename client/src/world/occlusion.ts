import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Open sky, in the distance channel. */
const FAR = 60000;

/**
 * Soft shade where things meet: under eaves and balconies, in the lanes between houses, round
 * the foot of a wall. It is worked out at half size from the depth the picture already has,
 * so the city is not drawn a second time, and whatever writes no depth (sky, skyline, smoke)
 * can never throw shade. LensPass lays it over the picture.
 */
export class OcclusionPass extends Pass {
  private readonly quad = new FullScreenQuad();
  private readonly a: THREE.WebGLRenderTarget;
  private readonly b: THREE.WebGLRenderTarget;
  private readonly look: THREE.ShaderMaterial;
  private readonly blur: THREE.ShaderMaterial;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    samples: number,
  ) {
    super();
    this.needsSwap = false;
    // Red: how open the place is. Green: metres from the eye.
    const options = {
      type: THREE.HalfFloatType,
      format: THREE.RGFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    } as const;
    this.a = new THREE.WebGLRenderTarget(1, 1, options);
    this.b = new THREE.WebGLRenderTarget(1, 1, options);
    const flat = { depthTest: false, depthWrite: false, blending: THREE.NoBlending };
    this.look = new THREE.ShaderMaterial({
      ...flat,
      defines: { SAMPLES: samples },
      uniforms: {
        tDepth: { value: null },
        uUnproject: { value: new THREE.Matrix4() },
        /** One pixel of the depth, and the picture's height in pixels at one metre. */
        uTexel: { value: new THREE.Vector2(1, 1) },
        uScale: { value: 1 },
      },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform highp sampler2D tDepth;
        uniform mat4 uUnproject;
        uniform vec2 uTexel;
        uniform float uScale;
        varying vec2 vUv;
        // Half-size pixels sit on the line between two of the depth's: without choosing one,
        // rounding picks for each row, and the ground near the eye comes out striped.
        vec2 pixel(vec2 uv) { return (floor(uv / uTexel + 0.01) + 0.5) * uTexel; }
        vec3 view(vec2 at) {
          vec2 uv = pixel(at);
          vec4 p = uUnproject * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0);
          return p.xyz / p.w;
        }
        void main() {
          if (texture2D(tDepth, pixel(vUv)).x >= 1.0) { gl_FragColor = vec4(1.0, ${FAR.toFixed(1)}, 0.0, 1.0); return; }
          vec3 p = view(vUv);
          float dist = -p.z;
          // The slope here, from whichever neighbour lies on the same surface.
          vec3 r = view(vUv + vec2(uTexel.x, 0.0)) - p, l = p - view(vUv - vec2(uTexel.x, 0.0));
          vec3 u = view(vUv + vec2(0.0, uTexel.y)) - p, d = p - view(vUv - vec2(0.0, uTexel.y));
          vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
          // A hand's breadth up close, a lane's width from the air.
          float reach = clamp(dist * 0.035, 0.8, 9.0);
          float px = min(reach * uScale / dist, 0.12 / uTexel.y);
          float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float slack = 0.02 + dist * 0.0009;
          float shut = 0.0;
          for (int i = 0; i < SAMPLES; i++) {
            float k = (float(i) + 0.5) / float(SAMPLES);
            float a = float(i) * 2.39996 + turn;
            vec3 v = view(vUv + vec2(cos(a), sin(a)) * k * px * uTexel) - p;
            float vv = dot(v, v);
            float near = max(0.0, 1.0 - vv / (reach * reach));
            shut += near * max(0.0, dot(v, n) - slack) / (sqrt(vv) + 0.05);
          }
          float open = clamp(1.0 - 2.1 * shut / float(SAMPLES), 0.0, 1.0);
          gl_FragColor = vec4(open, dist, 0.0, 1.0);
        }`,
    });
    this.blur = new THREE.ShaderMaterial({
      ...flat,
      uniforms: { tShade: { value: null }, uStep: { value: new THREE.Vector2() } },
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D tShade;
        uniform vec2 uStep;
        varying vec2 vUv;
        void main() {
          vec2 here = texture2D(tShade, vUv).rg;
          float sum = here.r, n = 1.0;
          for (int i = -3; i <= 3; i++) {
            if (i == 0) continue;
            vec2 s = texture2D(tShade, vUv + uStep * float(i)).rg;
            float w = (1.0 - abs(float(i)) * 0.2) * max(0.0, 1.0 - abs(s.g - here.g) / (0.15 + here.g * 0.03));
            sum += s.r * w;
            n += w;
          }
          gl_FragColor = vec4(sum / n, here.g, 0.0, 1.0);
        }`,
    });
  }

  get texture() {
    return this.a.texture;
  }

  override setSize(w: number, h: number) {
    const [x, y] = [Math.max(1, Math.ceil(w / 2)), Math.max(1, Math.ceil(h / 2))];
    this.a.setSize(x, y);
    this.b.setSize(x, y);
    (this.look.uniforms.uTexel!.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    _write: THREE.WebGLRenderTarget,
    read: THREE.WebGLRenderTarget,
  ) {
    const u = this.look.uniforms;
    u.tDepth!.value = read.depthTexture;
    (u.uUnproject!.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    u.uScale!.value = (read.height / 2) * this.camera.projectionMatrix.elements[5]!;
    this.draw(renderer, this.look, this.a);
    const { tShade, uStep } = this.blur.uniforms;
    tShade!.value = this.a.texture;
    (uStep!.value as THREE.Vector2).set(1 / this.a.width, 0);
    this.draw(renderer, this.blur, this.b);
    tShade!.value = this.b.texture;
    (uStep!.value as THREE.Vector2).set(0, 1 / this.a.height);
    this.draw(renderer, this.blur, this.a);
  }

  private draw(renderer: THREE.WebGLRenderer, mat: THREE.Material, to: THREE.WebGLRenderTarget) {
    this.quad.material = mat;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }

  override dispose() {
    this.a.dispose();
    this.b.dispose();
    this.look.dispose();
    this.blur.dispose();
    this.quad.dispose();
  }
}
