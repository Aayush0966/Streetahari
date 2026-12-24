// What happens at a boundary: the surface breaks as we go through it. Everything is a function of
// depth, not of time, so the pieces fly back together when you rise.
import { THREE, random, clamp } from './util.js';
import { SKIN } from './scale.js';

export function createBurst({
  count,
  reach,
  size,
  thick = 0.12,
  material,
  seed = 1,
  spin = 9,
  fall = 1.4,
  start = 0.46,
  colours = null,
  shape = 'shard',
}) {
  const rnd = random(seed);
  let geo;
  if (shape === 'shard') {
    const s = new THREE.Shape();
    s.moveTo(-0.5, -0.32).lineTo(0.42, -0.44).lineTo(0.55, 0.12).lineTo(-0.12, 0.5).closePath();
    geo = new THREE.ExtrudeGeometry(s, {
      depth: thick,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.03,
      bevelSegments: 1,
    });
  } else if (shape === 'cube') geo = new THREE.BoxGeometry(1, 1, 1);
  else geo = new THREE.IcosahedronGeometry(0.5, 1);
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  if (colours)
    for (let i = 0; i < count; i++)
      mesh.setColorAt(i, new THREE.Color(colours[Math.floor(rnd() * colours.length)]));
  const bits = Array.from({ length: count }, () => {
    const a = rnd() * Math.PI * 2;
    const r = (0.03 + 0.97 * rnd() ** 1.35) * reach; // densest where we go through
    return {
      x: Math.cos(a) * r,
      y: Math.sin(a) * r,
      r: r / reach,
      s: size * (0.2 + rnd() ** 2 * 1.1) * (0.3 + (0.9 * r) / reach),
      out: 0.25 + rnd() * 1.1,
      down: (rnd() - 0.25) * fall,
      ax: rnd() - 0.5,
      ay: rnd() - 0.5,
      az: rnd() - 0.5,
      w: (rnd() - 0.5) * spin,
      wait: rnd() * 0.05,
    };
  });
  const o = new THREE.Object3D();
  const axis = new THREE.Vector3();
  return {
    mesh,
    update(local) {
      const k = (local - start) / 0.42;
      mesh.visible = k > 0 && k < 1.1;
      const fade = clamp((1.1 - k) * 5);
      if (!mesh.visible) return;
      bits.forEach((b, i) => {
        // pieces near the middle go first
        const t = clamp(k - b.r * 0.16 - b.wait, 0, 2);
        const e = 1 - Math.exp(-t * 2.6);
        o.position.set(
          b.x + b.x * b.out * e * 1.6,
          b.y + b.y * b.out * e * 1.6,
          SKIN + 0.01 - b.down * e * 0.7,
        );
        o.quaternion.setFromAxisAngle(axis.set(b.ax, b.ay, b.az).normalize(), b.w * e);
        o.scale.setScalar(t > 0 ? b.s * Math.min(1, t * 14) * fade : 0);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Motes that hang in the air at every size and turn into streaks when we fall. */
export function createDust() {
  const N = 420;
  const rnd = random(31);
  const pos = new Float32Array(N * 6);
  const seed = new Float32Array(N * 8);
  for (let i = 0; i < N; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 0.12 + rnd() * 0.9;
    const s = [Math.cos(a) * r, Math.sin(a) * r, rnd(), rnd()];
    seed.set([...s, ...s], i * 8);
    pos[i * 6 + 5] = 1; // second vertex is the tail
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const uniforms = {
    depth: { value: 0 },
    streak: { value: 0 },
    tint: { value: new THREE.Color() },
    time: { value: 0 },
  };
  const mesh = new THREE.LineSegments(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
      attribute vec4 seed; uniform float depth, streak, time; varying float vA;
      void main(){
        // each mote lives at its own size; 3.4 = ln(30), one stage
        float k = fract(seed.z + depth) - position.z * streak;
        float s = exp((k - .5) * 3.4) * 2.6;
        vec3 p = vec3(seed.xy * s, 2. + seed.w * 5. * s * .4);
        p.xy += .06 * vec2(sin(time * .4 + seed.w * 40.), cos(time * .33 + seed.z * 40.));
        vA = smoothstep(0., .25, k) * smoothstep(1., .8, k) * (1. - position.z) * (.25 + .75 * seed.w);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
      fragmentShader: `uniform vec3 tint; varying float vA; void main(){ gl_FragColor = vec4(tint * vA, 1.); }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return {
    mesh,
    update(u, speed, time, tint, power) {
      uniforms.depth.value = u;
      uniforms.streak.value = 0.004 + clamp(Math.abs(speed)) * 0.075;
      uniforms.time.value = time;
      uniforms.tint.value.copy(tint).multiplyScalar(power);
      mesh.visible = power > 0.001;
    },
  };
}
