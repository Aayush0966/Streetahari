// AERIS stage: everything the three designs share. Renderer + post, sky, relit clouds, real terrain, the airliner rig.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export { THREE };
export const base = new URL('./assets/', import.meta.url).href;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const small = innerWidth < 760 || matchMedia('(pointer: coarse)').matches;
export const C = { navy: '#07111F', orange: '#FF692E', ice: '#A8D9FF' };
const V3 = THREE.Vector3;

// ------------------------------------------------------------------ keyframes
// track([[p, value|[values]], ...]) -> f(p). Monotone cubic, so the camera never overshoots a held shot.
export function track(keys) {
  const n = keys.length, P = keys.map(k => k[0]), vec = Array.isArray(keys[0][1]), Y = keys.map(k => vec ? k[1] : [k[1]]), D = Y[0].length;
  const M = Y.map(() => new Float64Array(D));
  for (let d = 0; d < D; d++) {
    const s = []; for (let i = 0; i < n - 1; i++) s.push((Y[i + 1][d] - Y[i][d]) / (P[i + 1] - P[i] || 1e-9));
    for (let i = 0; i < n; i++) {
      if (i === 0 || i === n - 1 || s[i - 1] * s[i] <= 0) M[i][d] = 0;
      else { const a = P[i] - P[i - 1], b = P[i + 1] - P[i], w1 = 2 * b + a, w2 = b + 2 * a; M[i][d] = (w1 + w2) / (w1 / s[i - 1] + w2 / s[i]); }
    }
  }
  const out = new Array(D);
  return p => {
    let i = 0; while (i < n - 2 && p > P[i + 1]) i++;
    const h = P[i + 1] - P[i], t = clamp((p - P[i]) / h), a = t * t, b = a * t;
    for (let d = 0; d < D; d++) out[d] = (2 * b - 3 * a + 1) * Y[i][d] + (b - 2 * a + t) * h * M[i][d] + (3 * a - 2 * b) * Y[i + 1][d] + (b - a) * h * M[i + 1][d];
    return vec ? out : out[0];
  };
}

// ------------------------------------------------------------------ scroll
export function scroller(el) {
  const s = { p: 0, target: 0, v: 0, lock: null };
  const read = () => { const r = el.getBoundingClientRect(); s.target = clamp(-r.top / Math.max(1, r.height - innerHeight)); };
  addEventListener('scroll', read, { passive: true }); addEventListener('resize', read); read(); s.p = s.target;
  s.update = dt => { if (s.lock != null) { s.p = s.lock; return; } const o = s.p; s.p = reduced ? s.target : lerp(s.p, s.target, 1 - Math.exp(-dt * 5.5)); if (Math.abs(s.p - s.target) < 1e-5) s.p = s.target; s.v = (s.p - o) / Math.max(dt, .001); };
  s.to = p => { const top = el.getBoundingClientRect().top + scrollY; scrollTo({ top: top + p * (el.offsetHeight - innerHeight), behavior: reduced ? 'auto' : 'smooth' }); };
  return s;
}
export function pointer() {
  const m = { x: 0, y: 0, tx: 0, ty: 0 };
  addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; m.tx = e.clientX / innerWidth * 2 - 1; m.ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  m.update = dt => { const k = 1 - Math.exp(-dt * 2.6); m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k; if (reduced) m.x = m.y = 0; };
  return m;
}

