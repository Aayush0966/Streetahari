import * as THREE from '../vendor/three.module.min.js';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** Small repeatable random generator, so the world is the same on every visit. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FONT = '"National Park", system-ui, sans-serif';

export function canvas(w, h, draw) {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  draw?.(cv.getContext('2d'), w, h);
  return cv;
}

export function canvasTexture(cv) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A line of text as a flat plane, `height` units per em, anchored at its centre or left edge. */
export function textPlane(text, height, { color = '#000', weight = 600, align = 'center' } = {}) {
  const px = 160;
  const probe = canvas(4, 4).getContext('2d');
  probe.font = `${weight} ${px}px ${FONT}`;
  const w = Math.ceil(probe.measureText(text).width) + 24;
  const h = Math.ceil(px * 1.3);
  const tex = canvasTexture(
    canvas(w, h, (g) => {
      g.font = `${weight} ${px}px ${FONT}`;
      g.fillStyle = color;
      g.fillText(text, 12, px);
    }),
  );
  const geo = new THREE.PlaneGeometry((w / px) * height, (h / px) * height);
  if (align === 'left') geo.translate(((w / px) * height) / 2, 0, 0);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  return new THREE.Mesh(geo, mat);
}

export function dispose(obj) {
  obj.traverse?.((o) => {
    o.geometry?.dispose();
    o.material?.map?.dispose();
    o.material?.dispose?.();
  });
  obj.removeFromParent?.();
}

/** Rounded rectangle outline as [x, y] points, counter-clockwise. */
export function roundRect(w, h, r, steps = 6) {
  const pts = [];
  const corners = [
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, 1],
    [-w / 2 + r, -h / 2 + r, 2],
    [w / 2 - r, -h / 2 + r, 3],
  ];
  for (const [x, y, q] of corners)
    for (let i = 0; i <= steps; i++) {
      const a = ((q + i / steps) * Math.PI) / 2;
      pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
  return pts;
}

/** Skins a stack of equal-length loops: [{ pts, z }] from bottom to top. Optionally closes the top. */
export function loft(loops, cap = true) {
  const n = loops[0].pts.length;
  const pos = [];
  const idx = [];
  for (const { pts, z } of loops) for (const [x, y] of pts) pos.push(x, y, z);
  for (let l = 0; l < loops.length - 1; l++)
    for (let i = 0; i < n; i++) {
      const a = l * n + i;
      const b = l * n + ((i + 1) % n);
      idx.push(a, b, b + n, a, b + n, a + n);
    }
  if (cap) {
    const top = (loops.length - 1) * n;
    const c = pos.length / 3;
    pos.push(0, 0, loops[loops.length - 1].z);
    for (let i = 0; i < n; i++) idx.push(top + i, top + ((i + 1) % n), c);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A box with a rectangular hole through it, top face at z = 0. */
export function frameGeometry(ow, oh, iw, ih, depth) {
  const s = new THREE.Shape();
  s.moveTo(-ow, -oh).lineTo(ow, -oh).lineTo(ow, oh).lineTo(-ow, oh).closePath();
  const p = new THREE.Path();
  p.moveTo(-iw, -ih).lineTo(-iw, ih).lineTo(iw, ih).lineTo(iw, -ih).closePath();
  s.holes.push(p);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth);
  return g;
}

export { THREE };

/** Fog for hand-written shaders. main.js keeps it equal to scene.fog. */
export const FOG = {
  fogC: { value: new THREE.Color() },
  fogN: { value: 5 },
  fogF: { value: 40 },
};
export const FOG_GLSL = `
uniform vec3 fogC; uniform float fogN, fogF;
vec3 fogged(vec3 c, float z){ return mix(c, fogC, smoothstep(fogN, fogF, z)); }`;
