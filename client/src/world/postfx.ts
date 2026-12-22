import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { LensPass } from './lens';
import type { Tier } from './quality';

/** A last touch in display space: gentle contrast, a soft vignette and dither for the sky. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, night: { value: 0 }, film: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float night;
    uniform float film;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // The brightest paints sit a little too loud next to the captures.
      c = mix(vec3(l), c, mix(0.93, 1.06, night));
      vec3 s = c * c * (3.0 - 2.0 * c);
      c = mix(c, s, 0.26 + 0.1 * film);
      // Warm the lights, cool the shadows; more of it in the film.
      c += (l - 0.5) * vec3(0.024, 0.005, -0.022) * (1.0 + 0.9 * film);
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * (mix(0.26, 0.5, night) + 0.2 * film);
      float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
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
  update(night: number, ao: boolean, film: number) {
    if (this.gtao) this.gtao.enabled = ao;
    // By day only the sun and its glints pass; after dark every lamp and lit sign does.
    this.bloom.threshold = THREE.MathUtils.lerp(3.2, 0.85, night);
    this.bloom.strength = THREE.MathUtils.lerp(0.16, 0.42, night);
    this.grade.uniforms.night!.value = night;
    this.grade.uniforms.film!.value = film;
  }

  /** What the scene is drawn into. */
  get target() {
    return this.composer.readBuffer;
  }

  setSize(w: number, h: number) {
    const ratio = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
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