// ------------------------------------------------------------------ renderer + post
const FS = `varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }`;
export function createStage(canvas, { bloom = .5, grade = 1, alpha = false } = {}) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha });
  r.autoClear = false; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace;
  const o = { type: THREE.HalfFloatType, samples: small ? 2 : 4 };
  const main = new THREE.WebGLRenderTarget(4, 4, o), mips = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; const qs = new THREE.Scene(); qs.add(quad); const qc = new THREE.Camera();
  const mat = (fs, u) => new THREE.ShaderMaterial({ vertexShader: FS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false });
  const down = mat(`varying vec2 v; uniform sampler2D t; uniform vec2 px; uniform float first; void main(){ vec3 c=texture2D(t,v).rgb*.5; c+=texture2D(t,v+px).rgb*.125+texture2D(t,v-px).rgb*.125+texture2D(t,v+px*vec2(1,-1)).rgb*.125+texture2D(t,v+px*vec2(-1,1)).rgb*.125; if(first>.5){ c=min(c,vec3(24.)); float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.85,2.2,l); } gl_FragColor=vec4(c,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } });
  const up = mat(`varying vec2 v; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=texture2D(t,v).rgb*.25; for(int i=0;i<8;i++){ float a=float(i)*.785398; c+=texture2D(t,v+vec2(cos(a),sin(a))*px*1.5).rgb*.09375; } gl_FragColor=vec4(c,1.); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
  up.blending = THREE.AdditiveBlending; up.transparent = true;
  const fin = mat(`varying vec2 v; uniform sampler2D t,b; uniform float bloom,exposure,grade,time,vig,grain,fade,sat,tilt,focus,zoom; uniform vec2 pan,zc; uniform vec3 bg,fadeCol; uniform vec2 res;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){ vec4 s=texture2D(t,v); if(dot(pan,pan)+zoom>1e-6){ float j=h(v*res)-.5; s=vec4(0.); for(int i=0;i<14;i++){ float k=(float(i)+j)/13.-.5; s+=min(texture2D(t,v+pan*k-(v-zc)*zoom*(k+.5)),vec4(12.))/14.; } } float bl=tilt*smoothstep(.10,.55,abs(v.y-focus)); if(bl>.4){ s*=.12; for(int i=0;i<22;i++){ float a=float(i)*2.39996, q=sqrt((float(i)+.6)/22.); s+=min(texture2D(t,v+vec2(cos(a),sin(a))*q*bl/res),vec4(8.))*.04; } } vec3 c=s.rgb*exposure+texture2D(b,v).rgb*bloom;
      float l=dot(c,vec3(.2126,.7152,.0722)); c=max(mix(vec3(l),c,sat),0.);
      c=mix(c,aces(c*.82),grade); c=pow(clamp(c,0.,1.),vec3(1./2.2));
      c=c+bg*(1.-clamp(s.a,0.,1.));
      vec2 q=(v-.5)*vec2(min(res.x/res.y,1.6),1.); c*=1.-vig*smoothstep(.25,1.15,length(q));
      c+=(h(v*res+fract(time)*61.)-.5)*grain; c=mix(c,fadeCol,fade); gl_FragColor=vec4(c,1.);
      #ifdef ALPHA
      gl_FragColor.a=clamp(s.a,0.,1.); gl_FragColor.rgb=max(gl_FragColor.rgb,0.);
      #endif
      }`,
    { t: { value: main.texture }, b: { value: mips[0].texture }, bloom: { value: bloom }, exposure: { value: 1 }, grade: { value: grade }, time: { value: 0 }, vig: { value: .28 }, grain: { value: .022 }, fade: { value: 0 }, tilt: { value: 0 }, focus: { value: .5 }, zoom: { value: 0 }, pan: { value: new THREE.Vector2() }, zc: { value: new THREE.Vector2(.5, .5) }, sat: { value: 1.06 }, bg: { value: new THREE.Color(0, 0, 0) }, fadeCol: { value: new THREE.Color(0, 0, 0) }, res: { value: new THREE.Vector2() } });
  if (alpha) { fin.defines = { ALPHA: 1 }; fin.blending = THREE.NoBlending; }
  const pass = (m, rt) => { quad.material = m; r.setRenderTarget(rt); r.render(qs, qc); };
  const S = { renderer: r, post: fin.uniforms, scale: 1, w: 0, h: 0, bloomOn: true };
  S.resize = () => { const dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 1.6) * S.scale, w = innerWidth, h = canvas.clientHeight || innerHeight; S.w = w; S.h = h; r.setPixelRatio(dpr); r.setSize(w, h, false); const W = Math.floor(w * dpr), H = Math.floor(h * dpr); main.setSize(W, H); fin.uniforms.res.value.set(W, H); mips.forEach((m, i) => m.setSize(Math.max(2, W >> i + 1), Math.max(2, H >> i + 1))); S.cams.forEach(c => { c.aspect = w / h; c.updateProjectionMatrix(); }); };
  S.cams = [];
  // layers: [{scene, camera}] drawn in order, each with a fresh depth buffer, so 60 km of terrain and a 2 cm door seam can share a frame
  S.render = (layers, t = 0) => {
    r.setRenderTarget(main); r.setClearColor(0, 0); r.clear();
    layers.forEach((L, i) => { if (i) r.clearDepth(); r.render(L.scene, L.camera); });
    let src = main; mips.forEach((m, i) => { down.uniforms.t.value = src.texture; down.uniforms.px.value.set(1 / src.width, 1 / src.height); down.uniforms.first.value = i ? 0 : 1; pass(down, m); src = m; });
    for (let i = 4; i > 0; i--) { up.uniforms.t.value = mips[i].texture; up.uniforms.px.value.set(1 / mips[i].width, 1 / mips[i].height); pass(up, mips[i - 1]); }
    fin.uniforms.time.value = t; pass(fin, null);
  };
  // steps the internal resolution down on slow machines, never up again
  let acc = 0, n = 0; S.adapt = dt => { if (dt > .25) return; acc += dt; if (++n === 50) { const f = acc / n; acc = n = 0; if (f > .030 && S.scale > .5) { S.scale *= .82; S.resize(); } } };
  addEventListener('resize', () => S.resize());
  return S;
}

