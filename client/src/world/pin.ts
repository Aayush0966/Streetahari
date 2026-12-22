import * as THREE from 'three';

/** Marker for a spot picked on the ground: a red ring with a needle standing in it. */
export class GroundPin {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly material = new THREE.MeshBasicMaterial({
    color: '#e02a24',
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });

  constructor() {
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2),
      this.material,
    );
    const needle = new THREE.Mesh(
      new THREE.ConeGeometry(0.32, 1.7, 4).rotateX(Math.PI).translate(0, 1, 0),
      this.material,
    );
    this.group.add(this.ring, needle);
    this.group.renderOrder = 5;
    for (const o of this.group.children) o.renderOrder = 5;
    this.group.visible = false;
    this.group.name = 'picked spot';
  }

  show(x: number, z: number, y = 0) {
    this.group.position.set(x, y + 0.12, z);
    this.group.visible = true;
  }

  hide() {
    this.group.visible = false;
  }

  /** Keep about the same size on screen, with a slow pulse in the ring. */
  update(camera: THREE.Camera, time: number) {
    if (!this.group.visible) return;
    const s = Math.max(0.8, camera.position.distanceTo(this.group.position) * 0.022);
    this.group.scale.setScalar(s);
    this.ring.scale.setScalar(1 + 0.12 * Math.sin(time * 3.2));
  }

  dispose() {
    this.material.dispose();
  }
}
