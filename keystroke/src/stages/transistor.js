// 7. The transistor: three silicon sheets threaded through one gate. When the gate is on, current runs.
import { THREE, random, FOG, FOG_GLSL, lerp } from '../util.js';

const SHEETS = [-1.05, 0, 1.05];
const GATE = 1.15; // half the gate's length along the sheets
const LATTICE = 0.0828; // silicon's 0.543 nm repeat, to scale with a 15 nm gate

const VERT = `
varying vec3 vN, vP, vV, vW; varying float vZ;
void main(){
  #ifdef USE_INSTANCING
  vec4 w = instanceMatrix * vec4(position, 1.);
  #else
  vec4 w = vec4(position, 1.);
  #endif
  vP = w.xyz;
  vec4 m = modelViewMatrix * w; vZ = -m.z; vV = normalize(-m.xyz);
  vN = normalize(normalMatrix * normal); vW = normal;
  gl_Position = projectionMatrix * m;
}`;
// glassy blocks: bright at grazing angles, lit from within when current runs
const GLASS = `
varying vec3 vN, vP, vV, vW; varying float vZ;
uniform vec3 color, hot; uniform float on, solid, lattice; ${FOG_GLSL}
void main(){
  float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.2);
  vec3 c = color * (.25 + .75 * max(0., vW.z) + .25 * abs(vW.x)) * mix(.55, 1., solid) + color * f * 1.5;
  vec3 s = sin(vP * 6.28318 / ${LATTICE});
  float at = vW.z > .5 ? s.x * s.y : abs(vW.y) > .5 ? s.x * s.z : s.y * s.z;
  float fw = length(fwidth(vP)) / ${LATTICE};
  c *= 1. + lattice * .5 * smoothstep(.1, .8, at) * (1. - smoothstep(.2, .7, fw));
  c += hot * on * (.35 + f);
  float a = mix(.16 + f * .6 + on * .1, 1., solid);
  gl_FragColor = vec4(fogged(c, vZ), a);
}`;

function glass(color, { solid = 0, hot = '#000000', lattice = 0, hotGain = 1 } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: GLASS,
    transparent: solid < 1,
    depthWrite: solid >= 1,
    side: solid < 1 ? THREE.DoubleSide : THREE.FrontSide,
    uniforms: {
      color: { value: new THREE.Color(color) },
      hot: { value: new THREE.Color(hot).multiplyScalar(hotGain) },
      on: { value: 0 },
      solid: { value: solid },
      lattice: { value: lattice },
      ...FOG,
    },
  });
}

/** A block whose ends taper, the way grown silicon facets. */
function faceted(w, d, h, cut) {
  const s = new THREE.Shape();
  s.moveTo(-d + cut, -h)
    .lineTo(d - cut, -h)
    .lineTo(d, -h + cut)
    .lineTo(d, h - cut);
  s.lineTo(d - cut, h)
    .lineTo(-d + cut, h)
    .lineTo(-d, h - cut)
    .lineTo(-d, -h + cut)
    .closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w * 2, bevelEnabled: false });
  // profile lies in y-z, length runs along x
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getZ(i) - w, p.getX(i), p.getY(i));
  g.computeVertexNormals();
  return g;
}

