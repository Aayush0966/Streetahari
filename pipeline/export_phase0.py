"""Phase 0 export: one JSON file with every building and road, in local metres.

A stand-in for step 07's binary tiles while the area is only ~1 km². Coordinates
use the client's convention: x = east, z = -north, metres from Itahari Chowk.

Format (client/src/world/phase0.ts reads it):
  {
    "version": 2,
    "origin": {"lat", "lon"},
    "attribution": "...",
    "buildings": [{"id", "seed", "floors", "h", "hs", "polys": [[ring, hole, ...], ...],
                   "paint"?, "lm"?, "roof"?}],
    "roads": [{"cls", "w", "pts": [x0, z0, x1, z1, ...]}],
    "areas": [{"kind": "water" | "garden", "polys": [[ring, hole, ...], ...]}],
    "landmarks": [{"id", "en", "ne"?, "kind", "status", "x", "z", "top"}]
  }
where each ring is a flat [x0, z0, x1, z1, ...] list without the closing point.

Run with: uv run python export_phase0.py  → client/public/tiles/phase0.json
"""

from __future__ import annotations

import json

import geopandas as gpd
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon
from shapely.geometry.polygon import orient
from shapely.ops import polygonize, unary_union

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


def roundabout_island(roads: gpd.GeoDataFrame, x: float, north: float) -> Polygon | None:
    """The garden island inside the roundabout nearest (x, north), from road centre lines.

    Polygonises the road network around the point, takes the face that contains it, and
    shrinks that by half the ring road's width so the island meets the drawn kerb.
    """
    at = Point(x, north)
    near = roads[roads.geometry.distance(at) < 60]
    faces = [f for f in polygonize(unary_union(list(near.geometry))) if f.area < 5000]
    containing = [f for f in faces if f.contains(at)] or [f for f in faces if f.distance(at) < 15]
    if not containing:
        return None
    face = min(containing, key=lambda f: f.area)
    ring = near[near.geometry.distance(face.exterior) < 1.0]
    half_w = max(ROAD_WIDTHS.get(c, DEFAULT_ROAD_WIDTH) for c in ring["class"].fillna("")) / 2
    island = face.buffer(-half_w)
    return island if isinstance(island, Polygon) and not island.is_empty else None


def flat_polys(geom) -> list[list[list[float]]]:
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    return [polygon_rings(p) for p in polys if isinstance(p, Polygon) and not p.is_empty]


def flat_line(line: LineString) -> list[float]:
    out: list[float] = []
    for x, north in line.coords:
        out += [round(x, PRECISION), round(-north, PRECISION)]
    return out


def main() -> None:
    cfg = load_config()
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    # Step 05's output when present (landmark overrides applied), else step 04's.
    src_b = cfg.data_dir / "buildings_final.geojson"
    if not src_b.exists():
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
        rec = {
            "id": row["id"],
            "seed": int(row["seed"]),
            "floors": int(row["floors"]),
            "h": round(float(row["height_m"]), 1),
            "hs": row["height_source"],
            "polys": rings,
        }
        if isinstance(row.get("paint"), str):
            rec["paint"] = row["paint"]
        if isinstance(row.get("landmark"), str):
            rec["lm"] = row["landmark"]
        if isinstance(row.get("roof"), str):
            rec["roof"] = row["roof"]
        buildings.append(rec)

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

    landmarks_path = cfg.data_dir / "landmarks.json"
    landmarks = (
        json.loads(landmarks_path.read_text(encoding="utf-8")) if landmarks_path.exists() else []
    )

    areas = []
    water_path = cfg.data_dir / "overture_water.geojson"
    if water_path.exists():
        w = gpd.read_file(water_path).to_crs(crs)
        for geom in w.geometry:
            if isinstance(geom, Polygon | MultiPolygon):
                polys = flat_polys(geom.simplify(SIMPLIFY_M))
                if polys:
                    areas.append({"kind": "water", "polys": polys})
    for lm in landmarks:
        if lm.get("roundabout"):
            island = roundabout_island(r, lm["x"], -lm["z"])
            if island is None:
                print(f"warning: no roundabout island found for {lm['id']}")
            else:
                areas.append({"kind": "garden", "polys": flat_polys(island)})

    doc = {
        "version": 2,
        "origin": {"lat": cfg.origin_lat, "lon": cfg.origin_lon},
        "attribution": "© OpenStreetMap contributors (ODbL); Overture Maps Foundation",
        "buildings": buildings,
        "roads": roads,
        "areas": areas,
        "landmarks": [
            {
                k: lm[k]
                for k in ("id", "en", "ne", "kind", "status", "x", "z", "top")
                if lm.get(k) is not None
            }
            for lm in landmarks
        ],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
    size_kb = OUT.stat().st_size / 1024
    print(
        f"wrote {OUT} ({len(buildings)} buildings, {len(roads)} roads, {len(areas)} areas, "
        f"{len(landmarks)} landmarks, {size_kb:.0f} KB)"
    )


if __name__ == "__main__":
    main()
