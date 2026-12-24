import * as THREE from 'three';
import { Motorbike } from '../kit/motorbike';
import { Bike, type BikeInput } from '../sim/bike';
import { beyondTown, type BikeRules, type RideNote } from '../sim/bikeRules';
import { VEHICLES, type Obstacle, type Vehicle, type VehicleKind } from '../sim/traffic';
import type { BikeVoice } from './bikeSound';
import { BikeShadow } from './bikeShadow';
import { CollisionWorld } from './collision';
import { typing } from './FlyKeys';

/** Visible road surface; the collision world calls the street zero. */
const ROAD = 0.07;
/** Highest edge the wheels climb. */
const KERB = 0.26;
/** Half the width a rider needs. */
const ROOM = 0.36;
const NOTE_TIME = 3.2;
/** Names of the still vehicles' meshes (streetLife.ts). */
const STILL: Record<string, VehicleKind> = {
  tempos: 'tempo',
  buses: 'bus',
  microbuses: 'microbus',
  cars: 'car',
  motorbikes: 'bike',
};
const KEYS: Record<string, 'go' | 'stop' | 'left' | 'right' | 'hand' | 'horn'> = {
  KeyW: 'go',
  ArrowUp: 'go',
  KeyS: 'stop',
  ArrowDown: 'stop',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'hand',
  KeyB: 'horn',
};

/** What the speedometer shows. */
export interface RideState {
  kmh: number;
  gear: number;
  /** 0–1 of the red line. */
  revs: number;
  note: RideNote | null;
  view: 'behind' | 'rider';
}

export interface RideLight {
  night: number;
  /** Towards the sun or the moon, and how strongly it shines. */
  dir: THREE.Vector3;
  power: number;
  /** The picture effects already draw the headlight's beam (lens.ts). */
  beam: boolean;
}

/** Soft round glow for the lamps. */
function glow() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const f = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  f.addColorStop(0, 'rgba(255,255,255,1)');
  f.addColorStop(0.16, 'rgba(255,255,255,0.55)');
  f.addColorStop(0.45, 'rgba(255,255,255,0.13)');
  f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** The visitor on a motorbike: keys and thumbs in, a moving bike and a camera out. */
