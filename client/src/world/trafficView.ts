import * as THREE from 'three';
import * as K from '../kit/streetKit';
import { mulberry32 } from '../kit/random';
import { cycleLength, signalState } from '../sim/signals';
import { buildRoutes, type RoadLine, type Route } from '../sim/routes';
import { TrafficSim, VEHICLES, type Vehicle, type VehicleKind } from '../sim/traffic';

/**
 * Draws the moving traffic (sim/traffic.ts): one InstancedMesh per kind of vehicle, a soft
 * contact shadow under each (the sun's shadow map is only refreshed when the view moves),
 * and head and tail lamps with a pool of light on the road after dark.
 */

const COUNT = 64;
const TEMPOS = ['#3E9A4E', '#3E9A4E', '#2F7F45', '#2F67B0'];
const TINTS: Record<VehicleKind, readonly string[]> = {
  bike: ['#1E2A55', '#141414', '#7A1C1C', '#2C2F33', '#D9D9D9', '#1F4E8C'],
  tempo: TEMPOS,
  car: ['#E9E9E6', '#B7BBC0', '#7D1F22', '#2E3A4A', '#F1F1EE'],
  microbus: ['#E7B820', '#F1F0EC', '#E7B820'],
  bus: ['#FFFFFF'],
};
const SHIRTS = ['#C9CED6', '#3F5F3A', '#A34040', '#C98B2B', '#4B5B7C'];

/** Metres of road covered on either side of the chowk when riding along. */
const RIDE_IN = 170;
const RIDE_OUT = 190;

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);

/** Someone on a motorbike: seated, arms to the bars, in a helmet. */
function riderGeometry() {
  return K.merge([
    [box(0.26, 0.56, 0.4, -0.2, 0.86, 0).rotateZ(-0.06), '#FFFFFF'], // tinted: shirt
    [box(0.52, 0.17, 0.17, 0.05, 0.78, 0.15), '#33384a'],
    [box(0.52, 0.17, 0.17, 0.05, 0.78, -0.15), '#33384a'],
    [box(0.16, 0.48, 0.14, 0.24, 0.34, 0.2), '#33384a'],
    [box(0.16, 0.48, 0.14, 0.24, 0.34, -0.2), '#33384a'],
    [box(0.52, 0.09, 0.09, 0.16, 1.16, 0.24), '#8A5A3C'],
    [box(0.52, 0.09, 0.09, 0.16, 1.16, -0.24), '#8A5A3C'],
    [new THREE.SphereGeometry(0.16, 8, 6).translate(-0.12, 1.6, 0), '#24272c'],
    [box(0.05, 0.1, 0.2, 0.03, 1.53, 0), '#8fa3ae'],
  ]);
}

/** Radial falloff, drawn once and shared by the shadows, lamps and beams. */
function falloff() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export interface RidePose {
  x: number;
  z: number;
  dx: number;
  dz: number;
  speed: number;
}

