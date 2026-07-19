import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Owns the Three.js renderer, scene and camera. React only mounts and unmounts it.
 * Placeholder scene for now: flat Terai ground and a marker at Itahari Chowk (0,0).
 */
export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly resizeObserver: ResizeObserver;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 5000);
    this.camera.position.set(220, 180, 220);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;

    this.buildPlaceholderScene();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    this.renderer.setAnimationLoop(() => {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    });
  }

  private buildPlaceholderScene() {
    const sky = new THREE.Color('#F3D9A4'); // golden-hour haze
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 600, 2500);

    this.scene.add(new THREE.HemisphereLight('#FFF4DC', '#5B6B3A', 1.2));
    const sun = new THREE.DirectionalLight('#FFD9A0', 2);
    sun.position.set(-300, 200, 100);
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(5000, 5000),
      new THREE.MeshLambertMaterial({ color: '#7E8F4E' }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // Rough crossroads stand-in: Mahendra Highway (E–W) and Koshi Highway (N–S).
    const road = new THREE.MeshLambertMaterial({ color: '#3B3B3B' });
    const ew = new THREE.Mesh(new THREE.PlaneGeometry(2000, 14), road);
    const ns = new THREE.Mesh(new THREE.PlaneGeometry(14, 2000), road);
    for (const m of [ew, ns]) {
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.05;
      this.scene.add(m);
    }

    const marker = new THREE.Mesh(
      new THREE.BoxGeometry(10, 12, 10),
      new THREE.MeshLambertMaterial({ color: '#E8B23A' }),
    );
    marker.position.set(20, 6, -20);
    this.scene.add(marker);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m) => m.dispose());
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
