import * as THREE from 'three';
import type { Festival } from './festivals';
import type { Weather } from './weather';

/**
 * A day in Itahari in ten shots: the film the page plays for whoever would rather watch
 * than steer. Each shot is a camera path and a point to look at, both smooth curves in
 * scene metres, with its own hour, weather and focus.
 */
export const SHOTS = [
  'plain',
  'chowk',
  'market',
  'lane',
  'highway',
  'tower',
  'pond',
  'rain',
  'tihar',
  'home',
] as const;
export type ShotId = (typeof SHOTS)[number];
/** Set on a clear day after the monsoon, whatever the date is outside. */
export const FILM_DAY = new Date('2026-10-20T06:00:00Z');
export const FADE = 0.7; // seconds of black between shots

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
  fov: number;
  /** 0 = all sharp. Focus follows the point looked at. */
  aperture?: number;
}

/** Shots that depend on where things ended up in the city. */
export interface Stage {
  market: { x: number; z: number; dx: number; dz: number } | null;
}

export function shots({ market }: Stage): Shot[] {
  const m = market;
  // Along the row of sellers, at the height of someone crouching to choose.
  const row = (along: number, out: number, y: number): P =>
    m ? [m.x + m.dx * out + m.dz * along, y, m.z + m.dz * out - m.dx * along] : [0, y, 0];
  const all: (Shot | null)[] = [
    {
      id: 'plain',
      seconds: 11,
      path: [[420, 30, 1720], [300, 64, 1180], [170, 112, 700]],
      look: [[0, 120, -900], [0, 90, -700], [0, 30, -200]],
      hours: [6.05, 6.5],
      fov: 46,
    },
    {
      id: 'chowk',
      seconds: 9,
      path: [[64, 21, 62], [26, 17, 74], [-22, 15, 70]],
      look: [[2, 4, 4], [2, 4, 6], [0, 4, 4]],
      hours: [7.7, 7.9],
      fov: 42,
    },
    m && {
      id: 'market',
      seconds: 8,
      path: [row(6.5, 4.1, 1.2), row(2, 3.6, 1.25), row(-3, 3.6, 1.35)],
      look: [row(0.5, 0.2, 0.55), row(-3, 0.1, 0.6), row(-9, 0.1, 0.8)],
      hours: [7.1, 7.2],
      fov: 38,
      aperture: 0.9,
    },
    {
      id: 'lane',
      seconds: 9,
      path: [[-131.6, 1.75, 166.6], [-127, 1.8, 152], [-122.6, 1.9, 138]],
      look: [[-125, 2.6, 146], [-120, 2.8, 130], [-114, 3.2, 112]],
      hours: [9.4, 9.5],
      fov: 48,
      aperture: 0.35,
    },
    {
      id: 'highway',
      seconds: 9,
      path: [[13.5, 1.1, 118], [13, 1.2, 104], [12.4, 1.5, 88]],
      look: [[2, 2.4, 60], [2, 2.8, 46], [1, 3.2, 20]],
      hours: [15.6, 15.8],
      fov: 40,
      aperture: 0.4,
    },
    {
      id: 'tower',
      seconds: 9,
      path: [[116, 15, 42], [126, 32, 48], [130, 56, 56]],
      look: [[70, 13, -14], [68, 20, -16], [40, 16, -30]],
      hours: [16.7, 16.9],
      fov: 46,
    },
    {
      id: 'pond',
      seconds: 9,
      path: [[306, 1.5, 6], [299, 1.9, 9], [290, 2.6, 11]],
      look: [[262, 2.6, 4], [258, 2.8, 0], [252, 3, -6]],
      hours: [17.05, 17.2],
      festival: 'chhath',
      fov: 42,
      aperture: 0.25,
    },
    {
      id: 'rain',
      seconds: 10,
      path: [[7, 1.15, 92], [6.4, 1.2, 80], [5.6, 1.4, 66]],
      look: [[1, 3.2, 20], [0, 3.4, 8], [-2, 3.8, -8]],
      hours: [17.05, 17.2],
      weather: 'rain',
      fov: 44,
    },
    {
      id: 'tihar',
      seconds: 10,
      path: [[-122.4, 1.7, 139], [-126.6, 2.4, 152], [-131, 4.6, 165]],
      look: [[-128, 2.6, 156], [-134, 3, 172], [-139, 3.6, 190]],
      hours: [19.1, 19.2],
      festival: 'tihar',
      fov: 50,
      aperture: 0.3,
    },
    {
      id: 'home',
      seconds: 11,
      path: [[60, 60, 150], [180, 140, 330], [420, 260, 640]],
      look: [[0, 6, 0], [0, 4, 0], [0, 0, -40]],
      hours: [17.45, 17.75],
      fov: 44,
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

  /** 0 black … 1 full picture. */
  get light() {
    const left = this.shot.seconds - this.t;
    return THREE.MathUtils.smoothstep(Math.min(this.t, left), 0, FADE);
  }

  private place() {
    const x = Math.min(1, this.t / this.shot.seconds);
    // Nearly constant speed, eased only at the very ends.
    const k = x + (Math.sin(x * Math.PI * 2) / (Math.PI * 2)) * -0.45;
    this.curves.path.getPoint(k, this.position);
    this.curves.look.getPoint(k, this.target);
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
