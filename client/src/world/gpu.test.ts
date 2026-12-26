import { expect, it } from 'vitest';
import { gpuOf } from './gpu';

it.each([
  [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3050 Laptop GPU (0x000025A2) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    { name: 'NVIDIA GeForce RTX 3050 Laptop GPU', kind: 'card' },
  ],
  [
    'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    { name: 'Intel UHD Graphics 620', kind: 'built-in' },
  ],
  [
    'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    { name: 'AMD Radeon Graphics', kind: 'built-in' },
  ],
  [
    'ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics (0x000056A1) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    { name: 'Intel Arc A750 Graphics', kind: 'card' },
  ],
  [
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
    { name: 'Apple M1', kind: 'card' },
  ],
  ['Radeon R9 200 Series, or similar', { name: 'Radeon R9 200 Series', kind: 'card' }],
  [
    'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    { name: 'Microsoft Basic Render Driver', kind: 'software' },
  ],
  ['WebKit WebGL', null],
  [null, null],
])('tells what %s is', (renderer, gpu) => expect(gpuOf(renderer)).toEqual(gpu));
