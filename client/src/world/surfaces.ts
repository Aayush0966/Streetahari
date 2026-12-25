import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * What things are made of, up close. The graphics card bakes a small library of seamless
 * surfaces once, when the city opens: relief, tone and gloss of trowelled plaster, shuttered
 * concrete, asphalt and trodden soil. Nothing is downloaded. Materials that name a SURFACE get
 * it laid over them in world space, on the side they face, on top of their own colour.
 */

export const SURFACE = { plaster: 0, concrete: 1, asphalt: 2, soil: 3 } as const;
export type Surface = keyof typeof SURFACE;

const SIZE = 1024;
/** Metres one tile covers, and the height of its relief (m) from lowest to highest. */
const TILE = [2.6, 2.4, 1.6, 2.2];
const RELIEF = [0.007, 0.007, 0.0055, 0.022];

const NOISE = /* glsl */ `
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 h2(vec2 p) { return vec2(h1(p + 3.7), h1(p + 91.3)); }
float noise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = h1(mod(i, per)), b = h1(mod(i + vec2(1, 0), per));
  float c = h1(mod(i + vec2(0, 1), per)), d = h1(mod(i + vec2(1, 1), per));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 uv, float per) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(uv * per + float(i) * 7.0, per); per *= 2.0; a *= 0.5; }
  return v / 0.97;
}
/** Nearest cell: distance, distance to the border with the next, and the cell's own number. */
vec3 cells(vec2 uv, float per) {
  vec2 p = uv * per, i = floor(p), f = fract(p);
  float a = 9.0, b = 9.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y), c = mod(i + o, per);
    float d = length(o + 0.15 + 0.7 * h2(c) - f);
    if (d < a) { b = a; a = d; id = h1(c + 17.0); } else if (d < b) b = d;
  }
  return vec3(a, b - a, id);
}`;

