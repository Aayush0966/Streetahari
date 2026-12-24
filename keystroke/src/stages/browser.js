// 2. The browser: the page's own nested boxes, stepped like an amphitheatre around the letter's
// outline. The outline is soft: you can pull it out of shape.
import { THREE, bevelFrame, textPlane, lerp, smooth } from '../util.js';
import { SKIN } from '../scale.js';
import { createBurst } from '../burst.js';

const EM = 2.4;
const DEEP = 0.66;
const PULL = 0.42; // how far a tug spreads
const TAGS = ['<html>', '<body>', '<main>', '<input>'];
const STEP = ['#0f7f86', '#e0912c', '#e9efec'];

export function createBrowser() {
  const group = new THREE.Group();
  const frames = new THREE.Group();
  group.add(frames);
  const lacquer = (color, roughness = 0.38) =>
    new THREE.MeshStandardMaterial({ color, roughness, envMapIntensity: 0.9 });
  const mats = STEP.map((c) => lacquer(c));
  const levels = 12;
  const zAt = (i) => 9.5 * (1.32 / 9.5) ** (i / (levels - 1));
  const half = (z) => [0.7 * z + 0.5, 0.46 * z + 0.33];
  const steps = [];
  for (let i = 0; i < levels; i++) {
    const z = zAt(i);
    const [w, h] = half(z);
    const [ow, oh] = i ? half(zAt(i - 1)) : [w * 3, h * 3];
    const m = new THREE.Mesh(
      bevelFrame(ow + 0.04 * z, oh + 0.04 * z, w, h, 0.07 * z, z * 0.15, 0.022 * z),
      mats[i % 3],
    );
    m.position.z = z;
    m.castShadow = m.receiveShadow = true;
    frames.add(m);
    steps.push({ m, i });
    if (i % 3 === 0) {
      const label = textPlane(TAGS[i / 3], z * 0.075, {
        align: 'left',
        weight: 650,
        color: '#fff',
      });
      const topH = Math.min(oh, h * 1.18);
      label.position.set(-w + 0.06 * z, (h + topH) / 2, z + 0.004 * z);
      frames.add(label);
      steps.push({ m: label, i, dx: -w + 0.06 * z, dy: (h + topH) / 2 });
    }
  }

  const sheetMat = lacquer('#f7faf9', 0.32);
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#12313a',
    roughness: 0.3,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  const floorMat = new THREE.MeshBasicMaterial({ color: '#06127a' });
  const onMat = new THREE.MeshStandardMaterial({
    color: '#0f7f86',
    roughness: 0.25,
    metalness: 0.3,
  });
  const offMat = new THREE.MeshStandardMaterial({
    color: '#f0a51e',
    roughness: 0.2,
    metalness: 0.1,
  });
  const lineMat = new THREE.LineBasicMaterial({ color: '#0f3a42' });

  const text = new THREE.Group();
  group.add(text);
  const top = new THREE.Mesh(new THREE.BufferGeometry(), sheetMat);
  top.position.z = SKIN;
  top.receiveShadow = true;
  const wall = new THREE.Mesh(new THREE.BufferGeometry(), wallMat);
  wall.receiveShadow = true;
  // the way down: opens onto the deep blue of the system below
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), floorMat);
  floor.position.z = SKIN - DEEP;
  text.add(top, wall, floor);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const ball = new THREE.SphereGeometry(0.5, 18, 12);
  let dots = [];
  let lines = null;
  let loops = [];
  let holes = [];
  let handles = [];
  const tug = {
    at: new THREE.Vector2(),
    d: new THREE.Vector2(),
    v: new THREE.Vector2(),
    held: false,
    live: false,
  };

  const burst = createBurst({
    count: 442,
    reach: 0.7,
    size: 0.075,
    shape: 'cube',
    fall: 1.9,
    spin: 12,
    seed: 5,
    material: lacquer('#f4f8f8', 0.25),
  });
  group.add(burst.mesh);

  const move = (p) => {
    if (!tug.live) return p;
    const k = Math.exp(-p.distanceToSquared(tug.at) / (2 * PULL * PULL));
    return p.clone().addScaledVector(tug.d, k);
  };
  function build() {
    const L = loops.map((l) => l.map(move));
    const sheet = new THREE.Shape([
      new THREE.Vector2(-6, -5),
      new THREE.Vector2(6, -5),
      new THREE.Vector2(6, 5),
      new THREE.Vector2(-6, 5),
    ]);
    L.forEach((l, i) => holes[i] % 2 === 0 && sheet.holes.push(new THREE.Path(l)));
    const shapes = [sheet];
    L.forEach((l, i) => holes[i] % 2 === 1 && shapes.push(new THREE.Shape(l)));
    top.geometry.dispose();
    top.geometry = new THREE.ShapeGeometry(shapes);
    const pos = [];
    const nor = [];
    const idx = [];
    for (const l of L) {
      const n = l.length;
      for (let i = 0; i < n; i++) {
        const p = l[i];
        const r = l[(i + 1) % n];
        const b = pos.length / 3;
        const dx = r.x - p.x;
        const dy = r.y - p.y;
        const m = Math.hypot(dx, dy) || 1;
        pos.push(p.x, p.y, SKIN, p.x, p.y, SKIN - DEEP, r.x, r.y, SKIN, r.x, r.y, SKIN - DEEP);
        for (let q = 0; q < 4; q++) nor.push(dy / m, -dx / m, 0);
        idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
    wall.geometry.dispose();
    wall.geometry = new THREE.BufferGeometry();
    wall.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wall.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    wall.geometry.setIndex(idx);
    const o = new THREE.Object3D();
    for (const { mesh, list, kind, size } of dots) {
      list.forEach((q, i) => {
        const p = move(q);
        o.position.set(p.x, p.y, SKIN + (kind ? 0.03 : 0.12));
        o.scale.setScalar(kind ? size : size * 1.05);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (lines) {
      const a = lines.geometry.attributes.position;
      handles.forEach((h, i) => {
        const p = move(h.p);
        a.setXYZ(i, p.x, p.y, h.z);
      });
      a.needsUpdate = true;
    }
  }

  return {
    group,
    setLetter(L) {
      const [ix, iy] = L.ink;
      const P = ([x, y]) => new THREE.Vector2((x - ix) * EM, (y - iy) * EM);
      loops = L.shape.contours.map((c) => c.line.map(P));
      holes = loops.map((l, i) => loops.filter((o, j) => j !== i && inside(l[0], o)).length);
      tug.live = tug.held = false;
      tug.d.set(0, 0);
      for (const d of dots) {
        d.mesh.dispose();
        d.mesh.removeFromParent();
      }
      const nodes = L.shape.contours.flatMap((c) => c.nodes);
      const size = nodes.length > 90 ? 0.022 : 0.046;
      dots = [1, 0]
        .map((kind) => ({ kind, size, list: nodes.filter((q) => q[2] === kind).map(P) }))
        .filter((d) => d.list.length);
      for (const d of dots) {
        d.mesh = new THREE.InstancedMesh(
          d.kind ? box : ball,
          d.kind ? onMat : offMat,
          d.list.length,
        );
        d.mesh.castShadow = true;
        d.mesh.frustumCulled = false;
        text.add(d.mesh);
      }
      handles = [];
      for (const c of L.shape.contours)
        for (const [x0, y0, x1, y1] of c.handles) {
          const on0 = c.nodes.some((q) => q[2] && near(q, x0, y0));
          handles.push(
            { p: P([x0, y0]), z: SKIN + (on0 ? 0.03 : 0.12) },
            { p: P([x1, y1]), z: SKIN + (on0 ? 0.12 : 0.03) },
          );
        }
      if (lines) {
        lines.geometry.dispose();
        lines.removeFromParent();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(handles.length * 3), 3),
      );
      lines = new THREE.LineSegments(g, lineMat);
      lines.frustumCulled = false;
      text.add(lines);
      build();
      const cx = -ix * EM;
      const cy = (L.shape.mid[1] - iy) * EM;
      for (const s of steps) {
        const k = lerp(0, 1, s.i / (levels - 1));
        s.m.position.x = cx * k + (s.dx ?? 0);
        s.m.position.y = cy * k + (s.dy ?? 0);
      }
    },
    /** Take hold of the outline near p. */
    grab(p) {
      let best = 0.5;
      for (const l of loops)
        for (const q of l) {
          const d = Math.hypot(q.x - p.x, q.y - p.y);
          if (d < best) {
            best = d;
            tug.at.copy(q);
          }
        }
      if (best === 0.5) return false;
      tug.d.set(0, 0);
      tug.v.set(0, 0);
      tug.held = tug.live = true;
      tug.start = p.clone();
      return true;
    },
    drag(p) {
      tug.d.subVectors(p, tug.start).clampLength(0, 1.1);
    },
    release: () => (tug.held = false),
    update({ local, dt }) {
      for (const d of dots) d.mesh.visible = local < 0.56;
      if (lines) lines.visible = local < 0.56;
      floor.visible = local < 0.7;
      floorMat.color.setRGB(0.004, 0.02, 0.22).multiplyScalar(0.6 + 1.6 * smooth(0.2, 0.7, local));
      if (tug.live) {
        if (!tug.held) {
          // it springs back like rubber
          const h = Math.min(dt, 0.03);
          tug.v.addScaledVector(tug.d, -240 * h).multiplyScalar(Math.exp(-7 * h));
          tug.d.addScaledVector(tug.v, h);
          if (tug.d.length() < 0.002 && tug.v.length() < 0.02) tug.live = false;
        }
        build();
      }
      burst.update(local);
    },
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
