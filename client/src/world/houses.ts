import * as THREE from 'three';
import type { FacadeAtlas } from '../kit/facadeAtlas';
import { buildGables, dressHouse, NearDetails, Pieces } from '../kit/houseDetails';
import { planHouse, type HousePlan } from '../kit/housePlan';
import { buildRoofProps } from '../kit/roofProps';
import { buildYards } from '../kit/yards';
import { buildBuildingBlocks } from './buildings';
import type { CollisionWorld } from './collision';
import type { CityExtras } from './extras';
import type { Fixes } from './fixes';
import { applyGroundDetail } from './groundShading';
import type { BuildingRecord } from './phase0';
import type { TownIndex } from './townIndex';

interface Site {
  records: BuildingRecord[];
  atlas: FacadeAtlas | null;
  town: TownIndex;
  roofs: CityExtras['roofs'];
  collider: CollisionWorld;
  groundAO: THREE.Texture | null;
}

/** Every ordinary house: planned, built, dressed, and rebuilt when someone corrects one. */
export class Houses {
  readonly group = new THREE.Group();
  plans: ReadonlyMap<string, HousePlan> = new Map();
  private blocks: THREE.Mesh[] = [];
  private details: NearDetails | null = null;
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

  constructor(
    private readonly site: Site,
    fixes: Fixes,
  ) {
    this.group.name = 'houses';
    this.outline.name = 'chosen building';
    this.outline.visible = false;
    for (const b of site.records)
      if (!site.atlas?.index.has(b.id)) for (const [outer] of b.polys) this.byRing.set(outer, b);
    this.build(fixes, true);
  }

  build(fixes: Fixes, first = false) {
    const { records, atlas, town, roofs, collider, groundAO } = this.site;
    for (const o of [...this.group.children]) {
      if (o === this.outline) continue;
      o.removeFromParent();
      o.traverse((c) => {
        if (c instanceof THREE.Mesh) c.geometry.dispose();
      });
    }
    const plans = new Map(
      records
        .filter((b) => !atlas?.index.has(b.id))
        .map((b) => [b.id, planHouse(b, { town, tin: roofs[b.id], fix: fixes[b.id] })]),
    );
    const pieces = new Pieces();
    const solid = first ? collider : undefined;
    for (const plan of plans.values()) dressHouse(plan, pieces, town, solid);
    const { lawns } = buildYards(plans.values(), town, pieces, collider, first);
    if (lawns) {
      applyGroundDetail(lawns.material as THREE.MeshLambertMaterial, 'grass', groundAO);
      this.group.add(lawns);
    }
    this.details = new NearDetails(pieces);
    this.blocks = buildBuildingBlocks(records, atlas, plans);
    const gables = buildGables(plans.values());
    if (gables) this.group.add(gables);
    this.group.add(
      ...this.blocks,
      this.details.group,
      buildRoofProps(records, plans),
      this.outline,
    );
    this.plans = plans;
  }

  /** Skip what the fog hides on foot, and small things far away. */
  update(camera: THREE.Vector3, street: boolean, buildings: number, details: number) {
    for (const block of this.blocks)
      block.visible = !street || block.geometry.boundingBox!.distanceToPoint(camera) < buildings;
    this.details?.update(camera, details);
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
