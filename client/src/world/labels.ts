import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { LandmarkRecord } from './phase0';
import type { CollisionWorld } from './collision';

export type LabelLang = 'ne' | 'en';

const LABEL_LIFT = 4; // metres above the landmark's tallest building
const ORBIT_RANGE = 1400; // hide labels further away than this (metres)
const WALK_RANGE = 260;

export function landmarkName(lm: Pick<LandmarkRecord, 'en' | 'ne'>, lang: LabelLang): string {
  return lang === 'ne' && lm.ne ? lm.ne : lm.en;
}

/**
 * Landmark name tags as HTML elements tracked to 3D positions (CSS2DRenderer), so
 * Devanagari renders crisply, text is selectable and each tag is a real button.
 */
export class LandmarkLabels {
  readonly renderer = new CSS2DRenderer();
  readonly group = new THREE.Group();
  private readonly items: { lm: LandmarkRecord; obj: CSS2DObject; el: HTMLButtonElement }[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();

  constructor(
    container: HTMLElement,
    private readonly onPick: (id: string) => void,
  ) {
    this.group.name = 'landmark-labels';
    const dom = this.renderer.domElement;
    dom.className = 'lm-layer';
    container.appendChild(dom);
  }

  set(landmarks: LandmarkRecord[], lang: LabelLang) {
    for (const lm of landmarks) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `lm-label lm-${lm.kind}`;
      if (lm.status === 'needs_check') el.classList.add('lm-needs-check');
      el.dataset.landmark = lm.id;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPick(lm.id);
      });
      el.addEventListener('pointerdown', (e) => e.stopPropagation()); // don't start an orbit drag
      const obj = new CSS2DObject(el);
      obj.position.set(lm.x, lm.top + LABEL_LIFT, lm.z);
      obj.center.set(0.5, 1);
      this.group.add(obj);
      this.items.push({ lm, obj, el });
    }
    this.setLanguage(lang);
  }

  setLanguage(lang: LabelLang) {
    for (const { lm, el } of this.items) {
      el.textContent = landmarkName(lm, lang);
      el.lang = lang === 'ne' && lm.ne ? 'ne' : 'en';
    }
  }

  setSize(w: number, h: number) {
    this.renderer.setSize(w, h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, walking: boolean, collider?: CollisionWorld) {
    const range = walking ? WALK_RANGE : ORBIT_RANGE;
    camera.getWorldPosition(this.tmp);
    for (const { obj } of this.items) {
      obj.visible = obj.position.distanceToSquared(this.tmp) < range * range;
      if (!obj.visible || !walking || !collider) continue;
      const p = this.projected.copy(obj.position).project(camera);
      if (Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05 || Math.abs(p.z) > 1) continue;
      obj.visible = !collider.hidesLabel(this.tmp, obj.position);
    }
    this.renderer.render(scene, camera);
  }

  dispose() {
    this.group.removeFromParent();
    this.renderer.domElement.remove();
  }
}
