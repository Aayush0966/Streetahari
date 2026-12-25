import type * as THREE from 'three';

const settled = () => {};

/**
 * This and everything in it stays where it is from now on. three.js otherwise works out the
 * place of every object again in every frame, and nearly all of a city never moves. Whatever
 * is added inside later has to be settled itself.
 */
export function standStill(root: THREE.Object3D) {
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    o.matrixAutoUpdate = false;
  });
  root.updateMatrixWorld = settled;
}
