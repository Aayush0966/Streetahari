// The lens: bloom, depth of field, zoom blur, colour fringing, grain and vignette.
import { THREE } from './util.js';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const PREFILTER = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i % 2 == 0 ? -1. : 1., i < 2 ? -1. : 1.) * px;
    vec3 s = min(texture2D(tex, vUv + o).rgb, vec3(12.));
    float l = max(s.r, max(s.g, s.b));
    c += s * smoothstep(1.02, 1.8, l) / (1. + l * .25);
  }
  gl_FragColor = vec4(c * .25, 1.);
}`;
const DOWN = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){
  vec3 c = texture2D(tex, vUv).rgb * 4.;
  c += texture2D(tex, vUv + px * vec2(1., 1.)).rgb + texture2D(tex, vUv + px * vec2(-1., 1.)).rgb;
  c += texture2D(tex, vUv + px * vec2(1., -1.)).rgb + texture2D(tex, vUv + px * vec2(-1., -1.)).rgb;
  gl_FragColor = vec4(c / 8., 1.);
}`;
const UP = `
varying vec2 vUv; uniform sampler2D tex; uniform sampler2D add; uniform vec2 px;
void main(){
  vec3 c = vec3(0.);
  c += texture2D(tex, vUv + px * vec2(-1., 0.)).rgb * 2. + texture2D(tex, vUv + px * vec2(1., 0.)).rgb * 2.;
  c += texture2D(tex, vUv + px * vec2(0., -1.)).rgb * 2. + texture2D(tex, vUv + px * vec2(0., 1.)).rgb * 2.;
  c += texture2D(tex, vUv + px * vec2(-1., -1.)).rgb + texture2D(tex, vUv + px * vec2(1., -1.)).rgb;
  c += texture2D(tex, vUv + px * vec2(-1., 1.)).rgb + texture2D(tex, vUv + px * vec2(1., 1.)).rgb;
  gl_FragColor = vec4(c / 12. + texture2D(add, vUv).rgb, 1.);
}`;
const FINAL = `
varying vec2 vUv;
uniform sampler2D scene, soft, glow, depth;
uniform vec2 centre, res;
uniform float near, far, focus, dof, bloom, speed, vignette, time, flash;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float dist(vec2 uv){ float z = texture2D(depth, uv).r * 2. - 1.; return 2. * near * far / (far + near - z * (far - near)); }
void main(){
  vec2 d = vUv - centre;
  float r = length(d * vec2(res.x / res.y, 1.));
  float n = hash(vUv * res + fract(time) * 91.7);
  float amt = speed * .16 * smoothstep(.02, .7, r);
  float fringe = .0011 * r + amt * .09;
  vec3 c = vec3(0.);
  const int N = 10;
  for (int i = 0; i < N; i++) {
    float k = (float(i) + n) / float(N) * amt;
    vec2 u = centre + d * (1. - k);
    c.r += texture2D(scene, centre + (u - centre) * (1. - fringe)).r;
    c.g += texture2D(scene, u).g;
    c.b += texture2D(scene, centre + (u - centre) * (1. + fringe)).b;
  }
  c /= float(N);
  float z = dist(vUv);
  float coc = max(smoothstep(focus * .62, focus * .12, z), smoothstep(focus * 1.35, focus * 4., z) * .85) * dof;
  c = mix(c, texture2D(soft, centre + d * (1. - amt * .5)).rgb, clamp(coc, 0., 1.));
  c += texture2D(glow, vUv).rgb * bloom;
  c += flash;
  c *= 1. - vignette * smoothstep(.35, 1.15, r);
  c = max(c, 0.);
  c = mix(c, .9 + .1 * (1. - exp(-(c - .9) / .1)), step(.9, c));
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (n - .5) * .022;
  gl_FragColor = vec4(c, 1.);
}`;

export function createPost(renderer) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tri = new THREE.BufferGeometry();
  tri.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
  );
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(tri);
  quad.frustumCulled = false;
  const pass = (frag, uniforms) =>
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    });
  const px = () => new THREE.Vector2();
  const prefilter = pass(PREFILTER, { tex: null, px: px() });
  const down = pass(DOWN, { tex: null, px: px() });
  const up = pass(UP, { tex: null, add: null, px: px() });
  const final = pass(FINAL, {
    scene: null,
    soft: null,
    glow: null,
    depth: null,
    centre: new THREE.Vector2(0.5, 0.5),
    res: px(),
    near: 0.1,
    far: 100,
    focus: 10,
    dof: 1,
    bloom: 1,
    speed: 0,
    vignette: 0,
    time: 0,
    flash: 0,
  });

  const opts = { type: THREE.HalfFloatType, depthBuffer: false };
  const main = new THREE.WebGLRenderTarget(4, 4, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
  });
  const LEVELS = 6;
  const glowDown = Array.from({ length: LEVELS }, () => new THREE.WebGLRenderTarget(4, 4, opts));
  const glowUp = Array.from({ length: LEVELS - 1 }, () => new THREE.WebGLRenderTarget(4, 4, opts));
  const soft = [0, 1, 2, 3].map(() => new THREE.WebGLRenderTarget(4, 4, opts));

  const run = (mat, target) => {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(quad, cam);
  };
  const size = (t, w, h) => t.setSize(Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h)));

  return {
    uniforms: final.uniforms,
    setSize(w, h) {
      size(main, w, h);
      glowDown.forEach((t, i) => size(t, w / 2 ** (i + 1), h / 2 ** (i + 1)));
      glowUp.forEach((t, i) => size(t, w / 2 ** (i + 1), h / 2 ** (i + 1)));
      size(soft[0], w / 2, h / 2);
      size(soft[1], w / 4, h / 4);
      size(soft[2], w / 8, h / 8);
      size(soft[3], w / 4, h / 4);
      final.uniforms.res.value.set(w, h);
    },
    render(scene, camera) {
      renderer.setRenderTarget(main);
      renderer.clear();
      renderer.render(scene, camera);

      const step = (mat, src, dst) => {
        mat.uniforms.tex.value = src.texture;
        mat.uniforms.px.value.set(1 / src.width, 1 / src.height);
        run(mat, dst);
      };
      step(prefilter, main, glowDown[0]);
      for (let i = 1; i < LEVELS; i++) step(down, glowDown[i - 1], glowDown[i]);
      let low = glowDown[LEVELS - 1];
      for (let i = LEVELS - 2; i >= 0; i--) {
        up.uniforms.add.value = glowDown[i].texture;
        step(up, low, glowUp[i]);
        low = glowUp[i];
      }
      step(down, main, soft[0]);
      step(down, soft[0], soft[1]);
      step(down, soft[1], soft[2]);
      down.uniforms.px.value.set(1 / soft[2].width, 1 / soft[2].height);
      step(down, soft[2], soft[3]);

      const u = final.uniforms;
      u.scene.value = main.texture;
      u.depth.value = main.depthTexture;
      u.soft.value = soft[3].texture;
      u.glow.value = glowUp[0].texture;
      u.near.value = camera.near;
      u.far.value = camera.far;
      run(final, null);
    },
  };
}
