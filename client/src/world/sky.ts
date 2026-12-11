import * as THREE from 'three';
import type { Daylight } from './daylight';

/**
 * Sky dome: blue overhead fading to the pale haze that sits on the Terai horizon most
 * days (owner's photos). The scene fog uses the horizon colour so far buildings melt
 * into the haze instead of ending at a hard line. The colours, sun, moon (with its real
 * phase) and stars follow the clock: see daylight.ts.
 */
export const HORIZON = new THREE.Color('#DCD3BF'); // dusty, warm Terai haze

export function buildSky(
  sunDir: THREE.Vector3,
  radius = 5000,
  windTime = { value: 0 },
): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#5E90C6') },
      mid: { value: new THREE.Color('#A6BFD3') },
      horizon: { value: HORIZON.clone() },
      sunDir: { value: sunDir.clone().normalize() },
      moonDir: { value: new THREE.Vector3(0, -1, 0) },
      night: { value: 0 },
      windTime,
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
      uniform vec3 moonDir;
      uniform float night;
      uniform float windTime;
      varying vec3 vDir;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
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
        float day = 1.0 - night;
        // Glow round the sun, warm when it is low; the disc itself above the horizon.
        float sd = max(dot(d, sunDir), 0.0);
        float low = 1.0 - smoothstep(0.0, 0.5, sunDir.y);
        float up = smoothstep(-0.12, 0.02, sunDir.y);
        c += mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.62, 0.32), low) * (pow(sd, 6.0) * (0.15 + 0.3 * low) + pow(sd, 120.0) * 1.2) * up;
        c += vec3(1.0, 0.93, 0.8) * smoothstep(0.99985, 0.99993, sd) * 6.0 * up;
        // Stars, thickest overhead, faint in the horizon haze.
        if (night > 0.01 && d.y > 0.0) {
          vec3 cell = floor(d * 420.0);
          float s = h3(cell);
          float star = step(0.9965, s) * (0.4 + 0.6 * h3(cell + 7.0));
          c += vec3(0.85, 0.9, 1.0) * star * night * smoothstep(0.02, 0.35, d.y) * 1.4;
        }
        // Moon: a disc lit from the sun's side, so its phase is the real one tonight.
        float md = dot(d, moonDir);
        float R = 0.022;
        if (md > cos(R * 1.6) && moonDir.y > -0.05) {
          vec3 t1 = normalize(cross(moonDir, vec3(0.0, 1.0, 0.0)));
          vec3 t2 = cross(t1, moonDir);
          vec2 q = vec2(dot(d, t1), dot(d, t2)) / R;
          float r2 = dot(q, q);
          if (r2 < 1.0) {
            vec3 N = q.x * t1 + q.y * t2 - sqrt(1.0 - r2) * moonDir;
            float lit = smoothstep(-0.05, 0.12, dot(N, sunDir));
            float mare = 0.82 + 0.18 * fbm(q * 3.0 + 4.0);
            vec3 moon = vec3(1.0, 0.97, 0.9) * mare * (0.05 + 1.25 * lit);
            float edge = smoothstep(1.0, 0.9, r2);
            c = mix(c, moon + c * 0.25 * (1.0 - lit), edge * mix(0.35, 1.0, night));
          }
          c += vec3(0.55, 0.62, 0.8) * pow(max(md, 0.0), 900.0) * 0.25 * night;
        }
        // Scattered fair-weather clouds on a flat layer, thinning into the horizon haze;
        // sunlit by day, rimmed orange at dusk, dim grey-blue under the moon.
        if (d.y > 0.02) {
          vec2 uv = d.xz / d.y * 0.6 + vec2(0.007, -0.002) * windTime;
          float cl = smoothstep(0.52, 0.78, fbm(uv + 3.7));
          vec3 lit = mix(vec3(0.95, 0.9, 0.84), vec3(1.0, 0.62, 0.42), low * up);
          vec3 cloud = mix(lit, vec3(1.0, 0.86, 0.68), pow(sd, 3.0)) * mix(0.18, 1.0, day);
          cloud *= 0.82 + 0.18 * fbm(uv * 2.0 + 9.0);
          c = mix(c, cloud, cl * smoothstep(0.02, 0.2, d.y) * mix(0.55, 0.85, day));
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

/** Push one instant's colours, sun, moon and stars into the sky shader. */
export function setSkyTime(sky: THREE.Mesh, light: Daylight) {
  const u = (sky.material as THREE.ShaderMaterial).uniforms;
  u.top!.value.copy(light.skyTop);
  u.mid!.value.copy(light.skyMid);
  u.horizon!.value.copy(light.horizon);
  u.sunDir!.value.copy(light.sunDir);
  u.moonDir!.value.copy(light.moonDir);
  u.night!.value = light.night;
}
