import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { AIR_GLSL, airUniforms } from './atmosphere';
import { GROUND_NOISE } from './groundShading';
import { noiseUniform } from './noise';

/**
 * What the air and the lens do to the picture, in one pass over the finished frame while it
 * is still in full brightness range: streets mirrored in wet ground, light shafts and glow
 * from a low sun, and a shallow depth of field for the film.
 */
export class LensPass extends Pass {
  private readonly quad: FullScreenQuad;
  private readonly material: THREE.ShaderMaterial;
  /** Metres to what is in focus, and how strongly the rest blurs (0 = everything sharp). */
  readonly focus = { value: 30 };
  readonly aperture = { value: 0 };
  private readonly inverse = { value: new THREE.Matrix4() };
  private readonly project = { value: new THREE.Matrix4() };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly sunAt = { value: new THREE.Vector3() };
  private readonly sunColour = { value: new THREE.Color() };
  private readonly fogAt = { value: new THREE.Vector2() };
  /** A headlight: where it is, where it points, and how bright (0 = none). */
  readonly lampAt = { value: new THREE.Vector3() };
  readonly lampDir = { value: new THREE.Vector3(1, 0, 0) };
  readonly lampOn = { value: 0 };
  private key = '';
  /** The soft shade to lay over the picture (occlusion.ts), where the machine draws it. */
  shade: THREE.Texture | null = null;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly scene: THREE.Scene,
    private readonly sun: () => { dir: THREE.Vector3; colour: THREE.Color; power: number },
  ) {
    super();
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uSize: { value: new THREE.Vector2(1, 1) },
        uInverse: this.inverse,
        uProject: this.project,
        uEye: this.eye,
        uSunAt: this.sunAt,
        uSunColour: this.sunColour,
        uFocus: this.focus,
        uAperture: this.aperture,
        uFog: this.fogAt,
        tShade: { value: null },
        uLampAt: this.lampAt,
        uLampDir: this.lampDir,
        uLampOn: this.lampOn,
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform highp sampler2D tDepth;
        uniform vec2 uSize;
        uniform mat4 uInverse;
        uniform mat4 uProject;
        uniform vec3 uEye;
        uniform vec3 uSunAt;
        uniform vec3 uSunColour;
        uniform float uFocus;
        uniform float uAperture;
        uniform vec2 uFog;
        uniform sampler2D tShade;
        uniform vec3 uLampAt;
        uniform vec3 uLampDir;
        uniform float uLampOn;
        varying vec2 vUv;
        ${AIR_GLSL}
        #define NOISE_SHARP
        ${GROUND_NOISE}
        vec3 world(vec2 uv, float depth) {
          vec4 p = uInverse * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0);
          return p.xyz / p.w;
        }
        float dither() {
          return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        }
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float depth = texture2D(tDepth, vUv).x;
          vec3 at = world(vUv, depth);
          vec3 ray = at - uEye;
          float dist = length(ray);
          ray /= dist;

          #ifdef SHADE
          if (depth < 1.0) {
            // Half-size shade, taken from the neighbours that lie on the same surface.
            vec2 cell = 2.0 / uSize;
            vec2 base = (floor(vUv / cell - 0.5) + 0.5) * cell;
            vec2 f = (vUv - base) / cell;
            float z = 1.0 / (uProject * vec4(at, 1.0)).w;
            float sum = 0.0, n = 0.0;
            for (int i = 0; i < 4; i++) {
              vec2 o = vec2(i & 1, i >> 1);
              vec2 s = texture2D(tShade, base + o * cell).rg;
              vec2 m = mix(1.0 - f, f, o);
              float w = (m.x * m.y + 0.01) / (0.02 + abs(s.g * z - 1.0));
              sum += s.r * w;
              n += w;
            }
            float open = sum / n;
            // Lamps and lit windows shine through it, and far things lie behind the haze.
            open = mix(open, 1.0, smoothstep(0.8, 2.4, max(c.r, max(c.g, c.b))));
            open = mix(1.0, open, exp(-dist / max(uFog.y * 0.5, 300.0)));
            // Light bounced between walls keeps the shade warm rather than sooty.
            c *= mix(vec3(open), vec3(1.0), (1.0 - open) * vec3(0.2, 0.13, 0.08));
          }
          #endif

          #ifdef LAMP
          // A motorbike's headlight falls on whatever it meets: road, walls, people.
          if (depth < 1.0) {
            vec3 l = at - uLampAt;
            float far = length(l);
            l /= far;
            vec3 side = normalize(vec3(-uLampDir.z, 0.0, uLampDir.x));
            float ahead = dot(l, uLampDir);
            float turn = dot(l, side) / max(ahead, 0.05);
            float rise = (l.y - uLampDir.y * ahead) / max(ahead, 0.05);
            // Dipped: wide and soft at the sides, cut off just above the level.
            float beam = exp(-turn * turn * 5.5) * smoothstep(0.075, -0.03, rise) * exp(-rise * rise * 5.0);
            beam += 0.5 * exp(-dot(vec2(turn, rise), vec2(turn, rise)) * 90.0);
            beam *= step(0.05, ahead) * smoothstep(0.3, 1.6, far) * 90.0 / (30.0 + far * far) * exp(-far / 60.0);
            vec3 n = normalize(cross(dFdx(at), dFdy(at)));
            beam *= 0.35 + 0.65 * abs(dot(n, l)) + 0.25 * step(0.8, abs(n.y));
            float own = dot(c, vec3(0.3, 0.6, 0.1));
            // Its own warm light shows a thing's true colour, not the night's blue.
            vec3 plain = mix(c / max(vec3(0.62, 0.8, 1.35), 0.01), vec3(own), 0.45);
            c += (plain * 8.0 + 0.012) * vec3(1.0, 0.88, 0.68) * beam * uLampOn / (1.0 + 9.0 * own);
          }
          #endif

          #ifdef WET
          // Mirror images on wet ground, found by walking the reflected ray over the screen.
          if (depth < 1.0 && at.y < 0.16 && dist < 260.0) {
            float water = gPuddle(at.xz, uWet);
            float px = dist / uSize.y;
            vec3 up = vec3(0.0, 1.0, 0.0);
            up.xz += gRings(at.xz, uTime) * 0.14 * uRain * (1.0 - smoothstep(0.02, 0.08, px * 4.0));
            float rough = 1.0 - water;
            up.xz += (vec2(gNoise(at.xz * 9.0), gNoise(at.xz * 9.0 + 40.0)) - 0.5) * vec2(0.12) * rough;
            // Rough wet tarmac smears reflections towards you.
            vec3 go = reflect(ray, normalize(up));
            go = normalize(go + vec3(0.0, (dither() - 0.5) * 0.22 * rough, 0.0));
            float glance = 0.03 + 0.97 * pow(1.0 - clamp(-ray.y, 0.0, 1.0), 5.0);
            float t = 0.25 + dither() * 0.3;
            for (int i = 0; i < 30; i++) {
              vec3 p = at + go * t;
              vec4 q = uProject * vec4(p, 1.0);
              vec2 uv = q.xy / q.w * 0.5 + 0.5;
              if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
              float seen = texture2D(tDepth, uv).x;
              vec3 there = world(uv, seen);
              float behind = distance(p, uEye) - distance(there, uEye);
              if (behind > 0.0 && behind < 0.5 + t * 0.35 && there.y > 0.12 && seen < 1.0) {
                float edge = smoothstep(0.0, 0.1, uv.x) * smoothstep(1.0, 0.9, uv.x) * smoothstep(1.0, 0.92, uv.y);
                vec3 image = texture2D(tDiffuse, uv).rgb;
                c = mix(c, image, edge * clamp(glance * 2.2, 0.0, 1.0) * uWet * mix(0.42, 0.96, water) * (1.0 - smoothstep(160.0, 260.0, dist)));
                break;
              }
              t += 0.22 + t * 0.17;
            }
          }
          #endif

          #ifdef BOKEH
          {
            float wide = clamp((dist - uFocus) / max(dist, 0.1), -1.0, 1.0) * uAperture;
            float r = abs(wide) * uSize.y * 0.011;
            if (r > 0.6) {
              vec3 sum = c;
              float n = 1.0;
              float turn = dither() * 6.2832;
              for (int i = 1; i < 30; i++) {
                float k = sqrt(float(i) / 30.0) * r;
                float a = float(i) * 2.39996 + turn;
                vec2 uv = vUv + vec2(cos(a), sin(a)) * k / uSize;
                float there = distance(world(uv, texture2D(tDepth, uv).x), uEye);
                // What is in focus must not bleed into the blur behind it.
                float theirs = abs(clamp((there - uFocus) / max(there, 0.1), -1.0, 1.0)) * uAperture * uSize.y * 0.011;
                float w = there > dist - 1.0 || theirs > k * 0.6 ? 1.0 : 0.08;
                vec3 s = texture2D(tDiffuse, uv).rgb;
                w *= 1.0 + min(2.5, dot(s, vec3(0.33)));
                sum += s * w;
                n += w;
              }
              c = sum / n;
            }
          }
          #endif

          // Dust in the air catches the low sun: far things glow when you look towards it.
          float towards = max(dot(ray, uSunDir), 0.0);
          float air = depth < 1.0 ? 1.0 - exp(-dist / max(uFog.y * 0.45, 60.0)) : 0.0;
          c += uSunColour * air * (pow(towards, 5.0) * 0.16 + pow(towards, 40.0) * 0.3);

          #ifdef SHAFTS
          {
            vec2 to = (uSunAt.xy - vUv) / 22.0;
            vec2 uv = vUv + to * dither();
            float lit = 0.0;
            float fade = 1.0;
            for (int i = 0; i < 22; i++) {
              float open = step(0.99999, texture2D(tDepth, clamp(uv, 0.002, 0.998)).x);
              lit += open * fade;
              fade *= 0.955;
              uv += to;
            }
            vec2 away = (uSunAt.xy - vUv) * vec2(uSize.x / uSize.y, 1.0);
            c += uSunColour * (lit / 22.0) * exp(-dot(away, away) * 2.6) * 0.34 * uSunAt.z;
          }
          #endif
          // One broken pixel would be spread over the whole screen by the bloom.
          if (!(dot(c, c) < 1e8) || isnan(c.r + c.g + c.b)) c = vec3(0.0);
          gl_FragColor = vec4(max(c, 0.0), 1.0);
        }`,
    });
    airUniforms(this.material.uniforms);
    this.material.uniforms.uNoise = noiseUniform();
    this.quad = new FullScreenQuad(this.material);
  }

  override setSize(w: number, h: number) {
    (this.material.uniforms.uSize!.value as THREE.Vector2).set(w, h);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ) {
    const u = this.material.uniforms;
    const cam = this.camera;
    this.eye.value.setFromMatrixPosition(cam.matrixWorld);
    this.project.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.inverse.value.copy(this.project.value).invert();
    const { dir, colour, power } = this.sun();
    this.sunColour.value.copy(colour).multiplyScalar(power);
    const fog = this.scene.fog as THREE.Fog;
    this.fogAt.value.set(fog.near, fog.far);
    // Where the sun is on screen, and how much it matters there.
    const p = this.sunAt.value.copy(this.eye.value).addScaledVector(dir, 1000).project(cam);
    const facing = p.z < 1 && p.z > -1;
    const off = Math.max(Math.abs(p.x), Math.abs(p.y));
    const strong = facing ? THREE.MathUtils.smoothstep(1.9 - off, 0, 0.8) * Math.min(1, power) : 0;
    p.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, strong);
    const wet = (u.uWet!.value as number) > 0.02;
    const key = `${!!this.shade}${wet}${strong > 0.02}${this.aperture.value > 0.02}${this.lampOn.value > 0.01}`;
    if (key !== this.key) {
      this.key = key;
      this.material.defines = {
        ...(this.shade ? { SHADE: '' } : {}),
        ...(this.lampOn.value > 0.01 ? { LAMP: '' } : {}),
        ...(wet ? { WET: '' } : {}),
        ...(strong > 0.02 ? { SHAFTS: '' } : {}),
        ...(this.aperture.value > 0.02 ? { BOKEH: '' } : {}),
      };
      this.material.needsUpdate = true;
    }
    u.tShade!.value = this.shade;
    u.tDiffuse!.value = readBuffer.texture;
    u.tDepth!.value = readBuffer.depthTexture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}
