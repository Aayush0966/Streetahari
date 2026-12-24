"""AERIS airliner: a parametric narrowbody twin, built as separable parts.
Units are metres. Station s runs nose (0) to tail (37.57). In the exported file +Z is the nose,
+Y is up. Run: python3 aircraft.py out.glb"""
import sys, math, numpy as np, bpy
from scipy.interpolate import PchipInterpolator as P

CG = 16.6
L = 37.57
def col(a, i): return np.array([r[i] for r in a], float)
TOP = [(0,-.55),(.06,-.30),(.2,-.08),(.5,.17),(1,.45),(1.55,.72),(2.1,1.08),(2.7,1.46),(3.4,1.76),(4.3,1.95),(5.4,2.04),(6.8,2.07),(26,2.07),(30,2.03),(34,1.83),(36.6,1.55),(L,1.38)]
BOT = [(0,-.55),(.06,-.80),(.2,-1.0),(.5,-1.24),(1,-1.48),(2,-1.76),(3,-1.92),(4.5,-2.04),(6,-2.07),(23,-2.07),(25,-1.98),(27.5,-1.6),(30,-1.02),(33,-.2),(36,.62),(L,.98)]
HW  = [(0,0),(.06,.27),(.2,.5),(.5,.8),(1,1.12),(2,1.53),(3,1.78),(4,1.905),(5.2,1.965),(6.4,1.975),(24,1.975),(27,1.87),(30,1.52),(33,1.02),(36,.45),(L,.2)]
def mk(t):
    f = P(np.sqrt(col(t,0)), col(t,1)); return lambda s: f(np.sqrt(np.clip(s,0,L)))
top, bot, hw = mk(TOP), mk(BOT), mk(HW)

def fus(s, th, inset=0.0):
    """Point on the fuselage; th=0 at the crown, positive toward port (+X)."""
    t, b, w = top(s)-inset, bot(s)+inset, hw(s)-inset
    m, r = (t+b)/2, (t-b)/2
    return np.stack([np.maximum(w,0.001)*np.sin(th), m+r*np.cos(th), CG-np.broadcast_to(s, np.shape(th)+() if np.ndim(s)==0 else np.shape(s))], -1)

bpy.ops.wm.read_factory_settings(use_empty=True)
CLOSED = ('nose','crown','belly','tail','seats','floor','galleys','containers','strut','nav','pylon','fairing')
MATS = {}
def mat(n):
    if n not in MATS:
        m = bpy.data.materials.new(n); MATS[n] = m
    return MATS[n]

def to_b(v):  # three (x,y,z) -> blender (x,-z,y)
    v = np.asarray(v, float); return np.stack([v[...,0], -v[...,2], v[...,1]], -1)

def obj(name, verts, faces, m, uv=None, parent=None, origin=(0,0,0), angle=32, mi=None):
    o3 = np.array(origin, float)
    me = bpy.data.meshes.new(name)
    me.from_pydata(to_b(np.asarray(verts)-o3).tolist(), [], [list(map(int,f)) for f in faces])
    ms = m if isinstance(m, (list,tuple)) else [m]
    for x in ms: me.materials.append(mat(x))
    if mi is not None:
        for p, k in zip(me.polygons, mi): p.material_index = int(k)
    if uv is not None:
        l = me.uv_layers.new(name='UVMap')
        for lp in me.loops: l.data[lp.index].uv = uv[lp.vertex_index]
    if name.startswith(CLOSED):
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    me.validate(); me.update()
    pv = empty(name, o3, parent); ob = bpy.data.objects.new(name+'_m', me); bpy.context.collection.objects.link(ob); ob.parent = pv; ob['o3'] = o3.tolist()
    me.shade_smooth()
    try: me.set_sharp_from_angle(angle=math.radians(angle))
    except Exception as e: print('sharp', e)
    return pv
def empty(name, origin, parent=None):
    ob = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(ob)
    po = np.array(parent['o3']) if parent else np.zeros(3)
    ob.location = to_b(np.array(origin,float)-po); ob['o3'] = list(map(float,origin))
    if parent: ob.parent = parent
    return ob