/** Height 0–1, tone (0.5 = the paint's own), gloss. */
const RECIPES = /* glsl */ `
vec3 plaster(vec2 uv) {
  vec2 bend = vec2(fbm(uv, 4.0), fbm(uv + 0.37, 4.0)) - 0.5;
  float waves = fbm(uv + bend * 0.12, 6.0);
  float trowel = noise(vec2(uv.x * 9.0 + bend.x * 5.0, uv.y * 46.0 + bend.y * 16.0), 46.0 * 0.0 + 4096.0);
  float swipe = fbm(uv * vec2(1.0, 1.0) + bend * 0.5, 16.0);
  float sand = noise(uv * 420.0, 420.0) * 0.6 + noise(uv * 210.0, 210.0) * 0.4;
  float h = 0.52 + 0.34 * (waves - 0.5) + 0.2 * (swipe - 0.5) + 0.12 * (sand - 0.5);
  float tone = 0.5 + 0.12 * (waves - 0.5) + 0.05 * (sand - 0.5);
  // Cracks run where the render has shrunk, only in some places.
  vec3 c = cells(uv + bend * 0.09, 5.0);
  float crack = (1.0 - smoothstep(0.004, 0.018, c.y)) * smoothstep(0.52, 0.62, fbm(uv + 0.2, 3.0));
  h -= crack * 0.3;
  tone -= crack * 0.2;
  // Paint has come off in flakes and shows the cement below.
  float edge = fbm(uv + 0.71, 9.0) + 0.05 * (sand - 0.5);
  float flake = smoothstep(0.685, 0.695, edge);
  float rim = smoothstep(0.66, 0.685, edge) - flake;
  h -= flake * 0.16;
  tone += rim * 0.03 - flake * 0.13;
  return vec3(h, tone, mix(0.34 - 0.1 * sand, 0.08, flake));
}
vec3 concrete(vec2 uv) {
  float board = floor(uv.y * 8.0), y = fract(uv.y * 8.0);
  float lift = h1(vec2(board, 3.0));
  float grain = noise(vec2(uv.x * 14.0, uv.y * 220.0) + lift * 40.0, 4096.0);
  float cloud = fbm(uv, 5.0), sand = noise(uv * 380.0, 380.0);
  float h = 0.55 + 0.14 * (lift - 0.5) + 0.05 * (grain - 0.5) + 0.12 * (cloud - 0.5) + 0.1 * (sand - 0.5);
  float seam = 1.0 - smoothstep(0.0, 0.035, min(y, 1.0 - y));
  h += seam * 0.1 * (h1(vec2(board, 9.0)) - 0.3);
  float tone = 0.5 + 0.2 * (cloud - 0.5) + 0.06 * (lift - 0.5) + 0.04 * (sand - 0.5);
  // Air bubbles that sat against the shuttering.
  vec3 c = cells(uv, 46.0), d = cells(uv + 0.31, 19.0);
  float pit = step(0.72, c.z) * (1.0 - smoothstep(0.08, 0.2, c.x)) + step(0.8, d.z) * (1.0 - smoothstep(0.06, 0.13, d.x));
  h -= pit * 0.34;
  tone -= pit * 0.2;
  return vec3(h, tone - seam * 0.04, 0.2 + 0.12 * cloud);
}
vec3 asphalt(vec2 uv) {
  float worn = fbm(uv, 4.0);
  vec3 a = cells(uv, 96.0), b = cells(uv + 0.43, 170.0);
  // Broken stone set in bitumen: flat tops polished by tyres, dark gaps between.
  float big = smoothstep(0.02, 0.22, a.y) * step(0.34, a.z), small = smoothstep(0.02, 0.26, b.y);
  float h = 0.3 + 0.44 * big * (0.7 + 0.3 * a.z) + 0.2 * small * (1.0 - big);
  h += 0.12 * (worn - 0.5) + 0.05 * (noise(uv * 500.0, 500.0) - 0.5);
  float stone = max(big, small * 0.6);
  float tone = 0.36 + stone * (0.09 + 0.2 * mix(b.z, a.z, big));
  tone += step(0.93, a.z) * big * 0.16; // a pale quartz here and there
  tone += 0.1 * (worn - 0.5);
  vec2 bend = vec2(worn, fbm(uv + 0.6, 4.0)) - 0.5;
  float crack = (1.0 - smoothstep(0.003, 0.014, cells(uv + bend * 0.16, 3.0).y)) * smoothstep(0.55, 0.6, fbm(uv + 0.8, 2.0));
  h -= crack * 0.5;
  tone -= crack * 0.13;
  return vec3(h, tone, 0.22 + 0.34 * big * a.z + 0.1 * (1.0 - stone));
}
vec3 soil(vec2 uv) {
  float lumps = fbm(uv, 5.0), fine = fbm(uv + 0.5, 40.0), sand = noise(uv * 360.0, 360.0);
  float h = 0.4 + 0.5 * (lumps - 0.5) + 0.2 * (fine - 0.5) + 0.07 * (sand - 0.5);
  float tone = 0.5 + 0.18 * (lumps - 0.5) + 0.12 * (fine - 0.5) + 0.05 * (sand - 0.5);
  vec3 a = cells(uv, 38.0), b = cells(uv + 0.2, 90.0);
  float stones = step(0.86, a.z) * (1.0 - smoothstep(0.16, 0.34, a.x));
  float grit = step(0.74, b.z) * (1.0 - smoothstep(0.16, 0.36, b.x));
  h += stones * 0.34 * sqrt(max(0.0, 1.0 - a.x * 2.6)) + grit * 0.1;
  tone += stones * (h1(vec2(a.z * 91.0, 2.0)) - 0.35) * 0.3 + grit * (b.z - 0.86) * 0.9;
  return vec3(h, tone, 0.1 + stones * 0.18);
}`;

const uniforms = { uSurfaces: { value: null as THREE.Texture | null } };

/** Which surface, and how much of it (0 on glass); a wall shader may set them per pixel. */
const STATE = /* glsl */ `
int gSurface = SURFACE;
float gSurfaceOn = SURFACE_ON;
float gGloss = 0.0;`;

