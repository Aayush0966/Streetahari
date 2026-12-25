import * as THREE from 'three';
import { NIGHT } from '../world/daylight';
import type { PlaceKind } from '../world/places';
import { mulberry32 } from './random';

/**
 * Signboards with the real names of the city's shops, schools, clinics and offices (open map
 * data), painted on one canvas in the colours such boards have here. The lettering is ours;
 * the names are public.
 */

const COLS = 8;
const CELL_W = 256;
const CELL_H = 64;
const DEVANAGARI = '"Mukta", "Noto Sans Devanagari", "FreeSans", "Liberation Sans", Arial, sans-serif'; // prettier-ignore

type Paint = readonly [bg: string, ink: string, accent: string];
const PAINTS: Record<PlaceKind, { small: string; paints: readonly Paint[] }> = {
  temple: { small: 'मन्दिर', paints: [['#8A1512', '#F6D27A', '#F6D27A']] },
  school: {
    small: 'शिक्षा',
    paints: [
      ['#1F3F7A', '#FFFFFF', '#F2C230'],
      ['#F4F1E8', '#1F3F7A', '#B3202A'],
      ['#1D6B3A', '#FFFFFF', '#F2C230'],
      ['#7A1E2B', '#FFFFFF', '#F4F1E8'],
    ],
  },
  health: {
    small: 'स्वास्थ्य सेवा',
    paints: [
      ['#F4F6F4', '#B3202A', '#1D6B3A'],
      ['#0E7C86', '#FFFFFF', '#FFFFFF'],
      ['#1D6B3A', '#FFFFFF', '#F4F1E8'],
    ],
  },
  bank: {
    small: 'बैंक',
    paints: [
      ['#8A1C22', '#FFFFFF', '#F2C230'],
      ['#17457E', '#FFFFFF', '#FFFFFF'],
    ],
  },
  hotel: {
    small: 'होटल तथा लज',
    paints: [
      ['#3A2A20', '#F0CF86', '#F0CF86'],
      ['#B3202A', '#FFFFFF', '#F2C230'],
      ['#1E4F91', '#FFFFFF', '#F2C230'],
    ],
  },
  food: {
    small: 'खाजा तथा खाना',
    paints: [
      ['#2B1B14', '#F4E3C2', '#D98A2B'],
      ['#F2B705', '#5E1210', '#8A1512'],
      ['#B3202A', '#FFFFFF', '#F2C230'],
      ['#22352A', '#F4F1E8', '#C9A24A'],
    ],
  },
  motor: {
    small: 'बिक्री तथा मर्मत',
    paints: [
      ['#16181C', '#FFFFFF', '#D6452B'],
      ['#C4401F', '#FFFFFF', '#FFFFFF'],
      ['#1E4F91', '#FFFFFF', '#E94F37'],
    ],
  },
  office: {
    small: 'कार्यालय',
    paints: [
      ['#F4F1E8', '#1B2A41', '#1E4F91'],
      ['#254E70', '#FFFFFF', '#F2C230'],
      ['#2C3E50', '#FFFFFF', '#E94F37'],
    ],
  },
  shop: {
    small: 'पसल',
    paints: [
      ['#C2185B', '#FFFFFF', '#FFFFFF'],
      ['#1D6B3A', '#FFFFFF', '#F2C230'],
      ['#F0EEE8', '#B3202A', '#1E4F91'],
      ['#5B2C83', '#FFFFFF', '#F2C230'],
      ['#D35400', '#FFFFFF', '#FFFFFF'],
      ['#1E4F91', '#FFFFFF', '#F2C230'],
    ],
  },
};

export class Nameboards {
  private readonly boards: { name: string; kind: PlaceKind; seed: number }[] = [];
  private readonly at: THREE.Matrix4[] = [];
  private readonly which: number[] = [];
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  /** Hang a board, its middle at (x, y, z), facing (nx, nz); `wide` metres, a quarter as tall. */
  hang(
    name: string,
    kind: PlaceKind,
    [x, y, z]: readonly [number, number, number],
    [nx, nz]: readonly [number, number],
    wide: number,
    both = false,
  ) {
    let cell = this.boards.findIndex((b) => b.name === name);
    if (cell < 0) {
      cell = this.boards.length;
      this.boards.push({ name, kind, seed: name.length * 31 + name.charCodeAt(0) + cell * 7 });
    }
    for (const s of both ? [1, -1] : [1]) {
      this.q.setFromAxisAngle(this.up, Math.atan2(nx * s, nz * s));
      const p = new THREE.Vector3(x + nx * s * 0.055, y, z + nz * s * 0.055);
      this.at.push(new THREE.Matrix4().compose(p, this.q, new THREE.Vector3(wide, wide / 4, 1)));
      this.which.push(cell);
    }
  }

