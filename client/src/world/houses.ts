import * as THREE from 'three';
import { bake } from '../kit/bake';
import type { FacadeAtlas } from '../kit/facadeAtlas';
import { buildGables, DetailKit, dressHouse, Pieces } from '../kit/houseDetails';
import { planHouse, type HousePlan } from '../kit/housePlan';
import { buildRoofProps, pickUnfinished } from '../kit/roofProps';
import { buildLawns, yardSteps, type Yard } from '../kit/yards';
import { BlockStream, type Budget } from './blockStream';
import { blockMesh, buildingBlockMesh, groupInBlocks } from './buildings';
import { createFacadeMaterial } from '../kit/facadeMaterial';
import type { EarlyTown } from './earlyTown';
import type { CollisionWorld } from './collision';
import type { CityExtras } from './extras';
import type { Fixes } from './fixes';
import { applyGroundDetail } from './groundShading';
import type { BuildingRecord } from './phase0';
import { run, type Steps } from './steps';
import type { TownIndex } from './townIndex';

interface Site {
  records: BuildingRecord[];
  atlas: FacadeAtlas | null;
  town: TownIndex;
  roofs: CityExtras['roofs'];
  collider: CollisionWorld;
  groundAO: THREE.Texture | null;
  /** Walls that stand already, made while the visitor was still on the way. */
  early?: EarlyTown | null;
}

/** Balconies, signs and yards come in small blocks, what stands on the roofs in larger ones. */
const DETAIL_BLOCK = 80;
const ROOF_BLOCK = 160;
/** Tanks and parapets are seen from the air, from this many times as far as the details. */
const ROOF_REACH = 2.4;

/**
 * Every ordinary house: planned once, its walls always there, and dressed when the visitor
 * comes near. Built again when someone corrects one.
 */
