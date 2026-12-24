// 4. The processor: a bare die on its green board.
import { THREE, random, canvas, canvasTexture, smooth, FOG, FOG_GLSL } from '../util.js';
import { SKIN } from '../scale.js';
import { createBurst } from '../burst.js';

const HALF = 3.6;

function floorplan() {
  const N = 1024;
  const rnd = random(5);
  return canvas(N, N, (g) => {
    g.fillStyle = 'rgb(0,0,255)';
    g.fillRect(0, 0, N, N);
    const put = (x, y, w, h, type, gap) => {
      g.fillStyle = `rgb(${Math.floor(rnd() * 255)},${type},0)`;
      g.fillRect(x + gap, y + gap, w - gap * 2, h - gap * 2);
    };
    const split = (x, y, w, h, depth, type) => {
      if (depth <= 0 || Math.min(w, h) < 26 || (depth < 3 && rnd() < 0.18)) {
        put(x, y, w, h, type ?? (rnd() < 0.45 ? 128 : 0), Math.min(w, h) > 90 ? 3 : 2);
        return;
      }
      const k = 0.3 + rnd() * 0.4;
      if (w > h * (0.8 + rnd() * 0.4)) {
        split(x, y, w * k, h, depth - 1, type);
        split(x + w * k, y, w * (1 - k), h, depth - 1, type);
      } else {
        split(x, y, w, h * k, depth - 1, type);
        split(x, y + h * k, w, h * (1 - k), depth - 1, type);
      }
    };
    // ring of input and output pads
    const e = 34;
    for (let i = 0; i < 24; i++) {
      const s = (N - e * 2) / 24;
      put(e + i * s, 4, s, e - 6, 255, 2);
      put(e + i * s, N - e + 2, s, e - 6, 255, 2);
      put(4, e + i * s, e - 6, s, 255, 2);
      put(N - e + 2, e + i * s, e - 6, s, 255, 2);
    }
    // eight cores around a shared block of memory, the way real dies are laid out
    const L = e;
    const W = N - e * 2;
    const cw = W / 4;
    const ch = W * 0.31;
    for (let i = 0; i < 4; i++) {
      const seed = rnd;
      split(L + i * cw, L, cw, ch, 5, undefined, seed);
      split(L + i * cw, N - L - ch, cw, ch, 5);
    }
    const my = L + ch;
    const mh = W - ch * 2;
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 3; j++) put(L + (i * W) / 8, my + (j * mh) / 3, W / 8, mh / 3, 128, 3);
    split(N / 2 - W * 0.14, my, W * 0.28, mh, 6, 0);
  });
}

function boardTexture() {
  const N = 2048;
  const rnd = random(8);
  return canvas(N, N, (g) => {
    g.fillStyle = '#0a4a3b';
    g.fillRect(0, 0, N, N);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < 420; i++) {
      let x = rnd() * N;
      let y = rnd() * N;
      let d = Math.floor(rnd() * 8);
      const lanes = 1 + Math.floor(rnd() * 5);
      const legs = Array.from({ length: 3 }, () => [40 + rnd() * 260, rnd() < 0.5 ? 1 : -1]);
      g.strokeStyle = i % 3 ? '#10604c' : '#083d31';
      g.lineWidth = 3.4;
      for (let l = 0; l < lanes; l++) {
        g.beginPath();
        let px = x + l * 8;
        let py = y + l * 8;
        let dd = d;
        g.moveTo(px, py);
        for (const [len, turn] of legs) {
          px += Math.cos((dd * Math.PI) / 4) * len;
          py += Math.sin((dd * Math.PI) / 4) * len;
          g.lineTo(px, py);
          dd += turn;
        }
        g.stroke();
        g.fillStyle = '#d9c98c';
        g.beginPath();
        g.arc(px, py, 5, 0, 7);
        g.fill();
        g.fillStyle = '#06352a';
        g.beginPath();
        g.arc(px, py, 2.2, 0, 7);
        g.fill();
      }
    }
  });
}

