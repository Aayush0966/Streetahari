"""Step 03: download Google Open Buildings 2.5D Temporal rasters for the bbox.

Google publishes the dataset as public Cloud-Optimized GeoTIFFs (0.5 m pixels in the
local UTM zone; ~4 m effective resolution) with one manifest per S2 cell, UTM zone and
year. This reads the manifests, finds the tile(s) covering the bbox and downloads only
our window, so no Earth Engine account is needed.

Bands: building_fractional_count, building_height (metres), building_presence (0–1);
-99 = no data. Licence: CC BY 4.0 (attribute Google Research and Copernicus Sentinel-2).

Writes data/gob25d_<year>.tif (git-ignored).
Run with: uv run python 03_fetch_heights.py [--year 2023 | --all-years]
"""

from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path

import numpy as np
import rasterio
import requests
from pyproj import Transformer
from rasterio.merge import merge
from rasterio.windows import from_bounds

from itahari_pipeline.config import BBox, Config, load_config

BUCKET = "open-buildings-temporal-data"
LIST_URL = f"https://storage.googleapis.com/storage/v1/b/{BUCKET}/o"
FILE_URL = f"https://storage.googleapis.com/{BUCKET}"
BANDS = ("building_fractional_count", "building_height", "building_presence")
NODATA = -99.0


def gdal_env() -> rasterio.Env:
    # Rasterio wheels ship their own CA bundle; honour a custom one when the system sets it.
    ca = os.environ.get("GDAL_CURL_CA_BUNDLE") or os.environ.get("CURL_CA_BUNDLE")
    opts = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_USE_HEAD": "NO"}
    if ca:
        opts["GDAL_CURL_CA_BUNDLE"] = ca
    return rasterio.Env(**opts)


def utm_epsg(lon: float, lat: float) -> int:
    zone = int(math.floor((lon + 180) / 6)) + 1
    return (32600 if lat >= 0 else 32700) + zone


def list_manifests(epsg: int, year: int) -> list[str]:
    names, token = [], None
    suffix = f"_EPSG_{epsg}_{year}_06_30.json"
    while True:
        params = {
            "prefix": "v1/manifests/",
            "maxResults": 1000,
            "fields": "items(name),nextPageToken",
        }
        if token:
            params["pageToken"] = token
        resp = requests.get(LIST_URL, params=params, timeout=60)
        resp.raise_for_status()
        data = resp.json()
        names += [i["name"] for i in data.get("items", []) if i["name"].endswith(suffix)]
        token = data.get("nextPageToken")
        if not token:
            return names


def tiles_for(manifest: dict, bounds: tuple[float, float, float, float]) -> list[str]:
    """URLs of the GeoTIFFs in a manifest whose footprint overlaps `bounds` (UTM)."""
    x0, y0, x1, y1 = bounds
    prefix = manifest["uriPrefix"].replace(f"gs://{BUCKET}/", "")
    urls = []
    for tileset in manifest["tilesets"]:
        for src in tileset["sources"]:
            a, d = src["affineTransform"], src["dimensions"]
            left, top = a["translateX"], a["translateY"]
            right = left + d["width"] * a["scaleX"]
            bottom = top + d["height"] * a["scaleY"]  # scaleY is negative
            if right < x0 or left > x1 or top < y0 or bottom > y1:
                continue
            # uriPrefix and uri are joined without a slash ("…/39" + "ef4_2023…/tile.tif").
            urls += [f"{FILE_URL}/{prefix}{uri}" for uri in src["uris"]]
    return urls


def bbox_in_utm(b: BBox, epsg: int, pad_m: float = 20) -> tuple[float, float, float, float]:
    t = Transformer.from_crs("EPSG:4326", f"EPSG:{epsg}", always_xy=True)
    corners = [t.transform(x, y) for x in (b.west, b.east) for y in (b.south, b.north)]
    xs, ys = zip(*corners, strict=True)
    return min(xs) - pad_m, min(ys) - pad_m, max(xs) + pad_m, max(ys) + pad_m


def fetch_year(cfg: Config, year: int) -> Path:
    epsg = utm_epsg(cfg.origin_lon, cfg.origin_lat)
    bounds = bbox_in_utm(cfg.bbox, epsg)
    urls: list[str] = []
    for name in list_manifests(epsg, year):
        resp = requests.get(f"{FILE_URL}/{name}", timeout=120)
        resp.raise_for_status()
        urls += tiles_for(resp.json(), bounds)
    if not urls:
        raise SystemExit(f"{year}: no Open Buildings 2.5D tiles cover the bbox")

    out = cfg.data_dir / f"gob25d_{year}.tif"
    with gdal_env():
        sources = [rasterio.open(f"/vsicurl/{u}") for u in urls]
        try:
            if len(sources) == 1:
                src = sources[0]
                win = from_bounds(*bounds, src.transform).round_offsets().round_lengths()
                arr = src.read(window=win)
                transform = src.window_transform(win)
            else:
                arr, transform = merge(sources, bounds=bounds, nodata=NODATA)
            crs = sources[0].crs
        finally:
            for s in sources:
                s.close()

    profile = {
        "driver": "GTiff",
        "dtype": "float32",
        "count": arr.shape[0],
        "height": arr.shape[1],
        "width": arr.shape[2],
        "crs": crs,
        "transform": transform,
        "nodata": NODATA,
        "compress": "deflate",
    }
    with rasterio.open(out, "w", **profile) as dst:
        dst.write(arr.astype(np.float32))
        for i, name in enumerate(BANDS[: arr.shape[0]], start=1):
            dst.set_band_description(i, name)
        dst.update_tags(source=json.dumps(urls), year=str(year))
    h = arr[1][arr[1] > NODATA]
    print(f"{year}: wrote {out.name} {arr.shape[2]}×{arr.shape[1]} px, max height {h.max():.1f} m")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--year", type=int, help="year to fetch (default: heights.year)")
    group.add_argument("--all-years", action="store_true", help="every year, for the time machine")
    args = parser.parse_args()

    cfg = load_config()
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    heights = cfg.raw["heights"]
    years = heights["years"] if args.all_years else [args.year or heights["year"]]
    for year in years:
        fetch_year(cfg, int(year))


if __name__ == "__main__":
    main()
