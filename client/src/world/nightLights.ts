import * as THREE from 'three';
import { lamplight, lightMap } from './lightMaps';

/**
 * Street lights after dark: an LED head on every concrete pole and solar lamp already in
 * the scene, a soft halo round each and a warm pool on the road beneath. Three draw
 * calls in all; everything fades with `update(night)` so by day nothing shows.
 */

/** Lamp head offsets, in each instanced mesh's local frame. */
const SOURCES: Record<string, THREE.Vector3> = {
  poles: new THREE.Vector3(0.55, 7.1, 0), // concrete wire poles, 9.2 m (streetKit.poleGeometry)
  'utility poles': new THREE.Vector3(0.55, 3.35, 0), // unit cylinder, 7.6 m, centred
  'solar light poles': new THREE.Vector3(0, 0.42, 0), // unit cylinder scaled to the 5.4 m pole
};

export class NightLights {
  readonly group = new THREE.Group();
  private readonly bulb = new THREE.MeshBasicMaterial({ color: '#8d8c86' });
  private readonly halo: THREE.PointsMaterial;
  private readonly pool: THREE.MeshBasicMaterial;
  private readonly spill = lightMap(lamplight);
  private readonly glow = lightMap((u, v) => lamplight(u, v, 22));
  readonly count: number;

  constructor(scene: THREE.Object3D, extra: readonly THREE.Vector3[] = []) {
    this.group.name = 'night street lights';
    const heads: THREE.Vector3[] = extra.map((p) => p.clone());
    const m = new THREE.Matrix4();
    scene.traverse((o) => {
      const offset = SOURCES[o.name];
      if (!offset || !(o instanceof THREE.InstancedMesh)) return;
      o.updateWorldMatrix(true, false);
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        const p = offset.clone().applyMatrix4(m).applyMatrix4(o.matrixWorld);
        // Solar heads hang off the arm towards the road (chowkRoadDetails.addSolarLights).
        if (o.name === 'solar light poles') p.add(new THREE.Vector3(0.58, -0.15, -0.36));
        heads.push(p);
      }
    });
    this.count = heads.length;
    this.halo = new THREE.PointsMaterial({
      color: '#ffd9a0',
      size: 4.5,
      map: this.glow,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.pool = new THREE.MeshBasicMaterial({
      color: '#ffc78c',
      map: this.spill,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetUnits: -6,
    });
    if (!heads.length) return;

    const bulbs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.5, 0.12, 0.24),
      this.bulb,
      heads.length,
    );
    const pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(17, 17).rotateX(-Math.PI / 2),
      this.pool,
      heads.length,
    );
    heads.forEach((p, i) => {
      bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      pools.setMatrixAt(i, m.makeTranslation(p.x, 0.14, p.z));
    });
    const points = new THREE.Points(new THREE.BufferGeometry().setFromPoints(heads), this.halo);
    for (const o of [bulbs, pools, points]) {
      o.frustumCulled = false;
      o.renderOrder = 2;
    }
    this.group.add(bulbs, pools, points);
  }

  update(night: number) {
    const on = THREE.MathUtils.smoothstep(night, 0.25, 0.7);
    this.group.visible = this.count > 0;
    this.bulb.color.set('#8d8c86').lerp(new THREE.Color(3.2, 2.7, 1.9), on);
    this.halo.opacity = 0.85 * on;
    this.pool.opacity = 0.28 * on;
    this.group.children.slice(1).forEach((o) => (o.visible = on > 0.01));
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose();
    });
    this.bulb.dispose();
    this.halo.dispose();
    this.pool.dispose();
    this.spill.dispose();
    this.glow.dispose();
  }
}