  get count() {
    return this.at.length;
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'signboards';
    if (!this.at.length) return group;
    const rows = Math.ceil(this.boards.length / COLS);
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.setAttribute(
      'aCell',
      new THREE.InstancedBufferAttribute(new Float32Array(this.which), 1),
    );
    const boards = new THREE.InstancedMesh(plane, this.material(rows), this.at.length);
    const frames = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.012, 1.05, 0.09).translate(0, 0, -0.05),
      new THREE.MeshLambertMaterial({ color: '#45403A' }),
      this.at.length,
    );
    this.at.forEach((m, i) => {
      boards.setMatrixAt(i, m);
      frames.setMatrixAt(i, m);
    });
    boards.name = 'real names';
    frames.name = 'board frames';
    frames.castShadow = true;
    for (const o of [boards, frames]) {
      o.receiveShadow = true;
      o.computeBoundingSphere();
      group.add(o);
    }
    return group;
  }

  private paint(g: CanvasRenderingContext2D) {
    this.boards.forEach(({ name, kind, seed }, i) => {
      const x = (i % COLS) * CELL_W;
      const y = Math.floor(i / COLS) * CELL_H;
      const { small, paints } = PAINTS[kind];
      const [bg, ink, accent] = paints[seed % paints.length]!;
      const rand = mulberry32(seed);
      g.fillStyle = bg;
      g.fillRect(x, y, CELL_W, CELL_H);
      g.fillStyle = accent;
      if (seed % 3 === 0) g.fillRect(x, y + CELL_H - 17, CELL_W, 17);
      else if (seed % 3 === 1) g.fillRect(x, y, 9, CELL_H);
      else {
        g.strokeStyle = accent;
        g.lineWidth = 3;
        g.strokeRect(x + 4, y + 4, CELL_W - 8, CELL_H - 8);
      }
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = ink;
      const long = name.length > 24;
      const wide = CELL_W - 26;
      if (long) {
        // Two lines, broken at the space nearest the middle.
        const cut = [...name.matchAll(/ /g)]
          .map((m) => m.index)
          .sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0];
        g.font = `800 19px ${DEVANAGARI}`;
        g.fillText(cut ? name.slice(0, cut) : name, x + CELL_W / 2, y + 15, wide);
        if (cut) g.fillText(name.slice(cut + 1), x + CELL_W / 2, y + 35, wide);
      } else {
        g.font = `800 ${name.length < 13 ? 32 : 25}px ${DEVANAGARI}`;
        g.fillText(name, x + CELL_W / 2, y + 26, wide);
      }
      g.fillStyle = seed % 3 === 0 ? bg : ink;
      g.font = `600 13px ${DEVANAGARI}`;
      g.fillText(small, x + CELL_W / 2, y + CELL_H - 9, wide);
      // Dust and sun.
      g.fillStyle = 'rgba(214,200,172,0.12)';
      g.fillRect(x, y, CELL_W, CELL_H);
      for (let k = 0; k < 9; k++) {
        g.fillStyle = `rgba(60,48,34,${0.03 + rand() * 0.06})`;
        g.fillRect(x + rand() * CELL_W, y + rand() * 20, 1 + rand() * 2, 5 + rand() * 30);
      }
    });
  }

  private material(rows: number) {
    let map: THREE.CanvasTexture | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = COLS * CELL_W;
      c.height = rows * CELL_H;
      const g = c.getContext('2d');
      if (g) {
        this.paint(g);
        map = new THREE.CanvasTexture(c);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 8;
        void document.fonts?.load('800 25px Mukta', 'पसल').then(() => {
          this.paint(g);
          map!.needsUpdate = true;
        });
      }
    }
    const mat = new THREE.MeshLambertMaterial({ map });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = NIGHT;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aCell;\nflat varying float vCell;',
        ) // prettier-ignore
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvCell = aCell;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nflat varying float vCell;\nuniform float uNight;',
        ) // prettier-ignore
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
          vec2 cell = vec2(mod(vCell, ${COLS}.0), floor(vCell / ${COLS}.0));
          vec2 inside = clamp(vMapUv, vec2(0.004, 0.015), vec2(0.996, 0.985));
          vec2 size = vec2(${COLS}.0, ${rows}.0);
          vec2 at = vec2(cell.x + inside.x, cell.y + 1.0 - inside.y) / size;
          diffuseColor *= textureGrad(map, vec2(at.x, 1.0 - at.y), dFdx(vMapUv) / size, dFdy(vMapUv) / size);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          // A tube over about half of them after dark.
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * uNight * step(0.45, fract(vCell * 0.618)) * 0.75;`,
        );
    };
    mat.customProgramCacheKey = () => `nameboards-${rows}`;
    return mat;
  }
}
