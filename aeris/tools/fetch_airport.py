"""Overture Maps (ODbL / OpenStreetMap contributors) around Tribhuvan airport -> local metres, x east, z south, origin at the runway midpoint."""
import os, sys, json, numpy as np, pyarrow as pa, pyarrow.compute as pc, pyarrow.parquet as pq, pyarrow.fs as pafs, shapely
from concurrent.futures import ThreadPoolExecutor
W,S_,E,N=85.332,27.672,85.387,27.724; REL='2026-12-16.0'
fs=pafs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'),tls_ca_file_path=os.environ.get('SSL_CERT_FILE')) if 'tls_ca_file_path' in pafs.S3FileSystem.__init__.__doc__ or 0 else pafs.S3FileSystem(anonymous=True,region='us-west-2',proxy_options=os.environ.get('HTTPS_PROXY'))
def hits(p):
    with fs.open_input_file(p) as f: md=pq.ParquetFile(f).metadata
    c={md.row_group(0).column(i).path_in_schema:i for i in range(md.num_columns)}; o=[]
    for g in range(md.num_row_groups):
        s={k:md.row_group(g).column(c['bbox.'+k]).statistics for k in('xmin','xmax','ymin','ymax')}
        if not(s['xmax'].max<W or s['xmin'].min>E or s['ymax'].max<S_ or s['ymin'].min>N): o.append(g)
    return p,o
def get(theme,typ,cols):
    fl=[x.path for x in fs.get_file_info(pafs.FileSelector(f'overturemaps-us-west-2/release/{REL}/theme={theme}/type={typ}')) if x.path.endswith('.parquet')]
    with ThreadPoolExecutor(24) as ex: idx=[h for h in ex.map(hits,fl) if h[1]]
    print(typ,len(fl),'files',sum(len(h[1]) for h in idx),'groups',flush=True); T=[]
    for p,g in idx:
        with fs.open_input_file(p) as f: t=pq.ParquetFile(f).read_row_groups(g,columns=cols+['geometry','bbox'])
        b=t['bbox']; F=lambda k:pc.struct_field(b,k); T.append(t.filter(pc.and_(pc.and_(pc.greater_equal(F('xmax'),W),pc.less_equal(F('xmin'),E)),pc.and_(pc.greater_equal(F('ymax'),S_),pc.less_equal(F('ymin'),N)))))
    t=pa.concat_tables(T); r=t.drop_columns(['geometry','bbox']).to_pylist()
    for q,w in zip(r,t['geometry'].to_pylist()): q['wkb']=w.hex()
    print(typ,len(r)); return r
if __name__=='__main__':
    typ=sys.argv[1]; a={'infrastructure':('base',['subtype','class','names']),'building':('buildings',['height','num_floors','class']),'segment':('transportation',['subtype','class'])}[typ]
    json.dump(get(a[0],typ,a[1]),open(sys.argv[2]+f'/ov_{typ}.json','w'))
