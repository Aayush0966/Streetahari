import * as THREE from 'three';
import { CROSSINGS } from '../kit/chowkJunction';
import { CYCLE, type Clip } from '../kit/gait';
import { Crowd, dress, type Look, type People } from '../kit/people';
import { mulberry32 } from '../kit/random';
import { signalState } from '../sim/signals';
import type { Pulse } from './rhythm';

/**
 * Everybody on foot: strollers on the pavements and lanes, a few at each zebra crossing who
 * wait for the walk signal, shopkeepers at their doors, sellers and buyers at the morning
 * market, pupils on their way, and whoever a festival brings out. How many are about
 * follows the clock (rhythm.ts).
 */

/** What brings someone out; the levels of `Pulse` plus the festivals. */
export type Role = 'crowd' | 'shops' | 'market' | 'pupils' | 'holi' | 'chhath' | 'always';

export interface Person {
  x: number;
  z: number;
  /** Unit heading; a stroller walks along it and back. */
  dx: number;
  dz: number;
  /** Metres walked either side of (x, z); 0 stands still. */
  reach: number;
  role: Role;
  look: Look;
  /** Height of the ground, or below it for someone standing in the river. */
  y?: number;
  /** What they do; by who they are when left out. */
  clip?: Clip;
  /** Out when the level of their role is above this. */
  shy: number;
}

const PER_CROSSING = 5;
/** The most people drawn at once; those within `range` of the eye rarely reach half of it. */
const CROWD = 700;
/** Radians of the walking cycle per metre, for someone of size 1; children take more steps. */
const STEP = (Math.PI * 2) / CYCLE;

interface Crosser {
  a: readonly [number, number];
  b: readonly [number, number];
  /** 0 at kerb a, 1 at kerb b. */
  at: number;
  goal: 0 | 1;
  lane: number;
  speed: number;
  look: Look;
  shy: number;
}

export class Townsfolk {
  readonly crowd: Crowd;
  private readonly crossers: Crosser[] = [];
  private readonly here: Float32Array;
  private lastWalk = 'stop';

  constructor(
    private readonly people: readonly Person[],
    bodies?: People | null,
  ) {
    const rand = mulberry32(511);
    for (const c of CROSSINGS)
      for (let k = 0; k < PER_CROSSING; k++) {
        const goal = rand() < 0.5 ? 0 : 1;
        this.crossers.push({
          a: c.a,
          b: c.b,
          at: goal,
          goal,
          lane: (k / (PER_CROSSING - 1) - 0.5) * (c.band - 1),
          speed: 2 + rand() * 0.6, // quick enough to be over before the traffic starts
          look: dress(rand),
          shy: rand() * 0.9,
        });
      }
    this.here = new Float32Array(people.length);
    this.crowd = new Crowd(Math.min(CROWD, people.length + this.crossers.length), bodies);
  }

  /** Everybody straight to where they belong at this hour: for a cut, not a passing hour. */
  settle() {
    this.snap = 3; // the hour itself takes a frame or two to arrive
  }
  private snap = 3;

  /** The visitor's motorbike: people step out of its way. */
  rider: { x: number; z: number; dx: number; dz: number; speed: number } | null = null;
  private readonly aside: [number, number] = [0, 0];

  /** How far someone at (x, z) has stepped aside for the motorbike. */
  private dodge(x: number, z: number) {
    const { rider, aside } = this;
    aside[0] = aside[1] = 0;
    if (!rider) return aside;
    const rx = x - rider.x;
    const rz = z - rider.z;
    const along = rx * rider.dx + rz * rider.dz;
    const reach = 3 + Math.abs(rider.speed) * 0.9;
    if (along < -3 || along > reach) return aside;
    const side = rz * rider.dx - rx * rider.dz;
    const want = 1.15 - Math.abs(side);
    if (want <= 0) return aside;
    const sure = Math.min(1, (reach - along) / (reach * 0.5), (along + 3) / 1.8);
    const by = want * sure * (side < 0 ? -1 : 1);
    aside[0] = -rider.dz * by;
    aside[1] = rider.dx * by;
    return aside;
  }

