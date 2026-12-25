import * as THREE from 'three';
import type { Festival } from './festivals';
import type { Weather } from './weather';

/**
 * A day in Itahari and the country round it: the film the page plays for whoever would
 * rather watch than steer. Each shot is a camera path and a point to look at, both smooth
 * curves in scene metres, with its own hour, weather, lens and focus. One shot melts into
 * the next.
 */
export const SHOTS = [
  'himal',
  'market',
  'chowk',
  'jhadi',
  'dharan',
  'bhedetar',
  'lane',
  'highway',
  'tower',
  'pond',
  'rain',
  'chhath',
  'lamps',
  'tihar',
  'home',
] as const;
export type ShotId = (typeof SHOTS)[number];
/** Set on a clear day after the monsoon, whatever the date is outside. */
export const FILM_DAY = new Date('2026-10-20T06:00:00Z');
export const FADE = 1.6; // seconds from black at the start, and back to it at the end
export const MELT = 1.5; // seconds in which one shot turns into the next

type P = readonly [number, number, number];
export interface Shot {
  id: ShotId;
  seconds: number;
  path: readonly P[];
  look: readonly P[];
  /** Clock at the start and end, in hours. */
  hours: readonly [number, number];
  weather?: Weather;
  festival?: Festival;
  /** Degrees; two numbers push in or pull out. */
  fov: number | readonly [number, number];
  /** 0 = all sharp. Focus follows the point looked at. */
  aperture?: number;
  /** Colour of the print: 1 amber … −1 steel blue. */
  warmth?: number;
}

/** Shots that depend on where things ended up in the city, and on what could be loaded. */
export interface Stage {
  market: { x: number; z: number; dx: number; dz: number } | null;
  /** The middle of the river at the bathing steps, and which way it runs. */
  river: { x: number; z: number; dx: number; dz: number } | null;
  /** Ground height in the hills. */
  ground: ((x: number, z: number) => number) | null;
}

