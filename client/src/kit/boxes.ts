import * as THREE from 'three';

const unit = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
const corners = unit.getAttribute('position').array;
const normals = unit.getAttribute('normal').array as Float32Array;
const uvs = unit.getAttribute('uv').array as Float32Array;

/**
 * A box with its middle at (x, y, z), without an index. The same as BoxGeometry moved and
 * unpacked, at a fraction of the time: the chowk alone is built from many thousands.
 */
export function plainBox(x: number, y: number, z: number, w: number, h: number, d: number) {
  const pos = new Float32Array(corners.length);
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = corners[i]! * w + x;
    pos[i + 1] = corners[i + 1]! * h + y;
    pos[i + 2] = corners[i + 2]! * d + z;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals.slice(), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs.slice(), 2));
  return geo;
}