// ------------------------------------------------------------------ atmosphere, shared by sky, terrain and clouds
export const atmo = () => ({
  sunDir: { value: new V3(.6, .16, -.5).normalize() }, sunCol: { value: new THREE.Color(5, 2.6, 1.3) }, zenith: { value: new THREE.Color('#0b2240') }, horizon: { value: new THREE.Color('#e9a27a') },
  haze: { value: new THREE.Color('#6d86a8') }, hazeD: { value: 1 / 60000 }, amb: { value: new THREE.Color(.20, .30, .48) }, seaY: { value: -1e5 }, seaH: { value: 900 }, seaCol: { value: new THREE.Color(.5, .55, .65) }, stars: { value: 0 }, skyF: { value: 7 }
});
const AIR = `uniform vec3 sunDir,sunCol,zenith,horizon,haze,amb,seaCol; uniform float hazeD,seaY,seaH,skyF;
 vec3 skyCol(vec3 d){ float y=max(d.y,0.); float s=max(dot(d,sunDir),0.); vec3 c=mix(mix(haze,horizon,.12+.88*pow(s,1.7)),zenith,1.-exp(-y*skyF)); c=mix(c,haze,exp(-abs(d.y)*24.)*.5); c+=sunCol*(.05*pow(s,8.)+.20*pow(s,60.))*exp(-y*3.); if(d.y<0.) c=mix(c,haze*.8,clamp(-d.y*5.,0.,1.)); return c; }
 vec3 air(vec3 c,vec3 p,vec3 cam){ vec3 d=p-cam; float L=length(d); d/=L; float f=1.-exp(-pow(L*hazeD,1.25)); float s=max(dot(d,sunDir),0.); vec3 h=mix(haze,horizon,(.08+.42*pow(s,1.7))*f)+sunCol*(.04*pow(s,8.)+.06*pow(s,30.)); return mix(c,h,f); }`;
export function makeSky(A) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ uniforms: A, side: THREE.BackSide, depthWrite: false, depthTest: false,
    vertexShader: `varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*1000.,1.); gl_Position=p; }`,
    fragmentShader: `varying vec3 d; uniform float stars; ${AIR} float h3(vec3 p){ return fract(sin(dot(p,vec3(12.98,78.23,37.7)))*43758.54); }
      void main(){ vec3 n=normalize(d); vec3 c=skyCol(n); float s=dot(n,sunDir); c+=sunCol*14.*smoothstep(.99985,.99994,s); if(stars>0.){ vec3 g=n*210.,i=floor(g); float r=h3(i); c+=stars*step(.9965,r)*smoothstep(.35,.0,length(fract(g)-.5))*vec3(.8,.9,1.)*smoothstep(.02,.3,n.y); } gl_FragColor=vec4(c,1.); }` }));
  m.frustumCulled = false; m.renderOrder = -10; return m;
}
export function makeEnv(renderer, A, { ground = '#30343a', boost = 1 } = {}) {
  const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(), g = { ground: { value: new THREE.Color(ground) }, boost: { value: boost } };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { ...A, ...g }, vertexShader: `varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 d; uniform vec3 ground; uniform float boost; ${AIR} void main(){ vec3 n=normalize(d); vec3 c=skyCol(n); float s=max(dot(n,sunDir),0.); c+=sunCol*2.2*pow(s,220.); c=mix(c,ground*(haze+.25*horizon),smoothstep(.01,-.10,n.y)); gl_FragColor=vec4(c*boost,1.); }` })));
  let rt; const E = { update() { const n = pm.fromScene(s, .012, .1, 50); if (rt) rt.dispose(); rt = n; E.texture = n.texture; return n.texture; }, ground: g.ground, boost: g.boost }; E.update(); return E;
}

// ------------------------------------------------------------------ loading with real progress
export function loader(onProgress) {
  const jobs = new Map(); let settled = 0;
  const report = () => { let a = 0, b = 0; for (const j of jobs.values()) { a += Math.min(j.got, j.size); b += j.size; } onProgress?.(b ? a / b : 0); };
  async function bytes(name, size) {
    const j = { got: 0, size }; jobs.set(name, j); const text = /\.(glb|bin)$/.test(name), res = await fetch(base + name + (text ? '.txt' : '')); if (!res.ok) throw new Error(`${name}: ${res.status}`);
    const rd = res.body.getReader(), parts = []; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); j.got += value.length; report(); } j.got = j.size; report(); if (!text) return new Blob(parts);
    const b = atob(await new Blob(parts).text()), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Blob([u]); // models travel as base64 text, which every static host serves
  }
  const L = {
    bytes, buffer: async (n, s) => (await bytes(n, s)).arrayBuffer(), json: async (n, s) => JSON.parse(await (await bytes(n, s)).text()),
    async texture(n, s, { srgb = false, aniso = 8, wrap = false } = {}) { const b = await bytes(n, s), im = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); const t = new THREE.Texture(im); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; },
    async height(n, s, min, max) { const b = await bytes(n, s), im = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data, h = new Float32Array(c.width * c.height); for (let i = 0; i < h.length; i++) h[i] = min + (d[i * 4] * 256 + d[i * 4 + 1]) / 65535 * (max - min); return { h, n: c.width }; },
    async gltf(n, s) { const b = await (await bytes(n, s)).arrayBuffer(); const g = new GLTFLoader(); g.setMeshoptDecoder(MeshoptDecoder); return new Promise((ok, no) => g.parse(b, base, ok, no)); }
  };
  return L;
}

