// 7. The transistor: three silicon sheets threaded through one gate. When the gate is on, current runs.
import { THREE, random, FOG, FOG_GLSL, lerp, smooth } from '../util.js';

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
uniform vec3 color, hot; uniform float on, solid, lattice, fade; ${FOG_GLSL}
void main(){
  float f = pow(1. - abs(dot(normalize(vN), normalize(vV))), 2.2);
  vec3 c = color * (.25 + .75 * max(0., vW.z) + .25 * abs(vW.x)) * mix(.55, 1., solid) + color * f * 1.5;
  vec3 s = sin(vP * 6.28318 / ${LATTICE});
  float at = vW.z > .5 ? s.x * s.y : abs(vW.y) > .5 ? s.x * s.z : s.y * s.z;
  float fw = length(fwidth(vP)) / ${LATTICE};
  c *= 1. + lattice * .5 * smoothstep(.1, .8, at) * (1. - smoothstep(.2, .7, fw));
  c += hot * on * (.35 + f);
  float a = mix(.16 + f * .6 + on * .1, 1., solid);
  gl_FragColor = vec4(fogged(c, vZ), a * fade);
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
      fade: { value: 1 },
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
    sheet: glass('#5e86c9', { solid: 1, hot: '#7fb4ff', lattice: 0.4, hotGain: 1.1 }),
    core: glass('#22406e', { solid: 0.9, hot: '#3d6fc0', hotGain: 0.5 }),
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
    add(box(5.2, 2.06, 0.26, 0, 0, z), z ? mats.sheet : mats.core, 0, 0, 0);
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
  for (const m of group.children)
    if ([mats.gate, mats.oxide, mats.spacer, mats.metal].includes(m.material))
      m.userData.shell = true;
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

  // the silicon itself: two interlocked face-centred lattices, the diamond structure
  const A = LATTICE;
  const base = [
    [0, 0, 0],
    [0, 0.5, 0.5],
    [0.5, 0, 0.5],
    [0.5, 0.5, 0],
  ];
  const at = [];
  const kind = [];
  const nx = 31;
  const ny = 13;
  for (const z0 of SHEETS)
    for (let x = -nx; x < nx; x++)
      for (let y = -ny; y < ny; y++)
        for (let z = -2; z < 2; z++)
          for (const b of base)
            for (const q of [0, 0.25]) {
              const px = (x + b[0] + q) * A;
              const py = (y + b[1] + q) * A;
              const pz = (z + b[2] + q) * A;
              const skin = Math.abs(py) > ny * A - 0.05 || Math.abs(pz + 0.01) > 0.115;
              const close = z0 === 0 && Math.abs(px) < 1.35 && Math.abs(py) < 0.95;
              if (!skin && !close) continue;
              at.push(px, py, pz + z0);
              // roughly one atom in a few hundred is a dopant
              kind.push(
                Math.sin(px * 91.7 + py * 47.3 + pz * 13.9) > 0.9994 ? 1 : 0,
                z0 === 0 ? 1 : 0,
              );
            }
  const ag = new THREE.BufferGeometry();
  ag.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  ag.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 2));
  const au = {
    size: { value: 1 },
    on: { value: 0 },
    time: { value: 0 },
    deep: { value: 0 },
    flow: { value: 0 },
    finger: { value: new THREE.Vector2(9, 9) },
    ...FOG,
  };
  const atoms = new THREE.Points(
    ag,
    new THREE.ShaderMaterial({
      uniforms: au,
      vertexShader: `
      attribute vec2 kind; uniform float size, time, deep, on, flow; uniform vec2 finger; varying float vZ, vKind, vGlow;
      void main(){
        vec3 p = position;
        // heat: every atom shivers in place
        p += .0035 * vec3(sin(time * 9. + p.y * 400.), sin(time * 8. + p.z * 300.), sin(time * 10. + p.x * 500.));
        vec2 d = p.xy - finger; float push = exp(-dot(d, d) * 90.) * deep * kind.y;
        p.xy += normalize(d + 1e-4) * push * .035; p.z += push * .05;
        vGlow = on * (.35 + .65 * pow(.5 + .5 * sin(p.x * 9. - flow * 30. + sin(p.y * 7.) * 1.4), 4.)) + push * .8;
        vKind = kind.x;
        vec4 m = modelViewMatrix * vec4(p, 1.); vZ = -m.z;
        gl_Position = projectionMatrix * m;
        gl_PointSize = kind.y < .5 && deep > .9 ? 0. : size * (1. + kind.x * .25) / vZ;
      }`,
      fragmentShader: `
      varying float vZ, vKind, vGlow; ${FOG_GLSL}
      void main(){
        vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q);
        if (r > 1.) discard;
        vec3 n = vec3(q.x, -q.y, sqrt(1. - r));
        vec3 base = mix(vec3(.16, .30, .52), vec3(.95, .55, .08), vKind);
        float light = max(0., dot(n, normalize(vec3(-.5, .7, .6))));
        vec3 h = normalize(vec3(-.5, .7, .6) + vec3(0., 0., 1.));
        vec3 c = base * (.13 + light * 1.1) + pow(max(0., dot(n, h)), 40.) * .8;
        c += vec3(.25, .4, .7) * pow(1. - n.z, 3.) * .7;
        c += vec3(.16, .42, 1.) * vGlow * (.25 + .5 * n.z);
        gl_FragColor = vec4(fogged(c, vZ), 1.);
      }`,
    }),
  );
  atoms.frustumCulled = false;
  group.add(atoms);
  const upper = group.children.filter((m) => m.material === mats.sheet);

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
  // the glow of a working channel, spilling out into the dark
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
    hover: (p) => au.finger.value.lerp(p, 0.5),
    /** true when p is on the gold gate */
    onGate: (p) => Math.abs(p.x) < GATE + 0.3 && Math.abs(p.y) < 2.2,
    update({ local, dt, t, gate, pointScale }) {
      // past the switch, everything but the middle sheet gets out of the way
      const deep = smooth(0.05, 0.26, local);
      const clear = 1 - deep;
      for (const m of [mats.gate, mats.oxide, mats.spacer, mats.ends])
        m.uniforms.fade.value = clear;
      for (const m of group.children) if (m.userData.shell ?? false) m.visible = deep < 0.99;
      for (const m of upper) m.visible = deep < 0.3;
      au.deep.value = deep;
      au.time.value = t;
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
      au.on.value = Math.min(1, on);
      au.flow.value = eu.flow.value;
      au.size.value = pointScale * 0.036 * group.scale.x;
      eu.size.value = pointScale * lerp(0.1, 0.045, deep) * group.scale.x;
      electrons.visible = local > -0.6;
    },
  };
}
