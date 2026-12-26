import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shadowsFrom, softenShadowEdge } from './shadowEdge';

describe('the square the shadows are drawn in', () => {
  it('has no edge: every kind of sun shadow fades out before it', () => {
    softenShadowEdge();
    softenShadowEdge(); // a second city on the page changes nothing more
    const [sun] = THREE.ShaderChunk.shadowmap_pars_fragment.split('getPointShadow');
    expect(sun).not.toContain('return mix( 1.0, shadow, shadowIntensity );');
    expect(sun!.match(/vec2 shadowRim/g)!.length).toBe(sun!.match(/float getShadow\(/g)!.length);
  });

  it('is not drawn at all from high up', () => {
    expect(shadowsFrom(320)).toBe(1);
    expect(shadowsFrom(1000)).toBeLessThan(1);
    expect(shadowsFrom(3000)).toBe(0);
  });
});
