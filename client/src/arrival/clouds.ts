import * as THREE from 'three';
import { arrive, CLOUD } from './path';

/**
 * The cloud between Earth and the city, marched through in one full-screen pass. Apogee draws
 * it over the planet and Streetahari over the town, from the same camera and the same clock,
 * which is why the picture can change hands inside it without anybody noticing. Like path.ts
 * this file is the same in both repositories.
 *
 * Colours are display colours: no tone mapping, so that both sides come out alike.
 */

const middle = arrive(1.2);
const km = (m: number) => (m / 1000).toFixed(4);

/** Lengths in kilometres: x east, y up, z south, from the chowk. */
export const CLOUD_GLSL = /* glsl */ `
uniform highp sampler3D uPuffs;
uniform float uWind;
uniform float uFlow;
uniform vec3 uSunward;
uniform float uCover;
const float CLOUD_LOW = ${km(CLOUD.base)};
const float CLOUD_HIGH = ${km(CLOUD.top)};
const vec2 CLOUD_BANK = vec2(${km(middle.x)}, ${km(middle.z)});
float puffs(vec3 p) { return texture(uPuffs, p / 32.0).r; }
/** How cloudy the sky is over this spot: scattered cumulus, and a thick bank on the way down. */
float cloudCover(vec2 p) {
  float wide = texture(uPuffs, vec3(p.x * 0.0042 + uWind * 0.00004, 0.37, p.y * 0.0042)).r;
  vec2 to = p - CLOUD_BANK;
  // The bank has a ragged outline and smaller heaps gathered round it.
  float ragged = texture(uPuffs, vec3(p.x * 0.021, 0.71, p.y * 0.021)).r - 0.5;
  float near = exp(-dot(to, to) / 11.0 * exp(-4.0 * ragged));
  float round = 0.80 * exp(-dot(to, to) / 90.0);
  return max(max(mix(0.30, 0.62, smoothstep(0.35, 0.72, wide)), round) * uCover, near * 1.25 * min(1.0, uCover * 1.4));
}
float cloudAt(vec3 p, float cover, bool fine) {
  float h = (p.y - CLOUD_LOW) / (CLOUD_HIGH - CLOUD_LOW);
  if (h <= 0.0 || h >= 1.0 || cover < 0.05) return 0.0;
  vec3 q = p + vec3(uWind * 0.011, uFlow, uWind * 0.004);
  float n = puffs(q * vec3(2.7, 3.1, 2.7)) * 0.56 + puffs(q * vec3(7.1, 7.9, 7.1) + 7.3) * 0.28;
  // Cauliflower: folded noise eats round lumps into the edges.
  if (fine) n += (1.0 - abs(2.0 * puffs(q * 17.0 + 3.1) - 1.0)) * 0.12 + (1.0 - abs(2.0 * puffs(q * 41.0) - 1.0)) * 0.055;
  else n += 0.09;
  // Flat underneath, heaped on top; the thick bank has no way round it.
  float shape = smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(0.3 + 0.52 * min(1.0, cover), 1.0, h));
  float bank = smoothstep(0.95, 1.2, cover) * smoothstep(0.06, 0.4, h) * (1.0 - smoothstep(0.62, 0.95, h));
  float d = clamp((n - 1.0 + 0.47 * min(1.0, cover) * shape + 0.02) * 4.6, 0.0, 1.0);
  return max(d, bank * (0.05 + 0.26 * smoothstep(0.36, 0.6, n)));
}
/** Light that is left (a) and the light the cloud sends to the eye (rgb). */
vec4 marchCloud(vec3 eye, vec3 ray, float dither, vec3 haze) {
  float a = (CLOUD_LOW - eye.y) / ray.y, b = (CLOUD_HIGH - eye.y) / ray.y;
  if (abs(ray.y) < 1e-4) { a = eye.y > CLOUD_LOW && eye.y < CLOUD_HIGH ? 0.0 : 1e5; b = 90.0; }
  float t0 = max(0.0, min(a, b)), t1 = max(a, b);
  if (t1 <= 0.0 || t0 > 110.0) return vec4(0.0, 0.0, 0.0, 1.0);
  // From inside only the first few hundred metres matter.
  float inside = step(CLOUD_LOW, eye.y) * step(eye.y, CLOUD_HIGH);
  t1 = min(t1, t0 + mix(16.0, 2.6, inside));
  float left = 1.0, before = t0;
  vec3 sum = vec3(0.0);
  float facing = dot(ray, uSunward);
  float silver = 0.55 + 0.75 * pow(max(0.0, facing), 6.0) + 0.12 * facing;
  for (int i = 0; i < CLOUD_STEPS; i++) {
    float f = (float(i) + dither) / float(CLOUD_STEPS);
    float t = t0 + (t1 - t0) * mix(f, f * f, 0.2 + 0.7 * inside);
    float along = t - before;
    before = t;
    vec3 p = eye + ray * t;
    float cover = cloudCover(p.xz);
    float d = cloudAt(p, cover, true);
    if (d <= 0.003) continue;
    float shade = 0.0;
    for (int j = 1; j <= CLOUD_LIGHT; j++) {
      float reach = 0.045 * float(j) * float(j);
      shade += cloudAt(p + uSunward * reach, cover, j < 3) * 0.045 * (2.0 * float(j) - 1.0);
    }
    float h = (p.y - CLOUD_LOW) / (CLOUD_HIGH - CLOUD_LOW);
    // Light bounces many times inside: shadows are deep blue-grey, never black.
    float sunlit = 0.66 * exp(-shade * 24.0) + 0.34 * exp(-shade * 5.5);
    vec3 light = vec3(1.0, 0.93, 0.83) * sunlit * silver * 2.25;
    light += mix(vec3(0.43, 0.51, 0.62), vec3(0.60, 0.72, 0.87), sqrt(h)) * 0.80;
    light = 1.0 - exp(-light * 1.55);
    light = mix(light, haze, 1.0 - exp(-t * 0.018));
    float stop = exp(-d * 24.0 * along);
    // Thin and far away it fades out before the rim of the world.
    stop = mix(stop, 1.0, smoothstep(55.0, 105.0, t));
    sum += left * (1.0 - stop) * light;
    left *= stop;
    if (left < 0.01) { left = 0.0; break; }
  }
  return vec4(sum, left);
}
/** Even noise for the start of each ray, which hides the steps. */
float cloudDither(vec2 at) { return fract(52.9829189 * fract(dot(at, vec2(0.06711056, 0.00583715)))); }
`;

