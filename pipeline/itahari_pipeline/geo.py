"""Local east-north-up projection in metres, origin at Itahari Chowk.

Uses a transverse Mercator centred on the origin, which is effectively exact over
the size of Itahari. Output convention: x = east, y = north (the client maps
north to -z).
"""

from __future__ import annotations

from pyproj import CRS, Transformer


def local_crs(origin_lat: float, origin_lon: float) -> CRS:
    return CRS.from_proj4(
        f"+proj=tmerc +lat_0={origin_lat} +lon_0={origin_lon} +k=1 +x_0=0 +y_0=0 "
        "+ellps=WGS84 +units=m +no_defs"
    )


def to_local(origin_lat: float, origin_lon: float) -> Transformer:
    return Transformer.from_crs("EPSG:4326", local_crs(origin_lat, origin_lon), always_xy=True)


def from_local(origin_lat: float, origin_lon: float) -> Transformer:
    return Transformer.from_crs(local_crs(origin_lat, origin_lon), "EPSG:4326", always_xy=True)
