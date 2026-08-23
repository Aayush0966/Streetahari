import * as THREE from 'three';

/**
 * Sky dome: blue overhead fading to the pale haze that sits on the Terai horizon most
 * days (owner's photos). The scene fog uses the horizon colour so far buildings melt
 * into the haze instead of ending at a hard line.
 */
export const HORIZON = new THREE.Color('#DDD8CA');

export function buildSky(radius = 5000): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#6F9CCB') },
      mid: { value: new THREE.Color('#A9C4DC') },
      horizon: { value: HORIZON },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 mid;
      uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float y = max(vDir.y, 0.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, y));
        c = mix(c, top, smoothstep(0.18, 0.75, y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  mesh.name = 'sky';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}
