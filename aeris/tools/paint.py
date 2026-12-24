"""Paints the AERIS airframe textures. Masks carry livery zones (R navy, G orange, B ice) so colours stay live in the shader;
detail maps carry R albedo, G roughness, B cabin-window glow. Run: python3 paint.py outdir font.ttf"""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.interpolate import PchipInterpolator as P
from scipy.ndimage import gaussian_filter
out, font = sys.argv[1], sys.argv[2]
L=37.57
src=open(__file__.replace('paint.py','aircraft.py')).read(); ns={'P':P,'np':np,'L':L}
a=src.index('def col'); b=src.index('def fus'); exec(src[a:b],ns); top,bot,hw=ns['top'],ns['bot'],ns['hw']
W,H=4096,2048
s=((np.arange(W)+.5)/W*L).astype('f4'); v=(1-(np.arange(H)+.5)/H).astype('f4'); th=(v-.5)*2*np.pi
t,b_,w=[f(s).astype('f4') for f in(top,bot,hw)]; S=np.broadcast_to(s,(H,W)); T=np.broadcast_to(th[:,None],(H,W))
m,r=(t+b_)/2,(t-b_)/2; X=w*np.sin(T); Y=m+r*np.cos(T); AX=np.abs(X); port=T>0
def ss(e0,e1,x): q=np.clip((x-e0)/(e1-e0),0,1); return q*q*(3-2*q)
# ---- ridgelines
def ridge(s, base, amp, seed, slope):
    g=np.random.default_rng(seed); y=np.interp(s,[p[0] for p in base],[p[1] for p in base]); f=np.zeros_like(s)
    for o,(fr,am) in enumerate(((.55,1),(1.25,.55),(2.9,.24),(6.3,.09))):
        k=np.arange(0,60); h=g.uniform(-1,1,60); f+=am*np.interp(s*fr,k,h)
    return y+amp*f
R1=lambda s:ridge(s,[(20,-2.6),(25,-1.9),(30,-.2),(33.5,2.1),(36,3.6),(39,4.6)],.42,5,0)
R2=lambda s:ridge(s,[(18,-2.9),(23,-1.75),(28,.35),(32,3.3),(36,6.2),(39,7.6)],.50,11,0)
R3=lambda s:ridge(s,[(16,-3.2),(21,-1.75),(26,.75),(31,4.6),(35,7.6),(39,9.4)],.55,23,0)
def zones(S,Y,px):
    n=ss(-px,px,R1(S)-Y); o=ss(-px,px,R2(S)-Y); i=ss(-px,px,R3(S)-Y); return n,o*(1-n),i*(1-o)*(1-n)
z=np.stack(zones(S,Y,.012),-1)
Image.fromarray((z*255).astype('uint8')).save(f'{out}/skin_mask.webp',quality=90,method=3)
# ---- detail
alb=np.ones((H,W),'f4'); rough=np.full((H,W),.30,'f4'); glow=np.zeros((H,W),'f4'); pxs=L/W; pxa=12.95/H
arc=np.abs(T)*2.03
def rrect(cx,cy,hx,hy,rad,mask=None,Yc=None):
    qx=np.abs(S-cx)-hx+rad; qy=np.abs((Y if Yc is None else Yc)-cy)-hy+rad
    d=np.hypot(np.maximum(qx,0),np.maximum(qy,0))+np.minimum(np.maximum(qx,qy),0)-rad
    return d
def line(d,wd,k):
    global alb; alb=alb*(1-k*(1-ss(wd*.5,wd*.5+.012,np.abs(d))))
