import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { asset } from '../kit/asset';
import { ROAD_WEAR } from './groundShading';

/**
 * What things are made of, up close: trowelled plaster, shuttered concrete, old asphalt, the
 * dusty gravel beside it and hand-made brick. Each is a tile that was built stone by stone in
 * Blender and photographed from above (pipeline/blender/tiles.py). They come as two pictures
 * which arrive after the city has opened; until then surfaces are plain. Materials that name a
 * SURFACE get it laid over them in world space, on the side they face, tinted by their own
 * colour.
 */

export const SURFACE = { plaster: 0, concrete: 1, asphalt: 2, soil: 3, brick: 4 } as const;
export type Surface = keyof typeof SURFACE;

const SIZE = 1024;
/** Metres one tile covers (tiles.py). */
const TILE = [2.6, 2.4, 1.8, 2.4, 1.92];
/** Gloss of the hollows, and how much more there is on top. */
const GLOSS = [
  [0.2, 0.12],
  [0.14, 0.14],
  [0.14, 0.34],
  [0.02, 0.1],
  [0.06, 0.1],
];
/** A layer of the relief library that holds clouds: change over metres, not over millimetres. */
const CLOUD = TILE.length;

const uniforms = {
  uSkins: { value: null as THREE.Texture | null },
  uRelief: { value: null as THREE.Texture | null },
};

const NOISE = /* glsl */ `
float h1(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = h1(mod(i, per)), b = h1(mod(i + vec2(1, 0), per));
  float c = h1(mod(i + vec2(0, 1), per)), d = h1(mod(i + vec2(1, 1), per));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 uv, float per) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { v += a * noise(uv * per + float(i) * 7.0, per); per *= 2.0; a *= 0.5; }
  return clamp((v / 0.98 - 0.5) * 1.5 + 0.5, 0.0, 1.0);
}`;

/**
 * Which surface, and how much of it (0 on glass); a wall shader may set them per pixel, and
 * say where on the wall it is, so that courses of brick run along it.
 */
const STATE = /* glsl */ `
int gSurface = SURFACE;
float gSurfaceOn = SURFACE_ON;
float gGloss = 0.0;
bool gPlaned = false;
vec2 gPlane = vec2(0.0);`;

