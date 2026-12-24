import * as THREE from 'three';

/**
 * Many small instanced models as one mesh, so that a block of town costs one draw call for
 * all of its tanks, parapets, poles and stalls. The instances' own colours and those of
 * their material go into the vertices.
 */

const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

export function bake(
  models: readonly THREE.InstancedMesh[],
  name: string,
  shadows = true,
): THREE.Mesh | null {
  let verts = 0;
  let corners = 0;
  for (const { geometry: g, count } of models) {
    const n = g.getAttribute('position').count;
    verts += n * count;
    corners += (g.index?.count ?? n) * count;
  }
  if (!verts) return null;
  const pos = new Float32Array(verts * 3);
  const nrm = new Int8Array(verts * 4);
  const col = new Uint8Array(verts * 4);
  const index = new Uint32Array(corners);
  const m = new THREE.Matrix4();
  const turn = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const tint = new THREE.Color();
  const own = new THREE.Color();
  const c = new THREE.Color();
  let at = 0;
  let to = 0;
  for (const mesh of models) {
    const g = mesh.geometry;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const paint = g.getAttribute('color');
    const base = (mesh.material as THREE.MeshLambertMaterial).color;
    for (let k = 0; k < mesh.count; k++) {
      mesh.getMatrixAt(k, m);
      turn.getNormalMatrix(m);
      tint.copy(base);
      if (mesh.instanceColor) tint.multiply(own.fromBufferAttribute(mesh.instanceColor, k));
      const from = at;
      for (let i = 0; i < p.count; i++, at++) {
        v.fromBufferAttribute(p, i)
          .applyMatrix4(m)
          .toArray(pos, at * 3);
        v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
        nrm.set([v.x * 127, v.y * 127, v.z * 127], at * 4);
        c.copy(tint);
        if (paint) c.multiply(own.fromBufferAttribute(paint, i));
        col.set([Math.min(1, c.r) * 255, Math.min(1, c.g) * 255, Math.min(1, c.b) * 255], at * 4);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) index[to++] = from + g.index.getX(i);
      else for (let i = 0; i < p.count; i++) index[to++] = from + i;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
  geo.setAttribute('color', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(col, 4), 3, 0, true)); // prettier-ignore
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();
  const out = new THREE.Mesh(geo, material);
  out.name = name;
  out.castShadow = shadows;
  out.receiveShadow = true;
  return out;
}
