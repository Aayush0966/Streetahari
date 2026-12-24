// 3. The operating system: a turning well of busy programs, with the layout table as a dial at the bottom.
import {
  THREE,
  random,
  canvas,
  canvasTexture,
  textPlane,
  dispose,
  smooth,
  lerp,
  FONT,
} from '../util.js';
import { KEYS, drawChar } from '../letter.js';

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
const BLUES = ['#0b22c9', '#1436e8', '#0a1c9e', '#2a55ff', '#0d2ad6', '#5b80ff'];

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
    const r = [r0, r1];
    const p = (rad, a, z) => [Math.cos(a) * rad, Math.sin(a) * rad, z];
    if (faces.includes('t')) quad((a, e) => p(r[e], a, z1), c, uv);
    if (faces.includes('i')) quad((a, e) => p(r0, a, e ? z1 : z0), dark, false);
    if (faces.includes('o')) quad((a, e) => p(r1, a, e ? z1 : z0), dark, false);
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
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    if (map)
      m.onBeforeCompile = (s) => {
        s.uniforms.ink = { value: map };
        s.vertexShader = `varying vec2 vInk;\n${s.vertexShader}`.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvInk = uv;',
        );
        s.fragmentShader = `uniform sampler2D ink; varying vec2 vInk;\n${s.fragmentShader}`.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
            if (vInk.x >= 0.) {
              vec4 k = texture2D(ink, vInk);
              float lum = dot(diffuseColor.rgb, vec3(.3, .6, .1));
              diffuseColor.rgb = mix(diffuseColor.rgb, lum > .6 ? vec3(.01, .05, .7) : vec3(1.), k.a);
            }`,
        );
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
    rings.push({ m, v: (rnd() < 0.5 ? -1 : 1) * (0.03 + rnd() * 0.13) });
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
    base.add(R0, R1, a - w, a + w, -0.5, 0, i % 2 ? '#1230dd' : '#1a3cf2', uvAt(i));
  });
  dial.add(base.mesh(dialTex));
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
    new THREE.MeshBasicMaterial({ color: '#ffffff' }),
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
      s.add(R0 - 0.06, R1 + 0.1, a - w, a + w, -0.5, 0.12, '#ffffff', uvAt(i));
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
    update({ local, dt }) {
      for (const r of rings) r.m.rotation.z += r.v * dt;
      // far away the dial spins freely; as we arrive it lands on the letter
      const near = smooth(-0.45, -0.12, local);
      if (near < 1) {
        speed = 2.4 * (1 - near) + 0.5;
        angle += speed * dt;
      }
      let diff = (goal - angle) % (Math.PI * 2);
      if (diff < -Math.PI) diff += Math.PI * 2;
      if (diff > Math.PI) diff -= Math.PI * 2;
      angle += diff * near * (1 - Math.exp(-dt * 7));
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