const READ = /* glsl */ `
uniform highp sampler2DArray uSurfaces;
const float surfaceTile[${TILE.length}] = float[](${TILE.map((v) => v.toFixed(2)).join(', ')});
void surfaceDetail(inout vec3 colour, inout vec3 normalView, vec3 at) {
  vec3 n = transformNormalByInverseViewMatrix(normalView, viewMatrix);
  vec3 side = abs(n);
  vec3 tx, ty;
  vec2 p;
  if (side.y > side.x && side.y > side.z) { p = at.xz; tx = vec3(1, 0, 0); ty = vec3(0, 0, 1); }
  else if (side.x > side.z) { p = vec2(at.z, at.y); tx = vec3(0, 0, 1); ty = vec3(0, 1, 0); }
  else { p = vec2(at.x, at.y); tx = vec3(1, 0, 0); ty = vec3(0, 1, 0); }
  float layer = float(gSurface), size = surfaceTile[gSurface];
  vec2 gx = dFdx(p), gy = dFdy(p);
  if (gSurfaceOn < 0.01) return;
  // Two lays of the same surface, turned and scaled, mixed in patches: no visible repeat.
  const mat2 turn = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  float scale2 = 1.0 / (size * 1.37);
  bool level = side.y > 0.7;
  vec4 a = textureGrad(uSurfaces, vec3(p / size, layer), gx / size, gy / size);
  vec2 q = level ? turn * p : p + vec2(0.37 * size, 0.61 * size);
  vec2 qx = level ? turn * gx : gx, qy = level ? turn * gy : gy;
  vec4 b = textureGrad(uSurfaces, vec3(q * scale2, layer), qx * scale2, qy * scale2);
  vec2 bn = b.rg - 0.5;
  if (level) bn = bn * turn;
  float patchy = textureGrad(uSurfaces, vec3(p / 19.0, 0.0), gx / 19.0, gy / 19.0).b;
  float pick = smoothstep(0.47, 0.53, patchy);
  vec2 bump = mix(a.rg - 0.5, bn, pick) * 2.0;
  float tone = mix(a.b, b.b, pick) * 2.0;
  gGloss = mix(a.a, b.a, pick) * gSurfaceOn;
  // Metres-wide change: sun on one part, repairs, years of dust.
  float wide = textureGrad(uSurfaces, vec3(p / 47.0 + 0.3, 3.0), gx / 47.0, gy / 47.0).b;
  colour *= mix(1.0, tone * (1.0 + 1.1 * (patchy - 0.5) + 1.3 * (wide - 0.5)), gSurfaceOn);
  if (gSurface == 2) {
    // Seen from a few metres: repairs, tar-filled cracks and the grey of worn wheel tracks.
    vec4 far = textureGrad(uSurfaces, vec3(p / 9.0, 3.0), gx / 9.0, gy / 9.0);
    vec4 old = textureGrad(uSurfaces, vec3(turn * p / 31.0, 0.0), turn * gx / 31.0, turn * gy / 31.0);
    colour *= 1.0 + 0.55 * (far.b - 0.5) + 1.3 * (old.b - 0.5);
    float tar = smoothstep(0.05, 0.14, length(old.rg - 0.5)) * smoothstep(0.49, 0.45, old.b);
    colour *= 1.0 - 0.16 * tar;
    // Dust from the verges takes the blue out of it.
    #ifdef SURFACE_WORN
      // Road paint: tyres scrub it off the stones, and it goes first where most of them pass.
      float rub = 0.5 * (a.b + b.b) + 0.55 * (old.b - 0.5) + 0.5 * (far.b - 0.5);
      colour = mix(colour * vec3(0.78, 0.76, 0.71), vec3(0.17, 0.162, 0.148) * tone, smoothstep(0.52, 0.38, rub) * 0.92);
    #else
      colour = mix(colour, dot(colour, vec3(0.3, 0.55, 0.15)) * vec3(1.08, 1.0, 0.88), 0.75);
    #endif
    gGloss *= 1.0 + 1.5 * (old.b - 0.5);
  }
  if (side.y < 0.5) {
    // Paint fades to a chalkier colour in a few summers.
    float grey = dot(colour, vec3(0.3, 0.55, 0.15));
    colour = mix(colour, mix(vec3(grey), colour, 0.78) + 0.012, gSurfaceOn);
    // The monsoon runs down every wall and leaves its soot and moss.
    float run = textureGrad(uSurfaces, vec3(p.x / 5.0, p.y / 34.0, 3.0), vec2(gx.x / 5.0, gx.y / 34.0), vec2(gy.x / 5.0, gy.y / 34.0)).b;
    float soot = smoothstep(0.52, 0.6, run) * gSurfaceOn;
    colour = mix(colour, colour * vec3(0.6, 0.58, 0.52), soot * 0.6);
    float splash = (1.0 - smoothstep(0.1, 0.9 + 3.0 * (patchy - 0.5), at.y)) * gSurfaceOn;
    colour = mix(colour, vec3(0.27, 0.22, 0.165) * tone, splash * 0.5);
  }
  vec3 bent = normalize(n + (tx * bump.x + ty * bump.y) * gSurfaceOn);
  normalView = normalize((viewMatrix * vec4(bent, 0.0)).xyz);
}`;

