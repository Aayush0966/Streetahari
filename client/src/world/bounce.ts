import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { footprintShape } from './buildings';
import type { Daylight } from './daylight';
import { MOVING_READ, movingUniforms } from './movingShadows';
import type { BuildingRecord } from './phase0';

/**
 * Light that has bounced. A grid of points hangs in the streets, from knee height to above
 * the roofs. The graphics card sends rays out of every one of them through the real shape of
 * the town and gathers what they meet: open sky, sunlit road, a painted wall across the way,
 * an open shop in the evening. Each point keeps how much light comes from which side (first
 * order spherical harmonics), and every lit material reads its shade from the points round it.
 *
 * So a lane is darker than a square, the shaded side of a street glows with the colour of the
 * sunny one, and shop light spills over the pavement, at any hour, for six texture reads per
 * pixel. The rays are only sent again when the sun has moved, a slice per frame.
 */

const HALF = 512; // metres covered around the visitor
const STRIDE = 64; // the window moves in steps, so the points stay where they are
const DRIFT = 150; // how far the visitor may be from its middle before it does
const RANGE = 1100; // and how far from the chowk its middle may go
const MAP = 1024; // height map: one metre per texel
const GRID = 256; // points along each side, four metres apart
const LEVELS = [0.7, 2.6, 5.5, 9.5, 15, 22, 32, 48]; // metres above ground
const COLUMNS = 4; // the levels lie side by side in one picture, 4 × 2
const ROWS = LEVELS.length / COLUMNS;
const RAYS = 64;
const SLICES = 16;

/** How much stronger the sun is where its shade is traced and not guessed. */
export const SUN = 1.5;

const glslFloats = (a: readonly number[]) => a.map((v) => v.toFixed(2)).join(', ');

const uniforms = {
  uBounceR: { value: null as THREE.Texture | null },
  uBounceG: { value: null as THREE.Texture | null },
  uBounceB: { value: null as THREE.Texture | null },
  /** Mean brightness of an open sky, to tell how much of it a reflection can see. */
  uBounceOpen: { value: 1 },
  /** Middle of the window the pictures above were taken for. */
  uBounceAt: { value: new THREE.Vector2() },
  /** Beyond it: the light among houses in general (mean, and how much more from above). */
  uBounceFar: { value: new THREE.Color() },
  uBounceTop: { value: new THREE.Color() },
  /** Lamps and shop windows, over the town as a whole. */
  uBounceLamps: { value: new THREE.Color() },
};

