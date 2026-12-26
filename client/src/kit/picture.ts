import * as THREE from 'three';
import { asset } from './asset';

/**
 * Pictures unpacked off the main thread. An <img> is unpacked at the moment it goes to the
 * graphics card, which stops everything for tens of milliseconds.
 */
export async function fillPicture(texture: THREE.Texture, path: string) {
  const res = await fetch(asset(path));
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  texture.image = await createImageBitmap(await res.blob(), {
    // Turned here: a bitmap cannot be turned on its way to the card.
    imageOrientation: texture.flipY ? 'flipY' : 'none',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  texture.flipY = false;
  texture.needsUpdate = true;
}

export async function loadPicture(path: string) {
  const texture = new THREE.Texture();
  await fillPicture(texture, path);
  return texture;
}
