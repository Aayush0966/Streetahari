/**
 * Walk-mode collision: the player is a vertical cylinder that slides along wall
 * segments, stands on the highest floor it can step onto, and knows which labelled
 * zone (e.g. an approximate shop interior) it is in. Everything is 2D in (x, z) with a
 * height range per wall, bucketed into a coarse grid. No physics engine.
 */

export const PLAYER_RADIUS = 0.3;
/** Highest kerb or stair riser the walker climbs without stopping. */
const STEP_UP = 0.45;
const BODY = 1.75;
const CELL = 4;
const SUBSTEP = 0.1;

interface Wall {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y0: number;
  y1: number;
}

interface Area {
  pts: number[]; // flat [x0, z0, x1, z1, ...]
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

interface Floor extends Area {
  y: number;
}

interface Solid extends Area {
  y0: number;
  y1: number;
}

interface Zone extends Area {
  label: string;
}

function area<T extends object>(pts: number[], extra: T): Area & T {
  let minX = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    minX = Math.min(minX, pts[i]!);
    maxX = Math.max(maxX, pts[i]!);
    minZ = Math.min(minZ, pts[i + 1]!);
    maxZ = Math.max(maxZ, pts[i + 1]!);
  }
  return { pts, minX, minZ, maxX, maxZ, ...extra };
}

export function pointInPolygon(pts: number[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i]!,
      zi = pts[i + 1]!,
      xj = pts[j]!,
      zj = pts[j + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function closestOnSegment(w: Wall, x: number, z: number): [number, number] {
  const dx = w.bx - w.ax,
    dz = w.bz - w.az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / len2)) : 0;
  return [w.ax + dx * t, w.az + dz * t];
}

class Grid<T> {
  private readonly cells = new Map<number, T[]>();

  private key(ix: number, iz: number) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }

  insert(item: T, minX: number, minZ: number, maxX: number, maxZ: number) {
    for (let ix = Math.floor(minX / CELL); ix <= Math.floor(maxX / CELL); ix++)
      for (let iz = Math.floor(minZ / CELL); iz <= Math.floor(maxZ / CELL); iz++) {
        const k = this.key(ix, iz);
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
  }

  at(x: number, z: number): readonly T[] {
    return this.cells.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? [];
  }

  *along(ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax, dz = bz - az;
    const sx = Math.sign(dx), sz = Math.sign(dz);
    let x = Math.floor(ax / CELL), z = Math.floor(az / CELL);
    const ix = Math.floor(bx / CELL), iz = Math.floor(bz / CELL);
    const tx = dx ? CELL / Math.abs(dx) : Infinity;
    const tz = dz ? CELL / Math.abs(dz) : Infinity;
    let nextX = sx ? ((x + Number(sx > 0)) * CELL - ax) / dx : Infinity;
    let nextZ = sz ? ((z + Number(sz > 0)) * CELL - az) / dz : Infinity;
    for (;;) {
      yield* this.cells.get(this.key(x, z)) ?? [];
      if (x === ix && z === iz) break;
      if (z === iz || (x !== ix && nextX < nextZ)) {
        x += sx;
        nextX += tx;
      } else {
        z += sz;
        nextZ += tz;
      }
    }
  }
}

export class CollisionWorld {
  private readonly walls = new Grid<Wall>();
  private readonly floors = new Grid<Floor>();
  private readonly solids = new Grid<Solid>();
  private readonly zones = new Grid<Zone>();
  wallCount = 0;
  /** Where the world to walk in ends: gives back the nearest spot that is still part of it. */
  hold: ((x: number, z: number) => [number, number]) | null = null;
  floorCount = 0;

  addWall(ax: number, az: number, bx: number, bz: number, y0 = 0, y1 = Infinity) {
    if (Math.hypot(bx - ax, bz - az) < 1e-4) return;
    const pad = PLAYER_RADIUS + 0.05;
    this.walls.insert(
      { ax, az, bx, bz, y0, y1 },
      Math.min(ax, bx) - pad,
      Math.min(az, bz) - pad,
      Math.max(ax, bx) + pad,
      Math.max(az, bz) + pad,
    );
    this.wallCount++;
  }

  /** A closed polygon of walls. Solid ones also push out a walker found inside them. */
  addRing(pts: number[], y0 = 0, y1 = Infinity, solid = true) {
    for (let i = 0; i < pts.length; i += 2) {
      const j = (i + 2) % pts.length;
      this.addWall(pts[i]!, pts[i + 1]!, pts[j]!, pts[j + 1]!, y0, y1);
    }
    if (solid && pts.length >= 6) {
      const s = area(pts, { y0, y1 });
      this.solids.insert(s, s.minX, s.minZ, s.maxX, s.maxZ);
    }
  }

  /** Oriented rectangle: centre, half extents along `dir` and its normal. */
  addBox(cx: number, cz: number, halfW: number, halfD: number, angle: number, y0 = 0, y1 = 3) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const pts: number[] = [];
    for (const [u, w] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      pts.push(cx + u * halfW * c - w * halfD * s, cz + u * halfW * s + w * halfD * c);
    this.addRing(pts, y0, y1);
  }

