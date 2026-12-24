import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LensPass } from './lens';
import type { Tier } from './quality';

/**
 * The print, in display space. Everywhere: edges brought back crisp after multisampling,
 * colour in what is dull without shouting what is already loud, contrast, a soft vignette and
 * dither for the sky. The film adds teal shade against amber light, the tint of the shot, a
 * hair of fringing towards the corners and fine grain.
 */
const GRADE = {
  uniforms: {
    tDiffuse: { value: null },
    uPixel: { value: new THREE.Vector2(1, 1) },
    night: { value: 0 },
    film: { value: 0 },
    warmth: { value: 0 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uPixel;
    uniform float night;
    uniform float film;
    uniform float warmth;
    uniform float uTime;
    varying vec2 vUv;
    vec3 at(vec2 uv) { return texture2D(tDiffuse, uv).rgb; }
    void main() {
      vec2 q = vUv - 0.5;
      vec3 c = at(vUv);
      // Contrast-adaptive sharpening: strongest where the neighbours are close in value.
      vec3 n = at(vUv + vec2(0.0, uPixel.y)), s = at(vUv - vec2(0.0, uPixel.y));
      vec3 e = at(vUv + vec2(uPixel.x, 0.0)), w = at(vUv - vec2(uPixel.x, 0.0));
      vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
      vec3 k = -sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0)) * mix(0.125, 0.165, film);
      c = clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0);
      if (film > 0.5) {
        vec2 off = q * dot(q, q) * 0.0055;
        c.r = mix(c.r, at(vUv + off).r, 0.75);
        c.b = mix(c.b, at(vUv - off).b, 0.75);
      }
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float loud = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
      c = mix(vec3(l), c, 1.0 + mix(0.36, 0.2, night) * (1.0 + 0.45 * film) * (1.0 - smoothstep(0.15, 0.75, loud)));
      c = max(c, 0.0);
      // Leaves in the sun lean to yellow, not to emerald.
      float leaf = smoothstep(0.03, 0.22, c.g - max(c.r, c.b));
      c = mix(c, vec3(c.r + 0.3 * (c.g - c.r), c.g * 0.95, c.b), 0.55 * leaf);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.28 + 0.12 * film);
      // Amber in the light, teal in the shade.
      float shade = (1.0 - l) * (1.0 - l);
      c += (l - 0.42) * vec3(0.03, 0.007, -0.026) * (1.0 + 0.6 * film);
      c += film * shade * vec3(-0.018, 0.004, 0.016) * smoothstep(0.0, 0.12, l);
      c *= 1.0 + warmth * vec3(0.055, 0.008, -0.07);
      c *= 1.0 - dot(q, q) * (mix(0.24, 0.46, night) + 0.26 * film);
      float d = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      float grain = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += grain * film * 0.022 * (1.0 - 0.7 * l) * smoothstep(0.0, 0.1, l);
      gl_FragColor = vec4(c + (d - 0.5) / 255.0, 1.0);
    }`,
};

/**
 * Effects for devices that can afford them: multisampled HDR render, ambient occlusion in
 * the aerial view, wet reflections, sun shafts and focus (lens.ts), bloom on lamps, signs and the low sun, tone mapping and a light grade.
 */
export class PostFx {
  private readonly composer: EffectComposer;
  private readonly gtao: GTAOPass | null = null;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  readonly lens: LensPass;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sun: ConstructorParameters<typeof LensPass>[2],
    tier: Tier,
    w: number,
    h: number,
  ) {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: tier.samples,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    const composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    if (tier.ao) {
      const gtao = new GTAOPass(scene, camera, w, h);
      gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.1 });
      gtao.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 6,
        rings: 2,
        samples: 16,
      });
      gtao.blendIntensity = 0.85;
      composer.addPass(gtao);
      this.gtao = gtao;
    }
    this.lens = new LensPass(camera, scene, sun);
    composer.addPass(this.lens);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.55, 1);
    this.grade = new ShaderPass(GRADE);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass()); // tone mapping + sRGB
    composer.addPass(this.grade);
    this.composer = composer;
    this.setSize(w, h);
  }

  /** `ao` only where it was tuned: the aerial view. */
  update(night: number, ao: boolean, film: { warmth?: number } | null, time: number) {
    if (this.gtao) this.gtao.enabled = ao;
    // By day only the sun and its glints pass; after dark every lamp and lit sign does.
    this.bloom.threshold = THREE.MathUtils.lerp(3.2, 0.85, night);
    this.bloom.strength = THREE.MathUtils.lerp(0.16, 0.42, night) * (film ? 1.35 : 1);
    const u = this.grade.uniforms;
    u.night!.value = night;
    u.film!.value = film ? 1 : 0;
    u.warmth!.value = film?.warmth ?? 0;
    u.uTime!.value = time;
  }

  /** What the scene is drawn into. */
  get target() {
    return this.composer.readBuffer;
  }

  setSize(w: number, h: number) {
    const ratio = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    (this.grade.uniforms.uPixel!.value as THREE.Vector2).set(1 / (w * ratio), 1 / (h * ratio));
    // Occlusion is soft: a bit over half resolution is enough.
    this.gtao?.setSize(Math.ceil(w * ratio * 0.55), Math.ceil(h * ratio * 0.55));
  }

  render() {
    this.composer.render();
  }

  dispose() {
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
  }
}