/** Soft round noise that repeats every 32 cells, the same on every machine. */
export function puffTexture() {
  const N = 32;
  const cells = new Float32Array(N ** 3);
  let seed = 90210;
  for (let i = 0; i < cells.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    cells[i] = seed / 4294967296;
  }
  // Blurred once along each axis: linear filtering of raw noise shows its grid.
  const at = (x: number, y: number, z: number) => ((z & 31) * N + (y & 31)) * N + (x & 31);
  let from = cells;
  for (const [dx, dy, dz] of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ] as const) {
    const to = new Float32Array(N ** 3);
    for (let z = 0; z < N; z++)
      for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++)
          to[at(x, y, z)] =
            0.25 * from[at(x - dx, y - dy, z - dz)]! +
            0.5 * from[at(x, y, z)]! +
            0.25 * from[at(x + dx, y + dy, z + dz)]!;
    from = to;
  }
  const bytes = new Uint8Array(N ** 3);
  for (let i = 0; i < bytes.length; i++)
    bytes[i] = Math.max(0, Math.min(255, Math.round((from[i]! - 0.5) * 2.5 * 255 + 127.5)));
  const texture = new THREE.Data3DTexture(bytes, N, N, N);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Where the sun stands during the arrival: a clear afternoon, from the west-south-west. */
