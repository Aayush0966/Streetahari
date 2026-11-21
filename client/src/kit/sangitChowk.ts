import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The island at the centre of Sangit Chowk (संगीत चोक), the junction on the lane behind
 * QFX. Modelled from the landmark Street View captures (sangit_chowk_13_wide at ~4 m,
 * the sweep02 compass views at ~9 m, 06_wide at 18 m); reference only, never shipped.
 * The flagpole was placed by four rays that meet within 0.5 m.
 *
 *   - an octagonal cream kerb ~3.3 m across with planted ground inside
 *   - a white grid fence trimmed with red loops, white posts at the corners each topped
 *     by a coloured lamp globe (yellow, red, blue, green)
 *   - a black granite pedestal at the centre, its north face inscribed (rows of names)
 *     under a dark band lettered संगीत चोक, a white sculpture on top (its form is not
 *     resolved at this distance: kept as a simple seated figure)
 *   - a steel flagpole at the north-east of the fence, ~9 m, with the Nepal flag, two
 *     CCTV domes and a floodlight
 *
 * Left out: the white-wrapped bamboo pole leaning over it in 13_wide (looks temporary).
 * Built at the origin, +y up, -z north; World places it at the landmark anchor.
 */

export const SANGIT_RADIUS = 1.65; // kerb octagon, centre to corner
export const SANGIT_FLAG_TOP = 9.3;

const KERB_H = 0.32;
const FENCE_H = 0.95;
const FLAGPOLE: [number, number] = [0.95, -0.95]; // east, north of the centre

const PALETTE = {
  kerb: '#e1c4ba', // salmon-pink in the sweep and 06_wide views
  soil: '#5d7a3a',
  shrub: '#4f7f33',
  white: '#f2f0ea',
  loop: '#c8323a',
  granite: '#24262a',
  graniteTop: '#3a3c40',
  sculpture: '#f1efe9',
  steel: '#a9adb1',
  crimson: '#c8102e',
  flagBlue: '#003893',
  camera: '#f4f4f2',
};
const GLOBES = ['#f2d23a', '#d8343a', '#3b6fd0', '#3aa04a'];

class Parts {
  readonly byColour = new Map<string, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, colour: string) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    const list = this.byColour.get(colour) ?? [];
    list.push(g);
    this.byColour.set(colour, list);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, colour: string, yaw = 0) {
    this.add(new THREE.BoxGeometry(w, h, d).rotateY(yaw).translate(x, y + h / 2, z), colour);
  }
}

/** North face of the pedestal: the name band and the engraved rows below it. */
function plaqueTexture(): THREE.Texture | null {
  if (typeof document === 'undefined') return null; // tests / workers
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#202226';
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = '#141518';
  g.fillRect(0, 0, 256, 86);
  g.fillStyle = '#f1efe9';
  g.font = '700 46px "Noto Sans Devanagari", "Noto Sans", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('संगीत चोक', 128, 44);
  // Engraved names: short pale rows in two columns.
  g.fillStyle = '#8d8f93';
  for (let row = 0; row < 18; row++) {
    for (const col of [0, 1]) {
      const w = 70 + ((row * 37 + col * 53) % 40);
      g.fillRect(18 + col * 120, 110 + row * 21, w, 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Octagon corners at the kerb edge, as CylinderGeometry lays them out (x = sin, z = cos). */
function corners(r: number) {
  return Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    return new THREE.Vector2(Math.sin(a) * r, Math.cos(a) * r);
  });
}

function island(p: Parts) {
  p.add(
    new THREE.CylinderGeometry(SANGIT_RADIUS, SANGIT_RADIUS + 0.05, KERB_H, 8).translate(
      0,
      KERB_H / 2,
      0,
    ),
    PALETTE.kerb,
  );
  p.add(
    new THREE.CylinderGeometry(SANGIT_RADIUS - 0.1, SANGIT_RADIUS - 0.1, 0.05, 8).translate(
      0,
      KERB_H + 0.02,
      0,
    ),
    PALETTE.soil,
  );
  for (let i = 0; i < 7; i++) {
    const a = 0.4 + (i * Math.PI * 2) / 7;
    const r = 0.25 + (i % 2) * 0.12;
    p.add(
      new THREE.IcosahedronGeometry(0.22 + (i % 3) * 0.05, 0)
        .scale(1, 0.7, 1)
        .translate(
          Math.sin(a) * (SANGIT_RADIUS - 0.45) * (1 - r * 0.3),
          KERB_H + 0.15,
          Math.cos(a) * (SANGIT_RADIUS - 0.45) * (1 - r * 0.3),
        ),
      PALETTE.shrub,
    );
  }
}

/** Grid panels between the corner posts, red loops along their top and bottom rails. */
function fence(p: Parts) {
  const pts = corners(SANGIT_RADIUS - 0.08);
  const y0 = KERB_H;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const len = a.distanceTo(b);
    const yaw = -Math.atan2(b.y - a.y, b.x - a.x);
    for (const y of [y0 + 0.08, y0 + FENCE_H - 0.04])
      p.box(len, 0.04, 0.035, mid.x, y, mid.y, PALETTE.white, yaw);
    const bars = Math.round(len / 0.12);
    for (let k = 1; k < bars; k++) {
      const t = k / bars;
      p.box(
        0.018,
        FENCE_H - 0.06,
        0.018,
        a.x + (b.x - a.x) * t,
        y0 + 0.04,
        a.y + (b.y - a.y) * t,
        PALETTE.white,
        yaw,
      );
    }
    const loops = Math.max(4, Math.round(len / 0.14));
    for (let k = 0; k < loops; k++) {
      const t = (k + 0.5) / loops;
      for (const y of [y0 + 0.2, y0 + FENCE_H - 0.17]) {
        p.add(
          new THREE.TorusGeometry(0.06, 0.009, 3, 8)
            .rotateY(yaw)
            .translate(a.x + (b.x - a.x) * t, y, a.y + (b.y - a.y) * t),
          PALETTE.loop,
        );
      }
    }
    // Corner post and its lamp globe.
    p.box(0.13, FENCE_H + 0.16, 0.13, a.x, y0, a.y, PALETTE.white);
    p.add(
      new THREE.SphereGeometry(0.13, 10, 8).translate(a.x, y0 + FENCE_H + 0.3, a.y),
      GLOBES[i % GLOBES.length]!,
    );
  });
}