/** Light arriving at `p` on a surface facing `n`, as irradiance / π. */
const READ = /* glsl */ `
uniform sampler2D uBounceR;
uniform sampler2D uBounceG;
uniform sampler2D uBounceB;
uniform float uBounceOpen;
uniform vec2 uBounceAt;
uniform vec3 uBounceFar;
uniform vec3 uBounceTop;
uniform vec3 uBounceLamps;
const float bounceLevels[${LEVELS.length}] = float[](${glslFloats(LEVELS)});
vec2 bounceUv(vec2 cell, int level) {
  vec2 q = clamp(cell, 0.5, ${(GRID - 0.5).toFixed(1)});
  return (q + vec2(float(level % ${COLUMNS}), float(level / ${COLUMNS})) * ${GRID.toFixed(1)})
    / vec2(${(GRID * COLUMNS).toFixed(1)}, ${(GRID * ROWS).toFixed(1)});
}
float bounceLobe(vec4 s, vec3 n) {
  // Reconstruction after Geomerics: never negative, and strong light stays directional.
  float m = length(s.yzw), r = min(m / max(s.x, 1e-5), 0.98);
  float q = 0.5 + 0.5 * dot(s.yzw / max(m, 1e-5), n);
  float a = (1.0 - r) / (1.0 + r), p = 1.0 + 2.0 * r;
  return s.x * (a + (1.0 - a) * (p + 1.0) * pow(max(q, 1e-4), p));
}
// far: 1 where it is seen from so far off that the window's edge would show.
void bounceAt(vec3 p, float far, out vec4 r, out vec4 g, out vec4 b) {
  vec2 off = p.xz - uBounceAt;
  vec2 cell = (off + ${HALF.toFixed(1)}) * ${(GRID / (HALF * 2)).toFixed(6)};
  int k = 0;
  for (int i = 1; i < ${LEVELS.length - 1}; i++) if (p.y > bounceLevels[i]) k = i;
  float f = clamp((p.y - bounceLevels[k]) / (bounceLevels[k + 1] - bounceLevels[k]), 0.0, 1.0);
  vec2 lo = bounceUv(cell, k), hi = bounceUv(cell, k + 1);
  r = mix(texture2D(uBounceR, lo), texture2D(uBounceR, hi), f);
  g = mix(texture2D(uBounceG, lo), texture2D(uBounceG, hi), f);
  b = mix(texture2D(uBounceB, lo), texture2D(uBounceB, hi), f);
  float gone = smoothstep(${(HALF * 0.8).toFixed(1)}, ${(HALF * 0.98).toFixed(1)}, max(abs(off.x), abs(off.y)));
  gone = max(gone, far);
  vec3 mean = uBounceFar + uBounceLamps * (1.0 - smoothstep(300.0, 1300.0, length(p.xz)));
  r = mix(r, vec4(mean.r, 0.0, uBounceTop.r, 0.0), gone);
  g = mix(g, vec4(mean.g, 0.0, uBounceTop.g, 0.0), gone);
  b = mix(b, vec4(mean.b, 0.0, uBounceTop.b, 0.0), gone);
}`;