class G:
    """Accumulates geometry for one mesh."""
    def __init__(s): s.v, s.f, s.uv, s.mi, s.n = [], [], [], [], 0
    def grid(s, pts, cu=False, cv=False, uv=None, flip=False, m=0):
        a, b = pts.shape[:2]; s.v.append(pts.reshape(-1,3))
        s.uv.append((uv if uv is not None else np.zeros((a,b,2))).reshape(-1,2))
        for i in range(a if cu else a-1):
            for j in range(b if cv else b-1):
                q = [i*b+j, i*b+(j+1)%b, ((i+1)%a)*b+(j+1)%b, ((i+1)%a)*b+j]
                q = [x+s.n for x in q]; s.f.append(q[::-1] if flip else q); s.mi.append(m)
        s.n += a*b; return s
    def cap(s, ring, flip=False, m=0, uv=None):
        k = len(ring); s.v.append(np.asarray(ring)); s.uv.append(np.zeros((k,2)) if uv is None else uv)
        f = [i+s.n for i in range(k)]; s.f.append(f[::-1] if flip else f); s.mi.append(m); s.n += k; return s
    def lathe(s, prof, c=(0,0,0), axis='z', seg=48, m=0, flip=False, a0=0, a1=2*np.pi):
        full = abs(a1-a0-2*np.pi) < 1e-6
        th = np.linspace(a0, a1, seg, endpoint=not full); prof = np.asarray(prof, float)
        z, r = prof[:,0][:,None], prof[:,1][:,None]
        x, y, zz = r*np.cos(th), r*np.sin(th), np.broadcast_to(z, (len(prof), len(th)))
        p = {'z':(x,y,zz), 'x':(zz,x,y), 'y':(y,zz,x)}[axis]
        return s.grid(np.stack(p,-1)+np.array(c), cv=full, m=m, flip=not flip)
    def tube(s, a, b, r, r2=None, seg=14, m=0):
        a, b = np.array(a,float), np.array(b,float); d = b-a; d /= np.linalg.norm(d); r2 = r if r2 is None else r2
        h = np.array([1,0,0]) if abs(d[0])<.8 else np.array([0,1,0]); u = np.cross(d,h); u/=np.linalg.norm(u); w = np.cross(d,u)
        th = np.linspace(0,2*np.pi,seg,endpoint=False)[:,None]; c = np.cos(th)*u+np.sin(th)*w
        A, B = a+c*r, b+c*r2
        s.grid(np.stack([A,B]), cv=True, m=m); s.cap(A, m=m); s.cap(B, flip=True, m=m); return s
    def box(s, c, d, m=0, R=None):
        c, d = np.array(c,float), np.array(d,float)/2
        q = np.array([[x,y,z] for x in (-1,1) for y in (-1,1) for z in (-1,1)])*d
        if R is not None: q = q@R.T
        q = q+c
        for f in ([0,1,3,2],[4,6,7,5],[0,4,5,1],[2,3,7,6],[0,2,6,4],[1,5,7,3]): s.cap(q[f], m=m)
        return s
    def obj(s, name, m, **k):
        return obj(name, np.concatenate(s.v), s.f, m, uv=np.concatenate(s.uv), mi=s.mi, **k)

root = empty('aircraft', (0,0,0))

# ---------------------------------------------------------------- fuselage
SPLIT = 1.84  # angle from the crown where crown and belly shells meet (just under the windows)
def shell(name, s0, s1, a0, a1, ns, na, closed=False, inner=True, thick=.075):
    ss = np.linspace(s0**.5, s1**.5, ns)**2 if s0 == 0 else np.linspace(s0, s1, ns)
    th = np.linspace(a0, a1, na)
    S, T = np.meshgrid(ss, th, indexing='ij')
    g = G(); uv = np.stack([S/L, T/(2*np.pi)+.5], -1)
    out = fus(S, T); g.grid(out, uv=uv, flip=True)
    if inner:
        I = fus(S, T, thick); g.grid(I, m=1)
        for i, fl in ((0,False),(-1,True)): g.grid(np.stack([out[i], I[i]]), m=2, flip=fl)
        if not closed:
            for j, fl in ((0,True),(-1,False)): g.grid(np.stack([out[:,j], I[:,j]]), m=2, flip=fl)
    return g.obj(name, ['skin','primer','edge'], parent=root, origin=(0, 0, CG-(s0+s1)/2))
pi = math.pi
shell('nose', 0, 5.25, -pi, pi, 46, 73, closed=True)
for n, a, b in (('fwd',5.25,12.2),('mid',12.2,19.2),('aft',19.2,27.0)):
    shell('crown_'+n, a, b, -SPLIT, SPLIT, 15, 49)
    shell('belly_'+n, a, b, SPLIT, 2*pi-SPLIT, 15, 33)
t = shell('tail', 27.0, 36.75, -pi, pi, 40, 65, closed=True)
g = G(); S,T = np.meshgrid(np.linspace(36.75,L,8), np.linspace(-pi,pi,33), indexing='ij'); pp = fus(S,T); g.grid(pp, flip=True)
g.cap(fus(np.full(33,L),np.linspace(-pi,pi,33))[:-1], m=1, flip=False); g.obj('apu', ['metal','dark'], parent=root, origin=(0,1.2,CG-37))

# belly fairing
ss = np.linspace(10.2, 22.4, 40); th = np.linspace(pi*.52, pi*1.48, 41); S,T = np.meshgrid(ss,th,indexing='ij')
k = np.clip(np.sin((S-10.2)/12.2*pi),0,1)**.55
rx = 1.98+.30*k; ry = 2.07+.42*k; n = 2+1.0*k
sx, cy = np.sin(T), np.cos(T)
X = rx*np.sign(sx)*np.abs(sx)**(2/n); Y = ry*np.sign(cy)*np.abs(cy)**(2/n)
edge = np.clip(1-np.abs(T-pi)/(pi*.48),0,1)**.3
X = X*(.90+.10*np.minimum(1,edge*1.4))
G().grid(np.stack([X,Y,CG-S],-1), flip=True).obj('fairing', 'paint', parent=root, origin=(0,-2,CG-16.3))