// ------------------------------------------------------------------ terrain (x east, y up, z south; metres)
export const PATCH = { himal: { min: 821.84, max: 8711.21, size: 64000, k: [463, 1125, 662] }, ktm: { min: 1093.91, max: 2726.15, size: 24576, k: [438, 497, 315] }, langtang: { min: 566.83, max: 7260.29, size: 64000, k: [129, 170, 208] } };
export async function loadTerrain(L, name) {
  const p = PATCH[name], [H, col, nor] = await Promise.all([L.height(name + '_height.png', p.k[0] * 1e3, p.min, p.max), L.texture(name + '_colour.webp', p.k[1] * 1e3, { srgb: true }), L.texture(name + '_normal.webp', p.k[2] * 1e3)]);
  const at = (x, z) => { const u = clamp((x / p.size + .5) * H.n - .5, 0, H.n - 1.001), v = clamp((z / p.size + .5) * H.n - .5, 0, H.n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, h = H.h, n = H.n; return (h[j * n + i] * (1 - a) + h[j * n + i + 1] * a) * (1 - b) + (h[(j + 1) * n + i] * (1 - a) + h[(j + 1) * n + i + 1] * a) * b; };
  return { ...p, H, col, nor, at };
}
export function makeTerrain(renderer, T, A, { seg = small ? 256 : 511, flat = null, gain = 1, sat = 1, extra = '', extraU = {}, edge = 0, skirt = 0 } = {}) {
  const n = seg + 1, g = new THREE.PlaneGeometry(T.size, T.size, seg, seg); g.rotateX(-Math.PI / 2); const P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i); let y = T.at(x, z); if (flat) y = flat(x, z, y); if (skirt) { const c = i % n, w = (i / n) | 0; y -= (y - T.min) * .92 * (1 - smooth(0, .16, Math.min(c, seg - c) / seg)); if (!c || !w || c === seg || w === seg) y -= skirt; } P.setY(i, y); }
  g.computeBoundingSphere();
  // sun shadow: march the height field toward the sun in a texture, only when the sun moves
  const hf = new Float32Array(T.H.h); const ht = new THREE.DataTexture(hf, T.H.n, T.H.n, THREE.RedFormat, THREE.FloatType); ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.needsUpdate = true;
  const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, type: THREE.UnsignedByteType }); const last = new V3();
  const sm = new THREE.ShaderMaterial({ uniforms: { ht: { value: ht }, sunDir: A.sunDir, size: { value: T.size }, N: { value: T.H.n }, top: { value: T.max } }, depthTest: false, vertexShader: FS,
    fragmentShader: `varying vec2 v; uniform sampler2D ht; uniform vec3 sunDir; uniform float size,N,top; float H(vec2 q){ vec2 f=q*N-.5,i=floor(f); f-=i; vec2 e=vec2(1.,0.)/N,b=(i+.5)/N; return mix(mix(texture2D(ht,b).r,texture2D(ht,b+e.xy).r,f.x),mix(texture2D(ht,b+e.yx).r,texture2D(ht,b+e.xx).r,f.x),f.y); }
    void main(){ float h=H(v)+12.,sh=1.; vec2 d=sunDir.xz/max(length(sunDir.xz),1e-4); float sl=sunDir.y/max(length(sunDir.xz),1e-4),t=size/N*1.2; for(int i=0;i<72;i++){ vec2 q=v+d*t/size; float y=h+sl*t; if(y>top||q.x<0.||q.y<0.||q.x>1.||q.y>1.) break; sh=min(sh,.5+.5*clamp((y-H(q))/(t*.022+18.),-1.,1.)); t*=1.075; t+=size/N*.5; } gl_FragColor=vec4(vec3(smoothstep(0.,1.,sh)),1.); }` });
  const qs = new THREE.Scene(), qm = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sm); qm.frustumCulled = false; qs.add(qm); const qc = new THREE.Camera();
  const U = { ...A, tc: { value: T.col }, tn: { value: T.nor }, ts: { value: rt.texture }, size: { value: T.size }, gain: { value: gain }, tsat: { value: sat }, edge: { value: edge }, off: { value: new V3() }, time: { value: 0 }, ...extraU };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, transparent: edge > 0,
    vertexShader: `varying vec3 w,l; void main(){ l=position; vec4 p=modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }`,
    fragmentShader: `varying vec3 w,l; uniform sampler2D tc,tn,ts; uniform float size,gain,tsat,edge,time; ${AIR}
      float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); } float ns(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+1.),f.x),f.y); }
      ${extra}
      void main(){ vec2 q=l.xz/size+.5; vec3 c=texture2D(tc,q).rgb; float rim; { vec2 b=min(q,1.-q)*size; rim=smoothstep(40.,900.,min(b.x,b.y)); c=mix(vec3(.035,.05,.045),c,rim); } float lu=dot(c,vec3(.3,.6,.1)); c=max(mix(vec3(lu),c,tsat),0.)*gain; vec3 n=normalize(mix(vec3(0.,1.,0.),texture2D(tn,q).xyz*2.-1.,rim));
        float d=length(w-cameraPosition); float nz=ns(l.xz*.02)*.6+ns(l.xz*.09)*.4; c*=mix(1.,.72+.56*nz,exp(-d/5000.));
        float sh=texture2D(ts,q).r*rim, nl=max(dot(n,sunDir),0.); vec3 e=sunCol*nl*sh+amb*(.55+.45*n.y)+horizon*.10*max(dot(n,normalize(vec3(sunDir.x,.2,sunDir.z))),0.);
        c*=e;
        #ifdef EXTRA
        c=extra(c,l,n,sh,d);
        #endif
        float f=exp(-max(w.y-seaY,0.)/seaH); c=mix(c,seaCol,clamp(f*1.05,0.,1.)*step(-9e4,seaY)); c=air(c,w,cameraPosition);
        float a=1.; if(edge>0.){ vec2 b=min(q,1.-q)*size; a=smoothstep(0.,edge,min(b.x,b.y)); } gl_FragColor=vec4(c,a); }`, defines: extra ? { EXTRA: 1 } : {} }));
  m.updateShadow = () => { if (last.distanceToSquared(A.sunDir.value) < 2e-5) return; last.copy(A.sunDir.value); const p = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(qs, qc); renderer.setRenderTarget(p); };
  m.U = U; m.ht = { ht: { value: ht }, hs: { value: new THREE.Vector2(T.size, T.H.n) } }; return m;
}