export function createTransistor() {
  const group = new THREE.Group();
  const mats = {
    sheet: glass('#5e86c9', { solid: 1, hot: '#7fb4ff', lattice: 1, hotGain: 1.5 }),
    ends: glass('#2b6bd6', { solid: 0.25, hot: '#3f7dff', hotGain: 0.8 }),
    gate: glass('#ffae2b', { solid: 0.12, hot: '#ff9d1c', hotGain: 0.95 }),
    oxide: glass('#9fc4e8', { hot: '#ffffff', hotGain: 0.1 }),
    spacer: glass('#4d5a6e'),
    metal: new THREE.MeshStandardMaterial({ color: '#c9ccd4', roughness: 0.42, metalness: 1 }),
    base: new THREE.MeshStandardMaterial({ color: '#1a2130', roughness: 0.55, metalness: 0.35 }),
  };
  const add = (geo, mat, x, y, z, order = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.renderOrder = order;
    group.add(m);
    return m;
  };
  // shaders read local positions, so geometry is moved rather than the mesh
  const box = (w, d, h, x, y, z) => new THREE.BoxGeometry(w, d, h).translate(x, y, z);
  for (const z of SHEETS) {
    add(box(5.2, 2.1, 0.3, 0, 0, z), mats.sheet, 0, 0, 0);
    add(box(GATE * 2, 2.34, 0.54, 0, 0, z), mats.oxide, 0, 0, 0, 2);
  }
  add(box(GATE * 2, 3.5, 4.1, 0, 0, 0.18), mats.gate, 0, 0, 0, 4);
  for (const s of [-1, 1]) {
    add(faceted(1.35, 1.75, 1.75, 0.55).translate(s * 2.85, 0, 0), mats.ends, 0, 0, 0, 3);
    add(box(0.24, 3.5, 4.1, s * (GATE + 0.14), 0, 0.18), mats.spacer, 0, 0, 0, 5);
    add(new THREE.BoxGeometry(1.2, 1.5, 3), mats.metal, s * 2.95, 0, 3.4);
    add(new THREE.BoxGeometry(1.1, 20, 0.7), mats.metal, s * 2.95, 9.4, 5.2);
  }
  add(new THREE.BoxGeometry(0.9, 0.9, 2.4), mats.metal, 0, 1.0, 3.4);
  add(new THREE.BoxGeometry(200, 200, 1), mats.base, 0, 0, -2.9);

  // neighbours: billions more, fading into the fog
  const near = [];
  for (let y = -9; y <= 9; y++)
    for (let x = -7; x <= 7; x++)
      if (y < -1 || y > 0 || (y === 0 && x) || Math.abs(x) > 1) near.push([x * 9.4, y * 6.2]);
  const o = new THREE.Object3D();
  const dimGate = glass('#3a2a10', { solid: 1 });
  const dimEnds = glass('#0f2350', { solid: 1 });
  const crowd = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, near.length);
    near.forEach(([x, y], i) => {
      o.position.set(x, y, 0);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.frustumCulled = false;
    group.add(m);
  };
  crowd(box(GATE * 2, 3.5, 3.6, 0, 0, -0.1), dimGate);
  crowd(faceted(1.35, 1.75, 1.6, 0.55).translate(-2.85, 0, 0), dimEnds);
  crowd(faceted(1.35, 1.75, 1.6, 0.55).translate(2.85, 0, 0), dimEnds);

  // electrons
  const N = 1500;
  const rnd = random(9);
  const seed = new Float32Array(N * 4);
  const home = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    home.set([0, (rnd() - 0.5) * 1.9, SHEETS[i % 3] + (rnd() - 0.5) * 0.24], i * 3);
  }
  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.BufferAttribute(home, 3));
  eg.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const eu = {
    flow: { value: 0 },
    on: { value: 0 },
    time: { value: 0 },
    size: { value: 1 },
    ...FOG,
  };
  const electrons = new THREE.Points(
    eg,
    new THREE.ShaderMaterial({
      uniforms: eu,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
      attribute vec4 seed; uniform float flow, on, time, size; varying float vA; varying float vZ;
      void main(){
        vec3 p = position;
        float lane = fract(seed.x + flow * (.7 + seed.y * .6));
        float x = mix(-4., 4., lane);
        // off: electrons crowd the source on the left and cannot cross
        float wait = -4. + 2.35 * pow(seed.x, .7);
        x = mix(wait, x, smoothstep(seed.w * .7, seed.w * .7 + .3, on));
        float spread = smoothstep(1.4, 2.3, abs(x));
        p.x = x;
        p.y *= 1. + spread * .5;
        p.z = mix(p.z, (seed.z - .5) * 3., spread);
        p += .05 * (1. + spread) * vec3(sin(time * 5. + seed.x * 40.), sin(time * 6. + seed.y * 40.), sin(time * 4. + seed.z * 40.));
        float inside = step(abs(x), ${GATE.toFixed(2)});
        vA = mix(1., on, inside) * (.55 + .45 * seed.w) * smoothstep(4.05, 3.6, abs(x));
        vec4 m = modelViewMatrix * vec4(p, 1.); vZ = -m.z;
        gl_Position = projectionMatrix * m;
        gl_PointSize = size * (.7 + seed.y * .7) / -m.z;
      }`,
      fragmentShader: `
      varying float vA; varying float vZ; uniform float fogN, fogF;
      void main(){
        float r = length(gl_PointCoord - .5) * 2.;
        float a = smoothstep(1., .0, r); a = a * a * a * 2.2 + smoothstep(.42, .3, r);
        gl_FragColor = vec4(vec3(.62, .84, 1.35) * a * vA * 1.5 * (1. - smoothstep(fogN, fogF, vZ)), 1.);
      }`,
    }),
  );
  electrons.frustumCulled = false;
  electrons.renderOrder = 6;
  group.add(electrons);

  let g = 0;
  let v = 0;
  return {
    group,
    get level() {
      return g;
    },
    setLetter() {},
    update({ local, dt, t, gate, pointScale }) {
      // the gate has a little spring in it, so switching feels physical
      const h = Math.min(dt, 0.03);
      v += ((gate - g) * 260 - v * 22) * h;
      g = Math.min(1.25, Math.max(-0.05, g + v * h));
      const on = Math.max(0, g);
      mats.sheet.uniforms.on.value = lerp(0.03, 1, on);
      mats.ends.uniforms.on.value = lerp(0.12, 0.6, on);
      mats.gate.uniforms.on.value = on;
      mats.oxide.uniforms.on.value = on;
      eu.on.value = Math.min(1, on);
      eu.flow.value += h * 0.42 * on;
      eu.time.value = t;
      eu.size.value = pointScale * 0.1 * group.scale.x;
      electrons.visible = local > -0.6;
    },
  };
}