function pedestal(p: Parts, plaque: THREE.Texture | null, group: THREE.Group) {
  const y = KERB_H;
  p.box(1.05, 0.22, 0.8, 0, y, 0, PALETTE.graniteTop);
  p.box(0.82, 1.75, 0.52, 0, y + 0.22, 0, PALETTE.granite);
  p.box(0.94, 0.1, 0.62, 0, y + 1.97, 0, PALETTE.graniteTop);
  if (plaque) {
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 1.56),
      new THREE.MeshStandardMaterial({ map: plaque, roughness: 0.45 }),
    );
    face.name = 'sangit-chowk-plaque';
    // North face: the plane's front turned to -z.
    face.rotation.y = Math.PI;
    face.position.set(0, y + 0.22 + 0.9, -0.262);
    group.add(face);
  }
  // White sculpture: a seated figure on a low plinth (form not resolved in the captures).
  const top = y + 2.07;
  p.box(0.6, 0.14, 0.4, 0, top, 0, PALETTE.sculpture);
  p.add(
    new THREE.CapsuleGeometry(0.17, 0.32, 4, 10).rotateZ(0.18).translate(0.02, top + 0.5, 0),
    PALETTE.sculpture,
  );
  p.add(new THREE.SphereGeometry(0.13, 12, 10).translate(0.07, top + 0.92, 0), PALETTE.sculpture);
  p.add(
    new THREE.CapsuleGeometry(0.07, 0.34, 3, 8).rotateZ(1.1).translate(-0.12, top + 0.55, -0.12),
    PALETTE.sculpture,
  );
  p.add(
    new THREE.CapsuleGeometry(0.07, 0.3, 3, 8).rotateZ(-0.9).translate(0.16, top + 0.32, -0.1),
    PALETTE.sculpture,
  );
}

/** Nepal's double pennant, `h` tall, hoist at x = 0, facing ±z. */
function nepalFlag(h: number) {
  const outline = (s: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-s, -s);
    shape.lineTo(h * 0.82 + s, -s);
    shape.lineTo(h * 0.3, h * 0.45);
    shape.lineTo(h * 0.76 + s, h * 0.45);
    shape.lineTo(0 - s, h + s);
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  };
  return { border: outline(0.04), field: outline(0) };
}

function flagpole(p: Parts) {
  const [x, z] = FLAGPOLE;
  p.add(
    new THREE.CylinderGeometry(0.05, 0.08, SANGIT_FLAG_TOP, 10).translate(
      x,
      SANGIT_FLAG_TOP / 2,
      z,
    ),
    PALETTE.steel,
  );
  p.add(
    new THREE.SphereGeometry(0.08, 8, 6).translate(x, SANGIT_FLAG_TOP + 0.05, z),
    PALETTE.steel,
  );
  const flagH = 1.15;
  const { border, field } = nepalFlag(flagH);
  // Flying north, in the plane of the junction's north–south lane: one blue border with
  // the crimson field a few millimetres proud of it on each side.
  const y = SANGIT_FLAG_TOP - flagH - 0.15;
  for (const g of [border, field]) g.rotateY(Math.PI / 2);
  p.add(border.translate(x, y, z - 0.06), PALETTE.flagBlue);
  p.add(field.clone().translate(x + 0.006, y, z - 0.06), PALETTE.crimson);
  p.add(field.translate(x - 0.006, y, z - 0.06), PALETTE.crimson);
  // Floodlight and two CCTV domes on a bracket.
  p.box(0.9, 0.05, 0.05, x, 6.6, z, PALETTE.steel);
  p.box(0.34, 0.26, 0.12, x - 0.4, 6.68, z - 0.04, '#d9dbd8');
  for (const dx of [0.25, 0.45])
    p.add(new THREE.SphereGeometry(0.09, 10, 8).translate(x + dx, 6.5, z), PALETTE.camera);
}

function bake(p: Parts, group: THREE.Group) {
  for (const [colour, parts] of p.byColour) {
    const merged = mergeGeometries(parts, false);
    parts.forEach((g) => g.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(
      merged,
      new THREE.MeshStandardMaterial({
        color: colour,
        roughness: colour === PALETTE.steel ? 0.35 : 0.8,
        metalness: colour === PALETTE.steel ? 0.6 : 0,
        side:
          colour === PALETTE.crimson || colour === PALETTE.flagBlue
            ? THREE.DoubleSide
            : THREE.FrontSide,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

export function buildSangitChowk(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sangit-chowk-island';
  const p = new Parts();
  island(p);
  fence(p);
  pedestal(p, plaqueTexture(), group);
  flagpole(p);
  bake(p, group);
  return group;
}
