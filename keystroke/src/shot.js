// How the shot changes with depth. Depth `u` counts stages: 0 is the desk, 7 the transistor, and a
// little beyond that its atoms. Each track is a list of [depth, value].
import { THREE } from './util.js';

export function track(points) {
  const n = points.length;
  const slope = points.map((p, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = points[i - 1];
    const b = points[i + 1];
    const l = (p[1] - a[1]) / (p[0] - a[0]);
    const r = (b[1] - p[1]) / (b[0] - p[0]);
    return l * r <= 0 ? 0 : (2 * l * r) / (l + r); // no overshoot
  });
  return (u) => {
    if (u <= points[0][0]) return points[0][1];
    if (u >= points[n - 1][0]) return points[n - 1][1];
    let i = 0;
    while (u > points[i + 1][0]) i++;
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = x1 - x0;
    const k = (u - x0) / h;
    const k2 = k * k;
    const k3 = k2 * k;
    return (
      (2 * k3 - 3 * k2 + 1) * y0 +
      (k3 - 2 * k2 + k) * h * slope[i] +
      (3 * k2 - 2 * k3) * y1 +
      (k3 - k2) * h * slope[i + 1]
    );
  };
}
const colours = (points) => {
  const ch = ['r', 'g', 'b'].map((c) =>
    track(points.map(([u, hex]) => [u, new THREE.Color(hex)[c]])),
  );
  return (u, into) => into.setRGB(ch[0](u), ch[1](u), ch[2](u), THREE.LinearSRGBColorSpace);
};

const flat = (s) =>
  track(
    s
      .trim()
      .split(/\s*,\s*/)
      .map((p) => p.split(' ').map(Number)),
  );

