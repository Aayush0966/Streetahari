import * as THREE from 'three';

/** How much of the shadow map, from its rim inwards, the shadows need to come up to full. */
const RIM = 0.12;
/** Metres from the eye to what it looks at: from FULL on they fade, by GONE there are none. */
const [FULL, GONE] = [650, 1500];

/**
 * The sun's shadows are drawn in one square round the visitor. Without this the square itself
 * shows from the air: a dark town with a bright rim.
 */
export function softenShadowEdge() {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes('shadowRim')) return;
  const [sun, ...rest] = chunk.split('getPointShadow');
  const soft = sun!.replaceAll(
    'return mix( 1.0, shadow, shadowIntensity );',
    /* glsl */ `vec2 shadowRim = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
      return mix( 1.0, shadow, shadowIntensity * smoothstep( 0.0, ${RIM.toFixed(2)}, min( shadowRim.x, shadowRim.y ) ) );`,
  );
  THREE.ShaderChunk.shadowmap_pars_fragment = [soft, ...rest].join('getPointShadow');
}

/** How strong shadows are from so far away. */
export const shadowsFrom = (distance: number) =>
  1 - THREE.MathUtils.smoothstep(distance, FULL, GONE);