# ---------------------------------------------------------------- lifting surfaces
def foil(xc, tc, camber=.018):
    x = np.clip(xc,0,1); t = 5*tc*(.2969*np.sqrt(x)-.126*x-.3516*x**2+.2843*x**3-.1036*x**4)
    c = camber*np.sin(pi*x**1.25)*1.0 + .008*np.sin(2*pi*x)*-1
    return c+t, c-t
def cosp(a,b,n): return a+(b-a)*(1-np.cos(np.linspace(0,pi,n)))/2
WX = np.array([0,1.98,6.4,16.9]); 
wLE = P(WX,[11.0,12.15,14.45,19.95]); wCH = lambda x: np.interp(x,WX,[7.5,6.35,4.05,1.55]); wLEl = lambda x: np.interp(x,WX,[11.0,12.15,14.45,19.95])
wY = lambda x: -1.32+.088*np.maximum(x-1.5,0)+.0032*np.maximum(x-1.5,0)**2
wTC = lambda x: np.interp(x,WX,[.155,.15,.122,.108]); wTW = lambda x: np.radians(np.interp(x,WX,[4.2,3.6,1.2,-1.2]))
def wpt(x, xc, yc):
    c, a = wCH(x), wTW(x); px, py = (xc-.3)*c, yc*c
    s = wLEl(x)+.3*c + px*np.cos(a)+py*np.sin(a); y = wY(x) - px*np.sin(a)+py*np.cos(a)
    return np.stack([np.broadcast_to(x,np.shape(s)), y, CG-s], -1)
def loop_full(x):
    a = cosp(0,1,26); u,l = foil(a, wTC(x)); xc = np.r_[a[::-1], a[1:]]; yc = np.r_[u[::-1], l[1:]]; return xc, yc
def loop_main(x):
    a = cosp(0,.88,24); b = cosp(0,.70,24); u,_ = foil(a,wTC(x)); _,l = foil(b,wTC(x))
    ue = foil(np.array([.88]),wTC(x))[0][0]
    cx = np.array([.82,.76,.72]); cu = foil(cx,wTC(x))[0]-.006
    return np.r_[a[::-1], b[1:], cx[::-1]], np.r_[u[::-1], l[1:], cu[::-1]]
def loop_flap(x, x0=.715, x1=1.0):
    d = cosp(0,1,14); a = x0+(x1-x0)*d; U,Lw = foil(a,wTC(x)); 
    h = (U-Lw); top_ = np.where(d<.5, Lw+h*np.clip(.18+1.15*np.sqrt(d),0,.96), U-.0015); top_[0]=Lw[0]+h[0]*.18
    return np.r_[a[::-1],a[1:]], np.r_[top_[::-1],Lw[1:]]
def mir(p, side): p = p.copy(); p[...,0] *= side; return p
def wuv(p): return np.stack([np.abs(p[...,0])/18.5, (CG-p[...,2]-10)/14], -1)
def loft(name, xs, loop, side, m, parent, origin=None, ptf=wpt):
    R = np.stack([ptf(x, *loop(x)) for x in xs]); R = mir(R, side); g = G()
    g.grid(R, cv=True, flip=side<0, uv=wuv(R)); g.cap(R[0], flip=side>0, uv=wuv(R[0])); g.cap(R[-1], flip=side<0, uv=wuv(R[-1]))
    o = R.reshape(-1,3).mean(0) if origin is None else np.array(origin)*np.array([side,1,1])
    return g.obj(name, m, parent=parent, origin=o, angle=38)