export const SUNWARD = new THREE.Vector3(-0.791, 0.444, 0.422).normalize();

const VERTEX = /* glsl */ `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Draws the cloud over whatever is on the canvas already, at half the canvas's sharpness. */
export class CloudPass {
  readonly uniforms = {
    uPuffs: { value: puffTexture() },
    uWind: { value: 0 },
    uFlow: { value: 0 },
    uCover: { value: 1 },
    uSunward: { value: SUNWARD },
    uEye: { value: new THREE.Vector3() },
    uTurn: { value: new THREE.Matrix3() },
    uLens: { value: new THREE.Vector2() },
    uHaze: { value: new THREE.Vector3(0.72, 0.82, 0.9) },
  };
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad: THREE.Mesh;
  private readonly march: THREE.ShaderMaterial;
  private readonly lay: THREE.ShaderMaterial;
  private readonly size = new THREE.Vector2();
  private readonly turn = new THREE.Matrix4();

  constructor(
    steps = 26,
    light = 2,
    /** Part of the canvas's own resolution. */
    public scale = 0.5,
  ) {
    this.march = new THREE.ShaderMaterial({
      defines: { CLOUD_STEPS: steps, CLOUD_LIGHT: light },
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        ${CLOUD_GLSL}
        varying vec2 vAt;
        uniform vec3 uEye;
        uniform mat3 uTurn;
        uniform vec2 uLens;
        uniform vec3 uHaze;
        void main() {
          vec3 ray = normalize(uTurn * vec3(vAt * uLens, -1.0));
          vec4 c = marchCloud(uEye, ray, cloudDither(gl_FragCoord.xy), uHaze);
          gl_FragColor = vec4(c.rgb, 1.0 - c.a);
        }`,
    });
    this.lay = new THREE.ShaderMaterial({
      uniforms: { uCloud: { value: this.target.texture } },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: VERTEX,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloud;
        varying vec2 vAt;
        void main() {
          // A small blur takes out the grain of the dither.
          vec2 px = 0.75 / vec2(textureSize(uCloud, 0));
          vec2 uv = vAt * 0.5 + 0.5;
          gl_FragColor = 0.25 * (texture2D(uCloud, uv + px) + texture2D(uCloud, uv - px)
            + texture2D(uCloud, uv + vec2(px.x, -px.y)) + texture2D(uCloud, uv + vec2(-px.x, px.y)));
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.march);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Have the shaders made in the background; resolves once they are there. */
  async prepare(renderer: THREE.WebGLRenderer) {
    for (const [material, target] of [
      [this.march, this.target],
      [this.lay, null],
    ] as const) {
      this.quad.material = material;
      renderer.setRenderTarget(target);
      const made = renderer.compileAsync(this.scene, this.camera);
      renderer.setRenderTarget(null);
      await made;
    }
  }

  /** `eye` in metres, city frame. The canvas keeps what is on it under the cloud. */
  draw(
    renderer: THREE.WebGLRenderer,
    camera: { position: THREE.Vector3; quaternion: THREE.Quaternion; fov: number; aspect: number },
    wind: number,
    flow: number,
  ) {
    const u = this.uniforms;
    u.uWind.value = wind;
    u.uFlow.value = flow;
    u.uEye.value.copy(camera.position).multiplyScalar(0.001);
    u.uTurn.value.setFromMatrix4(this.turn.makeRotationFromQuaternion(camera.quaternion));
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    u.uLens.value.set(tan * camera.aspect, tan);
    renderer.getDrawingBufferSize(this.size).multiplyScalar(this.scale).ceil();
    if (this.target.width !== this.size.x || this.target.height !== this.size.y)
      this.target.setSize(this.size.x, this.size.y);
    const keep = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.material = this.march;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    this.quad.material = this.lay;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = keep;
  }

  dispose() {
    this.uniforms.uPuffs.value.dispose();
    this.target.dispose();
    this.quad.geometry.dispose();
    this.march.dispose();
    this.lay.dispose();
  }
}
