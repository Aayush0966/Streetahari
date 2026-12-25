"""Step 02: fetch Overture Maps buildings and road segments for the bbox in config.yaml.

Reads Overture's GeoParquet release straight from its public S3 bucket with pyarrow,
downloading only the row groups whose bbox statistics overlap ours (a few MB, not the
~250 GB building theme). Overture buildings include every OSM building (tagged with
its OSM way/relation ID) plus ML-derived footprints (Microsoft, Google, Esri) that
fill gaps; road segments are derived from OSM.

Writes (git-ignored, under pipeline/data/):
  overture_<release>_<theme>_index.json   cached list of matching row groups
  overture_buildings.geojson               footprints, WGS84, with source + OSM id
  overture_roads.geojson                   road segments, WGS84
  overture_summary.json                    counts, incl. OSM vs ML-only buildings

Run with: uv run python 02_fetch_overture.py [--refresh-index]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import geopandas as gpd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as pafs
import pyarrow.parquet as pq
import shapely

from itahari_pipeline.config import BBox, Config, load_config
from itahari_pipeline.geo import local_crs

BUCKET = "overturemaps-us-west-2"
REGION = "us-west-2"


@dataclass(frozen=True)
class Theme:
    name: str
    theme: str
    type: str
    columns: tuple[str, ...]


BUILDINGS = Theme(
    name="buildings",
    theme="buildings",
    type="building",
    columns=(
        "id",
        "geometry",
        "bbox",
        "sources",
        "names",
        "subtype",
        "class",
        "height",
        "num_floors",
        "roof_shape",
        "facade_color",
        "roof_color",
        "has_parts",
    ),
)
ROADS = Theme(
    name="roads",
    theme="transportation",
    type="segment",
    columns=(
        "id",
        "geometry",
        "bbox",
        "sources",
        "names",
        "subtype",
        "class",
        "subclass",
        "road_surface",
    ),
)
# Ponds, rivers and canals (from OSM via Overture's base theme).
WATER = Theme(
    name="water",
    theme="base",
    type="water",
    columns=("id", "geometry", "bbox", "sources", "names", "subtype", "class", "is_intermittent"),
)
# Points of interest. Contact fields (phones, emails, socials) are deliberately not read.
PLACES = Theme(
    name="places",
    theme="places",
    type="place",
    columns=(
        "id",
        "geometry",
        "bbox",
        "sources",
        "names",
        "confidence",
        "basic_category",
        "taxonomy",
        "operating_status",
    ),
)

# What the ground is used for (school grounds, markets, farmland…), and single things on it:
# power lines, bus stops, walls, fuel pumps, trees. All from OSM via Overture's base theme.
BASE = ("id", "geometry", "bbox", "sources", "names", "subtype", "class")
LAND_USE = Theme(name="land_use", theme="base", type="land_use", columns=BASE)
INFRA = Theme(name="infrastructure", theme="base", type="infrastructure", columns=BASE)
LAND = Theme(name="land", theme="base", type="land", columns=BASE)


def s3() -> pafs.S3FileSystem:
    # Honour the HTTPS proxy when one is configured (e.g. sandboxed CI / cloud sessions).
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    kwargs: dict[str, Any] = {"anonymous": True, "region": REGION}
    if proxy:
        kwargs["proxy_options"] = proxy
    return pafs.S3FileSystem(**kwargs)


def overlaps(b: BBox, xmin: float, xmax: float, ymin: float, ymax: float) -> bool:
    return not (xmax < b.west or xmin > b.east or ymax < b.south or ymin > b.north)


def row_group_hits(fs: pafs.S3FileSystem, path: str, b: BBox) -> list[int]:
    with fs.open_input_file(path) as f:
        md = pq.ParquetFile(f).metadata
    cols = {md.row_group(0).column(i).path_in_schema: i for i in range(md.num_columns)}
    idx = {k: cols[f"bbox.{k}"] for k in ("xmin", "xmax", "ymin", "ymax")}
    hits = []
    for rg in range(md.num_row_groups):
        r = md.row_group(rg)
        stats = {k: r.column(i).statistics for k, i in idx.items()}
        if any(s is None or not s.has_min_max for s in stats.values()):
            hits.append(rg)  # no stats: must read it to be safe
            continue
        if overlaps(b, stats["xmin"].min, stats["xmax"].max, stats["ymin"].min, stats["ymax"].max):
            hits.append(rg)
    return hits


def build_index(fs: pafs.S3FileSystem, release: str, t: Theme, b: BBox) -> dict[str, list[int]]:
    prefix = f"{BUCKET}/release/{release}/theme={t.theme}/type={t.type}"
    files = [
        fi.path
        for fi in fs.get_file_info(pafs.FileSelector(prefix))
        if fi.path.endswith(".parquet")
    ]
    if not files:
        raise SystemExit(f"no files under s3://{prefix} — is overture.release correct?")
    print(f"{t.name}: scanning {len(files)} file footers for row groups in the bbox…")
    with ThreadPoolExecutor(max_workers=16) as pool:
        results = list(pool.map(lambda p: (p, row_group_hits(fs, p, b)), files))
    return {p: rgs for p, rgs in results if rgs}


def load_index(cfg: Config, fs: pafs.S3FileSystem, release: str, t: Theme, refresh: bool):
    path = cfg.data_dir / f"overture_{release}_{t.name}_index.json"
    bbox_key = [cfg.bbox.west, cfg.bbox.south, cfg.bbox.east, cfg.bbox.north]
    if path.exists() and not refresh:
        cached = json.loads(path.read_text(encoding="utf-8"))
        if cached.get("bbox") == bbox_key:
            return cached["files"]
    files = build_index(fs, release, t, cfg.bbox)
    path.write_text(json.dumps({"bbox": bbox_key, "files": files}, indent=1), encoding="utf-8")
    return files


def read_rows(fs: pafs.S3FileSystem, index: dict[str, list[int]], t: Theme, b: BBox) -> pa.Table:
    tables = []
    for path, rgs in index.items():
        with fs.open_input_file(path) as f:
            table = pq.ParquetFile(f).read_row_groups(rgs, columns=list(t.columns))
        bb = table.column("bbox")
        mask = pc.and_(
            pc.and_(
                pc.greater_equal(pc.struct_field(bb, "xmax"), b.west),
                pc.less_equal(pc.struct_field(bb, "xmin"), b.east),
            ),
            pc.and_(
                pc.greater_equal(pc.struct_field(bb, "ymax"), b.south),
                pc.less_equal(pc.struct_field(bb, "ymin"), b.north),
            ),
        )
        tables.append(table.filter(mask))
    if not tables:
        return pa.table({c: [] for c in t.columns})
    return pa.concat_tables(tables)


def osm_id(sources: list[dict[str, Any]] | None) -> str | None:
    """Overture record_id for OSM is like 'w123456789@4' → 'way/123456789'."""
    kinds = {"w": "way", "r": "relation", "n": "node"}
    for s in sources or []:
        if s.get("dataset") == "OpenStreetMap" and s.get("record_id"):
            rid = s["record_id"].split("@")[0]
            if rid[:1] in kinds and rid[1:].isdigit():
                return f"{kinds[rid[:1]]}/{rid[1:]}"
    return None


def footprint_source(sources: list[dict[str, Any]] | None) -> str:
    datasets = [s.get("dataset") for s in sources or [] if s.get("property") in ("", None)]
    datasets = datasets or [s.get("dataset") for s in sources or []]
    return datasets[0] if datasets else "unknown"


def to_frame(table: pa.Table, t: Theme) -> gpd.GeoDataFrame:
    rows = table.drop_columns(["geometry", "bbox"]).to_pylist()
    geoms = shapely.from_wkb(table.column("geometry").to_numpy(zero_copy_only=False))
    for row in rows:
        sources = row.pop("sources")
        names = row.pop("names") or {}
        row["name"] = names.get("primary")
        row["osm_id"] = osm_id(sources)
        if t is ROADS:
            # The surface of most of the segment; None where nobody has mapped it.
            row["surface"] = (row.pop("road_surface") or [{}])[0].get("value")
        if t is BUILDINGS:
            row["footprint_source"] = footprint_source(sources)
        if t is PLACES:
            name_ne = [
                r.get("value")
                for r in (names.get("rules") or [])
                if r.get("language") == "ne" and r.get("value")
            ]
            common = dict(names.get("common") or [])  # pyarrow maps arrive as (key, value) pairs
            row["name_ne"] = common.get("ne") or (name_ne or [None])[0]
            taxonomy = row.pop("taxonomy") or {}
            row["category"] = taxonomy.get("primary") or row.get("basic_category")
            row["datasets"] = ",".join(sorted({s.get("dataset") or "" for s in sources or []}))
    return gpd.GeoDataFrame(rows, geometry=list(geoms), crs="EPSG:4326")


def summarise(b: gpd.GeoDataFrame, r: gpd.GeoDataFrame, cfg: Config) -> dict[str, Any]:
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    out: dict[str, Any] = {"buildings": len(b)}
    if len(b):
        bl = b.to_crs(crs)
        out |= {
            "buildings_from_osm": int(b["osm_id"].notna().sum()),
            "buildings_by_footprint_source": b["footprint_source"].value_counts().to_dict(),
            "buildings_with_height": int(b["height"].notna().sum()),
            "buildings_with_num_floors": int(b["num_floors"].notna().sum()),
            "footprint_area_m2_median": round(float(bl.area.median()), 1),
            "footprint_area_m2_total": round(float(bl.area.sum()), 1),
        }
    out["road_segments"] = len(r)
    if len(r):
        roads = r[r["subtype"] == "road"]
        out |= {
            "road_km": round(float(roads.to_crs(crs).length.sum()) / 1000, 2),
            "road_classes": roads["class"].value_counts().to_dict(),
        }
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--refresh-index", action="store_true", help="rescan file footers")
    args = parser.parse_args()

    cfg = load_config()
    release = cfg.raw.get("overture", {}).get("release")
    if not release:
        raise SystemExit("set overture.release in config.yaml (e.g. 2026-11-18.0)")
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    fs = s3()

    frames = {}
    for t in (BUILDINGS, ROADS, PLACES, WATER, LAND_USE, INFRA, LAND):
        index = load_index(cfg, fs, release, t, args.refresh_index)
        n_rg = sum(len(v) for v in index.values())
        print(f"{t.name}: reading {n_rg} row groups from {len(index)} files")
        frames[t.name] = to_frame(read_rows(fs, index, t, cfg.bbox), t)

    buildings, roads = frames["buildings"], frames["roads"]
    buildings.to_file(cfg.data_dir / "overture_buildings.geojson", driver="GeoJSON")
    roads.to_file(cfg.data_dir / "overture_roads.geojson", driver="GeoJSON")
    places = frames["places"]
    places.to_file(cfg.data_dir / "overture_places.geojson", driver="GeoJSON")
    water = frames["water"]
    water.to_file(cfg.data_dir / "overture_water.geojson", driver="GeoJSON")

    for t in (LAND_USE, INFRA, LAND):
        frames[t.name].to_file(cfg.data_dir / f"overture_{t.name}.geojson", driver="GeoJSON")

    summary = {
        "release": release,
        **summarise(buildings, roads, cfg),
        "places": len(places),
        "water": len(water),
    }
    out: Path = cfg.data_dir / "overture_summary.json"
    out.write_text(json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(summary, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