export const SHOT = {
  // how far the subject is raised to clear the words under it
  lift: flat('5.6 0, 5.95 .1, 6.1 .1, 6.4 0'),
  tilt: flat(
    '0 0, .85 0, 1.12 .66, 1.5 .02, 1.7 0, 2.12 .5, 2.35 .32, 2.62 0, 3.03 .42, 3.4 .06, 4 .9, 4.3 .62, 4.62 0, 5.08 .34, 5.5 .12, 5.8 .09, 6 .62, 6.3 .46, 6.62 0, 6.92 1.02, 7.15 .9, 7.36 .62',
  ),
  yaw: flat(
    '.3 0, .85 0, 1.12 .55, 1.55 0, 2.12 -.5, 2.62 .1, 3.03 .2, 3.5 .9, 4 .66, 4.7 1.1, 5.08 .95, 5.6 .3, 6 0, 6.62 0, 6.92 .34, 7.36 .75',
  ),
  roll: flat(
    '0 0, .16 -.05, .36 .16, .7 0, .85 0, 1.12 -.05, 1.6 .22, 1.8 0, 2.12 .05, 2.65 -.24, 3.03 0, 3.5 -.5, 4 0, 4.7 -.7, 5.08 -.5, 5.6 -.2, 6 0, 6.6 .3, 6.9 0',
  ),
  // how far the visitor may swing the camera; tight where the walls are close
  free: flat(
    '0 .5, .5 .06, 1.1 1, 1.5 .05, 1.75 .05, 2.05 1, 2.5 .08, 2.8 .08, 3.05 .8, 3.5 .2, 4.05 1, 4.5 .08, 4.8 .08, 5.1 .6, 5.6 .2, 6 1, 6.45 .05, 6.7 .05, 6.98 1.4',
  ),
  aside: flat('.3 0, 1 1, 5.5 1, 6 .3, 6.7 1, 7 1, 7.36 1.7'),
  fogN: flat(
    '0 60, .8 40, 1 8, 1.5 1, 1.68 1, 1.9 10, 2.3 10, 2.75 6, 3 12, 3.5 9, 4 14, 4.55 6, 4.75 2, 5.05 8, 5.6 6, 6 12, 6.6 8, 6.9 9, 7.3 9.4',
  ),
  fogF: flat(
    '0 200, .8 120, 1 50, 1.5 7, 1.68 7, 1.9 34, 2.3 34, 2.75 26, 3 34, 3.5 40, 4 60, 4.55 26, 4.75 10, 5.05 27, 5.6 24, 6 36, 6.6 26, 6.9 26, 7.3 17',
  ),
  sun: flat(
    '0 4.6, .5 3.6, .9 2.1, 1.2 0, 1.7 0, 1.85 2.6, 2.5 2.6, 2.75 1.6, 3.03 2.6, 3.6 1, 4 3.4, 4.7 .7, 5.1 1.5, 5.8 1.2, 6 1.6, 6.9 1.7',
  ),
  fill: flat('0 .12, .9 .5, 1.7 .8, 1.85 .7, 2.5 .7, 3 .35, 3.6 .5, 4 .5, 4.7 .15, 6 .25, 7 .5'),
  env: flat(
    '0 .42, .9 .5, 1.2 .5, 1.7 .7, 1.9 .5, 2.5 .5, 3 .62, 3.6 .5, 4 .6, 4.8 .7, 5.1 .85, 5.6 .7, 6 .5, 6.9 .5',
  ),
  bloom: flat(
    '0 .1, .8 .1, 1.12 .6, 1.7 .7, 1.95 .15, 2.6 .3, 3 .28, 3.6 .4, 4 .5, 5 .75, 6 .6, 6.9 .7',
  ),
  beam: flat(
    '0 0, .9 .1, 1.2 .25, 1.62 .9, 1.8 .4, 2 0, 2.5 .1, 2.65 .5, 3 .12, 3.6 .5, 4 .15, 4.6 .8, 5.08 .3, 5.6 .8, 6 .2, 6.6 .9, 7 .15',
  ),
  vignette: flat('0 .42, 1.2 .6, 1.75 .5, 1.95 .25, 2.6 .4, 3 .5, 4 .5, 5 .65, 7 .6'),
  dof: flat(
    '0 .75, .3 .9, .7 .3, .9 .2, 1.2 .9, 1.6 .4, 2 .9, 3 .9, 4 .95, 4.6 .3, 5 1, 6 .9, 7 .9',
  ),
  ao: flat('0 1, .8 .6, 1 0, 1.7 0, 1.9 1, 3.6 1, 4 .9, 5 .9, 6 .8, 6.6 0, 7 0'),
  dust: flat('0 .1, .8 0, 1 .5, 1.7 1, 1.85 .2, 2.2 .15, 2.7 .8, 4 .5, 5 .9, 6 .7, 7 .6, 7.3 .2'),
  exposure: flat(
    '0 .66, .5 .7, 1 1, 1.7 1.05, 2 .95, 2.6 1, 3 1.1, 4 1.05, 5 1.1, 6 1.05, 7.3 1.1',
  ),
};
export const sky = colours([
  [0, '#5d7f74'],
  [0.8, '#8fa8a0'],
  [1.05, '#000000'],
  [1.7, '#000203'],
  [1.88, '#dff0f0'],
  [2.08, '#0f6f78'],
  [2.6, '#06224f'],
  [2.8, '#04102e'],
  [3.45, '#030b22'],
  [3.8, '#062c26'],
  [4.2, '#07332b'],
  [4.6, '#05070d'],
  [5.1, '#0a0e18'],
  [5.55, '#05070f'],
  [5.95, '#04070e'],
  [6.6, '#02040a'],
  [7.0, '#050d1c'],
  [7.36, '#040b1a'],
]);
export const dustTint = colours([
  [0, '#fff1d0'],
  [1.1, '#8fd0ff'],
  [2.1, '#ffffff'],
  [3, '#ffc95a'],
  [4, '#a8ffe0'],
  [5, '#ff9a55'],
  [6, '#7fa8ff'],
  [7, '#9fc6ff'],
]);
// the colour grade: what shadows and lights lean towards
export const shadeTint = colours([
  [0, '#eef6ff'],
  [1.6, '#e8f0ff'],
  [2.1, '#dcf4ff'],
  [3, '#d8e6ff'],
  [4, '#d9fff2'],
  [5, '#ffe9e0'],
  [6, '#dde6ff'],
  [7, '#d8e8ff'],
]);
export const lightTint = colours([
  [0, '#fff7ea'],
  [2.1, '#fffdf6'],
  [3, '#fff3dc'],
  [5, '#fff2e4'],
  [7, '#fffaf0'],
]);
// where the words must be dark
export const darkInk = (u) => (u > 0.42 && u < 0.97) || (u > 1.84 && u < 1.98);
