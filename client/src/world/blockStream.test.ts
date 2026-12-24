import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BlockStream } from './blockStream';

const eye = (x: number, z = 0, y = 2) => new THREE.Vector3(x, y, z);

describe('block stream', () => {
  const stream = () => {
    const made: string[] = [];
    const s = new BlockStream('t', 100, (i, j) => {
      made.push(`${i},${j}`);
      return new THREE.Mesh(new THREE.BoxGeometry());
    });
    for (let x = -950; x < 1000; x += 100) s.touch(x, 50);
    return { s, made };
  };

  it('builds only what is near, nearest first', () => {
    const { s, made } = stream();
    expect(s.update(eye(50, 50), 120)).toBe(true);
    expect(made[0]).toBe('0,0');
    expect(made).toHaveLength(5);
    expect(s.update(eye(50, 50), 120)).toBe(false);
  });

  it('spends no more than its budget, and still gets there', () => {
    const { s, made } = stream();
    s.update(eye(50, 50), 120, { until: 0 });
    expect(made).toHaveLength(0);
    expect(s.pending).toBe(5);
    s.update(eye(50, 50), 120, { until: performance.now() + 1000 });
    expect(s.pending).toBe(0);
  });

  it('lets go of what is far behind', () => {
    const { s } = stream();
    s.update(eye(50, 50), 120);
    const first = s.group.children[0] as THREE.Mesh;
    const gone = vi.fn();
    first.geometry.addEventListener('dispose', gone);
    s.update(eye(900, 50), 120);
    expect(gone).toHaveBeenCalled();
    expect(s.group.children.every((o) => o !== first)).toBe(true);
  });
});
