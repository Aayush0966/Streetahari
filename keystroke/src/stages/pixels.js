// 1. The screen: every pixel is three lights, and the letter is where they are off.
import { THREE, smooth } from '../util.js';
import { GRID, PX_PER_EM } from '../letter.js';
import { LEGEND_EM } from './desk.js';
import { createBurst } from '../burst.js';
import { RATIO, SKIN } from '../scale.js';

const CELL = (LEGEND_EM * RATIO) / PX_PER_EM;
const SUB = [CELL * 0.118, CELL * 0.42]; // half size of one light
const DEPTH = 0.72;

const VERT = `
varying vec3 vP;
void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

const FRAG = `
varying vec3 vP;
uniform sampler2D glyph; uniform vec2 target; uniform vec3 eye;
uniform sampler2D paint;
uniform float cell, split, open, alpha, time, wave, depth, gain, touch; uniform vec2 sub, finger, from;
float ink(vec2 id, float s){
  vec2 uv = (vec2(id.x * 3. + s, id.y) + .5) / vec2(${GRID}. * 3., ${GRID}.);
  if (uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) return 0.;
  float p = texture2D(paint, (id + .5) / ${GRID}.).r;
  return abs(texture2D(glyph, uv).r - step(.5, p));
}
float rr(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
void main(){
  vec2 g = vP.xy / cell + .5;
  vec2 id = floor(g) + target;
  vec2 f = fract(g) - .5;
  float s = clamp(floor((f.x + .5) * 3.), 0., 2.);
  vec2 q = vec2(f.x - (s - 1.) / 3., f.y) * cell;
  vec3 lamp = s < .5 ? vec3(1., .045, .02) : s < 1.5 ? vec3(.03, 1., .16) : vec3(.03, .12, 1.);
  float on = 1. - ink(id, s);
  float mean = 1. - (ink(id, 0.) + ink(id, 1.) + ink(id, 2.)) / 3.;
  float aa = length(fwidth(vP.xy)) * .7;
  float edge = rr(q, sub, sub.x * .75);
  float hole = 1. - smoothstep(-aa, aa, edge);

  // look down into the little shaft each light sits in
  vec3 rd = normalize(vP - eye);
  vec2 wall = (sign(rd.xy) * sub - q) / (rd.xy + sign(rd.xy) * 1e-5);
  float side = min(wall.x, wall.y);
  float floorT = depth / max(-rd.z, 1e-4);
  float tHit = min(side, floorT);
  float down = clamp(-rd.z * tHit / depth, 0., 1.);
  vec2 hit = q + rd.xy * tHit;
  float lit = side < floorT ? .22 + .78 * down * down : 1.15 - .35 * dot(hit / sub, hit / sub) * .5;
  float shimmer = 1. + .05 * sin(time * 3. + id.x * 1.7 + id.y * 2.3);
  // the lamps lean towards your finger
  float near_ = exp(-dot(vP.xy - finger, vP.xy - finger) * .55) * touch;
  float w = length(vP.xy - from) - wave;
  float ring = exp(-w * w * .8) * step(.01, wave);
  vec3 c = lamp * lit * on * gain * shimmer * (1. + ring * 1.6 + near_ * .7);
  c += lamp * near_ * (1. - on) * .1;
  c += lamp * (1. - on) * (.012 + .02 * (1. - down)) ;
  vec3 rim = vec3(.03) * smoothstep(.012 * cell, 0., abs(edge));
  vec3 metal = vec3(.006) + rim;
  vec3 near = mix(metal, c, hole);
  vec3 far = mix(vec3(.007), vec3(.86), mean);
  vec3 col = mix(far, near, split);
  float r = length(vP.xy - eye.xy) / max(length(eye), .001);
  col *= mix(1., exp(-r * r * .35), split);
  float a = alpha;
  if (abs(vP.x) < sub.x && abs(vP.y) < sub.y) a *= 1. - open;
  gl_FragColor = vec4(col, a);
}`;

const SHAFT = `
varying vec3 vP; uniform float dawn, depth;
void main(){
  float k = clamp((${SKIN.toFixed(1)} - vP.z) / depth, 0., 1.);
  vec3 c = mix(vec3(.004), vec3(1.2), pow(k, 1.7) * dawn);
  c += vec3(.5, .02, .01) * exp(-k * 9.) * step(vP.x, 0.) * .12 + vec3(.01, .05, .5) * exp(-k * 9.) * step(0., vP.x) * .12;
  gl_FragColor = vec4(c, 1.);
}`;

export function createPixels() {
  const group = new THREE.Group();
  const tex = new THREE.DataTexture(
    new Uint8Array(GRID * 3 * GRID),
    GRID * 3,
    GRID,
    THREE.RedFormat,
  );
  tex.unpackAlignment = 1;
  const uniforms = {
    glyph: { value: tex },
    target: { value: new THREE.Vector2() },
    eye: { value: new THREE.Vector3() },
    cell: { value: CELL },
    sub: { value: new THREE.Vector2(...SUB) },
    split: { value: 0 },
    open: { value: 0 },
    alpha: { value: 0 },
    time: { value: 0 },
    wave: { value: 0 },
    gain: { value: 3 },
    depth: { value: CELL * 0.5 },
    finger: { value: new THREE.Vector2(0, 0) },
    touch: { value: 0 },
    from: { value: new THREE.Vector2() },
    paint: { value: null },
  };
  const paint = new THREE.DataTexture(new Uint8Array(GRID * GRID), GRID, GRID, THREE.RedFormat);
  paint.unpackAlignment = 1;
  paint.needsUpdate = true;
  uniforms.paint.value = paint;
  const sheet = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90).translate(0, 0, SKIN),
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms,
      transparent: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
    }),
  );
  sheet.renderOrder = 5;
  group.add(sheet);
  const su = { dawn: { value: 0 }, depth: { value: DEPTH } };
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(SUB[0] * 2, SUB[1] * 2, DEPTH).translate(0, 0, SKIN - DEPTH / 2),
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SHAFT,
      uniforms: su,
      side: THREE.BackSide,
    }),
  );
  shaft.geometry.setIndex([...shaft.geometry.index.array.slice(0, 24)]); // no top, no floor
  group.add(shaft);
  // the cover glass, once it goes
  const burst = createBurst({
    count: 408,
    reach: 0.62,
    size: 0.11,
    thick: 0.1,
    seed: 2,
    material: new THREE.MeshStandardMaterial({
      color: '#cfe9ef',
      roughness: 0.04,
      metalness: 0.95,
      envMapIntensity: 1.6,
      transparent: true,
      opacity: 0.62,
    }),
  });
  group.add(burst.mesh);
  const cellAt = (p) => [
    Math.floor(p.x / CELL + 0.5) + uniforms.target.value.x,
    Math.floor(p.y / CELL + 0.5) + uniforms.target.value.y,
  ];
  let brush = 0;
  let ripple = 0;
  const dab = (p) => {
    const [x, y] = cellAt(p);
    if (x < 0 || y < 0 || x >= GRID || y >= GRID) return;
    paint.image.data[y * GRID + x] = brush;
    paint.needsUpdate = true;
  };

  return {
    group,
    setLetter(L) {
      tex.image.data.set(L.raster);
      tex.needsUpdate = true;
      uniforms.target.value.set(L.target.x, L.target.y);
      paint.image.data.fill(0);
      paint.needsUpdate = true;
    },
    /** Press a pixel to switch it; keep dragging to draw. */
    grab(p) {
      const [x, y] = cellAt(p);
      brush = paint.image.data[y * GRID + x] ? 0 : 255;
      uniforms.from.value.copy(p);
      ripple = 0.001;
      dab(p);
      return true;
    },
    drag: dab,
    release() {},
    hover(p) {
      uniforms.finger.value.lerp(p, 0.35);
    },
    update({ local, t, dt, camera, pulse, pointing }) {
      uniforms.touch.value += (pointing - uniforms.touch.value) * (1 - Math.exp(-dt * 6));
      if (ripple) ripple = ripple > 1.2 ? 0 : ripple + dt;
      if (pulse) uniforms.from.value.set(0, 0);
      burst.update(local);
      uniforms.time.value = t;
      uniforms.alpha.value = smooth(-0.2, -0.05, local);
      sheet.visible = uniforms.alpha.value > 0;
      uniforms.split.value = smooth(-0.06, 0.14, local);
      uniforms.gain.value = 2.7 - 1.1 * smooth(0.1, 0.6, local);
      uniforms.open.value = smooth(0.52, 0.62, local);
      uniforms.wave.value = pulse ? pulse * 26 : ripple * 16;
      uniforms.eye.value.copy(camera.position).divideScalar(group.scale.x);
      shaft.visible = local > 0.5;
      su.dawn.value = smooth(0.66, 0.9, local);
    },
  };
}
