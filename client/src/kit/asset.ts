import versions from 'virtual:versions';

/**
 * The address of a file in public/, with a hash of what it holds, so that browsers may keep it
 * for good and still get a new one the day it changes (see cachePlugin.ts).
 */
export function asset(path: string) {
  const v = versions[path];
  return v ? `${path}?v=${v}` : path;
}

/** The bytes of a file which the build may have squeezed with gzip. */
export async function unpacked(res: Response): Promise<ArrayBuffer> {
  const bytes = await res.arrayBuffer();
  const [a, b] = new Uint8Array(bytes, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return bytes;
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(plain).arrayBuffer();
}
