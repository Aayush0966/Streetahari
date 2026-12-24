import * as THREE from 'three';

/** Boxes, posts and triangles gathered into one vertex-coloured mesh. */
export class Solid {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private readonly index: number[] = [];
  private readonly c = new THREE.Color();
  private readonly m = new THREE.Matrix4();
  private readonly e = new THREE.Euler();
  private readonly v = new THREE.Vector3();
  private static readonly cube = new THREE.BoxGeometry(1, 1, 1);
  private static readonly post = new THREE.CylinderGeometry(1, 1, 1, 7);

  get empty() {
    return !this.index.length;
  }

  add(geo: THREE.BufferGeometry, at: THREE.Matrix4, colour: string) {
    this.c.set(colour);
    const [p, n] = [geo.getAttribute('position'), geo.getAttribute('normal')];
    const base = this.pos.length / 3;
    const turn = new THREE.Matrix3().getNormalMatrix(at);
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i).applyMatrix4(at);
      this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      this.nrm.push(this.v.x, this.v.y, this.v.z);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    if (geo.index)
      for (let i = 0; i < geo.index.count; i++) this.index.push(base + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.index.push(base + i);
  }

  /** Middle of the foot at (x, y, z); `yaw` turns its length (sx) from +x towards −z. */
  box(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    yaw: number,
    colour: string,
    pitch = 0,
  ) {
    // prettier-ignore
    this.m
      .makeRotationFromEuler(this.e.set(pitch, yaw, 0, 'YXZ'))
      .scale(this.v.set(sx, sy, sz))
      .setPosition(x, y + sy / 2, z);
    this.add(Solid.cube, this.m, colour);
  }

  post(x: number, y: number, z: number, r: number, high: number, colour: string) {
    this.m.makeScale(r, high, r).setPosition(x, y + high / 2, z);
    this.add(Solid.post, this.m, colour);
  }

  /** From a to b: a wall `high` and `thick`. */
  wall(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    y: number,
    high: number,
    thick: number,
    colour: string,
  ) {
    // prettier-ignore
    const len = Math.hypot(bx - ax, bz - az);
    this.box(
      (ax + bx) / 2,
      y,
      (az + bz) / 2,
      len,
      high,
      thick,
      Math.atan2(az - bz, bx - ax),
      colour,
    );
  }

  tri(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, c: THREE.Vector3Tuple, colour: string) {
    this.c.set(colour);
    const base = this.pos.length / 3;
    const n = new THREE.Vector3(...b)
      .sub(new THREE.Vector3(...a))
      .cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a)))
      .normalize();
    for (const p of [a, b, c]) {
      this.pos.push(...p);
      this.nrm.push(n.x, n.y, n.z);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
    this.index.push(base, base + 1, base + 2);
  }

  mesh(name: string, material: THREE.Material = solidMaterial) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

export const solidMaterial = new THREE.MeshLambertMaterial({
  vertexColors: true,
  side: THREE.DoubleSide,
});
