import { asset } from '../kit/asset';
import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { cityDistance } from './cityBounds';
import type { CollisionWorld } from './collision';
import type { Green } from './green';
import type { RoadRecord } from './phase0';
import { highwaySamples } from './streetLife';
import type { Stall } from './streetside';
import type { TownIndex } from './townIndex';

/**
 * Cows that rest on the verges and graze on the grass, street dogs by the tea stalls, goats
 * between the houses. Modelled in Blender (`pipeline/11_animals.py`), placed by rule, and
 * only those near enough to be seen are drawn.
 */

type Kind = 'cow' | 'cowLying' | 'dog' | 'dogLying' | 'goat';
interface Model {
  pos: number[];
  shade: number[];
  index: number[];
}
interface Animal {
  x: number;
  z: number;
  at: THREE.Matrix4;
  colour: THREE.Color;
}

const COATS: Record<string, readonly string[]> = {
  cow: ['#E9E4D8', '#D9D3C6', '#B9B2A6', '#A8764C', '#7A5336', '#EDE9E0'],
  dog: ['#C08A4F', '#A8713C', '#D9C7A5', '#4A3A2C', '#B98E62', '#8A6A48'],
  goat: ['#3A2E26', '#8A5E3A', '#D9D0C0', '#5A4432', '#EDE8DC'],
};
const FAR: Record<Kind, number> = { cow: 330, cowLying: 260, dog: 130, dogLying: 90, goat: 150 };

export type AnimalModels = Record<Kind, Model>;

export async function loadAnimals(signal?: AbortSignal): Promise<AnimalModels | null> {
  try {
    const res = await fetch(asset('/tiles/animals.json'), { signal });
    return res.ok ? ((await res.json()) as AnimalModels) : null;
  } catch {
    return null; // a city without cows is still a city
  }
}

export class Animals {
  readonly group = new THREE.Group();
  private readonly rows: { mesh: THREE.InstancedMesh; far: number; all: Animal[] }[] = [];
  private readonly last = new THREE.Vector3(Infinity, 0, 0);

  constructor(
    models: AnimalModels,
    o: {
      highways: readonly RoadRecord[];
      stalls: readonly Stall[];
      green: Green;
      town: TownIndex;
      collider: CollisionWorld;
      inTraffic: ((x: number, z: number) => boolean) | null;
    },
    time: { value: number },
  ) {
    this.group.name = 'animals';
    const all: Record<Kind, Animal[]> = { cow: [], cowLying: [], dog: [], dogLying: [], goat: [] };
    const rand = mulberry32(808);
    const { town, collider, green, inTraffic } = o;
    const free = (x: number, z: number, r: number) =>
      cityDistance(x, z) < 1 &&
      [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => !town.building(x + a!, z + b!) && !collider.insideSolid(x + a!, z + b!) && !inTraffic?.(x + a!, z + b!)); // prettier-ignore
    const put = (kind: Kind, x: number, z: number, yaw: number) => {
      const s = 0.9 + rand() * 0.2;
      const coats = COATS[kind.replace('Lying', '')]!;
      const colour = new THREE.Color(coats[Math.floor(rand() * coats.length)]!);
      const at = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(s, s, s)).setPosition(x, 0, z); // prettier-ignore
      all[kind].push({ x, z, at, colour });
      if (kind === 'cow' || kind === 'cowLying') collider.addCircle(x, z, 0.55, 0, 1.4, 8);
    };

    // On the verge, along the traffic, chewing.
    for (const s of highwaySamples([...o.highways], 0, 0, 1050)) {
      if (s.r < 90 || rand() > 0.045) continue;
      const side = rand() < 0.5 ? 1 : -1;
      const off = side * (s.half + 2 + rand() * 1.5);
      const [x, z] = [s.x - s.dz * off, s.z + s.dx * off];
      if (!free(x, z, 1.3) || town.onRoad(x, z, 0.9)) continue;
      put(rand() < 0.7 ? 'cowLying' : 'cow', x, z, Math.atan2(-s.dz, s.dx) + (rand() - 0.5) * 1.2);
    }
    // On open grass, a few together.
    for (let k = 0; k < 900; k++) {
      const [x, z] = [(rand() - 0.5) * 2000, (rand() - 0.5) * 1950];
      if (green.at(x, z) < 0.45 || !free(x, z, 3) || town.onRoad(x, z, 3)) continue;
      const goats = rand() < 0.45;
      const n = goats ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2.4);
      for (let i = 0; i < n; i++) {
        const [px, pz] = [x + (rand() - 0.5) * n * 2.6, z + (rand() - 0.5) * n * 2.6];
        if (!free(px, pz, 1) || town.onRoad(px, pz, 1)) continue;
        put(goats ? 'goat' : rand() < 0.35 ? 'cowLying' : 'cow', px, pz, rand() * 6.3);
      }
      if (all.goat.length + all.cow.length > 190) break;
    }
    // Dogs wait where there are biscuits.
    for (const s of o.stalls)
      for (let i = 0; i < 2; i++) {
        const [a, b] = [(rand() < 0.5 ? -1 : 1) * (1.5 + rand() * 1.4), 0.6 + rand() * 1.5];
        const [x, z] = [s.x + s.dz * a + s.dx * b, s.z - s.dx * a + s.dz * b];
        if (rand() < 0.65 && free(x, z, 0.4)) put(rand() < 0.55 ? 'dogLying' : 'dog', x, z, rand() * 6.3); // prettier-ignore
      }

    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    // The head goes down and up a little, each in its own time.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float own = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;
          float nod = smoothstep(0.3, 1.2, position.x) * step(0.2, position.y);
          transformed.y += nod * 0.05 * sin(uTime * 0.9 + own);
          transformed.z += nod * 0.09 * sin(uTime * 0.37 + own * 1.3);`,
        );
    };
    material.customProgramCacheKey = () => 'animals';
    for (const kind of Object.keys(all) as Kind[]) {
      const list = all[kind];
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geometry(models[kind]), material, list.length);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      mesh.count = 0;
      mesh.name = kind;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.rows.push({ mesh, far: FAR[kind], all: list });
      this.group.add(mesh);
    }
  }

  update(eye: THREE.Vector3) {
    if (this.last.distanceToSquared(eye) < 64) return;
    this.last.copy(eye);
    for (const { mesh, far, all } of this.rows) {
      let n = 0;
      for (const a of all) {
        if (Math.hypot(a.x - eye.x, eye.y, a.z - eye.z) > far) continue;
        mesh.setMatrixAt(n, a.at);
        mesh.setColorAt(n++, a.colour);
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}

function geometry({ pos, shade, index }: Model) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((v) => v / 1000), 3)); // prettier-ignore
  const c = new THREE.Color();
  const colours = shade.flatMap((v) =>
    c
      .setScalar(v / 255)
      .convertSRGBToLinear()
      .toArray(),
  );
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
