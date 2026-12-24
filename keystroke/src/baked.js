// Loads the sets made in art/ and lights them with light that was worked out beforehand.
//
// A path tracer computed how light bounces around each set and saved the answer as pictures, one per
// time of day. Drawing them costs almost nothing, so the rooms can look real and still run smoothly.
import { THREE } from './util.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

const BASE = new URL('../models/', import.meta.url);
const loader = new GLTFLoader();

/** `small` halves the bigger pictures, for devices with little graphics memory. */
export const budget = { small: false };

/** Reads a file and says how far along it is, from 0 to 1, when the server gives the size. */
async function read(r, onProgress) {
  const total = +r.headers.get('content-length');
  if (!onProgress || !total || !r.body || r.headers.get('content-encoding')) return r.arrayBuffer();
  const parts = [];
  let got = 0;
  const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  return new Blob(parts).arrayBuffer();
}
const PICTURES = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'];
async function shrink(texture, most) {
  const { width: w, height: h } = texture.image;
  if (Math.max(w, h) <= most) return;
  const k = most / Math.max(w, h);
  const old = texture.image;
  texture.image = await createImageBitmap(old, {
    resizeWidth: Math.round(w * k),
    resizeHeight: Math.round(h * k),
    resizeQuality: 'high',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  old.close?.();
  texture.needsUpdate = true;
}

export async function loadModel(name, onProgress) {
  const r = await fetch(new URL(`${name}.glb`, BASE));
  if (!r.ok) throw new Error(`${name} did not load`);
  const { scene } = await loader.parseAsync(await read(r, onProgress), BASE.href);
  if (budget.small) {
    const all = new Set();
    scene.traverse((o) => o.isMesh && PICTURES.forEach((k) => all.add(o.material[k])));
    // several textures can share one picture
    const seen = new Map();
    for (const t of all) {
      if (!t?.image) continue;
      const old = t.image;
      if (seen.has(old)) t.image = seen.get(old);
      else {
        await shrink(t, 512).catch(() => {});
        seen.set(old, t.image);
      }
      t.needsUpdate = true;
    }
  }
  return scene;
}
export const loadData = async (name) => (await fetch(new URL(`${name}.json`, BASE))).json();

/** A picture used as numbers (light, height…) or as colour. */
export async function loadPicture(file, { colour = false, repeat = false, flip = false } = {}) {
  const r = await fetch(new URL(file, BASE));
  if (!r.ok) throw new Error(`${file} did not load`);
  const bitmap = await createImageBitmap(await r.blob(), {
    imageOrientation: flip ? 'flipY' : 'none',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const t = new THREE.Texture(bitmap);
  t.flipY = false;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (budget.small) await shrink(t, 2048).catch(() => {});
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** A full-circle picture of a room, stored like the baked light, as something to reflect. */
export async function loadReflection(pmrem, file, top) {
  const r = await fetch(new URL(file, BASE));
  const bitmap = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
  const { width: w, height: h } = bitmap;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(bitmap, 0, 0);
  const raw = g.getImageData(0, 0, w, h).data;
  const table = Array.from({ length: 256 }, (_, i) =>
    THREE.DataUtils.toHalfFloat((i / 255) ** 2.2 * top),
  );
  const half = new Uint16Array(raw.length);
  for (let i = 0; i < raw.length; i++) half[i] = i % 4 === 3 ? 15360 : table[raw[i]];
  const t = new THREE.DataTexture(half, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.flipY = true;
  t.needsUpdate = true;
  const out = pmrem.fromEquirectangular(t).texture;
  t.dispose();
  return out;
}

/**
 * A mesh's shape in the units of its set. Files store positions as small whole numbers, which have
 * to become ordinary ones before they can be moved.
 */
export function plain(mesh) {
  const g = mesh.geometry.clone();
  for (const name of ['position', 'normal']) {
    const a = g.attributes[name];
    if (!a) continue;
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) out.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  g.applyMatrix4(mesh.matrixWorld);
  mesh.geometry = g;
  return g;
}

/** Switches shared by every baked material in one set. */
export const lightRig = () => ({
  night: { value: 0 }, // 0 is the first light picture, 1 the second
  gain: { value: 1 },
  time: { value: 0 },
  leaves: { value: 0 }, // how much the leaves outside move in the sunlight
  // rings of radio running over everything
  waveAt: { value: new THREE.Vector3() },
  wave: { value: new THREE.Vector4(0, 0, 0, 0) },
  waveTint: { value: new THREE.Color('#7fe3ff') },
});

/**
 * Teaches a standard material to take its light from pictures.
 * `a` and `b` are { map, top }: the light, and the brightness that pure white stands for.
 */
export function bake(material, rig, a, b = a, { soft = 0, extra = '' } = {}) {
  const uniforms = {
    ...rig,
    lightA: { value: a.map },
    lightB: { value: b.map },
    tops: { value: new THREE.Vector2(a.top, b.top) },
  };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 uv1; varying vec2 vLight; varying vec3 vRoom;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vLight = uv1;
        vRoom = (roomFrom * modelMatrix * vec4(transformed, 1.)).xyz;`,
      )
      .replace('void main()', 'uniform mat4 roomFrom;\nvoid main()');
    s.uniforms.roomFrom = rig.roomFrom;
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vLight; varying vec3 vRoom;
        uniform sampler2D lightA, lightB; uniform vec2 tops; uniform float night, gain, time, leaves;
        uniform vec3 waveAt, waveTint; uniform vec4 wave;
        vec3 bakedLight(){
          vec3 l = vec3(0.);
          if (night < .999) {
            vec3 d = pow(texture2D(lightA, vLight).rgb, vec3(2.2)) * tops.x;
            // only direct sun is this bright; let the leaves outside sway in it
            float direct = smoothstep(1.6, 5., d.r) * leaves;
            if (direct > 0.) {
              vec2 p = vRoom.xy * 5. + vRoom.z * vec2(-3.2, 2.);
              p += vec2(sin(time * .7 + p.y), cos(time * .53 + p.x * 1.3)) * .22;
              float n = sin(p.x * 2.1 + sin(p.y * 1.7)) * sin(p.y * 2.6 + sin(p.x * 1.4 + time * .2));
              d *= 1. - direct * .55 * smoothstep(.05, .5, n);
            }
            l += d * (1. - night);
          }
          if (night > .001) l += pow(texture2D(lightB, vLight).rgb, vec3(2.2)) * tops.y * night;
          return l * gain;
        }`,
      )
      .replace(
        '#include <lights_fragment_maps>',
        `#include <lights_fragment_maps>
        vec3 baked = bakedLight();
        irradiance = baked * PI;
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          iblIrradiance = vec3(0.);
          // corners that get no light reflect none either
          radiance *= mix(${soft.toFixed(2)}, 1., smoothstep(0., .55, dot(baked, vec3(.333))));
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (wave.y > 0.) {
          // x: how far the pattern has moved, y: strength, z: ring spacing, w: how far it has got
          float d = distance(vRoom, waveAt);
          float ring = pow(.5 + .5 * cos((wave.x - d) / wave.z * 6.2832), 60.);
          float front = exp(-pow((d - wave.w) * 7., 2.)) * 1.6;
          totalEmissiveRadiance += waveTint * wave.y * (ring * step(d, wave.w) * smoothstep(.12, .3, d) * exp(-d * .85) + front * exp(-d * .5) * .5);
        }
        ${extra}`,
      );
  };
  material.customProgramCacheKey = () => `baked${soft}${extra}`;
  return material;
}

/** Copies what the file says about a surface into a material that can be baked. */
export function surface(from, changes = {}) {
  const m = new THREE.MeshStandardMaterial({
    name: from.name,
    color: from.color,
    map: from.map,
    normalMap: from.normalMap,
    roughness: from.roughness,
    roughnessMap: from.roughnessMap,
    metalness: from.metalness,
    metalnessMap: from.metalnessMap,
    emissive: from.emissive,
    emissiveMap: from.emissiveMap,
    side: from.side,
    alphaTest: from.alphaTest,
    transparent: from.transparent && !from.alphaTest,
    opacity: from.opacity,
  });
  if (from.normalScale) m.normalScale.copy(from.normalScale);
  return Object.assign(m, changes);
}
