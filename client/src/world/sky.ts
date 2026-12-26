import * as THREE from 'three';
import { AIR } from './atmosphere';
import type { Daylight } from './daylight';
import { NOISE_GLSL, noiseUniform } from './noise';

/**
 * Sky dome: blue overhead fading to the pale haze that sits on the Terai horizon most
 * days (owner's photos). The scene fog uses the horizon colour so far buildings melt
 * into the haze instead of ending at a hard line. The colours, sun, moon (with its real
 * phase) and stars follow the clock: see daylight.ts.
 */
export const HORIZON = new THREE.Color('#DCD3BF'); // dusty, warm Terai haze

/** 0 clear … 1 the sky is gone in fog. */
export const SKY_MIST = { value: 0 };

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
      rain: AIR.rain,
      mist: SKY_MIST,
      uNoise: noiseUniform(),
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // behind everything
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top;
      uniform vec3 mid;
      uniform vec3 horizon;
      uniform vec3 sunDir;
      uniform vec3 moonDir;
      uniform float night;
      uniform float windTime;
      uniform float rain;
      uniform float mist;
      varying vec3 vDir;
      ${NOISE_GLSL}
      float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * gNoise(p); p *= 2.07; a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, y));
        c = mix(c, top, smoothstep(0.18, 0.75, y));
        float day = 1.0 - night;
        // At twilight the thin, warm band above the plain gives way to cooler sky.
        // Keep that band wider to the west at sunset (east at sunrise).
        float twilight = (1.0 - smoothstep(0.09, 0.21, abs(sunDir.y))) * (1.0 - rain);
        float sd = max(dot(d, sunDir), 0.0);
        float blue = smoothstep(0.035, 0.27 + 0.14 * sd, y);
        c = mix(c, top, twilight * blue * 0.88);
        // Glow round the sun, warm when it is low; the disc itself above the horizon.
        float low = 1.0 - smoothstep(0.0, 0.5, sunDir.y);
        float up = smoothstep(-0.12, 0.02, sunDir.y);
        c += mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.62, 0.32), low) * (pow(sd, 6.0) * (0.15 + 0.3 * low) + pow(sd, 120.0) * 1.2) * up;
        c += vec3(1.0, 0.93, 0.8) * smoothstep(0.99985, 0.99993, sd) * 6.0 * up;
        // Stars, thickest overhead, faint in the horizon haze.
        if (night > 0.01 && d.y > 0.0) {
          vec3 cell = floor(d * 420.0);
          float s = h3(cell);
          float star = step(0.9965, s) * (0.4 + 0.6 * h3(cell + 7.0));
          c += vec3(0.85, 0.9, 1.0) * star * night * night * (1.0 - rain) * smoothstep(0.02, 0.35, d.y) * 1.4;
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
        // Fair-weather cumulus on a flat layer, lit from the sun's side with shaded bases,
        // over a high thin veil; both thin into the horizon haze. Rain closes the sky.
        if (d.y > 0.015) {
          vec2 uv = d.xz / (d.y + 0.05) * 0.62 + vec2(0.007, -0.002) * windTime;
          vec2 warp = vec2(fbm(uv * 1.3 + 1.7), fbm(uv * 1.3 + 8.3)) - 0.5;
          float body = fbm(uv + warp * 0.55 + 3.7);
          float open = mix(0.53, 0.26, rain);
          float cl = smoothstep(open, open + 0.2, body);
          vec2 sun2 = normalize(sunDir.xz + 1e-4) * (0.05 + 0.12 * (1.0 - clamp(sunDir.y, 0.0, 1.0)));
          float shade = clamp((fbm(uv + warp * 0.55 + 3.7 + sun2) - body) * 5.0 + 0.45, 0.0, 1.0);
          vec3 bright = mix(vec3(1.0, 0.97, 0.92), vec3(1.0, 0.66, 0.42), low * up);
          vec3 dark = mix(vec3(0.62, 0.67, 0.74), vec3(0.55, 0.38, 0.42), low * up);
          // Once the sun is down only the sky itself lights them.
          float after = 1.0 - smoothstep(-0.11, 0.03, sunDir.y);
          bright = mix(bright, horizon * 1.04, after);
          dark = mix(dark, mix(mid, top, 0.4) * 0.72, after);
          vec3 cloud = mix(bright, dark, shade * 0.75);
          cloud += vec3(1.0, 0.8, 0.55) * pow(sd, 8.0) * (1.0 - cl * 0.7) * 0.5 * up;
          cloud = mix(cloud, mix(horizon, vec3(0.36, 0.39, 0.43), 0.45 + 0.3 * shade), rain);
          cloud *= mix(0.12, 1.0, day);
          float thin = smoothstep(0.015, 0.22, d.y);
          float veil = smoothstep(0.45, 0.85, fbm(uv * vec2(0.35, 1.1) + 20.0)) * 0.3 * (1.0 - rain);
          c = mix(c, mix(bright, horizon, 0.3) * mix(0.1, 1.0, day), veil * thin * day);
          c = mix(c, cloud, cl * thin * mix(0.6, 0.92, day));
        }
        c = mix(c, horizon, mist);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material);
  mesh.name = 'sky';
  mesh.renderOrder = 6; // after all that is solid: only where it shows is it worked out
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