export function shots({ market, river, ground }: Stage): Shot[] {
  const m = market;
  // Along the row of sellers, at the height of someone crouching to choose.
  const row = (along: number, out: number, y: number): P =>
    m ? [m.x + m.dx * out + m.dz * along, y, m.z + m.dz * out - m.dx * along] : [0, y, 0];
  // Downstream and to the right of the middle of the river.
  const khola = (along: number, right: number, y: number): P =>
    river
      ? [
          river.x + river.dx * along - river.dz * right,
          y,
          river.z + river.dz * along + river.dx * right,
        ]
      : [0, y, 0];
  // So far above the ground of the hills.
  const over = (x: number, y: number, z: number): P => [x, (ground?.(x, z) ?? 0) + y, z];
  const all: (Shot | null)[] = [
    ground && {
      id: 'himal',
      seconds: 13,
      path: [[-64, 64, 520], [-18, 104, 372], [34, 150, 226]],
      look: [[24, 118, -300], [30, 128, -420], [44, 118, -620]],
      hours: [6.12, 6.5],
      fov: [34, 40],
      warmth: 0.25,
    },
    m && {
      id: 'market',
      seconds: 8,
      path: [row(5.4, 1.7, 1.05), row(2, 1.75, 1.15), row(-2, 1.9, 1.3)],
      look: [row(0.5, 0.2, 0.55), row(-3, 0.1, 0.6), row(-8, 0.1, 0.8)],
      hours: [7.1, 7.2],
      fov: 36,
      aperture: 1,
      warmth: 0.5,
    },
    {
      id: 'chowk',
      seconds: 10,
      path: [[-3, 3, 41], [-5.6, 5.6, 47], [-8.2, 8.8, 53]],
      look: [[3, 7.4, -6], [2, 7.8, -8], [1, 8.6, -10]],
      hours: [8.4, 8.6],
      fov: [36, 30],
      aperture: 0.12,
      warmth: 0.35,
    },
    ground && {
      id: 'jhadi',
      seconds: 12,
      path: [over(1296, 62, -11150), over(1392, 46, -12000), over(1500, 78, -12850)],
      look: [over(1390, 26, -11900), over(1480, 30, -12900), over(1600, 170, -15200)],
      hours: [8.7, 8.9],
      fov: [48, 42],
      warmth: 0.1,
    },
    ground && {
      id: 'dharan',
      seconds: 12,
      path: [over(420, 330, -13900), over(900, 300, -14700), over(1420, 330, -15500)],
      look: [over(1150, 90, -16700), over(1500, 170, -17600), over(1900, 330, -18600)],
      hours: [9.1, 9.4],
      fov: [44, 40],
    },
    ground && {
      id: 'bhedetar',
      seconds: 12,
      path: [[4010, 1880, -21420], [4330, 1800, -21560], [4650, 1742, -21770]],
      look: [[4440, 1660, -22000], [4462, 1676, -21995], [4440, 1686, -22040]],
      hours: [9.7, 10],
      fov: [40, 46],
      warmth: -0.1,
    },
    {
      id: 'lane',
      seconds: 9,
      path: [[-131.6, 1.75, 166.6], [-127, 1.8, 152], [-122.6, 1.9, 138]],
      look: [[-125, 2.6, 146], [-120, 2.8, 130], [-114, 3.2, 112]],
      hours: [10.4, 10.5],
      fov: 46,
      aperture: 0.4,
    },
    {
      id: 'highway',
      seconds: 9,
      path: [[13.5, 1.1, 118], [13, 1.2, 104], [12.4, 1.5, 88]],
      look: [[2, 2.4, 60], [2, 2.8, 46], [1, 3.2, 20]],
      hours: [15.4, 15.6],
      fov: [38, 42],
      aperture: 0.45,
      warmth: 0.5,
    },
    {
      id: 'tower',
      seconds: 9,
      path: [[116, 15, 42], [126, 32, 48], [130, 56, 56]],
      look: [[70, 13, -14], [68, 20, -16], [40, 16, -30]],
      hours: [16.2, 16.4],
      fov: 46,
      warmth: 0.5,
    },
    {
      id: 'pond',
      seconds: 11,
      path: [[308, 0.95, -25.5], [304, 1.1, -26.5], [297, 1.9, -26]],
      look: [[282, 1.1, -15], [276, 2.4, -12], [274, 3, -11]],
      hours: [16.45, 16.65],
      fov: [40, 44],
      aperture: 0.4,
      warmth: 0.4,
    },
    {
      id: 'rain',
      seconds: 9,
      path: [[7, 1.15, 92], [6.4, 1.2, 80], [5.6, 1.4, 66]],
      look: [[1, 3.2, 20], [0, 3.4, 8], [-2, 3.8, -8]],
      hours: [17.05, 17.2],
      weather: 'rain',
      fov: 42,
      aperture: 0.25,
      warmth: -0.6,
    },
    river && {
      id: 'chhath',
      seconds: 13,
      path: [khola(-46, -9, 1.25), khola(-22, -9, 1.6), khola(4, -10, 2.5)],
      look: [khola(-6, 20, 2.3), khola(12, 21, 2.5), khola(38, 20, 2.9)],
      hours: [16.95, 17.12],
      festival: 'chhath',
      fov: [30, 34],
      aperture: 0.3,
      warmth: 0.9,
    },
    river && {
      id: 'lamps',
      seconds: 12,
      path: [khola(22, 3, 1.1), khola(-14, -8, 7), khola(-64, -26, 25)],
      look: [khola(2, 15, 1.4), khola(12, 9, 1), khola(20, 4, 0)],
      hours: [17.72, 17.9],
      festival: 'chhath',
      fov: [38, 46],
      aperture: 0.2,
      warmth: 0.3,
    },
    {
      id: 'tihar',
      seconds: 10,
      path: [[-122.4, 1.7, 139], [-126.6, 2.4, 152], [-131, 4.6, 165]],
      look: [[-128, 2.6, 156], [-134, 3, 172], [-139, 3.6, 190]],
      hours: [18.5, 18.6],
      festival: 'tihar',
      fov: 48,
      aperture: 0.35,
      warmth: 0.4,
    },
    {
      id: 'home',
      seconds: 14,
      path: [[40, 34, 118], [120, 96, 250], [250, 210, 470]],
      look: [[0, 8, 0], [4, 24, -40], [20, 60, -160]],
      hours: [17.62, 17.95],
      festival: 'tihar',
      fov: [42, 46],
      warmth: 0.1,
    },
  ]; // prettier-ignore
  return all.filter((s): s is Shot => !!s);
}

