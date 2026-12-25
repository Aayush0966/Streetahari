import * as THREE from 'three';
import type { Festival } from './festivals';
import type { Weather } from './weather';

/**
 * A day in Itahari and the country round it: the film the page plays for whoever would
 * rather watch than steer. Each shot is a camera path and a point to look at, both smooth
 * curves in scene metres, with its own hour, weather, lens and focus. One shot melts into
 * the next.
 */
export const SHOTS = ['himal', 'chowk', 'pond', 'hills', 'lamps', 'home'] as const;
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
  /** The middle of the river at the bathing steps, and which way it runs. */
  river: { x: number; z: number; dx: number; dz: number } | null;
  /** Whether the hills are there. */
  hills: boolean;
}

export function shots({ river, hills }: Stage): Shot[] {
  // Downstream and to the right of the middle of the river.
  const khola = (along: number, right: number, y: number): P =>
    river
      ? [
          river.x + river.dx * along - river.dz * right,
          y,
          river.z + river.dz * along + river.dx * right,
        ]
      : [0, y, 0];
  const all: (Shot | false | null)[] = [
    hills && {
      id: 'himal',
      seconds: 13,
      path: [[-64, 64, 520], [-18, 104, 372], [34, 150, 226]],
      look: [[24, 118, -300], [30, 128, -420], [44, 118, -620]],
      hours: [6.12, 6.5],
      fov: [34, 40],
      warmth: 0.25,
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
    {
      id: 'pond',
      seconds: 11,
      path: [[418, 128, 168], [370, 120, 186], [318, 114, 192]],
      look: [[280, 0, -22], [278, 0, -24], [276, 0, -26]],
      hours: [9.2, 9.4],
      fov: [40, 36],
      warmth: 0.3,
    },
    hills && {
      id: 'hills',
      seconds: 14,
      path: [[-600, 1300, -14200], [30, 1270, -14600], [660, 1245, -15000]],
      look: [[3000, 800, -20000], [3300, 980, -20500], [3600, 1130, -21000]],
      hours: [9.8, 10.1],
      fov: [44, 40],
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
