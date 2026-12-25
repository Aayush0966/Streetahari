import { describe, expect, it } from 'vitest';
import { nearFirst, type Item } from './drawOrder';

const item = (id: number, z: number, more: Partial<Item> = {}, offset = false): Item => ({
  id,
  z,
  groupOrder: 0,
  renderOrder: 0,
  object: {},
  geometry: { boundingSphere: { radius: 10 } },
  material: { id: 100 - id, polygonOffset: offset },
  ...more,
});
const order = (items: Item[]) => [...items].sort(nearFirst).map((i) => i.id);

describe('the order things are drawn in', () => {
  it('goes from near to far, whatever they are made of', () => {
    expect(order([item(1, 300), item(2, 20), item(3, 90)])).toEqual([2, 3, 1]);
  });

  it('leaves wide country behind the houses that stand on it', () => {
    const hills = item(1, 10, { geometry: { boundingSphere: { radius: 4000 } } });
    expect(order([hills, item(2, 400)])).toEqual([2, 1]);
  });

  it('draws the ground after the houses, its layers in the same order from everywhere', () => {
    const from = (a: number, b: number) =>
      order([item(1, a, {}, true), item(2, b, {}, true), item(3, 800)]);
    expect(from(5, 90)).toEqual([3, 2, 1]);
    expect(from(90, 5)).toEqual([3, 2, 1]);
  });

  it('keeps to an order that was asked for', () => {
    expect(order([item(1, 5, { renderOrder: 6 }), item(2, 900)])).toEqual([2, 1]);
  });
});