side=np.abs(np.cos(T))<.8
# faint skin panels
for q in np.arange(6.4,36,1.55): alb*=1-.11*(1-ss(.004,.014,np.abs(S-q)))
for q in(.42,.95,2.25,2.7): alb*=1-.09*((1-ss(.004,.014,np.abs(np.abs(T)-q)))*(S>4)*(S<36))
for q in(5.25,12.2,19.2,27.0): alb*=1-.20*(1-ss(.004,.016,np.abs(S-q)))
alb*=1-.16*((1-ss(.003,.013,np.abs(np.abs(T)-1.84)))*(S>5.25)*(S<27))
g=np.random.default_rng(2); n=gaussian_filter(g.normal(size=(H,W)),(3,30)); rough+=n/n.std()*.018
alb*=1-.05*ss(-1.2,-2.0,Y)
# cabin windows
for q in np.arange(6.35,26.75,.533):
    d=rrect(q,.42,.115,.165,.10); win=(1-ss(-.008,.006,d))*side; fr=(1-ss(.020,.032,d))*side
    sh=g.uniform(); shade=ss(.05,.08,Y-(.60-.33*max(0,(sh-.62)/.38)**.7)) if sh>.62 else 0
    alb=alb*(1-fr*.14); alb=alb*(1-win)+win*(.045+.55*shade); rough=rough*(1-win)+win*.08; glow=np.maximum(glow,win*(1-shade)*(.55+.45*g.uniform()))
# doors
def door(cx,cy,hx,hy,sel,rad=.16):
    global alb; d=rrect(cx,cy,hx,hy,rad); alb=alb*(1-.62*(1-ss(.008,.020,np.abs(d)))*sel*side)
    d2=rrect(cx,cy,hx+.09,hy+.09,rad+.05); alb=alb*(1-.15*(1-ss(.012,.026,np.abs(d2)))*sel*side)
for q in(4.62,27.75):
    door(q,.33,.41,.93,1); d=rrect(q,.62,.09,.14,.07); win=(1-ss(-.01,.01,d))*side; alb=alb*(1-win)+win*.05; glow=np.maximum(glow,win*.5)
    d=rrect(q+.22,-.02,.075,.03,.02); alb*=1-.5*(1-ss(0,.01,d))*side
for q in(15.12,15.98): door(q,.30,.26,.52,1,.1)
for q in(8.9,22.2): door(q,-1.12,.91,.62,~port,.12)
# cockpit glazing
def pane(d,k=1):
    global alb,rough
    fr=1-ss(.035,.050,d); win=1-ss(-.010,.004,d); alb=alb*(1-fr*.80); alb=alb*(1-win)+win*.022; rough=rough*(1-win)+win*.05
def poly(px,py,pts):
    d=np.full((H,W),-1e9,'f4'); n=len(pts); area=sum(pts[i][0]*pts[(i+1)%n][1]-pts[(i+1)%n][0]*pts[i][1] for i in range(n))
    if area<0: pts=pts[::-1]
    for i in range(n):
        (x0,y0),(x1,y1)=pts[i],pts[(i+1)%n]; ex,ey=x1-x0,y1-y0; l=np.hypot(ex,ey); d=np.maximum(d,((px-x0)*ey-(py-y0)*ex)/l)
    return d
front=(S<3.2)&(np.cos(T)>-.2)
d=poly(AX,Y,[(.040,.84),(.040,1.36),(.60,1.30),(.86,1.16),(.90,.80)]) ; d=np.where(front&(S>1.2),d,1); pane(d)
up=(np.abs(T)<1.7)
d=poly(S,Y,[(2.20,.84),(2.40,1.20),(2.98,1.32),(3.06,.84)]); d=np.where((AX>.98)&up,d,1); pane(d)
d=poly(S,Y,[(3.15,.84),(3.07,1.32),(3.42,1.28),(3.78,1.02),(3.78,.88)]); d=np.where((AX>.98)&up,d,1); pane(d)
# pitot, static ports, small marks
for q,y in((3.3,-.45),(3.55,-.45),(5.9,-.7)):
    d=np.hypot(S-q,Y-y); alb*=1-.35*(1-ss(.03,.045,d))
