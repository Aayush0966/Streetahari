"""Phase 0 export: one JSON file with every building and road, in local metres.

A stand-in for step 07's binary tiles while the area is only ~1 km². Coordinates
use the client's convention: x = east, z = -north, metres from Itahari Chowk.

Format (client/src/world/phase0.ts reads it):
  {
    "version": 1,
    "origin": {"lat", "lon"},
    "attribution": "...",
    "buildings": [{"id", "seed", "floors", "h", "hs", "polys": [[ring, hole, ...], ...]}],
    "roads": [{"cls", "w", "pts": [x0, z0, x1, z1, ...]}]
  }
where each ring is a flat [x0, z0, x1, z1, ...] list without the closing point.

Run with: uv run python export_phase0.py  → client/public/tiles/phase0.json
"""

from __future__ import annotations

import json

import geopandas as gpd
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Polygon
from shapely.geometry.polygon import orient

from itahari_pipeline.config import PIPELINE_DIR, load_config
from itahari_pipeline.geo import local_crs

OUT = PIPELINE_DIR.parent / "client" / "public" / "tiles" / "phase0.json"
SIMPLIFY_M = 0.15
PRECISION = 1  # decimals: 10 cm is finer than any of our sources

# Approximate carriageway widths in metres by Overture road class.
ROAD_WIDTHS = {
    "motorway": 14,
    "trunk": 12,
    "primary": 10,
    "secondary": 8,
    "tertiary": 7,
    "residential": 5,
    "unclassified": 5,
    "living_street": 4,
    "service": 3.5,
    "track": 3,
    "pedestrian": 3,
    "footway": 2,
    "path": 1.5,
    "cycleway": 2,
    "steps": 2,
}
DEFAULT_ROAD_WIDTH = 4


def flat_ring(coords) -> list[float]:
    pts = list(coords)[:-1]  # drop the closing point
    out: list[float] = []
    for x, north in pts:
        out += [round(x, PRECISION), round(-north, PRECISION)]
    return out


def polygon_rings(p: Polygon) -> list[list[float]]:
    p = orient(p, sign=1.0)  # CCW outer, CW holes (in east/north space)
    return [flat_ring(p.exterior.coords), *(flat_ring(r.coords) for r in p.interiors)]


def flat_line(line: LineString) -> list[float]:
    out: list[float] = []
    for x, north in line.coords:
        out += [round(x, PRECISION), round(-north, PRECISION)]
    return out


def main() -> None:
    cfg = load_config()
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    src_b = cfg.data_dir / "buildings.geojson"
    src_r = cfg.data_dir / "overture_roads.geojson"
    for src in (src_b, src_r):
        if not src.exists():
            raise SystemExit(f"{src} not found — run 02_fetch_overture.py and 04 first")

    b = gpd.read_file(src_b).to_crs(crs)
    r = gpd.read_file(src_r).to_crs(crs)

    buildings = []
    for _, row in b.iterrows():
        geom = row.geometry.simplify(SIMPLIFY_M, preserve_topology=True)
        polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
        rings = [polygon_rings(p) for p in polys if isinstance(p, Polygon) and not p.is_empty]
        rings = [pr for pr in rings if len(pr[0]) >= 6]
        if not rings:
            continue
        buildings.append(
            {
                "id": row["id"],
                "seed": int(row["seed"]),
                "floors": int(row["floors"]),
                "h": round(float(row["height_m"]), 1),
                "hs": row["height_source"],
                "polys": rings,
            }
        )

    roads = []
    for _, row in r[r["subtype"] == "road"].iterrows():
        geom = row.geometry.simplify(SIMPLIFY_M)
        lines = geom.geoms if isinstance(geom, MultiLineString) else [geom]
        for line in lines:
            if isinstance(line, LineString) and len(line.coords) >= 2:
                cls = row["class"] or "unknown"
                roads.append(
                    {
                        "cls": cls,
                        "w": ROAD_WIDTHS.get(cls, DEFAULT_ROAD_WIDTH),
                        "pts": flat_line(line),
                    }
                )

    doc = {
        "version": 1,
        "origin": {"lat": cfg.origin_lat, "lon": cfg.origin_lon},
        "attribution": "© OpenStreetMap contributors (ODbL); Overture Maps Foundation",
        "buildings": buildings,
        "roads": roads,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    size_kb = OUT.stat().st_size / 1024
    print(f"wrote {OUT} ({len(buildings)} buildings, {len(roads)} roads, {size_kb:.0f} KB)")


if __name__ == "__main__":
    main()
