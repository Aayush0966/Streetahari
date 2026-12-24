"""Overture dumps -> shared/assets/city.bin (oriented boxes, int16) + airport.json (airfield lines and polygons)."""
import sys, json, collections, numpy as np, shapely
from rasterio.warp import transform as wt
S,out=sys.argv[1:3]
inf=json.load(open(S+'/ov_infrastructure.json')); air=[r for r in inf if r['subtype']=='airport']; print(collections.Counter(r['class'] for r in air))
def proj(g):
    def f(a): x,y=wt('EPSG:4326','EPSG:32645',a[:,0].tolist(),a[:,1].tolist()); return np.c_[x,y]
    return shapely.transform(g,f)
A=[(r['class'],(r['names']or{}).get('primary'),proj(shapely.from_wkb(bytes.fromhex(r['wkb'])))) for r in air]
for c,n,g in A:
    if c in('runway','apron','terminal','helipad','airport_gate','heliport','airport','international_airport'): print(c,n,g.geom_type,round(g.length),round(g.area),[round(v) for v in g.bounds])
pickled=A
rw=max([g for c,_,g in A if c=='runway'],key=lambda g:g.length)
if rw.geom_type=='LineString': p=np.array(rw.coords); a,b=p[0],p[-1]
else: q=np.array(rw.minimum_rotated_rectangle.exterior.coords)[:4]; e=[np.linalg.norm(q[i]-q[(i+1)%4]) for i in range(4)]; i=int(np.argmin(e[:2])); a=(q[i]+q[i+1])/2; b=(q[(i+2)%4]+q[(i+3)%4])/2
if a[1]>b[1]: a,b=b,a
o=(a+b)/2; hd=np.degrees(np.arctan2(*(b-a))); print('runway',a,b,np.linalg.norm(b-a),'heading',hd,'origin',o)
loc=lambda c:np.c_[c[:,0]-o[0],-(c[:,1]-o[1])]
J=dict(origin=o.tolist(),heading=hd,runway=[*loc(np.array([a]))[0].round(1).tolist(),*loc(np.array([b]))[0].round(1).tolist()],lines=[],polys=[],roads=[])
for c,n,g in A:
    if c=='runway': continue
    for h in getattr(g,'geoms',[g]):
        if h.geom_type=='LineString': J['lines'].append([c,loc(np.array(h.coords)).round(1).ravel().tolist()])
        elif h.geom_type=='Polygon' : J['polys'].append([c,loc(np.array(h.exterior.coords)).round(1).ravel().tolist()])
for r in json.load(open(S+'/ov_segment.json')):
    if r['subtype']=='road' and r['class'] in('motorway','trunk','primary','secondary','tertiary'):
        g=proj(shapely.from_wkb(bytes.fromhex(r['wkb']))).simplify(3); J['roads'].append([{'motorway':3,'trunk':3,'primary':3,'secondary':2,'tertiary':1}[r['class']],loc(np.array(g.coords)).round(0).astype(int).ravel().tolist()])
B=json.load(open(S+'/ov_building.json')); G=shapely.from_wkb([bytes.fromhex(r['wkb']) for r in B]); G=np.array([proj(shapely.GeometryCollection(list(G)))])[0]; R=[]; rng=np.random.default_rng(1)
big=[]
for r,g in zip(B,G.geoms):
    c=loc(np.array(g.centroid.coords))[0]; d=np.hypot(*c)
    if d>2900 or g.area<14: continue
    q=np.array(g.minimum_rotated_rectangle.exterior.coords); e0,e1=q[1]-q[0],q[2]-q[1]; w,l=np.hypot(*e0),np.hypot(*e1); f=min(1,(g.area/(w*l))**.5); m=loc(q[:4]).mean(0); rot=np.arctan2(-e0[1],e0[0])
    h=r['height'] or (r['num_floors'] or 0)*3.1 or float(np.clip(3.1*(1.1+np.sqrt(g.area)/5.2+rng.normal()*.9),3,19))
    R.append((m[0]*10,m[1]*10,w*f*100,l*f*100,rot*10000,h*100))
    if g.area>900: big.append((round(g.area),m.round().tolist(),round(h,1)))
R=np.array(R); R[:,2:4]=np.minimum(R[:,2:4],32000); rng.shuffle(R); print('boxes',len(R));  # shuffled, so a phone can draw the first N and still see a whole city
 R.round().astype('<i2').tofile(out+'/city.bin'); json.dump(J,open(out+'/airport.json','w'),separators=(',',':'))
print(sorted(big,reverse=True)[:12])
