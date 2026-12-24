"""Phase 0 export: one JSON file with every building and road, in local metres.

Covers about 1 km round the chowk in every direction. Coordinates
use the client's convention: x = east, z = -north, metres from Itahari Chowk.

Format (client/src/world/phase0.ts reads it):
  {
    "version": 2,
    "origin": {"lat", "lon"},
    "attribution": "...",
    "buildings": [{"id", "seed", "floors", "h", "hs", "polys": [[ring, hole, ...], ...],
                   "paint"?, "lm"?, "roof"?, "a"? (archetype)}],
    "roads": [{"cls", "w", "pts": [x0, z0, x1, z1, ...], "s"? ("paved" | "earth")}],
    "areas": [{"kind": "water" | "asphalt", "polys": [[ring, hole, ...], ...]}],
    "landmarks": [{"id", "en", "ne"?, "kind", "status", "x", "z", "top", "monument"?}]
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

# Approximate paved widths in metres by Overture road class. The two highways are wide:
# buildings stand a median 24 m from the Mahendra Highway's centre line and 18 m from the
# Koshi Highway's (see 05_classify.SHOP_FRONT_M), with forecourts between road and shops.
ROAD_WIDTHS = {
    "motorway": 20,
    "trunk": 20,
    "primary": 14,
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


def roundabout_center(roads: gpd.GeoDataFrame, x: float, north: float) -> Point | None:
    """Centre of the roundabout ring nearest (x, north): the centroid of the road-network
    face that contains the point (OSM draws the chowk's lanes as a small ring)."""
    at = Point(x, north)
    near = roads[roads.geometry.distance(at) < 60]
    faces = [f for f in polygonize(unary_union(list(near.geometry))) if f.area < 5000]
    containing = [f for f in faces if f.contains(at)] or [f for f in faces if f.distance(at) < 15]
    if not containing:
        return None
    return min(containing, key=lambda f: f.area).centroid


def junction_surface(
    roads: gpd.GeoDataFrame,
    buildings: gpd.GeoDataFrame,
    center: Point,
    radius: float = 42.0,
    close_m: float = 10.0,
    core_m: float = 26.0,
) -> Polygon | None:
    """One continuous paved area for a big junction like Itahari Chowk.

    OSM maps the chowk as separate lanes around a small ring, which drew as road strips
    with bare ground between them. On the ground it is one open sheet of asphalt around
    the monument (owner's photos), so: buffer each road by half its width, merge, fill
    the gaps between the arms (morphological closing), keep it within `radius` of the
    centre and off building footprints (plus a 1 m kerb).
    """
    near = roads[roads.geometry.distance(center) < radius + 30]
    if near.empty:
        return None
    strips = [
        g.buffer(ROAD_WIDTHS.get(c or "", DEFAULT_ROAD_WIDTH) / 2)
        for g, c in zip(near.geometry, near["class"], strict=True)
    ]
    # Close the gaps between arms, and pave the open core around the monument.
    paved = unary_union([*strips, center.buffer(core_m)]).buffer(close_m).buffer(-close_m)
    paved = paved.intersection(center.buffer(radius, quad_segs=32))
    polys = paved.geoms if isinstance(paved, MultiPolygon) else [paved]
    paved = unary_union([Polygon(p.exterior) for p in polys if isinstance(p, Polygon)])
    blocks = buildings[buildings.geometry.distance(center) < radius + 30].geometry.buffer(1.0)
    if len(blocks):
        paved = paved.difference(unary_union(list(blocks)))
    parts = paved.geoms if isinstance(paved, MultiPolygon) else [paved]
    main = [p for p in parts if isinstance(p, Polygon) and p.distance(center) < 1.0]
    return max(main, key=lambda p: p.area) if main else None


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
        if isinstance(row.get("archetype"), str):
            rec["a"] = row["archetype"]
        buildings.append(rec)

    roads = []
    for _, row in r[r["subtype"] == "road"].iterrows():
        geom = row.geometry.simplify(SIMPLIFY_M)
        lines = geom.geoms if isinstance(geom, MultiLineString) else [geom]
        for line in lines:
            if isinstance(line, LineString) and len(line.coords) >= 2:
                cls = row["class"] or "unknown"
                rec = {
                    "cls": cls,
                    "w": ROAD_WIDTHS.get(cls, DEFAULT_ROAD_WIDTH),
                    "pts": flat_line(line),
                }
                if row.get("surface") in ("unpaved", "gravel", "dirt"):
                    rec["s"] = "earth"
                elif row.get("surface") in ("paved", "paving_stones"):
                    rec["s"] = "paved"
                roads.append(rec)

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
        if not lm.get("junction"):
            continue
        center = roundabout_center(r, lm["x"], -lm["z"])
        if center is None:
            print(f"warning: no roundabout ring found for {lm['id']}")
            continue
        lm["x"], lm["z"] = round(center.x, 1), round(-center.y, 1)  # monument goes here
        surface = junction_surface(r, b, center)
        if surface is None:
            print(f"warning: could not build the junction surface for {lm['id']}")
        else:
            areas.append({"kind": "asphalt", "polys": flat_polys(surface.simplify(SIMPLIFY_M))})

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
                for k in ("id", "en", "ne", "kind", "status", "x", "z", "top", "monument")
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