const FRAG = `
varying vec3 vP; varying float vZ;
uniform sampler2D plan; uniform vec3 eye; uniform float open, time, wave, touch, tap; uniform vec2 finger, tapAt;
${FOG_GLSL}
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 spectrum(float t){ return .5 + .5 * cos(6.2831 * (t + vec3(0., .33, .67))); }
float grid(float x, float f, float w){ float a = fwidth(x) * f; float k = abs(fract(x * f) - .5) * 2.; return mix(smoothstep(w - a * 2., w + a * 2., k), 1. - w, smoothstep(.25, .6, a)); }
void main(){
  vec2 p = vP.xy;
  vec2 uv = p / ${(HALF * 2).toFixed(2)} + .5;
  vec3 m = texture2D(plan, uv).rgb;
  float id = m.r, mem = step(.3, m.g) * step(m.g, .8), pad = step(.8, m.g), gap = m.b;
  vec3 v = normalize(eye - vP);
  bool turn = fract(id * 7.31) > .5;
  vec2 q = turn ? p.yx : p;
  float fw = length(fwidth(p));

  // memory: endless tidy rows. logic: cells packed like a city.
  float rows = grid(q.x, 9., .82) * grid(q.y, 5., .9) * mix(1., grid(q.x, 63., .55), .5) * mix(1., grid(q.y, 90., .6), .5);
  float n1 = hash(floor(q * vec2(24., 60.)) + id * 91.), n2 = hash(floor(q * vec2(110., 260.)) + id * 17.);
  float n3 = hash(floor(q * vec2(470., 900.)));
  float city = mix(.5, n1, 1. - smoothstep(.01, .05, fw)) * .55 + mix(.5, n2, 1. - smoothstep(.002, .012, fw)) * .45;
  city = mix(city, city * (.4 + 1.2 * n3), 1. - smoothstep(.0004, .003, fw));
  float tex = mix(city, rows, mem);

  // thin-film colours that slide as you move, like a real die under a lamp
  vec2 g = turn ? vec2(1., .25) : vec2(.25, 1.);
  float ph = dot(v.xy, g) * (1.6 + id) + id * .9 + mem * .15 + tex * .10;
  vec3 col = spectrum(ph);
  col = mix(vec3(dot(col, vec3(.33))), col, .72);
  vec3 h = normalize(v + normalize(vec3(-.35, .55, .8)));
  float gleam = pow(max(h.z, 0.), 26.);
  col = col * (.10 + .55 * tex) + spectrum(ph * 1.7 + .2) * gleam * (.35 + tex * .7);
  col = mix(col, vec3(.95, .82, .5) * (.35 + gleam), pad);
  col = mix(col, vec3(.02, .022, .03) + gleam * .1, gap);

  // signals: tiny lights in the logic, and a wave when a letter arrives
  float r = length(p);
  float blink = step(.985, fract(n1 * 7. + time * .35 * (.3 + n2))) * (1. - mem) * (1. - gap) * (1. - pad);
  col += vec3(1.4, 1.5, 1.8) * blink * (1. - smoothstep(.01, .06, fw));
  col += vec3(.9, 1., 1.3) * exp(-pow((r - wave) * 5., 2.)) * step(.01, wave) * (1. - gap);

  // your pointer is a lamp; a tap sends work across the chip, block by block
  float d = length(p - finger);
  col *= 1. + touch * .9 * exp(-d * d * 1.1);
  col += vec3(.35, .75, 1.2) * touch * exp(-d * d * 5.) * tex * .8 * (1. - gap);
  float work = exp(-pow((length(p - tapAt) + (id - .5) * .7 - tap) * 3., 2.)) * step(.01, tap);
  col += vec3(.9, .62, .26) * work * (.25 + tex) * (1. - gap);

  float cut = open * 2.2 - r * 1.3 + (n1 - .5) * .35 * step(.001, open);
  if (open > 0. && cut > .2) discard;
  col += vec3(1.1, .4, .14) * smoothstep(.02, .2, cut) * step(.001, open) * 1.4;
  gl_FragColor = vec4(fogged(col, vZ), 1.);
}`;

