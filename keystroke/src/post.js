// The lens: contact shadows, bokeh, bloom, light shafts, shockwaves, zoom blur, grain and film tone.
import { THREE } from './util.js';

const VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const DEPTH = `
uniform sampler2D depth; uniform float near, far;
float dist(vec2 uv){ float z = texture2D(depth, uv).r * 2. - 1.; return 2. * near * far / (far + near - z * (far - near)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`;

// soft darkness where surfaces meet
const AO = `
varying vec2 vUv; uniform vec2 px, cone; uniform float reach;
${DEPTH}
vec3 at(vec2 uv){ float z = dist(uv); return vec3((uv * 2. - 1.) * cone * z, -z); }
void main(){
  vec3 p = at(vUv);
  if (-p.z > 60.) { gl_FragColor = vec4(1.); return; }
  vec3 r = at(vUv + vec2(px.x, 0.)) - p, l = p - at(vUv - vec2(px.x, 0.));
  vec3 u = at(vUv + vec2(0., px.y)) - p, d = p - at(vUv - vec2(0., px.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
  float a = hash(gl_FragCoord.xy) * 6.283, occ = 0.;
  float rad = clamp(reach / -p.z / cone.y * .5, px.y * 2., .22);
  for (int i = 0; i < AO_N; i++) {
    float k = (float(i) + .5) / float(AO_N);
    vec2 o = vec2(cos(a), sin(a)) * k * rad * vec2(cone.y / cone.x, 1.);
    a += 2.39996;
    vec3 v = at(vUv + o) - p;
    float m = length(v);
    occ += max(0., dot(n, v / max(m, 1e-4)) - .08) * smoothstep(reach * 1.6, 0., m);
  }
  gl_FragColor = vec4(vec3(pow(clamp(1. - occ / float(AO_N) * 2.6, 0., 1.), 1.35)), 1.);
}`;
const AO_BLUR = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
${DEPTH}
void main(){
  float z = dist(vUv), s = 0., w = 0.;
  for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
    vec2 u = vUv + vec2(float(x), float(y)) * px;
    float k = exp(-abs(dist(u) - z) * 6. / max(z * .1, .2));
    s += texture2D(tex, u).r * k; w += k;
  }
  gl_FragColor = vec4(vec3(s / w), 1.);
}`;

// half-size picture with "how out of focus" kept in alpha; ao is applied here once
const PREP = `
varying vec2 vUv; uniform sampler2D tex, ao; uniform float focus, aoAmount;
${DEPTH}
void main(){
  vec3 c = min(texture2D(tex, vUv).rgb, vec3(14.));
  float l = max(c.r, max(c.g, c.b));
  c *= mix(1., mix(texture2D(ao, vUv).r, 1., smoothstep(.7, 1.6, l)), aoAmount);
  float z = dist(vUv);
  float coc = z < focus ? -smoothstep(focus * .7, focus * .08, z) : smoothstep(focus * 1.25, focus * 3.6, z) * .9;
  gl_FragColor = vec4(c, coc);
}`;
// a real aperture: bright points open into discs
const BOKEH = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px; uniform float size;
// evenly spread noise, so the blur has clean edges
float hash(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){
  vec4 c0 = texture2D(tex, vUv);
  float a = hash(gl_FragCoord.xy) * 6.283;
  vec3 s = c0.rgb; float w = 1.; float spread = abs(c0.a);
  for (int i = 1; i <= DOF_N; i++) {
    float r = sqrt(float(i) / float(DOF_N));
    a += 2.39996;
    vec4 t = texture2D(tex, vUv + vec2(cos(a), sin(a)) * r * size * px);
    // a sample reaches us only if its own blur is wide enough
    float mine = t.a < 0. ? -t.a : min(abs(t.a), abs(c0.a) + .02);
    float k = smoothstep(r - .12, r + .12, mine);
    float l = max(t.r, max(t.g, t.b));
    k *= 1. + min(l, 6.) * .35;
    s += t.rgb * k; w += k; spread = max(spread, k > .01 ? min(-t.a, 1.) * smoothstep(0., .5, k) : 0.);
  }
  gl_FragColor = vec4(s / w, spread);
}`;
const TENT = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){
  vec4 c = texture2D(tex, vUv) * 2.;
  for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472; c += texture2D(tex, vUv + vec2(cos(a), sin(a)) * px * 1.5); }
  gl_FragColor = c / 8.;
}`;
const PREFILTER = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i % 2 == 0 ? -1. : 1., i < 2 ? -1. : 1.) * px;
    vec3 s = min(texture2D(tex, vUv + o).rgb, vec3(12.));
    float l = max(s.r, max(s.g, s.b));
    c += s * smoothstep(.95, 2., l) / (1. + l * .22);
  }
  gl_FragColor = vec4(c * .25, 1.);
}`;
const DOWN = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 px;
void main(){
  vec3 c = texture2D(tex, vUv).rgb * 4.;
  c += texture2D(tex, vUv + px).rgb + texture2D(tex, vUv - px).rgb;
  c += texture2D(tex, vUv + px * vec2(1., -1.)).rgb + texture2D(tex, vUv + px * vec2(-1., 1.)).rgb;
  gl_FragColor = vec4(c / 8., 1.);
}`;
const UP = `
varying vec2 vUv; uniform sampler2D tex, add; uniform vec2 px;
void main(){
  vec3 c = vec3(0.);
  for (int i = 0; i < 8; i++) { float a = float(i) * .7854; c += texture2D(tex, vUv + vec2(cos(a), sin(a)) * px * 1.3).rgb; }
  gl_FragColor = vec4(c / 8. + texture2D(add, vUv).rgb, 1.);
}`;
// light that streams out from the place we are falling into, plus a thin horizontal lens streak
const SHAFTS = `
varying vec2 vUv; uniform sampler2D tex; uniform vec2 centre, px;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main(){
  vec3 c = vec3(0.); float n = hash(gl_FragCoord.xy);
  for (int i = 0; i < 22; i++) {
    float k = (float(i) + n) / 22.;
    c += texture2D(tex, mix(vUv, centre, k * .82)).rgb * (1. - k) * .9;
  }
  vec3 s = vec3(0.);
  for (int i = -10; i <= 10; i++) s += texture2D(tex, vUv + vec2(float(i) * 3.4 * px.x, 0.)).rgb * exp(-float(i * i) * .035);
  gl_FragColor = vec4(c / 11., dot(s, vec3(.333)) / 9.);
}`;
const FINAL = `
varying vec2 vUv;
uniform sampler2D scene, soft, glow, shafts, ao, air;
uniform vec2 centre, res; uniform vec4 fade;
uniform vec3 shadows, lights, flash;
uniform float focus, dof, bloom, speed, vignette, time, ring, ringPower, exposure, aoAmount, beam, contrast, saturation, fringeBase;
${DEPTH}
vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  vec2 asp = vec2(res.x / res.y, 1.);
  vec2 uv = vUv;
  // a shockwave bends the picture as it passes
  vec2 dd = (uv - centre) * asp;
  float rr = length(dd);
  float band = exp(-pow((rr - ring) * 9., 2.)) * ringPower;
  uv -= dd / max(rr, 1e-3) / asp * band * .075;
  vec2 d = uv - centre;
  float r = length(d * asp);
  float n = hash(vUv * res + fract(time) * 91.7);
  float amt = speed * .2 * smoothstep(.03, .8, r) + band * .05;
  float fringe = fringeBase * r + amt * .1 + band * .02;
  vec3 c = vec3(0.);
  const int N = BLUR_N;
  for (int i = 0; i < N; i++) {
    float k = (float(i) + n) / float(N) * amt;
    vec2 u = centre + d * (1. - k);
    c.r += min(texture2D(scene, centre + (u - centre) * (1. - fringe)).r, 14.);
    c.g += min(texture2D(scene, u).g, 14.);
    c.b += min(texture2D(scene, centre + (u - centre) * (1. + fringe)).b, 14.);
  }
  c /= float(N);
  float l = max(c.r, max(c.g, c.b));
  c *= mix(1., mix(texture2D(ao, uv).r, 1., smoothstep(.7, 1.6, l)), aoAmount);
  vec4 sf = texture2D(soft, centre + d * (1. - amt * .5));
  c = mix(c, sf.rgb, smoothstep(.06, .32, sf.a) * dof);
  vec4 sh = texture2D(shafts, uv);
  c += texture2D(glow, uv).rgb * bloom;
  c += sh.rgb * beam + vec3(.55, .75, 1.) * sh.a * bloom * .35;
  c += texture2D(air, uv).rgb;
  c += flash * (1. - smoothstep(0., 1.3, r) * .6);
  c *= exposure * (1. - vignette * smoothstep(.3, 1.15, r));
  // grade: tint the shadows and the lights apart, then film tone
  float g = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(g), c, saturation);
  c = mix(c * shadows, c * lights, smoothstep(.0, .7, g));
  c = pow(max(c, 0.) / .18, vec3(contrast)) * .18;
  c = film(c);
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
  c += (n - .5) * mix(.045, .015, clamp(g, 0., 1.));
  c = mix(c, fade.rgb, fade.a);
  gl_FragColor = vec4(c, 1.);
}`;
// sunbeams from the window and the cone under the lamp, stopped by whatever they hit
const AIR = `
varying vec2 vUv; uniform mat4 roomFrom, camera; uniform vec2 cone, off; uniform vec3 sun, shade, aim; uniform vec4 window_;
uniform float wall, night, time, power;
${DEPTH}
void main(){
  float z = dist(vUv);
  vec3 a = (roomFrom * camera * vec4(0., 0., 0., 1.)).xyz;
  vec3 b = (roomFrom * camera * vec4((vUv * 2. - 1. + off) * cone * z, -z, 1.)).xyz;
  vec3 d = b - a; float len = length(d); d /= len; len = min(len, 5.);
  float n = hash(gl_FragCoord.xy), day = 0., lamp = 0.;
  const int N = 18;
  for (int i = 0; i < N; i++) {
    vec3 p = a + d * len * (float(i) + n) / float(N);
    vec3 q = p + sun * ((wall - p.y) / sun.y);
    vec2 e = smoothstep(window_.xz - .02, window_.xz + .05, q.xz) * smoothstep(window_.yw + .02, window_.yw - .05, q.xz);
    float bar = smoothstep(.02, .07, abs(q.x - (window_.x + window_.y) * .5)) * smoothstep(.0, .05, abs(q.z - window_.w + .44));
    float mist = .7 + .3 * sin(p.x * 5. + time * .3 + 2. * sin(p.z * 4. + time * .21)) * sin(p.y * 4. - time * .17);
    day += e.x * e.y * bar * mist * step(p.y, wall) * exp(-max(0., wall - p.y) * .5);
    vec3 l = p - shade; float m = length(l) + .001;
    lamp += smoothstep(.55, .95, dot(l / m, aim)) / (1. + m * m * 40.) * mist;
  }
  vec3 c = vec3(1., .84, .62) * day * .075 * (1. - night) + vec3(1., .66, .34) * lamp * .3 * night;
  gl_FragColor = vec4(c * len / float(N) * power, 1.);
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
  const v2 = (x = 0, y = 0) => new THREE.Vector2(x, y);
  const pass = (frag, uniforms, defines = {}) =>
    new THREE.ShaderMaterial({
      defines,
      vertexShader: VERT,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
    });
  const lens = { depth: null, near: 0.1, far: 100 };
  const aoPass = pass(AO, { ...lens, px: v2(), cone: v2(), reach: 1.1 }, { AO_N: 14 });
  const aoBlur = pass(AO_BLUR, { ...lens, tex: null, px: v2() });
  const prep = pass(PREP, { ...lens, tex: null, ao: null, focus: 10, aoAmount: 1 });
  const bokeh = pass(BOKEH, { tex: null, px: v2(), size: 12 }, { DOF_N: 36 });
  const tent = pass(TENT, { tex: null, px: v2() });
  const prefilter = pass(PREFILTER, { tex: null, px: v2() });
  const down = pass(DOWN, { tex: null, px: v2() });
  const up = pass(UP, { tex: null, add: null, px: v2() });
  const shafts = pass(SHAFTS, { tex: null, centre: v2(0.5, 0.5), px: v2() });
  const airPass = pass(AIR, {
    ...lens,
    roomFrom: new THREE.Matrix4(),
    camera: new THREE.Matrix4(),
    cone: v2(),
    off: v2(),
    sun: new THREE.Vector3(0, 1, 0),
    shade: new THREE.Vector3(),
    aim: new THREE.Vector3(0, 0, -1),
    window_: new THREE.Vector4(),
    wall: 0,
    night: 0,
    time: 0,
    power: 0,
  });
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  black.needsUpdate = white.needsUpdate = true;
  const final = pass(
    FINAL,
    {
      ...lens,
      scene: null,
      soft: null,
      glow: null,
      shafts: null,
      ao: null,
      centre: v2(0.5, 0.5),
      res: v2(),
      shadows: new THREE.Vector3(1, 1, 1),
      lights: new THREE.Vector3(1, 1, 1),
      flash: new THREE.Vector3(),
      focus: 10,
      dof: 1,
      bloom: 1,
      speed: 0,
      vignette: 0,
      time: 0,
      ring: 0,
      ringPower: 0,
      exposure: 1,
      aoAmount: 1,
      beam: 0,
      contrast: 1.06,
      saturation: 1,
      fringeBase: 0.0016,
      air: black,
      fade: new THREE.Vector4(0, 0, 0, 0),
    },
    { BLUR_N: 12 },
  );

  const opts = { type: THREE.HalfFloatType, depthBuffer: false };
  const target = () => new THREE.WebGLRenderTarget(4, 4, opts);
  let main = null;
  const makeMain = (samples) => {
    const [w, h] = main ? [main.width, main.height] : [4, 4];
    main?.depthTexture.dispose();
    main?.dispose();
    main = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    });
  };
  makeMain(4);
  let use = { ao: 14, dof: 36, blur: 12, air: true, glow: true, msaa: 4 };
  const LEVELS = 6;
  const glowDown = Array.from({ length: LEVELS }, target);
  const glowUp = Array.from({ length: LEVELS - 1 }, target);
  const [aoA, aoB, half, soft, soft2, shaft, airy] = [0, 1, 2, 3, 4, 5, 6].map(target);

  const run = (mat, to) => {
    quad.material = mat;
    renderer.setRenderTarget(to);
    renderer.render(quad, cam);
  };
  const size = (t, w, h) => t.setSize(Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h)));

  return {
    uniforms: final.uniforms,
    air: airPass.uniforms,
    /** How much work each effect may do; see quality.js. */
    configure(q) {
      if (q.msaa !== main.samples) makeMain(q.msaa);
      const define = (mat, name, n) => {
        if (n && mat.defines[name] !== n) {
          mat.defines[name] = n;
          mat.needsUpdate = true;
        }
      };
      define(aoPass, 'AO_N', q.ao);
      define(bokeh, 'DOF_N', q.dof);
      define(final, 'BLUR_N', q.blur);
      use = q;
    },
    setSize(w, h) {
      size(main, w, h);
      for (const t of [aoA, aoB, half, soft, soft2]) size(t, w / 2, h / 2);
      glowDown.forEach((t, i) => size(t, w / 2 ** (i + 1), h / 2 ** (i + 1)));
      glowUp.forEach((t, i) => size(t, w / 2 ** (i + 1), h / 2 ** (i + 1)));
      size(shaft, w / 4, h / 4);
      size(airy, w / 3, h / 3);
      final.uniforms.res.value.set(w, h);
      bokeh.uniforms.size.value = h / 56;
    },
    render(scene, camera) {
      renderer.setRenderTarget(main);
      renderer.clear();
      renderer.render(scene, camera);
      const u = final.uniforms;
      for (const m of [aoPass, aoBlur, prep, final]) {
        m.uniforms.depth.value = main.depthTexture;
        m.uniforms.near.value = camera.near;
        m.uniforms.far.value = camera.far;
      }
      const step = (mat, src, dst) => {
        mat.uniforms.tex.value = src.texture;
        mat.uniforms.px?.value.set(1 / src.width, 1 / src.height);
        run(mat, dst);
      };
      const p = camera.projectionMatrix.elements;
      const ao = use.ao && u.aoAmount.value > 0.01;
      if (ao) {
        aoPass.uniforms.cone.value.set(1 / p[0], 1 / p[5]);
        aoPass.uniforms.px.value.set(1 / main.width, 1 / main.height);
        run(aoPass, aoA);
        step(aoBlur, aoA, aoB);
      } else u.aoAmount.value = 0;
      const shade = ao ? aoB.texture : white;
      prep.uniforms.ao.value = shade;
      const air = use.air && airPass.uniforms.power.value > 0.01;
      if (air) {
        Object.assign(airPass.uniforms.depth, { value: main.depthTexture });
        airPass.uniforms.near.value = camera.near;
        airPass.uniforms.far.value = camera.far;
        airPass.uniforms.cone.value.set(1 / p[0], 1 / p[5]);
        airPass.uniforms.off.value.set(p[8], p[9]);
        airPass.uniforms.camera.value.copy(camera.matrixWorld);
        run(airPass, airy);
      }
      u.air.value = air ? airy.texture : black;
      prep.uniforms.focus.value = u.focus.value;
      prep.uniforms.aoAmount.value = u.aoAmount.value;
      step(prep, main, half);
      const dof = use.dof && u.dof.value > 0.01;
      if (dof) {
        step(bokeh, half, soft2);
        step(tent, soft2, soft);
      } else u.dof.value = 0;
      if (!use.glow) u.bloom.value *= 0.25;
      step(prefilter, half, glowDown[0]);
      for (let i = 1; i < LEVELS; i++) step(down, glowDown[i - 1], glowDown[i]);
      let low = glowDown[LEVELS - 1];
      for (let i = LEVELS - 2; i >= 0; i--) {
        up.uniforms.add.value = glowDown[i].texture;
        step(up, low, glowUp[i]);
        low = glowUp[i];
      }
      shafts.uniforms.centre.value.copy(u.centre.value);
      if (u.beam.value > 0.01) step(shafts, glowDown[2], shaft);
      u.scene.value = main.texture;
      u.soft.value = soft.texture;
      u.glow.value = glowUp[0].texture;
      u.shafts.value = u.beam.value > 0.01 ? shaft.texture : black;
      u.ao.value = shade;
      run(final, null);
    },
  };
}
