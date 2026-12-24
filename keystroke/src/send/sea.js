// Four thousand metres down. The only light is the lamp you carry and what leaks from the cable.
import { THREE, smooth, lerp, random } from '../util.js';
import { route, motes, NOISE } from './kit.js';

const hash = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x, y) => {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = (x - i) ** 2 * (3 - 2 * (x - i));
  const v = (y - j) ** 2 * (3 - 2 * (y - j));
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
};
/** The shape of the sea bed: low swells, rising into slopes on both sides. */
const ground = (x, z) => {
  const side = Math.max(0, Math.abs(x + Math.sin(z * 0.09) * 1.5) - 2.2);
  return (
    noise(x * 0.35 + 9, z * 0.35) * 0.5 +
    noise(x * 1.3, z * 1.3 + 4) * 0.12 +
    noise(x * 4.1, z * 4.1) * 0.025 +
    side ** 1.5 * 0.16 * (0.5 + noise(x * 0.5, z * 0.5 + 30)) -
    0.35
  );
};

export async function createSea() {
  const group = new THREE.Group();
  const u = {
    time: { value: 0 },
    lampAt: { value: new THREE.Vector3() },
    lampTo: { value: new THREE.Vector3(0, 0, -1) },
    pulses: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, -50, 0, 0)) },
    deep: { value: new THREE.Color('#02161c') },
  };
  const WATER = `
    uniform vec3 lampAt, lampTo, deep; uniform vec4 pulses[4]; uniform float time;
    vec3 inWater(vec3 p, vec3 n, vec3 alb, float gloss){
      vec3 v = normalize(cameraPosition - p);
      vec3 l = lampAt - p; float d = length(l); l /= d;
      float cone = smoothstep(.62, .93, dot(-l, lampTo));
      vec3 c = vec3(.012, .06, .075) * (.55 + .45 * n.y);
      vec3 lamp = vec3(.82, 1., .96) * cone * 6.4 / (1. + d * d * .34) * exp(-d * .1);
      c += lamp * (max(dot(n, l), 0.) + gloss * pow(max(dot(n, normalize(l + v)), 0.), 40.));
      for (int i = 0; i < 4; i++) {
        vec3 q = pulses[i].xyz - p; float m = length(q); q /= m;
        vec3 tint = i == 0 ? vec3(1., .66, .28) : vec3(.3, .85, 1.);
        c += tint * pulses[i].w * (max(dot(n, q), 0.) * .8 + .2) / (.12 + m * m * 3.2) * .2;
      }
      c *= alb;
      float far = length(cameraPosition - p);
      return mix(deep * (1. + .9 * smoothstep(-.3, .5, -v.y)), c, exp(-far * far * .012 - far * .05));
    }`;
  const VERT = `varying vec3 vP, vN; varying vec2 vUv; void main(){ vUv = uv; vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * p; }`;
  const wet = (body, more = {}) =>
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: VERT,
      fragmentShader: `varying vec3 vP, vN; varying vec2 vUv; ${WATER} ${NOISE}
        void main(){ vec3 n = normalize(vN), alb = vec3(.5); float gloss = 0.; ${body} gl_FragColor = vec4(inWater(vP, n, alb, gloss), 1.); }`,
      ...more,
    });

  // sea bed: finest where the camera passes
  {
    const [nx, nz] = [190, 420];
    const pos = [];
    const idx = [];
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const s = (i / nx) * 2 - 1;
        const x = Math.sign(s) * Math.abs(s) ** 1.9 * 22;
        const z = 9 - (j / nz) * 62;
        pos.push(x, ground(x, z), z);
        if (i < nx && j < nz) {
          const a = j * (nx + 1) + i;
          idx.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2),
    );
    g.setIndex(idx);
    g.computeVertexNormals();
    const bed = new THREE.Mesh(
      g,
      wet(`
        vec2 q = vP.xz; float e = .012;
        #define H(p) (fbm((p) * 7.) * .05 + vnoise((p) * 60.) * .006 + .012 * sin((p).y * 26. + fbm((p) * 2.) * 9.) * smoothstep(.35, .65, vnoise((p) * .7)))
        float h0 = H(q);
        vec3 b = vec3(H(q + vec2(e, 0.)) - h0, 0., H(q + vec2(0., e)) - h0) / e;
        n = normalize(n - b * .8);
        float m = fbm(q * 3.);
        alb = mix(vec3(.34, .29, .22), vec3(.62, .55, .43), m) * (.75 + .5 * vnoise(q * 90.));
      `),
    );
    group.add(bed);
  }

  // the cable, lying where the bed lets it
  const cablePts = [];
  for (let i = 0; i <= 90; i++) {
    const z = 10 - i * 0.66;
    const x = Math.sin(z * 0.23) * 0.55 + Math.sin(z * 0.61) * 0.16;
    cablePts.push(new THREE.Vector3(x, ground(x, z) + 0.034, z));
  }
  for (let k = 0; k < 4; k++)
    // a cable is stiff: it bridges the small dips
    for (let i = 1; i < cablePts.length - 1; i++)
      cablePts[i].y = Math.max(cablePts[i].y, (cablePts[i - 1].y + cablePts[i + 1].y) / 2 - 0.01);
  const path = new THREE.CatmullRomCurve3(cablePts);
  const L = path.getLength();
  const cable = new THREE.Mesh(
    new THREE.TubeGeometry(path, 1400, 0.03, 20),
    wet(`
      float a = vUv.y * 6.2832, s = vUv.x * ${L.toFixed(2)};
      float twist = a * 14. + s * 95.;
      vec3 t = normalize(cross(n, vec3(0., 1., .001)));
      n = normalize(n + t * cos(twist) * .75);
      float yarn = floor(mod(twist / 6.2832, 14.));
      alb = mod(yarn, 7.) < 2. ? vec3(.86, .56, .12) : vec3(.075, .08, .085);
      alb *= .55 + .45 * smoothstep(-.6, .5, sin(twist));
      alb = mix(alb, vec3(.5, .44, .34), smoothstep(.45, .75, fbm(vec2(s * 5., a))) * smoothstep(-.1, .8, vN.y) * .8);
      gloss = .3;
    `),
  );
  group.add(cable);
  // an amplifier: one every 60 to 100 km keeps the light bright
  const HOUSE = 13.2;
  {
    const s = [
      [0.03, -0.62],
      [0.042, -0.5],
      [0.075, -0.36],
      [0.08, -0.34],
      [0.08, -0.31],
      [0.095, -0.3],
      [0.095, 0.3],
      [0.08, 0.31],
      [0.08, 0.34],
      [0.075, 0.36],
      [0.042, 0.5],
      [0.03, 0.62],
    ];
    const g = new THREE.LatheGeometry(
      s.flatMap(([r, y], i) =>
        i && i < s.length - 1
          ? [new THREE.Vector2(r, y - 0.002), new THREE.Vector2(r, y + 0.002)]
          : [new THREE.Vector2(r, y)],
      ),
      48,
    );
    const m = new THREE.Mesh(
      g,
      wet(`alb = vec3(.42, .46, .46) * (.8 + .3 * fbm(vP.xz * 30.)); gloss = 1.6;
        float bolt = smoothstep(.93, .97, abs(fract(vUv.y * 11.) * 2. - 1.)); alb *= 1. - bolt * .6;
        alb = mix(alb, vec3(.5, .44, .34), smoothstep(.5, .8, fbm(vP.xz * 9.)) * smoothstep(.3, .95, vN.y));`),
    );
    const at = path.getPointAt(HOUSE / L);
    m.position.copy(at).setY(at.y + 0.045);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), path.getTangentAt(HOUSE / L));
    group.add(m);
  }
  // rocks and a few sponges on stalks
  {
    const rnd = random(12);
    const g = new THREE.IcosahedronGeometry(1, 5);
    const p = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const d =
        0.72 +
        noise(v.x * 1.6 + 5, v.y * 1.6 + v.z * 1.3) * 0.5 +
        noise(v.x * 5 + v.z * 3, v.y * 5) * 0.12;
      v.multiplyScalar(d);
      p.setXYZ(i, v.x, v.y * 0.7, v.z);
    }
    g.computeVertexNormals();
    const rocks = new THREE.InstancedMesh(
      g,
      wet(
        `alb = mix(vec3(.12, .13, .13), vec3(.36, .33, .28), fbm(vP.xy * 5. + vP.z * 3.)); alb = mix(alb, vec3(.5, .44, .34), smoothstep(.55, .9, vN.y + fbm(vP.xz * 8.) * .4 - .2)); n = normalize(n + (vec3(vnoise(vP.xy * 26.), vnoise(vP.yz * 26.), vnoise(vP.zx * 26.)) - .5) * .7);`,
        {
          vertexShader: VERT.replaceAll('modelMatrix', '(modelMatrix * instanceMatrix)'),
        },
      ),
      46,
    );
    const o = new THREE.Object3D();
    for (let i = 0; i < 46; i++) {
      const z = 6 - rnd() * 42;
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (1.1 + rnd() ** 1.6 * 6);
      const s = 0.06 + rnd() ** 3 * 0.75;
      o.position.set(x, ground(x, z) + s * 0.15, z);
      o.rotation.set(rnd() * 0.5, rnd() * 6, rnd() * 0.5);
      o.scale.set(s * (0.8 + rnd() * 0.6), s, s * (0.8 + rnd() * 0.6));
      o.updateMatrix();
      rocks.setMatrixAt(i, o.matrix);
    }
    rocks.frustumCulled = false;
    group.add(rocks);
  }

  // the abyssal plain is littered with dark nodules, a few centimetres across
  {
    const rnd = random(31);
    const g = new THREE.IcosahedronGeometry(1, 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const d = 0.8 + hash(p.getX(i) * 3, p.getY(i) * 3 + p.getZ(i)) * 0.3;
      p.setXYZ(i, p.getX(i) * d, p.getY(i) * d * 0.7, p.getZ(i) * d);
    }
    g.computeVertexNormals();
    const N = 1500;
    const lumps = new THREE.InstancedMesh(
      g,
      wet(
        `alb = vec3(.13, .115, .1) * (.6 + .8 * vnoise(vP.xz * 160.)); alb = mix(alb, vec3(.46, .4, .31), smoothstep(.75, 1., vN.y) * .55); gloss = .2;`,
        {
          vertexShader: VERT.replaceAll('modelMatrix', '(modelMatrix * instanceMatrix)'),
        },
      ),
      N,
    );
    const o = new THREE.Object3D();
    for (let i = 0; i < N; i++) {
      const z = 4 - rnd() ** 1.4 * 24;
      const x = (rnd() < 0.5 ? -1 : 1) * (0.09 + rnd() ** 1.7 * 5);
      const s = 0.009 + rnd() ** 3 * 0.034;
      o.position.set(x, ground(x, z) + s * 0.25, z);
      o.rotation.set(rnd() * 3, rnd() * 6, 0);
      o.scale.set(s * (0.8 + rnd() * 0.6), s, s * (0.8 + rnd() * 0.5));
      o.updateMatrix();
      lumps.setMatrixAt(i, o.matrix);
    }
    lumps.frustumCulled = false;
    group.add(lumps);
  }

  // light travelling inside the cable, faintly visible through it
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { ...u, len: { value: L }, ss: { value: new THREE.Vector4(-9, -9, -9, -9) } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; varying float vF; varying float vZ; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vZ = -p.z; vF = abs(dot(normalize(normalMatrix * normal), normalize(-p.xyz))); gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec2 vUv; varying float vF, vZ; uniform float len; uniform vec4 ss;
      void main(){ float s = vUv.x * len; vec3 c = vec3(.1, .5, .6) * .05;
        for (int i = 0; i < 4; i++) { float d = s - ss[i]; float g = exp(-d * d * (d > 0. ? 60. : 3.)); c += (i == 0 ? vec3(1., .66, .26) * 3.4 : vec3(.25, .85, 1.) * 1.6) * g; }
        gl_FragColor = vec4(c * pow(vF, 2.2) * exp(-vZ * .12), 1.); }`,
  });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(path, 700, 0.046, 12), glowMat));

  // jellyfish
  const jellies = [];
  {
    const prof = [];
    for (let i = 0; i <= 26; i++) {
      const a = (i / 26) * 1.75;
      prof.push(new THREE.Vector2(Math.sin(a) * (1 - 0.06 * a), Math.cos(a) * 0.72));
    }
    const bell = new THREE.LatheGeometry(prof, 64);
    const strands = [];
    const idx = [];
    const sides = [];
    for (let k = 0; k < 28; k++)
      for (let i = 0; i <= 30; i++) {
        const a = (k / 28) * Math.PI * 2;
        const r = k % 4 ? 0.93 : 0.22;
        const len = k % 4 ? 2.6 + hash(k, 3) * 2.4 : 1.9;
        for (const s of [-1, 1]) {
          strands.push(Math.cos(a) * r, -0.1 - (i / 30) * len, Math.sin(a) * r);
          sides.push(i / 30, s, k % 4 ? 0.012 : 0.07, a);
        }
        if (i < 30) {
          const b = (k * 31 + i) * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
        }
      }
    const legs = new THREE.BufferGeometry();
    legs.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3));
    legs.setAttribute('info', new THREE.Float32BufferAttribute(sides, 4));
    legs.setIndex(idx);
    const more = {
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    };
    [
      [1.7, 1.75, -6.4, 0.34, 0],
      [-2.6, 2.5, -10, 0.5, 2],
      [3.6, 3.1, -15, 0.7, 4],
    ].forEach(([x, y, z, s, phase]) => {
      const uniforms = { ...u, phase: { value: phase } };
      const BEAT = `float beat(float y){ float w = fract(time * .32 + phase) ; return .16 * sin((w + y * .12) * 6.2832); }`;
      const a = new THREE.Mesh(
        bell,
        new THREE.ShaderMaterial({
          uniforms,
          ...more,
          vertexShader: `uniform float time, phase; varying vec3 vN, vE; varying vec2 vUv; varying float vZ; ${BEAT}
            void main(){ vUv = uv; vec3 p = position; float b = beat(-p.y) * smoothstep(.7, -.1, p.y); p.xz *= 1. - b; p.y *= 1. + b * .5;
              p.xz *= 1. + .035 * sin(atan(p.z, p.x) * 16.) * smoothstep(.2, -.15, p.y);
              vec4 q = modelViewMatrix * vec4(p, 1.); vN = normalMatrix * normal; vE = -q.xyz; vZ = -q.z; gl_Position = projectionMatrix * q; }`,
          fragmentShader: `varying vec3 vN, vE; varying vec2 vUv; varying float vZ; uniform float time, phase;
            void main(){ float f = 1. - abs(dot(normalize(vN), normalize(vE)));
              float ribs = pow(abs(sin(vUv.x * 50.27)), 18.) * smoothstep(.15, .9, vUv.y);
              float heart = exp(-pow((vUv.y - .32) * 7., 2.)) * (.5 + .5 * cos(vUv.x * 25.13));
              float run = exp(-pow((fract(vUv.y * .8 - time * .35 - phase) - .5) * 9., 2.));
              vec3 c = vec3(.35, .75, 1.) * (pow(f, 2.4) * .75 + .05) + vec3(.6, .9, 1.) * ribs * (.12 + run * .5) + vec3(1., .7, .5) * heart * .3 + vec3(.5, .95, 1.) * smoothstep(.93, 1., vUv.y) * .55;
              gl_FragColor = vec4(c * exp(-vZ * .11), 1.); }`,
        }),
      );
      const b = new THREE.Mesh(
        legs,
        new THREE.ShaderMaterial({
          uniforms,
          ...more,
          vertexShader: `attribute vec4 info; uniform float time, phase; varying vec4 vI; varying float vZ; ${BEAT}
            void main(){ vI = info; vec3 p = position; float k = info.x; p.xz *= 1. - beat(k * 6.) * (1. - k * .4);
              p.x += sin(time * .8 + phase + p.y * 1.3 + info.w) * k * .32; p.z += cos(time * .66 + phase + p.y * 1.1 + info.w * 2.) * k * .32;
              vec4 q = modelViewMatrix * vec4(p, 1.); q.x += info.y * info.z * (1. - k * .7) * length(modelMatrix[0].xyz) * (1. + .5 * sin(k * 60.) * step(.05, info.z)); vZ = -q.z; gl_Position = projectionMatrix * q; }`,
          fragmentShader: `varying vec4 vI; varying float vZ; uniform float time; void main(){ float bead = .5 + .5 * sin(vI.x * 90.);
            float run = exp(-pow((fract(vI.x - time * .4 + vI.w) - .5) * 8., 2.));
            gl_FragColor = vec4(vec3(.4, .8, 1.) * (.1 + .2 * bead + run * .5) * (1. - vI.x) * smoothstep(1., .2, abs(vI.y)) * exp(-vZ * .11) * .75, 1.); }`,
        }),
      );
      b.frustumCulled = false;
      const j = new THREE.Group();
      j.add(a, b);
      j.position.set(x, y, z);
      j.scale.setScalar(s);
      j.userData = { x, y, z, phase };
      jellies.push(j);
      group.add(j);
    });
  }

  // a shoal of lanternfish
  const FISH = 70;
  {
    const g = new THREE.SphereGeometry(1, 20, 14);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i); // nose at +x
      const body = Math.sqrt(Math.max(0, 1 - x * x)) || 1;
      const tail = smooth(-0.55, -1, x);
      const h = lerp(0.3 * (1 - Math.max(0, x) * 0.25), 0.05 + 0.26 * smooth(-0.8, -1, x), tail);
      p.setXYZ(
        i,
        x,
        (p.getY(i) / body) * h * Math.max(body, tail),
        (p.getZ(i) / body) * 0.13 * body * (1 - tail * 0.8),
      );
    }
    g.computeVertexNormals();
    const fish = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: u,
        side: THREE.DoubleSide,
        vertexShader: `uniform float time; varying vec3 vP, vN, vL; varying float vI;
          void main(){ vI = float(gl_InstanceID); vL = position; vec3 p = position;
            p.z += sin(time * 7. + vI * 1.7 + p.x * 2.6) * .12 * smoothstep(.5, -1., p.x);
            vec4 q = modelMatrix * instanceMatrix * vec4(p, 1.); vP = q.xyz; vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * q; }`,
        fragmentShader: `varying vec3 vP, vN, vL; varying float vI; ${WATER}
          void main(){ vec3 n = normalize(vN); vec3 alb = mix(vec3(.75, .82, .82), vec3(.1, .16, .2), smoothstep(-.05, .14, vL.y));
            float eye = length(vec2(vL.x - .72, vL.y - .03) * vec2(1., 1.)); alb = mix(alb, vec3(.01), smoothstep(.09, .07, eye));
            vec3 c = inWater(vP, n, alb, 1.2);
            float d = fract(vL.x * 6.) - .5; float dot_ = exp(-(d * d * 30. + pow((vL.y + .17) * 34., 2.)));
            c += vec3(.3, .9, 1.) * dot_ * smoothstep(-.7, -.4, vL.x) * smoothstep(.7, .4, vL.x) * (1.2 + .8 * sin(time * 2. + vI)) * exp(-length(cameraPosition - vP) * .1);
            gl_FragColor = vec4(c, 1.); }`,
      }),
      FISH,
    );
    fish.frustumCulled = false;
    group.add(fish);
    group.userData.fish = fish;
  }
  const snow = motes({
    count: 2600,
    box: [9, 6, 14],
    size: 0.011,
    colour: '#cfeee9',
    drift: [0.03, -0.05, 0.02],
  });
  group.add(snow.mesh);
  // the lamp's own beam in the murk
  const cone = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: u,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `varying vec2 vUv; uniform float time; ${NOISE} void main(){ vec2 p = (vUv - vec2(.5, .56)) * vec2(1.6, 1.); float r = length(p);
        float m = .7 + .5 * fbm(p * 3. + time * .05); gl_FragColor = vec4(vec3(.03, .085, .09) * exp(-r * 3.) * m, 1.); }`,
    }),
  );
  cone.frustumCulled = false;
  cone.renderOrder = 5;
  group.add(cone);

  const sAt = (s, into) => path.getPointAt(Math.min(0.999, Math.max(0, s / L)), into);
  const E = route([
    [-0.5, 2.6, 8.5, 5],
    [-0.34, 1.9, 3.6, 3],
    [-0.1, 0.95, 0.72, 0.15],
    [0.1, 0.72, 0.62, -0.75],
    [0.32, 0.3, 0.75, -9],
    [0.5, 0.4, 3.4, -24],
  ]);
  const T = route([
    [-0.5, 0.4, 2, -2],
    [-0.34, 0.1, 0.2, -2.2],
    [-0.1, -0.05, 0.2, -2.9],
    [0.1, -0.1, 0.22, -4],
    [0.32, 0, 0.3, -15],
    [0.5, 0, 3.2, -34],
  ]);
  const o = new THREE.Object3D();
  const a = new THREE.Vector3();
  const extra = { s: -9, on: 0 };
  let ours = 0;
  const fish = group.userData.fish;
  return {
    group,
    free: 0.5,
    camera(k, eye, look) {
      E(k, eye);
      T(k, look);
    },
    keep: (e) => (e.y = Math.max(e.y, ground(e.x, e.z) + 0.28)),
    fov: () => 50,
    focus: (k, d) => d * 0.95,
    aside: (k) => 1 - smooth(0.2, 0.42, Math.abs(k)),
    grab() {
      extra.s = 9.2;
      extra.on = 1;
      return true;
    },
    look(k, { scene, set }) {
      scene.background.copy(u.deep.value);
      set.bloom.value = 0.6;
      set.dof.value = 0.55;
      set.exposure.value = 1.3;
      set.vignette.value = 0.7;
      set.shadows.value.set(0.85, 1.02, 1.08);
      set.lights.value.set(1, 1, 0.98);
    },
    update(k, { t, dt, camera }) {
      u.time.value = t;
      camera.getWorldDirection(u.lampTo.value);
      u.lampAt.value.copy(camera.position).add(a.set(0.25, 0.3, 0));
      u.lampTo.value.y -= 0.06;
      u.lampTo.value.normalize();
      // our light runs past, again and again while you stop here
      const run = (t * 2.3) % 16;
      ours = k > 0.14 ? lerp(ours, 13 - camera.position.z + 3, 0.1) : 9.5 + run * 0.7;
      extra.s += dt * 5;
      extra.on *= Math.exp(-dt * 0.35);
      const ss = glowMat.uniforms.ss.value;
      ss.set(
        ours,
        6 + ((t * 2.9 + 9) % 34),
        6 + ((t * 2.9 + 24) % 34),
        extra.on > 0.05 ? extra.s : -9,
      );
      [ss.x, ss.y, ss.z, ss.w].forEach((s, i) => {
        sAt(s, a);
        u.pulses.value[i].set(a.x, a.y + 0.03, a.z, s < 0 ? 0 : [1.5, 0.8, 0.8, 2 * extra.on][i]);
      });
      jellies.forEach((j) => {
        const d = j.userData;
        const w = t * 0.32 + d.phase;
        j.position.set(
          d.x + Math.sin(t * 0.06 + d.phase) * 0.5,
          d.y + Math.sin(t * 0.11 + d.phase) * 0.4 + 0.05 * Math.sin(w * 6.283),
          d.z,
        );
        j.rotation.set(
          Math.sin(t * 0.13 + d.phase) * 0.25,
          t * 0.05,
          Math.cos(t * 0.1 + d.phase) * 0.25,
        );
      });
      for (let i = 0; i < FISH; i++) {
        const [r1, r2, r3] = [hash(i, 1), hash(i, 2), hash(i, 5)];
        const w = t * 0.13 + r1 * 1.1;
        const at = (q) =>
          a.set(
            Math.cos(q) * (3.2 + r2 * 1.3) - 0.6,
            1.05 + r3 * 1.1 + Math.sin(q * 3 + r1 * 6) * 0.22,
            Math.sin(q) * (3.4 + r1) - 6.4,
          );
        at(w + 0.02);
        o.position.copy(a);
        at(w);
        const d = o.position.clone().sub(a);
        o.position.copy(a);
        o.rotation.set(0, Math.atan2(-d.z, d.x), Math.atan2(d.y, Math.hypot(d.x, d.z)));
        o.scale.setScalar(0.055 + r2 * 0.03);
        o.updateMatrix();
        fish.setMatrixAt(i, o.matrix);
      }
      fish.instanceMatrix.needsUpdate = true;
      snow.uniforms.time.value = t;
      snow.uniforms.scale.value = innerHeight * 1.1;
      snow.uniforms.centre.value
        .copy(camera.position)
        .add(camera.getWorldDirection(a).multiplyScalar(5));
    },
  };
}
