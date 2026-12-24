// Your words leave the page, turn into numbers nobody else can read, and are packed into a block.
import { THREE, canvas, canvasTexture, loft, roundRect, random, lerp, FONT } from '../util.js';
import { ease } from './kit.js';

const CELL = 128;
const SIDE = 0.0135; // one tile, in metres
const MAX = 96;

export function createSeal() {
  const group = new THREE.Group(); // lives in the room, in metres
  const r = (s, z) => ({ pts: roundRect(SIDE - s, SIDE - s, 0.0026 - s * 0.4, 4), z });
  const geo = loft(
    [
      r(0.0008, -0.0016),
      r(0.0002, -0.0013),
      r(0, -0.0008),
      r(0, 0.0008),
      r(0.0002, 0.0013),
      r(0.0008, 0.0016),
    ],
    true,
  );
  // close the back as well
  {
    const n = 20;
    const idx = [...geo.index.array];
    const p = [...geo.attributes.position.array];
    const c = p.length / 3;
    p.push(0, 0, -0.0016);
    for (let i = 0; i < n; i++) idx.push(((i + 1) % n) + 0, i, c);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setIndex(idx);
    geo.deleteAttribute('normal'); // the old list is one short
    geo.computeVertexNormals();
  }
  const cell = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  geo.setAttribute('cell', cell);
  const atlas = canvas(CELL * 16, CELL * 12);
  const tex = canvasTexture(atlas);
  const uniforms = { atlas: { value: tex }, heat: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.35, envMapIntensity: 1.1 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 cell; varying vec2 vTile; varying vec2 vCell; varying float vFront;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTile = position.xy / ${SIDE.toFixed(4)} + .5; vCell = cell; vFront = position.z;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vTile; varying vec2 vCell; varying float vFront; uniform sampler2D atlas; uniform float heat;',
      )
      .replace(
        '#include <map_fragment>',
        `bool front = vFront > 0.;
        float id = floor((front ? vCell.x : vCell.y) + .5);
        vec2 t = clamp(vTile, .02, .98); if (!front) t.x = 1. - t.x;
        vec2 at = (vec2(mod(id, 16.), 11. - floor(id / 16.)) + t) / vec2(16., 12.);
        vec4 ink = texture2D(atlas, at);
        diffuseColor.rgb = ink.rgb;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (front ? vec3(.12) : ink.rgb * (.25 + heat * 1.6)) * (front ? ink.rgb : vec3(1.));',
      );
  };
  const tiles = new THREE.InstancedMesh(geo, mat, MAX);
  tiles.frustumCulled = false;
  group.add(tiles);
  // the envelope: a glass block that closes round the numbers
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { power: { value: 0 }, time: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vN, vE; void main(){ vUv = uv; vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vE = -p.xyz; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vN, vE; uniform float power, time;
        void main(){ vec2 e = min(vUv, 1. - vUv); float edge = exp(-min(e.x, e.y) * 42.);
          float f = pow(1. - abs(dot(normalize(vN), normalize(vE))), 3.);
          float sweep = exp(-pow((fract(vUv.y * .5 + time * .25) - .5) * 14., 2.));
          vec3 c = vec3(.45, .95, 1.) * (edge * 2.2 + f * .5 + sweep * .12);
          gl_FragColor = vec4(c, (edge * .9 + f * .35 + .05) * power); }`,
    }),
  );
  group.add(box);

  let list = [];
  let layers = 1;
  const o = new THREE.Object3D();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const spin = new THREE.Quaternion();
  const qa = new THREE.Quaternion();
  return {
    group,
    /** `slots`: where each letter was on the glass; `bytes`: the sealed message */
    set(slots, bytes, glass) {
      const g = atlas.getContext('2d');
      g.fillStyle = '#fbfdfc';
      g.fillRect(0, 0, atlas.width, atlas.height);
      const n = Math.min(MAX, bytes.length);
      g.textAlign = 'center';
      list = Array.from({ length: n }, (_, i) => {
        const s = slots[i];
        const put = (id, words, paper, ink, size) => {
          const x = (id % 16) * CELL;
          const y = Math.floor(id / 16) * CELL;
          g.fillStyle = paper;
          g.fillRect(x, y, CELL, CELL);
          g.fillStyle = ink;
          g.font = `600 ${size}px ${FONT}`;
          g.fillText(words, x + CELL / 2, y + CELL * 0.5 + size * 0.34);
        };
        put(i, s ? s.char : '', '#fbfdfc', '#0d2126', 96);
        const byte = bytes[i];
        put(96 + i, byte.toString(16).padStart(2, '0').toUpperCase(), '#0f4a57', '#a9f4ff', 74);
        cell.setXY(i, i, 96 + i);
        const from = s ? new THREE.Vector3(s.at[0], s.at[1], 0.002) : null;
        return { from: from?.applyQuaternion(glass.quaternion).add(glass.position) ?? null };
      });
      cell.needsUpdate = true;
      tex.needsUpdate = true;
      layers = Math.ceil(n / 16);
      tiles.count = n;
    },
    /** `k`: 0 on the page, 1 lined up in the air, 2 turned into numbers, 3 packed */
    update(k, at, t, fade) {
      group.visible = fade > 0.001 && k > 0;
      if (!group.visible) return;
      const n = list.length;
      const cols = Math.min(12, Math.max(6, Math.ceil(Math.sqrt(n * 1.7))));
      const rows = Math.ceil(n / cols);
      const rnd = random(9);
      centre.copy(at);
      spin.setFromAxisAngle(a.set(0, 0, 1), Math.sin(t * 0.5) * 0.25 + ease(2.4, 3, k) * 0.7);
      qa.setFromAxisAngle(a.set(1, 0, 0), Math.PI / 2 - 0.18);
      spin.multiply(qa);
      list.forEach((l, i) => {
        const r1 = rnd();
        const r2 = rnd();
        const lift = ease(0.02 + (i / n) * 0.35, 0.62 + (i / n) * 0.35, k);
        const flip = ease(1.05 + r1 * 0.55, 1.4 + r1 * 0.55, k);
        const pack = ease(2.1 + r2 * 0.25, 2.75 + r2 * 0.25, k);
        // lined up in the air
        const col = i % cols;
        const row = Math.floor(i / cols);
        const gap = SIDE * 1.16;
        b.set((col - (cols - 1) / 2) * gap, ((rows - 1) / 2 - row) * gap, 0);
        b.z += Math.sin(t * 1.4 + i * 0.7) * 0.0012 * (1 - pack);
        // packed: layers of four by four
        const p = [i % 4, Math.floor(i / 4) % 4, Math.floor(i / 16)];
        c.set(
          (p[0] - 1.5) * SIDE * 1.04,
          (p[1] - 1.5) * SIDE * 1.04,
          (p[2] - (layers - 1) / 2) * 0.0066,
        );
        b.lerp(c, pack).applyQuaternion(spin).add(centre);
        const start = l.from;
        if (start) {
          a.copy(start).lerp(b, lift);
          a.y -= Math.sin(lift * Math.PI) * 0.06;
          o.scale.setScalar(ease(0, 0.12, k));
        } else {
          // the extra numbers a seal needs arrive from nowhere
          const come = ease(1.2 + r2 * 0.5, 1.6 + r2 * 0.5, k);
          a.copy(b);
          a.z += (1 - come) * 0.05;
          o.scale.setScalar(come);
        }
        o.position.copy(a);
        o.quaternion.copy(spin);
        qa.setFromAxisAngle(c.set(0, 1, 0), Math.PI * (start ? flip : 1));
        o.quaternion.multiply(qa);
        if (start && lift < 1) {
          qa.setFromAxisAngle(c.set(1, 0, 0), (1 - lift) * 0.1 + Math.sin(lift * Math.PI) * 0.5);
          o.quaternion.multiply(qa);
        }
        o.scale.multiplyScalar(fade);
        o.updateMatrix();
        tiles.setMatrixAt(i, o.matrix);
      });
      tiles.instanceMatrix.needsUpdate = true;
      uniforms.heat.value = lerp(0, 1, ease(2.5, 3, k)) * (0.8 + 0.2 * Math.sin(t * 5));
      const shut = ease(2.75, 3, k);
      box.visible = shut > 0;
      box.material.uniforms.power.value = shut * fade;
      box.material.uniforms.time.value = t;
      box.position.copy(centre);
      box.quaternion.copy(spin);
      const w = SIDE * 4.5;
      box.scale.set(w, w, layers * 0.0066 + 0.008).multiplyScalar(fade * lerp(1.5, 1, shut));
    },
  };
}