// ------------------------------------------------------------------ clouds: instanced sprites relit from six baked directions
export function makeClouds(tex, A, list, { near = 20, opacity = 1, soft = 1, fogged = true, over = null } = {}) { // over: a terrain's height map, so sprites melt into the slopes they touch
  const N = list.length, q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  const a = new Float32Array(N * 4), b = new Float32Array(N * 4), ia = new THREE.InstancedBufferAttribute(a, 4), ib = new THREE.InstancedBufferAttribute(b, 4); ia.setUsage(THREE.DynamicDrawUsage); ib.setUsage(THREE.DynamicDrawUsage); g.setAttribute('ia', ia); g.setAttribute('ib', ib); g.instanceCount = N;
  const U = { ...A, ta: { value: tex[0] }, tb: { value: tex[1] }, near: { value: near }, op: { value: opacity }, soft: { value: soft }, lift: { value: 1 }, ...(over || {}) };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ defines: over ? { OVER: 1 } : {}, uniforms: U, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `attribute vec4 ia,ib; varying vec2 u,k; varying vec3 w,ls,lp; varying float al; uniform vec3 sunDir; uniform float near;
      void main(){ vec4 c=modelMatrix*vec4(ia.xyz,1.); vec4 mv=viewMatrix*c; float r=ib.y; vec2 p=position.xy*ia.w; p=mat2(cos(r),sin(r),-sin(r),cos(r))*p; float d=length(mv.xyz); mv.xy+=p*vec2(1.,.92); lp=ia.xyz+vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0])*p.x+vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1])*p.y*.92; gl_Position=projectionMatrix*mv; k=position.xy;
        float fx=ib.w; vec2 t=vec2(uv.x,1.-uv.y); if(fx<0.) t.x=1.-t.x; float cell=ib.x; u=(t*.985+.0075+vec2(mod(cell,3.),floor(cell/3.)))/vec2(3.,2.); w=c.xyz;
        vec3 l=mat3(viewMatrix)*sunDir; l.xy=mat2(cos(r),-sin(r),sin(r),cos(r))*l.xy; l.x*=sign(fx); ls=l; al=ib.z*smoothstep(near*.35,near*1.6,d-ia.w*.10); }`,
    fragmentShader: `varying vec2 u,k; varying vec3 w,ls,lp; varying float al; uniform sampler2D ta,tb; uniform float op,soft,lift; ${AIR}
#ifdef OVER
uniform sampler2D ht; uniform vec2 hs; float H(vec2 q){ vec2 f=q*hs.y-.5,i=floor(f); f-=i; vec2 e=vec2(1.,0.)/hs.y,b=(i+.5)/hs.y; return mix(mix(texture2D(ht,b).r,texture2D(ht,b+e.xy).r,f.x),mix(texture2D(ht,b+e.yx).r,texture2D(ht,b+e.xx).r,f.x),f.y); }
#endif
      void main(){ vec4 a=texture2D(ta,u); vec3 b=texture2D(tb,u).rgb; float m=smoothstep(.5,.36,max(abs(k.x),abs(k.y))); float al2=pow(a.a,soft)*al*op*m;
#ifdef OVER
al2*=smoothstep(0.,620.,lp.y-H(lp.xz/hs.x+.5));
#endif
if(al2<.003) discard;
        vec3 p=max(ls,0.),n=max(-ls,0.); float L=a.r*p.x+b.r*n.x+a.g*p.y+b.g*n.y+b.b*p.z+a.b*n.z; L/=max(p.x+n.x+p.y+n.y+p.z+n.z,.001); L*=1.15; float rim=pow(max(-ls.z,0.),3.)*(1.-a.a)*1.6*a.a;
        vec3 c=sunCol*(L*L*1.05+.05*L+rim*.16)*.30+amb*lift*(.22+.85*a.g*a.g+.25*b.b); ${fogged ? 'c=air(c,w,cameraPosition);' : ''} gl_FragColor=vec4(c*al2,al2); }` }));
  m.frustumCulled = false; m.renderOrder = 5; m.U = U; m.list = list; list.forEach(c => { c.cell ??= Math.floor(Math.random() * 6); c.rot ??= 0; c.a ??= 1; c.flip ??= Math.random() < .5 ? -1 : 1; });
  const t = new V3(); m.sort = cam => { m.worldToLocal(t.copy(cam.position)); for (const c of list) c.d = (c.x - t.x) ** 2 + (c.y - t.y) ** 2 + (c.z - t.z) ** 2; list.sort((x, y) => y.d - x.d); list.forEach((c, i) => { const j = i * 4; a[j] = c.x; a[j + 1] = c.y; a[j + 2] = c.z; a[j + 3] = c.s; b[j] = c.cell; b[j + 1] = c.rot; b[j + 2] = c.a; b[j + 3] = c.flip; }); ia.needsUpdate = ib.needsUpdate = true; };
  return m;
}
export const loadClouds = L => Promise.all([L.texture('cloud_a.webp', 120e3, { aniso: 1 }), L.texture('cloud_b.webp', 38e3, { aniso: 1 })]);
export function rng(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296)); }

