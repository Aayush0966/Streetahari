import * as THREE from 'three';
import type { BuildingRecord } from '../world/phase0';
import type { CollisionWorld } from '../world/collision';
import {
  allocateSignSkins,
  art,
  Buckets,
  Elev,
  buildLot,
  Lot,
  type DynamicSignSpec,
  type FaceSpec,
  type Storey,
} from './chowkKit';

// Sangit sweeps 02/045, 02/090 and 13/174. The corner forms are visible in the
// panoramas. Shop widths and the returns along the lanes are estimates.
export const sangitSigns: DynamicSignSpec[] = [
  { key: 'electrical', text: 'बिजुली पसल', bg: '#f4efe0', fg: '#b02826', border: '#207963' },
  { key: 'guest', text: 'TIRUPATI GUEST HOUSE', bg: '#303139', fg: '#fcd064', wide: true },
];

type Style = 'gallery' | 'glass' | 'lodge' | 'shop';
interface Front {
  dir: [number, number];
  wall: string;
  trim: string;
  style: Style;
  levels: number;
  sign?: string;
  returnDir?: [number, number];
}

const fronts: Record<string, Front> = {
  '0a76b6a8': { dir: [-0.6, 0.8], wall: '#e0d2ac', trim: '#a49b8b', style: 'gallery', levels: 3 },
  '1ff42e1a': {
    dir: [-0.65, 0.76],
    wall: '#777576',
    trim: '#d3c6b3',
    style: 'lodge',
    levels: 2,
    sign: 'guest',
    returnDir: [0.76, 0.65],
  },
  eea4b76c: { dir: [0.2, -1], wall: '#ded5bc', trim: '#ac8165', style: 'gallery', levels: 4 },
  '6bbf519b': { dir: [0.2, -1], wall: '#96adb8', trim: '#e5e5dd', style: 'shop', levels: 2 },
  '7bbe3074': {
    dir: [0.3, -1],
    wall: '#ce908c',
    trim: '#f3d1b6',
    style: 'gallery',
    levels: 3,
    sign: 'electrical',
    returnDir: [1, 0.32],
  },
  '3e6be03f': {
    dir: [0, -1],
    wall: '#464e5b',
    trim: '#bb3736',
    style: 'glass',
    levels: 3,
    returnDir: [-1, 0],
  },
  '3e7fc67e': { dir: [0, 1], wall: '#a5bdc4', trim: '#55869b', style: 'shop', levels: 0 },
  '0612ef05': {
    dir: [0, 1],
    wall: '#e8dfc6',
    trim: '#f6f0d7',
    style: 'gallery',
    levels: 3,
    returnDir: [-1, 0],
  },
};

