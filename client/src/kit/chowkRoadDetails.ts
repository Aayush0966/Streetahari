import * as THREE from 'three';
import { hoardingAtlasMaterial } from './streetKit';
import type { CollisionWorld } from '../world/collision';
import type { RoadRecord } from '../world/phase0';
import type { ChowkSurveyDoc, SurveyConfigDoc, SurveyRoadFeature } from './chowkSurvey';
import { mulberry32 } from './random';

type Pt = [number, number]; // [x, z]

function roadPts(r: RoadRecord): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < r.pts.length; i += 2) out.push([r.pts[i]!, r.pts[i + 1]!]);
  return out;
}

/** Sample coordinate on the orthogonal axis across matching axis-aligned segments. */
function sampleAcrossAxis(
  polylines: readonly Pt[][],
  axis: 'x' | 'z',
  coord: number,
  pred?: (val: number) => boolean,
): number | null {
  let best: { dist: number; val: number } | null = null;
  for (const pts of polylines) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const a0 = axis === 'x' ? a[0] : a[1];
      const b0 = axis === 'x' ? b[0] : b[1];
      const a1 = axis === 'x' ? a[1] : a[0];
      const b1 = axis === 'x' ? b[1] : b[0];
      // Require the segment to run predominantly along `axis` (skip cross-streets).
      if (Math.abs(b0 - a0) < Math.abs(b1 - a1) * 1.25) continue;
      const min = Math.min(a0, b0);
      const max = Math.max(a0, b0);
      if (coord < min - 0.2 || coord > max + 0.2 || Math.abs(b0 - a0) < 1e-4) continue;
      const t = THREE.MathUtils.clamp((coord - a0) / (b0 - a0), 0, 1);
      const val = a1 + (b1 - a1) * t;
      if (pred && !pred(val)) continue;
      const dist = Math.abs(coord - (a0 + b0) / 2);
      if (!best || dist < best.dist) best = { dist, val };
    }
  }
  return best ? best.val : null;
}

function splitRunsByGaps(
  samples: { coord: number; pt: Pt }[],
  gapBands: readonly [number, number][],
  step: number,
): Pt[][] {
  const runs: Pt[][] = [];
  let current: Pt[] = [];
  let previous = -Infinity;
  for (const s of samples) {
    const inGap = gapBands.some(([g0, g1]) => s.coord >= g0 && s.coord <= g1);
    if (inGap || s.coord - previous > step * 1.25) {
      if (current.length >= 2) runs.push(current);
      current = [];
    }
    if (!inGap) current.push(s.pt);
    previous = s.coord;
  }
  if (current.length >= 2) runs.push(current);
  return runs;
}

function deriveDividerRuns(
  primaryPolys: readonly Pt[][],
  secondaryPolys: readonly Pt[][],
  axis: 'x' | 'z',
  range: [number, number],
  step: number,
  blend: number,
  gapBands: readonly [number, number][] = [],
  sideSign: -1 | 1 | 0 = 0,
): Pt[][] {
  if (!primaryPolys.length || !secondaryPolys.length) return [];
  const samples: { coord: number; pt: Pt }[] = [];
  for (let c = range[0]; c <= range[1] + 0.01; c += step) {
    const pVal = sampleAcrossAxis(primaryPolys, axis, c);
    if (pVal === null) continue;
    const sVal = sampleAcrossAxis(
      secondaryPolys,
      axis,
      c,
      sideSign === 0 ? undefined : (val) => (sideSign < 0 ? val < pVal - 2.5 : val > pVal + 2.5),
    );
    if (sVal === null) continue;
    const v = THREE.MathUtils.lerp(pVal, sVal, blend);
    samples.push({ coord: c, pt: axis === 'x' ? [c, v] : [v, c] });
  }
  return splitRunsByGaps(samples, gapBands, step);
}

function polylineLength(pts: readonly Pt[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  }
  return len;
}

function sampleAlongPolyline(
  pts: readonly Pt[],
  spacing: number,
  inset = 0,
): { x: number; z: number; angle: number; len: number }[] {
  const total = polylineLength(pts);
  if (total <= inset * 2 + 0.5) return [];
  const usable = total - inset * 2;
  const count = Math.max(1, Math.round(usable / spacing));
  const step = usable / count;
  const segLens: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    segLens.push(Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  }
  const out: { x: number; z: number; angle: number; len: number }[] = [];
  for (let k = 0; k < count; k++) {
    const dist = inset + (k + 0.5) * step;
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      const l = segLens[i]!;
      if (acc + l >= dist - 1e-4 || i === segLens.length - 1) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const t = l > 1e-4 ? THREE.MathUtils.clamp((dist - acc) / l, 0, 1) : 0;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        // Three.js rotation.y rotates local +X along (cos a, -sin a) => angle = -atan2(dz, dx)
        const angle = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        out.push({ x, z, angle, len: step });
        break;
      }
      acc += l;
    }
  }
  return out;
}

