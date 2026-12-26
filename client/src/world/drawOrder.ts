import type * as THREE from 'three';

/** What three.js knows of a thing it is about to draw. */
export type Item = Pick<THREE.RenderItem, 'groupOrder' | 'renderOrder' | 'z' | 'id'> & {
  object: { boundingSphere?: { radius: number } | null };
  geometry: { boundingSphere: { radius: number } | null } | null;
  material: { id: number; polygonOffset: boolean };
};

/** A block of houses begins nearer than its middle, a chain of hills far behind it. */
const reach = (it: Item) => {
  const r = (it.object.boundingSphere ?? it.geometry?.boundingSphere)?.radius ?? 0;
  return it.z + Math.min(r, 5000) * 0.5;
};

/**
 * Solid things from near to far, the ground after them: what a house will cover is never
 * painted at all. three.js groups them by material instead, which paints a street a few times
 * over. The flat layers on the ground (all with a polygon offset) lie on each other, so they
 * keep three.js's own order, the same from everywhere.
 */
export function nearFirst(a: Item, b: Item): number {
  if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
  if (a.renderOrder !== b.renderOrder) return a.renderOrder - b.renderOrder;
  const flat = a.material.polygonOffset;
  if (flat !== b.material.polygonOffset) return flat ? 1 : -1;
  if (flat) return a.material.id - b.material.id || a.z - b.z || a.id - b.id;
  return reach(a) - reach(b) || a.id - b.id;
}