export function createChip() {
  const group = new THREE.Group();
  const finger = new THREE.Vector2();
  const tapAt = new THREE.Vector2();
  let tap = 0;
  const burst = createBurst({
    count: 476,
    reach: 0.7,
    size: 0.12,
    thick: 0.09,
    seed: 12,
    start: 0.42,
    colours: ['#8f7fd6', '#4fb7a8', '#c9a13a', '#b05a9c', '#5a8fd6', '#7d8590', '#a3adb8'],
    material: new THREE.MeshStandardMaterial({
      roughness: 0.22,
      metalness: 0.55,
      envMapIntensity: 1.8,
    }),
  });
  group.add(burst.mesh);
  const plan = new THREE.CanvasTexture(floorplan());
  plan.magFilter = plan.minFilter = THREE.NearestFilter;
  plan.generateMipmaps = false;
  const uniforms = {
    plan: { value: plan },
    eye: { value: new THREE.Vector3() },
    open: { value: 0 },
    time: { value: 0 },
    wave: { value: 0 },
    touch: { value: 0 },
    tap: { value: 0 },
    finger: { value: finger },
    tapAt: { value: tapAt },
    ...FOG,
  };
  const die = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2).translate(0, 0, SKIN),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec3 vP; varying float vZ; void main(){ vP = position; vec4 m = modelViewMatrix * vec4(position, 1.); vZ = -m.z; gl_Position = projectionMatrix * m; }`,
      fragmentShader: FRAG,
    }),
  );
  group.add(die);

  const outer = new THREE.Group();
  group.add(outer);
  const std = (color, roughness, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const box = (w, h, d, x, y, z, m) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = b.receiveShadow = true;
    outer.add(b);
    return b;
  };
  // sides of the die
  const side = std('#1b1d22', 0.35, 0.6);
  for (const s of [-1, 1]) {
    box(0.02, HALF * 2, 0.7, s * HALF, 0, SKIN - 0.352, side);
    box(HALF * 2, 0.02, 0.7, 0, s * HALF, SKIN - 0.352, side);
  }
  // package, epoxy bead, board
  box(12, 12, 0.5, 0, 0, 0.05, std('#0b4a3c', 0.42));
  box(HALF * 2 + 0.5, HALF * 2 + 0.5, 0.12, 0, 0, 0.34, std('#0c0d0f', 0.25));
  const boardMat = std('#ffffff', 0.45);
  const bt = canvasTexture(boardTexture());
  bt.wrapS = bt.wrapT = THREE.RepeatWrapping;
  bt.repeat.set(3, 3);
  boardMat.map = bt;
  const board = new THREE.Mesh(new THREE.CircleGeometry(62, 64), boardMat);
  board.position.z = -0.4;
  board.receiveShadow = true;
  outer.add(board);

  // small parts: capacitors on the package and around it
  const rnd = random(21);
  const spots = [];
  for (let i = 0; i < 14; i++)
    for (const s of [-1, 1]) {
      const k = (i - 6.5) * 0.72;
      spots.push([k, s * 4.9, 0.3, 0], [s * 4.9, k, 0.3, 1]);
    }
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 9.5 + rnd() * 26;
    const x = Math.round(Math.cos(a) * r * 1.6) / 1.6;
    const y = Math.round(Math.sin(a) * r * 1.6) / 1.6;
    if (Math.max(Math.abs(x), Math.abs(y)) > 7 && Math.abs(Math.abs(x) - 11.5) > 1.6)
      spots.push([x, y, -0.4, rnd() < 0.5 ? 0 : 1]);
  }
  const body = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.28, 0.23, 0.21),
    std('#8a6a4c', 0.6),
    spots.length,
  );
  const ends = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.44, 0.25, 0.19),
    std('#e6e6ea', 0.25, 1),
    spots.length,
  );
  const o = new THREE.Object3D();
  spots.forEach(([x, y, z, turn], i) => {
    o.position.set(x, y, z + 0.1);
    o.rotation.z = (turn * Math.PI) / 2;
    o.updateMatrix();
    body.setMatrixAt(i, o.matrix);
    ends.setMatrixAt(i, o.matrix);
  });
  body.castShadow = ends.castShadow = true;
  outer.add(body, ends);
  // a few larger black chips
  const black = std('#111214', 0.5);
  for (let i = 0; i < 4; i++) {
    box(2.2, 3.4, 0.6, 11.5, -7.8 + i * 5.2, -0.1, black);
    box(2.2, 3.4, 0.6, -11.5, -7.8 + i * 5.2, -0.1, black);
  }
  for (const [x, y, w, h] of [
    [-5, 12, 4, 4],
    [2, 13, 5, 2.4],
    [8, 14, 3, 3],
    [-7, -12, 3, 3],
    [1, -13, 6, 4],
    [18, 0, 4, 6],
    [-19, 6, 5, 5],
    [-18, -8, 3, 6],
  ])
    box(w, h, 0.7, x, y, -0.05, black);

  return {
    group,
    setLetter() {},
    hover: (p) => finger.lerp(p, 0.4),
    grab(p) {
      if (Math.max(Math.abs(p.x), Math.abs(p.y)) > HALF) return false;
      tapAt.copy(p);
      tap = 0.001;
      return false; // the drag still turns the camera
    },
    update({ local, t, dt, camera, pulse, pointing }) {
      uniforms.touch.value += (pointing - uniforms.touch.value) * (1 - Math.exp(-dt * 5));
      if (tap) tap = tap > 9 ? 0 : tap + dt * 5;
      uniforms.tap.value = tap;
      burst.update(local);
      uniforms.eye.value.copy(camera.position).divideScalar(group.scale.x);
      uniforms.time.value = t;
      uniforms.open.value = smooth(0.38, 0.72, local);
      uniforms.wave.value = pulse * 7;
      outer.visible = local < 0.66;
      die.visible = local < 0.85;
    },
  };
}
