// 6. The byte: one switch per bit, lit for 1 and dark for 0, side by side in a register.
import {
  THREE,
  frameGeometry,
  bevelFrame,
  textPlane,
  dispose,
  lerp,
  smooth,
  random,
  FOG,
  FOG_GLSL,
} from '../util.js';
import { SKIN } from '../scale.js';
import { createBurst } from '../burst.js';

const STEP = 1.2;
const W = 0.44;
const H = 0.9;
const DEEP = 0.8;

const VERT = `varying vec3 vP; varying float vZ; void main(){ vP = position; vec4 m = modelViewMatrix * vec4(position, 1.); vZ = -m.z; gl_Position = projectionMatrix * m; }`;
const GLOW = `
varying vec3 vP; varying float vZ; uniform float on, alpha, near, dim; ${FOG_GLSL}
void main(){
  float k = clamp(-vP.z / ${DEEP.toFixed(2)}, 0., 1.);
  vec3 off = mix(vec3(.05, .06, .09), vec3(.004, .005, .01), sqrt(k));
  vec3 lit = mix(vec3(.10, .22, .95), vec3(1.05, 1.25, 1.7), k * k);
  vec3 c = mix(off, lit, on);
  if (k > .995) {
    // the lamp itself: a soft element behind ribbed glass
    vec2 q = vP.xy / vec2(${W.toFixed(2)}, ${H.toFixed(2)});
    float rib = .86 + .14 * cos(vP.y * 60.);
    c = mix(off * 1.4, lit * (.55 + 1.1 * exp(-dot(q, q) * 1.5)) * rib, on);
  }
  c *= dim;
  c += vec3(.05, .16, .5) * near * (.3 + k);
  gl_FragColor = vec4(fogged(c, vZ), alpha);
}`;

