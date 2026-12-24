// Makes the exported sets small: node art/pack.mjs room street …
// Needs @gltf-transform/core, /extensions, /functions and sharp.
import { createRequire } from 'node:module';
import { rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.PACK_MODULES ?? import.meta.url);
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dedup, prune, quantize, textureCompress, weld } = require('@gltf-transform/functions');
const sharp = require('sharp');

const dir = fileURLToPath(new URL('../models/', import.meta.url));
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const name of process.argv.slice(2)) {
  const doc = await io.read(`${dir}${name}.raw.glb`);
  await doc.transform(
    dedup(),
    prune({ keepAttributes: true, keepLeaves: true }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 84, resize: [1024, 1024] }),
    weld(),
    quantize({
      quantizePosition: 14,
      quantizeNormal: 8,
      quantizeTexcoord: 15,
      // the street is half a kilometre of one mesh: rounding would shift things by centimetres
      pattern: name === 'street' ? /^(NORMAL|TEXCOORD)/ : /.*/,
    }),
  );
  for (const t of doc.getRoot().listTextures())
    console.log(
      ' ',
      t.getName(),
      t.getSize()?.join('x'),
      Math.round(t.getImage().length / 1024),
      'KB',
    );
  await io.write(`${dir}${name}.glb`, doc);
  rmSync(`${dir}${name}.raw.glb`);
  console.log(name, Math.round(statSync(`${dir}${name}.glb`).size / 1024), 'KB');
}
