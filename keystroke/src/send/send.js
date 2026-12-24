// The second journey: out of the desk and across the world, following one message.
import { THREE, clamp, lerp, smooth } from '../util.js';
import { track } from '../shot.js';
import { route, ease } from './kit.js';
import { createSeal } from './seal.js';
import { kilometres, timeIn } from './cities.js';

const HOLD = [0, 0.95, 1.9, 3, 4, 5, 6, 7, 8];
const NAMES = 'Desk|Seal|Wi-Fi|Fibre|Street|Data centre|Sea bed|Planet|Phone'.split('|');
const REPLIES = [
  'Got it! That was quick.',
  'Hello from {city}!',
  'It’s {time} here. Still awake!',
  'Ha! Send me another one.',
];

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export function createSend({ renderer, pmrem, room, scene, origin }) {
  const M = room.info;
  const seal = createSeal();
  room.world.add(seal.group);
  const sets = {}; // the places outside the room, built when they are first needed
  let loading = null;
  let city = null;
  let message = '';
  let bytes = new Uint8Array();
  let bits = [];
  let km = 0;
  let ms = 0;
  const history = [];
  let arrived = false;

  const fail = (name) => (e) => {
    loading = null;
    throw new Error(`${name}: ${e.message}`, { cause: e });
  };
  /** Fetches the places in the background, one after the other. */
  function warm() {
    loading ??= (async () => {
      const kit = { renderer, pmrem, scene, origin };
      const add = async (at, name, make) => {
        const s = await make().catch(fail(name));
        s.group.visible = false;
        scene.add(s.group);
        sets[at] = s;
        // hand the shaders and pictures to the graphics card early, a little at a time
        s.group.traverse((o) => {
          for (const m of [o.material].flat())
            for (const k of ['map', 'normalMap', 'roughnessMap'])
              if (m?.[k]?.image) renderer.initTexture(m[k]);
        });
        s.group.visible = true;
        const cam = new THREE.PerspectiveCamera();
        await renderer.compileAsync(s.group, cam, scene).catch(() => {});
        s.group.visible = false;
        await new Promise((r) => setTimeout(r, 30));
      };
      const load = (file, name) => async () => (await import(`./${file}.js`))[name](kit);
      await add(3, 'fibre', load('fibre', 'createFibre'));
      await add(4, 'street', load('street', 'createStreet'));
      await add(5, 'servers', load('servers', 'createServers'));
      await add(6, 'sea', load('sea', 'createSea'));
      await add(7, 'planet', load('planet', 'createPlanet'));
      await add(8, 'phone', load('phone', 'createPhone'));
    })();
    loading.catch(() => {});
    return loading;
  }

  /** Seals the words for real: AES-GCM with a key that is thrown away afterwards. */
  async function lock(text) {
    const plain = new TextEncoder().encode(text);
    if (!globalThis.crypto?.subtle)
      return crypto.getRandomValues(new Uint8Array(plain.length + 28));
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
    ]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const out = new Uint8Array(iv.length + body.length);
    out.set(body);
    out.set(iv, body.length);
    return out;
  }

  const stops = NAMES.map((name, i) => ({
    name,
    hold: HOLD[i],
    size: '',
    leave: i === 8 ? 1 : 0.26,
  }));
  function measure() {
    km = kilometres(origin, city);
    ms = km / 200; // light in glass covers 200 km in a thousandth of a second
    const when = [0, 0.3, 3, 4, 4.2, 9, 9 + ms * 0.8, 9 + ms * 1.1, 9 + ms * 1.5 + 25];
    stops.forEach((s, i) => {
      const w = when[i];
      s.size = i
        ? `${w < 10 ? w.toFixed(1) : Math.round(w)} thousandths of a second`
        : 'Before you press Send';
    });
  }
  const far = () => Math.round(km / 100) * 100;
  const SCRIPT = [
    () => ['', ''],
    () => [
      'First, it’s locked',
      `Your ${count([...message].length, 'letter')} ${[...message].length === 1 ? 'becomes' : 'become'} ${bytes.length} numbers. Most messaging apps do this, and only the other phone can turn them back into words. This is your own message, really encrypted, just now.`,
    ],
    () => [
      'Then it’s shouted across the room',
      'Wi-Fi is radio: waves about as long as your hand, brightening and dimming a few billion times a second. They pass through the walls, and through you. The router on the shelf is listening.',
      'Tap anywhere to send another wave.',
    ],
    () => [
      'Now it’s light',
      `The router’s box turns it into flashes in a thread of glass as thin as a hair. A flash is a 1 and a gap is a 0. These are the first ${Math.min(48, bits.length)} of your ${bits.length}.`,
      'Tap to send a flash of your own.',
    ],
    () => [
      'Under the street',
      'The thread runs from the green cabinet, below the pavement, to the building at the end where every line in the neighbourhood meets.',
    ],
    () => [
      'It waits in a room like this',
      `A computer in a data centre looks up where ${city.name} is and keeps your message until that phone is ready. It can see who it’s for. It can’t read it.`,
      'Tap a rack to wake it up.',
    ],
    () => [
      'Then across the sea bed',
      'Nearly everything sent between continents goes through cables like this one, about as thick as a garden hose and up to several kilometres down. Not satellites.',
      'Tap to send light down the cable.',
    ],
    () => [
      `${far().toLocaleString()} km to ${city.name}`,
      `Light needs at least ${Math.round(ms)} thousandths of a second to get there through glass. A blink takes about a hundred and fifty.`,
      'Drag to turn the world.',
    ],
    () => [
      `Delivered in ${city.name}`,
      `A mast sends it the last stretch by radio, and the phone turns the numbers back into your words. All of that takes well under a second. It’s ${timeIn(city)} there now.`,
    ],
  ];

  // ---------- the part inside the room ----------
  const top = new THREE.Vector3(0, 0.2, 0.565); // above the monitor, where the aerial is
  const box = new THREE.Vector3(...M.router);
  const eyeR = route([
    [0.3, 0.05, -0.42, 0.37],
    [0.95, 0.085, -0.27, 0.345],
    [1.25, -0.12, -0.42, 0.42],
    [1.6, -0.75, -1.75, 0.78],
    [1.9, -0.62, -1.6, 0.74],
    [2.2, 0.62, -0.3, 0.64],
    [2.38, box.x + 0.02, box.y - 0.3, box.z + 0.05],
    [2.5, box.x + 0.018, box.y - 0.09, box.z + 0.018],
  ]);
  const lookR = route([
    [0.3, 0.0, 0.05, 0.31],
    [0.95, 0.035, 0.03, 0.315],
    [1.25, 0, 0.2, 0.5],
    [1.6, 0.3, 0.6, 0.42],
    [1.9, 0.32, 0.6, 0.42],
    [2.2, box.x, box.y, box.z + 0.05],
    [2.38, box.x, box.y, box.z + 0.02],
    [2.5, box.x + 0.018, box.y, box.z + 0.017],
  ]);
  const packet = route([
    [0, 0.0, 0.0, 0.31],
    [0.95, 0.0, -0.02, 0.318],
    [1.12, 0.0, 0.03, 0.36],
    [1.34, top.x, top.y, top.z + 0.02],
  ]);
  const cover = [2.5, 3.5, 4.5, 5.5, 6.5, 7.5]; // where one place gives way to the next
  const shade = [
    [1, 1, 1],
    [0.8, 0.95, 1],
    [0.85, 0.95, 1],
    [0.1, 0.5, 0.6],
    [0.55, 0.8, 1],
    [1, 0.9, 0.75],
  ];
  const e3 = new THREE.Vector3();
  const l3 = new THREE.Vector3();
  const at3 = new THREE.Vector3();
  const off = new THREE.Vector3();
  const pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  const mLook = new THREE.Matrix4();
  const wave = { at: -9, from: new THREE.Vector3() };
  let clock = 0;
  let now = 0;

  const self = {
    stops,
    start: 0,
    end: 8.22,
    chord: (a) => [0, 6, 1, 2, 3, 4, 5, 7, 8][clamp(Math.round(a), 0, 8)],
    breaks: [
      [1.34, 2, 0.6, 0.25, '#9fe9ff'],
      [2.5, 1, 0.9, 0.5, '#d8f6ff'],
      [3.5, 3, 0.8, 0.4, '#bfe6ff'],
      [4.5, 4, 0.8, 0.4, '#cfeaff'],
      [5.5, 5, 1, 0.3, '#6fd0e0'],
      [6.5, 6, 0.9, 0.35, '#bcd9ff'],
      [7.5, 7, 0.8, 0.4, '#ffe0b8'],
    ],
    strike: () => {},
    onRing: () => {},
    done: false,
    /** Linger where there is something to read, hurry through the joins. */
    pace(a) {
      let d = 1;
      for (const h of HOLD) if (h) d = Math.min(d, Math.abs(a - h));
      if (a > 7.9) return 0.03;
      return lerp(0.036, 0.42, smooth(0.06, 0.36, d)) * (a < 0.8 ? 0.72 : 1);
    },
    script: (i) => SCRIPT[i](),
    setCity(c) {
      city = c;
      measure();
      sets[7]?.setRoute(origin, city);
    },
    warm,
    async prepare(text) {
      message = text;
      const ready = warm();
      bytes = await lock(text);
      bits = [...bytes].flatMap((b) => Array.from({ length: 8 }, (_, i) => (b >> (7 - i)) & 1));
      seal.set(room.slots(), bytes, room.glass);
      self.done = false;
      arrived = false;
      await ready;
      sets[3].setBits(bits);
      sets[7].setRoute(origin, city);
      sets[8].setMessage(message, city, timeIn(city));
    },
    thread: () => history,
    landed() {
      room.setSealed(false);
      room.rig.wave.value.y = 0;
      seal.group.visible = false;
      for (const k in sets) sets[k].group.visible = false;
      if (!arrived) return;
      self.done = true;
      const words = REPLIES[Math.floor(history.length / 2) % REPLIES.length]
        .replace('{city}', city.name)
        .replace('{time}', timeIn(city));
      history.push(
        { text: message, mine: true, note: 'Delivered' },
        { text: words, mine: false, note: '' },
      );
    },
    inRoom: (a) => a < 2.5,
    darkInk: () => false,
    grab(ray) {
      if (now < 2.5) {
        if (now < 1.4) return false;
        wave.at = clock;
        return true;
      }
      return sets[Math.round(now)]?.grab?.(ray) ?? false;
    },
    hover(ray) {
      sets[Math.round(now)]?.hover?.(ray);
    },

    frame(o) {
      const { at, dt, t, camera, post: p, orbit, calm } = o;
      clock = t;
      now = at;
      if (at > 7.85) arrived = true;
      const rings = i8() && sets[8].ringing;
      if (rings && !rang) self.onRing();
      rang = rings;
      const i = at < 2.5 ? 0 : clamp(Math.round(at), 3, 8);
      for (const k in sets) sets[k].group.visible = +k === i;
      const out = { aside: 0, focus: 10 };
      if (i === 0) {
        o.roomLook();
        o.air.power.value = 1;
        // the words
        const k = track_(at);
        packet(at, at3);
        const gone = 1 - ease(1.24, 1.36, at);
        seal.update(k, at3, t, gone);
        if (at > 0.03 !== isLifted) {
          isLifted = at > 0.03;
          room.setSealed(isLifted);
        }
        // the radio
        const w = room.rig.wave.value;
        const burst = smooth(1.33, 1.42, at) * (1 - smooth(2.32, 2.5, at));
        room.rig.waveAt.value.copy(top);
        const extra = clamp(1 - (t - wave.at) / 1.6);
        w.set(t * 0.62, burst * (0.62 + extra * 0.9), 0.2, ease(1.32, 1.8, at) * 6);
        // the camera
        eyeR(Math.max(at, 0.3), e3);
        lookR(Math.max(at, 0.3), l3);
        off.copy(e3).sub(l3);
        const spin = orbit.x * lerp(0.7, 0.35, smooth(1, 2, at));
        off.applyAxisAngle(at3.set(0, 0, 1), spin * (1 - smooth(2.2, 2.45, at)));
        e3.copy(l3).add(off);
        e3.z += orbit.y * 0.3 * off.length();
        e3.x = clamp(e3.x, M.left + 0.15, M.right - 0.15);
        const d = l3.clone().sub(e3);
        o.poseFrom(e3, Math.atan2(-d.x, d.y), Math.atan2(d.z, Math.hypot(d.x, d.y)), 0, pose);
        const go = calm ? 1 : smooth(0, 0.42, at);
        camera.position.lerpVectors(o.from.p, pose.p, go);
        camera.quaternion.slerpQuaternions(o.from.q, pose.q, go);
        camera.fov = lerp(o.from.fov, 42, go);
        out.focus = Math.max(1.2, d.length() * room.METRE * 30 ** -0.2);
        out.aside = smooth(0.4, 0.9, at) * (1 - smooth(2.1, 2.4, at));
        p.vignette.value += 0.12;
      } else {
        const s = sets[i];
        const k = at - HOLD[i];
        s.camera(k, e3, l3, o);
        off.copy(e3).sub(l3);
        const up = s.up ?? Y;
        const free = s.free ?? 1;
        off.applyAxisAngle(up, orbit.x * free);
        at3.crossVectors(up, off).normalize();
        off.applyAxisAngle(at3, -orbit.y * free * 0.7);
        e3.copy(l3).add(off);
        s.keep?.(e3);
        camera.position.copy(e3);
        mLook.lookAt(e3, l3, up);
        camera.quaternion.setFromRotationMatrix(mLook);
        if (s.roll)
          camera.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(Z, s.roll(k)));
        camera.fov = (s.fov?.(k) ?? 42) * (o.wide ? 1 : 1.22);
        look(p, o);
        s.look(k, { ...o, scene, set: p });
        out.focus = s.focus?.(k, off.length()) ?? off.length();
        out.aside = s.aside?.(k) ?? 1;
      }
      // a breath of light or dark hides each join
      if (!calm)
        cover.forEach((c, n) => {
          const f = 1 - smooth(0.01, 0.075, Math.abs(at - c));
          if (f > 0) p.fade.value.set(...shade[n], f);
        });
      sets[i]?.update(at - HOLD[i], { ...o, dt, t, bits, message, city, camera });
      return out;
    },
  };
  let isLifted = false;
  let rang = false;
  const i8 = () => now > 7.5;
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const track_ = track([
    [0, 0],
    [0.4, 0.95],
    [0.62, 1.1],
    [0.86, 2],
    [0.95, 2.12],
    [1.12, 3],
  ]);
  /** A neutral start for each place to change. */
  function look(p, o) {
    scene.background.set('#000');
    scene.fog.near = 900;
    scene.fog.far = 1000;
    o.sun.intensity = 0;
    o.fill.intensity = 0;
    scene.environment = o.studio;
    scene.environmentIntensity = 0.5;
    scene.environmentRotation.set(0, 0, 0);
    p.dof.value = 0.8;
    p.bloom.value = 0.5;
    p.vignette.value = 0.5;
    p.beam.value = 0;
    p.aoAmount.value = 0;
    p.exposure.value = 1;
    p.contrast.value = 1.06;
    p.saturation.value = 1.02;
    p.shadows.value.set(0.94, 1, 1.06);
    p.lights.value.set(1.02, 1, 0.97);
  }
  return self;
}
