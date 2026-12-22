import * as THREE from 'three';
import { CROSSINGS } from '../kit/chowkJunction';
import { mulberry32 } from '../kit/random';
import * as K from '../kit/streetKit';
import { signalState } from '../sim/signals';

/**
 * People on foot: strollers going up and down the pavements, and a few at each zebra
 * crossing who wait at the kerb and cross while the chowk's walk signal is lit.
 */

/** A free stretch of pavement someone walks up and down. */
export interface Stroll {
  x: number;
  z: number;
  /** Unit direction of the stretch. */
  dx: number;
  dz: number;
  /** Metres walked either side of (x, z). */
  reach: number;
  colour: string;
}

const CLOTHES = ['#E9E6DE', '#2F3B57', '#7B2D2D', '#3F5F3A', '#C98B2B', '#D7A1A8', '#8E6A4A'];
const PER_CROSSING = 5;

interface Crosser {
  a: readonly [number, number];
  b: readonly [number, number];
  /** 0 at kerb a, 1 at kerb b. */
  at: number;
  goal: 0 | 1;
  lane: number;
  speed: number;
}

export class Walkers {
  readonly group = new THREE.Group();
  private readonly bodies: THREE.InstancedMesh;
  private readonly heads: THREE.InstancedMesh;
  private readonly crossers: Crosser[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private lastWalk = 'stop';

  constructor(private readonly strolls: readonly Stroll[]) {
    this.group.name = 'people walking';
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
        });
      }
    const n = strolls.length + this.crossers.length;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.bodies = new THREE.InstancedMesh(K.personBodyGeometry(), mat, n);
    this.heads = new THREE.InstancedMesh(K.personHeadGeometry(), mat, n);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++)
      this.bodies.setColorAt(
        i,
        c.set(strolls[i]?.colour ?? CLOTHES[Math.floor(rand() * CLOTHES.length)]!),
      );
    for (const mesh of [this.bodies, this.heads]) {
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
    }
    this.bodies.name = 'walkers';
    this.heads.name = 'walkers-heads';
  }

  private put(i: number, x: number, z: number, dx: number, dz: number, stride: number) {
    // A small bob and sway reads as walking at street distance.
    const y = Math.abs(Math.sin(stride)) * 0.035;
    this.e.set(Math.sin(stride) * 0.035, Math.atan2(-dz, dx), 0, 'YXZ');
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.one);
    this.bodies.setMatrixAt(i, this.m);
    this.heads.setMatrixAt(i, this.m);
  }

  update(dt: number, time: number) {
    this.strolls.forEach((s, i) => {
      const pace = 0.9 + (i % 5) * 0.1;
      const lap = s.reach * 4;
      const t = (time * pace + i * 7.3) % lap;
      const back = t > lap / 2;
      const along = back ? lap * 0.75 - t : t - s.reach;
      const sign = back ? -1 : 1;
      this.put(i, s.x + s.dx * along, s.z + s.dz * along, s.dx * sign, s.dz * sign, time * 6 + i);
    });

    const { walk } = signalState(time);
    if (walk === 'walk' && this.lastWalk !== 'walk')
      for (const c of this.crossers) c.goal = c.at < 0.5 ? 1 : 0;
    this.lastWalk = walk;
    this.crossers.forEach((c, k) => {
      const ux = c.b[0] - c.a[0];
      const uz = c.b[1] - c.a[1];
      const len = Math.hypot(ux, uz);
      const dir = c.goal ? 1 : -1;
      const moving = c.at !== c.goal;
      if (moving) c.at = THREE.MathUtils.clamp(c.at + (dir * c.speed * dt) / len, 0, 1);
      // Wait a step back from the kerb, facing the road.
      const s = c.at * (len + 1.6) - 0.8;
      const face = moving ? dir : c.at < 0.5 ? 1 : -1;
      const x = c.a[0] + (ux / len) * s + (uz / len) * c.lane;
      const z = c.a[1] + (uz / len) * s - (ux / len) * c.lane;
      const stride = moving ? time * 8 + k : 0;
      this.put(this.strolls.length + k, x, z, (ux / len) * face, (uz / len) * face, stride);
    });
    this.bodies.instanceMatrix.needsUpdate = this.heads.instanceMatrix.needsUpdate = true;
  }
}
