import * as THREE from 'three';

/**
 * Sky dome: blue overhead fading to the pale haze that sits on the Terai horizon most
 * days (owner's photos). The scene fog uses the horizon colour so far buildings melt
 * into the haze instead of ending at a hard line.
 */
export const HORIZON = new THREE.Color('#DCD3BF'); // dusty, warm Terai haze

export function buildSky(sunDir: THREE.Vector3, radius = 5000): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#5E90C6') },
      mid: { value: new THREE.Color('#A6BFD3') },
      horizon: { value: HORIZON },
      sunDir: { value: sunDir.clone().normalize() },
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
      uniform vec3 sunDir;
      varying vec3 vDir;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * n(p); p *= 2.07; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, y));
        c = mix(c, top, smoothstep(0.18, 0.75, y));
        // Warm glow towards the low western sun.
        float sd = max(dot(d, sunDir), 0.0);
        c += vec3(1.0, 0.72, 0.42) * (pow(sd, 6.0) * 0.35 + pow(sd, 120.0) * 1.5);
        // Scattered fair-weather clouds on a flat layer, thinning into the horizon haze.
        if (d.y > 0.02) {
          vec2 uv = d.xz / d.y * 0.6;
          float cl = smoothstep(0.52, 0.78, fbm(uv + 3.7));
          vec3 cloud = mix(vec3(0.95, 0.9, 0.84), vec3(1.0, 0.86, 0.68), pow(sd, 3.0));
          cloud *= 0.82 + 0.18 * fbm(uv * 2.0 + 9.0);
          c = mix(c, cloud, cl * smoothstep(0.02, 0.2, d.y) * 0.85);
        }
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
