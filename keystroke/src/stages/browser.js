// 2. The browser: the page's own nested boxes, stepped like an amphitheatre around the letter's outline.
import { THREE, frameGeometry, textPlane, dispose, lerp } from '../util.js';
import { SKIN } from '../scale.js';

const EM = 2.4;
const TAGS = ['<html>', '<body>', '<header>', '<kbd>'];
// the colours browser developer tools use for margin, border and padding
const BOX = { margin: '#f2a25c', border: '#fbd98a', padding: '#8cc98a' };
const PAPER = '#7db4ee';

export function createBrowser() {
  const group = new THREE.Group();
  const frames = new THREE.Group();
  group.add(frames);
  const mat = Object.fromEntries(
    Object.entries({ ...BOX, paper: PAPER }).map(([k, color]) => [
      k,
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, envMapIntensity: 0.6 }),
    ]),
  );
  const levels = 12;
  const zAt = (i) => 9.5 * (1.32 / 9.5) ** (i / (levels - 1));
  const half = (z) => [0.7 * z + 0.5, 0.46 * z + 0.33];
  const steps = [];
  for (let i = 0; i < levels; i++) {
    const z = zAt(i);
    const [w, h] = half(z);
    const [ow, oh] = i ? half(zAt(i - 1)) : [w * 3, h * 3];
    const m = new THREE.Mesh(
      frameGeometry(ow + 0.02 * z, oh + 0.02 * z, w, h, z * 0.13),
      [mat.margin, mat.border, mat.padding][i % 3],
    );
    m.position.z = z;
    m.castShadow = m.receiveShadow = true;
    frames.add(m);
    steps.push({ m, i });
    if (i % 3 === 0) {
      const label = textPlane(TAGS[i / 3], z * 0.075, { align: 'left', weight: 600 });
      const topH = Math.min(oh, h * 1.18);
      label.position.set(-w, (h + topH) / 2, z + 0.004 * z);
      m.userData.label = label;
      frames.add(label);
      steps.push({ m: label, i, dx: -w, dy: (h + topH) / 2 });
    }
  }

  const sheetMat = mat.paper;
  const wallMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: `varying float vZ; void main(){ vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying float vZ; void main(){
      float k = clamp((${SKIN.toFixed(1)} - vZ) / .66, 0., 1.);
      vec3 c = mix(vec3(.10, .34, .80), vec3(.004, .03, .62), smoothstep(0., .7, k));
      gl_FragColor = vec4(c, 1.); }`,
  });
  const onMat = new THREE.MeshBasicMaterial({ color: '#0b0b0b' });
  const offMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const lineMat = new THREE.LineBasicMaterial({ color: '#0b0b0b' });
  let text = null;
  let points = new THREE.Group();

  return {
    group,
    setLetter(L) {
      if (text) {
        text.traverse((o) => o.geometry?.dispose());
        text.removeFromParent();
      }
      text = new THREE.Group();
      const [ix, iy] = L.ink;
      const P = ([x, y]) => new THREE.Vector2((x - ix) * EM, (y - iy) * EM);
      const loops = L.shape.contours.map((c) => c.line.map(P));

      // the page surface with the letter cut out of it; counters stay as islands
      const depthOf = loops.map(
        (l, i) => loops.filter((o, j) => j !== i && inside(l[0], o)).length,
      );
      const sheet = new THREE.Shape([
        new THREE.Vector2(-6, -5),
        new THREE.Vector2(6, -5),
        new THREE.Vector2(6, 5),
        new THREE.Vector2(-6, 5),
      ]);
      loops.forEach((l, i) => depthOf[i] % 2 === 0 && sheet.holes.push(new THREE.Path(l)));
      const shapes = [sheet];
      loops.forEach((l, i) => depthOf[i] % 2 === 1 && shapes.push(new THREE.Shape(l)));
      const top = new THREE.Mesh(new THREE.ShapeGeometry(shapes), sheetMat);
      top.position.z = SKIN;
      top.receiveShadow = true;
      text.add(top);

      const pos = [];
      const idx = [];
      for (const l of loops) {
        const n = l.length;
        const b = pos.length / 3;
        for (const p of l) pos.push(p.x, p.y, SKIN, p.x, p.y, SKIN - 0.66);
        for (let i = 0; i < n; i++) {
          const a = b + i * 2;
          const c = b + ((i + 1) % n) * 2;
          idx.push(a, a + 1, c, c, a + 1, c + 1);
        }
      }
      const wallGeo = new THREE.BufferGeometry();
      wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      wallGeo.setIndex(idx);
      text.add(new THREE.Mesh(wallGeo, wallMat));

      // the points and handles the type designer placed
      points = new THREE.Group();
      text.add(points);
      const nodes = L.shape.contours.flatMap((c) => c.nodes);
      const many = nodes.length > 90;
      const size = many ? 0.018 : 0.036;
      const box = new THREE.BoxGeometry(1, 1, 1);
      const o = new THREE.Object3D();
      for (const kind of [1, 0]) {
        const list = nodes.filter((q) => q[2] === kind);
        if (!list.length) continue;
        const geo = kind ? box : new THREE.SphereGeometry(0.5, 14, 10);
        const inst = new THREE.InstancedMesh(geo, kind ? onMat : offMat, list.length);
        list.forEach((q, i) => {
          const p = P(q);
          o.position.set(p.x, p.y, SKIN + (kind ? 0.03 : 0.12));
          o.scale.setScalar(kind ? size : size * 0.95);
          o.updateMatrix();
          inst.setMatrixAt(i, o.matrix);
        });
        inst.castShadow = true;
        points.add(inst);
      }
      const hp = [];
      for (const c of L.shape.contours)
        for (const [x0, y0, x1, y1] of c.handles) {
          const on0 = c.nodes.some((q) => q[2] && near(q, x0, y0));
          const a = P([x0, y0]);
          const b = P([x1, y1]);
          hp.push(a.x, a.y, SKIN + (on0 ? 0.03 : 0.12), b.x, b.y, SKIN + (on0 ? 0.12 : 0.03));
        }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3));
      points.add(new THREE.LineSegments(lg, lineMat));
      group.add(text);

      // boxes nearer the letter are centred on it, outer ones on our path
      const cx = -ix * EM;
      const cy = (L.shape.mid[1] - iy) * EM;
      for (const s of steps) {
        const k = lerp(0, 1, s.i / (levels - 1));
        s.m.position.x = cx * k + (s.dx ?? 0);
        s.m.position.y = cy * k + (s.dy ?? 0);
      }
    },
    update({ local }) {
      points.visible = local < 0.6;
    },
    dispose: () => dispose(group),
  };
}

const near = (q, x, y) => Math.abs(q[0] - x) < 1e-4 && Math.abs(q[1] - y) < 1e-4;
function inside(p, loop) {
  let c = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i];
    const b = loop[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