  update(
    dt: number,
    time: number,
    camera: THREE.Vector3,
    range: number,
    level: Pulse & { holi: number; chhath: number },
    rain: number,
    /** How finely to draw them, 1 on an ordinary laptop. */
    sharp = 1,
    /** Riders and passengers, put among the others. */
    aboard?: (crowd: Crowd) => void,
  ) {
    const wet = rain > 0.25;
    this.crowd.begin(camera, time, sharp);
    aboard?.(this.crowd);
    this.people.forEach((p, i) => {
      const far = Math.hypot(p.x - camera.x, camera.y, p.z - camera.z);
      if (far > range + p.reach) {
        this.here[i] = -1; // decided anew when they come in sight
        return;
      }
      // Rain keeps some people in.
      const about = p.role === 'always' ? 1 : level[p.role] * (1 - rain * 0.35);
      const want = about > p.shy ? 1 : 0;
      const here = (this.here[i] = THREE.MathUtils.clamp(
        this.snap > 0 || this.here[i]! < 0 ? want : this.here[i]! + (want ? dt : -dt) / 0.6,
        0,
        1,
      ));
      if (here <= 0) return;
      if (p.reach < 1) {
        const [ox, oz] = this.dodge(p.x, p.z);
        this.crowd.put(p.look, p.x + ox, p.y ?? 0, p.z + oz, p.dx, p.dz, {
          clip: p.clip,
          grown: here,
          umbrella: wet,
        });
        return;
      }
      const pace = (1 + p.look.who * 0.35) * (wet ? 1.25 : 1);
      const lap = p.reach * 4;
      const t = (time * pace + p.look.who * 90) % lap;
      const back = t > lap / 2;
      const along = back ? lap * 0.75 - t : t - p.reach;
      const sign = back ? -1 : 1;
      // Turn round over the last half metre instead of flipping.
      const turn = Math.min(1, (p.reach - Math.abs(along)) / 0.5);
      const across = (1 - turn) * (along > 0 === back ? 1 : -1) * 0.9;
      const hx = p.dx * sign - p.dz * across;
      const hz = p.dz * sign + p.dx * across;
      const h = Math.hypot(hx, hz) || 1;
      const [ox, oz] = this.dodge(p.x + p.dx * along, p.z + p.dz * along);
      this.crowd.put(
        p.look,
        p.x + p.dx * along + ox,
        p.y ?? 0,
        p.z + p.dz * along + oz,
        hx / h,
        hz / h,
        {
          phase: (t * STEP) / p.look.size,
          stride: 0.55 + 0.45 * turn,
          grown: here,
          umbrella: wet,
        },
      );
    });

    this.snap--;

    const { walk } = signalState(time);
    if (walk === 'walk' && this.lastWalk !== 'walk')
      for (const c of this.crossers) c.goal = c.at < 0.5 ? 1 : 0;
    this.lastWalk = walk;
    this.crossers.forEach((c) => {
      const ux = c.b[0] - c.a[0];
      const uz = c.b[1] - c.a[1];
      const len = Math.hypot(ux, uz);
      const dir = c.goal ? 1 : -1;
      const moving = c.at !== c.goal;
      if (moving) c.at = THREE.MathUtils.clamp(c.at + (dir * c.speed * dt) / len, 0, 1);
      if (!moving && level.crowd < c.shy) return;
      // Wait a step back from the kerb, facing the road.
      const s = c.at * (len + 1.6) - 0.8;
      const face = moving ? dir : c.at < 0.5 ? 1 : -1;
      const x = c.a[0] + (ux / len) * s + (uz / len) * c.lane;
      const z = c.a[1] + (uz / len) * s - (ux / len) * c.lane;
      const [ox, oz] = this.dodge(x, z);
      this.crowd.put(c.look, x + ox, 0, z + oz, (ux / len) * face, (uz / len) * face, {
        phase: moving ? (time * c.speed * STEP) / c.look.size : 0,
        stride: moving ? 1 : 0,
        umbrella: wet,
      });
    });
    this.crowd.end();
  }
}
