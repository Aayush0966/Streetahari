/**
 * Photos visitors pin to places. They are kept in this browser (IndexedDB) and never sent
 * anywhere. Redrawing them on a canvas also drops what a camera hides in the file, such as
 * where and when it was taken.
 */
export interface PinnedPhoto {
  id: string;
  x: number;
  z: number;
  caption: string;
  picture: Blob;
  /** Small square for the pin, as a data URL. */
  thumb: string;
}

const LONGEST = 1600;
const THUMB = 112;

function open(): Promise<IDBDatabase> {
  return new Promise((done, fail) => {
    const req = indexedDB.open('itahari', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos', { keyPath: 'id' });
    req.onsuccess = () => done(req.result);
    req.onerror = () => fail(req.error as Error);
  });
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((done, fail) => {
      const req = act(db.transaction('photos', mode).objectStore('photos'));
      req.onsuccess = () => done(req.result);
      req.onerror = () => fail(req.error as Error);
    });
  } finally {
    db.close();
  }
}

/** Empty where the browser keeps nothing (private windows). */
export const listPhotos = () =>
  run<PinnedPhoto[]>('readonly', (s) => s.getAll()).catch(() => [] as PinnedPhoto[]);
export const keepPhoto = (p: PinnedPhoto) => run('readwrite', (s) => s.put(p));
export const dropPhoto = (id: string) => run('readwrite', (s) => s.delete(id));

/** Read, turn upright, shrink. Throws when the file is not a picture. */
export async function readPhoto(file: File): Promise<Pick<PinnedPhoto, 'picture' | 'thumb'>> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const draw = (w: number, h: number, sx: number, sy: number, sw: number, sh: number) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    c.getContext('2d')!.drawImage(image, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c;
  };
  const { width: w, height: h } = image;
  const k = Math.min(1, LONGEST / Math.max(w, h));
  const big = draw(w * k, h * k, 0, 0, w, h);
  const side = Math.min(w, h);
  const small = draw(THUMB, THUMB, (w - side) / 2, (h - side) / 2, side, side);
  image.close();
  const picture = await new Promise<Blob | null>((done) => big.toBlob(done, 'image/jpeg', 0.86));
  if (!picture) throw new Error('no picture');
  return { picture, thumb: small.toDataURL('image/jpeg', 0.8) };
}
