// The data centre: one modelled stretch of aisle, repeated, with a floor polished enough to see it in.
import { THREE, smooth, lerp, clamp, random } from '../util.js';
import { loadModel, loadData, loadPicture, lightRig, bake, surface } from '../baked.js';
import { route, glowLine } from './kit.js';

const MODULES = 13;

export async function createServers() {
  const [model, info, map] = await Promise.all([
    loadModel('servers'),
    loadData('servers'),
    loadPicture('servers-light.webp'),
  ]);
  const group = new THREE.Group();
  const hall = new THREE.Group();
  hall.rotation.x = -Math.PI / 2;
  group.add(hall);
  const rig = lightRig();
  rig.roomFrom = { value: new THREE.Matrix4() };
  const light = { map, top: 3 };
  const glow = { target: { value: new THREE.Vector4(0, 0, 0, 0) } };
  Object.assign(rig, glow);
  const L = info.length;
  const up = new THREE.Group();
  const down = new THREE.Group(); // the same hall upside down, seen through the floor
  down.scale.z = -1;
  hall.add(down, up);
  const dress = new Map();
  const make = (m) => {
    const key = m.name;
    if (!dress.has(key)) {
      const floor = m.name === 'tile';
      const q = surface(m, { envMapIntensity: floor ? 0 : 0.5 });
      if (floor)
        Object.assign(q, { transparent: true, opacity: 0.74, color: new THREE.Color('#39464a') });
      bake(q, rig, light, light, {
        soft: 0.1,
        // the rack that is holding your message
        extra: `{ vec3 e = vRoom - target.xyz; float d = max(abs(e.y) - .3, 0.) + max(e.x * sign(target.x) < -.3 ? 9. : 0., 0.);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1., .72, .36) * target.w * exp(-d * 5.) * 2.4; }`,
      });
      const old = q.onBeforeCompile;
      q.onBeforeCompile = (s) => {
        old(s);
        s.uniforms.target = glow.target;
        s.fragmentShader = s.fragmentShader.replace(
          'varying vec2 vLight;',
          'uniform vec4 target; varying vec2 vLight;',
        );
      };
      dress.set(key, q);
    }
    return dress.get(key);
  };
  model.updateMatrixWorld(true);
  const pieces = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.applyMatrix4(o.matrixWorld);
    pieces.push(o);
  });
  const at = new THREE.Matrix4();
  for (const [into, flip] of [
    [up, false],
    [down, true],
  ])
    for (const o of pieces) {
      if (flip && o.material.name === 'tile') continue;
      const mesh = new THREE.InstancedMesh(o.geometry, make(o.material), MODULES);
      for (let i = 0; i < MODULES; i++) mesh.setMatrixAt(i, at.makeTranslation(0, i * L, 0));
      mesh.frustumCulled = false;
      if (o.material.name === 'tile') mesh.renderOrder = 2;
      into.add(mesh);
    }

  // status lights: activity flickers, power stays on
  const N = info.leds.length;
  const pos = new Float32Array(N * MODULES * 3);
  const kind = new Float32Array(N * MODULES * 2);
  const rnd = random(5);
  for (let m = 0; m < MODULES; m++)
    info.leds.forEach(([x, y, z, k], i) => {
      const j = m * N + i;
      pos.set([x, y + m * L, z], j * 3);
      kind.set([k, rnd()], j * 2);
    });
  const ledGeo = new THREE.BufferGeometry();
  ledGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  ledGeo.setAttribute('kind', new THREE.BufferAttribute(kind, 2));
  const ledU = {
    time: { value: 0 },
    scale: { value: 700 },
    wake: { value: new THREE.Vector2(-9, 0) },
    ...glow,
  };
  const ledMat = new THREE.ShaderMaterial({
    uniforms: ledU,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec2 kind; uniform float time, scale; uniform vec4 target; uniform vec2 wake; varying vec3 vC;
      float h(float n){ return fract(sin(n * 91.7) * 4375.5); }
      void main(){
        vec4 p = modelViewMatrix * vec4(position, 1.);
        float near = exp(-max(abs(position.y - target.y) - .3, 0.) * 6.) * step(0., position.x * target.x) * target.w;
        near += wake.y * exp(-pow((position.y - wake.x) * .8, 2.)) ;
        float rate = mix(3., 11., kind.y) * (1. + near);
        float on = step(mix(.62, .2, clamp(near, 0., 1.)), h(floor(time * rate) + kind.y * 77.));
        vec3 c = kind.x < .5 ? mix(vec3(.1, 1., .75), vec3(.15, .7, 1.), step(.7, kind.y)) : kind.x < 1.5 ? vec3(.3, 1., .5) : vec3(.35, .8, 1.);
        c = mix(c, vec3(1., .72, .3), clamp(near, 0., 1.) * .8);
        on = kind.x > 1.5 ? 1. : on;
        float s = .0125 * scale / -p.z;
        vC = c * (.06 + on * 1.7) * (1. + near) * min(1., s / 2.2) * exp(p.z * .07);
        gl_PointSize = clamp(s, 1.6, 26.); gl_Position = projectionMatrix * p; gl_Position.z -= .0004 * gl_Position.w; }`,
    fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vC * (exp(-r * r * 6.) * 1.6), 1.); }`,
  });
  for (const g of [up, down]) {
    const p = new THREE.Points(ledGeo, ledMat);
    p.frustumCulled = false;
    g.add(p);
  }

  const HOLDY = 14.7; // the rack we stop at
  const X = info.half;
  const curve = new THREE.CatmullRomCurve3(
    [
      [0.06, -2, 2.5],
      [0.06, HOLDY - 3, 2.5],
      [0.06, HOLDY - 0.5, 2.5],
      [0.3, HOLDY, 2.44],
      [X - 0.06, HOLDY, 2.2],
      [X - 0.03, HOLDY, 1.7],
      [X - 0.02, HOLDY, 1.32],
    ].map((p) => new THREE.Vector3(...p)),
    false,
    'centripetal',
  );
  const thread = glowLine(curve, { radius: 0.007, colour: '#7fe9ff', segments: 200, base: 0.25 });
  thread.uniforms.dashes.value = 16;
  up.add(thread.mesh);
  const end = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 3),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#d9f2ff').multiplyScalar(1.6),
      side: THREE.DoubleSide,
    }),
  );
  end.rotation.x = Math.PI / 2;
  end.position.set(0, MODULES * L, 1.4);
  up.add(end);

  const E = route([
    [-0.5, 0, -1, 1.5],
    [-0.12, -0.42, HOLDY - 2.35, 1.42],
    [0.1, -0.36, HOLDY - 2.0, 1.44],
    [0.3, 0, HOLDY + 4, 1.5],
    [0.5, 0, MODULES * L - 2, 1.5],
  ]);
  const T = route([
    [-0.5, 0, 12, 1.45],
    [-0.12, 0.1, HOLDY + 0.35, 1.36],
    [0.1, 0.12, HOLDY + 0.5, 1.34],
    [0.3, 0, HOLDY + 14, 1.45],
    [0.5, 0, MODULES * L + 10, 1.5],
  ]);
  const flipUp = (v) => v.set(v.x, v.z, -v.y);
  let wakeY = 0;
  return {
    group,
    free: 0.45,
    camera(k, eye, look) {
      flipUp(E(k, eye));
      flipUp(T(k, look));
    },
    keep: (e) => {
      e.x = clamp(e.x, -0.6, 0.6);
      e.y = clamp(e.y, 0.3, 2.3);
    },
    fov: (k) => lerp(56, 74, smooth(0.12, 0.45, Math.abs(k))),
    focus: (k, d) => d,
    aside: (k) => 1 - smooth(0.2, 0.42, Math.abs(k)),
    grab(ray) {
      const p = ray.origin.clone().addScaledVector(ray.direction, 2.4);
      wakeY = -p.z;
      ledU.wake.value.set(wakeY, 2.4);
      return true;
    },
    look(k, { scene, set }) {
      scene.background.set('#a9c9d4');
      scene.fog.near = 9;
      scene.fog.far = 60;
      scene.environmentIntensity = 0.35;
      set.bloom.value = 0.42;
      set.dof.value = 0.7;
      set.exposure.value = 1.05;
      set.vignette.value = 0.55;
      set.shadows.value.set(0.88, 1, 1.1);
    },
    update(k, { t, dt }) {
      hall.updateMatrixWorld();
      rig.time.value = ledU.time.value = t;
      ledU.scale.value = innerHeight * 1.0;
      ledU.wake.value.x += dt * 6;
      ledU.wake.value.y *= Math.exp(-dt * 1.4);
      const inside = smooth(-0.12, -0.02, k) * (1 - smooth(0.12, 0.3, k));
      glow.target.value.set(X, HOLDY, 1.3, inside * (0.75 + 0.25 * Math.sin(t * 4)));
      thread.uniforms.time.value = t * 0.8;
      thread.uniforms.head.value = k > 0.12 ? 2 : lerp(0.1, 1.02, smooth(-0.46, -0.06, k));
    },
  };
}