  addCircle(cx: number, cz: number, r: number, y0 = 0, y1 = 3, sides = 16) {
    const pts: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      pts.push(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
    }
    this.addRing(pts, y0, y1);
  }

  /** A walkable surface at height y (steps, footways, shop floors). */
  addFloor(pts: number[], y: number) {
    const f = area(pts, { y });
    this.floors.insert(f, f.minX, f.minZ, f.maxX, f.maxZ);
    this.floorCount++;
  }

  addZone(pts: number[], label: string) {
    const z = area(pts, { label });
    this.zones.insert(z, z.minX, z.minZ, z.maxX, z.maxZ);
  }

  /** Use the same wall elevations as the scene to hide walk-mode landmark labels. */
  hidesLabel(
    from: { x: number; y: number; z: number },
    to: { x: number; y: number; z: number },
  ) {
    const dx = to.x - from.x, dz = to.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 8) return false;
    // Ignore the last few metres around the destination so its own frontage can carry a label.
    const end = 1 - 6 / distance;
    for (const w of this.walls.along(from.x, from.z, from.x + end * dx, from.z + end * dz)) {
      const wx = w.bx - w.ax, wz = w.bz - w.az;
      const cross = dx * wz - dz * wx;
      if (Math.abs(cross) < 1e-6) continue;
      const x = w.ax - from.x, z = w.az - from.z;
      const t = (x * wz - z * wx) / cross;
      const u = (x * dz - z * dx) / cross;
      if (t * distance < 0.14 || t > end || u < 0 || u > 1) continue;
      const y = from.y + (to.y - from.y) * t;
      if (y > w.y0 && y < w.y1) return true;
    }
    return false;
  }

  /** Height of the floor under (x, z) that a walker at `feet` can stand on. */
  floorAt(x: number, z: number, feet = 0, stepUp = STEP_UP): number {
    let best = 0;
    for (const f of this.floors.at(x, z)) {
      if (f.y <= best || f.y > feet + stepUp) continue;
      if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) continue;
      if (pointInPolygon(f.pts, x, z)) best = f.y;
    }
    return best;
  }

  zoneAt(x: number, z: number): string | null {
    for (const zone of this.zones.at(x, z))
      if (pointInPolygon(zone.pts, x, z)) return zone.label;
    return null;
  }

  private blocks(w: Wall, feet: number, stepUp: number) {
    return w.y1 > feet + stepUp && w.y0 < feet + BODY;
  }

  /** Push (x, z) out of every wall closer than the player's radius. */
  resolve(x: number, z: number, feet: number, stepUp = STEP_UP): [number, number] {
    for (let iter = 0; iter < 4; iter++) {
      let moved = false;
      for (const w of this.walls.at(x, z)) {
        if (!this.blocks(w, feet, stepUp)) continue;
        const [cx, cz] = closestOnSegment(w, x, z);
        let dx = x - cx,
          dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= PLAYER_RADIUS) continue;
        if (d < 1e-6) {
          // Exactly on the line: push along the segment's normal.
          const len = Math.hypot(w.bx - w.ax, w.bz - w.az);
          dx = -(w.bz - w.az) / len;
          dz = (w.bx - w.ax) / len;
        } else {
          dx /= d;
          dz /= d;
        }
        x = cx + dx * (PLAYER_RADIUS + 1e-4);
        z = cz + dz * (PLAYER_RADIUS + 1e-4);
        moved = true;
      }
      if (!moved) break;
    }
    return this.hold ? this.hold(x, z) : [x, z];
  }

  /** Move by (dx, dz), sliding along walls. Small sub-steps so thin walls never tunnel. */
  move(
    x: number,
    z: number,
    dx: number,
    dz: number,
    feet: number,
    airborne = false,
  ): [number, number] {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SUBSTEP));
    for (let i = 0; i < n; i++) {
      [x, z] = this.resolve(x + dx / n, z + dz / n, feet, airborne ? 0 : STEP_UP);
      if (!airborne) feet = this.floorAt(x, z, feet);
    }
    return [x, z];
  }

  /** Whether (x, z) is inside a solid footprint that would block the walker. */
  insideSolid(x: number, z: number, feet = 0) {
    return this.solids
      .at(x, z)
      .some(
        (s) =>
          s.y1 > feet + STEP_UP &&
          s.y0 < feet + BODY &&
          x >= s.minX &&
          x <= s.maxX &&
          z >= s.minZ &&
          z <= s.maxZ &&
          pointInPolygon(s.pts, x, z),
      );
  }

  /** A spot to stand near (x, z): unchanged when free, else the nearest open ground. */
  freeSpot(x: number, z: number, feet = 0): [number, number] {
    if (this.hold) [x, z] = this.hold(x, z);
    if (!this.insideSolid(x, z, feet)) return this.resolve(x, z, feet);
    for (let r = 1; r <= 40; r += 1)
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const px = x + Math.cos(a) * r,
          pz = z + Math.sin(a) * r;
        if (!this.insideSolid(px, pz, feet)) {
          const [rx, rz] = this.resolve(px, pz, feet);
          if (!this.insideSolid(rx, rz, feet)) return [rx, rz];
        }
      }
    return [x, z];
  }
}