export function createByte() {
  const group = new THREE.Group();
  const row = new THREE.Group();
  group.add(row);
  const metal = new THREE.MeshStandardMaterial({
    color: '#39434d',
    roughness: 0.3,
    metalness: 0.9,
  });
  const frameGeo = bevelFrame(STEP / 2, H + 0.2, W, H, 0.12, DEEP + 0.4, 0.05, true);
  const burst = createBurst({
    count: 340,
    reach: 0.6,
    size: 0.016,
    shape: 'ball',
    seed: 19,
    material: (() => {
      const m = new THREE.MeshBasicMaterial();
      m.color.setRGB(1, 1.7, 3.2);
      return m;
    })(),
  });
  group.add(burst.mesh);
  let aim = -1;
  const dim = { value: 1 }; // the lamp would blind us as we pass through it
  const wellGeo = new THREE.BoxGeometry(W * 2 - 0.02, H * 2 - 0.02, DEEP).translate(
    0,
    0,
    -DEEP / 2,
  );
  wellGeo.setIndex([...wellGeo.index.array.slice(0, 24)]);
  const floorGeo = new THREE.PlaneGeometry(W * 2, H * 2).translate(0, 0, -DEEP);

  // the rest of the register file: other numbers, busy with other work
  const rnd = random(77);
  const others = new THREE.Group();
  const lampGeo = new THREE.PlaneGeometry(W * 2, H * 2);
  const slab = new THREE.Mesh(new THREE.BufferGeometry(), metal);
  slab.position.z = SKIN - 0.03;
  const cells = [];
  for (let y = -5; y <= 5; y++) for (let x = -16; x < 24; x++) if (y !== 0) cells.push([x, y]);
  const lamps = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial(), cells.length);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  const state = cells.map(([x, y], i) => {
    o.position.set((x - 3.5) * STEP, y * 3.9 + (y > 0 ? 1 : -0.7), SKIN - 0.02);
    o.updateMatrix();
    lamps.setMatrixAt(i, o.matrix);
    return { on: rnd() < 0.45, next: rnd() * 6 };
  });
  const paint = (i) => {
    const v = state[i].on ? 1 : 0;
    lamps.setColorAt(i, c.setRGB(0.012 + v * 0.16, 0.015 + v * 0.24, 0.022 + v * 0.62));
  };
  state.forEach((_, i) => paint(i));
  others.add(lamps);
  row.add(others, slab);

  let bits = [];
  let offset = 0;
  let count = 8;

  return {
    group,
    setLetter(L) {
      const same = bits.length === L.bits.length;
      if (!same) {
        for (const b of bits) dispose(b.g);
        bits = L.bits.map((_, i) => {
          const g = new THREE.Group();
          const n = L.bits.length;
          g.position.set((i - (n - 1) / 2) * STEP, 0, SKIN);
          const frame = new THREE.Mesh(frameGeo.clone(), metal);
          const uniforms = { on: { value: 0 }, near: { value: 0 }, dim, ...FOG };
          const alpha = { value: 1 };
          const glow = (own, transparent) =>
            new THREE.ShaderMaterial({
              uniforms: { ...uniforms, alpha: own },
              transparent,
              vertexShader: VERT,
              fragmentShader: GLOW,
              side: THREE.DoubleSide,
            });
          const well = new THREE.Mesh(wellGeo.clone(), glow({ value: 1 }, false));
          const floor = new THREE.Mesh(floorGeo.clone(), glow(alpha, true));
          frame.castShadow = frame.receiveShadow = true;
          g.add(frame, well, floor);
          const digit = [0, 1].map((d) => {
            const m = textPlane(String(d), 1.25, { color: '#fff', weight: 700 });
            m.position.set(0, H + 0.85, 0.02);
            g.add(m);
            return m;
          });
          const place = textPlane(String(2 ** (n - 1 - i)), n > 8 ? 0.36 : 0.46, { color: '#fff' });
          place.position.set(0, -H - 0.55, 0.02);
          g.add(place);
          row.add(g);
          return { g, uniforms, alpha, digit, place, floor, v: 0, want: 0, no: 0 };
        });
        count = L.bits.length;
        slab.geometry.dispose();
        slab.geometry = frameGeometry(70, 70, (count * STEP) / 2, H + 0.18, 0.3);
      }
      bits.forEach((b, i) => (b.want = L.bits[i]));
      offset = bits[bits.length - 6].g.position.x;
    },
    /** Which bit is under p, counted from the left, or -1. */
    bitAt(p) {
      const x = (p.x - row.position.x) / row.scale.x;
      if (Math.abs(p.y / row.scale.x) > H + 0.35) return -1;
      const i = Math.round(x / STEP + (count - 1) / 2);
      return i >= 0 && i < count ? i : -1;
    },
    hover(p) {
      aim = this.bitAt(p);
    },
    refuse: (i) => (bits[i].no = 1),
    update({ local, dt, t, span, pointing }) {
      burst.update(local);
      dim.value = 1 - 0.78 * smooth(0.18, 0.5, local);
      // first the whole number fits the screen, then we close in on the 32
      const go = smooth(0.05, 0.45, local);
      const size = lerp(Math.min(1, (span * 0.8) / (count * STEP)), 1, go);
      row.scale.setScalar(size);
      row.position.x = lerp(0, -offset, go);
      row.position.z = SKIN * (1 - size);
      const fade = 1 - smooth(0.3, 0.5, local);
      bits.forEach((b, i) => {
        b.v += (b.want - b.v) * (1 - Math.exp(-dt * 9));
        b.no *= Math.exp(-dt * 5);
        b.uniforms.on.value = b.v + b.no * Math.sin(t * 50) * 0.5;
        const lean = i === aim && pointing ? 1 : 0;
        b.uniforms.near.value += (lean - b.uniforms.near.value) * (1 - Math.exp(-dt * 10));
        b.g.position.z = SKIN + b.uniforms.near.value * 0.1;
        const s = b.want ? b.v : 1 - b.v;
        b.digit[0].visible = !b.want;
        b.digit[1].visible = !!b.want;
        const m = b.digit[b.want];
        m.material.color.setScalar(b.want ? 1.05 : 0.34);
        m.material.opacity = fade;
        m.scale.setScalar(0.8 + 0.2 * s);
        b.place.material.color.setScalar(b.want ? 1 : 0.3);
        b.place.material.opacity = fade;
        // the floor of the bit we fall through opens
        b.alpha.value = i === bits.length - 6 ? 1 - smooth(0.48, 0.62, local) : 1;
        b.floor.visible = b.alpha.value > 0;
      });
      for (let k = 0; k < 4; k++) {
        const i = Math.floor(((t * 53 + k * 97) % 1000) * 0.4) % state.length;
        if (t > state[i].next) {
          state[i].on = !state[i].on;
          state[i].next = t + 1 + (i % 7);
          paint(i);
          lamps.instanceColor.needsUpdate = true;
        }
      }
    },
  };
}
