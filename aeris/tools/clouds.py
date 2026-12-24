"""Six relightable cumulus sprites. A 3D density field is lit along the axes; each light lives in its own channel,
so the page can move the sun without re-rendering. Atlas A: R +x, G top, B back, alpha. Atlas B: R -x, G below, B front."""
import sys, numpy as np
from concurrent.futures import ProcessPoolExecutor
from scipy.ndimage import zoom, gaussian_filter
from PIL import Image
N=160; T=512
def noise(g,shape,o0,oc):
    f=np.zeros(shape,'f4'); a=1
    for o in range(oc):
        k=o0*2**o; z=g.normal(size=(k+3,)*3).astype('f4'); z=zoom(z,(shape[0]/(k+1)*1.0,)*3,order=1 if k>24 else 2)[:shape[0],:shape[1],:shape[2]]; f+=a*z; a*=.52
    return f
def make(seed):
    g=np.random.default_rng(seed); ax=np.linspace(-1,1,N,dtype='f4'); Z,Y,X=np.meshgrid(ax,ax,ax,indexing='ij')
    flat=[.62,.5,.72,.42,.58,.8][seed%6]; d=np.full((N,)*3,-9,'f4')
    n=noise(g,(N,)*3,4,5); n/=n.std(); n2=noise(g,(N,)*3,9,4); n2/=n2.std(); wx,wy=n*.045,noise(g,(N,)*3,5,3)*.05
    cs=[(np.array([0,0,0.]),.36)]
    for _ in range(16): cs.append((g.normal(size=3)*[.36,.10,.22],g.uniform(.16,.30)))
    for _ in range(46):                                   # each generation buds smaller billows from the last
        p,r=cs[g.integers(len(cs)*2//3)]; v=g.normal(size=3); v[1]=abs(v[1])*.9; v/=np.linalg.norm(v); cs.append((p+v*r*.86,r*g.uniform(.38,.62)))
    for c,r in cs: d=np.maximum(d,1-np.sqrt((X+wx-c[0])**2+((Y+wy-c[1]+.12)/(.55+.45*flat))**2+(Z-c[2])**2)/r)
    billow=1-np.abs(n2)*.9
    dens=np.clip((d-.10)*1.5+.34*n+.26*billow-.12,0,1)**1.35*np.clip((Y+.46+.05*n)*5,0,1)
    edge=np.clip((1-np.maximum(np.maximum(abs(X),abs(Y)),abs(Z)))*6,0,1); dens=dens*edge*.20
    def od(a,ax_,rev):                                      # optical depth from the light to each voxel
        b=np.flip(a,ax_) if rev else a; c=np.cumsum(b,ax_)-b*.5; return np.flip(c,ax_) if rev else c
    # axes: 0=Z (viewer at +Z), 1=Y up, 2=X
    view=od(dens,0,True); tr=np.exp(-view*1.0); wgt=dens*tr
    lum=lambda a: .62*np.exp(-a*.85)+.27*np.exp(-a*.22)+.11*np.exp(-a*.05)       # stacked octaves stand in for multiple scattering
    pw=1-.45*np.exp(-gaussian_filter(dens,2)*28)
    ch=[(2,True),(1,True),(0,False),(2,False),(1,False),(0,True)]
    A=1-np.exp(-dens.sum(0)); den=wgt.sum(0)+1e-6
    im=[ (wgt*lum(od(dens,a,r))*pw).sum(0)/den for a,r in ch]
    st=np.stack(im+[A],-1)[::-1]                             # row 0 = top
    st=np.stack([np.clip(zoom(st[...,i],T/N,order=3),0,1) for i in range(7)],-1); return st
if __name__=='__main__':
    with ProcessPoolExecutor(3) as ex: S=list(ex.map(make,[3,10,17,24,31,38][:6]))
    at=np.concatenate([np.concatenate(S[:3],1),np.concatenate(S[3:],1)],0); a=at[...,6:]
    print([at[...,i][at[...,6]>.5].mean().round(2) for i in range(6)])
    f=lambda x:(np.clip(x,0,1)*255).astype('uint8'); o=sys.argv[1]
    Image.fromarray(f(np.concatenate([at[...,:3],a],-1)),'RGBA').save(f'{o}/cloud_a.webp',quality=86,alpha_quality=95,method=4,exact=True); Image.fromarray(f(at[...,3:6])).save(f'{o}/cloud_b.webp',quality=86,method=4)
    v=at[...,1:2]*np.array([[.5,.6,.8]])+at[...,0:1]*np.array([[1,.6,.35]])*.8; bg=np.array([[.03,.08,.16]]); Image.fromarray(f(v*a+bg*(1-a))).save(sys.argv[2])