const TRACE = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out vec4 outR;
layout(location = 1) out vec4 outG;
layout(location = 2) out vec4 outB;
uniform sampler2D uTown; // wall colour, height
uniform sampler2D uLit; // height above which the sun reaches
uniform vec3 uSunAt;
uniform vec3 uSunE;
uniform vec3 uSkyHigh;
uniform vec3 uSkyRim;
uniform vec3 uShopE;
${READ.replaceAll('texture2D', 'texture')}
uniform vec2 uTownAt; // middle of the height map
vec2 townUv(vec2 p) { return (p - uTownAt + ${HALF.toFixed(1)}) / ${(HALF * 2).toFixed(1)}; }
float heightAt(vec2 p) { return texture(uTown, townUv(p)).a; }
vec3 ambient(vec3 p, vec3 n) {
  vec4 r, g, b;
  bounceAt(p, 0.0, r, g, b);
  return vec3(bounceLobe(r, n), bounceLobe(g, n), bounceLobe(b, n));
}
vec3 sky(vec3 d) {
  vec3 c = mix(uSkyRim, uSkyHigh, smoothstep(0.0, 0.65, d.y));
  return c * (1.0 + 1.6 * pow(max(dot(d, uSunAt), 0.0), 8.0));
}
float lit(vec3 p) { return smoothstep(-0.6, 0.6, p.y - texture(uLit, townUv(p.xz)).r); }
vec3 seen(vec3 o, vec3 d) {
  float t = 0.7, last = 0.0;
  float down = d.y < -0.001 ? o.y / -d.y : 1e6;
  for (int i = 0; i < 30; i++) {
    if (t > down) break;
    vec3 p = o + d * t;
    if (p.y > 46.0) return sky(d);
    vec4 town = texture(uTown, townUv(p.xz));
    if (p.y < town.a) {
      vec3 n;
      vec3 c = town.rgb;
      if (d.y < 0.0 && o.y + d.y * last > town.a) {
        n = vec3(0.0, 1.0, 0.0);
        c = vec3(0.42, 0.4, 0.37); // roof
        p.y = town.a + 0.3;
      } else {
        const float e = 2.0;
        vec2 s = vec2(heightAt(p.xz - vec2(e, 0.0)) - heightAt(p.xz + vec2(e, 0.0)),
                      heightAt(p.xz - vec2(0.0, e)) - heightAt(p.xz + vec2(0.0, e)));
        s = length(s) > 0.1 ? normalize(s) : -normalize(d.xz);
        if (dot(s, d.xz) > 0.0) s = -normalize(d.xz);
        n = vec3(s.x, 0.0, s.y);
        p += n * 1.4;
      }
      vec3 e2 = uSunE * max(dot(n, uSunAt), 0.0) * lit(p) / 3.14159;
      vec3 out2 = c * (e2 + ambient(p, n));
      // Open shop fronts light the street from both sides after dark.
      if (n.y < 0.5 && p.y < 3.4) out2 += uShopE * (0.4 + 0.6 * step(0.35, fract(sin(dot(floor(p.xz / 6.0), vec2(12.9898, 78.233))) * 43758.5453)));
      return out2;
    }
    last = t;
    t += 0.55 + t * 0.13;
  }
  if (down < 1e5) {
    vec3 p = o + d * down;
    p.y = 0.3;
    vec3 e2 = uSunE * max(uSunAt.y, 0.0) * lit(p) / 3.14159;
    return vec3(0.27, 0.24, 0.2) * (e2 + ambient(p, vec3(0.0, 1.0, 0.0)));
  }
  return sky(d);
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int level = at.x / ${GRID} + at.y / ${GRID} * ${COLUMNS};
  vec2 cell = vec2(at.x % ${GRID}, at.y % ${GRID}) + 0.5;
  vec3 o = vec3(cell.x, 0.0, cell.y) * ${((HALF * 2) / GRID).toFixed(4)} - vec3(${HALF.toFixed(1)}, 0.0, ${HALF.toFixed(1)});
  o.xz += uTownAt;
  o.y = bounceLevels[level];
  // A point that landed inside a house steps out to the nearest open air, or up to the roof.
  if (heightAt(o.xz) > o.y - 0.2) {
    vec3 found = vec3(o.x, heightAt(o.xz) + 0.6, o.z);
    float best = 6.5;
    for (int i = 0; i < 48; i++) {
      float a = float(i) * 0.7853982, r = 1.0 + float(i / 8);
      vec2 q = o.xz + vec2(cos(a), sin(a)) * r;
      if (r < best && heightAt(q) < o.y - 0.2) { best = r; found = vec3(q.x, o.y, q.y) + vec3(cos(a), 0.0, sin(a)) * 0.7; }
    }
    o = found;
  }
  vec3 sum = vec3(0.0);
  mat3 way = mat3(0.0); // columns: x, y, z of the mean direction, for r, g, b
  for (int i = 0; i < ${RAYS}; i++) {
    float y = 1.0 - 2.0 * (float(i) + 0.5) / ${RAYS.toFixed(1)};
    float a = float(i) * 2.399963, r = sqrt(1.0 - y * y);
    vec3 d = vec3(cos(a) * r, y, sin(a) * r);
    vec3 l = seen(o, d);
    sum += l;
    way[0] += l * d.x;
    way[1] += l * d.y;
    way[2] += l * d.z;
  }
  const float k = 1.0 / ${RAYS.toFixed(1)};
  outR = vec4(sum.r, way[0].r, way[1].r, way[2].r) * k;
  outG = vec4(sum.g, way[0].g, way[1].g, way[2].g) * k;
  outB = vec4(sum.b, way[0].b, way[1].b, way[2].b) * k;
}`;

/** For every spot, how high its shadow reaches: a march over the roofs towards the sun. */
const SHADOW = /* glsl */ `
precision highp float;
layout(location = 0) out vec4 outLit;
uniform sampler2D uTown;
uniform vec3 uSunAt;
varying vec2 vUv;
void main() {
  vec2 flat2 = normalize(uSunAt.xz + 1e-5);
  float rise = uSunAt.y / max(length(uSunAt.xz), 1e-4);
  float top = 0.0;
  float t = 0.8;
  for (int i = 0; i < 56; i++) {
    top = max(top, texture(uTown, vUv + flat2 * t / ${(HALF * 2).toFixed(1)}).a - rise * t);
    t += 0.8 + t * 0.03;
  }
  outLit = vec4(top, 0.0, 0.0, 1.0);
}`;

const LAMBERT_AND_STANDARD = ['lights_fragment_maps', 'lights_pars_begin'] as const;
let patched = false;

/** Teach three.js's own lighting to take its shade from the points, where BOUNCE is defined. */
function patchLighting() {
  if (patched) return;
  patched = true;
  const [maps, pars] = LAMBERT_AND_STANDARD;
  THREE.ShaderChunk[pars] += `\n#ifdef BOUNCE\n${READ}\n${MOVING_READ}\n#endif\n`;
  // Behind the city's own shadows come those of whatever is moving.
  const sunShadow = 'vDirectionalShadowCoord[ i ] ) : 1.0;';
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
    sunShadow,
    `${sunShadow}
    #if defined( BOUNCE ) && UNROLLED_LOOP_INDEX == 0
      if ( FACES_SUN ) directLight.color *= moverLight( cameraPosition - transformDirectionByInverseViewMatrix( vViewPosition, viewMatrix ) * length( vViewPosition ) );
    #endif`,
  );
  // Walls that face away from the sun are dark whatever stands in its way.
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
    '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
    '( directLight.visible && receiveShadow && FACES_SUN ) ? getShadow( directionalShadowMap',
  );
  THREE.ShaderChunk[pars] += /* glsl */ `
#ifdef SURFACE
  #define FACES_SUN dot( geometryNormal, directLight.direction ) > 0.0
#else
  #define FACES_SUN true
#endif
`;
  THREE.ShaderChunk[maps] += /* glsl */ `
#if defined( BOUNCE ) && defined( RE_IndirectDiffuse )
{
  vec3 bounceP = cameraPosition - transformDirectionByInverseViewMatrix( vViewPosition, viewMatrix ) * length( vViewPosition );
  vec3 bounceN = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
  vec4 bR, bG, bB;
  bounceAt( bounceP + bounceN * 1.3, smoothstep( 450.0, 1200.0, length( vViewPosition ) ), bR, bG, bB );
  irradiance = PI * vec3( bounceLobe( bR, bounceN ), bounceLobe( bG, bounceN ), bounceLobe( bB, bounceN ) );
  iblIrradiance = vec3( 0.0 );
  #if defined( RE_IndirectSpecular )
    // What a reflection sees of the sky: nothing, deep in a lane.
    vec3 bounceD = transformDirectionByInverseViewMatrix( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
    vec3 bounceE = vec3( bounceLobe( bR, bounceD ), bounceLobe( bG, bounceD ), bounceLobe( bB, bounceD ) );
    // And a rough road or wall shades most of its own sheen.
    radiance *= clamp( dot( bounceE, vec3( 0.333 ) ) / uBounceOpen, 0.0, 1.0 ) * ( 1.0 - 0.7 * material.roughness );
  #endif
}
#endif`;
}