const along = (points: readonly P[]) =>
  new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));

/** Plays shots one after another; the world asks it where the camera is. */
export class Film {
  private index = 0;
  private t = 0;
  private curves!: { path: THREE.CatmullRomCurve3; look: THREE.CatmullRomCurve3 };
  playing = true;
  readonly position = new THREE.Vector3();
  readonly target = new THREE.Vector3();

  constructor(readonly list: readonly Shot[]) {
    this.load();
  }

  private load() {
    const s = this.list[this.index]!;
    this.curves = { path: along(s.path), look: along(s.look) };
    this.t = 0;
    this.place();
  }

  get shot() {
    return this.list[this.index]!;
  }

  /** Hour of the day at this moment of the shot. */
  get hour() {
    const [a, b] = this.shot.hours;
    return a + (b - a) * (this.t / this.shot.seconds);
  }

  /** 0 black … 1 full picture: only the first shot comes out of the dark, the last goes in. */
  get light() {
    const last = this.index === this.list.length - 1;
    const since = this.index ? FADE : this.t;
    const left = last ? this.shot.seconds - this.t : FADE;
    return THREE.MathUtils.smoothstep(Math.min(since, left), 0, FADE);
  }

  /** How much of the shot before is still to be seen, 1 … 0. */
  get before() {
    return this.index ? 1 - THREE.MathUtils.smoothstep(this.t, 0, MELT) : 0;
  }

  get fov() {
    const { fov, seconds } = this.shot;
    if (typeof fov === 'number') return fov;
    return THREE.MathUtils.lerp(fov[0], fov[1], THREE.MathUtils.smootherstep(this.t, 0, seconds));
  }

  private place() {
    const x = Math.min(1, this.t / this.shot.seconds);
    // Nearly constant speed, eased only at the very ends.
    const k = x + (Math.sin(x * Math.PI * 2) / (Math.PI * 2)) * -0.45;
    this.curves.path.getPoint(k, this.position);
    this.curves.look.getPoint(k, this.target);
    // Nobody holds a camera perfectly still: near the ground it breathes with the operator,
    // up in the air it only floats.
    const hand =
      this.position.distanceTo(this.target) * (this.shot.path[0]![1] < 6 ? 0.0034 : 0.0012);
    const t = this.t;
    this.target.x += hand * (Math.sin(t * 1.13) + 0.5 * Math.sin(t * 2.71 + 1));
    this.target.y += hand * (Math.sin(t * 0.87 + 2) + 0.4 * Math.sin(t * 3.17)) * 0.8;
    this.target.z += hand * (Math.sin(t * 1.01 + 4) + 0.5 * Math.sin(t * 2.33));
  }

  /** Will this step run into the next shot? */
  ending(dt: number) {
    const last = this.index === this.list.length - 1;
    return this.playing && !last && this.t + dt >= this.shot.seconds;
  }

  /** 'next' when a new shot starts, 'end' after the last. */
  step(dt: number): 'next' | 'end' | null {
    if (this.playing) this.t += dt;
    if (this.t >= this.shot.seconds) return this.go(1) ? 'next' : 'end';
    this.place();
    return null;
  }

  /** Jump by whole shots; false past the last one. */
  go(by: number) {
    const to = Math.max(0, this.index + by);
    if (to >= this.list.length) return false;
    this.index = to;
    this.load();
    return true;
  }

  get at() {
    return this.index;
  }
}
