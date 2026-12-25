import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { dressSurfaces, SURFACE, surfaceOf } from './surfaces';

const mesh = (name: string, mat: THREE.Material) => {
  const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  m.name = name;
  return m;
};

describe('surfaces', () => {
  it('knows what things are made of by name', () => {
    expect(surfaceOf('roads')).toBe('asphalt');
    expect(surfaceOf('chowk-rows/Gol Chowk carriageways and service aprons')).toBe('asphalt');
    expect(surfaceOf('chowk-rows/chowk footways')).toBe('concrete');
    expect(surfaceOf('town-ground')).toBe('soil');
    expect(surfaceOf('town-ground/town floor')).toBe('soil');
    expect(surfaceOf('lanes/earth lanes')).toBe('soil');
    expect(surfaceOf('lanes/asphalt lanes')).toBe('asphalt');
    expect(surfaceOf('chowk-rows/chowk rows masonry')).toBe('plaster');
  });

  it('leaves people, plants, water and the far country alone', () => {
    for (const name of ['people/masonry', 'tree poles', 'water', 'north/roads', 'motorbike paint'])
      expect(surfaceOf(name)).toBeNull();
  });

  it('dresses a mesh once and keeps its colour, also when run again', () => {
    const root = new THREE.Group();
    const paint = new THREE.MeshLambertMaterial({ color: '#aa3322' });
    const a = mesh('chowk rows masonry', paint);
    const b = mesh('chowk rows masonry', paint);
    const person = mesh('people', paint);
    root.add(a, b, person);
    dressSurfaces(root);
    const mat = a.material as unknown as THREE.MeshStandardMaterial;
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.color.getHexString()).toBe('aa3322');
    expect(mat.defines?.SURFACE).toBe(SURFACE.plaster);
    expect(b.material).toBe(mat);
    expect(person.material).toBe(paint);
    const key = mat.customProgramCacheKey();
    dressSurfaces(root);
    expect(a.material).toBe(mat);
    expect(mat.customProgramCacheKey()).toBe(key);
  });

  it('wears road paint but not the road', () => {
    const root = new THREE.Group();
    const zebra = mesh('zebra-crossings', new THREE.MeshLambertMaterial());
    const road = mesh('roads', new THREE.MeshLambertMaterial());
    root.add(zebra, road);
    dressSurfaces(root);
    expect((zebra.material as THREE.Material).defines).toHaveProperty('SURFACE_WORN');
    expect((road.material as THREE.Material).defines).not.toHaveProperty('SURFACE_WORN');
  });
});
