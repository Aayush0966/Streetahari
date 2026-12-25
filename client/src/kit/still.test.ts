import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { standStill } from './still';

describe('what never moves', () => {
  it('keeps its place in the world, also inside groups that are placed themselves', () => {
    const scene = new THREE.Scene();
    const street = new THREE.Group();
    street.position.set(10, 0, 0);
    const house = new THREE.Mesh();
    house.position.set(0, 0, 5);
    street.add(house);
    scene.add(street);
    standStill(street);
    scene.updateMatrixWorld();
    expect(house.matrixWorld.elements.slice(12, 15)).toEqual([10, 0, 5]);
  });

  it('is left out when the scene looks for what has moved', () => {
    const scene = new THREE.Scene();
    const street = new THREE.Group();
    const house = new THREE.Mesh();
    street.add(house);
    scene.add(street);
    standStill(street);
    house.position.x = 3;
    scene.updateMatrixWorld();
    expect(house.matrixWorld.elements[12]).toBe(0);
  });
});
