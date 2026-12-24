// Inside the thread of glass. Your message goes past as flashes of light: one for a 1, none for a 0.
import { THREE, smooth, lerp } from '../util.js';
import { route, NOISE, motes } from './kit.js';

const GAP = 3.1;
const BITS = 48;

export async function createFibre() {
  const group = new THREE.Group();
  // a gentle bend, so that you never see the end
  const path = new THREE.CatmullRomCurve3(
    Array.from({ length: 23 }, (_, i) => {
      const z = -i * 10;
      return new THREE.Vector3(Math.sin(i * 0.42) * 3.6, Math.sin(i * 0.3 + 1) * 2.2, z);
    }),
  );
  const L = path.getLength();
  const data = new Uint8Array(64 * 4);
  const bitTex = new THREE.DataTexture(data, 64, 1);
  bitTex.magFilter = bitTex.minFilter = THREE.NearestFilter;
  const u = {
    time: { value: 0 },
    bits: { value: bitTex },
    shift: { value: 0 }, // how far the row of flashes has moved, in metres of tube
    at: { value: 0 }, // where the camera is along it
    len: { value: L },
    flash: { value: new THREE.Vector2(-99, 0) },
  };
  const LIT = `
    uniform sampler2D bits; uniform float shift, at, time; uniform vec2 flash;
    float bitAt(float id){ return id < 0. || id > ${BITS - 1}.5 ? .0 : texture2D(bits, vec2((id + .5) / 64., .5)).r; }
    float lit(float s, float w){
      float x = (s - shift) / ${GAP.toFixed(1)}; float id = floor(x + .5), sum = 0.;
      for (int i = -1; i <= 1; i++) { float k = id + float(i); sum += bitAt(k) * exp(-pow((x - k) * w, 2.)); }
      return sum + flash.y * exp(-pow((s - flash.x) * .5, 2.)) * 2.;
    }`;
  // the wall between the core and the glass around it
  const wall = (radius, back) =>
    new THREE.Mesh(
      new THREE.TubeGeometry(path, 420, radius, 48),
      new THREE.ShaderMaterial({
        uniforms: { ...u, outer: { value: back ? 1 : 0 } },
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; varying vec3 vN, vE; varying float vZ;
          void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.); vE = p.xyz; vZ = -p.z; vN = normalMatrix * normal; gl_Position = projectionMatrix * p; }`,
        fragmentShader: `varying vec2 vUv; varying vec3 vN, vE; varying float vZ; uniform float len, outer;
          ${LIT}
          ${NOISE}
          void main(){
            float s = vUv.x * len, a = vUv.y;
            float graze = 1. - abs(dot(normalize(vN), normalize(vE)));
            // light skips along the wall in long threads
            float t1 = vnoise(vec2(a * 90., s * .16 - time * .8)), t2 = vnoise(vec2(a * 210. + 7., s * .3 + time * .5));
            float thread = pow(t1, 7.) * 2.6 + pow(t2, 11.) * 3.4;
            float bounce = pow(.5 + .5 * sin(a * 6.2832 * 3. + s * .55 - time * 2.2), 40.) + pow(.5 + .5 * sin(a * 6.2832 * 2. - s * .7 - time * 2.6), 60.);
            float l = lit(s, 1.7);
            vec3 cool = mix(vec3(.02, .16, .2), vec3(.1, .62, .74), graze);
            vec3 c = cool * (.05 + thread * .16 + pow(graze, 8.) * .16);
            c += vec3(.45, .95, 1.) * bounce * (.012 + l * .09);
            c += vec3(1., .74, .38) * l * (.06 + thread * .22) * mix(1., .35, outer);
            c *= mix(1., .4, outer);
            gl_FragColor = vec4(c * exp(-vZ * .022) * smoothstep(.0, 1.5, vZ), 1.);
          }`,
      }),
    );
  group.add(wall(3, false), wall(5.4, true));

  // the flashes themselves
  const n = BITS;
  const geo = new THREE.PlaneGeometry(1, 1);
  const ids = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  for (let i = 0; i < n; i++) ids.setX(i, i);
  geo.setAttribute('id', ids);
  const flashes = new THREE.InstancedMesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `attribute float id; varying vec2 vUv; varying float vId, vZ;
        void main(){ vUv = uv * 2. - 1.; vId = id; vec4 c = modelViewMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
          float s = length(instanceMatrix[0].xyz); vZ = -c.z;
          vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
          // half facing you, half facing down the glass
          p = mix(p, c + vec4(position.xy * s, 0., 0.), .55);
          gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 vUv; varying float vId, vZ; ${LIT}
        void main(){
          float b = bitAt(vId), r = length(vUv), a = atan(vUv.y, vUv.x);
          float core = exp(-r * r * 60.) * 4. + exp(-r * 6.) * .5;
          float rays = pow(.5 + .5 * sin(a * 9. + time * .7 + vId), 6.) * exp(-r * 7.) * .35;
          float ring = exp(-pow((r - .5) * 26., 2.));
          vec3 c = b * (vec3(1., .8, .46) * (core + rays) + vec3(1., .55, .2) * ring * .2) + (1. - b) * vec3(.2, .8, .95) * ring * .12;
          gl_FragColor = vec4(c * smoothstep(1., .75, r) * smoothstep(.4, 3.5, vZ) * exp(-vZ * .012), 1.);
        }`,
    }),
    n,
  );
  flashes.frustumCulled = false;
  group.add(flashes);
  const dust = motes({
    count: 500,
    box: [9, 9, 60],
    size: 0.035,
    colour: '#9fe9ff',
    drift: [0, 0, -2],
  });
  group.add(dust.mesh);

  const o = new THREE.Object3D();
  const p = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const along = route([
    [-0.5, 2, 0, 0],
    [-0.1, 58, -1.15, 0.55],
    [0.1, 66, -1.2, 0.6],
    [0.5, 168, 0, 0],
  ]);
  const set = new THREE.Vector3();
  let bitsMoved = 0;
  return {
    group,
    free: 0.35,
    setBits(bits) {
      for (let i = 0; i < 64; i++) data[i * 4] = bits[i] && i < BITS ? 255 : 0;
      bitTex.needsUpdate = true;
    },
    camera(k, eye, look) {
      along(k, set);
      const s = set.x;
      u.at.value = s;
      path.getPointAt(Math.min(0.98, s / L), p);
      path.getTangentAt(Math.min(0.98, s / L), tan);
      nrm.crossVectors(tan, Y).normalize();
      eye.copy(p).addScaledVector(nrm, set.y).addScaledVector(Y, set.z);
      path.getPointAt(Math.min(0.995, (s + 13) / L), look);
    },
    keep() {},
    fov: (k) => lerp(58, 74, smooth(0.1, 0.5, Math.abs(k))),
    focus: () => 9,
    aside: (k) => 1 - smooth(0.2, 0.42, Math.abs(k)),
    grab() {
      u.flash.value.set(u.at.value + 3, 1);
      return true;
    },
    look(k, { scene, set: q }) {
      scene.background.set('#010809');
      q.bloom.value = 0.62;
      q.dof.value = 0.5;
      q.vignette.value = 0.62;
      q.exposure.value = 1.15;
      q.beam.value = 0.08;
    },
    update(k, { t, dt, camera, calm }) {
      u.time.value = t;
      // the row keeps a little ahead of you and drifts past
      bitsMoved += dt * (calm ? 0 : 1.5);
      u.shift.value = u.at.value - 9 + (bitsMoved % (GAP * 6)) - GAP * 6;
      u.flash.value.x += dt * 34;
      u.flash.value.y *= Math.exp(-dt * 0.9);
      for (let i = 0; i < n; i++) {
        const s = u.shift.value + i * GAP;
        const ok = s > 0 && s < L - 1;
        o.scale.setScalar(ok ? 2.7 : 0.0001);
        if (ok) {
          path.getPointAt(s / L, o.position);
          path.getTangentAt(s / L, tan);
          o.lookAt(p.copy(o.position).sub(tan));
        }
        o.updateMatrix();
        flashes.setMatrixAt(i, o.matrix);
      }
      flashes.instanceMatrix.needsUpdate = true;
      dust.uniforms.time.value = t;
      dust.uniforms.centre.value.copy(camera.position);
      dust.uniforms.scale.value = innerHeight;
    },
  };
}
