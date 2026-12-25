import * as THREE from 'three';
import { airUniforms } from '../world/atmosphere';
import { NIGHT } from '../world/daylight';

/**
 * Evening in the hand-modelled buildings round the chowk: rooms light up behind their glass,
 * a few at a time and fewer towards midnight, as in the ordinary houses (facadeMaterial.ts),
 * and the shop boards are lit from behind. No extra draw calls; by day nothing changes.
 */

/** Where glass and lit boards sit in each picture sheet, as GLSL tests on `at`, its uv. */
const SHEETS = {
  /** chowk-rows.webp (chowkKit.ts) */
  rows: { glass: 'at.y < 0.25 && (at.x < 0.25 || at.x > 0.5)', board: 'at.y > 0.5' },
  /** street-row.webp (qfxStreetRow.ts) */
  street: {
    glass: 'at.y > 0.25 && at.y < 0.5 && (at.x < 0.25 || (at.x > 0.5 && at.x < 0.75))',
    board: 'at.y > 0.5 || (at.y < 0.25 && at.x < 0.5)',
  },
  /** plaza-details.webp (centralPlaza.ts): whole glass fronts, so every 2 m or so is a room of its own. */
  plaza: {
    glass: 'at.y < 0.5 && at.x < 0.5',
    board: '(at.y > 0.5 && at.x > 0.5) || (at.y > 0.75 && at.y < 0.877)',
  },
} as const;

/** `sheet`: the picture the material carries, or null for bare tinted glass. */
export function lightRooms<M extends THREE.MeshStandardMaterial>(
  material: M,
  sheet: keyof typeof SHEETS | null,
): M {
  const tiles = sheet && SHEETS[sheet];
  material.onBeforeCompile = (shader) => {
    airUniforms(shader.uniforms);
    shader.uniforms.uNight = NIGHT;
    // Both triangles of a pane end on the same corner, so "flat" gives one lamp per pane.
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nflat varying vec3 vPane;\nvarying vec3 vAt;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvPane = vAt = (modelMatrix * vec4(position, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        flat varying vec3 vPane;
        varying vec3 vAt;
        uniform float uNight;
        uniform float uHour;
        vec3 gCell = vec3(0.0);
        float paneHash(float k) {
          return fract(sin(dot(${sheet === 'plaza' ? 'gCell' : 'floor(vPane * 4.0)'} + k, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        ${
          tiles
            ? /* glsl */ `{
          // By day the painted glass is dark, with only a trace of its tint and of the room.
          vec2 at = vMapUv;
          if (${tiles.glass}) {
            float l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
            diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 0.3) * mix(0.22, 0.45, paneHash(13.0));
          }
        }`
            : ''
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        if (uNight > 0.01) {
          ${sheet === 'plaza' ? 'gCell = floor(vec3(dot(vAt.xz, vec2(0.38, 0.27)), vAt.y / 3.3, 0.0));' : ''}
          float late = uHour < 12.0 ? uHour + 24.0 : uHour;
          float share = late < 28.5 ? mix(0.62, 0.12, smoothstep(21.0, 24.5, late)) : 0.4;
          float on = step(paneHash(1.0), share) * uNight;
          vec3 lamp = mix(vec3(1.0, 0.66, 0.36), vec3(0.8, 0.88, 1.0), step(0.7, paneHash(5.0)));
          ${
            tiles
              ? /* glsl */ `
          vec2 at = vMapUv;
          bool glass = ${tiles.glass};
          // Brighter near the ceiling, with curtains drawn over part of some panes.
          float curtain = step(0.45, paneHash(9.0)) * step(fract(at.x * 4.0), 0.3 + 0.3 * paneHash(11.0));
          if (glass) totalEmissiveRadiance += lamp * on * mix(0.95 - 0.5 * fract(at.y * 4.0), 0.42, curtain);
          if (${tiles.board}) totalEmissiveRadiance += diffuseColor.rgb * uNight * 0.75 * step(paneHash(3.0), 0.7);`
              : 'totalEmissiveRadiance += lamp * on * 0.14 * paneHash(7.0);' // cladding as much as windows
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => `night-rooms-v4-${sheet}`;
  return material;
}