im=np.stack([alb,rough,glow],-1)
# lettering
def text(st,h_m,s0,y0,portside,navy=1):
    px=int(h_m/pxa*1.42); f=ImageFont.truetype(font,px); l,t_,r_,b=f.getbbox(st); ti=Image.new('L',(r_-l+8,b-t_+8)); ImageDraw.Draw(ti).text((4-l,4-t_),st,font=f,fill=255)
    wpx=int(ti.width*pxa/pxs); ti=ti.resize((wpx,ti.height),Image.LANCZOS); a=np.asarray(ti)/255.
    row_c=lambda y:int(np.argmin(np.abs(Y[:H//2,int(s0/pxs)]-y)))
    if portside: r0=row_c(y0)-a.shape[0]//2*-0; rr=row_c(y0); a=a[::-1]; r0=rr            # port rows run crown-down upward
    if portside: r0=rr-a.shape[0]
    else: a=a[:,::-1]; r0=H-row_c(y0)
    return a,r0,int(s0/pxs)
ink=np.zeros((H,W))
for ps in(True,False):
    for st,h_,s0,y0 in(('A E R I S',.86,6.6,.86),('9N-AER',.30,25.0,-.55)):
        px=int(h_/pxa*1.38); f=ImageFont.truetype(font,px); l,t_,r_,bb=f.getbbox(st); ti=Image.new('L',(r_-l+8,bb-t_+8)); ImageDraw.Draw(ti).text((4-l,4-t_),st,font=f,fill=255)
        a=np.asarray(ti.resize((int(ti.width*pxa/pxs),ti.height),Image.LANCZOS))/255.; c=int(s0/pxs)
        # upright reading: port side has the nose on the left; starboard has it on the right
        rowp=int(np.argmin(np.abs(Y[:H//2,c]-y0)+(np.abs(T[:H//2,c])>2.6)*9))      # port baseline row, crown is at larger row
        if ps: a=a[::-1]; r0=rowp
        else: a=a[:,::-1]; r0=H-rowp-a.shape[0]
        ink[r0:r0+a.shape[0],c:c+a.shape[1]]=np.maximum(ink[r0:r0+a.shape[0],c:c+a.shape[1]],a)
im8=(np.clip(im,0,1)*255).astype('uint8'); Image.fromarray(im8).save(f'{out}/skin_detail.webp',quality=92,method=3)
Image.fromarray((ink*255).astype('uint8')).save(f'{out}/skin_ink.webp',quality=90,method=3)
# ---- fin: u=(s-28)/11, v=(y-1)/7.5
W2,H2=1024,704; s2=28+11*(np.arange(W2)+.5)/W2; y2=1+7.5*(1-(np.arange(H2)+.5)/H2); S2,Y2=np.meshgrid(s2,y2)
z=np.stack(zones(S2,Y2,.012),-1); Image.fromarray((z*255).astype('uint8')).save(f'{out}/fin_mask.webp',quality=92,method=3)
# ---- wing: u=|x|/18.5, v=(s-10)/14
W3,H3=2048,1536; x3=18.5*(np.arange(W3)+.5)/W3; s3=10+14*(1-(np.arange(H3)+.5)/H3); X3,S3=np.meshgrid(x3,s3)
wx=[0,1.98,6.4,16.9]; le=np.interp(X3,wx,[11.0,12.15,14.45,19.95]); ch=np.interp(X3,wx,[7.5,6.35,4.05,1.55]); xc=(S3-le)/ch
a=np.ones((H3,W3))*.92; a*=1+.05*gaussian_filter(g.normal(size=(H3,W3)),18)*18
for q in(.16,.30,.46,.60): a*=1-.12*(1-ss(.004,.018,np.abs((xc-q)*ch)))
for q in np.arange(2.6,16.6,1.12): a*=1-.12*(1-ss(.004,.016,np.abs(X3-q)))*((xc>.15)&(xc<.62))
sp=(xc>.62)&(xc<.88)&(X3>2.6)&(X3<13.1); 
for q in(2.6,4.4,6.4,8.1,9.8,11.5,13.1): a*=1-.42*(1-ss(.006,.02,np.abs(X3-q)))*((xc>.62)&(xc<.88))
a*=1-.42*(1-ss(.006,.02,np.abs((xc-.62)*ch)))*sp
a*=1-.55*(1-ss(.02,.035,np.abs((xc-.20)*ch)))*((X3>2)&(X3<6.2)); a*=1-.55*(1-ss(.02,.035,np.abs((xc-.585)*ch)))*((X3>2)&(X3<6.2))
a*=1-.10*ss(.55,.95,xc)
Image.fromarray((np.clip(a,0,1)*255).astype('uint8')).save(f'{out}/wing.webp',quality=88,method=3)
