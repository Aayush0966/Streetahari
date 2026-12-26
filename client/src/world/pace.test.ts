import { expect, it } from 'vitest';
import { Pace } from './pace';

/** Pictures drawn in the second after the first two, on a screen of so many hertz. */
const drawn = (hz: number, cost = 0) => {
  const pace = new Pace();
  let n = 0;
  for (let t = 0; t < 3000;) {
    const draw = pace.due(t);
    if (draw && t >= 2000) n++;
    const next = 1000 / hz;
    t += draw ? Math.max(1, Math.ceil(cost / next)) * next : next;
  }
  return n;
};

it('keeps to 60–90 pictures a second whatever the screen could show', () => {
  expect(drawn(60)).toBeCloseTo(60, -1);
  expect(drawn(75)).toBeCloseTo(75, -1);
  expect(drawn(120)).toBeCloseTo(60, -1);
  expect(drawn(144)).toBeCloseTo(72, -1);
  expect(drawn(165)).toBeCloseTo(82, -1);
  expect(drawn(240)).toBeCloseTo(60, -1);
});

it('never waits when a picture took longer than that', () => {
  expect(drawn(144, 20)).toBeCloseTo(48, -1);
  expect(drawn(60, 20)).toBeCloseTo(30, -1);
});
