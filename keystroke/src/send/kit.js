// Small helpers shared by the places a message travels through.
import { THREE, clamp } from '../util.js';
import { track } from '../shot.js';

/** A smooth route through points [[k, x, y, z], …]. */
export function route(points) {
  const t = [1, 2, 3].map((i) => track(points.map((p) => [p[0], p[i]])));
  return (k, into) => into.set(t[0](k), t[1](k), t[2](k));
}
export { track };

export const NOISE = `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }`;

/** A glowing line along a curve, with light running through it. */
export function glowLine(curve, { radius, colour, segments = 200, sides = 6, base = 0.12 }) {
  const uniforms = {
    time: { value: 0 },
    tint: { value: new THREE.Color(colour) },
    base: { value: base },
    power: { value: 1 },
    head: { value: 2 }, // how far along our own message is; above 1 hides it
    dashes: { value: 9 },
  };
  const mesh = new THREE.Mesh(
    new THREE.TubeGeometry(curve, segments, radius, sides),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `varying vec2 vUv; varying float vFace; varying float vZ;
        void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vZ = -p.z;
        vFace = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 vUv; varying float vFace; uniform vec3 tint; uniform float time, base, power, head, dashes;
        void main(){
          float f = fract(vUv.x * dashes - time);
          float others = exp(-pow((f - .5) * 9., 2.)) * .55;
          float ours = exp(-pow((vUv.x - head) * 60., 2.)) * 5. + exp(-max(head - vUv.x, 0.) * 26.) * step(vUv.x, head) * 1.2;
          gl_FragColor = vec4((tint * (base + others) + vec3(1., .82, .5) * ours) * pow(vFace, 1.5) * power, 1.);
        }`,
    }),
  );
  return { mesh, uniforms };
}

/** Soft round points: snow, sparks, plankton. */
export function motes({ count, box, size, colour, seed = 1, drift = [0, 0, 0] }) {
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count * 2);
  let a = seed * 9301;
  const r = () => (a = (a * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < count; i++) {
    pos.set([(r() - 0.5) * box[0], (r() - 0.5) * box[1], (r() - 0.5) * box[2]], i * 3);
    rnd.set([r(), r()], i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('rnd', new THREE.BufferAttribute(rnd, 2));
  const uniforms = {
    time: { value: 0 },
    scale: { value: 500 },
    size: { value: size },
    tint: { value: new THREE.Color(colour) },
    box: { value: new THREE.Vector3(...box) },
    drift: { value: new THREE.Vector3(...drift) },
    centre: { value: new THREE.Vector3() },
    power: { value: 1 },
  };
  const points = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec2 rnd; uniform vec3 box, drift, centre; uniform float time, scale, size; varying float vA;
        void main(){
          vec3 p = position + drift * time * (.6 + rnd.x * .8) + .12 * vec3(sin(time * .5 + rnd.y * 40.), cos(time * .4 + rnd.x * 30.), sin(time * .3 + rnd.x * 50.));
          p = mod(p - centre + box * .5, box) - box * .5 + centre;
          vec4 v = modelViewMatrix * vec4(p, 1.);
          float s = size * (.35 + rnd.x) * scale / -v.z;
          vA = (.3 + .7 * rnd.y) * min(1., s / 1.5) * smoothstep(.02, .6, -v.z);
          gl_PointSize = clamp(s, 1.5, 60.);
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: `uniform vec3 tint; uniform float power; varying float vA;
        void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(tint * vA * power * pow(max(0., 1. - d), 1.8), 1.); }`,
    }),
  );
  points.frustumCulled = false;
  return { mesh: points, uniforms };
}
export const ease = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * k * (k * (k * 6 - 15) + 10);
};