function frontage(lot: Lot, front: Front, dir: [number, number], side: boolean): FaceSpec {
  const width = lot.face(dir).width;
  const count = Math.max(2, Math.round(width / 3.45));
  const bay = width / count;
  const { style, trim, wall } = front;
  const glass = style === 'glass';
  const floors = Array.from({ length: front.levels }, (_, i): Storey => {
    if (glass)
      return {
        kind: 'curtain',
        skin: art.darkGlass,
        slab: trim,
        pierColour: trim,
        piers: [0, width / 2 - 0.14, width - 0.28],
      };
    const balcony = style === 'gallery' || style === 'lodge';
    return {
      kind: balcony ? 'balcony' : 'windows',
      slab: trim,
      rail: style === 'lodge' ? '#4c4c48' : '#dad5cb',
      railKind: style === 'gallery' && !front.sign && i === 0 ? 'baluster' : 'bars',
      wins: Array.from({ length: count }, (_, j) => ({
        x: bay * (j + 0.13),
        w: bay * 0.74,
        cols: 3,
        rows: 2,
        h: balcony ? 2.02 : 1.48,
        sill: balcony ? 0.34 : 0.84,
        frame: style === 'lodge' ? '#695e57' : '#e6ded2',
        tint: '#99a6ac',
      })),
    };
  });
  return {
    dir,
    pier: wall,
    fascia: trim,
    recess: 0.88,
    floors,
    roofRail: glass ? 'glass' : 'bars',
    roofRailColour: '#726e68',
    bays: Array.from({ length: count }, (_, i) => ({
      kind: i === 0 && !side ? 'glass' : 'shutter',
      w: bay,
      tint: i % 2 ? '#59646a' : '#444647',
      canopy: !side && i % 2 === 0 ? (glass ? '#34383d' : '#8e4439') : undefined,
      canopyStripe: '#e2d8bd',
      canopyDrop: 0.28,
    })),
    extra(e, top) {
      e.box(0, 0.04, 0, width, 0.16, 1.05, '#a39a8c');
      e.floor(0, 0, width, 1.05, 0.2);
      e.box(0, top - 0.12, -0.44, width, 0.2, 1.18, trim);
      if (side) return;
      if (front.levels > 1) {
        e.box(0.14, top + 1.92, -3.1, width - 0.28, 0.12, 3.42, glass ? '#872f29' : '#62676b');
        for (let j = 0; j <= count; j++) {
          e.box(0.16 + ((width - 0.4) * j) / count, top, -0.14, 0.07, 1.94, 0.08, '#484647');
        }
        e.tank(width * 0.66, top, -4.2, '#383a39');
      }
      if (style === 'gallery') {
        for (let i = 0; i < front.levels; i++) {
          const y = 3.65 + i * 3.1;
          const x = i % 2 ? width - 0.71 : 0.71;
          e.cylinder(x, y, 0.14, 0.18, 0.25, '#a55135');
          e.put(new THREE.IcosahedronGeometry(0.26, 0).translate(x, y + 0.42, 0.14), '#52703a');
        }
      }
      if (glass) {
        for (const x of [0, width / 2 - 0.13, width - 0.26]) {
          e.box(x, 3.4, 0.15, 0.26, top - 3.4, 0.2, trim);
        }
      }
    },
  };
}

// The east curtain wall rises behind the department store. The rear and
// unseen roof are extrapolated from the plain concrete flank in the survey.
function hotel(lot: Lot, height: number, buckets: Buckets) {
  buckets.extrude(lot.ring, 0, height, '#b3afa6');
  const frame = '#d1d7d6';
  const floor = height / 8;
  for (const edge of lot.edges()) {
    const e = new Elev(edge, buckets, null);
    const w = edge.width;
    e.box(0, height, -0.22, w, 0.64, 0.25, '#a5a7a6');
    e.box(0, height + 0.64, -0.26, w, 0.1, 0.35, frame);
    if (edge.out.x > 0.9) {
      const bay = w / 10;
      const blues = ['#7ba6bc', '#749db5', '#89aec3', '#7296ae'];
      for (let j = 0; j < 8; j++) {
        const y = j * floor;
        for (let k = 0; k < 10; k++) {
          const x = k * bay;
          e.box(x, y, 0, bay, floor, 0.13, blues[(j + k * k + k) % 4]!, 'glazing');
          e.box(x, y, 0.14, 0.05, floor, 0.06, frame);
        }
        e.box(0, y, 0.13, w, 0.48, 0.05, '#517d96');
        e.box(0, y + floor - 0.8, 0.13, w, 0.045, 0.07, frame);
      }
      for (const x of [0, w - 0.26]) e.box(x, 0, 0, 0.26, height, 0.32, frame);
      e.box(0, height - 1.45, 0.21, w, 1.48, 0.14, '#f3f4ec');
      for (let i = 0; i < 10; i++) {
        e.box(i * bay, height - 1.36, 0.36, bay, i % 3 === 0 ? 0.95 : 0.45, 0.04, '#266796');
      }
      e.tank(w * 0.35, height, -6, '#343638');
      e.tank(w * 0.35 + 1.8, height, -6, '#454645');
    } else {
      for (let j = 1; j < 8; j++) {
        for (let x = 2; x < w - 2; x += 4.4) {
          const y = j * floor + 1.1;
          e.glass(x, y, 0.11, 1.32, 1.3, 2, 1, art.glass, '#777672');
          e.box(x - 0.15, y + 1.38, 0, 1.62, 0.1, 0.37, '#cecac0');
        }
      }
      e.box(0.63, 0, 0, 0.15, height, 0.15, '#8a8b87');
    }
  }
}

