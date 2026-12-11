import * as THREE from 'three';

// A loose flock wheeling over the roofs. Each bird has a keel and two
// swept, hinged wings. One dynamic buffer for the whole flock.
export function buildSwifts() {
  const count = 13;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(count * 8 * 3), 3).setUsage(
    THREE.DynamicDrawUsage,
  );
  const indices: number[] = [];
  for (let i = 0; i < count; i++) {
    const base = i * 8;
    for (const v of [0, 1, 2, 0, 2, 3, 1, 4, 2, 4, 5, 2, 3, 6, 2, 6, 7, 2]) indices.push(base + v);
  }
  geometry.setAttribute('position', positions);
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 66);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      color: '#333439',
    }),
  );
  mesh.name = 'Swifts over Itahari Chowk';
  mesh.position.set(14, 23, -14);
  function update(time: number, night: number) {
    mesh.visible = night < 0.7;
    if (!mesh.visible) return;
    for (let i = 0; i < count; i++) {
      const phase = time * 0.26 + i * 0.19 + 0.25 * Math.sin(time * 0.52 + i);
      const radius = 36 + 9 * Math.sin(i * 8.2 + time * 0.2);
      const dx = Math.cos(phase),
        dz = Math.sin(phase);
      const y = 5 * Math.sin(phase * 2 + i * 5) + 1.5 * Math.sin(phase * 4);
      const bank = 0.32 + 0.19 * Math.sin(phase * 3 + i);
      const flap = 0.12 + Math.max(0, Math.sin(time * 1.8 + i)) * 0.83 * Math.sin(time * 27 + i);
      const base = 8 * i;
      positions.setXYZ(base, radius * dx - 0.18 * dz, y, radius * dz + 0.18 * dx);
      positions.setXYZ(base + 2, radius * dx + 0.21 * dz, y, radius * dz - 0.21 * dx);
      for (let s = -1; s <= 1; s += 2) {
        const a = flap + s * bank;
        const wrist = radius + s * 0.23 * Math.cos(a);
        const tip = wrist + s * 0.27 * Math.cos(a - 0.24);
        const h = y + 0.23 * Math.sin(a);
        positions.setXYZ(
          base + 2 + s,
          (radius + s * 0.055) * dx - 0.09 * dz,
          y,
          (radius + s * 0.055) * dz + 0.09 * dx,
        );
        positions.setXYZ(base + 5 + s, wrist * dx - 0.12 * dz, h, wrist * dz + 0.12 * dx);
        positions.setXYZ(
          base + 6 + s,
          tip * dx + 0.19 * dz,
          h + 0.27 * Math.sin(a - 0.24),
          tip * dz - 0.19 * dx,
        );
      }
    }
    positions.needsUpdate = true;
  }
  return { mesh, update };
}
