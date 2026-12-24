"""Real ground: AWS Terrain Tiles (elevation) + Sentinel-2 L2A reflectance (Copernicus), resampled to a square UTM 45N patch.
python3 terrain.py name mgrs-path east0 north0 size_m px_height px_colour outdir"""
import sys, io, math, numpy as np, rasterio, urllib.request
from concurrent.futures import ThreadPoolExecutor
from rasterio.windows import from_bounds
from rasterio.enums import Resampling
from rasterio.warp import transform as wt
from PIL import Image
from scipy.ndimage import map_coordinates, gaussian_filter
name,scene,e0,n0,size,ph,pc,out=sys.argv[1:]; e0,n0,size=float(e0),float(n0),float(size); ph,pc=int(ph),int(pc)
B='https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/'
def one(sc,b):
    with rasterio.open(f'{B}{sc}/{b}.tif') as d: return d.read(1,window=from_bounds(e0,n0,e0+size,n0+size,d.transform),out_shape=(pc,pc),resampling=Resampling.average,boundless=True,fill_value=0).astype('f4')
def band(b):                                             # later scenes fill the gaps the first swath left
    a=None
    for sc in scene.split(','): c=one(sc,b); a=c if a is None else np.where(a>0,a,c)
    return a
with ThreadPoolExecutor(3) as ex: R,G,Bl=ex.map(band,('B04','B03','B02'))
rgb=np.stack([R,G,Bl],-1); print('refl pct',np.percentile(rgb,[1,25,50,75,95,99]))
off=1000 if np.percentile(rgb[rgb>0],1)>900 else 0
rgb=np.clip((rgb-off)/10000,0,1.6)
lum=rgb.mean(-1,keepdims=True)
tone=lum**.60/(1+.42*lum)*1.18                       # lifts forest, holds snow texture below clip
col=np.clip(rgb/np.maximum(lum,1e-4),.4,1.8)**.92*tone
Image.fromarray((np.clip(col,0,1)*255).astype('uint8')).save(f'{out}/{name}_colour.webp',quality=82,method=5)
z=12
E,N=np.meshgrid(e0+(np.arange(pc)+.5)/pc*size, n0+size-(np.arange(pc)+.5)/pc*size)
lon,lat=wt('EPSG:32645','EPSG:4326',E.ravel().tolist(),N.ravel().tolist()); lon,lat=np.array(lon),np.array(lat)
nT=2**z; px=(lon+180)/360*nT*256; la=np.radians(lat); py=(1-np.log(np.tan(la)+1/np.cos(la))/math.pi)/2*nT*256
x0,x1,y0,y1=[int(f(v)//256) for f,v in((np.min,px),(np.max,px),(np.min,py),(np.max,py))]
def tile(t):
    x,y=t; a=np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png').read())).convert('RGB')).astype('f8'); return t,a[...,0]*256+a[...,1]+a[...,2]/256-32768
M=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256))
with ThreadPoolExecutor(16) as ex:
    for (x,y),a in ex.map(tile,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]): M[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a
h=map_coordinates(M,[py-y0*256-.5,px-x0*256-.5],order=1).reshape(pc,pc); h=gaussian_filter(h,.8)
print(name,'elev',h.min(),h.max(),'argmax',np.unravel_index(h.argmax(),h.shape))
cell=size/pc; gy,gx=np.gradient(h,cell); n=np.stack([-gx,np.ones_like(h),-gy],-1); n/=np.linalg.norm(n,axis=-1,keepdims=True)   # x east, y up, z south
Image.fromarray(((n*.5+.5)*255).round().astype('uint8')).save(f'{out}/{name}_normal.webp',quality=88,method=5)
k=pc//ph; hh=h.reshape(ph,k,ph,k).mean((1,3)); lo,hi=hh.min(),hh.max(); q=((hh-lo)/(hi-lo)*65535).round().astype('uint16')
Image.fromarray(np.stack([(q>>8).astype('uint8'),(q&255).astype('uint8'),np.zeros_like(q,'uint8')],-1)).save(f'{out}/{name}_height.png',optimize=True)
print('meta',dict(min=float(lo),max=float(hi),size=size))
