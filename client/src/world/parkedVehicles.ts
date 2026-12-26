import * as THREE from 'three';
import { fleet, MODELS, type Model } from '../kit/vehicles';
import type { VehicleKind } from '../sim/traffic';

/** Something standing at the kerb. `yaw` turns +x to where it points. */
export interface Parked {
  kind: VehicleKind;
  x: number;
  z: number;
  yaw: number;
  colour: string;
}

const NEAR = 34; // metres
const MOST_NEAR: Partial<Record<Model, number>> = { bike: 26 };
const MOVED = 6;
/** Nobody sees a parked motorbike from further than this, or a bus from six times as far. */
const SIGHT = 200;

/** Standing still with its lamps off. */
function parked(model: Model, level: 'near' | 'far', most: number) {
  const { mesh, drive } = fleet(model, level, most);
  for (let i = 0; i < most; i++) drive.setZ(i, -1);
  return mesh;
}

/**
 * Every vehicle standing still in the town, one plain mesh for each model. Those close by are
 * drawn in full instead; which ones they are is worked out again only when the visitor has
 * moved a few metres.
 */
export class ParkedVehicles {
  readonly group = new THREE.Group();
  private readonly rows: {
    at: THREE.Matrix4[];
    colours: THREE.Color[];
    /** Metres it can be made out from. */
    sight: number;
    far: THREE.InstancedMesh;
    near: THREE.InstancedMesh;
    most: number;
  }[] = [];
  private readonly eye = new THREE.Vector3(Infinity, 0, 0);

  constructor(readonly all: readonly Parked[]) {
    this.group.name = 'parked vehicles';
    const models = new Map<Model, Parked[]>();
    all.forEach((p, i) => {
      const looks = MODELS[p.kind];
      const model = looks[i % looks.length]!;
      models.set(model, [...(models.get(model) ?? []), p]);
    });
    for (const [model, list] of models) {
      const most = Math.min(list.length, MOST_NEAR[model] ?? 6);
      const far = parked(model, 'far', list.length);
      const near = parked(model, 'near', most);
      far.name = `parked ${model}s`;
      near.name = `parked ${model}s close by`;
      far.castShadow = near.castShadow = true;
      this.group.add(far, near);
      this.rows.push({
        at: list.map(({ x, z, yaw }) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0.02, z)), // prettier-ignore
        colours: list.map((p) => new THREE.Color(p.colour)),
        far,
        near,
        most,
        sight: model === 'bike' ? SIGHT : model === 'bus' ? SIGHT * 6 : SIGHT * 3,
      });
    }
    this.sort();
  }

  update(eye: THREE.Vector3) {
    if (this.eye.distanceToSquared(eye) < MOVED * MOVED) return;
    this.eye.copy(eye);
    this.sort();
  }

  private sort() {
    const { x, y, z } = this.eye;
    for (const { at, colours, far, near, most, sight } of this.rows) {
      const away = at.map((m) => Math.hypot(m.elements[12] - x, y, m.elements[14] - z));
      const close = away
        .map((d, i) => [d, i] as const)
        .filter(([d]) => d < NEAR)
        .sort((a, b) => a[0] - b[0])
        .slice(0, most)
        .map(([, i]) => i);
      const full = new Set(close);
      far.count = near.count = 0;
      at.forEach((m, i) => {
        if (away[i]! > sight) return;
        const mesh = full.has(i) ? near : far;
        mesh.setMatrixAt(mesh.count, m);
        mesh.setColorAt(mesh.count++, colours[i]!);
      });
      for (const mesh of [far, near]) {
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
        mesh.visible = mesh.count > 0;
      }
    }
  }
}
