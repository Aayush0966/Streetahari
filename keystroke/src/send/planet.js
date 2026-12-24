// The Earth as it is lit at this moment, and the shortest way over it.
import { THREE, smooth, lerp, canvas, canvasTexture, FONT } from '../util.js';
import { loadPicture } from '../baked.js';
import { glowLine, NOISE } from './kit.js';

const R = 10;
const rad = Math.PI / 180;
/** A place on the ground, matching the way the maps are wrapped. */
const place = ({ lat, lon }, r = R) => {
  const phi = (lon + 180) * rad;
  const theta = (90 - lat) * rad;
  return new THREE.Vector3(
    -Math.cos(phi) * Math.sin(theta) * r,
    Math.cos(theta) * r,
    Math.sin(phi) * Math.sin(theta) * r,
  );
};
/** Where the sun stands overhead right now. */
function sunPlace(d = new Date()) {
  const day =
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) -
      Date.UTC(d.getUTCFullYear(), 0, 0)) /
    864e5;
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60;
  return { lat: -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365.25), lon: (12 - hours) * 15 };
}

export async function createPlanet() {
  const [day, night, air] = await Promise.all([
    loadPicture('earth-day.webp', { colour: true, flip: true }),
    loadPicture('earth-night.webp', { colour: true, flip: true }),
    loadPicture('earth-air.webp', { flip: true }),
  ]);
  for (const t of [day, night, air]) t.wrapS = THREE.RepeatWrapping;
  const group = new THREE.Group();
  const u = {
    day: { value: day },
    night: { value: night },
    air: { value: air },
    sun: { value: new THREE.Vector3(1, 0, 0) },
    time: { value: 0 },
  };
  const VERT = `varying vec2 vUv; varying vec3 vN, vP; void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 p = modelMatrix * vec4(position, 1.); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`;
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(R, 160, 100),
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: VERT,
      fragmentShader: `varying vec2 vUv; varying vec3 vN, vP; uniform sampler2D day, night, air; uniform vec3 sun; uniform float time;
        ${NOISE}
        void main(){
          vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
          float close = smoothstep(9., 3., length(cameraPosition - vP));
          vec3 m = texture2D(air, vUv).rgb;
          // the ground stands up a little in low sun
          float e = .0007; float hx = texture2D(air, vUv + vec2(e, 0.)).r - m.r, hy = texture2D(air, vUv + vec2(0., e)).r - m.r;
          vec3 east = normalize(cross(vec3(0., 1., 0.), n)), north = cross(n, east);
          vec3 b = normalize(n - (east * hx + north * hy) * 3.);
          float s = dot(n, sun), lit = max(dot(b, sun), 0.) * smoothstep(-.08, .2, s);
          float sea = 1. - smoothstep(.35, .75, m.g);
          vec2 cu = vUv + vec2(time * .00016, 0.);
          float grain = mix(1., .55 + .9 * fbm(vUv * vec2(1400., 700.)), close * .8);
          float cloud = smoothstep(.22, .95, texture2D(air, cu).b * grain);
          float shade = smoothstep(.22, .95, texture2D(air, cu + vec2(dot(sun, east), dot(sun, north)) * -.0022).b);
          vec3 c = texture2D(day, vUv).rgb;
          c = mix(c, c * vec3(.55, .8, 1.05), sea * .5) * (1. - shade * .5) * lit * 2.3;
          c += vec3(1., .86, .66) * pow(max(dot(reflect(-sun, n), v), 0.), 60.) * sea * (1. - cloud) * 1.3 * smoothstep(0., .1, s);
          vec3 dusk = mix(vec3(1., .55, .28), vec3(1.), smoothstep(-.02, .32, s));
          c = mix(c, dusk * max(s, 0.) * 2.1 + vec3(.014, .02, .034), cloud * .92);
          // cities, seen through thin cloud
          vec3 l = texture2D(night, vUv).rgb; float g = max(l.r - .04, 0.);
          c += (vec3(1., .68, .34) * pow(g, 1.25) * 3.4 * grain + l * vec3(.03, .05, .1) + vec3(.004, .008, .018) + texture2D(day, vUv).rgb * vec3(.05, .07, .12)) * smoothstep(.12, -.12, s) * (1. - cloud * .75);
          // the air, thickest towards the edge
          float rim = 1. - max(dot(n, v), 0.);
          c += mix(vec3(.9, .4, .2), vec3(.3, .62, 1.), smoothstep(-.12, .22, s)) * pow(rim, 3.) * 1.15 * smoothstep(-.22, .3, s);
          c += vec3(.03, .07, .13) * pow(rim, 5.);
          gl_FragColor = vec4(c, 1.);
        }`,
    }),
  );
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.045, 120, 80),
    new THREE.ShaderMaterial({
      uniforms: u,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: VERT,
      fragmentShader: `varying vec3 vN, vP; uniform vec3 sun;
        void main(){ vec3 v = normalize(vP - cameraPosition); float d = length(cross(cameraPosition, v)); // how high above the ground this ray passes
          float h = clamp((d - ${R}.) / ${(R * 0.045).toFixed(2)}, 0., 1.); vec3 n = normalize(cameraPosition + v * dot(-cameraPosition, v)); float s = dot(n, sun);
          vec3 c = mix(vec3(1., .42, .16), vec3(.28, .62, 1.), smoothstep(-.1, .25, s));
          gl_FragColor = vec4(c * (exp(-h * 5.5) * 1.1) * (1. - h) * (smoothstep(-.28, .25, s) + .03), 1.); }`,
    }),
  );
  group.add(globe, sky);
  {
    // stars, with a faint band of them
    const N = 3200;
    const pos = [];
    const br = [];
    let a = 77;
    const r = () => (a = (a * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < N; i++) {
      const z = r() * 2 - 1;
      const t = r() * 6.2832;
      const w = Math.sqrt(1 - z * z);
      const p = new THREE.Vector3(w * Math.cos(t), z, w * Math.sin(t));
      if (i % 2) p.y = p.x * 0.6 + (r() - 0.5) * 0.35 * r();
      p.normalize().multiplyScalar(200);
      pos.push(...p);
      br.push(r() ** 7 + 0.05);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('b', new THREE.Float32BufferAttribute(br, 1));
    const stars = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { px: { value: 1 } },
        vertexShader: `attribute float b; varying float vB; uniform float px; void main(){ vB = b; gl_PointSize = (1.6 + b * 2.4) * px; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying float vB; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(mix(vec3(1., .86, .7), vec3(.75, .87, 1.), fract(vB * 37.)) * vB * 1.6 * exp(-r * r * 3.), 1.); }`,
      }),
    );
    stars.frustumCulled = false;
    group.add(stars);
    group.userData.stars = stars.material.uniforms.px;
  }

  let a = place({ lat: 0, lon: 0 });
  let b = a.clone();
  const mid = new THREE.Vector3();
  const side = new THREE.Vector3();
  let angle = 1;
  let thread = null;
  const pins = [0, 1].map(() => {
    const cv = canvas(640, 160);
    const tex = canvasTexture(cv);
    const label = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        sizeAttenuation: false,
        toneMapped: false,
      }),
    );
    label.center.set(0, 0.5);
    label.scale.set(0.26, 0.065, 1);
    label.renderOrder = 9;
    const dot = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.5),
      new THREE.ShaderMaterial({
        uniforms: {
          time: u.time,
          tint: { value: new THREE.Color('#ffd08a') },
          power: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
        fragmentShader: `varying vec2 vUv; uniform float time, power; uniform vec3 tint; void main(){ float r = length(vUv), w = fract(time * .45);
          gl_FragColor = vec4(tint * power * (exp(-r * r * 260.) * 5. + exp(-pow((r - w * .95) * 22., 2.)) * (1. - w) * .8), 1.); }`,
      }),
    );
    group.add(dot, label);
    return { cv, tex, label, dot, n: new THREE.Vector3() };
  });
  const write = (pin, words) => {
    const g = pin.cv.getContext('2d');
    g.clearRect(0, 0, 640, 160);
    g.font = `700 62px ${FONT}`;
    const w = g.measureText(words).width;
    g.fillStyle = 'rgba(8,20,26,.72)';
    g.beginPath();
    g.roundRect(46, 34, w + 52, 92, 26);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(words, 72, 101);
    pin.tex.needsUpdate = true;
  };
  const slerp = (t, r, into) => {
    const s = Math.sin(angle) || 1;
    return into
      .copy(a)
      .multiplyScalar(Math.sin((1 - t) * angle) / s)
      .addScaledVector(b, Math.sin(t * angle) / s)
      .normalize()
      .multiplyScalar(r);
  };
  const v = new THREE.Vector3();
  let head = 0;
  return {
    group,
    free: 1.5,
    setRoute(from, to) {
      a = place(from);
      b = place(to);
      angle = a.angleTo(b);
      if (thread) {
        group.remove(thread.mesh);
        thread.mesh.geometry.dispose();
        thread.mesh.material.dispose();
      }
      const lift = Math.min(1.1, 0.12 + angle * 0.32);
      const pts = Array.from({ length: 61 }, (_, i) => {
        const t = i / 60;
        return slerp(t, R + 0.02 + lift * Math.sin(Math.PI * t) ** 0.8, new THREE.Vector3());
      });
      thread = glowLine(new THREE.CatmullRomCurve3(pts), {
        radius: 0.026,
        colour: '#ffb84a',
        segments: 240,
        base: 0.55,
      });
      thread.uniforms.dashes.value = 5;
      group.add(thread.mesh);
      slerp(0.5, 1, mid);
      side.crossVectors(a, b).normalize();
      if (side.y > 0) side.negate(); // look at it from the south side, north up
      [from, to].forEach((c, i) => {
        const p = pins[i];
        write(p, c.name);
        p.n.copy(i ? b : a).normalize();
        p.dot.position.copy(p.n).multiplyScalar(R * 1.004);
        p.dot.lookAt(v.copy(p.n).multiplyScalar(R * 2));
        p.label.position.copy(p.n).multiplyScalar(R * 1.012);
      });
    },
    camera(k, eye, look) {
      // from low over your city, out into space, and down to theirs
      const t = smooth(-0.46, 0.46, k);
      const t2 = lerp(0.02, 0.98, t);
      const out = smooth(-0.5, -0.1, k) * (1 - smooth(0.12, 0.5, k));
      const far = Math.max(2.45, 1.75 + angle * 0.55);
      slerp(lerp(t2, 0.5, out * 0.75), 1, eye);
      eye.addScaledVector(side, 0.38 * out + 0.08).normalize();
      eye.multiplyScalar(R * lerp(1.05, far, out));
      slerp(Math.min(1, t2 + 0.16 * (1 - t)), R, look).multiplyScalar(1 - out * 0.999);
    },
    keep: (e) => e.length() < R * 1.04 && e.setLength(R * 1.04),
    fov: () => 42,
    focus: (k, d) => d,
    aside: (k) => 1 - smooth(0.2, 0.42, Math.abs(k)),
    look(k, { scene, set }) {
      scene.background.set('#010204');
      set.dof.value = 0;
      set.bloom.value = 0.42;
      set.exposure.value = 1.15;
      set.vignette.value = 0.45;
      set.contrast.value = 1.1;
      set.shadows.value.set(0.95, 1, 1.06);
      set.lights.value.set(1.01, 1, 0.99);
    },
    update(k, { t, dt, camera }) {
      u.time.value = t;
      u.sun.value.copy(place(sunPlace(), 1));
      group.userData.stars.value = innerHeight / 720;
      thread.uniforms.time.value = t * 0.4;
      const want = k > 0.12 ? lerp(0.6, 1, smooth(0.12, 0.42, k)) : (t * 0.13) % 1.12;
      head = Math.abs(want - head) > 0.3 ? want : head + (want - head) * (1 - Math.exp(-dt * 6));
      thread.uniforms.head.value = head;
      const show = smooth(-0.36, -0.16, k) * (1 - smooth(0.22, 0.4, k));
      const far = camera.position.length();
      thread.uniforms.power.value = lerp(0.5, 1, show);
      for (const p of pins) {
        // hide a name when its city is over the horizon
        const up = p.n.dot(v.copy(camera.position).normalize());
        p.label.material.opacity = show * smooth(R / far - 0.12, R / far + 0.02, up);
        p.dot.material.uniforms.power.value = lerp(0.25, 1, show);
        p.dot.scale.setScalar(lerp(0.12, 1, show));
      }
    },
  };
}
