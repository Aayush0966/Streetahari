// The street outside at dusk. The thread runs under the pavement, and here you can see the light in it.
import { THREE, smooth, lerp } from '../util.js';
import { loadModel, loadData, loadPicture, lightRig, bake, surface, plain } from '../baked.js';
import { route, glowLine } from './kit.js';

export async function createStreet() {
  const [model, info, map] = await Promise.all([
    loadModel('street'),
    loadData('street'),
    loadPicture('street-light.webp'),
  ]);
  const group = new THREE.Group();
  const town = new THREE.Group(); // z is up in the model
  town.rotation.x = -Math.PI / 2;
  group.add(town);
  const rig = lightRig();
  rig.roomFrom = { value: new THREE.Matrix4() };
  const light = { map, top: 4 };
  const mats = new Map();
  const dress = (m) => {
    if (!mats.has(m.name)) {
      const q = surface(m, { envMapIntensity: 0.35 });
      if (/pane-lit|lampglow|ex_glow/.test(m.name)) q.emissive.multiplyScalar(1);
      if (m.name === 'leaf') q.side = THREE.DoubleSide;
      if (/asphalt/.test(m.name)) q.roughness = 0.42; // it has just rained
      mats.set(m.name, bake(q, rig, light, light, { soft: 0.12 }));
    }
    return mats.get(m.name);
  };
  const parts = { tree: [], car: [], town: [] };
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    if (!o.isMesh) return;
    let top = o;
    while (top.parent && !(top.name in parts)) top = top.parent;
    const kind = Object.keys(parts).find((k) => top.name.startsWith(k)) ?? 'town';
    plain(o);
    parts[kind].push([o.geometry, dress(o.material)]);
  });
  for (const [g, m] of parts.town) {
    const mesh = new THREE.Mesh(g, m);
    town.add(mesh);
  }
  const o = new THREE.Object3D();
  const copies = (list, at, place) => {
    for (const [g, m] of list) {
      const mesh = new THREE.InstancedMesh(g, m, at.length);
      at.forEach((a, i) => {
        place(o, a, i);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.frustumCulled = false;
      town.add(mesh);
    }
  };
  // the baked tree and car stand where they were lit; the copies turn about their own feet
  const about = (into, from, to, turn, size = 1) => {
    into.rotation.set(0, 0, turn);
    into.scale.setScalar(size);
    const c = Math.cos(turn) * size;
    const s = Math.sin(turn) * size;
    into.position.set(to[0] - (from[0] * c - from[1] * s), to[1] - (from[0] * s + from[1] * c), 0);
  };
  const t0 = info.trees[0];
  copies(parts.tree, info.trees, (q, a, i) =>
    about(q, t0, a, i ? a[1] : 0, 1 + ((i * 7) % 5) * 0.035),
  );
  const c0 = info.car0;
  copies(parts.car, [c0, ...info.cars], (q, a, i) => about(q, c0, a, (i % 2) * Math.PI));

  // the line under the road
  const [cx, cy, cz] = info.cabinet;
  const [ex, ey] = info.exchange;
  const line = new THREE.CatmullRomCurve3(
    [
      [cx, cy, cz * 0.5],
      [cx - 0.35, cy, 0.17],
      [cx - 1.2, cy + 0.6, 0.17],
      [5.2 - 1.7, cy + 5, 0.03],
      [2.2, 14, 0.03],
      [1.6, 30, 0.03],
      [1.2, 50, 0.03],
      [ex, ey - 4, 0.03],
      [ex, ey, 0.4],
    ].map((p) => new THREE.Vector3(...p)),
    false,
    'centripetal',
  );
  const thread = glowLine(line, { radius: 0.035, colour: '#7fe9ff', segments: 300, base: 0.7 });
  town.add(thread.mesh);
  // its light on the wet road
  const strip = (() => {
    const N = 240;
    const pos = [];
    const uv = [];
    const idx = [];
    const a = new THREE.Vector3();
    const d = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      line.getPointAt(i / N, a);
      line.getTangentAt(i / N, d);
      const l = Math.hypot(d.x, d.y) || 1;
      for (const s of [-1, 1]) {
        pos.push(a.x - (d.y / l) * s * 1.7, a.y + (d.x / l) * s * 1.7, Math.min(a.z, 0.17) + 0.012);
        uv.push(i / N, s);
      }
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: thread.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec2 vUv; uniform vec3 tint; uniform float time, head, power, dashes;
          void main(){ float w = exp(-vUv.y * vUv.y * 9.) * smoothstep(1., .7, abs(vUv.y));
            float f = fract(vUv.x * dashes - time), ours = exp(-pow((vUv.x - head) * 26., 2.));
            gl_FragColor = vec4((tint * (.05 + exp(-pow((f - .5) * 7., 2.)) * .16) + vec3(1., .74, .4) * ours * 1.5) * w * power, 1.); }`,
      }),
    );
  })();
  town.add(strip);

  // halos round the street lamps
  const halo = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.Float32BufferAttribute(info.lamps.flat(), 3),
    ),
    new THREE.ShaderMaterial({
      uniforms: { scale: { value: 700 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `uniform float scale; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); gl_PointSize = min(scale * 2.6 / -p.z, 420.); gl_Position = projectionMatrix * p; }`,
      fragmentShader: `void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(1., .72, .4) * (exp(-r * 9.) * 1.2 + exp(-r * 3.4) * .14) * smoothstep(1., .6, r), 1.); }`,
    }),
  );
  halo.frustumCulled = false;
  town.add(halo);

  // two cars that are going somewhere
  const beam = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 vUv; void main(){ float x = (vUv.x - .5) * 2.; float w = mix(.25, 1., vUv.y);
      gl_FragColor = vec4(vec3(1., .93, .78) * exp(-pow(x / w * 1.9, 2.)) * smoothstep(0., .12, vUv.y) * pow(1. - vUv.y, 1.6) * .7, 1.); }`,
  });
  const spark = new THREE.ShaderMaterial({
    ...{ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending },
    uniforms: { tint: { value: new THREE.Color('#fff2d8') } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(0., 0., 0., 1.); p.xy += position.xy; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `varying vec2 vUv; uniform vec3 tint; void main(){ float r = length(vUv - .5) * 2.; gl_FragColor = vec4(tint * (exp(-r * 12.) * 4. + exp(-r * 4.) * .3) * smoothstep(1., .5, r), 1.); }`,
  });
  const tail = spark.clone();
  tail.uniforms.tint.value.set('#ff9a2a');
  const movers = [1, -1].map((way) => {
    const g = new THREE.Group();
    const at = [way > 0 ? -1.6 : 1.6, 0];
    for (const [geo, m] of parts.car) {
      const mesh = new THREE.Mesh(geo, m);
      about(mesh, c0, [0, 0], way > 0 ? 0 : Math.PI);
      g.add(mesh);
    }
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(5, 11), beam);
    pool.position.set(0, way * 7, 0.03);
    pool.rotation.z = way > 0 ? 0 : Math.PI;
    g.add(pool);
    for (const s of [-0.5, 0.5]) {
      const h = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), spark);
      h.position.set(s, way * 1.55, 0.5);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), tail);
      b.position.set(s, way * -1.55, 0.5);
      g.add(h, b);
    }
    town.add(g);
    return { g, way, x: at[0] };
  });

  const E = route([
    [-0.5, cx - 1.1, -0.5, 1.0],
    [-0.34, cx - 2.2, -2.2, 1.5],
    [-0.1, 6.6, -9.5, 11.2],
    [0.1, 5.4, -7, 12.0],
    [0.28, 2.2, 22, 7],
    [0.42, 0.3, 56, 2.6],
    [0.5, 0, 66, 1.9],
  ]);
  const T = route([
    [-0.5, cx, cy, 0.9],
    [-0.34, cx - 0.6, cy + 1.5, 0.7],
    [-0.1, 0.4, 22, 0.5],
    [0.1, 0.3, 26, 0.5],
    [0.28, 0.5, 48, 1],
    [0.42, 0, 72, 1.8],
    [0.5, 0, 80, 1.9],
  ]);
  const flipUp = (v) => v.set(v.x, v.z, -v.y);
  let head = 0;
  return {
    group,
    free: 0.5,
    camera(k, eye, look) {
      flipUp(E(k, eye));
      flipUp(T(k, look));
    },
    keep: (e) => (e.y = Math.max(e.y, 0.4)),
    fov: () => 46,
    focus: (k, d) => lerp(d * 1.2, d, smooth(0.1, 0.4, k)),
    aside: (k) => 1 - smooth(0.2, 0.42, Math.abs(k)),
    look(k, { scene, set }) {
      scene.background.set('#26406e');
      scene.fog.near = 60;
      scene.fog.far = 330;
      scene.environmentIntensity = 0.25;
      set.bloom.value = 0.34;
      set.dof.value = 0.45;
      set.exposure.value = 1.5;
      set.vignette.value = 0.5;
      set.shadows.value.set(0.9, 1, 1.12);
      set.lights.value.set(1.04, 1, 0.94);
    },
    update(k, { t, dt }) {
      town.updateMatrixWorld();
      rig.time.value = t;
      thread.uniforms.time.value = t * 0.5;
      thread.uniforms.power.value = lerp(0.16, 1, smooth(-0.44, -0.16, k));
      // your message goes ahead of you and waits at the crossing for the words to be read
      const want =
        k < -0.42
          ? 0
          : k < 0
            ? lerp(0.02, 0.34, smooth(-0.42, 0, k))
            : lerp(0.34, 1.02, smooth(0.1, 0.44, k));
      head = Math.abs(want - head) > 0.4 ? want : head + (want - head) * (1 - Math.exp(-dt * 5));
      thread.uniforms.head.value = head + Math.sin(t * 1.1) * 0.006;
      halo.material.uniforms.scale.value = innerHeight;
      movers.forEach((m, i) => {
        const span = 118;
        const y = ((t * (5.2 + i) + i * 47) % span) - 22;
        m.g.position.set(m.x, m.way > 0 ? y : 74 - y, 0);
        m.g.visible = m.way > 0 ? y < 62 : 74 - y < 62;
      });
    },
  };
}
