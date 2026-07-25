"""Draw a top-down SVG of the fetched buildings and roads (local metres, north up).

Buildings are coloured by footprint source so OSM coverage gaps stand out.
Run with: uv run python preview_map.py  → out/preview.svg
"""

from __future__ import annotations

import geopandas as gpd
from shapely.geometry import LineString, MultiPolygon, Polygon

from itahari_pipeline.config import load_config
from itahari_pipeline.geo import local_crs

SOURCE_COLOURS = {
    "OpenStreetMap": "#E8B23A",
    "Google Open Buildings": "#C81E1E",
    "Microsoft ML Buildings": "#2F6DB5",
}
ROAD_STYLE = {  # class: (colour, width in metres)
    "trunk": ("#1D1A16", 14),
    "primary": ("#1D1A16", 11),
    "secondary": ("#3B3B3B", 8),
    "tertiary": ("#3B3B3B", 7),
}
DEFAULT_ROAD = ("#6B6B6B", 4)


def path_d(coords) -> str:
    pts = [f"{x:.1f},{-y:.1f}" for x, y in coords]
    return "M" + "L".join(pts)


def polygon_d(p: Polygon) -> str:
    rings = [p.exterior, *p.interiors]
    return "".join(path_d(r.coords) + "Z" for r in rings)


def main() -> None:
    cfg = load_config()
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    b = gpd.read_file(cfg.data_dir / "overture_buildings.geojson").to_crs(crs)
    r = gpd.read_file(cfg.data_dir / "overture_roads.geojson").to_crs(crs)
    r = r[r["subtype"] == "road"]

    half = 520
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{-half} {-half} {2 * half} {2 * half}" '
        f'width="1600" height="1600">',
        f'<rect x="{-half}" y="{-half}" width="{2 * half}" height="{2 * half}" fill="#DCE3C4"/>',
    ]
    for _, row in r.iterrows():
        colour, width = ROAD_STYLE.get(row["class"], DEFAULT_ROAD)
        geom = row.geometry
        lines = geom.geoms if geom.geom_type == "MultiLineString" else [geom]
        for line in lines:
            if isinstance(line, LineString):
                parts.append(
                    f'<path d="{path_d(line.coords)}" fill="none" stroke="{colour}" '
                    f'stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" '
                    'opacity="0.55"/>'
                )
    for _, row in b.iterrows():
        colour = SOURCE_COLOURS.get(row["footprint_source"], "#888888")
        geom = row.geometry
        polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
        d = "".join(polygon_d(p) for p in polys if isinstance(p, Polygon))
        parts.append(
            f'<path d="{d}" fill="{colour}" fill-rule="evenodd" stroke="#1D1A16" '
            'stroke-width="0.3"/>'
        )
    parts.append('<circle cx="0" cy="0" r="6" fill="none" stroke="#C81E1E" stroke-width="2"/>')
    legend = [("OSM", "#E8B23A"), ("Google ML", "#C81E1E"), ("Microsoft ML", "#2F6DB5")]
    for i, (label, colour) in enumerate(legend):
        y = -half + 20 + i * 22
        parts.append(
            f'<rect x="{-half + 16}" y="{y - 12}" width="14" height="14" fill="{colour}"/>'
        )
        parts.append(
            f'<text x="{-half + 38}" y="{y}" font-family="sans-serif" font-size="16">{label}</text>'
        )
    parts.append(
        f'<text x="{-half + 16}" y="{half - 16}" font-family="sans-serif" font-size="13">'
        "Itahari Chowk ±500 m · north up · © OpenStreetMap contributors, Overture Maps</text>"
    )
    parts.append("</svg>")

    cfg.out_dir.mkdir(parents=True, exist_ok=True)
    out = cfg.out_dir / "preview.svg"
    out.write_text("\n".join(parts), encoding="utf-8")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