for side, S_ in ((1,'L'),(-1,'R')):
    W = empty('wing_'+S_, (side*1.9,-1.2,CG-15.5), root)
    loft('wbox_a_'+S_, np.linspace(.6,1.98,4), loop_full, side, 'wing', W)
    loft('wbox_b_'+S_, np.linspace(1.98,6.34,9), loop_main, side, 'wing', W)
    loft('wbox_c_'+S_, np.linspace(6.34,13.2,13), loop_main, side, 'wing', W)
    loft('wbox_d_'+S_, np.linspace(13.2,13.3,2), loop_full, side, 'wing', W)
    loft('wbox_e_'+S_, np.linspace(13.3,16.5,8), loop_main, side, 'wing', W)
    # tip and sharklet: one continuous sweep that curls upward
    rings=[]; xc,yc = None,None
    a = cosp(0,1,26); 
    for q in np.linspace(0,1,24):
        if q < .18:
            x = 16.5+.4*q/.18; xx,yy = loop_full(x); rings.append(wpt(x,xx,yy)); continue
        e = (q-.18)/.82; ang = np.radians(82)*min(1,e/.42)**1.15
        base = rings[-1]
        rings.append((e,ang))
    pos = np.array([16.9, wY(16.9), 0.]); sLE = 19.95; prev=.0; out=[]; aprev=np.arctan(.088+.0064*15.4)
    for r in rings:
        if isinstance(r, tuple):
            e,ang = r; ds = 2.95*(e-prev); prev = e; ang=max(ang,aprev)
            pos = pos+np.array([np.cos(ang)*ds, np.sin(ang)*ds, 0]); sLE += ds*(.52+.42*e); c = 1.55-(1.55-.52)*e**.9
            u,l = foil(a,.10-.02*e,.01); xx = np.r_[a[::-1],a[1:]]; yy = np.r_[u[::-1],l[1:]]
            nrm = np.array([-np.sin(ang), np.cos(ang)])
            out.append(np.stack([pos[0]+nrm[0]*yy*c, pos[1]+nrm[1]*yy*c, CG-(sLE+xx*c)],-1))
        else: out.append(r)
    R = mir(np.stack(out), side); g = G(); g.grid(R, cv=True, flip=side<0, uv=wuv(R)); g.cap(R[-1], flip=side<0); 
    mi = [1 if i//(R.shape[1]) >= 9 else 0 for i in range(len(g.f)-1)]+[1]; g.mi = mi
    g.obj('sharklet_'+S_, ['wing','accent'], parent=W, origin=(side*16.5,wY(16.5),CG-20.4), angle=50)
    # movables, origins on their hinge lines
    def hinge(x, xc, dy=-.05): p = wpt(x, np.array(xc), np.array(dy)); return p
    loft('flap_in_'+S_, np.linspace(2.03,6.28,8), loop_flap, side, 'wing', W, origin=hinge(4.1,.72))
    loft('flap_out_'+S_, np.linspace(6.40,13.14,11), loop_flap, side, 'wing', W, origin=hinge(9.8,.72))
    loft('aileron_'+S_, np.linspace(13.36,16.44,6), loop_flap, side, 'wing', W, origin=hinge(14.9,.74,.0))
    def loop_slat(x):
        d = cosp(0,1,12); a1 = .145*d; a2=.055*d; k=.006; u,_ = foil(a1,wTC(x)); _,l = foil(a2,wTC(x))
        ix = np.array([.10,.05,.028]); iu = foil(ix,wTC(x)); im = iu[0]*.72+iu[1]*.28
        return np.r_[a1[::-1]-k, a2[1:]-k, ix[::-1]], np.r_[u[::-1]+k*.55, l[1:]-k*.4, im[::-1]]
    for i,(x0,x1) in enumerate(((2.5,5.15),(6.5,8.95),(9.0,11.45),(11.5,13.95),(14.0,16.4))):
        loft(f'slat_{i}_'+S_, np.linspace(x0,x1,5), loop_slat, side, 'metal', W)
    # flap track fairings
    for i,x in enumerate((4.7,8.6,12.0)):
        ln = (3.2,2.7,2.2)[i]; r=(.24,.2,.165)[i]; s0 = wLEl(x)+wCH(x)*.56; t_=np.linspace(0,1,22)
        rr = r*np.clip(np.sin(pi*t_**.72),0,1)**.62; rr[0]=rr[-1]=.004; g=G(); th=np.linspace(0,2*pi,18,endpoint=False)
        yy = wY(x)-.30*(1-t_*.55)-np.array([.10,.08,.05])[i]
        pts = np.stack([x+rr[:,None]*.62*np.cos(th), yy[:,None]+rr[:,None]*1.15*np.sin(th), np.broadcast_to((CG-s0-ln*t_)[:,None],(22,18))],-1)
        g.grid(mir(pts,side), cv=True, flip=side>0).obj(f'track_{i}_'+S_,'paint',parent=W,origin=(side*x,wY(x)-.3,CG-s0-ln/2))
    # nav light
    G().box((side*17.02,wY(16.9)+.05,CG-20.1),(.10,.07,.32)).obj('nav_'+S_, 'nav'+S_, parent=W, origin=(side*17.02,wY(16.9)+.05,CG-20.1))

# tailplane and fin
def simple_wing(name, st, loopx0, loopx1, side, m, parent, vertical=False, origin=None, n=9, uvf=None):
    a = cosp(loopx0,loopx1,18); st=np.array(st,float); rings=[]
    for q in np.linspace(0,1,n):
        x,le,c,y,tc = [np.interp(q,np.linspace(0,1,len(st)),st[:,i]) for i in range(5)]
        u,l = foil(a,tc,0); xx=np.r_[a[::-1],a[1:]]; yy=np.r_[u[::-1],l[1:]]
        if vertical: rings.append(np.stack([-yy*c, np.full_like(xx,x), CG-(le+xx*c)],-1))
        else: rings.append(np.stack([np.full_like(xx,x), y+yy*c, CG-(le+xx*c)],-1))
    R=np.stack(rings); R = R if vertical else mir(R,side); fl = side<0 and not vertical
    uv = (lambda p: np.stack([(CG-p[...,2]-28)/11,(p[...,1]-1)/7.5],-1)) if vertical else wuv
    g=G(); g.grid(R,cv=True,flip=fl,uv=uv(R)); g.cap(R[0],flip=not fl,uv=uv(R[0])); g.cap(R[-1],flip=fl,uv=uv(R[-1]))
    return g.obj(name,m,parent=parent,origin=R.reshape(-1,3).mean(0) if origin is None else origin,angle=40)
F = empty('fin', (0,2,CG-33), root)
fs = [(1.45,29.6,6.35,0,.11),(2.3,30.95,5.45,0,.11),(8.0,35.25,2.05,0,.10)]
simple_wing('fin_body', fs, 0, .70, 1, 'fin', F, True, n=22)
simple_wing('rudder', [(2.15,30.75,5.6,0,.11),(7.9,35.17,2.1,0,.10)], .708, 1, 1, 'fin', F, True, origin=(0,4.6,CG-36.0), n=14)
for side,S_ in ((1,'L'),(-1,'R')):
    H = empty('stab_'+S_, (side*1.2,1.15,CG-34), root)
    hs = [(.25,31.7,4.25,1.0,.10),(6.22,35.35,1.42,1.62,.09)]
    simple_wing('stab_body_'+S_, hs, 0, .72, side, 'wing', H)
    simple_wing('elevator_'+S_, [(.95,32.13,3.92,1.07,.10),(6.1,35.28,1.45,1.61,.09)], .73, 1, side, 'wing', H)

# ---------------------------------------------------------------- engines (fan axis at the origin, inlet toward +Z)
def blades(g, n, r0, r1, z, chord0, chord1, tw0, tw1, thick=.018, m=0, sweep=.0, nr=7, phase=0):
    rs=np.linspace(0,1,nr); d=cosp(0,1,8)
    for k in range(n):
        a=2*pi*k/n+phase; R=[]
        for q in rs:
            r=r0+(r1-r0)*q; c=chord0+(chord1-chord0)*q; tw=np.radians(tw0+(tw1-tw0)*q)
            t=thick*np.sqrt(np.clip(d*(1-d)*4,0,1))*(1-.55*q); cam=.10*c*np.sin(pi*d)
            u=np.r_[d[::-1],d[1:-1]]-.5; w=np.r_[(cam+t)[::-1],(cam-t)[1:-1]]
            px=u*c*np.sin(tw)+w*np.cos(tw); pz=-u*c*np.cos(tw)+w*np.sin(tw)+sweep*np.sin(q*pi)*c
            an=a+px/max(r,.05); R.append(np.stack([r*np.cos(an),r*np.sin(an),z+pz],-1))
        g.grid(np.stack(R),cv=True,m=m,flip=True)
        g.cap(R[-1],m=m)
def engine(side,S_):
    ex,ey,es = side*5.75,-2.42,11.95  # inlet lip station
    o=np.array([ex,ey,CG-es-1.0]); E=empty('engine_'+S_,o,root); off=np.array([0,0,1.0])
    def ob(g,name,m,**k):
        for i in range(len(g.v)): g.v[i]=g.v[i]+o
        return g.obj(name,m,parent=E,origin=o,**k)
    # inlet cowl with a polished lip
    t=np.linspace(-pi/2,pi/2,16)
    lipo=np.stack([.98+.10*np.cos(t)-.02, 1.10+.105*np.sin(t)+.0],-1)      # z, r (inner to outer)
    lip=np.r_[[[.70,1.0]],lipo,[[.66,1.265]]]
    g=G(); g.lathe(lip,seg=72,flip=True); ob(g,'inlet_lip_'+S_,'metal',angle=60)
    g=G(); g.lathe([(.66,1.265),(.45,1.305),(.2,1.335),(-.05,1.35)],seg=72,flip=True); g.lathe([(.70,1.0),(.5,.985),(.2,.985),(-.05,.985)],seg=72,m=1); ob(g,'inlet_cowl_'+S_,['nacelle','liner'],angle=60)
    g=G(); g.lathe([(-.05,1.35),(-.5,1.352),(-1.0,1.33),(-1.45,1.29)],seg=72,flip=True); g.lathe([(-.05,.985),(-.5,1.0),(-1.0,1.04),(-1.45,1.06)],seg=72,m=1); ob(g,'fan_cowl_'+S_,['nacelle','liner'],angle=60)
    g=G(); g.lathe([(-1.45,1.29),(-2.0,1.21),(-2.6,1.08),(-3.05,.965)],seg=72,flip=True); g.lathe([(-1.45,1.06),(-2.0,1.05),(-2.6,1.0),(-3.05,.945)],seg=72,m=1); g.lathe([(-3.05,.945),(-3.05,.965)],seg=72); ob(g,'reverser_'+S_,['nacelle','liner'],angle=60)
    # fan
    fan=empty('fan_'+S_,o,E)
    g=G(); blades(g,18,.30,.965,-.05,.30,.46,28,62,.026,sweep=.12,nr=10); g.lathe([(.46,.002),(.42,.06),(.32,.14),(.16,.235),(0,.29),(-.25,.32),(-.3,.0)],seg=40,m=1,flip=True)
    # spinner spiral
    q=np.linspace(0,1,26); a=q*4.6; z=.40-.34*q; r=np.interp(z,[0,.16,.32,.42,.46],[.29,.235,.14,.06,.0])+.004; wd=.035*np.sin(pi*q)**.5+.002
    A=np.stack([r*np.cos(a),r*np.sin(a),z],-1); r2=np.interp(z-wd,[0,.16,.32,.42,.46],[.29,.235,.14,.06,.0])+.004; B=np.stack([r2*np.cos(a+.10),r2*np.sin(a+.10),z-wd],-1); g.grid(np.stack([A,B]),m=2); g.grid(np.stack([A,B]),m=2,flip=True)
    for i in range(len(g.v)): g.v[i]=g.v[i]+o
    g.obj('fan_rotor_'+S_,['blade','spinner','white'],parent=fan,origin=o,angle=40)
    # stators + core
    g=G(); blades(g,34,.60,1.02,-.85,.26,.26,12,12,.012,nr=3); ob(g,'stators_'+S_,'metal',angle=40)
    g=G(); g.lathe([(-.42,.52),(-.55,.60),(-1.0,.62),(-1.5,.60),(-2.1,.56),(-2.7,.53),(-3.15,.50)],seg=56,flip=True); ob(g,'core_case_'+S_,'nacelle2',angle=50)
    comp=G(); comp.lathe([(-.40,.20),(-.5,.26),(-1.6,.34),(-1.6,.0)],seg=40,m=0,flip=True)
    for i in range(9): z=-.52-.115*i; blades(comp,34,.27+.007*i,.50-.012*i,z,.07,.06,35,45,.006,m=1,nr=3,phase=i*.07)
    ob(comp,'compressor_'+S_,['dark','blade'],angle=40)
    cb=G(); cb.lathe([(-1.62,.30),(-1.68,.44),(-1.85,.48),(-2.05,.45),(-2.12,.34),(-2.05,.27),(-1.75,.26),(-1.62,.30)],seg=48,flip=True); 
    for k in range(18): an=2*pi*k/18; cb.tube((.46*math.cos(an),.46*math.sin(an),-1.72),(.53*math.cos(an),.53*math.sin(an),-1.66),.022,m=1)
    ob(cb,'combustor_'+S_,['hot','metal'],angle=50)
    tb=G(); tb.lathe([(-2.15,.0),(-2.15,.22),(-2.9,.24),(-3.0,.0)],seg=40,flip=True)
    for i in range(6): blades(tb,44,.22,.40+.016*i,-2.22-.125*i,.075,.07,-40,-52,.007,m=1,nr=3,phase=i*.05)
    ob(tb,'turbine_'+S_,['dark','hotblade'],angle=40)
    nz=G(); nz.lathe([(-3.15,.50),(-3.5,.46),(-3.85,.405)],seg=56,flip=True); nz.lathe([(-3.15,.47),(-3.5,.44),(-3.85,.395)],seg=56); nz.lathe([(-3.85,.395),(-3.85,.405)],seg=56)
    nz.lathe([(-3.05,.26),(-3.5,.25),(-3.9,.17),(-4.3,.05),(-4.42,.002)],seg=40,flip=True,m=1); ob(nz,'nozzle_'+S_,['titan','titan'],angle=50)
    # pylon
    prof=[(11.95+1.05,-1.10,-1.30),(13.4,-.80,-1.50),(14.3,-.70,-1.62),(15.5,-.98,-1.82),(16.6,-1.10,-1.72),(17.6,-1.12,-1.35)]
    xs=np.array(prof); g=G(); r=[]
    for i,(s,t_,b_) in enumerate(xs):
        w=(.05,.17,.21,.21,.15,.03)[i]; r.append(np.array([[-w,b_,CG-s],[-w,(t_+b_)/2,CG-s],[-w*.7,t_,CG-s],[w*.7,t_,CG-s],[w,(t_+b_)/2,CG-s],[w,b_,CG-s]])+np.array([ex,0,0]))
    R=np.stack(r); g.grid(R,cv=True); g.cap(R[0],flip=True); g.cap(R[-1]); g.obj('pylon_'+S_,'paint',parent=root,origin=(ex,-1.2,CG-15),angle=35)
engine(1,'L'); engine(-1,'R')

# ---------------------------------------------------------------- landing gear
GY=-3.74
def wheel(g,c,r,w,tm=0,hm=1):
    p=[(-w*.30,r*.60),(-w*.46,r*.66),(-w*.5,r*.80),(-w*.44,r*.93),(-w*.26,r*.992),(-w*.24,r*.975),(-w*.20,r*1.0),(-w*.03,r*1.0),(0,r*.98),(w*.03,r*1.0),(w*.2,r*1.0),(w*.24,r*.975),(w*.26,r*.992),(w*.44,r*.93),(w*.5,r*.80),(w*.46,r*.66),(w*.30,r*.60)]
    g.lathe(p,c,axis='x',seg=40,m=tm,flip=False)
    for sg in(-1,1): g.lathe([(sg*w*.30,r*.62),(sg*w*.34,r*.52),(sg*w*.18,r*.42),(sg*w*.20,r*.16),(sg*w*.42,r*.13),(sg*w*.42,.001)],c,axis='x',seg=28,m=hm,flip=sg<0)
ns=5.07; P0=(0,-1.45,CG-ns)
N=empty('gear_nose',P0,root); g=G(); ay=GY+.38
g.tube((0,-1.35,CG-ns),(0,-2.75,CG-ns-.02),.105); g.tube((0,-2.7,CG-ns-.02),(0,ay,CG-ns-.04),.065,m=1); g.tube((-.32,ay,CG-ns-.04),(.32,ay,CG-ns-.04),.05)
g.tube((0,-2.55,CG-ns),(0,-1.5,CG-ns+1.15),.05); g.tube((-.12,-2.2,CG-ns),(-.12,-2.35,CG-ns+.16),.075); g.tube((.12,-2.2,CG-ns),(.12,-2.35,CG-ns+.16),.075)
g.tube((0,-2.75,CG-ns-.1),(0,-3.0,CG-ns-.3),.03); g.tube((0,-3.0,CG-ns-.3),(0,ay+.05,CG-ns-.1),.03)
g.obj('strut_nose',['gear','chrome'],parent=N,origin=P0,angle=40)
g=G(); [wheel(g,(x,ay,CG-ns-.04),.38,.22) for x in(-.25,.25)]; g.obj('wheel_nose',['tyre','hub'],parent=N,origin=(0,ay,CG-ns-.04),angle=40)
for sd in(-1,1):
    S=np.linspace(4.2,6.6,8); a=np.linspace(pi,pi-sd*.27,5); SS,A=np.meshgrid(S,a,indexing='ij'); p=fus(SS,A,-.012); g=G(); g.grid(p,flip=sd>0); g.grid(p-np.array([0,-.03,0]),flip=sd<0,m=1)
    g.obj('door_nose_'+('L'if sd>0 else'R'),['paint','primer'],parent=root,origin=p[0,-1]*[1,1,0]+[0,0,CG-5.4])
ms=17.75
for side,S_ in((1,'L'),(-1,'R')):
    P0=(side*3.7,-1.55,CG-ms); M=empty('gear_main_'+S_,P0,root); g=G(); wy=GY+.585; X=side*3.795
    g.tube((side*3.7,-1.3,CG-ms),(X,-2.7,CG-ms),.16); g.tube((X,-2.65,CG-ms),(X,wy,CG-ms),.095,m=1); g.tube((X-.55,wy,CG-ms),(X+.55,wy,CG-ms),.08)
    g.tube((X,-2.45,CG-ms),(side*2.25,-1.55,CG-ms+.1),.065); g.tube((X,-1.75,CG-ms),(side*3.75,-1.5,CG-ms+.75),.05)
    g.tube((X,-2.6,CG-ms-.14),(X,-2.86,CG-ms-.42),.038); g.tube((X,-2.86,CG-ms-.42),(X,wy+.08,CG-ms-.12),.038)
    g.box((side*4.03,-2.05,CG-ms),(.03,1.35,.95),m=2); g.tube((X,-1.9,CG-ms+.17),(X,wy,CG-ms+.13),.014,m=1)
    g.obj('strut_main_'+S_,['gear','chrome','paint'],parent=M,origin=P0,angle=40)
    g=G(); [wheel(g,(X+d,wy,CG-ms),.585,.41) for d in(-.46,.46)]; g.obj('wheel_main_'+S_,['tyre','hub'],parent=M,origin=(X,wy,CG-ms),angle=40)

# ---------------------------------------------------------------- cabin and hold
C=empty('cabin',(0,-.55,0),root)
g=G(); g.box((0,-.62,CG-15.9),(3.52,.07,21.6)); 
for s in np.arange(5.6,26.7,.53): g.box((0,-.72,CG-s),(3.45,.13,.05),m=1)
g.obj('floor',['floor','primer'],parent=C,origin=(0,-.62,CG-15.9))
g=G()
def seat(g,x,s,m):
    z=CG-s; c,sn=math.cos(-.22),math.sin(-.22); R=np.array([[1,0,0],[0,c,-sn],[0,sn,c]])
    g.box((x,-.17,z),(.43,.12,.46),m=m); g.box((x,.17,z-.24),(.43,.66,.10),m=m,R=R); g.box((x,.49,z-.32),(.29,.17,.11),m=2,R=R); g.box((x-.235,-.02,z-.02),(.045,.05,.36),m=3)
rows=np.arange(6.6,26.2,.79)
for i,s in enumerate(rows):
    if 14.9<s<15.6: continue
    for sd in(-1,1):
        for k in(0,1,2):
            if i<2 and k==1: continue
            seat(g,sd*(.56+.485*k),s,1 if i<2 else 0)
        g.box((sd*1.04,-.42,CG-s),(1.3,.05,.05),m=3); g.box((sd*.8,-.5,CG-s),(.05,.2,.3),m=3); g.box((sd*1.3,-.5,CG-s),(.05,.2,.3),m=3)
g.obj('seats',['seat','seat2','headrest','gear'],parent=C,origin=(0,-.2,CG-15.9))
g=G()
for s in(5.75,26.6):
    for sd in(-1,1): g.box((sd*1.05,.35,CG-s),(1.0,1.85,.75))
g.obj('galleys','galley',parent=C,origin=(0,.3,CG-15.9))
CA=empty('cargo',(0,-1.35,0),root); g=G()
for s in(7.2,8.85,10.5,20.4,22.05,23.7):
    z=CG-s; w,h,d=1.05,.55,1.48/2
    pr=np.array([[-.72,-h],[.72,-h],[w+.08,-.12],[w+.08,h],[-w-.08,h],[-w-.08,-.12]]); A=np.c_[pr,np.full(6,z+d)]+[0,-1.33,0]; B=np.c_[pr,np.full(6,z-d)]+[0,-1.33,0]
    g.grid(np.stack([A,B]),cv=True); g.cap(A,flip=False); g.cap(B,flip=True)
    for q in(-.5,.5): g.box((q*1.5,-1.3,z+d+.01),(.04,1.0,.03),m=1); g.box((q*1.5,-1.3,z-d-.01),(.04,1.0,.03),m=1)
    g.box((0,-1.33+h-.03,z+d+.01),(2.2,.05,.03),m=1); g.box((0,-1.33+h-.03,z-d-.01),(2.2,.05,.03),m=1)
g.obj('containers',['uld','gear'],parent=CA,origin=(0,-1.33,CG-15))
# antennas and beacons
g=G(); 
for s,y,h in((8.5,2.07,.30),(14,2.07,.26),(21.5,2.07,.34)):
    A=np.array([[-.012,y-.03,CG-s],[.012,y-.03,CG-s],[.012,y-.03,CG-s-.38],[-.012,y-.03,CG-s-.38]]); B=np.array([[-.008,y+h,CG-s-.22],[.008,y+h,CG-s-.22],[.008,y+h,CG-s-.42],[-.008,y+h,CG-s-.42]]); g.grid(np.stack([A,B]),cv=True); g.cap(B)
g.obj('antennas','paint',parent=root,origin=(0,2.1,0))
G().lathe([(2.06,.09),(2.12,.085),(2.16,.05),(2.175,.001)],(0,0,CG-15.6),axis='y',seg=16,flip=True).obj('beacon','beacon',parent=root,origin=(0,2.1,CG-15.6))

# fix any inverted closed shells is unnecessary: windings are explicit above
if __name__ == '__main__':
    out = sys.argv[1]
    if len(sys.argv) > 2:                                  # light exterior-only copy for parked and passing traffic
        drop = ('seats','floor','galleys','containers','stators','core_case','compressor','combustor','turbine','door_nose','antennas','slat')
        for o in list(bpy.data.objects):
            if o.name.startswith(drop): bpy.data.objects.remove(o)
        bpy.context.view_layer.update(); by = {}
        for o in [o for o in bpy.data.objects if o.type == 'MESH']:
            co = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices]); uvl = o.data.uv_layers[0].data; sharp = [e.use_edge_sharp for e in o.data.edges]
            nrm = o.data.corner_normals
            for p in o.data.polygons:
                b = by.setdefault(o.data.materials[p.material_index].name, ([], [], [], [])); k = len(b[0])
                for li in p.loop_indices: b[0].append(co[o.data.loops[li].vertex_index]); b[2].append(uvl[li].uv[:]); b[3].append(nrm[li].vector[:])
                b[1].append(list(range(k, k+len(p.loop_indices))))
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        for n, (v, f, uv, nr) in by.items():
            if n in ('primer','edge','liner'): continue
            me = bpy.data.meshes.new(n); me.from_pydata(v, [], f); me.materials.append(mat(n)); l = me.uv_layers.new()
            for i, q in enumerate(uv): l.data[i].uv = q
            me.shade_smooth(); me.normals_split_custom_set(nr); bpy.context.collection.objects.link(bpy.data.objects.new(n, me))
    for o in bpy.data.objects:
        if 'o3' in o.keys(): del o['o3']
    tris = sum(len(p.vertices)-2 for o in bpy.data.objects if o.type=='MESH' for p in o.data.polygons); print('tris', tris)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False, export_animations=False)