export class Traffic {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<VehicleKind, THREE.InstancedMesh>();
  private readonly riders: THREE.InstancedMesh;
  private readonly shadows: THREE.InstancedMesh;
  private readonly beams: THREE.InstancedMesh;
  private readonly lamps: THREE.Points;
  private readonly texture = falloff();
  private readonly slot: number[] = [];
  private readonly shown: number[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly tail = new THREE.Color();
  private riding: Vehicle | null = null;

  private constructor(
    private readonly sim: TrafficSim,
    private readonly routes: readonly Route[],
  ) {
    this.group.name = 'moving traffic';
    const counts = new Map<VehicleKind, number>();
    for (const v of sim.vehicles) {
      const n = counts.get(v.kind) ?? 0;
      this.slot[v.id] = n;
      counts.set(v.kind, n + 1);
    }
    const geometry: Record<VehicleKind, () => THREE.BufferGeometry> = {
      bike: K.motorbikeGeometry,
      tempo: K.tempoGeometry,
      car: K.carGeometry,
      microbus: K.microbusGeometry,
      bus: K.busGeometry,
    };
    const paint = new THREE.MeshLambertMaterial({ vertexColors: true });
    const add = (mesh: THREE.InstancedMesh, name: string) => {
      mesh.name = name;
      mesh.frustumCulled = false; // instances roam the whole city
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(mesh);
      return mesh;
    };
    const tint = new THREE.Color();
    for (const [kind, n] of counts) {
      const mesh = add(new THREE.InstancedMesh(geometry[kind](), paint, n), `moving ${kind}s`);
      mesh.receiveShadow = true;
      for (let i = 0; i < n; i++)
        mesh.setColorAt(i, tint.set(TINTS[kind][i % TINTS[kind].length]!));
      this.meshes.set(kind, mesh);
    }
    this.riders = add(
      new THREE.InstancedMesh(riderGeometry(), paint, counts.get('bike') ?? 0),
      'motorbike riders',
    );
    for (let i = 0; i < this.riders.count; i++)
      this.riders.setColorAt(i, tint.set(SHIRTS[i % SHIRTS.length]!));

    const flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const n = sim.vehicles.length;
    this.shadows = add(
      new THREE.InstancedMesh(
        flat,
        new THREE.MeshBasicMaterial({
          map: this.texture,
          color: '#000000',
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetUnits: -10,
        }),
        n,
      ),
      'vehicle contact shadows',
    );
    this.beams = add(
      new THREE.InstancedMesh(
        flat,
        new THREE.MeshBasicMaterial({
          map: this.texture,
          color: '#ffdca0',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          polygonOffset: true,
          polygonOffsetUnits: -12,
        }),
        n,
      ),
      'headlight pools',
    );
    this.shadows.renderOrder = 1;
    this.beams.renderOrder = 2;

    // Two lamps ahead and one glow behind each vehicle.
    const lampGeo = new THREE.BufferGeometry();
    for (const [name, size] of [
      ['position', 3],
      ['color', 3],
    ] as const)
      lampGeo.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(n * 3 * size), size).setUsage(
          THREE.DynamicDrawUsage,
        ),
      );
    this.lamps = new THREE.Points(
      lampGeo,
      new THREE.PointsMaterial({
        size: 1.5,
        map: this.texture,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.lamps.name = 'vehicle lamps';
    this.lamps.frustumCulled = false;
    this.lamps.renderOrder = 3;
    this.group.add(this.lamps);
  }

  /** Null when the mapped roads don't fit the junction plan: the streets then stay still. */
  static create(roads: readonly RoadLine[]): Traffic | null {
    const routes = buildRoutes(roads);
    if (!routes) return null;
    const sim = new TrafficSim(routes, COUNT, mulberry32(20260));
    for (let t = -20; t < 0; t += 0.1) sim.step(0.1, t + cycleLength()); // queues already formed
    return new Traffic(sim, routes);
  }

  /** Whether (x, z) lies in the path of moving vehicles. */
  static lanes(roads: readonly RoadLine[]): ((x: number, z: number) => boolean) | null {
    const routes = buildRoutes(roads);
    if (!routes) return null;
    const cells = new Set<string>();
    const p: [number, number] = [0, 0];
    for (const r of routes)
      for (let s = 0; s <= r.path.length; s++) {
        const [x, z] = r.path.at(s, p);
        for (let i = -2; i <= 2; i++)
          for (let j = -2; j <= 2; j++) cells.add(`${Math.round(x) + i},${Math.round(z) + j}`);
      }
    return (x, z) => cells.has(`${Math.round(x)},${Math.round(z)}`);
  }

  /** `busy` 0–1: how much of the traffic is out at this hour. */
  update(
    dt: number,
    time: number,
    night: number,
    walker: { x: number; z: number } | null,
    busy = 1,
  ) {
    this.sim.busy = busy;
    this.sim.walker = walker ? { ...walker, r: 0.35 } : null;
    for (let left = dt; left > 1e-4; left -= 0.05) this.sim.step(Math.min(0.05, left), time);
    const on = THREE.MathUtils.smoothstep(night, 0.15, 0.6);
    const lampPos = this.lamps.geometry.getAttribute('position') as THREE.BufferAttribute;
    const lampCol = this.lamps.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (const v of this.sim.vehicles) {
      const { length, half } = VEHICLES[v.kind];
      const i = v.id;
      const k = this.slot[i]!;
      // Grow in and out at the road ends, out in the fields.
      const edge = Math.min(v.s, v.route.path.length - v.s) - length / 2;
      const out = v === this.riding || !this.sim.resting(v);
      const shown = (this.shown[i] = THREE.MathUtils.clamp(
        (this.shown[i] ?? +out) + (out ? dt : -dt) / 0.8,
        0,
        1,
      ));
      if (shown === 0) v.parked = true;
      const size = v.parked ? 0 : THREE.MathUtils.clamp(edge / 8, 0, 1) * shown;
      const put = (
        mesh: THREE.InstancedMesh,
        at: number,
        sx: number,
        sy: number,
        sz: number,
        y: number,
        fwd: number,
      ) => {
        // Columns: local x along the heading, y up, z to its right.
        this.m.set(
          v.dx * sx,
          0,
          -v.dz * sz,
          v.x + v.dx * fwd,
          0,
          sy,
          0,
          y,
          v.dz * sx,
          0,
          v.dx * sz,
          v.z + v.dz * fwd,
          0,
          0,
          0,
          1,
        );
        mesh.setMatrixAt(at, this.m);
      };
      put(this.meshes.get(v.kind)!, k, size, size, size, 0.07, 0);
      if (v.kind === 'bike') put(this.riders, k, size, size, size, 0.07, 0);
      put(this.shadows, i, (length + 1.1) * size, 1, (half * 2 + 1.1) * size, 0.09, 0);
      put(this.beams, i, 11 * size, 1, (half * 2 + 3) * size, 0.1, length / 2 + 4.6);
      const y = v.kind === 'bus' ? 0.95 : 0.85;
      const spread = v.kind === 'bike' || v.kind === 'tempo' ? 0 : half * 0.72;
      for (const [j, side] of [
        [0, 1],
        [1, -1],
      ] as const) {
        lampPos.setXYZ(
          i * 3 + j,
          v.x + v.dx * (length / 2 + 0.12) - v.dz * spread * side,
          size > 0.5 ? y : -50,
          v.z + v.dz * (length / 2 + 0.12) + v.dx * spread * side,
        );
        lampCol.setXYZ(i * 3 + j, 1, 0.9, 0.72);
      }
      lampPos.setXYZ(
        i * 3 + 2,
        v.x - v.dx * (length / 2 + 0.12),
        size > 0.5 ? y : -50,
        v.z - v.dz * (length / 2 + 0.12),
      );
      this.tail.setRGB(1, 0.07, 0.04).multiplyScalar(v.braking ? 1 : 0.4);
      lampCol.setXYZ(i * 3 + 2, this.tail.r, this.tail.g, this.tail.b);
    }
    for (const o of this.group.children)
      if (o instanceof THREE.InstancedMesh) o.instanceMatrix.needsUpdate = true;
    lampPos.needsUpdate = lampCol.needsUpdate = true;
    (this.lamps.material as THREE.PointsMaterial).opacity = on;
    (this.beams.material as THREE.MeshBasicMaterial).opacity = 0.42 * on;
    (this.shadows.material as THREE.MeshBasicMaterial).opacity = 0.55 - 0.25 * night;
    this.lamps.visible = this.beams.visible = on > 0.01;
  }

  // ------------------------------------------------------------------------ riding along

  /**
   * Hop on a tempo at the edge of town. Picks the road whose light will be green, or next
   * to turn green, by the time the tempo reaches it.
   */
  board(time: number): boolean {
    const v = this.riding ?? this.sim.vehicles.find((o) => o.kind === 'tempo');
    if (!v) return false;
    const last = v === this.riding ? v.route.to : null;
    let best: Route | null = null;
    let wait = Infinity;
    for (const route of this.routes) {
      if (route.from === last) continue; // see a different street this time
      const arrive = time + RIDE_IN / VEHICLES.tempo.speed;
      let t = 0;
      while (t < cycleLength() && signalState(arrive + t).vehicle[route.from] !== 'green') t += 0.5;
      const cost = t + ((route.path.length * 7 + route.outLane * 3 + time) % 5);
      if (cost < wait) {
        wait = cost;
        best = route;
      }
    }
    if (!best) return false;
    this.sim.place(v, best, Math.max(4, best.stopAt - RIDE_IN));
    this.riding = v;
    return true;
  }

  leave() {
    this.riding = null;
  }

  /** Where the ridden tempo is, or null when not riding. */
  ride(): RidePose | null {
    return this.riding;
  }

  /** The tempo has left town: time to board another. */
  rideOver(): boolean {
    const v = this.riding;
    return (
      !!v && (v.parked || v.s > Math.min(v.route.clearAt + RIDE_OUT, v.route.path.length - 12))
    );
  }

  /** Positions for the map: x, z pairs of everything on the road. */
  *positions(): Generator<Vehicle> {
    for (const v of this.sim.vehicles) if (!v.parked) yield v;
  }

  dispose() {
    this.texture?.dispose();
  }
}
