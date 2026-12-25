import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { asset, unpacked } from './asset';

describe('files', () => {
  it('keep their plain address outside a release', () => {
    expect(asset('/tiles/phase0.json')).toBe('/tiles/phase0.json');
  });

  it('open the same whether the build squeezed them or not', async () => {
    const plain = new TextEncoder().encode('ITPP and the rest of the people');
    const read = async (b: Uint8Array<ArrayBuffer>) =>
      new Uint8Array(await unpacked(new Response(b)));
    expect(await read(plain)).toEqual(plain);
    expect(await read(new Uint8Array(gzipSync(plain)))).toEqual(plain);
  });
});