// ------------------------------------------------------------------ the airliner
const EXPLODE = [ // [name pattern, x (port-positive, mirrored for _R), y, z, start]
  [/^nose$/, 0, 0, 5.2, .10], [/^crown_fwd/, 0, 5.4, 1.3, 0], [/^crown_mid/, 0, 5.4, 0, .04], [/^crown_aft/, 0, 5.4, -1.3, .08], [/^belly_fwd/, 0, -4.4, 1.3, .06], [/^belly_mid/, 0, -5.2, 0, .10], [/^belly_aft/, 0, -4.4, -1.3, .14],
  [/^tail$/, 0, 0, -4.6, .12], [/^apu/, 0, 0, -6.8, .22], [/^fairing/, 0, -7.4, 0, .16], [/^cargo/, 0, -2.1, 0, .18], [/^cabin/, 0, .7, 0, .14], [/^fin$/, 0, 4.4, -6.2, .16], [/^rudder/, 0, .3, -1.5, .34], [/^stab_[LR]/, 3.6, .4, -6.4, .18], [/^elevator/, 0, 0, -1.2, .36], [/^antennas|^beacon/, 0, 6.4, 0, .02],
  [/^wing_/, 6.4, 0, 0, .06], [/^flap/, 0, -.35, -1.9, .30], [/^aileron/, 0, 0, -1.7, .34], [/^slat_/, 0, .1, 1.5, .28], [/^sharklet/, 1.9, .5, 0, .30], [/^track/, 0, -1.5, -.4, .32], [/^nav_/, 2.4, .5, 1, .32],
  [/^pylon/, 6.4, -.5, 1.4, .10], [/^engine_/, 7.0, -3.4, 4.5, .08], [/^inlet_lip/, 0, 0, 5.0, .34], [/^inlet_cowl/, 0, 0, 4.1, .34], [/^fan_[LR]$/, 0, 0, 2.7, .36], [/^fan_cowl/, 0, 0, 1.7, .34], [/^stators/, 0, 0, .9, .36], [/^compressor/, 0, 0, -.2, .38], [/^combustor/, 0, 0, -.9, .38], [/^turbine/, 0, 0, -1.5, .38], [/^core_case/, 0, 0, -3.7, .36], [/^reverser/, 0, 0, -5.6, .34], [/^nozzle/, 0, 0, -6.9, .36],
  [/^gear_nose|^door_nose/, 0, -3.2, 5.2, .14], [/^gear_main/, 2.2, -3.6, 0, .14]
];
export async function loadAircraft(L) {
  const [g, detail, mask, ink, fin, wing] = await Promise.all([L.gltf('aircraft.glb', 1.4e6), L.texture('skin_detail.webp', 31e4, { aniso: 16 }), L.texture('skin_mask.webp', 48e3, { aniso: 16 }), L.texture('skin_ink.webp', 27e3, { aniso: 16 }), L.texture('fin_mask.webp', 15e3), L.texture('wing.webp', 39e3, { aniso: 16 })]);
  return { gltf: g, detail, mask, ink, fin, wing };
}
export function makeAircraft(A, { livery = {} } = {}) {
  const u = { cWhite: { value: new THREE.Color('#f3f5f7') }, cNavy: { value: new THREE.Color('#0b1f3c') }, cOrange: { value: new THREE.Color('#ff5a1c') }, cIce: { value: new THREE.Color('#9fd3ff') }, glow: { value: 0 }, tMask: { value: A.mask }, tInk: { value: A.ink }, tFin: { value: A.fin } };
  for (const k in livery) u[k].value.set(livery[k]);
  const one = new THREE.DataTexture(new Uint8Array([255, 80, 0, 255]), 1, 1); one.needsUpdate = true;
  const zones = (tex, inked) => `vec4 dt=texture2D(map,vMapUv); vec3 mk=texture2D(${tex},vMapUv).rgb; vec3 cc=cWhite; cc=mix(cc,cIce,mk.b); cc=mix(cc,cOrange,mk.g); cc=mix(cc,cNavy,mk.r); ${inked ? 'float ik=texture2D(tInk,vMapUv).r; cc=mix(cc,cNavy,ik*(1.-mk.r));' : ''} diffuseColor.rgb=cc*${inked ? 'dt.r' : '1.'};`;
  const paint = (o, frag, rough) => { const m = new THREE.MeshPhysicalMaterial({ metalness: 0, roughness: .32, clearcoat: .7, clearcoatRoughness: .08, ...o }); m.onBeforeCompile = s => { Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 cWhite,cNavy,cOrange,cIce; uniform float glow; uniform sampler2D tMask,tInk,tFin;`).replace('#include <map_fragment>', frag); if (rough) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=dt.g;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.72,.42)*dt.b*glow;'); }; m.customProgramCacheKey = () => frag + rough; return m; };
  const std = o => new THREE.MeshStandardMaterial(o), dbl = { side: THREE.DoubleSide };
  const M = {
    skin: paint({ map: A.detail }, zones('tMask', true), true), fin: paint({ map: one }, zones('tFin', false), false), paint: paint({ map: one }, 'diffuseColor.rgb=cWhite;', false), accent: paint({ map: one }, 'diffuseColor.rgb=cOrange;', false), nacelle: paint({ map: one }, 'diffuseColor.rgb=cNavy;', false), nacelle2: std({ color: '#c9cdd2', metalness: .75, roughness: .34 }),
    wing: new THREE.MeshPhysicalMaterial({ map: A.wing, color: '#c3c9cf', roughness: .42, metalness: .12, clearcoat: .25, clearcoatRoughness: .3 }), metal: std({ color: '#dfe3e6', metalness: 1, roughness: .16 }), titan: std({ color: '#8d857c', metalness: 1, roughness: .36, ...dbl }), chrome: std({ color: '#ffffff', metalness: 1, roughness: .08 }),
    dark: std({ color: '#14171b', roughness: .6, metalness: .4 }), primer: std({ color: '#b9bf9c', roughness: .75, ...dbl }), edge: std({ color: '#d9dcd2', roughness: .5 }), liner: std({ color: '#5b626a', roughness: .55, metalness: .4, ...dbl }), blade: std({ color: '#5c6670', metalness: .92, roughness: .26, ...dbl }), spinner: std({ color: '#1a1d21', roughness: .35, metalness: .3 }), white: std({ color: '#ffffff', roughness: .5, ...dbl }),
    hot: std({ color: '#a4683c', metalness: .9, roughness: .4, emissive: '#ff4a10', emissiveIntensity: 0 }), hotblade: std({ color: '#b08a68', metalness: .95, roughness: .3, emissive: '#ff4a10', emissiveIntensity: 0, ...dbl }), gear: std({ color: '#cfd4d8', roughness: .42, metalness: .3 }), tyre: std({ color: '#141416', roughness: .88 }), hub: std({ color: '#b9bec4', metalness: .8, roughness: .35 }),
    floor: std({ color: '#5d6b7c', roughness: .9 }), seat: std({ color: '#12305a', roughness: .85 }), seat2: std({ color: '#e0602c', roughness: .8 }), headrest: std({ color: '#cfe6fb', roughness: .9 }), galley: std({ color: '#d5dade', roughness: .5 }), uld: std({ color: '#b7bec5', metalness: .7, roughness: .4 }),
    navL: std({ color: '#300', emissive: '#ff1510', emissiveIntensity: 4 }), navR: std({ color: '#030', emissive: '#10ff50', emissiveIntensity: 3 }), beacon: std({ color: '#400', emissive: '#ff2a12', emissiveIntensity: 0 })
  };
  M.edge.side = M.paint.side = THREE.FrontSide;
  const src = A.gltf.scene.clone(true), root = new THREE.Group(), model = src.getObjectByName('aircraft') || src; root.add(model);
  const P = {}; model.traverse(o => { if (o.isMesh) { const n = o.material.name; o.material = M[n] || M.paint; o.castShadow = true; o.receiveShadow = true; } else if (o.name) { P[o.name] = o; o.home = o.position.clone(); o.ex = null; for (const [re, x, y, z, s] of EXPLODE) if (re.test(o.name)) { o.ex = new V3(x * (/_R$/.test(o.name) ? -1 : 1), y, z); o.exs = s; break; } } });
  const parts = Object.values(P).filter(o => o.ex); const inner = ['cabin', 'cargo'].map(n => P[n]);
  const K = { root, model, P, M, u, fan: 0, flaps: 0, gear: 1, ex: 0 };
  const core = [], engineInner = /^(stators|core_case|compressor|combustor|turbine)_/; for (const n in P) if (engineInner.test(n)) core.push(P[n]);
  K.pose = ({ explode = 0, flaps = 0, gear = 1, amount = null } = {}) => {
    K.ex = explode; inner.forEach(o => o.visible = explode > .001 || K.showInner); core.forEach(o => o.visible = explode > .001 || K.showInner);
    for (const o of parts) { const t = ease(clamp((explode - o.exs * .9) / (1 - .38 * .9))), k = amount ? amount(o.name) : 1; o.position.copy(o.home).addScaledVector(o.ex, t * k); }
    for (const S of ['L', 'R']) {
      for (const [n, a] of [['flap_in_', 1], ['flap_out_', .92]]) { const f = P[n + S], q = flaps * a; f.rotation.x = -.62 * q; f.position.z += -.85 * Math.min(1, q * 1.6); f.position.y += -.30 * q; }
      for (let i = 0; i < 5; i++) { const s = P[`slat_${i}_` + S], q = Math.min(1, flaps * 1.8); s.position.z += .27 * q; s.position.y += -.13 * q; s.rotation.x = .30 * q; }
      for (let i = 0; i < 3; i++) P[`track_${i}_` + S].rotation.x = -.26 * flaps;
      P['aileron_' + S].rotation.x = -.10 * flaps;
      const g = P['gear_main_' + S], sg = S === 'L' ? 1 : -1; g.rotation.z = -sg * 1.42 * (1 - gear); g.visible = gear > .02;
      const d = P['door_nose_' + S]; d.rotation.z = sg * 1.35 * smooth(0, .3, gear);
    }
    const n = P.gear_nose; n.rotation.x = -1.6 * (1 - gear); n.visible = gear > .02;
  };
  K.roll = a => { P.wheel_nose.rotation.x = a * 1.54; P.wheel_main_L.rotation.x = P.wheel_main_R.rotation.x = a; };
  K.spin = d => { K.fan += d; P.fan_L.rotation.z = P.fan_R.rotation.z = -K.fan; P.compressor_L.rotation.z = P.compressor_R.rotation.z = P.turbine_L.rotation.z = P.turbine_R.rotation.z = -K.fan * 1.7; };
  K.env = (t, i = 1) => { for (const k in M) { M[k].envMap = t; M[k].envMapIntensity = i; } };
  K.pose(); return K;
}
export const GROUND = -3.74;   // wheel contact height below the aircraft origin
// a light copy for parked and background traffic: exterior only
export function lite(K) { const drop = /^(seats|floor|galleys|containers|stators|core_case|compressor|combustor|turbine|cabin|cargo|slat|antennas)/; const kill = []; K.model.traverse(o => { if (drop.test(o.name) && !o.isMesh) kill.push(o); }); kill.forEach(o => o.visible = false); K.pose = () => { }; return K; }
