import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import type { CollisionWorld } from './collision';

/** A story or a photo standing at its place in the city. */
export interface Pin {
  id: string;
  x: number;
  z: number;
  kind: 'story' | 'photo';
  /** Read out and shown on hover. */
  title: string;
  /** Picture shown in the frame. */
  thumb?: string;
}

const RANGE = { air: 950, foot: 140 };

/** Round framed pictures and story marks over the places they belong to. */
export class Pins {
  private readonly renderer = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.Vector3();
  private items: CSS2DObject[] = [];
  private on = true;

  constructor(
    container: HTMLElement,
    private readonly onPick: (id: string) => void,
  ) {
    const dom = this.renderer.domElement;
    dom.className = 'lm-layer pin-layer';
    container.appendChild(dom);
  }

  set(pins: readonly Pin[]) {
    for (const o of this.items) o.element.remove();
    this.scene.clear();
    this.items = pins.map((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `pin pin-${p.kind}`;
      el.title = p.title;
      el.setAttribute('aria-label', p.title);
      if (p.thumb) {
        const img = document.createElement('img');
        img.src = p.thumb;
        img.alt = '';
        img.draggable = false;
        el.append(img);
      }
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onPick(p.id);
      });
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      const o = new CSS2DObject(el);
      o.position.set(p.x, 4.2, p.z);
      o.center.set(0.5, 1);
      this.scene.add(o);
      return o;
    });
  }

  setVisible(on: boolean) {
    this.on = on;
    this.renderer.domElement.classList.toggle('lm-off', !on);
  }

  setSize(w: number, h: number) {
    this.renderer.setSize(w, h);
  }

  render(camera: THREE.Camera, onFoot: boolean, collider: CollisionWorld) {
    if (!this.items.length || !this.on) return;
    camera.getWorldPosition(this.eye);
    // From the air the pins stand clear of the place names below them.
    this.renderer.domElement.toggleAttribute('data-air', !onFoot);
    for (const o of this.items) {
      const d = o.position.distanceTo(this.eye);
      o.visible = d < (onFoot ? RANGE.foot : RANGE.air);
      if (o.visible && onFoot && d > 12) o.visible = !collider.hidesLabel(this.eye, o.position);
    }
    this.renderer.render(this.scene, camera);
  }

  dispose() {
    this.scene.clear();
    this.renderer.domElement.remove();
  }
}
