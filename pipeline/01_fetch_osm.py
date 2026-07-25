"""Step 01: download OSM buildings and roads for the bbox in config.yaml (Overpass API).

Writes (all git-ignored, under pipeline/data/):
  osm_raw.json             the raw Overpass response (cached; use --force to refetch)
  osm_buildings.geojson    building polygons, WGS84, with height-related tags
  osm_roads.geojson        highway lines, WGS84
and prints a summary so the OSM coverage can be judged (plan §25).

Run with: uv run python 01_fetch_osm.py [--force]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import geopandas as gpd
import requests
from shapely.geometry import LineString, MultiPolygon, Polygon
from shapely.ops import unary_union
from shapely.validation import make_valid

from itahari_pipeline.config import BBox, load_config
from itahari_pipeline.geo import local_crs

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "itahari-alive-pipeline/0.1"

BUILDING_TAGS = [
    "building",
    "building:levels",
    "height",
    "roof:shape",
    "building:colour",
    "roof:colour",
    "name",
    "name:ne",
    "name:en",
    "amenity",
    "shop",
    "religion",
    "start_date",
]
ROAD_TAGS = ["highway", "name", "name:ne", "name:en", "ref", "lanes", "width", "surface", "oneway"]


def build_query(b: BBox) -> str:
    bbox = f"{b.south},{b.west},{b.north},{b.east}"
    return f"""
[out:json][timeout:120];
(
  way["building"]({bbox});
  relation["building"]["type"="multipolygon"]({bbox});
  way["highway"]({bbox});
);
out tags geom;
"""


def fetch(query: str, retries: int = 3) -> dict[str, Any]:
    for attempt in range(1, retries + 1):
        resp = requests.post(
            OVERPASS_URL,
            data={"data": query},
            headers={"User-Agent": USER_AGENT},
            timeout=180,
        )
        if resp.status_code == 200:
            return resp.json()
        if resp.status_code in (429, 502, 503, 504) and attempt < retries:
            wait = 10 * attempt
            print(f"Overpass returned {resp.status_code}; retrying in {wait}s", file=sys.stderr)
            time.sleep(wait)
            continue
        resp.raise_for_status()
    raise RuntimeError("unreachable")


def _ring(geom: list[dict[str, float]]) -> list[tuple[float, float]]:
    return [(p["lon"], p["lat"]) for p in geom]


def _clean(poly: Polygon | MultiPolygon) -> Polygon | MultiPolygon | None:
    if not poly.is_valid:
        fixed = make_valid(poly)
        polys = [g for g in getattr(fixed, "geoms", [fixed]) if isinstance(g, Polygon)]
        if not polys:
            return None
        poly = unary_union(polys)
    return poly if not poly.is_empty else None


def way_polygon(el: dict[str, Any]) -> Polygon | None:
    coords = _ring(el.get("geometry", []))
    if len(coords) < 4 or coords[0] != coords[-1]:
        return None
    return _clean(Polygon(coords))


def relation_polygon(el: dict[str, Any]) -> Polygon | MultiPolygon | None:
    """Assemble a multipolygon relation from member ways (simple cases: closed member rings)."""
    outers, inners = [], []
    for m in el.get("members", []):
        if m.get("type") != "way" or "geometry" not in m:
            continue
        coords = _ring(m["geometry"])
        if len(coords) < 4 or coords[0] != coords[-1]:
            continue  # open ring segments; rare for buildings, skipped for now
        (inners if m.get("role") == "inner" else outers).append(Polygon(coords))
    if not outers:
        return None
    shape = unary_union(outers)
    if inners:
        shape = shape.difference(unary_union(inners))
    return _clean(shape)


def to_frames(raw: dict[str, Any]) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    buildings, roads = [], []
    skipped = 0
    for el in raw.get("elements", []):
        tags = el.get("tags", {})
        osm_id = f"{el['type']}/{el['id']}"
        if "building" in tags:
            geom = way_polygon(el) if el["type"] == "way" else relation_polygon(el)
            if geom is None:
                skipped += 1
                continue
            row = {"osm_id": osm_id, "geometry": geom}
            row.update({k: tags.get(k) for k in BUILDING_TAGS})
            buildings.append(row)
        elif "highway" in tags and el["type"] == "way":
            coords = _ring(el.get("geometry", []))
            if len(coords) < 2:
                continue
            row = {"osm_id": osm_id, "geometry": LineString(coords)}
            row.update({k: tags.get(k) for k in ROAD_TAGS})
            roads.append(row)
    if skipped:
        print(f"skipped {skipped} building elements with unusable geometry", file=sys.stderr)
    b = gpd.GeoDataFrame(buildings, geometry="geometry", crs="EPSG:4326")
    r = gpd.GeoDataFrame(roads, geometry="geometry", crs="EPSG:4326")
    return b, r


def summarise(b: gpd.GeoDataFrame, r: gpd.GeoDataFrame, cfg) -> dict[str, Any]:
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    bl = b.to_crs(crs)
    rl = r.to_crs(crs)
    levels = b["building:levels"].notna().sum() if len(b) else 0
    height = b["height"].notna().sum() if len(b) else 0
    return {
        "buildings": len(b),
        "buildings_with_levels": int(levels),
        "buildings_with_height": int(height),
        "building_types": b["building"].value_counts().head(10).to_dict() if len(b) else {},
        "footprint_area_m2_total": round(float(bl.area.sum()), 1) if len(b) else 0,
        "footprint_area_m2_median": round(float(bl.area.median()), 1) if len(b) else 0,
        "road_ways": len(r),
        "road_km": round(float(rl.length.sum()) / 1000, 2) if len(r) else 0,
        "road_types": r["highway"].value_counts().head(10).to_dict() if len(r) else {},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--force", action="store_true", help="refetch even if cached")
    args = parser.parse_args()

    cfg = load_config()
    data_dir: Path = cfg.data_dir
    data_dir.mkdir(parents=True, exist_ok=True)
    raw_path = data_dir / "osm_raw.json"

    if raw_path.exists() and not args.force:
        print(f"using cached {raw_path.relative_to(data_dir.parent)} (--force to refetch)")
        raw = json.loads(raw_path.read_text(encoding="utf-8"))
    else:
        print(f"querying Overpass for bbox {cfg.bbox}")
        raw = fetch(build_query(cfg.bbox))
        raw_path.write_text(json.dumps(raw), encoding="utf-8")

    buildings, roads = to_frames(raw)
    buildings.to_file(data_dir / "osm_buildings.geojson", driver="GeoJSON")
    roads.to_file(data_dir / "osm_roads.geojson", driver="GeoJSON")

    summary = summarise(buildings, roads, cfg)
    summary["osm_timestamp"] = raw.get("osm3s", {}).get("timestamp_osm_base")
    (data_dir / "osm_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