export class BounceLight {
  private readonly town: THREE.WebGLRenderTarget;
  private readonly lit: THREE.WebGLRenderTarget;
  private now: THREE.WebGLRenderTarget;
  private next: THREE.WebGLRenderTarget;
  private readonly quad = new FullScreenQuad();
  private readonly trace: THREE.ShaderMaterial;
  private readonly shadow: THREE.ShaderMaterial;
  private readonly seen = new WeakSet<THREE.Material>();
  private slice = 0;
  private sweeps = 0;
  private stale = false;
  private readonly townAt = new THREE.Vector2();
  private readonly roofs = new THREE.Scene();
  private readonly plan = new THREE.Camera();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    patchLighting();
    const flat = {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    } as const;
    this.town = new THREE.WebGLRenderTarget(MAP, MAP, { ...flat, depthBuffer: true });
    this.lit = new THREE.WebGLRenderTarget(MAP, MAP, { ...flat, format: THREE.RedFormat });
    const points = () =>
      new THREE.WebGLRenderTarget(GRID * COLUMNS, GRID * ROWS, { ...flat, count: 3 });
    this.now = points();
    this.next = points();
    const pass = (fragmentShader: string, own: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
        uniforms: own,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader,
      });
    const sunAt = { value: new THREE.Vector3(0, 1, 0) };
    this.shadow = pass(SHADOW, { uTown: { value: this.town.texture }, uSunAt: sunAt });
    this.trace = pass(TRACE, {
      uTown: { value: this.town.texture },
      uLit: { value: this.lit.texture },
      uSunAt: sunAt,
      uSunE: { value: new THREE.Color() },
      uSkyHigh: { value: new THREE.Color() },
      uSkyRim: { value: new THREE.Color() },
      uShopE: { value: new THREE.Color() },
      uBounceR: { value: null },
      uBounceG: { value: null },
      uBounceB: { value: null },
      uBounceOpen: { value: 1 },
      uBounceAt: { value: uniforms.uBounceAt.value.set(0, 0).clone() },
      uBounceFar: uniforms.uBounceFar,
      uBounceTop: uniforms.uBounceTop,
      uBounceLamps: uniforms.uBounceLamps,
      uTownAt: { value: this.townAt },
    });
  }

  /** The town from above: each footprint in the colour of its walls, as high as it stands. */
  setTown(buildings: readonly BuildingRecord[], wallOf: (id: string) => string | undefined) {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (const b of buildings) {
      c.set(wallOf(b.id) ?? '#B9AFA0');
      for (const rings of b.polys) {
        const lid = new THREE.ShapeGeometry(footprintShape(rings)).toNonIndexed();
        const at = lid.getAttribute('position');
        for (let i = 0; i < at.count; i++) {
          pos.push(at.getX(i), b.h, -at.getY(i));
          col.push(c.r, c.g, c.b);
        }
        lid.dispose();
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTownAt: { value: this.townAt } },
      vertexShader: /* glsl */ `
        attribute vec3 tint;
        uniform vec2 uTownAt;
        varying vec4 vTown;
        void main() {
          vTown = vec4(tint, position.y);
          gl_Position = vec4((position.xz - uTownAt) / ${HALF.toFixed(1)}, -position.y / 100.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec4 vTown;
        void main() { gl_FragColor = vTown; }`,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    this.roofs.add(mesh);
    this.drawTown();
  }

  private drawTown() {
    const { renderer } = this;
    const [colour, alpha] = [renderer.getClearColor(new THREE.Color()), renderer.getClearAlpha()];
    const before = renderer.getRenderTarget();
    renderer.setClearColor('#000000', 0);
    renderer.setRenderTarget(this.town);
    renderer.clear();
    renderer.render(this.roofs, this.plan);
    renderer.setRenderTarget(before);
    renderer.setClearColor(colour, alpha);
  }

  /**
   * Keep the window round (x, z). The old pictures serve until the new ones are ready, a
   * slice per frame, like when the sun moves.
   */
  follow(x: number, z: number) {
    if (this.slice || this.sweeps) return;
    const [cx, cz] = [x, z].map((v) => THREE.MathUtils.clamp(v, -RANGE, RANGE)) as [number, number];
    if (Math.max(Math.abs(cx - this.townAt.x), Math.abs(cz - this.townAt.y)) < DRIFT) return;
    this.townAt.set(Math.round(cx / STRIDE) * STRIDE, Math.round(cz / STRIDE) * STRIDE);
    this.drawTown();
    this.stale = true;
  }

  /** Every lit material under `root` takes its shade from here from now on. */
  adopt(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) this.take(mat);
    });
  }

  private take(mat: THREE.Material) {
    if (this.seen.has(mat)) return;
    this.seen.add(mat);
    if (!(mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshStandardMaterial))
      return;
    mat.defines = { ...mat.defines, BOUNCE: '' };
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey.bind(mat);
    // The key of an untouched material is its own hook's source, which is no longer unique.
    const name = before === THREE.Material.prototype.onBeforeCompile ? '' : key();
    mat.customProgramCacheKey = () => `${name}-bounce`;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      Object.assign(shader.uniforms, uniforms, movingUniforms);
    };
    mat.needsUpdate = true;
  }

  /** The sky has changed: send the rays out again. `sun` is what the key light gives. */
  set(L: Daylight, day: number) {
    const u = this.trace.uniforms;
    (u.uSunAt!.value as THREE.Vector3).copy(L.keyDir);
    (u.uSunE!.value as THREE.Color).copy(L.keyColour).multiplyScalar(L.keyIntensity * SUN);
    const high = u.uSkyHigh!.value as THREE.Color;
    const rim = u.uSkyRim!.value as THREE.Color;
    const power = 0.24 + 0.2 * day;
    high.copy(L.hemiSky).lerp(L.skyTop, 0.22).multiplyScalar(power);
    rim
      .copy(L.hemiSky)
      .lerp(L.horizon, 0.75)
      .multiplyScalar(power * 1.15);
    (u.uShopE!.value as THREE.Color).setRGB(1, 0.66, 0.36).multiplyScalar(0.34 * L.lamps);
    uniforms.uBounceLamps.value.setRGB(1, 0.6, 0.3).multiplyScalar(0.07 * L.lamps);
    // A street in general: half its sky is houses, which are lit like the ground.
    const sun = (u.uSunE!.value as THREE.Color)
      .clone()
      .multiplyScalar(Math.max(0, L.keyDir.y) / Math.PI);
    const air = high.clone().add(rim).multiplyScalar(0.5);
    const floor = air.clone().multiplyScalar(0.7).add(sun).multiplyScalar(0.3);
    uniforms.uBounceFar.value.copy(air).multiplyScalar(0.62).add(floor).multiplyScalar(0.5);
    uniforms.uBounceTop.value.copy(air).multiplyScalar(0.8).sub(floor).multiplyScalar(0.25);
    uniforms.uBounceOpen.value = (high.r + high.g + high.b + rim.r + rim.g + rim.b) / 6;
    this.stale = true;
  }

  /** A slice of the work, or with `all` the whole of it at once (loading, a jump in time). */
  update(all = false) {
    if (this.stale && this.slice === 0) {
      this.stale = false;
      this.sweeps = 2; // the second lets light bounce once more
      this.draw(this.shadow, this.lit);
    }
    while (this.sweeps > 0) {
      const u = this.trace.uniforms;
      [u.uBounceR!.value, u.uBounceG!.value, u.uBounceB!.value] = this.now.textures;
      const { width, height } = this.next;
      const from = Math.floor((this.slice * height) / SLICES);
      const to = Math.floor(((this.slice + 1) * height) / SLICES);
      this.next.scissorTest = true;
      this.next.scissor.set(0, from, width, to - from);
      this.draw(this.trace, this.next);
      if (++this.slice === SLICES) {
        this.slice = 0;
        this.sweeps--;
        [this.now, this.next] = [this.next, this.now];
        const [r, g, b] = this.now.textures;
        uniforms.uBounceR.value = r!;
        uniforms.uBounceG.value = g!;
        uniforms.uBounceB.value = b!;
        uniforms.uBounceAt.value.copy(this.townAt);
        (u.uBounceAt!.value as THREE.Vector2).copy(this.townAt);
      }
      if (!all) break;
    }
  }

  private draw(mat: THREE.Material, to: THREE.WebGLRenderTarget) {
    const { renderer } = this;
    const before = renderer.getRenderTarget();
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    this.quad.material = mat;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.autoClear = auto;
  }

  dispose() {
    for (const t of [this.town, this.lit, this.now, this.next]) t.dispose();
    this.trace.dispose();
    this.shadow.dispose();
    this.quad.dispose();
    this.roofs.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
}