export class BikeRide {
  readonly group = new THREE.Group();
  readonly bike: Bike;
  /** Parked vehicles, stalls and the pond: solid for a bike, though not for a walker. */
  readonly parked = new CollisionWorld();
  readonly lampAt = new THREE.Vector3();
  readonly lampDir = new THREE.Vector3(1, 0, 0);
  private model: Motorbike | null = null;
  private shadow: BikeShadow | null = null;
  private readonly halo: THREE.Sprite;
  private readonly red: THREE.Sprite;
  private readonly pool: THREE.Mesh;
  private readonly texture = glow();
  private readonly held = new Set<string>();
  private readonly stick = { f: 0, s: 0 };
  private hooting = false;
  private on = false;
  private inside = false;
  private near: Vehicle[] = [];
  private note: { kind: RideNote; left: number } | null = null;
  private lit = 1;
  private litIn = 0;
  private readonly cam = { yaw: 0, back: 4.4, fov: 55 };
  private readonly v = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly walls: CollisionWorld,
    private readonly traffic: () => Iterable<Vehicle>,
    private readonly rules: BikeRules | null,
  ) {
    this.bike = new Bike({ floor: this.floor, clear: this.clear });
    const sprite = (colour: string) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.texture,
          color: colour,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      s.renderOrder = 3;
      return s;
    };
    this.halo = sprite('#fff0cc');
    this.red = sprite('#ff2015');
    this.pool = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 5).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: this.texture,
        color: '#ffe2ad',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetUnits: -12,
      }),
    );
    this.pool.renderOrder = 2;
    this.group.name = 'visitor on a motorbike';
    this.group.visible = false;
    this.group.add(this.halo, this.red, this.pool);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.letGo);
  }

  /** Everything standing still along the streets. */
  park(root: THREE.Object3D) {
    const m = new THREE.Matrix4();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const kind = STILL[o.name];
      if (!kind || !(o instanceof THREE.InstancedMesh)) return;
      const { length, half } = VEHICLES[kind];
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
        const [dx, , dz] = m.elements as unknown as number[];
        const [x, z] = [m.elements[12], m.elements[14]];
        const angle = Math.atan2(dz!, dx!);
        this.parked.addBox(x, z, length / 2, half, angle, 0, 2);
      }
    });
  }

  // ------------------------------------------------------------------------- the ground

  private floor = (x: number, z: number, feet: number) =>
    Math.max(ROAD, this.walls.floorAt(x, z, feet, KERB));

  private clear = (x: number, z: number, feet: number): [number, number] => {
    [x, z] = this.walls.resolve(x, z, feet, KERB);
    [x, z] = this.parked.resolve(x, z, feet, KERB);
    for (const v of this.near) {
      const { length, half } = VEHICLES[v.kind];
      const rx = x - v.x;
      const rz = z - v.z;
      const along = rx * v.dx + rz * v.dz;
      const side = -rx * v.dz + rz * v.dx;
      const a = THREE.MathUtils.clamp(along, -length / 2, length / 2);
      const s = THREE.MathUtils.clamp(side, -half, half);
      const [ex, ez] = [along - a, side - s];
      const d = Math.hypot(ex, ez);
      if (d >= ROOM) continue;
      if (d < 1e-4) {
        // Inside it: out by the nearer side.
        const out = (Math.sign(side) || 1) * (half + ROOM - Math.abs(side));
        x -= v.dz * out;
        z += v.dx * out;
        continue;
      }
      const k = (ROOM - d) / d;
      x += (v.dx * ex - v.dz * ez) * k;
      z += (v.dz * ex + v.dx * ez) * k;
    }
    // Steps too high for a wheel are as good as a wall.
    if (this.tooHigh(x, z, feet))
      for (let r = 0.1; r < 0.7; r += 0.1)
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
          if (!this.tooHigh(px, pz, feet)) return [px, pz];
        }
    return [x, z];
  };

  private tooHigh(x: number, z: number, feet: number) {
    return this.walls.floorAt(x, z, feet, 1.3) > feet + KERB;
  }

  // ---------------------------------------------------------------------- on and off

  /**
   * Bring the bike to the road nearest (x, z), on its left-hand side, and get on. `road`
   * finds the nearest street where there is no marked lane.
   */
  mount(
    x: number,
    z: number,
    facing: { x: number; z: number } | null,
    road: (
      x: number,
      z: number,
    ) => { x: number; z: number; dx: number; dz: number; half: number } | null,
  ) {
    const lane = this.rules?.lane(x, z, 24, facing);
    let at = lane && { x: lane.x, z: lane.z, dx: lane.dx, dz: lane.dz };
    if (!at) {
      const r = road(x, z);
      if (r) {
        const turn = facing && facing.x * r.dx + facing.z * r.dz < 0 ? -1 : 1;
        const [dx, dz] = [r.dx * turn, r.dz * turn];
        const off = Math.min(1.8, r.half * 0.45);
        at = { x: r.x + dz * off, z: r.z - dx * off, dx, dz };
      } else at = { x, z, dx: facing?.x ?? 0, dz: facing?.z ?? -1 };
    }
    // Back up the lane to a gap in the traffic.
    const taken = (px: number, pz: number) =>
      this.walls.insideSolid(px, pz) ||
      this.parked.insideSolid(px, pz) ||
      [...this.traffic()].some(
        (v) => Math.hypot(v.x - px, v.z - pz) < VEHICLES[v.kind].length / 2 + 3,
      );
    for (let back = 0; back < 60; back += 2) {
      const [px, pz] = [at.x - at.dx * back, at.z - at.dz * back];
      if (taken(px, pz)) continue;
      at = { ...at, x: px, z: pz };
      break;
    }
    const heading = Math.atan2(at.dz, at.dx);
    this.near = [];
    this.bike.place(at.x, at.z, heading);
    this.cam.yaw = heading;
    if (!this.model) {
      this.model = new Motorbike();
      this.shadow = new BikeShadow(this.model.root);
      this.group.add(this.model.root, this.shadow.mesh);
    }
    this.model.pose(0, this.pose());
    this.on = this.group.visible = true;
    this.note = null;
    this.litIn = 0;
    this.letGo();
    this.look({ yaw: 0, pitch: 0 }, 10);
  }

  dismount() {
    this.on = this.group.visible = false;
    this.letGo();
    this.setStick(0, 0);
  }

  // -------------------------------------------------------------------------- controls

  setStick(f: number, s: number) {
    this.stick.f = f;
    this.stick.s = s;
  }

  horn(on: boolean) {
    this.hooting = on && this.on;
  }

  changeView() {
    this.inside = !this.inside;
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.on || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.code === 'KeyC') {
      if (!e.repeat) this.changeView();
    } else if (KEYS[e.code]) this.held.add(KEYS[e.code]!);
    else return;
    e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const what = KEYS[e.code];
    if (!what || !this.held.delete(what)) return;
    if (e.code === 'Space') e.preventDefault(); // it is the brake here, not a button press
  };

  private letGo = () => {
    this.held.clear();
    this.hooting = false;
  };

  private input(): BikeInput {
    const key = (k: string) => Number(this.held.has(k));
    const { f, s } = this.stick;
    // The stick's middle is slack, and small movements steer gently.
    const dead = (v: number) => Math.sign(v) * Math.max(0, (Math.abs(v) - 0.12) / 0.88);
    return {
      throttle: Math.min(1, key('go') + Math.max(0, dead(f))),
      brake: Math.min(1, key('stop') + Math.max(0, -dead(f))),
      handbrake: this.held.has('hand'),
      steer: THREE.MathUtils.clamp(
        key('right') - key('left') + dead(s) * Math.abs(dead(s)) ** 0.4,
        -1,
        1,
      ),
    };
  }

  // -------------------------------------------------------------------------- each frame

  update(dt: number, time: number) {
    const { bike } = this;
    this.near = [];
    for (const v of this.traffic())
      if (Math.hypot(v.x - bike.x, v.z - bike.z) < 13) this.near.push(v);
    const input = this.input();
    // Past the last houses the road is only a drawing: the bike runs out of puff.
    const out = beyondTown(bike.x, bike.z);
    if (out > 0 && beyondTown(bike.x + bike.dx, bike.z + bike.dz) > out) {
      const limit = Math.max(0, 1 - out / 12) * 8;
      if (bike.speed > limit) input.brake = Math.max(input.brake, 0.6);
      if (bike.speed >= limit) input.throttle = 0;
    }
    bike.update(dt, input);
    const heard = this.rules?.watch(dt, time, bike) ?? null;
    if (heard) this.note = { kind: heard, left: heard === 'wrongSide' ? 1.2 : NOTE_TIME };
    else if (this.note && (this.note.left -= dt) <= 0) this.note = null;
  }

  private pose() {
    const { lean, bars, pitch, spin, speed, kmh, rpm, braking } = this.bike;
    return { lean, bars, pitch, spin, speed, kmh, rpm, braking };
  }

  /** The bike as the traffic meets it: a circle for each end. */
  obstacles(): Obstacle[] {
    if (!this.on) return [];
    const { x, z, dx, dz, speed } = this.bike;
    return [0.6, -0.6].map((k) => ({
      x: x + dx * k,
      z: z + dz * k,
      r: 0.45,
      vx: dx * speed,
      vz: dz * speed,
    }));
  }

  /** Place the camera; `look` is where the visitor has dragged the view. */
  look(look: { yaw: number; pitch: number }, dt: number) {
    const { bike, cam, camera } = this;
    const model = this.model;
    if (!model) return;
    const tall = camera.aspect < 1 ? 12 : 0; // a phone held upright sees a narrow slice
    const pace = Math.min(1, Math.abs(bike.speed) / 26);
    const near = (from: number, to: number, rate: number) =>
      from + (to - from) * (1 - Math.exp(-rate * dt));
    model.root.position.set(bike.x, bike.y, bike.z);
    model.root.rotation.y = -bike.heading;
    model.pose(dt, this.pose());
    model.inside(this.inside);
    model.root.updateMatrixWorld(true);
    cam.yaw = near(cam.yaw, bike.heading, 2.6 + pace * 2.2);
    if (this.inside) {
      const yaw = bike.heading - look.yaw + bike.bars * 0.35;
      model.eye.getWorldPosition(camera.position);
      this.ahead.set(Math.cos(yaw), -0.27 - look.pitch, Math.sin(yaw)).multiplyScalar(10);
      camera.lookAt(this.v.copy(camera.position).add(this.ahead));
      camera.rotateZ(-bike.lean * 0.55);
      cam.fov = near(cam.fov, 68 + 8 * pace, 4);
    } else {
      const yaw = cam.yaw - look.yaw;
      const [cx, cz] = [Math.cos(yaw), Math.sin(yaw)];
      const want = 3.4 + 1.2 * pace;
      const high = 1.62 + 0.25 * pace + look.pitch * 3.4;
      // Never through a wall: come closer until the view is open.
      let open = want;
      for (let d = 0.8; d <= want + 0.3; d += 0.3) {
        const [px, pz] = [bike.x - cx * d, bike.z - cz * d];
        if (this.walls.insideSolid(px, pz, 1.1) || this.walls.insideSolid(px, pz, 2)) {
          open = Math.max(1.1, d - 0.5);
          break;
        }
      }
      cam.back = open < cam.back ? near(cam.back, open, 18) : near(cam.back, open, 2.5);
      camera.position.set(
        bike.x - cx * cam.back,
        Math.max(bike.y + 0.45, bike.y + high),
        bike.z - cz * cam.back,
      );
      camera.lookAt(bike.x + cx * 2.4, bike.y + 1.12, bike.z + cz * 2.4);
      camera.rotateZ(-bike.lean * 0.16);
      cam.fov = near(cam.fov, 50 + 14 * pace, 3);
    }
    const fov = cam.fov + tall;
    if (Math.abs(camera.fov - fov) > 0.02) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  /** Lamps, glow and shadow, once the camera stands. */
  dress(renderer: THREE.WebGLRenderer, dt: number, light: RideLight) {
    const model = this.model;
    if (!this.on || !model || !this.shadow) return;
    const { bike } = this;
    const night = THREE.MathUtils.smoothstep(light.night, 0.15, 0.6);
    model.night = night;
    model.lamp.getWorldPosition(this.lampAt);
    const aim = bike.heading + bike.bars * 0.7;
    this.lampDir.set(Math.cos(aim), -0.045 + bike.pitch, Math.sin(aim)).normalize();
    this.halo.position.copy(this.lampAt).addScaledVector(this.lampDir, 0.05);
    this.halo.scale.setScalar(0.9);
    // Seen from in front it dazzles, from behind it only lights the air a little.
    const seen = this.v.copy(this.camera.position).sub(this.lampAt).normalize().dot(this.lampDir);
    (this.halo.material as THREE.SpriteMaterial).opacity = night * Math.max(0, seen) ** 0.7;
    model.tail.getWorldPosition(this.red.position);
    this.red.scale.setScalar(bike.braking ? 0.75 : 0.45);
    (this.red.material as THREE.SpriteMaterial).opacity =
      (bike.braking ? 0.75 : 0.35) * (0.15 + 0.85 * night);
    this.pool.visible = !light.beam && night > 0.01;
    (this.pool.material as THREE.MeshBasicMaterial).opacity = 0.5 * night;
    this.pool.position.set(
      bike.x + Math.cos(aim) * 7.4,
      bike.y + 0.03,
      bike.z + Math.sin(aim) * 7.4,
    );
    this.pool.rotation.y = -aim;
    // In the shade of a house there is no shadow to throw.
    this.litIn -= dt;
    if (this.litIn <= 0) {
      this.litIn = 0.12;
      this.lit = 1;
      const { x, y, z } = light.dir;
      const flat = Math.hypot(x, z) || 1;
      for (let d = 1; d < 70 && this.lit; d += 1.4) {
        const h = 0.7 + (d * y) / flat;
        if (h > 40) break;
        if (this.walls.insideSolid(bike.x + (x / flat) * d, bike.z + (z / flat) * d, h))
          this.lit = 0;
      }
    }
    this.sunlit += (this.lit * light.power - this.sunlit) * (1 - Math.exp(-9 * dt));
    this.shadow.draw(renderer, bike, light.dir, 0.62 * this.sunlit);
  }
  private sunlit = 0;

  voice(rain: number): BikeVoice | null {
    if (!this.on) return null;
    const { rpm, load, speed, skid, clunk, hit } = this.bike;
    const horn = this.hooting || this.held.has('horn');
    return { rpm, load, speed, skid, clunk, hit, horn, rain, inside: this.inside };
  }

  state(): RideState {
    return {
      kmh: this.bike.kmh,
      gear: this.bike.gear,
      revs: this.bike.rpm / 9200,
      note: this.note?.kind ?? null,
      view: this.inside ? 'rider' : 'behind',
    };
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.letGo);
    this.texture?.dispose();
    this.model?.dispose();
    this.shadow?.dispose();
  }
}
