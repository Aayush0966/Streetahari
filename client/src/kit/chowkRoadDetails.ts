import * as THREE from 'three';
import { hoardingAtlasMaterial } from './streetKit';
import type { CollisionWorld } from '../world/collision';
import type { RoadRecord } from '../world/phase0';
import {
  GARDEN_TREES,
  type ChowkSurveyDoc,
  type SurveyConfigDoc,
  type SurveyRoadFeature,
} from './chowkSurvey';
import { mulberry32 } from './random';
import { columnGeometry, crownGeometry, leafMaterial } from './trees';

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
  const cableCoilItems: BatchItem[] = [];
  const thickCableItems: BatchItem[] = [];
  const roughStripItems: BatchItem[] = [];
  const lanePaintItems: BatchItem[] = [];
  const drainCurbItems: BatchItem[] = [];
  const drainTroughItems: BatchItem[] = [];
  const bollardItems: BatchItem[] = [];
  const rubbleItems: BatchItem[] = [];
  const puddleItems: BatchItem[] = [];
  const wirePoints: number[] = [];
  const vergePos: number[] = [];
  const vergeCol: number[] = [];
  const branchPos: number[] = [];
  const branchCol: number[] = [];
  const archItems: BatchItem[] = [];
  let firstWestLeftPole: Pt | null = null;

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const segStart = new THREE.Vector3();
  const segEnd = new THREE.Vector3();
  const segDir = new THREE.Vector3();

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
              color: new THREE.Color(['#7fa65a', '#8cb265', '#769c54', '#93b96c'][(segIndex / 2) % 4]!),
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
            color: new THREE.Color(segIndex % 2 ? '#7fa35a' : '#8bb064'),
          });
        }

        collider?.addBox(s.x, s.z, s.len / 2, widthM / 2, -s.angle, 0, hasRail ? 1.1 : 0.7);
        segIndex++;
      }
    }
  };

  const addUtilityPole = (
    x: number,
    z: number,
    angle: number,
    twin = false,
    transformer = false,
    height = 7.6,
    coils = false,
    yellow = false,
  ) => {
    const offsets = twin ? [-0.45, 0.45] : [0];
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const scaleY = height / 7.6;
    for (const o of offsets) {
      const px = x - sin * o;
      const pz = z - cos * o;
      q.identity();
      m4.compose(pos.set(px, height / 2, pz), q, scl.set(1, scaleY, 1));
      poleItems.push({ matrix: m4.clone(), color: yellow ? new THREE.Color('#dfc238') : undefined });
      if (!yellow) {
        m4.compose(pos.set(px, 1.05, pz), q, scl.set(1, 1, 1));
        poleBandItems.push({ matrix: m4.clone(), color: new THREE.Color('#e2b82e') });
      }
      if (coils) {
        for (let k = 0; k < 3; k++) {
          q.setFromEuler(new THREE.Euler(Math.PI / 2 + (k - 1) * 0.22, angle + k * 0.4, 0.14 * (k - 1)));
          m4.compose(pos.set(px - sin * 0.12, height * 0.56 + k * 0.22, pz - cos * 0.12), q, scl.set(1, 1, 1));
          cableCoilItems.push({ matrix: m4.clone() });
        }
        // Dark vertical riser trunk strapped along the pole
        q.identity();
        m4.compose(pos.set(px + sin * 0.12, height * 0.54, pz + cos * 0.12), q, scl.set(0.055, height * 0.48, 0.055));
        thickCableItems.push({ matrix: m4.clone() });
      }
      collider?.addCircle(px, pz, 0.14, 0, height, 6);
    }
    if (!yellow) {
      for (const cy of [height - 0.72, height - 0.26]) {
        pushBox(crossarmItems, x, cy, z, 0.08, 0.08, twin ? 1.7 : 1.25, angle, '#6f7377');
      }
    } else {
      // Meter / telecom cabinets on yellow foreground pole (seen left of Corner LED Building)
      pushBox(transformerItems, x + 0.14, 4.95, z, 0.24, 0.34, 0.2, angle, '#d9d6ce');
      pushBox(transformerItems, x + 0.14, 3.15, z, 0.22, 0.42, 0.22, angle, '#282a2d');
    }
    if (transformer) {
      pushBox(transformerItems, x, Math.min(4.2, height * 0.48), z, 0.65, 1.15, 0.95, angle, '#82878c');
    }
  };

  const pushCableSegment = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, radius: number) => {
    segStart.set(x0, y0, z0);
    segEnd.set(x1, y1, z1);
    segDir.subVectors(segEnd, segStart);
    const len = segDir.length();
    if (len < 0.05) return;
    pos.addVectors(segStart, segEnd).multiplyScalar(0.5);
    q.setFromUnitVectors(yAxis, segDir.divideScalar(len));
    m4.compose(pos, q, scl.set(radius, len, radius));
    thickCableItems.push({ matrix: m4.clone() });
  };

  const addOverheadWires = (
    poles: Pt[],
    bundled = false,
    heights?: number[],
    thickCables = false,
  ) => {
    for (let i = 1; i < poles.length; i++) {
      const a = poles[i - 1]!;
      const b = poles[i]!;
      const hA = heights?.[i - 1] ?? 7.6;
      const hB = heights?.[i] ?? 7.6;
      const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (dist > 45 || dist < 1) continue;
      const levels = bundled
        ? [
            [-0.72, -0.45],
            [-0.72, 0.0],
            [-0.72, 0.45],
            [-0.26, -0.42],
            [-0.26, 0.0],
            [-0.26, 0.42],
            [-2.2, 0.08],
            [-2.45, -0.06],
          ]
        : [
            [-0.72, -0.3],
            [-0.72, 0.3],
            [-0.26, 0],
          ];
      for (const [dh, offset] of levels as [number, number][]) {
        const yA = hA + dh;
        const yB = hB + dh;
        const ox = ((b[1] - a[1]) * offset) / dist;
        const oz = ((a[0] - b[0]) * offset) / dist;
        const sag = bundled ? Math.min(0.95, dist * 0.025) : 0.45;
        const steps = 6;
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const x0 = THREE.MathUtils.lerp(a[0], b[0], t0) + ox;
          const y0 = THREE.MathUtils.lerp(yA, yB, t0) - Math.sin(t0 * Math.PI) * sag;
          const z0 = THREE.MathUtils.lerp(a[1], b[1], t0) + oz;
          const x1 = THREE.MathUtils.lerp(a[0], b[0], t1) + ox;
          const y1 = THREE.MathUtils.lerp(yA, yB, t1) - Math.sin(t1 * Math.PI) * sag;
          const z1 = THREE.MathUtils.lerp(a[1], b[1], t1) + oz;
          wirePoints.push(x0, y0, z0, x1, y1, z1);
          if (thickCables && dh <= -2.0) {
            pushCableSegment(x0, y0, z0, x1, y1, z1, 0.024);
          }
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
    (r) => r.cls === 'primary' && hasPointIn(r.pts, (x, z) => z > 35 && z < 310 && Math.abs(x) < 55),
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
    keepProb = 0.2,
  ) => {
    const runs = deriveDividerRuns(polys, polys, axis, range, dashed ? 5.5 : 3.2, 0.0, [], 0);
    for (const run of runs) {
      for (const s of sampleAlongPolyline(run, dashed ? 5.2 : 2.8, 0.2)) {
        // Worn away along the highways (captures): skip patches, shorten the rest.
        if (laneRand() > keepProb) continue;
        const len = (dashed ? Math.min(2.3, s.len * 0.48) : s.len + 0.04) * (0.4 + laneRand() * 0.6);
        const nx = -Math.sin(s.angle) * offset;
        const nz = -Math.cos(s.angle) * offset;
        pushBox(lanePaintItems, s.x + nx, 0.068, s.z + nz, len, 0.015, widthM, s.angle, color);
      }
    }
  };

  const addSidewalkTree = (tx: number, tz: number, conical = false) => {
    q.identity();
    m4.compose(pos.set(tx, 0.35, tz), q, scl.set(0.85, 0.24, 0.85));
    curbedItems.push({ matrix: m4.clone(), color: new THREE.Color('#9e9589') });
    m4.compose(pos.set(tx, 1.35, tz), q, scl.set(0.8, 1.95, 0.8));
    trunkItems.push({ matrix: m4.clone() });
    if (conical) {
      m4.compose(pos.set(tx, 3.05, tz), q, scl.set(0.76, 2.35, 0.76));
      coniferItems.push({ matrix: m4.clone(), color: new THREE.Color('#7fa65a') });
    } else {
      m4.compose(pos.set(tx, 2.75, tz), q, scl.set(0.95, 1.45, 0.95));
      canopyItems.push({ matrix: m4.clone(), color: new THREE.Color('#84a95e') });
    }
    collider?.addCircle(tx, tz, 0.45, 0, 2.5, 8);
  };

  // Process west utility poles before south so the corner wire bridge links cleanly.
  const chevronColors: [string, string] = ['#1f2123', '#e9e6dd'];
  for (const approach of ['north', 'east', 'west', 'south'] as const) {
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
        const spacing = Number(anchor.poleSpacingM ?? 24);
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
          const poleHeights: number[] = [];
          for (const s of sampleAlongPolyline(row.curb as Pt[], spacing, 4)) {
            const outN = rowName === 'west-left' ? 0.55 : -0.55;
            const px = s.x;
            const pz = s.z + outN;
            const tall = rowName === 'west-left' && px > -42;
            const ph = tall ? 9.2 : 7.6;
            addUtilityPole(px, pz, s.angle, false, false, ph, tall);
            polePts.push([px, pz]);
            poleHeights.push(ph);
          }
          if (rowName === 'west-left') {
            firstWestLeftPole = polePts[0] ?? null;
            // Yellow street pole beside Tiktak / Corner LED north shopfront (west_left_01_front)
            addUtilityPole(-32.2, 20.6, -0.14, false, false, 7.0, false, true);
          }
          if (hasAny(feat.appearance.props, 'wire') || hasAny(feat.appearance.props, 'cable')) {
            addOverheadWires(polePts, rowName === 'west-left', poleHeights, rowName === 'west-left');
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
        const explicitPoles = anchor.poles as
          | {
              at: Pt;
              height?: number;
              twin?: boolean;
              transformer?: boolean;
              coils?: boolean;
              yellowCompanionAt?: Pt;
              drops?: [number, number, number][];
            }[]
          | undefined;
        const row = config.rows.find((r) => r.name === (anchor.row as string));
        type PoleInput = {
          at: Pt;
          height?: number;
          twin?: boolean;
          transformer?: boolean;
          coils?: boolean;
          yellowCompanionAt?: Pt;
          drops?: [number, number, number][];
        };
        const renderPoleChain = (poleInputs: PoleInput[] | undefined, bridgeStart?: Pt) => {
          if (!poleInputs?.length) return;
          const polePts: Pt[] = [];
          const poleHeights: number[] = [];
          for (const p of poleInputs) {
            const ph = p.height ?? 9.4;
            addUtilityPole(p.at[0], p.at[1], 0.21, Boolean(p.twin), Boolean(p.transformer), ph, Boolean(p.coils));
            polePts.push(p.at);
            poleHeights.push(ph);
            if (p.yellowCompanionAt) {
              addUtilityPole(p.yellowCompanionAt[0], p.yellowCompanionAt[1], 0.21, false, false, 6.9, false, true);
            }
            for (const [dx, dz, dy] of p.drops ?? []) {
              for (const wireH of [ph - 2.35, ph - 3.65]) {
                pushCableSegment(p.at[0], wireH, p.at[1], dx, dy, dz, 0.014);
                wirePoints.push(p.at[0], wireH, p.at[1], dx, dy, dz);
              }
            }
          }
          addOverheadWires(polePts, true, poleHeights, true);
          if (bridgeStart && polePts[0]) {
            addOverheadWires([bridgeStart, polePts[0]], true, [9.2, poleHeights[0]!], true);
          }
        };
        if (explicitPoles?.length) {
          renderPoleChain(explicitPoles, firstWestLeftPole ?? (anchor.cornerBridgeFrom as Pt | undefined));
        } else if (row?.curb.length && hasAny(feat.appearance.props, 'poles')) {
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
        renderPoleChain(anchor.leftPoles as PoleInput[] | undefined);
        for (const [a, b] of (anchor.crossWires as [Pt, Pt][] | undefined) ?? []) {
          addOverheadWires([a, b], true, [9.6, 9.6], true);
        }

        // Clean paved intersection streets ("roads going inside") with flared junction aprons and raised curbs
        const roadCenterC = new THREE.Color('#95928b');
        const roadEdgeC = new THREE.Color('#86827a');
        const pushBranchTri = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, y: number, cA: THREE.Color, cB: THREE.Color, cC: THREE.Color) => {
          branchPos.push(ax, y, az, bx, y, bz, cx, y, cz);
          branchCol.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b);
        };
        for (const road of (anchor.branchRoads as { pts: Pt[]; halfW: number; flareHalfW?: number; curbWidth?: number; centerLine?: boolean }[] | undefined) ?? []) {
          const pts = road.pts;
          const curbW = road.curbWidth ?? 1.9;
          for (let i = 1; i < pts.length; i++) {
            const p0 = pts[i - 1]!;
            const p1 = pts[i]!;
            const dx = p1[0] - p0[0];
            const dz = p1[1] - p0[1];
            const len = Math.hypot(dx, dz);
            if (len < 0.2) continue;
            const ux = dx / len;
            const uz = dz / len;
            const nx = -uz;
            const nz = ux;
            const ang = -Math.atan2(dz, dx);
            const steps = Math.max(4, Math.ceil(len / 5));
            const wStart = i === 1 ? (road.flareHalfW ?? road.halfW * 1.45) : road.halfW;
            const yRoad = 0.068;
            for (let s = 0; s < steps; s++) {
              const t0 = s / steps;
              const t1 = (s + 1) / steps;
              const hw0 = i === 1 ? THREE.MathUtils.lerp(wStart, road.halfW, Math.min(1, t0 * 2.2)) : road.halfW;
              const hw1 = i === 1 ? THREE.MathUtils.lerp(wStart, road.halfW, Math.min(1, t1 * 2.2)) : road.halfW;
              const x0 = THREE.MathUtils.lerp(p0[0], p1[0], t0);
              const z0 = THREE.MathUtils.lerp(p0[1], p1[1], t0);
              const x1 = THREE.MathUtils.lerp(p0[0], p1[0], t1);
              const z1 = THREE.MathUtils.lerp(p0[1], p1[1], t1);
              // Crowned 2-strip smooth concrete-asphalt deck (center -> left edge & right edge)
              pushBranchTri(x0, z0, x0 + nx * hw0, z0 + nz * hw0, x1 + nx * hw1, z1 + nz * hw1, yRoad, roadCenterC, roadEdgeC, roadEdgeC);
              pushBranchTri(x0, z0, x1 + nx * hw1, z1 + nz * hw1, x1, z1, yRoad, roadCenterC, roadEdgeC, roadCenterC);
              pushBranchTri(x0 - nx * hw0, z0 - nz * hw0, x0, z0, x1, z1, yRoad, roadEdgeC, roadCenterC, roadCenterC);
              pushBranchTri(x0 - nx * hw0, z0 - nz * hw0, x1, z1, x1 - nx * hw1, z1 - nz * hw1, yRoad, roadEdgeC, roadCenterC, roadEdgeC);
              // Clean roadside curbstones & sidewalk apron outside the highway junction nose
              const distFromMouth = (i - 1) * len + ((t0 + t1) * 0.5) * len;
              if (curbW > 0 && !(i === 1 && distFromMouth < 5.0)) {
                const segL = len / steps + 0.06;
                const mx = (x0 + x1) * 0.5;
                const mz = (z0 + z1) * 0.5;
                const hw = (hw0 + hw1) * 0.5;
                for (const sgn of [-1, 1]) {
                  pushBox(drainCurbItems, mx + nx * sgn * (hw + 0.12), 0.145, mz + nz * sgn * (hw + 0.12), segL, 0.16, 0.24, ang, '#b2aca1');
                  pushBox(drainCurbItems, mx + nx * sgn * (hw + 0.12 + curbW * 0.5), 0.115, mz + nz * sgn * (hw + 0.12 + curbW * 0.5), segL, 0.1, curbW, ang, '#aba59b');
                }
              }
              if (road.centerLine && s % 2 === 1) {
                const mx = (x0 + x1) * 0.5;
                const mz = (z0 + z1) * 0.5;
                pushBox(lanePaintItems, mx, yRoad + 0.008, mz, Math.min(2.4, len / steps * 0.52), 0.015, 0.14, ang, '#eae6dc');
              }
            }
            if (i > 1) {
              for (let k = 0; k < 10; k++) {
                const a0 = (k / 10) * Math.PI * 2;
                const a1 = ((k + 1) / 10) * Math.PI * 2;
                pushBranchTri(
                  p0[0], p0[1],
                  p0[0] + Math.cos(a0) * road.halfW, p0[1] - Math.sin(a0) * road.halfW,
                  p0[0] + Math.cos(a1) * road.halfW, p0[1] - Math.sin(a1) * road.halfW,
                  yRoad, roadCenterC, roadEdgeC, roadEdgeC,
                );
              }
            }
          }
        }

        // Ceremonial Saffron-Yellow Welcome Gate Archways spanning street entrances (Image 4 & Image 6)
        for (const gate of (anchor.archGates as { center: Pt; angle: number; span: number; height?: number; color?: string }[] | undefined) ?? []) {
          const h = gate.height ?? 7.0;
          const beamH = 1.55;
          const halfSpan = gate.span * 0.5;
          const col = gate.color ?? '#e5bd2c';
          const cos = Math.cos(gate.angle);
          const sin = Math.sin(gate.angle);
          // In Three.js rotateY(angle), local +Z (span across road) maps to (+sin, 0, +cos).
          for (const sgn of [-1, 1]) {
            const px = gate.center[0] + sin * sgn * halfSpan;
            const pz = gate.center[1] + cos * sgn * halfSpan;
            pushBox(archItems, px, h * 0.5, pz, 1.25, h, 1.15, gate.angle, col);
            pushBox(archItems, px, 0.35, pz, 1.42, 0.7, 1.32, gate.angle, '#c4971b');
            pushBox(archItems, px - cos * 0.58, h * 0.5, pz + sin * 0.58, 0.1, h - 0.8, 0.42, gate.angle, '#f4ecce');
            pushBox(archItems, px + cos * 0.58, h * 0.5, pz - sin * 0.58, 0.1, h - 0.8, 0.42, gate.angle, '#f4ecce');
            collider?.addBox(px, pz, 0.72, 0.66, -gate.angle, 0, h);
          }
          // Overhead horizontal gateway beam + stepped cornice cap
          pushBox(archItems, gate.center[0], h + beamH * 0.45, gate.center[1], 1.28, beamH, gate.span + 1.25, gate.angle, col);
          pushBox(archItems, gate.center[0], h + beamH * 0.96, gate.center[1], 1.48, 0.22, gate.span + 1.55, gate.angle, '#c99b1e');
          pushBox(archItems, gate.center[0], h + beamH * 0.45, gate.center[1], 1.32, beamH * 0.56, gate.span - 1.15, gate.angle, '#f0d772');
        }

        // Vacant plot wire-post fences, wild weed patches & palm trees (Images 1 & 2)
        for (const vf of (anchor.vacantFences as { pts: Pt[]; bushes?: Pt[]; palms?: Pt[] }[] | undefined) ?? []) {
          const pts = vf.pts;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1]!;
            const b = pts[i]!;
            const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
            const ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
            const posts = Math.max(2, Math.round(d / 2.4) + 1);
            for (let k = 0; k < posts; k++) {
              const t = k / (posts - 1);
              const px = THREE.MathUtils.lerp(a[0], b[0], t);
              const pz = THREE.MathUtils.lerp(a[1], b[1], t);
              pushBox(poleBandItems, px, 0.75, pz, 0.14, 1.5, 0.14, ang, '#9c968b');
              collider?.addCircle(px, pz, 0.1, 0, 1.5, 6);
            }
            for (const ry of [0.45, 0.9, 1.32]) {
              pushBox(railBarItems, (a[0] + b[0]) * 0.5, ry, (a[1] + b[1]) * 0.5, d, 0.035, 0.035, ang, '#75797c');
            }
          }
          for (const [bx, bz] of vf.bushes ?? []) {
            q.setFromAxisAngle(yAxis, (bx + bz) * 1.3);
            m4.compose(pos.set(bx, 0.42, bz), q, scl.set(1.4, 0.9, 1.2));
            shrubItems.push({ matrix: m4.clone(), color: new THREE.Color('#4f7332') });
          }
          for (const [tx, tz] of vf.palms ?? []) {
            q.identity();
            m4.compose(pos.set(tx, 3.2, tz), q, scl.set(0.95, 6.4, 0.95));
            trunkItems.push({ matrix: m4.clone() });
            for (let k = 0; k < 5; k++) {
              const fa = (k / 5) * Math.PI * 2;
              q.setFromEuler(new THREE.Euler(0.35, fa, 0.25));
              m4.compose(pos.set(tx + Math.cos(fa) * 1.15, 6.3, tz + Math.sin(fa) * 1.15), q, scl.set(2.4, 0.42, 0.78));
              canopyItems.push({ matrix: m4.clone(), color: new THREE.Color('#497331') });
            }
          }
        }

        // Open brick/concrete roadside drain (nali), concrete bridge slabs, broken brick rubble mounds, weeds & shoulder puddles
        const vergeRand = mulberry32(4177);
        const curbSegments = anchor.drainSegments as
          | { from: Pt; to: Pt; roadFrom: Pt; roadTo: Pt; rubbleDensity?: number; puddles?: boolean }[]
          | undefined;
        const cA = new THREE.Color('#9e8d73');
        const cB = new THREE.Color('#7f7463');
        const cC = new THREE.Color('#665c4e');
        const pushQuad = (a: Pt, b: Pt, c: Pt, d: Pt, y0: number, y1: number, colA: THREE.Color, colB: THREE.Color) => {
          vergePos.push(a[0], y0, a[1], b[0], y0, b[1], c[0], y1, c[1], a[0], y0, a[1], c[0], y1, c[1], d[0], y1, d[1]);
          vergeCol.push(colA.r, colA.g, colA.b, colA.r, colA.g, colA.b, colB.r, colB.g, colB.b, colA.r, colA.g, colA.b, colB.r, colB.g, colB.b, colB.r, colB.g, colB.b);
        };
        for (const seg of curbSegments ?? []) {
          const dx = seg.to[0] - seg.from[0];
          const dz = seg.to[1] - seg.from[1];
          const len = Math.hypot(dx, dz) || 1;
          const ang = -Math.atan2(dz, dx);
          const steps = Math.max(4, Math.round(len / 2.6));
          for (let i = 0; i < steps; i++) {
            const t0 = i / steps;
            const t1 = (i + 1) / steps;
            const sx = THREE.MathUtils.lerp(seg.from[0], seg.to[0], (t0 + t1) / 2);
            const sz = THREE.MathUtils.lerp(seg.from[1], seg.to[1], (t0 + t1) / 2);
            const rx0 = THREE.MathUtils.lerp(seg.roadFrom[0], seg.roadTo[0], t0);
            const rz0 = THREE.MathUtils.lerp(seg.roadFrom[1], seg.roadTo[1], t0);
            const rx1 = THREE.MathUtils.lerp(seg.roadFrom[0], seg.roadTo[0], t1);
            const rz1 = THREE.MathUtils.lerp(seg.roadFrom[1], seg.roadTo[1], t1);
            const fx0 = THREE.MathUtils.lerp(seg.from[0], seg.to[0], t0);
            const fz0 = THREE.MathUtils.lerp(seg.from[1], seg.to[1], t0);
            const fx1 = THREE.MathUtils.lerp(seg.from[0], seg.to[0], t1);
            const fz1 = THREE.MathUtils.lerp(seg.from[1], seg.to[1], t1);
            const segW = len / steps;
            const nx = dz / len;
            const nz = -dx / len;
            // Gravel/dirt verge ribbon sloping gently from drain outer wall to ragged asphalt shoulder
            const colInner = vergeRand() > 0.45 ? cA : cB;
            const colOuter = vergeRand() > 0.5 ? cB : cC;
            pushQuad([fx0 - nx * 0.25, fz0 - nz * 0.25], [fx1 - nx * 0.25, fz1 - nz * 0.25], [rx1 + nx * 0.2, rz1 + nz * 0.2], [rx0 + nx * 0.2, rz0 + nz * 0.2], 0.088, 0.056, colInner, colOuter);
            // Brick/concrete drain coping walls + dark drain trough (every 3rd bay topped by concrete bridge slab)
            if (i % 3 === 1) {
              pushBox(drainCurbItems, sx + nx * 0.28, 0.145, sz + nz * 0.28, segW + 0.03, 0.14, 0.72, ang, '#9e978b');
            } else {
              pushBox(drainCurbItems, sx + nx * 0.54, 0.125, sz + nz * 0.54, segW + 0.03, 0.12, 0.14, ang, vergeRand() > 0.4 ? '#8f614d' : '#8f8779');
              pushBox(drainCurbItems, sx + nx * 0.02, 0.125, sz + nz * 0.02, segW + 0.03, 0.12, 0.14, ang, vergeRand() > 0.4 ? '#8c5d4a' : '#8b8478');
              pushBox(drainTroughItems, sx + nx * 0.28, 0.075, sz + nz * 0.28, segW + 0.03, 0.04, 0.36, ang, '#2c2925');
            }
            // Occasional yellow concrete roadside hazard bollard beside drain
            if (i % 6 === 2) {
              pushBox(bollardItems, sx - nx * 0.38, 0.34, sz - nz * 0.38, 0.16, 0.54, 0.16, ang, '#e3be36');
            }
            // Sparse small brick/gravel pebbles along the outer drain wall (kept modest so road stays clean)
            const rubCount = Math.round((seg.rubbleDensity ?? 0.6) * (0.3 + vergeRand() * 0.85));
            for (let k = 0; k < rubCount; k++) {
              const along = vergeRand();
              const across = 0.06 + vergeRand() * 0.28;
              const rx = THREE.MathUtils.lerp(THREE.MathUtils.lerp(fx0, fx1, along), THREE.MathUtils.lerp(rx0, rx1, along), across);
              const rz = THREE.MathUtils.lerp(THREE.MathUtils.lerp(fz0, fz1, along), THREE.MathUtils.lerp(rz0, rz1, along), across);
              const rs = 0.045 + vergeRand() * 0.065;
              q.setFromEuler(new THREE.Euler(vergeRand() * 0.4, vergeRand() * 3.1, vergeRand() * 0.4));
              m4.compose(pos.set(rx, 0.066 + rs * 0.3, rz), q, scl.set(rs * 1.4, rs * 0.65, rs * 1.1));
              rubbleItems.push({
                matrix: m4.clone(),
                color: new THREE.Color(['#9c5e47', '#b16f56', '#897f70', '#79685a', '#9c8f7a'][Math.floor(vergeRand() * 5)]!),
              });
            }
            if (vergeRand() > 0.82) {
              const wx = sx - nx * (0.24 + vergeRand() * 0.35);
              const wz = sz - nz * (0.24 + vergeRand() * 0.35);
              const ws = 0.16 + vergeRand() * 0.16;
              q.setFromAxisAngle(yAxis, vergeRand() * 6.28);
              m4.compose(pos.set(wx, 0.12, wz), q, scl.set(ws * 1.3, ws * 0.55, ws));
              shrubItems.push({ matrix: m4.clone(), color: new THREE.Color(['#566f34', '#637a3c', '#4a612d'][Math.floor(vergeRand() * 3)]!) });
            }
            if (seg.puddles && vergeRand() > 0.82) {
              const px = THREE.MathUtils.lerp(sx, (rx0 + rx1) / 2, 0.32 + vergeRand() * 0.22);
              const pz = THREE.MathUtils.lerp(sz, (rz0 + rz1) / 2, 0.32 + vergeRand() * 0.22);
              pushBox(puddleItems, px, 0.068, pz, 1.0 + vergeRand() * 1.1, 0.01, 0.55 + vergeRand() * 0.6, ang + (vergeRand() - 0.5) * 0.3, '#44505c');
            }
          }
        }
      } else if (feat.id === 'east_outer_apron') {
        for (const [x, z] of (anchor.treePositions as Pt[] | undefined) ?? []) addSidewalkTree(x, z);
      } else if (feat.id === 'west_sidewalk_trees' || feat.id === 'south_sidewalk_trees') {
        if (anchor.disabled === true) continue;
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
            addSidewalkTree(s.x + offX, s.z + offZ, Boolean(anchor.conical));
          }
        }
      } else if (feat.id === 'west_lane_markings' || feat.id === 'east_lane_markings' || feat.id === 'north_lane_markings' || feat.id === 'south_center_line') {
        const col = String(anchor.color ?? '#e9e6dd');
        const dashed = anchor.dashed !== false;
        const widthM = Number(anchor.widthM ?? 0.14);
        if (feat.id === 'south_center_line') {
          addLaneMarkings(southPrimary, 'z', (anchor.rangeZ as [number, number]) ?? [62, 155], 0, col, widthM, dashed, 0.48);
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
    instanced(crownGeometry(16, 1.15, true).scale(0.5, 0.5, 0.5), leafMaterial(), shrubItems, 'median shrubs'),
  );
  // Leaves for the trees of the corner garden at the chowk.
  addInst(
    instanced(
      crownGeometry(150, 0.62),
      leafMaterial(),
      GARDEN_TREES.map(([x, z, tall], i) => {
        q.setFromEuler(new THREE.Euler(0, i * 2.1, 0));
        const [y, wide, high] = tall ? [5.2, 3.1, 2.1] : [2.75 + i * 0.1, 1.25, 1.2];
        m4.compose(pos.set(x, y, z), q, scl.set(wide, high, wide));
        const color = new THREE.Color(['#8FA85C', '#7E9E50', '#98AF62'][i % 3]!);
        return { matrix: m4.clone(), color };
      }),
      'corner garden trees',
    ),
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
      crownGeometry(46, 0.95),
      leafMaterial(),
      canopyItems,
      'median tree canopies',
    ),
  );
  addInst(
    instanced(
      columnGeometry(150, 0.16),
      leafMaterial(),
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
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.92), drainCurbItems, 'roadside drain walls'));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.96), drainTroughItems, 'roadside drain channel', false));
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.72), bollardItems, 'roadside hazard bollards'));
  addInst(instanced(new THREE.DodecahedronGeometry(1, 0), stdMat(0.96), rubbleItems, 'brick and gravel rubble'));
  addInst(
    instanced(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshPhysicalMaterial({ roughness: 0.14, metalness: 0.08, clearcoat: 0.85, clearcoatRoughness: 0.12 }),
      puddleItems,
      'roadside puddles',
      false,
    ),
  );
  if (branchPos.length) {
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.Float32BufferAttribute(branchPos, 3));
    bGeo.setAttribute('color', new THREE.Float32BufferAttribute(branchCol, 3));
    bGeo.computeVertexNormals();
    const bMesh = new THREE.Mesh(
      bGeo,
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    bMesh.name = 'intersection branch roads';
    bMesh.receiveShadow = true;
    group.add(bMesh);
  }
  addInst(instanced(new THREE.BoxGeometry(1, 1, 1), stdMat(0.72), archItems, 'welcome gate arches'));
  if (vergePos.length) {
    const vGeo = new THREE.BufferGeometry();
    vGeo.setAttribute('position', new THREE.Float32BufferAttribute(vergePos, 3));
    vGeo.setAttribute('color', new THREE.Float32BufferAttribute(vergeCol, 3));
    vGeo.computeVertexNormals();
    const vergeMesh = new THREE.Mesh(
      vGeo,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, side: THREE.DoubleSide }),
    );
    vergeMesh.name = 'roadside gravel verge';
    vergeMesh.receiveShadow = true;
    group.add(vergeMesh);
  }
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
  addInst(
    instanced(
      new THREE.TorusGeometry(0.28, 0.055, 6, 14),
      new THREE.MeshStandardMaterial({ color: '#1b1d1f', roughness: 0.9 }),
      cableCoilItems,
      'pole cable coils',
    ),
  );
  addInst(
    instanced(
      new THREE.CylinderGeometry(1, 1, 1, 6),
      new THREE.MeshStandardMaterial({ color: '#1d1f21', roughness: 0.88 }),
      thickCableItems,
      'bundled telecom cables',
    ),
  );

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
