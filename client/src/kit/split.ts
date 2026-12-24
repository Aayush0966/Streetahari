import * as THREE from 'three';

/**
 * Cut one large mesh into square blocks, so what lies behind the visitor is skipped, and with
 * `far` also what lies further than that (`cullFar` once a frame).
 */
export function splitMesh(mesh: THREE.Mesh, size: number, far = Infinity): THREE.Group {
  const { geometry: from, material, name } = mesh;
  const p = from.getAttribute('position');
  const index = from.index;
  const corners = index ? index.count : p.count;
  const cells = new Map<string, number[]>();
  for (let i = 0; i < corners; i += 3) {
    const v = index ? index.getX(i) : i;
    const k = `${Math.floor(p.getX(v) / size)},${Math.floor(p.getZ(v) / size)}`;
    const list = cells.get(k) ?? cells.set(k, []).get(k)!;
    for (let j = 0; j < 3; j++) list.push(index ? index.getX(i + j) : i + j);
  }
  const group = new THREE.Group();
  group.name = name;
  group.userData.far = far;
  for (const list of cells.values()) {
    const at = new Map<number, number>();
    const order: number[] = [];
    const next = list.map((v) => {
      let n = at.get(v);
      if (n === undefined) {
        at.set(v, (n = order.length));
        order.push(v);
      }
      return n;
    });
    const g = new THREE.BufferGeometry();
    for (const [key, attr] of Object.entries(from.attributes)) {
      const a = attr as THREE.BufferAttribute;
      const n = a.itemSize;
      const array = new (a.array.constructor as Float32ArrayConstructor)(order.length * n);
      order.forEach((v, i) => {
        for (let c = 0; c < n; c++) array[i * n + c] = a.array[v * n + c]!;
      });
      g.setAttribute(key, new THREE.BufferAttribute(array, n, a.normalized));
    }
    g.setIndex(next);
    g.computeBoundingSphere();
    const part = new THREE.Mesh(g, material);
    part.name = name;
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    part.renderOrder = mesh.renderOrder;
    group.add(part);
  }
  from.dispose();
  return group;
}

export function cullFar(group: THREE.Object3D, eye: THREE.Vector3) {
  for (const o of group.children) {
    if (o.userData.far === undefined || o.userData.far === Infinity) continue;
    for (const part of o.children as THREE.Mesh[]) {
      const s = part.geometry.boundingSphere!;
      part.visible = s.center.distanceTo(eye) - s.radius < o.userData.far;
    }
  }
}