function chevronTexture(c1 = '#1f2123', c2 = '#e9e6dd'): THREE.Texture {
  if (typeof document === 'undefined') {
    const data = new Uint8Array([32, 34, 36, 255, 232, 229, 220, 255]);
    const t = new THREE.DataTexture(data, 2, 1, THREE.RGBAFormat);
    t.needsUpdate = true;
    return t;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = c2;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = c1;
  // Angled black/white chevrons wrapping across the barrier face.
  for (let x = -64; x < 320; x += 64) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 56, 64);
    g.lineTo(x + 32, 128);
    g.lineTo(x, 128);
    g.lineTo(x + 24, 64);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function hasAny(list: unknown, needle: string): boolean {
  if (!Array.isArray(list)) return false;
  const n = needle.toLowerCase();
  return list.some((v) => typeof v === 'string' && v.toLowerCase().includes(n));
}

function hasText(v: unknown, needle: string): boolean {
  return typeof v === 'string' && v.toLowerCase().includes(needle.toLowerCase());
}

function hasPointIn(pts: readonly Pt[], pred: (x: number, z: number) => boolean): boolean {
  return pts.some(([x, z]) => pred(x, z));
}

interface BatchItem {
  matrix: THREE.Matrix4;
  color?: THREE.Color;
}

function instanced(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: readonly BatchItem[],
  name: string,
  shadows = true,
): THREE.InstancedMesh | null {
  if (!items.length) {
    geo.dispose();
    return null;
  }
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  mesh.name = name;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  items.forEach((item, i) => {
    mesh.setMatrixAt(i, item.matrix);
    if (item.color) mesh.setColorAt(i, item.color);
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

/**
 * Build all observed Chowk road details from survey/chowk-photo-survey.json and mapped
 * road geometry (data.roads). Uses shared geometries, materials and InstancedMeshes.
 */
export function buildChowkRoadDetails(
  roads: readonly RoadRecord[],
  survey: ChowkSurveyDoc,
  config: SurveyConfigDoc,
  collider: CollisionWorld | null,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'chowk-road-details';

  const curbedItems: BatchItem[] = [];
  const soilItems: BatchItem[] = [];
  const railPostItems: BatchItem[] = [];
  const railBarItems: BatchItem[] = [];
  const railPanelItems: BatchItem[] = [];
  const railPanelCells: number[] = [];
  const shrubItems: BatchItem[] = [];
  const trunkItems: BatchItem[] = [];
  const trunkBandItems: BatchItem[] = [];
  const canopyItems: BatchItem[] = [];
  const coniferItems: BatchItem[] = [];
  const chevronItems: BatchItem[] = [];
  const paintedCurbItems: BatchItem[] = [];
  const poleItems: BatchItem[] = [];
  const solarPoleItems: BatchItem[] = [];
  const solarPanelItems: BatchItem[] = [];
  const solarArmItems: BatchItem[] = [];
  const poleBandItems: BatchItem[] = [];
  const crossarmItems: BatchItem[] = [];
  const transformerItems: BatchItem[] = [];
  const roughStripItems: BatchItem[] = [];
  const lanePaintItems: BatchItem[] = [];
  const wirePoints: number[] = [];

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  const pushBox = (
    into: BatchItem[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    angle: number,
    colour?: string,
  ) => {
    q.setFromAxisAngle(yAxis, angle);
    m4.compose(pos.set(x, y, z), q, scl.set(sx, sy, sz));
    into.push({ matrix: m4.clone(), color: colour ? new THREE.Color(colour) : undefined });
  };

  const addSolarLights = (runs: Pt[][], positions: readonly number[] = []) => {
    for (const x of positions) {
      const z = sampleAcrossAxis(runs, 'x', x);
      if (z === null) continue;
      q.identity();
      m4.compose(pos.set(x, 2.87, z), q, scl.set(1, 5.38, 1));
      solarPoleItems.push({ matrix: m4.clone() });
      q.setFromEuler(new THREE.Euler(0.41, -0.21, 0.12));
      m4.compose(pos.set(x, 5.7, z), q, scl.set(0.96, 0.06, 1.23));
      solarPanelItems.push({ matrix: m4.clone() });
      pushBox(solarArmItems, x + 0.25, 5.19, z - 0.17, 0.7, 0.055, 0.075, 0.55, '#75766f');
      pushBox(solarArmItems, x + 0.58, 5.16, z - 0.36, 0.28, 0.085, 0.18, 0.55, '#858984');
      collider?.addCircle(x, z, 0.12, 0.18, 5.6, 8);
    }
  };

  const addPlantedMedian = (
    runs: Pt[][],
    feature: SurveyRoadFeature,
    widthM: number,
  ) => {
    const app = feature.appearance;
    const alternatingCurb =
      hasText(app.curb_pattern, 'alternating') ||
      hasText(app.border, 'alternating') ||
      hasText(app.border, 'black_and_white') ||
      hasText(app.curb, 'black');
    const railText = typeof app.rail === 'string' ? app.rail : '';
    const hasRail = railText.length > 0 && railText.toLowerCase() !== 'none';
    const railColor = railText.toLowerCase().includes('green') ? '#245c38' : '#4a4d50';
    const hasPanelBays = hasText(railText, 'panel') || hasAny(app.props, 'plaque');
    const hasTrees = hasAny(app.vegetation, 'trees');
    const hasShrubs =
      hasAny(app.vegetation, 'shrub') || hasAny(app.vegetation, 'grass');

    const highway = feature.id !== 'north_planted_divider';
    const rand = mulberry32(feature.id.charCodeAt(0) * 1979);
    let segIndex = 0;
    for (const run of runs) {
      const segs = sampleAlongPolyline(run, 2.4, 0.4);
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]!;
        const curbCol = alternatingCurb
          ? segIndex % 2 === 0
            ? '#2d2e30'
            : '#e8e4da'
          : '#9c9487';
        pushBox(curbedItems, s.x, 0.14, s.z, s.len + 0.02, 0.28, widthM, s.angle, curbCol);
        const bedTints = ['#6d7446', '#626d42', '#777756', '#817557', '#5b6940'];
        pushBox(soilItems, s.x, 0.272, s.z, s.len + 0.02, 0.026, widthM - 0.29, s.angle,
          bedTints[Math.floor(rand() * bedTints.length)]!);

        if (hasRail) {
          const halfW = widthM / 2 - 0.12;
          const cos = Math.cos(s.angle);
          const sin = Math.sin(s.angle);
          for (const side of [-1, 1] as const) {
            const ox = -sin * side * halfW;
            const oz = -cos * side * halfW;
            // Rail post at start of module (and end of last module)
            const px = s.x - cos * (s.len / 2) + ox;
            const pz = s.z + sin * (s.len / 2) + oz;
            pushBox(railPostItems, px, 0.63, pz, 0.06, 0.72, 0.06, s.angle, railColor);
            if (i === segs.length - 1) {
              const ex = s.x + cos * (s.len / 2) + ox;
              const ez = s.z - sin * (s.len / 2) + oz;
              pushBox(railPostItems, ex, 0.63, ez, 0.06, 0.72, 0.06, s.angle, railColor);
            }
            // Top & bottom horizontal bars
            pushBox(railBarItems, s.x + ox, 0.98, s.z + oz, s.len, 0.04, 0.045, s.angle, railColor);
            pushBox(railBarItems, s.x + ox, 0.41, s.z + oz, s.len, 0.035, 0.04, s.angle, railColor);
            if (hasPanelBays) {
              // Sponsor boards on the median fence, in runs as in the captures: Kajaria
              // (alternating blue and white) on the east and south medians, ENERGY with the
              // odd Rose / Purwanchal Cafe board on the west and north ones.
              const run = Math.floor(segIndex / 9);
              // East median: Kajaria faces the north carriageway only; the south face carries
              // the ENERGY / Rose / Purwanchal Cafe run (east_left_06..08 captures).
              const westish =
                feature.id.startsWith('west') ||
                feature.id.startsWith('north') ||
                (feature.id.startsWith('east') && oz > 0);
              let cell: number;
              if (westish) cell = run % 5 === 3 ? 3 : run % 7 === 5 ? 4 : 2;
              else cell = run % 6 === 4 ? 2 : (segIndex + (side > 0 ? 1 : 0)) % 2;
              pushBox(
                railPanelItems,
                s.x + ox,
                0.66,
                s.z + oz,
                Math.max(0.8, s.len - 0.3),
                0.52,
                0.035,
                s.angle + (side > 0 ? Math.PI : 0),
              );
              railPanelCells.push(cell);
            }
          }
        }

        if ((hasShrubs || highway) && rand() > 0.05) {
          // Overgrown: the medians in the captures are thick with tall grass and shrubs.
          const shades = ['#487134', '#567f3f', '#3c612d', '#6b7a3a', '#5a6b30'];
          for (let j = 0, count = 5 + Math.floor(rand() * 7); j < count; j++) {
            const along = (rand() - 0.5) * s.len * 0.91;
            const across = (rand() - 0.5) * (widthM - 0.48);
            const x = s.x + Math.cos(s.angle) * along - Math.sin(s.angle) * across;
            const z = s.z - Math.sin(s.angle) * along - Math.cos(s.angle) * across;
            const scale = 0.3 + rand() * (highway ? 1.25 : 0.7); // up to ~1.5 m bushes
            q.setFromAxisAngle(yAxis, rand() * Math.PI * 2);
            m4.compose(pos.set(x, 0.29 + scale * 0.26, z), q,
              scl.set(scale * (0.8 + rand()), scale * (0.45 + rand() * 1.15), scale));
            shrubItems.push({ matrix: m4.clone(), color: new THREE.Color(shades[j % shades.length]!) });
          }
        }

        // Columnar conifers (ashoka) planted in a close row along the outer median, as in
        // the east_left_04..08 captures; survey gives the distance from the chowk where they start.
        const coniferFrom = typeof app.conifer_row_beyond_m === 'number' ? app.conifer_row_beyond_m : null;
        if (coniferFrom !== null && Math.hypot(s.x, s.z) > coniferFrom) {
          if (segIndex % 2 === 0) {
            // Bare, white-painted trunk to ~2.3 m, then the narrow drooping crown.
            const h = 6.8 + rand() * 3.0;
            const r = 1.15 + rand() * 0.4;
            q.setFromAxisAngle(yAxis, rand() * Math.PI);
            m4.compose(pos.set(s.x, 0.28 + 1.25, s.z), q, scl.set(1, 2.5, 1));
            trunkItems.push({ matrix: m4.clone() });
            m4.compose(pos.set(s.x, 0.28 + 0.6, s.z), q, scl.set(1, 2.2, 1));
            trunkBandItems.push({ matrix: m4.clone(), color: new THREE.Color('#eae6dc') });
            m4.compose(pos.set(s.x, 0.28 + 2.1 + h * 0.5, s.z), q, scl.set(r, h, r));
            coniferItems.push({
              matrix: m4.clone(),
              color: new THREE.Color(['#4a7a36', '#558540', '#426e33', '#5e8c44'][(segIndex / 2) % 4]!),
            });
          }
          collider?.addBox(s.x, s.z, s.len / 2, widthM / 2, -s.angle, 0, hasRail ? 1.1 : 0.7);
          segIndex++;
          continue;
        }

        // A clear nose at each break, then irregularly spaced specimens among low plants.
        if (hasTrees && i > 0 && i < segs.length - 1 && rand() < (highway ? 0.28 : 0.16)) {
          const treeH = (highway ? 2.1 : 1.1) + rand() * 0.85;
          const crown = (highway ? 0.92 : 0.57) + rand() * 0.28;
          q.identity();
          m4.compose(pos.set(s.x, 0.28 + treeH * 0.45, s.z), q, scl.set(1, treeH * 0.9, 1));
          trunkItems.push({ matrix: m4.clone() });
          m4.compose(pos.set(s.x, 0.28 + 0.75, s.z), q, scl.set(1, 1, 1));
          trunkBandItems.push({ matrix: m4.clone(), color: new THREE.Color('#eae6dc') });
          m4.compose(pos.set(s.x, 0.28 + 1.35, s.z), q, scl.set(1, 0.6, 1));
          trunkBandItems.push({ matrix: m4.clone(), color: new THREE.Color('#dfb93b') });
          m4.compose(
            pos.set(s.x, 0.28 + treeH + crown * 0.32, s.z),
            q,
            scl.set(crown * (0.7 + rand() * 0.25), crown * (1.0 + rand() * 0.6), crown),
          );
          canopyItems.push({
            matrix: m4.clone(),
            color: new THREE.Color(segIndex % 2 ? '#456f32' : '#517c3a'),
          });
        }

        collider?.addBox(s.x, s.z, s.len / 2, widthM / 2, -s.angle, 0, hasRail ? 1.1 : 0.7);
        segIndex++;
      }
    }
  };

  const addUtilityPole = (x: number, z: number, angle: number, twin = false, transformer = false) => {
    const offsets = twin ? [-0.45, 0.45] : [0];
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    for (const o of offsets) {
      const px = x - sin * o;
      const pz = z - cos * o;
      q.identity();
      m4.compose(pos.set(px, 3.8, pz), q, scl.set(1, 1, 1));
      poleItems.push({ matrix: m4.clone() });
      m4.compose(pos.set(px, 1.05, pz), q, scl.set(1, 1, 1));
      poleBandItems.push({ matrix: m4.clone(), color: new THREE.Color('#e2b82e') });
      collider?.addCircle(px, pz, 0.14, 0, 7, 6);
    }
    for (const cy of [6.9, 7.35]) {
      pushBox(crossarmItems, x, cy, z, 0.08, 0.08, twin ? 1.6 : 1.1, angle, '#6f7377');
    }
    if (transformer) {
      pushBox(transformerItems, x, 3.6, z, 0.65, 1.15, 0.95, angle, '#82878c');
    }
  };

  const addOverheadWires = (poles: Pt[], bundled = false) => {
    for (let i = 1; i < poles.length; i++) {
      const a = poles[i - 1]!;
      const b = poles[i]!;
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (dist > 45 || dist < 1) continue;
      const levels = bundled
        ? [[6.9, -0.32], [6.9, 0.32], [7.35, -0.30], [7.35, 0.30], [5.8, 0.08], [5.68, 0.2]]
        : [[6.9, 0], [7.35, 0]];
      for (const [h, offset] of levels as [number, number][]) {
        const ox = (b[1] - a[1]) * offset / dist;
        const oz = (a[0] - b[0]) * offset / dist;
        const sag = bundled ? Math.min(0.85, dist * 0.022) : 0.45;
        const steps = 6;
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          wirePoints.push(
            THREE.MathUtils.lerp(a[0], b[0], t0) + ox,
            h - Math.sin(t0 * Math.PI) * sag,
            THREE.MathUtils.lerp(a[1], b[1], t0) + oz,
            THREE.MathUtils.lerp(a[0], b[0], t1) + ox,
            h - Math.sin(t1 * Math.PI) * sag,
            THREE.MathUtils.lerp(a[1], b[1], t1) + oz,
          );
        }
      }
    }
  };

  // Pre-collect approach road polylines from data.roads
  const roadList = roads.map((r) => ({ cls: r.cls, pts: roadPts(r) }));
  const westTrunk = roadList.filter(
    (r) => r.cls === 'trunk' && hasPointIn(r.pts, (x) => x < -28 && x > -130),
  ).map((r) => r.pts);
  const westNorthService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) => x < -28 && x > -120 && z < -5 && z > -50),
  ).map((r) => r.pts);
  const westSouthService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) => x < -28 && x > -110 && z > -5 && z < 25),
  ).map((r) => r.pts);

  const eastTrunk = roadList.filter(
    (r) => r.cls === 'trunk' && hasPointIn(r.pts, (x) => x > 28 && x < 160),
  ).map((r) => r.pts);
  const eastNorthService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) => x > 28 && x < 160 && z > 5 && z < 40),
  ).map((r) => r.pts);
  const eastSouthService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) => x > 28 && x < 160 && z > 24 && z < 70),
  ).map((r) => r.pts);

  const northWestPrimary = roadList.filter(
    (r) => r.cls === 'primary' && hasPointIn(r.pts, (x, z) =>
      z < -15 && z > -235 && x + z * 0.09 > -16 && x + z * 0.09 < 0),
  ).map((r) => r.pts);
  const northEastPrimary = roadList.filter(
    (r) => r.cls === 'primary' && hasPointIn(r.pts, (x, z) =>
      z < -15 && z > -235 && x + z * 0.09 >= 0 && x + z * 0.09 < 15),
  ).map((r) => r.pts);
  const northWestService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) => z < -15 && z > -140 && x > -18 && x < 5),
  ).map((r) => r.pts);
  const northEastService = roadList.filter(
    (r) => r.cls === 'unclassified' && hasPointIn(r.pts, (x, z) =>
      z < -15 && z > -235 && x + z * 0.09 > 7 && x + z * 0.09 < 24),
  ).map((r) => r.pts);
  const southPrimary = roadList.filter(
    (r) => r.cls === 'primary' && hasPointIn(r.pts, (x, z) => z > 35 && z < 175 && Math.abs(x) < 40),
  ).map((r) => r.pts);

  const laneRand = mulberry32(7331);
  const addLaneMarkings = (
    polys: readonly Pt[][],
    axis: 'x' | 'z',
    range: [number, number],
    offset: number,
    color: string,
    widthM = 0.14,
    dashed = true,
  ) => {
    const runs = deriveDividerRuns(polys, polys, axis, range, dashed ? 5.5 : 3.2, 0.0, [], 0);
    for (const run of runs) {
      for (const s of sampleAlongPolyline(run, dashed ? 5.2 : 2.8, 0.2)) {
        // Worn away along the highways (captures): skip patches, shorten the rest.
        if (laneRand() < 0.8) continue;
        const len = (dashed ? Math.min(2.3, s.len * 0.48) : s.len + 0.04) * (0.4 + laneRand() * 0.6);
        const nx = -Math.sin(s.angle) * offset;
        const nz = -Math.cos(s.angle) * offset;
        pushBox(lanePaintItems, s.x + nx, 0.068, s.z + nz, len, 0.015, widthM, s.angle, color);
      }
    }
  };

  const addSidewalkTree = (tx: number, tz: number) => {
    q.identity();
    m4.compose(pos.set(tx, 0.35, tz), q, scl.set(0.9, 0.26, 0.9));
    curbedItems.push({ matrix: m4.clone(), color: new THREE.Color('#9e9589') });
    m4.compose(pos.set(tx, 1.35, tz), q, scl.set(0.85, 1.9, 0.85));
    trunkItems.push({ matrix: m4.clone() });
    m4.compose(pos.set(tx, 2.75, tz), q, scl.set(0.95, 1.45, 0.95));
    canopyItems.push({ matrix: m4.clone(), color: new THREE.Color('#446d31') });
    collider?.addCircle(tx, tz, 0.45, 0, 2.5, 8);
  };

  // Process every road feature from survey/chowk-photo-survey.json
  const chevronColors: [string, string] = ['#1f2123', '#e9e6dd'];
  for (const approach of ['north', 'east', 'south', 'west'] as const) {
    const roadSurvey = survey.roads[approach];
    for (const feat of roadSurvey.features) {
      if (feat.status !== 'observed') continue;
      const anchor = config.roadGeometryAnchors[feat.id];
      if (!anchor) continue;

      if (feat.id === 'west_planted_median') {
        const blend = Number(anchor.blendToService ?? 0.62);
        const widthM = Number(anchor.widthM ?? 1.7);
        const northRange = (anchor.northRangeX as [number, number]) ?? [-106, -50];
        const southRange = (anchor.southRangeX as [number, number]) ?? [-89, -56];
        const northGaps = (anchor.northGapBandsX as [number, number][] | undefined) ?? [];
        const southGaps = (anchor.southGapBandsX as [number, number][] | undefined) ?? [];
        const southRuns = deriveDividerRuns(westTrunk, westSouthService, 'x', southRange, 1.25, blend, southGaps, 1);
        const runs = [
          ...deriveDividerRuns(westTrunk, westNorthService, 'x', northRange, 1.25, blend, northGaps, -1),
          ...southRuns,
        ];
        addPlantedMedian(runs, feat, widthM);
        addSolarLights(southRuns, anchor.solarAtX as number[] | undefined);
      } else if (feat.id === 'east_planted_median') {
        const blend = Number(anchor.blendToService ?? 0.58);
        const widthM = Number(anchor.widthM ?? 1.8);
        const northRange = (anchor.northRangeX as [number, number]) ?? [57, 135];
        const southRange = (anchor.southRangeX as [number, number]) ?? [57, 135];
        const southRuns = deriveDividerRuns(eastTrunk, eastSouthService, 'x', southRange, 3.0, blend, [], 1);
        const runs = [
          ...deriveDividerRuns(eastTrunk, eastNorthService, 'x', northRange, 3.0, blend, [], -1),
          ...southRuns,
        ];
        addPlantedMedian(runs, feat, widthM);
        addSolarLights(southRuns, anchor.solarAtX as number[] | undefined);
      } else if (feat.id === 'north_planted_divider') {
        const rangeZ = (anchor.rangeZ as [number, number]) ?? [-102, -45];
        const widthM = Number(anchor.widthM ?? 2.2);
        const gaps = (anchor.gapBandsZ as [number, number][] | undefined) ?? [];
        const runs = deriveDividerRuns(northWestPrimary, northEastPrimary, 'z', rangeZ, 1.0, 0.5, gaps, 1);
        addPlantedMedian(runs, feat, widthM);
      } else if (feat.id === 'north_chevron_barrier') {
        const rangeZ = (anchor.rangeZ as [number, number]) ?? [-98, -44.5];
        const blend = Number(anchor.blendToService ?? 0.55);
        const gaps = (anchor.gapBandsZ as [number, number][]) ?? [];
        const eastGaps = [...gaps, ...((anchor.eastGapBandsZ as [number, number][] | undefined) ?? [])];
        const pat = typeof feat.appearance.pattern === 'string' ? feat.appearance.pattern.toLowerCase() : '';
        if (pat.includes('yellow')) chevronColors[1] = '#ebd048';
        const runs = [
          ...deriveDividerRuns(northWestPrimary, northWestService, 'z', rangeZ, 1.0, blend, gaps, -1),
          ...deriveDividerRuns(northEastPrimary, northEastService, 'z', rangeZ, 1.0, blend, eastGaps, 1),
        ];
        for (const run of runs) {
          for (const s of sampleAlongPolyline(run, 2.2)) {
            pushBox(chevronItems, s.x, 0.43, s.z, s.len + 0.04, 0.86, 0.44, s.angle);
            collider?.addBox(s.x, s.z, s.len / 2, 0.28, -s.angle, 0, 0.9);
          }
        }
      } else if (feat.id === 'west_utility_run') {
        const hasTransformer = hasAny(feat.appearance.props, 'transformer');
        // Twin pole with transformer at the east nose of the south west_planted_median (seen in west_left_03).
        const southMed = deriveDividerRuns(westTrunk, westSouthService, 'x', [-89, -56], 3.0, 0.62, [], 1);
        const twinPt = southMed[0]?.at(-1) ?? (anchor.twinAt as Pt | undefined);
        if (twinPt) {
          addUtilityPole(twinPt[0], twinPt[1], 0.22, true, hasTransformer);
        }
        for (const rowName of (anchor.rows as string[] | undefined) ?? []) {
          const row = config.rows.find((r) => r.name === rowName);
          if (!row?.curb.length) continue;
          const polePts: Pt[] = [];
          for (const s of sampleAlongPolyline(row.curb as Pt[], 26, 6)) {
            const outN = rowName === 'west-left' ? 0.55 : -0.55;
            const px = s.x;
            const pz = s.z + outN;
            addUtilityPole(px, pz, s.angle);
            polePts.push([px, pz]);
          }
          if (hasAny(feat.appearance.props, 'wire') || hasAny(feat.appearance.props, 'cable')) {
            addOverheadWires(polePts);
          }
        }
      } else if (feat.id === 'north_utility_run') {
        const twinAt = anchor.twinAt as Pt | undefined;
        if (twinAt) addUtilityPole(twinAt[0], twinAt[1], Math.PI / 2, true, false);
        const row = config.rows.find((r) => r.name === (anchor.row as string));
        if (row?.curb.length) {
          const polePts: Pt[] = twinAt ? [twinAt] : [];
          for (const s of sampleAlongPolyline(row.curb as Pt[], 26, 16)) {
            const px = s.x - 0.5;
            const pz = s.z;
            addUtilityPole(px, pz, s.angle);
            polePts.push([px, pz]);
          }
          if (hasAny(feat.appearance.props, 'wire')) addOverheadWires(polePts, true);
        }
      } else if (feat.id === 'north_raised_rough_edge') {
        const at = (anchor.at as Pt) ?? [23.8, -46.2];
        const len = Number(anchor.lengthM ?? 6.4);
        const w = Number(anchor.widthM ?? 2.0);
        const ang = Number(anchor.angleRad ?? 0.08);
        pushBox(roughStripItems, at[0], 0.09, at[1], len, 0.18, w, ang, '#9a9080');
      } else if (feat.id === 'south_painted_curb') {
        const rowNames = (anchor.rows as string[] | undefined) ?? (anchor.row ? [String(anchor.row)] : []);
        for (const rName of rowNames) {
          const row = config.rows.find((r) => r.name === rName);
          if (row?.curb.length && !row.finish) {
            const segs = sampleAlongPolyline(row.curb as Pt[], 1.0, 0.5);
            segs.forEach((s, i) => {
              const col = i % 2 === 0 ? '#26282a' : '#ece8de';
              pushBox(paintedCurbItems, s.x, 0.145, s.z, s.len + 0.02, 0.21, 0.26, s.angle, col);
            });
          }
        }
      } else if (feat.id === 'south_rough_apron') {
        const row = config.rows.find((r) => r.name === (anchor.row as string));
        if (row?.curb.length && hasAny(feat.appearance.props, 'poles')) {
          const polePts: Pt[] = [];
          const segs = sampleAlongPolyline(row.curb as Pt[], 24, 10);
          segs.forEach((s, i) => {
            if (i > 3) return;
            const px = s.x - 1.4;
            const pz = s.z;
            addUtilityPole(px, pz, s.angle, i === 2, i === 2);
            polePts.push([px, pz]);
          });
          if (hasAny(feat.appearance.props, 'wire')) addOverheadWires(polePts, true);
        }
      } else if (feat.id === 'east_outer_apron') {
        for (const [x, z] of (anchor.treePositions as Pt[] | undefined) ?? []) addSidewalkTree(x, z);
      } else if (feat.id === 'west_sidewalk_trees' || feat.id === 'south_sidewalk_trees') {
        const row = config.rows.find((r) => r.name === (anchor.row as string));
        if (row?.curb.length) {
          const spacing = Number(anchor.spacingM ?? 11);
          const offX = Number(anchor.offsetX ?? 0);
          const offZ = Number(anchor.offsetZ ?? 0);
          const segs = sampleAlongPolyline(row.curb as Pt[], spacing, 4);
          for (const s of segs) {
            if (anchor.rangeX) {
              const [rx0, rx1] = anchor.rangeX as [number, number];
              if (s.x < rx0 || s.x > rx1) continue;
            }
            if (anchor.rangeZ) {
              const [rz0, rz1] = anchor.rangeZ as [number, number];
              if (s.z < rz0 || s.z > rz1) continue;
            }
            addSidewalkTree(s.x + offX, s.z + offZ);
          }
        }
      } else if (feat.id === 'west_lane_markings' || feat.id === 'east_lane_markings' || feat.id === 'north_lane_markings' || feat.id === 'south_center_line') {
        const col = String(anchor.color ?? '#e9e6dd');
        const dashed = anchor.dashed !== false;
        const widthM = Number(anchor.widthM ?? 0.14);
        if (feat.id === 'south_center_line') {
          addLaneMarkings(southPrimary, 'z', (anchor.rangeZ as [number, number]) ?? [62, 155], 0, col, widthM, false);
        } else if (feat.id === 'west_lane_markings') {
          const off = Number(anchor.offsetFromCenter ?? 4.2);
          const rx = (anchor.rangeX as [number, number]) ?? [-115, -45];
          addLaneMarkings(westTrunk, 'x', rx, off, col, widthM, dashed);
          addLaneMarkings(westTrunk, 'x', rx, -off, col, widthM, dashed);
        } else if (feat.id === 'east_lane_markings') {
          const off = Number(anchor.offsetFromCenter ?? 4.2);
          const rx = (anchor.rangeX as [number, number]) ?? [56, 138];
          addLaneMarkings(eastTrunk, 'x', rx, off, col, widthM, dashed);
          addLaneMarkings(eastTrunk, 'x', rx, -off, col, widthM, dashed);
        } else if (feat.id === 'north_lane_markings') {
          const off = Number(anchor.offsetFromCenter ?? 4.6);
          const rz = (anchor.rangeZ as [number, number]) ?? [-155, -46];
          addLaneMarkings(northWestPrimary, 'z', rz, 0, col, widthM, dashed);
          addLaneMarkings(northEastPrimary, 'z', rz, 0, col, widthM, dashed);
          void off;
        }
      }
    }
  }

  // Build shared InstancedMeshes (one draw call per shared geometry/material)
  const addInst = (mesh: THREE.InstancedMesh | null) => {
    if (mesh) group.add(mesh);
  };

  const stdMat = (roughness = 0.85, color?: string) =>
    new THREE.MeshStandardMaterial({ roughness, ...(color ? { color } : {}) });

  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.92), curbedItems, 'median curbs'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.96), soilItems, 'median beds', false));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.55), railPostItems, 'median rail posts'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.55), railBarItems, 'median rail bars'));
  {
    const panels = instanced(new THREE.BoxGeometry(1, 1, 1), hoardingAtlasMaterial(), railPanelItems, 'median rail panels');
    panels?.geometry.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(railPanelCells), 1));
    addInst(panels);
  }
  addInst(instanced(new THREE.CylinderGeometry(0.057, 0.088, 1, 8), stdMat(0.62, '#787c79'), solarPoleItems, 'solar light poles'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.42, '#354454'), solarPanelItems, 'solar cells'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.65), solarArmItems, 'solar lamp arms'));
  addInst(
    instanced(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshLambertMaterial(), shrubItems, 'median shrubs'),
  );
  addInst(
    instanced(
      new THREE.CylinderGeometry(0.11, 0.16, 1, 7),
      new THREE.MeshLambertMaterial({ color: '#6b5b49' }),
      trunkItems,
      'median tree trunks',
    ),
  );
  addInst(
    instanced(
      new THREE.CylinderGeometry(0.145, 0.155, 0.45, 7),
      new THREE.MeshLambertMaterial(),
      trunkBandItems,
      'tree trunk bands',
    ),
  );
  addInst(
    instanced(
      new THREE.IcosahedronGeometry(1.0, 1),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      canopyItems,
      'median tree canopies',
    ),
  );
  addInst(
    instanced(
      // Slender cone with a rounded shoulder: radius 1 at the base, unit height.
      new THREE.LatheGeometry(
        [[0, -0.5], [0.7, -0.46], [1, -0.26], [0.96, 0], [0.76, 0.2], [0.44, 0.38], [0, 0.5]].map(
          ([x, y]) => new THREE.Vector2(x, y),
        ),
        10,
      ),
      new THREE.MeshLambertMaterial({ flatShading: true }),
      coniferItems,
      'median conifers',
    ),
  );
  addInst(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ map: chevronTexture(...chevronColors), roughness: 0.8 }),
      chevronItems,
      'north chevron barriers',
    ),
  );
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.9), paintedCurbItems, 'painted curbs'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.95), roughStripItems, 'raised rough edge'));
  addInst(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6, transparent: true, opacity: 0.35 }),
      lanePaintItems,
      'lane paint markings',
      false,
    ),
  );
  addInst(
    instanced(
      new THREE.CylinderGeometry(0.1, 0.14, 7.6, 8),
      new THREE.MeshStandardMaterial({ color: '#8e8c86', roughness: 0.85 }),
      poleItems,
      'utility poles',
    ),
  );
  addInst(
    instanced(
      new THREE.CylinderGeometry(0.135, 0.142, 0.7, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.75 }),
      poleBandItems,
      'utility pole bands',
    ),
  );
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.65), crossarmItems, 'utility crossarms'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.65), transformerItems, 'pole transformers'));

  if (wirePoints.length) {
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePoints, 3));
    const wires = new THREE.LineSegments(
      wireGeo,
      new THREE.LineBasicMaterial({ color: '#242628' }),
    );
    wires.name = 'overhead utility wires';
    group.add(wires);
  }

  return group;
}
