import type { AreaRecord } from '../world/phase0';
import type { CityMap, ViewState } from '../world/World';

/** Map colours: the interface's blues, with streets in cream and highways in turmeric. */
const INK = {
  land: '#16335c',
  block: '#33568a',
  marked: '#7f9fca',
  street: '#8ea6c6',
  highway: '#f0b83c',
  water: '#58b4dc',
  garden: '#3d7a5c',
};
const HIGHWAYS = new Set(['trunk', 'primary']);

/** Metres shown, a little beyond the modelled town. */
export const MAP_BOUNDS = { x0: -330, x1: 460, z0: -330, z1: 460 };
const SCALE = 2; // px per metre of the pre-drawn sheet

/** The still part of the map, drawn once. */
export function drawSheet(map: CityMap): HTMLCanvasElement {
  const { x0, x1, z0, z1 } = MAP_BOUNDS;
  const c = document.createElement('canvas');
  c.width = (x1 - x0) * SCALE;
  c.height = (z1 - z0) * SCALE;
  const g = c.getContext('2d')!;
  g.fillStyle = INK.land;
  g.fillRect(0, 0, c.width, c.height);
  g.scale(SCALE, SCALE);
  g.translate(-x0, -z0);
  const rings = (polys: AreaRecord['polys']) => {
    g.beginPath();
    for (const poly of polys)
      for (const ring of poly) {
        for (let i = 0; i < ring.length; i += 2) {
          if (i) g.lineTo(ring[i]!, ring[i + 1]!);
          else g.moveTo(ring[i]!, ring[i + 1]!);
        }
        g.closePath();
      }
    g.fill('evenodd');
  };
  for (const kind of ['garden', 'water'] as const) {
    g.fillStyle = INK[kind];
    for (const a of map.areas) if (a.kind === kind) rings(a.polys);
  }
  g.lineCap = g.lineJoin = 'round';
  for (const big of [false, true])
    for (const r of map.roads) {
      if (HIGHWAYS.has(r.cls) !== big) continue;
      g.strokeStyle = big ? INK.highway : INK.street;
      g.lineWidth = big ? 9 : Math.max(2.2, r.w * 0.8);
      g.beginPath();
      for (let i = 0; i < r.pts.length; i += 2) g.lineTo(r.pts[i]!, r.pts[i + 1]!);
      g.stroke();
    }
  for (const b of map.buildings) {
    g.fillStyle = b.lm ? INK.marked : INK.block;
    rings(b.polys);
  }
  return c;
}

export interface MapFrame {
  /** Canvas size in CSS pixels. */
  w: number;
  h: number;
  ratio: number;
  /** World point at the canvas centre, and pixels per metre. */
  cx: number;
  cz: number;
  scale: number;
}

export function toWorld(f: MapFrame, px: number, py: number) {
  return { x: f.cx + (px - f.w / 2) / f.scale, z: f.cz + (py - f.h / 2) / f.scale };
}

/** One frame: the sheet, the traffic and an arrow for the visitor. */
export function drawMap(
  g: CanvasRenderingContext2D,
  sheet: HTMLCanvasElement,
  f: MapFrame,
  view: ViewState,
  vehicles: Iterable<{ x: number; z: number }>,
) {
  const { w, h, ratio, cx, cz, scale } = f;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = INK.land;
  g.fillRect(0, 0, w, h);
  const { x0, x1, z0, z1 } = MAP_BOUNDS;
  const px = (x: number) => (x - cx) * scale + w / 2;
  const py = (z: number) => (z - cz) * scale + h / 2;
  g.drawImage(sheet, px(x0), py(z0), (x1 - x0) * scale, (z1 - z0) * scale);

  g.fillStyle = '#fff8e8';
  for (const v of vehicles) {
    g.beginPath();
    g.arc(px(v.x), py(v.z), 1.6, 0, Math.PI * 2);
    g.fill();
  }

  // The visitor: a cone for what is in view and an arrow for the direction.
  const x = px(view.x);
  const y = py(view.z);
  g.save();
  g.translate(x, y);
  g.rotate((view.heading * Math.PI) / 180);
  const reach = 46;
  const cone = g.createRadialGradient(0, 0, 4, 0, 0, reach);
  cone.addColorStop(0, 'rgba(255, 248, 232, 0.6)');
  cone.addColorStop(1, 'rgba(255, 248, 232, 0)');
  g.fillStyle = cone;
  g.beginPath();
  g.moveTo(0, 0);
  g.arc(0, 0, reach, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5);
  g.closePath();
  g.fill();
  g.beginPath();
  g.moveTo(0, -9);
  g.lineTo(6.5, 7);
  g.lineTo(0, 3.4);
  g.lineTo(-6.5, 7);
  g.closePath();
  g.fillStyle = '#d3202f';
  g.strokeStyle = '#fff8e8';
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.stroke();
  g.fill();
  g.restore();
}