let patched = false;
function patch() {
  if (patched) return;
  patched = true;
  THREE.ShaderChunk.common += `\n#ifdef SURFACE\n${STATE}\n#endif\n`;
  THREE.ShaderChunk.bumpmap_pars_fragment += `\n#ifdef SURFACE\n${READ}\n#endif\n`;
  THREE.ShaderChunk.normal_fragment_maps += /* glsl */ `
#ifdef SURFACE
  surfaceDetail( diffuseColor.rgb, normal, cameraPosition - transformDirectionByInverseViewMatrix( vViewPosition, viewMatrix ) * length( vViewPosition ) );
  #ifdef STANDARD
    roughnessFactor = mix( roughnessFactor, clamp( 1.0 - gGloss * 1.1, 0.3, 1.0 ), gSurfaceOn );
  #endif
#endif`;
}

/** Bakes the library; call once, when there is a renderer. */
export function bakeSurfaces(renderer: THREE.WebGLRenderer): THREE.WebGLArrayRenderTarget {
  patch();
  const n = TILE.length;
  const heights = new THREE.WebGLRenderTarget(SIZE, SIZE, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
  });
  const library = new THREE.WebGLArrayRenderTarget(SIZE, SIZE, n, {
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()),
  });
  const vertexShader = /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const flat = { depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader };
  const which = { value: 0 };
  const make = new THREE.ShaderMaterial({
    ...flat,
    uniforms: { which },
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform int which;
      varying vec2 vUv;
      ${NOISE}
      ${RECIPES}
      void main() {
        vec3 s = which == 0 ? plaster(vUv) : which == 1 ? concrete(vUv) : which == 2 ? asphalt(vUv) : soil(vUv);
        gl_FragColor = vec4(s, 1.0);
      }`,
  });
  const steep = { value: 1 };
  const finish = new THREE.ShaderMaterial({
    ...flat,
    uniforms: { tHeight: { value: heights.texture }, steep },
    fragmentShader: /* glsl */ `
      uniform sampler2D tHeight;
      uniform float steep;
      varying vec2 vUv;
      void main() {
        const float e = 1.0 / ${SIZE.toFixed(1)};
        vec3 s = texture2D(tHeight, vUv).rgb;
        float dx = texture2D(tHeight, vUv + vec2(e, 0.0)).r - texture2D(tHeight, vUv - vec2(e, 0.0)).r;
        float dy = texture2D(tHeight, vUv + vec2(0.0, e)).r - texture2D(tHeight, vUv - vec2(0.0, e)).r;
        vec2 slope = -vec2(dx, dy) * steep;
        slope /= sqrt(1.0 + dot(slope, slope));
        gl_FragColor = vec4(slope * 0.5 + 0.5, clamp(s.g, 0.0, 1.0), clamp(s.b, 0.0, 1.0));
      }`,
  });
  const quad = new FullScreenQuad();
  const before = renderer.getRenderTarget();
  for (let k = 0; k < n; k++) {
    which.value = k;
    steep.value = (RELIEF[k]! * SIZE) / (2 * TILE[k]!);
    quad.material = make;
    renderer.setRenderTarget(heights);
    quad.render(renderer);
    quad.material = finish;
    renderer.setRenderTarget(library, k);
    library.texture.generateMipmaps = k === n - 1; // once, when every layer is there
    quad.render(renderer);
  }
  renderer.setRenderTarget(before);
  heights.dispose();
  make.dispose();
  finish.dispose();
  quad.dispose();
  uniforms.uSurfaces.value = library.texture;
  return library;
}

/** What a mesh is made of, from its name; null for what brings its own look or moves about. */
export function surfaceOf(path: string): Surface | null {
  if (
    /people|moving|parked|motorbike|tree|leaves|shrub|bush|flower|festival|market|water|glaz|\bsigns?\b|lamp|screen/i.test(
      path,
    )
  )
    return null;
  if (/north|outskirts|Budhi|skyline|countryside/i.test(path)) return null;
  if (/^roads$|lane asphalt|carriageway|crossing paint|zebra|arrows$/i.test(path)) return 'asphalt';
  if (/^town-ground$|gravel verge/i.test(path)) return 'soil';
  if (
    /footway|curb|drain walls|median beds|utility poles$|poles$|stair-towers|parapet|walk round|rubble/i.test(
      path,
    )
  )
    return 'concrete';
  if (/masonry|houses\/buildings|house-boxes|structure|kids_house$|inner|police|paint$/i.test(path))
    return 'plaster';
  return null;
}

const swapped = new WeakMap<THREE.Material, THREE.Material>();

/** The same material, able to shine: roads and walls glint towards the sun. */
function glossy(from: THREE.Material): THREE.Material {
  if (!(from instanceof THREE.MeshLambertMaterial)) return from;
  let to = swapped.get(from);
  if (!to) {
    const m = new THREE.MeshStandardMaterial({
      color: from.color,
      map: from.map,
      vertexColors: from.vertexColors,
      side: from.side,
      transparent: from.transparent,
      opacity: from.opacity,
      depthWrite: from.depthWrite,
      polygonOffset: from.polygonOffset,
      polygonOffsetFactor: from.polygonOffsetFactor,
      polygonOffsetUnits: from.polygonOffsetUnits,
      alphaTest: from.alphaTest,
      emissive: from.emissive,
      emissiveIntensity: from.emissiveIntensity,
      roughness: 0.9,
      metalness: 0,
    });
    m.name = from.name;
    m.userData.wasMatt = true;
    m.defines = { ...m.defines, ...from.defines };
    m.onBeforeCompile = from.onBeforeCompile;
    m.customProgramCacheKey = () => `${from.customProgramCacheKey()}-glossy`;
    swapped.set(from, (to = m));
  }
  return to;
}

/** Lay the library over everything built or paved under `root`, or only over one `part` of it. */
export function dressSurfaces(root: THREE.Object3D, part = root) {
  part.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const names: string[] = [];
    for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent)
      if (p.name) names.unshift(p.name);
    if (o.name === 'roadside puddles') o.visible = false; // wet ground has its own (groundShading.ts)
    const kind = surfaceOf(names.join('/'));
    if (!kind) return;
    const mat = glossy(o.material as THREE.Material);
    o.material = mat;
    if (mat.defines?.SURFACE !== undefined) return;
    // Signs, shutters and doors are painted smooth: only a trace of what is under the paint.
    const on = names.at(-1)!.endsWith('paint') ? '0.3' : '1.0';
    mat.defines = { ...mat.defines, SURFACE: SURFACE[kind], SURFACE_ON: on };
    if (/crossing paint|zebra|arrows$/i.test(names.at(-1)!)) mat.defines.SURFACE_WORN = '';
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey.bind(mat);
    mat.customProgramCacheKey = () => `${key()}-surface`;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
    };
    mat.needsUpdate = true;
  });
}
