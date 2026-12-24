import * as THREE from 'three';
import { mulberry32 } from '../kit/random';
import { NIGHT } from './daylight';

/** A point on the road, `STEP` metres after the last, with the surface height there. */
export interface RoadPoint {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}
export const STEP = 10;

const PAINT = ['#F2F2EE', '#B3261E', '#1F4E9E', '#E5B52B', '#3C7A4B', '#D9D9D6', '#E07A2F'];

/** Buses, lorries and cars on a long road seen from afar: one box each, with windows and lamps. */
export class RoadTraffic {
  readonly mesh: THREE.InstancedMesh;
  private readonly cars: { at: number; speed: number; way: 1 | -1; long: number }[] = [];
  private readonly length: number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(
    private readonly path: readonly RoadPoint[],
    count: number,
    name: string,
    /** Too small to be seen from everywhere else. */
    private readonly seen: (eye: THREE.Vector3) => boolean,
  ) {
    this.length = path.length - 1;
    const body = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.62, 0);
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = NIGHT;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vP;\nuniform float uNight;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float band = step(0.66, vP.y) * step(vP.y, 0.95);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.05, 0.07), band * step(0.08, abs(fract(vP.z * 5.0) - 0.5)));
          diffuseColor.rgb *= 1.0 - 0.8 * step(vP.y, 0.2);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float lamp = step(0.499, abs(vP.z)) * step(0.28, abs(vP.x)) * step(0.3, vP.y) * step(vP.y, 0.5);
          totalEmissiveRadiance += (vP.z > 0.0 ? vec3(4.0, 3.6, 2.8) : vec3(2.2, 0.1, 0.05)) * lamp * uNight;`,
        );
    };
    mat.customProgramCacheKey = () => 'region-cars-v1';
    this.mesh = new THREE.InstancedMesh(body, mat, count);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    const rand = mulberry32(99);
    for (let i = 0; i < count; i++) {
      const long = rand() < 0.45 ? 9.5 + rand() * 2 : 4.2 + rand() * 0.6;
      this.cars.push({
        at: ((i + rand() * 0.7) / count) * this.length,
        speed: ((long > 6 ? 9.5 : 13.5) + rand() * 3.5) / STEP,
        way: i % 2 ? 1 : -1,
        long,
      });
      this.mesh.setColorAt(i, new THREE.Color(PAINT[Math.floor(rand() * PAINT.length)]));
    }
  }

  update(dt: number, eye: THREE.Vector3) {
    this.mesh.visible = this.length > 0 && this.seen(eye);
    if (!this.mesh.visible) return;
    this.cars.forEach((car, i) => {
      car.at = (car.at + car.speed * car.way * dt + this.length) % this.length;
      const k = Math.floor(car.at);
      const [a, b] = [this.path[k]!, this.path[k + 1]!];
      const t = car.at - k;
      const [dx, dz] = [a.dx * car.way, a.dz * car.way];
      this.e.set(-Math.atan2((b.y - a.y) * car.way, STEP), Math.atan2(dx, dz), 0);
      const big = car.long > 6;
      this.m.compose(
        // Nepal drives on the left.
        this.p.set(
          a.x + (b.x - a.x) * t + dz * 2.6,
          a.y + (b.y - a.y) * t,
          a.z + (b.z - a.z) * t - dx * 2.6,
        ),
        this.q.setFromEuler(this.e),
        this.s.set(big ? 2.4 : 1.7, big ? 2.7 : 1.4, car.long),
      );
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
