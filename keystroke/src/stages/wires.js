// 5. The wiring: layer under layer of copper, each finer than the last, with the signal running through it.
import { THREE, random } from '../util.js';
import { createBurst } from '../burst.js';

const LAYERS = 17;
const TOP = 26;
const BOTTOM = 0.7;
const SHAFT = 0.4; // half the width of the open shaft, relative to height

export function createWires() {
  const group = new THREE.Group();
  const rnd = random(3);
  const mat = new THREE.MeshStandardMaterial({ color: '#ffc49a', roughness: 0.3, metalness: 1 });
  const uniforms = {
    time: { value: 0 },
    surge: { value: 0 },
    tap: { value: 0 },
    tapAt: { value: new THREE.Vector2() },
  };
  let tap = 0;
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader =
      `attribute vec3 seed; varying vec3 vSeed; varying float vLen; varying vec3 vAt;\n${s.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvSeed = seed; vLen = position.x; vAt = (instanceMatrix * vec4(position, 1.)).xyz;',
      );
    s.fragmentShader =
      `uniform float time, surge, tap; uniform vec2 tapAt; varying vec3 vSeed; varying float vLen; varying vec3 vAt;\n${s.fragmentShader}`.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float ph = fract(vLen * 1. - time * vSeed.y + vSeed.x);
        float bit = smoothstep(.93, .985, ph) * smoothstep(1., .992, ph) * vSeed.z;
        totalEmissiveRadiance += vec3(3.4, 3.1, 3.6) * bit * (1. + surge * 2.);
        // a tap runs down the layers as a ring of current
        float ring = length(vAt.xy / max(vAt.z, .4) - tapAt) + abs(log(max(vAt.z, .4))) * .22 - tap;
        totalEmissiveRadiance += vec3(.3, .75, 1.25) * exp(-ring * ring * 60.) * step(.001, tap);
        totalEmissiveRadiance += vec3(.9, .28, .08) * smoothstep(.55, .985, ph) * step(ph, .985) * .35 * vSeed.z;`,
      );
  };

  const list = [];
  const vias = [];
  for (let l = 0; l < LAYERS; l++) {
    const z = TOP * (BOTTOM / TOP) ** (l / (LAYERS - 1));
    const pitch = z * 0.4;
    const w = z * 0.17;
    const h = z * 0.12;
    const across = l % 2 === 0;
    const n = 15;
    for (let i = -n; i < n; i++) {
      const c = (i + 0.5) * pitch;
      // wires are cut into runs with gaps, never one endless bar
      let a = -z * 7;
      while (a < z * 7) {
        const len = z * (1.5 + rnd() * 7);
        const lit = rnd() < 0.4 ? 1 : 0;
        // leave an open shaft down the middle for us to fall through
        for (const [p, q] of Math.abs(c) < z * SHAFT
          ? [
              [a, Math.min(a + len, -z * SHAFT)],
              [Math.max(a, z * SHAFT), a + len],
            ]
          : [[a, a + len]]) {
          if (q - p < z * 0.2) continue;
          const m = (p + q) / 2;
          list.push({ x: across ? m : c, y: across ? c : m, z, len: q - p, w, h, across, lit });
        }
        a += len + z * 0.14;
      }
      if (l < LAYERS - 1 && Math.abs(i) < 8) {
        const zn = TOP * (BOTTOM / TOP) ** ((l + 1) / (LAYERS - 1));
        const pn = zn * 0.4;
        for (let j = 0; j < 3; j++) {
          const k = (Math.floor(rnd() * 16) - 8 + 0.5) * pn;
          if (Math.max(Math.abs(k), Math.abs(c)) < z * (SHAFT + 0.05)) continue;
          vias.push({
            x: across ? k : c,
            y: across ? c : k,
            z: (z + zn) / 2,
            d: z - zn,
            w: pn * 0.3,
          });
        }
      }
    }
  }
  const box = new THREE.BoxGeometry(1, 1, 1);
  const mesh = new THREE.InstancedMesh(box, mat, list.length + vias.length);
  const seed = new Float32Array((list.length + vias.length) * 3);
  const o = new THREE.Object3D();
  list.forEach((q, i) => {
    o.position.set(q.x, q.y, q.z);
    o.rotation.set(0, 0, q.across ? 0 : Math.PI / 2);
    o.scale.set(q.len, q.w, q.h);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    seed.set([rnd(), (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.45), q.lit], i * 3);
  });
  vias.forEach((q, j) => {
    const i = list.length + j;
    o.position.set(q.x, q.y, q.z);
    o.rotation.set(0, 0, 0);
    o.scale.set(q.w, q.w, q.d);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  mesh.geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3));
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  const sparks = new THREE.MeshBasicMaterial();
  sparks.color.setRGB(3.4, 2, 0.8);
  const burst = createBurst({
    count: 408,
    reach: 0.6,
    size: 0.013,
    shape: 'ball',
    fall: 2,
    seed: 14,
    material: sparks,
  });
  group.add(burst.mesh);

  return {
    group,
    setLetter() {},
    grab(p) {
      uniforms.tapAt.value.copy(p);
      tap = 0.001;
      return false;
    },
    update({ t, dt, pulse, local }) {
      burst.update(local);
      if (tap) tap = tap > 3.4 ? 0 : tap + dt * 2;
      uniforms.tap.value = tap;
      mesh.visible = local > -0.58; // before this it would show around the edge of the die
      uniforms.time.value = t;
      uniforms.surge.value = pulse > 0 ? 1 - pulse : 0;
    },
  };
}
