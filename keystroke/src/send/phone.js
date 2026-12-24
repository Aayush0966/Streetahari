// Where it lands: a table by a window in the other city, lit for the time it is there.
import { THREE, smooth, lerp, clamp, canvas, canvasTexture, FONT } from '../util.js';
import { loadModel, loadData, loadPicture, lightRig, bake, surface } from '../baked.js';
import { route, NOISE } from './kit.js';

export async function createPhone() {
  const [model, info, day, night] = await Promise.all([
    loadModel('phone'),
    loadData('phone'),
    loadPicture('phone-day.webp'),
    loadPicture('phone-night.webp'),
  ]);
  const group = new THREE.Group();
  const table = new THREE.Group();
  table.rotation.x = -Math.PI / 2;
  group.add(table);
  const rig = lightRig();
  rig.roomFrom = { value: new THREE.Matrix4() };
  const lights = [
    { map: day, top: info.tops[0] },
    { map: night, top: info.tops[1] },
  ];
  model.updateMatrixWorld(true);
  const cv = canvas(620, 1360);
  const tex = canvasTexture(cv);
  tex.flipY = false;
  const screen = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const phone = new THREE.Group();
  const [px, py, pz] = info.centre;
  phone.position.set(px, py, pz);
  table.add(phone);
  let globe = null;
  const mats = new Map();
  model.traverse((o) => {
    if (!o.isMesh) return;
    let top = o;
    while (top.parent && top.parent !== model) top = top.parent;
    o.geometry.applyMatrix4(o.matrixWorld);
    const key = o.material.name;
    if (!mats.has(key)) {
      const glassy = /glass/i.test(key) && !/glass-black/.test(key);
      const m = surface(o.material, { envMapIntensity: glassy ? 1.4 : 0.6 });
      if (glassy)
        Object.assign(m, { transparent: true, opacity: 0.22, roughness: 0.03, depthWrite: false });
      if (key === 'globe') {
        m.emissive = new THREE.Color('#ffb865');
        globe = m;
      }
      mats.set(key, bake(m, rig, ...lights, { soft: 0.25 }));
    }
    const mesh = new THREE.Mesh(o.geometry, top.name === 'phone_screen' ? screen : mats.get(key));
    if (top.name.startsWith('phone')) {
      mesh.position.set(-px, -py, -pz);
      phone.add(mesh);
    } else table.add(mesh);
  });

  // the city outside, far out of focus
  const [x0, x1, z0, z1] = info.window;
  const city = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 3),
    new THREE.ShaderMaterial({
      uniforms: { night: rig.night, time: rig.time, seed: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 vUv; uniform float night, time, seed; ${NOISE}
        // discs of light, as a lens draws far lamps
        vec3 discs(vec2 p, float size, float amount, float n){
          vec2 g = p / size, c = floor(g), f = fract(g); vec3 s = vec3(0.);
          for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
            vec2 o = vec2(float(x), float(y)); float r = h21(c + o + n + seed); if (r > amount) continue;
            vec2 q = vec2(h21(c + o + 11.3 + n), h21(c + o + 27.1 + n)); float d = length(f - o - q);
            float rad = .28 + .14 * h21(c + o + 5.);
            float k = smoothstep(rad, rad - .05, d) * (.65 + .5 * smoothstep(rad - .14, rad, d));
            float w = h21(c + o + 41.); vec3 t = w < .55 ? vec3(1., .66, .3) : w < .78 ? vec3(1., .86, .62) : w < .92 ? vec3(.35, .8, .95) : vec3(.4, .95, .7);
            s += t * k * (.6 + .4 * sin(time * (.4 + w) + w * 40.));
          } return s; }
        void main(){ vec2 p = vec2(vUv.x * 5., vUv.y * 3.);
          float roof = 1.25 + .5 * floor(vnoise(vec2(p.x * 2.1 + seed * 7., 1.)) * 4.) / 4. + .2 * vnoise(vec2(p.x * 7. + seed, 4.));
          float roof2 = 1.0 + .55 * vnoise(vec2(p.x * 1.6 + seed * 3., 9.));
          float b = smoothstep(.09, -.09, p.y - roof), b2 = smoothstep(.13, -.13, p.y - roof2);
          vec3 d = mix(vec3(1.5, 1.42, 1.28), vec3(.55, .8, 1.12), smoothstep(1., 2.8, p.y)) * 1.25;
          d = mix(d, vec3(.62, .68, .72) * (.8 + .3 * vnoise(p * vec2(9., 5.))), b); d = mix(d, vec3(.42, .47, .45) * (.75 + .5 * vnoise(p * vec2(6., 4.))), b2);
          vec3 n = mix(vec3(.13, .13, .22), vec3(.02, .035, .09), smoothstep(1., 2.6, p.y));
          n = mix(n, vec3(.022, .028, .05), b); n = mix(n, vec3(.012, .016, .03), b2);
          n += discs(p, .13, .34, 0.) * b * .55 + discs(p + 3.1, .2, .4, 50.) * b2 * .8;
          gl_FragColor = vec4(mix(d, n, night), 1.); }`,
    }),
  );
  city.rotation.x = Math.PI / 2;
  city.position.set((x0 + x1) / 2, info.wall + 0.9, (z0 + z1) / 2 + 0.1);
  table.add(city);

  // ---------- the screen ----------
  let words = '';
  let name = '';
  let time = '';
  let drawn = '';
  const HEX = '0123456789ABCDEF';
  function wrap(g, text, width) {
    const out = [''];
    for (const w of text.split(' ')) {
      const tryIt = out.at(-1) ? `${out.at(-1)} ${w}` : w;
      if (g.measureText(tryIt).width <= width || !out.at(-1)) out[out.length - 1] = tryIt;
      else out.push(w);
    }
    return out;
  }
  function draw(age) {
    const come = clamp((age - 0.35) / 0.45);
    const open = clamp((age - 1.1) / 1.5);
    const shown = [...words]
      .map((c, i) => {
        if (c === ' ' || open * words.length > i + 1 + Math.sin(i * 7.3) * 2) return c;
        return HEX[Math.floor(Math.abs(Math.sin(i * 12.9 + Math.floor(age * 14) * 7.7)) * 16) % 16];
      })
      .join('');
    const key = `${come.toFixed(2)}${shown}${open === 1}`;
    if (key === drawn) return;
    drawn = key;
    const g = cv.getContext('2d');
    const [w, h] = [cv.width, cv.height];
    const sky = g.createLinearGradient(0, 0, w * 0.4, h);
    sky.addColorStop(0, '#0f3d4a');
    sky.addColorStop(0.55, '#2b7f86');
    sky.addColorStop(1, '#f0b24a');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,.09)';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.arc(w * 0.8, h * 1.02, 240 + i * 170, 0, 7);
      g.fill();
    }
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.font = `600 38px ${FONT}`;
    g.fillText(name, w / 2, 190);
    g.font = `700 ${time.length > 6 ? 112 : 158}px ${FONT}`;
    g.fillText(time, w / 2, 330);
    if (come > 0) {
      const e = 1 - (1 - come) ** 3;
      g.save();
      g.translate(w / 2, 560);
      g.scale(lerp(0.86, 1, e), lerp(0.86, 1, e));
      g.translate(-w / 2, lerp(-70, 0, e));
      g.globalAlpha = e;
      g.font = `600 52px ${FONT}`;
      const lines = wrap(g, shown, w - 170);
      const tall = 150 + lines.length * 64;
      g.fillStyle = '#f7faf9';
      g.beginPath();
      g.roundRect(36, -40, w - 72, tall, 44);
      g.fill();
      g.textAlign = 'left';
      g.fillStyle = '#1f7f8c';
      g.font = `700 32px ${FONT}`;
      g.fillText('New message', 82, 26);
      g.fillStyle = '#0d2126';
      g.font = `600 52px ${FONT}`;
      lines.forEach((l, i) => g.fillText(l, 82, 100 + i * 64));
      g.restore();
    }
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,.92)';
    g.beginPath();
    g.roundRect(w / 2 - 105, h - 42, 210, 10, 5);
    g.fill();
    g.fillStyle = '#050708';
    g.beginPath();
    g.roundRect(w / 2 - 82, 34, 164, 46, 23);
    g.fill();
    tex.needsUpdate = true;
  }

  const E = route([
    [-0.5, -0.16, -0.95, 0.52],
    [-0.12, 0.075, -0.37, 0.168],
    [0.12, 0.045, -0.335, 0.158],
    [0.3, 0.03, -0.32, 0.155],
  ]);
  const T = route([
    [-0.5, 0.03, 0.3, 0.2],
    [-0.12, 0.012, 0.03, 0.1],
    [0.3, 0.008, 0.03, 0.1],
  ]);
  const flipUp = (v) => v.set(v.x, v.z, -v.y);
  const rest = new THREE.Vector3(px, py, pz);
  let age = 0;
  return {
    group,
    free: 0.7,
    setMessage(text, city_, now) {
      words = text;
      name = city_.name;
      time = now;
      age = 0;
      drawn = '';
      city.material.uniforms.seed.value = (city_.name.length * 1.7 + city_.lon) % 13;
      let h = 12;
      try {
        h = +new Intl.DateTimeFormat('en-GB', {
          hour: '2-digit',
          hourCycle: 'h23',
          timeZone: city_.zone,
        }).format(new Date());
      } catch {
        /* keep noon */
      }
      rig.night.value = h < 6 || h >= 18 ? 1 : 0;
      draw(0);
    },
    camera(k, eye, look) {
      flipUp(E(k, eye));
      flipUp(T(k, look));
    },
    keep: (e) => {
      e.y = Math.max(e.y, 0.03);
      e.z = Math.max(e.z, -0.2);
    },
    fov: () => 38,
    focus: (k, d) => d * 0.97,
    aside: (k) => smooth(-0.42, -0.2, k),
    look(k, { scene, set }) {
      const n = rig.night.value;
      scene.background.set('#0c1420');
      scene.environmentIntensity = lerp(0.55, 0.22, n);
      set.dof.value = 1;
      set.bloom.value = lerp(0.14, 0.36, n);
      set.exposure.value = lerp(0.8, 1.35, n);
      set.vignette.value = 0.5;
    },
    update(k, { t, dt }) {
      table.updateMatrixWorld();
      rig.time.value = t;
      age = k < -0.3 ? 0 : k > -0.14 ? age + dt : age;
      draw(age);
      const n = rig.night.value;
      if (globe) globe.emissiveIntensity = n * 5;
      screen.color.setScalar(lerp(1.15, 0.95, n));
      // it buzzes twice on its stand
      const buzz = age > 0.35 && age < 1.25 && (age < 0.7 || age > 0.88) ? 1 : 0;
      phone.position.copy(rest);
      phone.position.x += buzz * Math.sin(t * 190) * 0.0006;
      phone.rotation.y = buzz * Math.sin(t * 170) * 0.006;
    },
    /** true once, when the phone first buzzes */
    get ringing() {
      return age > 0.3 && age < 1.3;
    },
  };
}
