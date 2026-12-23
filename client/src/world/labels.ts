import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { CollisionWorld } from './collision';
import { declutter, type Box, type Tag } from './declutter';
import { FIRST, landmarkName, shortName, type LabelLang } from './names';
import type { LandmarkRecord } from './phase0';

const LABEL_LIFT = 4; // metres above the landmark's tallest building
const ORBIT_RANGE = 1400; // hide labels further away than this (metres)
const WALK_RANGE = 260;
const TAG_HEIGHT = 28;
const KEEP_OUT_EVERY = 20; // frames between looks at where the controls are

interface Item {
  lm: LandmarkRecord;
  obj: CSS2DObject;
  el: HTMLButtonElement;
  width: number;
  named: boolean;
}

/**
 * Landmark name tags as HTML elements tracked to 3D positions (CSS2DRenderer), so
 * Devanagari renders crisply, text is selectable and each tag is a real button. Tags that
 * would cover each other shrink to a dot and open again on hover or focus.
 */
export class LandmarkLabels {
  readonly renderer = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly items: Item[] = [];
  private readonly tmp = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  private size = { w: 1, h: 1 };
  private lang: LabelLang = 'ne';
  /** The place being visited: its name always shows. */
  private active: string | null = null;
  private keepOut: Box[] = [];
  private frame = 0;

  constructor(
    container: HTMLElement,
    private readonly onPick: (id: string) => void,
  ) {
    this.scene.name = 'landmark-labels';
    const dom = this.renderer.domElement;
    dom.className = 'lm-layer';
    container.appendChild(dom);
    // Widths change once the web font arrives.
    void document.fonts?.ready.then(() => this.setLanguage(this.lang));
  }

  set(landmarks: LandmarkRecord[], lang: LabelLang) {
    for (const lm of landmarks) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `lm-label lm-${lm.kind}`;
      el.dataset.landmark = lm.id;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPick(lm.id);
      });
      el.addEventListener('pointerdown', (e) => e.stopPropagation()); // don't start an orbit drag
      const obj = new CSS2DObject(el);
      obj.position.set(lm.x, (lm.y ?? 0) + lm.top + LABEL_LIFT, lm.z);
      obj.center.set(0.5, 1);
      this.scene.add(obj);
      this.items.push({ lm, obj, el, width: 0, named: true });
    }
    this.setLanguage(lang);
  }

  setLanguage(lang: LabelLang) {
    this.lang = lang;
    for (const item of this.items) {
      const { lm, el } = item;
      el.textContent = shortName(lm, lang);
      el.title = landmarkName(lm, lang);
      el.setAttribute('aria-label', el.title);
      el.lang = lang === 'ne' && lm.ne ? 'ne' : 'en';
      item.width = 0;
    }
  }

  setActive(id: string | null) {
    this.active = id;
    for (const { lm, el } of this.items) el.classList.toggle('lm-here', lm.id === id);
  }

  setVisible(on: boolean) {
    this.renderer.domElement.classList.toggle('lm-off', !on);
  }

  setSize(w: number, h: number) {
    this.size = { w, h };
    this.renderer.setSize(w, h);
  }

  render(camera: THREE.Camera, walking: boolean, collider?: CollisionWorld) {
    const range = walking ? WALK_RANGE : ORBIT_RANGE;
    camera.getWorldPosition(this.tmp);
    const seen: Item[] = [];
    const tags: Tag[] = [];
    for (const item of this.items) {
      const { obj, lm } = item;
      const away = obj.position.distanceTo(this.tmp);
      // The far places are named from far off, and from the air only.
      obj.visible = lm.range ? !walking && away > lm.range[0] && away < lm.range[1] : away < range;
      if (!obj.visible) continue;
      const p = this.projected.copy(obj.position).project(camera);
      if (Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05 || Math.abs(p.z) > 1) continue;
      if (walking && collider) obj.visible = !collider.hidesLabel(this.tmp, obj.position);
      if (!obj.visible) continue;
      if (!item.width && item.named) item.width = item.el.offsetWidth;
      const first = FIRST.indexOf(lm.id);
      seen.push(item);
      tags.push({
        x: ((p.x + 1) / 2) * this.size.w,
        y: ((1 - p.y) / 2) * this.size.h,
        w: item.width || 130,
        h: TAG_HEIGHT,
        // Nearer first; a named tag holds on a little so names don't flicker as you move.
        rank:
          lm.id === this.active
            ? -1
            : (first < 0 ? 600 : first * 60) +
              (lm.range ? away * 0.01 : away * 0.5) -
              (item.named ? 40 : 0),
      });
    }
    // Names don't run under the controls: anything marked data-keep-out.
    if (this.frame++ % KEEP_OUT_EVERY === 0)
      this.keepOut = [...document.querySelectorAll('[data-keep-out]')].map((el) =>
        el.getBoundingClientRect(),
      );
    declutter(tags, this.keepOut).forEach((named, i) => {
      const item = seen[i]!;
      if (named === item.named) return;
      item.named = named;
      item.el.classList.toggle('lm-dot', !named);
    });
    this.renderer.render(this.scene, camera);
  }

  dispose() {
    this.scene.clear();
    this.renderer.domElement.remove();
  }
}