export class Houses {
  readonly group = new THREE.Group();
  plans: ReadonlyMap<string, HousePlan> = new Map();
  yards: ReadonlyMap<string, Yard> = new Map();
  private blocks: THREE.Mesh[] = [];
  private readonly kit = new DetailKit();
  private readonly near: BlockStream;
  private readonly roofs: BlockStream;
  private readonly atNear = new Map<string, HousePlan[]>();
  private readonly atRoof = new Map<string, BuildingRecord[]>();
  private readonly unfinished: BuildingRecord | null;
  private readonly byRing = new Map<unknown, BuildingRecord>();
  private readonly outline = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color: '#F0B83C',
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -8,
    }),
  );

  static *steps(site: Site, fixes: Fixes): Steps<Houses> {
    const houses = new Houses(site);
    yield* houses.raise(fixes, true);
    return houses;
  }

  private constructor(private readonly site: Site) {
    this.group.name = 'houses';
    this.outline.name = 'chosen building';
    this.outline.visible = false;
    for (const b of site.records)
      if (!site.atlas?.index.has(b.id)) for (const [outer] of b.polys) this.byRing.set(outer, b);
    this.unfinished = pickUnfinished(site.records) ?? null;
    this.near = new BlockStream('house details', DETAIL_BLOCK, (i, j) => {
      const plans = this.atNear.get(BlockStream.key(i, j));
      if (!plans) return null;
      const pieces = new Pieces();
      for (const plan of plans) {
        dressHouse(plan, pieces, site.town);
        this.yards.get(plan.id)?.build(pieces);
      }
      return this.kit.meshes(pieces);
    });
    this.roofs = new BlockStream('roof props', ROOF_BLOCK, (i, j) => {
      const records = this.atRoof.get(BlockStream.key(i, j));
      if (!records) return null;
      const props = buildRoofProps(records, this.plans, this.unfinished);
      const all = props.children.filter((o) => o instanceof THREE.InstancedMesh);
      const slab = props.children.find((o) => !(o instanceof THREE.InstancedMesh));
      const mesh = bake(all, 'roof props');
      for (const o of all) o.dispose();
      if (slab && mesh) mesh.add(slab);
      return mesh ?? null;
    });
  }

  build(fixes: Fixes) {
    run(this.raise(fixes, false));
  }

  private *raise(fixes: Fixes, first: boolean): Steps<void> {
    const { records, atlas, town, roofs, collider, groundAO } = this.site;
    for (const o of [...this.group.children]) {
      if (o === this.outline || o === this.near.group || o === this.roofs.group) continue;
      o.removeFromParent();
      o.traverse((c) => {
        if (c instanceof THREE.Mesh) c.geometry.dispose();
      });
    }
    const early = first ? this.site.early : null;
    const plans = new Map<string, HousePlan>();
    let n = 0;
    const often = () => ++n % 24 === 0;
    for (const b of records) {
      if (atlas?.index.has(b.id)) continue;
      const made = early?.standing(b);
      plans.set(b.id, made ?? planHouse(b, { town, tin: roofs[b.id], fix: fixes[b.id] }));
      if (!made && often()) yield;
    }
    this.plans = plans;
    // What one can bump into has to be there from the start, wherever the visitor lands.
    if (first) {
      const dry = new Pieces(false);
      for (const plan of plans.values()) {
        dressHouse(plan, dry, town, collider);
        if (often()) yield;
      }
    }
    this.yards = yield* yardSteps(plans.values(), town, collider, first);
    yield;
    const lawns = buildLawns(this.yards.values());
    if (lawns) {
      applyGroundDetail(lawns.material as THREE.MeshLambertMaterial, 'grass', groundAO);
      this.group.add(lawns);
    }
    this.near.clear();
    this.roofs.clear();
    this.atNear.clear();
    this.atRoof.clear();
    const file = <T>(into: Map<string, T[]>, stream: BlockStream, b: BuildingRecord, item: T) => {
      const ring = b.polys[0]?.[0];
      if (!ring) return;
      const key = stream.touch(ring[0]!, ring[1]!);
      (into.get(key) ?? into.set(key, []).get(key)!).push(item);
    };
    const sheds: BuildingRecord[] = [];
    for (const b of records) {
      const plan = plans.get(b.id);
      if (plan) file(this.atNear, this.near, b, plan);
      if ((plan?.kind ?? b.a) === 'shed') sheds.push(b);
      else file(this.atRoof, this.roofs, b, b);
    }
    yield;
    const walls = early?.material ?? createFacadeMaterial(atlas);
    this.blocks = [];
    for (const [key, block] of groupInBlocks(records)) {
      const kept = early?.take(key, block);
      this.blocks.push(
        kept ? blockMesh(kept, walls) : buildingBlockMesh(block, atlas, walls, plans),
      );
      if (!kept) yield;
    }
    const gables = buildGables(plans.values());
    if (gables) this.group.add(gables);
    yield;
    // Tin roofs give the town its colours from the air, so those of the sheds always show.
    const tin = buildRoofProps(sheds, plans, null);
    tin.name = 'shed roofs';
    this.group.add(...this.blocks, tin, this.near.group, this.roofs.group, this.outline);
  }

  /**
   * Skip what the fog hides on foot, and small things far away. True when something new
   * stands there, so its shadow has to be drawn.
   */
  update(
    camera: THREE.Vector3,
    street: boolean,
    buildings: number,
    details: number,
    budget?: Budget,
  ): boolean {
    for (const block of this.blocks)
      block.visible = !street || block.geometry.boundingBox!.distanceToPoint(camera) < buildings;
    const near = this.near.update(camera, details, budget);
    return this.roofs.update(camera, details * ROOF_REACH, budget) || near;
  }

  set finish(f: (block: THREE.Object3D) => void) {
    this.near.finish = this.roofs.finish = f;
  }

  /** Blocks near the visitor that are still to be dressed. */
  get pending() {
    return this.near.pending + this.roofs.pending;
  }

  /** The ordinary building standing at (x, z). */
  at(x: number, z: number): { id: string; plan: HousePlan } | null {
    const record = this.byRing.get(this.site.town.building(x, z));
    const plan = record && this.plans.get(record.id);
    return plan ? { id: record.id, plan } : null;
  }

  /** Tint one building so it is clear which one is meant. */
  highlight(id: string | null) {
    const plan = id ? this.plans.get(id) : null;
    this.outline.visible = !!plan;
    if (!plan) return;
    const pos: number[] = [];
    for (const w of plan.walls) {
      const [bx, bz] = [w.ax + w.tx * w.len, w.az + w.tz * w.len];
      const [ox, oz] = [w.nx * 0.05, w.nz * 0.05];
      const a = [w.ax + ox, w.az + oz] as const;
      const b = [bx + ox, bz + oz] as const;
      pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], plan.h, b[1]);
      pos.push(a[0], 0, a[1], b[0], plan.h, b[1], a[0], plan.h, a[1]);
    }
    this.outline.geometry.dispose();
    this.outline.geometry = new THREE.BufferGeometry();
    this.outline.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.outline.geometry.computeBoundingSphere();
  }
}
