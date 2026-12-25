import * as THREE from 'three';
import { asset } from './asset';

/**
 * A picture with see-through parts that several materials share. `load` before the first
 * shadows are drawn, or the leaves would throw none.
 */
export class LazyPicture {
  readonly texture = new THREE.Texture();
  private ready: Promise<void> | null = null;

  constructor(private readonly path: string) {
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
  }

  /** Without the picture the leaves stay away; the city opens all the same. */
  load(): Promise<void> {
    return (this.ready ??= new THREE.ImageLoader()
      .loadAsync(asset(this.path))
      .then((image) => {
        this.texture.image = image;
        this.texture.needsUpdate = true;
      })
      .catch((e: unknown) => console.warn(`${this.path} did not arrive`, e)));
  }
}