// Mechi Kali Pokhari, photo 13. Fit the two white tiers to the mapped
// rectangular island. Rail spacing and roof mouldings are inferred.
function pavilion(lot: Lot, buckets: Buckets) {
  const [edge, side] = lot.edges();
  if (!edge || !side) return;
  const e = new Elev(edge, buckets, null);
  const w = edge.width,
    d = side.width;
  const white = '#f3f1ea';
  const stone = '#cec5b6';
  const slab = (scale: number, y: number, height: number, colour: string) =>
    e.box((w * (1 - scale)) / 2, y, (-d * (1 + scale)) / 2, w * scale, height, d * scale, colour);
  const roof = (base: number, top: number, y: number, h: number) => {
    const geo = new THREE.CylinderGeometry(top, base, h, 4)
      .rotateY(Math.PI / 4)
      .scale(w / Math.SQRT2, 1, d / Math.SQRT2)
      .translate(w / 2, y + h / 2, -d / 2);
    e.put(geo, white);
  };
  slab(1.15, 0, 0.26, '#79796a');
  slab(1.08, 0.26, 0.26, stone);
  slab(1, 0.52, 0.17, white);
  for (const face of lot.edges()) {
    const f = new Elev(face, buckets, null);
    const span = (f.W - 0.6) / 4;
    for (let i = 0; i < 4; i++) {
      const x = 0.3 + i * span;
      f.cylinder(x, 0.69, -0.3, 0.15, 2.88, white);
      for (const y of [0.69, 3.31]) f.box(x - 0.23, y, -0.53, 0.46, 0.26, 0.46, stone);
      if (i === 2) continue;
      f.box(x, 1.48, -0.37, span, 0.11, 0.14, white);
      for (let j = 1; j < 6; j++) f.cylinder(x + (span * j) / 6, 0.69, -0.3, 0.04, 0.8, white);
    }
  }
  slab(1.08, 3.56, 0.19, stone);
  slab(1.16, 3.75, 0.12, white);
  roof(1.16, 0.49, 3.87, 1.07);
  slab(0.49, 4.94, 0.46, stone);
  slab(0.66, 5.4, 0.11, white);
  roof(0.66, 0.035, 5.51, 1.24);
  e.cylinder(w / 2, 6.75, -d / 2, 0.055, 0.45, '#bb8938');
}

export function buildDistrictFrontages(
  buildings: BuildingRecord[],
  map: THREE.Texture,
  signs: DynamicSignSpec[],
  collider: CollisionWorld,
) {
  const skins = allocateSignSkins(signs);
  const buckets = new Buckets();
  const replaced = new Set<string>();
  for (const building of buildings) {
    const id = building.id.slice(0, 8);
    const front = fronts[id];
    const ring = building.polys[0]?.[0];
    if (!ring) continue;
    if (building.lm === 'mechikali_pokhari' || id === '6dffbac0') {
      const lot = new Lot(ring);
      if (building.lm === 'mechikali_pokhari') pavilion(lot, buckets);
      else hotel(lot, building.h, buckets);
      collider.addRing(ring, 0, building.h);
      replaced.add(building.id);
      continue;
    }
    if (!front) continue;
    const lot = new Lot(ring);
    const main = frontage(lot, front, front.dir, false);
    const faces = [main];
    if (front.returnDir) faces.push(frontage(lot, front, front.returnDir, true));
    const sign = front.sign && skins.get(front.sign);
    if (sign && main.floors[0]) {
      const w = lot.face(front.dir).width;
      main.floors[0].signs = [{ x: 0.25, w: w - 0.5, y: 0.06, h: 0.92, z: 0.55, skin: sign }];
    }
    buildLot(
      {
        id,
        name: 'Sangit Chowk',
        wall: front.wall,
        ground: 3.4,
        levels: Array(front.levels).fill(3.1),
        faces,
        parapet: 0.78,
      },
      ring,
      buckets,
      collider,
    );
    replaced.add(building.id);
  }
  return {
    meshes: buckets.meshes(map, 'Sangit shops, Gorakha Hotel and Mechi Kali pavilion'),
    replaced,
  };
}
