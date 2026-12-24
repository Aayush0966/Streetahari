// 3. The operating system: a turning well of busy programs, with the layout table as a dial at the bottom.
import {
  THREE,
  random,
  clamp,
  canvas,
  canvasTexture,
  textPlane,
  dispose,
  smooth,
  lerp,
  FONT,
} from '../util.js';
import { KEYS, drawChar } from '../letter.js';
import { createBurst } from '../burst.js';

const JOBS = [
  'clock',
  'wifi',
  'battery',
  'file system',
  'window manager',
  'audio mixer',
  'memory',
  'keyboard driver',
  'browser',
  'bluetooth',
  'software update',
  'display',
  'mouse',
  'network',
  'search index',
  'photos',
  'music',
  'mail',
  'backup',
  'camera',
  'graphics',
  'fonts',
  'printer',
  'login',
  'scheduler',
  'clipboard',
  'encryption',
  'timers',
  'temperature',
  'fan control',
  'messages',
  'calendar',
];
const BLUES = ['#0c2f8f', '#123fae', '#0a2470', '#1c55c4', '#0e3699', '#d6a13c'];

/** Collects curved blocks into one mesh with per-vertex colour, plus UVs for lettering on top. */
class Sectors {
  pos = [];
  col = [];
  uv = [];
  idx = [];
  add(r0, r1, a0, a1, z0, z1, color, uv = null, faces = 'tio') {
    const n = Math.max(2, Math.ceil((a1 - a0) / 0.05));
    const quad = (f, c, withUv) => {
      const b = this.pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const a = lerp(a0, a1, k);
        for (let e = 0; e < 2; e++) {
          this.pos.push(...f(a, e));
          this.col.push(c.r, c.g, c.b);
          // lettering reads clockwise, tops pointing outwards
          if (withUv) this.uv.push(lerp(uv[2], uv[0], k), lerp(uv[1], uv[3], e));
          else this.uv.push(-1, -1);
        }
        if (i < n) {
          const v = b + i * 2;
          this.idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
        }
      }
    };
    const c = new THREE.Color(color);
    const dark = c.clone().multiplyScalar(0.55);
    const p = (rad, a, z) => [Math.cos(a) * rad, Math.sin(a) * rad, z];
    // a worn, rounded edge is what catches the light
    const b = Math.min((r1 - r0) * 0.12, 0.05 + (z1 - z0) * 0.02);
    const rim = c.clone().lerp(new THREE.Color('#ffffff'), 0.18);
    const at = [r0 + b, r1 - b];
    if (faces.includes('t')) quad((a, e) => p(at[e], a, z1), c, uv);
    quad((a, e) => (e ? p(r0 + b, a, z1) : p(r0, a, z1 - b)), rim, false);
    quad((a, e) => (e ? p(r1, a, z1 - b) : p(r1 - b, a, z1)), rim, false);
    if (faces.includes('i')) quad((a, e) => p(r0, a, e ? z1 - b : z0), dark, false);
    if (faces.includes('o')) quad((a, e) => p(r1, a, e ? z0 : z1 - b), dark, false);
    for (const a of [a0, a1]) {
      const b = this.pos.length / 3;
      for (const q of [p(r0, a, z0), p(r1, a, z0), p(r0, a, z1), p(r1, a, z1)]) {
        this.pos.push(...q);
        this.col.push(dark.r, dark.g, dark.b);
        this.uv.push(-1, -1);
      }
      this.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  mesh(map) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.3,
      metalness: 0.45,
      envMapIntensity: 1.1,
    });
    if (map)
      m.onBeforeCompile = (s) => {
        s.uniforms.ink = { value: map };
        s.vertexShader = `varying vec2 vInk;\n${s.vertexShader}`.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvInk = uv;',
        );
        s.fragmentShader = `uniform sampler2D ink; varying vec2 vInk;\n${s.fragmentShader}`
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            if (vInk.x >= 0.) {
              vec4 k = texture2D(ink, vInk);
              float lum = dot(diffuseColor.rgb, vec3(.3, .6, .1));
              diffuseColor.rgb = mix(diffuseColor.rgb, lum > .3 ? vec3(.01, .04, .2) : vec3(1.), k.a);
              inkGlow = lum > .3 ? 0. : k.a;
            }`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(.42, .5, .62) * inkGlow;',
          )
          .replace('void main() {', 'float inkGlow = 0.;\nvoid main() {');
      };
    return new THREE.Mesh(g, m);
  }
}

export function createSystem() {
  const group = new THREE.Group();
  const rnd = random(11);

  const ROW = 64;
  const nameTex = canvasTexture(
    canvas(512, ROW * JOBS.length, (g) => {
      g.font = `600 40px ${FONT}`;
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      JOBS.forEach((j, i) => g.fillText(j, 256, i * ROW + 45));
    }),
  );
  const rings = [];
  const COUNT = 15;
  for (let i = 0; i < COUNT; i++) {
    const z = 15 * (1.9 / 15) ** (i / (COUNT - 1));
    const zAbove = 15 * (1.9 / 15) ** ((i - 1) / (COUNT - 1));
    const r0 = 2.75 + 0.52 * z;
    const rT = r0 + 0.52 * (zAbove - z); // lettering stops where the ring above begins
    const r1 = rT + 0.3 + 0.12 * z;
    const s = new Sectors();
    let a = 0;
    while (a < Math.PI * 2 - 0.12) {
      const named = rnd() < 0.42;
      const len = Math.min(named ? 0.62 : 0.06 + rnd() * 0.34, Math.PI * 2 - a);
      const j = Math.floor(rnd() * JOBS.length);
      const uv =
        named && len > 0.5 ? [0.08, 1 - (j + 1) / JOBS.length, 0.92, 1 - j / JOBS.length] : null;
      const lift = rnd() * 0.05 * z;
      const mine = JOBS[j] === 'browser' && uv;
      if (rnd() > 0.1 || uv) {
        const tone = mine ? '#ffffff' : BLUES[Math.floor(rnd() * (uv ? 5 : 6))];
        const inner = r0 + rnd() * 0.08;
        const a1 = a + len - 0.022;
        const low = z - 0.35 - 0.08 * z;
        s.add(inner, rT, a, a1, low, z + lift, tone, uv);
        s.add(rT, r1, a, a1, low, z + lift, tone);
      }
      a += len;
    }
    const m = s.mesh(nameTex);
    m.rotation.z = rnd() * 6;
    group.add(m);
    m.castShadow = m.receiveShadow = true;
    rings.push({ m, v: (rnd() < 0.5 ? -1 : 1) * (0.03 + rnd() * 0.13), kick: 0 });
  }

  // the dial: every key the layout table knows
  const CELL = 128;
  const all = [...KEYS.map((k) => k.code), 'Space'];
  const dialCv = canvas(CELL * 8, CELL * 8);
  const dialTex = canvasTexture(dialCv);
  const dial = new THREE.Group();
  dial.position.z = 1.35;
  group.add(dial);
  const R0 = 1.72;
  const R1 = 2.36;
  const stepA = (Math.PI * 2) / all.length;
  const uvAt = (i) => {
    const x = (i % 8) / 8;
    const y = 1 - Math.floor(i / 8) / 8;
    return [x, y - 1 / 8, x + 1 / 8, y];
  };
  const base = new Sectors();
  all.forEach((_, i) => {
    const a = Math.PI / 2 - i * stepA;
    const w = stepA * 0.46;
    base.add(R0, R1, a - w, a + w, -0.5, 0, i % 2 ? '#123fae' : '#1a4fc0', uvAt(i));
  });
  dial.add(base.mesh(dialTex));
  // the plate in the middle, engraved like a watch, which gives way under us
  const plateMat = new THREE.MeshStandardMaterial({
    color: '#0b2a6e',
    roughness: 0.34,
    metalness: 0.75,
    envMapIntensity: 1.2,
  });
  const inlay = { value: 0 }; // the gold stays out of the way while the number is being read
  plateMat.onBeforeCompile = (s) => {
    s.uniforms.gold = inlay;
    s.vertexShader = `varying vec2 vQ;\n${s.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvQ = position.xy;',
    );
    s.fragmentShader = `uniform float gold; varying vec2 vQ;\n${s.fragmentShader}`.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      // gold inlay whose rings repeat at every size, so there is always detail to fall towards
      float lr = log(max(length(vQ), 1e-4)) * 1.9, fr = fract(lr);
      float an = atan(vQ.y, vQ.x) / 6.28318 * (mod(floor(lr), 2.) < .5 ? 60. : 24.);
      float aw = fwidth(lr) * 1.2;
      float ln = smoothstep(.03 + aw, .03, min(fr, 1. - fr));
      float tk = smoothstep(.16, .1, abs(fract(an) - .5)) * step(.55, fr) * step(fr, .86);
      float inlay = max(ln, tk) * gold;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.92, .52, .15), inlay);
      totalEmissiveRadiance += vec3(.35, .22, .06) * inlay;
      float gr = length(vQ) * 46.;
      roughnessFactor += .16 * sin(gr * 6.2831) * (1. - smoothstep(.2, .7, fwidth(gr)));`,
    );
  };
  const plate = new THREE.Mesh(new THREE.CircleGeometry(1.75, 96), plateMat);
  plate.position.z = 1.0;
  plate.receiveShadow = true;
  group.add(plate);
  const burst = createBurst({
    count: 340,
    reach: 0.75,
    size: 0.13,
    thick: 0.16,
    seed: 8,
    fall: 1.7,
    material: new THREE.MeshStandardMaterial({ color: '#d6a13c', roughness: 0.25, metalness: 1 }),
  });
  group.add(burst.mesh);
  let spin = 0; // what a flick of the hand adds
  let held = null;
  let ratchet = 0;
  let chosen = null;
  let centre = null;
  let angle = 0;
  let goal = 0;
  let speed = 0;

  // the pointer the chosen key stops under
  const mark = new THREE.Mesh(
    new THREE.ShapeGeometry(
      new THREE.Shape([
        new THREE.Vector2(-0.13, 0),
        new THREE.Vector2(0.13, 0),
        new THREE.Vector2(0, 0.2),
      ]),
    ),
    new THREE.MeshStandardMaterial({ color: '#ffc95a', roughness: 0.25, metalness: 0.9 }),
  );
  mark.position.set(0, 1.43, 1.36);
  group.add(mark);

  return {
    group,
    setLetter(L) {
      const g = dialCv.getContext('2d');
      g.clearRect(0, 0, dialCv.width, dialCv.height);
      g.fillStyle = '#fff';
      all.forEach((code, i) => {
        const k = KEYS.find((q) => q.code === code);
        const ch = code === L.code ? L.char : k ? (L.shifted ? k.upper : k.lower) : ' ';
        const x = ((i % 8) + 0.5) * CELL;
        const y = (Math.floor(i / 8) + 0.5) * CELL;
        g.save();
        g.translate(x, y);
        g.scale(1.9, 1); // cells are taller than wide on the dial
        drawChar(g, ch, 0, 6, CELL * 0.52);
        g.restore();
      });
      dialTex.needsUpdate = true;
      const i = Math.max(0, all.indexOf(L.code));
      if (chosen) dispose(chosen);
      const s = new Sectors();
      const w = stepA * 0.5;
      const a = Math.PI / 2 - i * stepA;
      s.add(R0 - 0.06, R1 + 0.1, a - w, a + w, -0.5, 0.12, '#ffc95a', uvAt(i));
      chosen = s.mesh(dialTex);
      dial.add(chosen);
      goal = i * stepA;
      if (centre) dispose(centre);
      centre = new THREE.Group();
      const n = textPlane(L.hid === null ? '?' : String(L.hid), 1.5, {
        color: '#fff',
        weight: 700,
      });
      n.position.y = 0.1;
      const c = textPlane(L.shifted ? 'key number, plus Shift' : 'key number', 0.24, {
        color: '#fff',
      });
      c.position.y = -0.78;
      centre.add(n, c);
      centre.position.z = 1.36;
      group.add(centre);
    },
    /** Take hold of the dial or any ring and turn it. */
    grab(p) {
      held = { last: Math.atan2(p.y, p.x), r: p.length() };
      return true;
    },
    drag(p, tick) {
      if (!held) return;
      const a = Math.atan2(p.y, p.x);
      let d = a - held.last;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      held.last = a;
      angle += d;
      spin = clamp(d * 40, -9, 9);
      ratchet += d;
      if (Math.abs(ratchet) > stepA) {
        tick(Math.round(angle / stepA));
        ratchet = 0;
      }
    },
    release: () => (held = null),
    update({ local, dt }) {
      spin *= Math.exp(-dt * 1.3);
      rings.forEach((r, i) => (r.m.rotation.z += (r.v + spin * (i % 2 ? -0.22 : 0.3)) * dt));
      plate.visible = local < 0.62;
      inlay.value = smooth(0.14, 0.32, local);
      burst.update(local);
      // far away the dial spins freely; as we arrive it lands on the letter
      const near = smooth(-0.45, -0.12, local);
      if (near < 1) {
        speed = 2.4 * (1 - near) + 0.5;
        angle += speed * dt;
      }
      let diff = (goal - angle) % (Math.PI * 2);
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (!held)
        angle += (spin * dt + diff * near * (1 - Math.exp(-dt * 7))) / (1 + Math.abs(spin) * 0.5);
      dial.rotation.z = angle;
      if (centre) {
        const o = smooth(-0.2, 0, local) * (1 - smooth(0.16, 0.36, local));
        centre.visible = o > 0.01;
        for (const m of centre.children) m.material.opacity = o;
      }
      mark.visible = local < 0.5;
    },
  };
}