const floats = (list: readonly number[]) => list.map((v) => v.toFixed(2)).join(', ');
const READ = /* glsl */ `
uniform highp sampler2DArray uSkins;
uniform highp sampler2DArray uRelief;
const float surfaceTile[${TILE.length}] = float[](${floats(TILE)});
const float glossLow[${TILE.length}] = float[](${floats(GLOSS.map((g) => g[0]!))});
const float glossHigh[${TILE.length}] = float[](${floats(GLOSS.map((g) => g[1]!))});
/** Clouds are soft: the plain read of the right size will do, at a fraction of the price. */
vec4 cloud(vec2 p, float px, float size) {
  return textureLod(uRelief, vec3(p / size, ${CLOUD}.0), log2(max(px * ${SIZE}.0 / size, 1.0)));
}
/**
 * Colour against the average of the tile, slope and height. px: metres a pixel covers across
 * the view; gx and gy only count where it covers much more along it.
 */
void lay(int which, vec2 p, vec2 gx, vec2 gy, float px, bool slant, bool turned, out vec3 skin, out vec3 relief) {
  // The second lay is turned (never on a wall, where boards and courses are level) and shifted.
  const mat2 turn = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  float size = surfaceTile[which];
  if (turned) { p = turn * p; gx = turn * gx; gy = turn * gy; size *= 1.23; }
  vec3 at = vec3(p / size, float(which));
  vec3 s;
  if (slant) {
    s = textureGrad(uSkins, at, gx / size, gy / size).rgb;
    relief = textureGrad(uRelief, at, gx / size, gy / size).rgb;
  } else {
    float lod = log2(max(px * ${SIZE}.0 / size, 1.0));
    s = textureLod(uSkins, at, lod).rgb;
    relief = textureLod(uRelief, at, lod).rgb;
  }
  skin = s * s * 4.0;
  if (which == 3) skin *= sqrt(skin); // trodden, the grit stands out from the dust
  relief.rg = relief.rg * 2.0 - 1.0;
  if (turned) relief.rg = relief.rg * turn;
}
#ifdef ROAD_EDGE
${ROAD_WEAR}
#endif
void surfaceDetail(inout vec3 colour, inout vec3 normalView, vec3 at) {
  vec3 n = transformNormalByInverseViewMatrix(normalView, viewMatrix);
  vec3 side = abs(n);
  vec3 tx, ty = vec3(0, 1, 0);
  vec2 p;
  bool level = side.y > side.x && side.y > side.z;
  if (level) { p = at.xz; tx = vec3(1, 0, 0); ty = vec3(0, 0, 1); }
  else if (side.x > side.z) { p = vec2(at.z, at.y); tx = vec3(0, 0, 1); }
  else { p = vec2(at.x, at.y); tx = vec3(1, 0, 0); }
  if (gPlaned) { p = gPlane; tx = normalize(vec3(n.z, 0.0, -n.x)); }
  vec2 gx = dFdx(p), gy = dFdy(p);
  if (gSurfaceOn < 0.01) return;
  // The spot of surface under a pixel is an ellipse: its long and its short side, in metres.
  float wideSide = sqrt(max(max(dot(gx, gx), dot(gy, gy)), 1e-9));
  float px = max(abs(gx.x * gy.y - gx.y * gy.x) / wideSide, wideSide * 0.25);
  bool slant = wideSide > px * 1.6;
  vec4 near = cloud(p, wideSide, 23.0);
  vec4 wide = cloud(p + 7.0, wideSide, 71.0);
  // Two lays of the same surface in patches: no visible repeat.
  float pick = gSurface == 4 ? 0.0 : smoothstep(0.47, 0.53, near.g);
  vec3 skin = vec3(1.0), relief = vec3(0.0, 0.0, 0.5);
  // Where a pixel covers more than the largest stone there is only the average to see.
  float seen = 1.0 - smoothstep(0.13, 0.2, px);
  if (seen > 0.0) {
    vec3 skin2, relief2;
    vec2 shift = level ? vec2(0.0) : vec2(0.37, 0.5) * surfaceTile[gSurface];
    if (pick < 0.99) lay(gSurface, p, gx, gy, px, slant, false, skin, relief);
    if (pick > 0.01) {
      lay(gSurface, p + shift, gx, gy, px, slant, level, skin2, relief2);
      if (pick > 0.99) { skin = skin2; relief = relief2; }
      else { skin = mix(skin, skin2, pick); relief = mix(relief, relief2, pick); }
    }
    skin = mix(vec3(1.0), skin, seen);
    relief = mix(vec3(0.0, 0.0, 0.5), relief, seen);
  }
  float gloss = glossLow[gSurface] + glossHigh[gSurface] * relief.b;
  float on = gSurfaceOn;
  #ifdef GROUND_KIND
    on *= 1.0 - 0.6 * gLawn; // grass hides the grit
  #endif
  // Metres-wide change: repairs, damp, years of dust.
  colour *= mix(vec3(1.0), skin * (1.0 + 0.34 * (near.r - 0.5) + 0.3 * (wide.r - 0.5)), on);
  if (gSurface == 2) {
    #ifdef SURFACE_WORN
      // Road paint: tyres scrub it off the stones, and it goes first where most of them pass.
      float rub = relief.b + 0.9 * (near.r - 0.5) + 0.7 * (cloud(p, wideSide, 5.0).r - 0.5);
      colour = mix(colour * vec3(0.78, 0.76, 0.71), vec3(0.135, 0.128, 0.116) * skin, smoothstep(0.62, 0.42, rub) * 0.92);
    #endif
    #ifdef ROAD_EDGE
      roadWear(colour, relief, gloss, skin, p, gx, gy, wideSide, px, slant);
    #endif
  }
  if (!level) {
    // The monsoon runs down every wall and leaves its soot and moss.
    float run = textureLod(uRelief, vec3(p.x / 7.0, p.y / 60.0, ${CLOUD}.0), log2(max(px * ${(SIZE / 7).toFixed(1)}, 1.0))).r;
    float soot = smoothstep(0.55, 0.78, run) * on;
    colour = mix(colour, colour * vec3(0.55, 0.53, 0.47), soot * 0.7);
    float splash = (1.0 - smoothstep(0.1, 0.9 + 1.6 * (near.r - 0.5), at.y)) * on;
    colour = mix(colour, vec3(0.27, 0.22, 0.165) * skin, splash * 0.5);
  }
  gGloss = gloss * on;
  vec3 bent = normalize(n + (tx * relief.x + ty * relief.y) * on);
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

/** The tiles as they lie in the two pictures, under each other. */
async function picture(name: string) {
  const res = await fetch(asset(`/textures/${name}.webp`));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const bitmap = await createImageBitmap(await res.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  const tex = new THREE.Texture(bitmap);
  tex.generateMipmaps = tex.flipY = false;
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** The library; make it once, when there is a renderer. Its pictures come when they come. */
export function loadSurfaces(renderer: THREE.WebGLRenderer): { dispose: () => void } {
  patch();
  const n = TILE.length;
  const library = (layers: number) =>
    new THREE.WebGLArrayRenderTarget(SIZE, SIZE, layers, {
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      anisotropy: Math.min(4, renderer.capabilities.getMaxAnisotropy()),
    });
  const skins = library(n);
  const relief = library(n + 1);
  const quad = new FullScreenQuad();
  const draw = (to: THREE.WebGLArrayRenderTarget, from: string, tex: THREE.Texture | null) => {
    const layer = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      uniforms: { layer, tex: { value: tex } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform highp sampler2D tex;
        uniform int layer;
        ${from}`,
    });
    quad.material = mat;
    const before = renderer.getRenderTarget();
    const layers = to.texture.image.depth;
    for (let k = 0; k < layers; k++) {
      layer.value = k;
      renderer.setRenderTarget(to, k);
      to.texture.generateMipmaps = k === layers - 1; // once, when every layer is there
      quad.render(renderer);
    }
    renderer.setRenderTarget(before);
    mat.dispose();
  };
  const plain = 'void main() { gl_FragColor = vec4(0.5, 0.5, 0.5, 1.0); }';
  // Upright in the picture is upright on the wall: its first row is the top of the tile.
  const tile = `gl_FragColor = texelFetch(tex, ivec2(gl_FragCoord.x, ${SIZE} * (layer + 1) - 1 - int(gl_FragCoord.y)), 0);`;
  const clouds = `if (layer == ${CLOUD}) {
      vec2 uv = gl_FragCoord.xy / ${SIZE}.0;
      gl_FragColor = vec4(fbm(uv, 4.0), fbm(uv + 0.37, 3.0), fbm(uv + 0.71, 9.0), 1.0);
      return;
    }`;
  draw(skins, plain, null);
  draw(relief, `${NOISE}\nvoid main() { ${clouds} gl_FragColor = vec4(0.5, 0.5, 0.5, 1.0); }`, null); // prettier-ignore
  uniforms.uSkins.value = skins.texture;
  uniforms.uRelief.value = relief.texture;
  let gone = false;
  void Promise.all([picture('skins'), picture('relief')])
    .then(([a, b]) => {
      if (!gone) {
        draw(skins, `void main() { ${tile} }`, a);
        draw(relief, `${NOISE}\nvoid main() { ${clouds} ${tile} }`, b);
      }
      for (const t of [a, b]) {
        (t.image as ImageBitmap).close();
        t.dispose();
      }
      quad.dispose();
    })
    .catch((e: unknown) => console.warn('No surface pictures; walls and roads stay plain.', e));
  return {
    dispose: () => {
      gone = true;
      skins.dispose();
      relief.dispose();
    },
  };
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
  if (
    /^roads$|asphalt lanes$|lane asphalt|carriageway|crossing paint|zebra|lane lines|arrows$/i.test(
      path,
    )
  )
    return 'asphalt';
  if (/^town-ground\b|earth lanes$|gravel verge/i.test(path)) return 'soil';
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
    // Dust does not shine, and the ground fills half the picture: the plain light will do.
    const mat = kind === 'soil' ? (o.material as THREE.Material) : glossy(o.material as THREE.Material); // prettier-ignore
    o.material = mat;
    if (mat.defines?.SURFACE !== undefined) return;
    // Signs, shutters and doors are painted smooth: only a trace of what is under the paint.
    const on = names.at(-1)!.endsWith('paint') ? '0.3' : '1.0';
    mat.defines = { ...mat.defines, SURFACE: SURFACE[kind], SURFACE_ON: on };
    if (/crossing paint|zebra|lane lines|arrows$/i.test(names.at(-1)!))
      mat.defines.SURFACE_WORN = '';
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
