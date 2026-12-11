import * as THREE from 'three';
import type { Face } from './chowkKit';

export interface AnimatedBillboard {
  group: THREE.Group;
  update: (elapsed: number, eye: THREE.Vector3) => void;
  dispose: () => void;
}

const AD_FPS = 24;
const CYCLE_SECONDS = 12;

function drawCornerAdFrame(ctx: CanvasRenderingContext2D, w: number, h: number, elapsed: number) {
  const t = ((elapsed % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;
  const slide = Math.floor(t / 4);
  const localT = (t % 4) / 4; // 0..1 within slide
  const cornerU = 0.42; // UV X where the Koshi/East screen bends onto the Mahendra/North screen
  const cornerX = Math.round(w * cornerU);

  // Slide backgrounds with continuous animated gradient shifts
  ctx.save();
  const sweep = (elapsed * 0.28) % 1;
  if (slide === 0) {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#091322');
    g.addColorStop(0.45, '#132a4a');
    g.addColorStop(1, '#08101c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Kinetic gold & cyan ribbons flowing seamlessly across both 3D screens
    for (let i = 0; i < 4; i++) {
      const waveX = (((sweep + i * 0.25) % 1.3) - 0.15) * w;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(244, 198, 56, 0.22)' : 'rgba(54, 212, 240, 0.18)';
      ctx.beginPath();
      ctx.moveTo(waveX - 40, h);
      ctx.lineTo(waveX + 24, 0);
      ctx.lineTo(waveX + 76, 0);
      ctx.lineTo(waveX + 12, h);
      ctx.closePath();
      ctx.fill();
    }

    // Animated pulse ring centered on the NE corner bend
    const pulse = 18 + Math.sin(elapsed * 5) * 6;
    ctx.strokeStyle = 'rgba(244, 198, 56, 0.72)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cornerX, h * 0.44, pulse, 0, Math.PI * 2);
    ctx.stroke();

    // Screen 1 (Koshi / East face, u = 0..0.40)
    ctx.fillStyle = '#f5ca45';
    ctx.font = '800 22px "Liberation Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PLANET FITNESS', cornerX * 0.48, h * 0.34);
    ctx.fillStyle = '#e8f4fc';
    ctx.font = '700 12px "Liberation Sans", sans-serif';
    ctx.fillText('GYM  •  SPA  •  CARDIO', cornerX * 0.48, h * 0.6);

    // Screen 2 (Mahendra / North face, u = 0.44..1.0)
    const nCenter = cornerX + (w - cornerX) * 0.5;
    ctx.fillStyle = '#38d6f5';
    ctx.font = '800 24px "Liberation Sans", sans-serif';
    ctx.fillText('JOIN TODAY • ITAHARI', nCenter, h * 0.34);
    ctx.fillStyle = '#f8e38a';
    ctx.font = '700 13px "Liberation Sans", sans-serif';
    ctx.fillText('OPEN 5 AM – 9 PM  |  GOL CHOWK', nCenter, h * 0.6);
  } else if (slide === 1) {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#1e1042');
    g.addColorStop(0.5, '#59166b');
    g.addColorStop(1, '#123678');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Expanding 5G radial arcs emanating around the 3D corner vertex
    for (let r = 0; r < 5; r++) {
      const rad = (elapsed * 75 + r * 42) % 210;
      const alpha = Math.max(0, 0.55 - rad / 360);
      ctx.strokeStyle = `rgba(92, 232, 255, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cornerX, h * 0.45, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 23px "Liberation Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('5G ULTRA FIBER', cornerX * 0.48, h * 0.34);
    ctx.fillStyle = '#6cf0ff';
    ctx.font = '700 13px "Liberation Sans", sans-serif';
    ctx.fillText('NON-STOP STREAMING', cornerX * 0.48, h * 0.59);

    const nCenter = cornerX + (w - cornerX) * 0.5;
    ctx.fillStyle = '#ff72cf';
    ctx.font = '900 24px "Liberation Sans", sans-serif';
    ctx.fillText('HIGHSPEED INTERNET', nCenter, h * 0.34);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 13px "Liberation Sans", sans-serif';
    ctx.fillText('KOSHI PROVINCE  •  1000 MBPS', nCenter, h * 0.59);
  } else {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#5a1316');
    g.addColorStop(0.42, '#a32822');
    g.addColorStop(1, '#cf6a1e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Animated diagonal showcase panels gliding right across the corner seam
    for (let k = 0; k < 6; k++) {
      const bx = (((k * 0.22 - sweep * 0.9 + 2) % 1.2) - 0.1) * w;
      ctx.fillStyle = 'rgba(255, 240, 200, 0.14)';
      ctx.fillRect(bx, 10, 44, h - 32);
    }

    ctx.fillStyle = '#fff3c4';
    ctx.font = '800 21px "Liberation Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RCT MARKET & CAFE', cornerX * 0.48, h * 0.34);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px "Liberation Sans", sans-serif';
    ctx.fillText('FASHION  •  COFFEE  •  TECH', cornerX * 0.48, h * 0.59);

    const nCenter = cornerX + (w - cornerX) * 0.5;
    ctx.fillStyle = '#ffe173';
    ctx.font = '900 23px "Liberation Sans", sans-serif';
    ctx.fillText('SEASON SALE UP TO 40%', nCenter, h * 0.34);
    ctx.fillStyle = '#fff5e6';
    ctx.font = '700 13px "Liberation Sans", sans-serif';
    ctx.fillText('MAIN CHOWK • FRESH ARRIVALS DAILY', nCenter, h * 0.59);
  }

  // Scrolling continuous bottom ticker spanning seamlessly across both faces
  ctx.fillStyle = 'rgba(10, 12, 16, 0.85)';
  ctx.fillRect(0, h - 22, w, 22);
  ctx.fillStyle = '#f4cb42';
  ctx.font = '700 11px "Liberation Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const ticker =
    '★ ITAHARI GOL CHOWK   •   LIVE DIGITAL BILLBOARD   •   PLANET FITNESS & RCT MARKET   •   5G FIBER   •   FASHION & CAFE   ';
  const tw = ctx.measureText(ticker).width;
  const scrollX = -((elapsed * 64) % tw);
  ctx.fillText(ticker, scrollX, h - 11);
  ctx.fillText(ticker, scrollX + tw, h - 11);

  // Subtle progress flash bar during transition into next video clip
  if (localT > 0.9) {
    ctx.fillStyle = `rgba(255, 255, 255, ${((localT - 0.9) * 3.5).toFixed(2)})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Authentic outdoor LED SMD subgrid scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1, h);
  ctx.restore();
}

/**
 * Create a 2-sided connected 3D corner digital LED video billboard spanning across
 * `eastFace` (Koshi Hwy) and `northFace` (Mahendra Hwy) around their shared corner vertex `eastFace.b` / `northFace.a`.
 */
export function buildCornerLedBillboard(
  eastFace: Face,
  northFace: Face,
  eastSpanM: number,
  northSpanM: number,
  y0: number,
  y1: number,
): AnimatedBillboard {
  const group = new THREE.Group();
  group.name = 'corner-led-3d-billboard';

  const frameDepth = 0.24;
  const bevel = 0.36;
  const corner = eastFace.b.clone();

  // Outer offset directions along east and north walls
  const eOut = eastFace.out.clone().normalize();
  const nOut = northFace.out.clone().normalize();
  const eInDir = eastFace.dir.clone().negate(); // away from corner (south along Koshi)
  const nAwayDir = northFace.dir.clone(); // away from corner (west along Mahendra)

  // Screen quad vertices wrapping seamlessly from East face -> 3D Corner Bevel -> North face
  const eOuterStart = corner
    .clone()
    .addScaledVector(eInDir, eastSpanM)
    .addScaledVector(eOut, frameDepth);
  const eOuterEnd = corner.clone().addScaledVector(eInDir, bevel).addScaledVector(eOut, frameDepth);
  const nOuterStart = corner
    .clone()
    .addScaledVector(nAwayDir, bevel)
    .addScaledVector(nOut, frameDepth);
  const nOuterEnd = corner
    .clone()
    .addScaledVector(nAwayDir, northSpanM)
    .addScaledVector(nOut, frameDepth);

  const ringPts = [eOuterStart, eOuterEnd, nOuterStart, nOuterEnd];
  const segUs = [0, 0.4, 0.44, 1.0];

  const pos: number[] = [];
  const uv: number[] = [];
  const norm: number[] = [];

  for (let i = 0; i < ringPts.length - 1; i++) {
    const a = ringPts[i]!;
    const b = ringPts[i + 1]!;
    const u0 = segUs[i]!;
    const u1 = segUs[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const l = Math.hypot(dx, dz) || 1;
    // Leftward winding normal relative to a->b (-dz, dx) points outward from the building
    const nx = -dz / l;
    const nz = dx / l;

    pos.push(a.x, y0, a.y, b.x, y0, b.y, b.x, y1, b.y, a.x, y0, a.y, b.x, y1, b.y, a.x, y1, a.y);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
    for (let k = 0; k < 6; k++) norm.push(nx, 0, nz);
  }

  const screenGeo = new THREE.BufferGeometry();
  screenGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  screenGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  screenGeo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  screenGeo.computeBoundingSphere();
  const screenCenter = screenGeo.boundingSphere!.center;

  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let tex: THREE.Texture;

  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    ctx = canvas.getContext('2d');
    if (ctx) drawCornerAdFrame(ctx, canvas.width, canvas.height, 0);
    const cTex = new THREE.CanvasTexture(canvas);
    cTex.colorSpace = THREE.SRGBColorSpace;
    cTex.minFilter = THREE.LinearFilter;
    cTex.magFilter = THREE.LinearFilter;
    cTex.needsUpdate = true;
    tex = cTex;
  } else {
    const data = new Uint8Array([36, 98, 180, 255]);
    const dTex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    dTex.needsUpdate = true;
    tex = dTex;
  }

  const screenMat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: '#ffffff',
    emissiveMap: tex,
    emissiveIntensity: 0.72,
    roughness: 0.35,
    metalness: 0.08,
  });
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  screenMesh.name = 'corner-led-screen';
  group.add(screenMesh);

  // Close the cabinet back to the wall while leaving the full front surface lit.
  const frameMat = new THREE.MeshStandardMaterial({
    color: '#17191c',
    roughness: 0.68,
    metalness: 0.18,
  });
  const cabinetPos: number[] = [];
  const cabinetNorm: number[] = [];
  const addQuad = (
    p0: readonly [number, number, number],
    p1: readonly [number, number, number],
    p2: readonly [number, number, number],
    p3: readonly [number, number, number],
    nX: number,
    nY: number,
    nZ: number,
  ) => {
    cabinetPos.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
    for (let k = 0; k < 6; k++) cabinetNorm.push(nX, nY, nZ);
  };
  for (let i = 0; i < ringPts.length - 1; i++) {
    const a = ringPts[i]!;
    const b = ringPts[i + 1]!;
    const dx = b.x - a.x;
    const dz = b.y - a.y;
    const l = Math.hypot(dx, dz) || 1;
    const tx = dx / l;
    const tz = dz / l;
    const nx = -tz;
    const nz = tx;
    const aBack: readonly [number, number] = [a.x - nx * 0.28, a.y - nz * 0.28];
    const bBack: readonly [number, number] = [b.x - nx * 0.28, b.y - nz * 0.28];
    addQuad(
      [a.x, y1, a.y],
      [b.x, y1, b.y],
      [bBack[0], y1, bBack[1]],
      [aBack[0], y1, aBack[1]],
      0,
      1,
      0,
    );
    addQuad(
      [aBack[0], y0, aBack[1]],
      [bBack[0], y0, bBack[1]],
      [b.x, y0, b.y],
      [a.x, y0, a.y],
      0,
      -1,
      0,
    );
    if (i === 0) {
      addQuad(
        [aBack[0], y0, aBack[1]],
        [a.x, y0, a.y],
        [a.x, y1, a.y],
        [aBack[0], y1, aBack[1]],
        -tx,
        0,
        -tz,
      );
    }
    if (i === ringPts.length - 2) {
      addQuad(
        [b.x, y0, b.y],
        [bBack[0], y0, bBack[1]],
        [bBack[0], y1, bBack[1]],
        [b.x, y1, b.y],
        tx,
        0,
        tz,
      );
    }
  }
  const cabinetGeo = new THREE.BufferGeometry();
  cabinetGeo.setAttribute('position', new THREE.Float32BufferAttribute(cabinetPos, 3));
  cabinetGeo.setAttribute('normal', new THREE.Float32BufferAttribute(cabinetNorm, 3));
  const cabinetMesh = new THREE.Mesh(cabinetGeo, frameMat);
  cabinetMesh.name = 'corner-led-cabinet';
  cabinetMesh.castShadow = true;
  group.add(cabinetMesh);

  let lastFrameBucket = -1;
  const update = (elapsed: number, eye: THREE.Vector3) => {
    if (!ctx || !canvas || screenCenter.distanceToSquared(eye) > 150 ** 2) return;
    const bucket = Math.floor(elapsed * AD_FPS);
    if (bucket === lastFrameBucket) return;
    lastFrameBucket = bucket;
    drawCornerAdFrame(ctx, canvas.width, canvas.height, elapsed);
    tex.needsUpdate = true;
  };

  const dispose = () => {
    screenGeo.dispose();
    screenMat.dispose();
    cabinetGeo.dispose();
    frameMat.dispose();
    tex.dispose();
  };

  return { group, update, dispose };
}
