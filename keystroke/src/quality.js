// Keeps things smooth. It looks at the device, times the real picture on it, picks how much to draw,
// and then keeps watching: if frames start to slip it gives up sharpness first and effects second.
import { clamp } from './util.js';

const KEY = 'keystroke-settings';

export const LEVELS = ['low', 'medium', 'high', 'ultra'];
/**
 * dpr: most device pixels per CSS pixel; msaa: edge samples; ao: contact shadow samples;
 * dof: lens blur samples; blur: speed blur samples; air: light beams in the room; dust: motes.
 */
const PRESET = {
  low: { dpr: 1, msaa: 0, ao: 0, dof: 0, blur: 5, air: false, dust: 0.35, shadow: 1024 },
  medium: { dpr: 1.25, msaa: 2, ao: 8, dof: 18, blur: 8, air: false, dust: 0.7, shadow: 1024 },
  high: { dpr: 1.6, msaa: 4, ao: 14, dof: 36, blur: 12, air: true, dust: 1, shadow: 2048 },
  ultra: { dpr: 2, msaa: 4, ao: 20, dof: 60, blur: 16, air: true, dust: 1, shadow: 2048 },
};
const DEFAULTS = {
  level: 'auto',
  sharp: 1,
  dof: true,
  glow: true,
  air: true,
  motion: 1, // camera shake and speed
  time: 'auto', // auto, day, night
  city: '',
  fps: false,
};

/** What this device says about itself. Nothing here leaves the page. */
export function readDevice(gl) {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const raw = String(
    (info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '',
  );
  // "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)" and friends
  const inner = raw.match(/^ANGLE \((.*)\)$/)?.[1] ?? raw;
  const parts = inner.split(', ');
  const name = (parts.length > 1 ? parts[1] : parts[0])
    .replace(/^ANGLE \w+ Renderer: /, '')
    .replace(/ \(0x[0-9a-f]+\)/i, '')
    .replace(/ (Direct3D|vs_|OpenGL|Vulkan).*$/, '')
    .trim();
  const software = /swiftshader|llvmpipe|software|basic render/i.test(raw);
  return {
    gpu: software ? 'No graphics card (software drawing)' : name || 'Not reported',
    software,
    phone: matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820,
    cores: navigator.hardwareConcurrency || 0,
    memory: navigator.deviceMemory || 0,
    screen: [
      Math.round(screen.width * devicePixelRatio),
      Math.round(screen.height * devicePixelRatio),
    ],
    hz: 60,
  };
}

/** How often this screen redraws: the median gap between frames. */
export async function readRefresh() {
  const gaps = [];
  let last = 0;
  await new Promise((done) => {
    const timeout = setTimeout(done, 700);
    const tick = (t) => {
      if (last) gaps.push(t - last);
      last = t;
      if (gaps.length < 24) return requestAnimationFrame(tick);
      clearTimeout(timeout);
      done();
    };
    requestAnimationFrame(tick);
  });
  if (gaps.length < 6) return 60;
  gaps.sort((a, b) => a - b);
  const hz = 1000 / gaps[Math.floor(gaps.length * 0.3)];
  return [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240].reduce((a, b) =>
    Math.abs(b - hz) < Math.abs(a - hz) ? b : a,
  );
}

export function createQuality({ device, apply }) {
  const set = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    for (const k in DEFAULTS) if (typeof saved[k] === typeof DEFAULTS[k]) set[k] = saved[k];
  } catch {
    /* no storage: the choices last for this visit */
  }
  let auto = 'medium'; // what the test chose
  let scale = 1; // sharpness given up to stay smooth
  let measured = 0;
  const level = () => (set.level === 'auto' ? auto : set.level);
  const now = () => {
    const p = PRESET[level()];
    return {
      ...p,
      level: level(),
      dpr: Math.min(devicePixelRatio || 1, p.dpr) * set.sharp * scale,
      dof: set.dof ? p.dof : 0,
      air: p.air && set.air,
      glow: set.glow,
      motion: set.motion,
    };
  };
  const push = () => apply(now());

  // ---------- the watch ----------
  let frames = [];
  let good = 0;
  let pause = 0;
  let fps = 0;
  /** Call once per frame. `calm` is true when a small hitch would not be noticed. */
  function watch(dt, calm) {
    if (dt > 0.4) return void (frames = []); // the tab was away
    frames.push(dt);
    pause -= dt;
    if (frames.length < 50) return;
    const sorted = [...frames].sort((a, b) => a - b);
    const typical = sorted[25];
    const bad = sorted[44];
    frames = [];
    fps = Math.round(1 / typical);
    if (set.level !== 'auto' || pause > 0) return;
    const budget = 1 / Math.min(device.hz, 60);
    if (typical > budget * 1.22 || bad > budget * 2.1) {
      good = 0;
      if (!calm && typical < budget * 1.8) return; // wait for a still moment
      if (scale > 0.72) scale = Math.max(0.7, scale * clamp((budget / typical) ** 0.5, 0.7, 0.92));
      else if (LEVELS.indexOf(auto) > 0) {
        auto = LEVELS[LEVELS.indexOf(auto) - 1];
        scale = 0.9;
      } else if (scale > 0.5) scale = Math.max(0.5, scale * 0.85);
      else return;
      pause = 1.5;
      push();
    } else if (typical < budget * 1.08 && scale < 1) {
      // steady for a long while: try to give some sharpness back, once
      if (++good > 14 && calm) {
        good = -60;
        scale = Math.min(1, scale * 1.12);
        pause = 3;
        push();
      }
    }
  }

  return {
    set,
    now,
    push,
    watch,
    get auto() {
      return auto;
    },
    get fps() {
      return fps;
    },
    get scale() {
      return scale;
    },
    get measured() {
      return measured;
    },
    change(changes) {
      Object.assign(set, changes);
      if ('level' in changes) scale = 1;
      try {
        localStorage.setItem(KEY, JSON.stringify(set));
      } catch {
        /* fine */
      }
      push();
    },
    /** `time(level)` draws the page at a level and says how many milliseconds a frame took. */
    async test(time) {
      if (device.software) {
        auto = 'low';
        scale = 0.6;
        return push();
      }
      const budget = 1000 / Math.min(device.hz, 75);
      measured = await time('high');
      // a phone gets hot: leave it more room
      const room = device.phone ? 0.5 : 0.72;
      if (measured < budget * 0.3 && !device.phone) auto = 'ultra';
      else if (measured < budget * room) auto = 'high';
      else if (measured < budget * 1.7) auto = 'medium';
      else auto = 'low';
      push();
    },
    preset: (l) => PRESET[l],
  };
}
