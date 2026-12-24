"""Step 06: measured extras for the client: trees, roof colours, growth years, real land.

Everything here is measured from open data, never invented:

  trees       crowns in Meta / WRI's 1 m canopy-height map, kept only where Sentinel-2 still
              saw green in late 2023 and where no building or carriageway stands
  roofs       blue or red metal roofs, read from a median of clear Sentinel-2 scenes
              (10 m pixels, so only for roofs big enough to fill one)
  built       the year a building first shows in Google Open Buildings 2.5D Temporal,
  raised      and the year an existing one gained floors; only clear, lasting steps count
  barriers    walls and fences mapped in OpenStreetMap
  outskirts   roads and trees round the modelled town
  land.webp   the same Sentinel-2 median, 16 km across, brightened for display

Needs data/gob25d_<year>.tif from `03_fetch_heights.py --all-years`.
Writes client/public/tiles/extras.json and client/public/textures/land.webp.
Run with: uv run --group facades python 06_surroundings.py
"""

from __future__ import annotations

import importlib
import json
import math
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import numpy as np
import rasterio
import shapely
from PIL import Image
from pyproj import Transformer
from rasterio.features import geometry_mask
from rasterio.windows import Window, from_bounds
from rasterio.windows import transform as window_transform
from shapely.geometry import LineString, Point, Polygon, box, mapping
from shapely.strtree import STRtree

from itahari_pipeline.config import PIPELINE_DIR, BBox, Config, load_config
from itahari_pipeline.geo import from_local, local_crs

CLIENT = PIPELINE_DIR.parent / "client" / "public"
SCENES = (
    "2023/10/S2B_45RWK_20231029_0_L2A",
    "2023/11/S2A_45RWK_20231110_0_L2A",
    "2023/11/S2A_45RWK_20231113_0_L2A",
    "2023/11/S2A_45RWK_20231120_0_L2A",
    "2023/12/S2A_45RWK_20231203_0_L2A",
)
S2_URL = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/45/R/WK"
CANOPY_URL = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/"
LAND_HALF_M = 8000
TOWN_HALF_M = 1100
TREES_HALF_M = 2600
MIN_TREE_M = 2
MAX_TOWN_TREE_M = 20  # taller "crowns" in town are towers, not trees
MIN_NDVI = 0.28
MIN_NDVI_TOWN = 0.2  # a 10 m pixel in town is mostly roof

ROAD_WIDTHS = {
    "motorway": 16,
    "trunk": 14,
    "primary": 11,
    "secondary": 8,
    "tertiary": 6.5,
    "unclassified": 5,
    "residential": 4.5,
}


def gdal_env() -> rasterio.Env:
    ca = os.environ.get("GDAL_CURL_CA_BUNDLE") or os.environ.get("CURL_CA_BUNDLE")
    opts = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "CPL_VSIL_CURL_USE_HEAD": "NO"}
    if ca:
        opts["GDAL_CURL_CA_BUNDLE"] = ca
    return rasterio.Env(**opts)


# ------------------------------------------------------------------------------ satellite


def read_scene(cfg: Config, scene: str, asset: str) -> np.ndarray:
    with gdal_env(), rasterio.open(f"/vsicurl/{S2_URL}/{scene}/{asset}.tif") as src:
        t = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
        cx, cy = t.transform(cfg.origin_lon, cfg.origin_lat)
        h = LAND_HALF_M
        win = from_bounds(cx - h, cy - h, cx + h, cy + h, src.transform)
        return src.read(window=win.round_offsets().round_lengths()).astype(np.float32)


def satellite(cfg: Config) -> tuple[np.ndarray, np.ndarray]:
    """Median true colour (3, n, n) and NDVI (n, n) over the clear scenes."""
    jobs = [(s, a) for s in SCENES for a in ("TCI", "B04", "B08")]
    with ThreadPoolExecutor(max_workers=8) as pool:
        got = dict(zip(jobs, pool.map(lambda j: read_scene(cfg, *j), jobs), strict=True))
    rgb = np.median([got[(s, "TCI")] for s in SCENES], axis=0)
    red = np.median([got[(s, "B04")][0] for s in SCENES], axis=0)
    nir = np.median([got[(s, "B08")][0] for s in SCENES], axis=0)
    return rgb, (nir - red) / np.maximum(nir + red, 1)


def write_land(rgb: np.ndarray) -> None:
    """Surface reflectance is dark on screen: lift it, keeping the hue."""
    x = np.clip(rgb / 255, 0, 1)
    lum = x.mean(0, keepdims=True)
    lifted = np.clip(lum * 1.35, 0, 1) ** 0.72
    out = np.clip(x / np.maximum(lum, 1e-3) * lifted, 0, 1)
    img = Image.fromarray((out.transpose(1, 2, 0) * 255).astype(np.uint8))
    img = img.resize((1600, 1600), Image.LANCZOS)
    img.save(CLIENT / "textures" / "land.webp", quality=80, method=6)


def sample(grid: np.ndarray, x: float, north: float) -> Any:
    """Value of a satellite grid at local metres (grid north and local north agree)."""
    n = grid.shape[-1]
    c = min(n - 1, max(0, int((x + LAND_HALF_M) / (2 * LAND_HALF_M) * n)))
    r = min(n - 1, max(0, int((LAND_HALF_M - north) / (2 * LAND_HALF_M) * n)))
    return grid[..., r, c]


def roof_colour(rgb: np.ndarray, poly: Polygon) -> str | None:
    """'blue' or 'red' when a metal roof clearly colours the pixels it fills."""
    if poly.area < 70:
        return None
    pts = [poly.representative_point()]
    px = np.mean([sample(rgb, p.x, p.y) for p in pts], axis=0)
    r, g, b = (float(v) for v in px)
    if b > r * 1.12 and b > g * 1.06 and b > 70:
        return "blue"
    if r > g * 1.22 and r > b * 1.28 and r > 85:
        return "red"
    return None


# ---------------------------------------------------------------------------------- trees


def quadkey(lon: float, lat: float, zoom: int = 9) -> str:
    n = 2**zoom
    x = int((lon + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return "".join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(zoom - 1, -1, -1))


def canopy(cfg: Config) -> tuple[np.ndarray, float]:
    """Canopy heights (m) centred on the origin, and the pixel size in metres."""
    url = f"/vsicurl/{CANOPY_URL}{quadkey(cfg.origin_lon, cfg.origin_lat)}.tif"
    with gdal_env(), rasterio.open(url) as src:
        t = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
        cx, cy = t.transform(cfg.origin_lon, cfg.origin_lat)
        scale = math.cos(math.radians(cfg.origin_lat))  # Web Mercator → ground metres
        h = TREES_HALF_M / scale
        win = from_bounds(cx - h, cy - h, cx + h, cy + h, src.transform)
        a = src.read(1, window=win.round_offsets().round_lengths()).astype(np.float32)
        return a, src.res[0] * scale


def shifted(a: np.ndarray, dr: int, dc: int) -> np.ndarray:
    out = np.zeros_like(a)
    n, m = a.shape
    out[max(0, dr) : n + min(0, dr), max(0, dc) : m + min(0, dc)] = a[
        max(0, -dr) : n - max(0, dr), max(0, -dc) : m - max(0, dc)
    ]
    return out


def crowns(a: np.ndarray, px: float) -> list[tuple[float, float, float, float]]:
    """Tree tops as (x, north, height, crown radius): peaks of the smoothed canopy."""
    ring = [(r, c) for r in range(-1, 2) for c in range(-1, 2)]
    s = sum(shifted(a, r, c) for r, c in ring) / 9
    peak = s >= MIN_TREE_M * 0.8
    reach = 3
    for r in range(-reach, reach + 1):
        for c in range(-reach, reach + 1):
            if (r, c) == (0, 0) or r * r + c * c > reach * reach + 1:
                continue
            o = shifted(s, r, c)
            # Ties go to the pixel that comes first, so a plateau gives one tree.
            peak &= (s > o) if (r, c) < (0, 0) else (s >= o)
    peak &= a >= MIN_TREE_M
    n, m = a.shape
    out = []
    for r, c in zip(*np.nonzero(peak), strict=True):
        top = float(a[r, c])
        spans = []
        for k in range(8):
            dy, dx = math.sin(k * math.pi / 4), math.cos(k * math.pi / 4)
            d = 1
            while d < 9:
                rr, cc = round(r + dy * d), round(c + dx * d)
                if not (0 <= rr < n and 0 <= cc < m) or s[rr, cc] < max(1.5, s[r, c] * 0.5):
                    break
                d += 1
            spans.append(d * px)
        radius = min(7.0, max(1.2, sum(spans) / 8))
        out.append(((c + 0.5 - m / 2) * px, (n / 2 - r - 0.5) * px, top, radius))
    return out


# --------------------------------------------------------------------------------- growth


def single_step(row: np.ndarray) -> tuple[int, float, float]:
    """Best split of a series into two level parts: (index, mean before, mean after)."""
    best = (math.inf, 1, 0.0, 0.0)
    for k in range(1, len(row)):
        a, b = row[:k].mean(), row[k:].mean()
        err = ((row[:k] - a) ** 2).sum() + ((row[k:] - b) ** 2).sum()
        best = min(best, (float(err), k, float(a), float(b)))
    return best[1:]


def built_step(presence: np.ndarray) -> int | None:
    """Index of the year a footprint filled in for good, or None if it was always there."""
    k, before, after = single_step(presence)
    # The first year has fewer satellite passes: ask for a clearer gap there.
    empty = 0.15 if k == 1 else 0.30
    lasting = presence[k:].min() > before + 0.12
    return k if before < empty and after > 0.42 and after - before > 0.3 and lasting else None


def raised_step(height: np.ndarray) -> tuple[int, float] | None:
    """(index, metres gained) when a standing building clearly grew by a floor or more."""
    k, before, after = single_step(height)
    if before > 2.5 and after - before > 3.2 and height[k:].min() > height[:k].max():
        return k, after - before
    return None


def growth(cfg: Config, polys: dict[str, Polygon]) -> tuple[dict, dict]:
    years = cfg.raw["heights"]["years"]
    rasters = {}
    for y in years:
        with rasterio.open(cfg.data_dir / f"gob25d_{y}.tif") as src:
            rasters[y], transform, crs = src.read(), src.transform, src.crs
    t = Transformer.from_crs(local_crs(cfg.origin_lat, cfg.origin_lon), crs, always_xy=True)
    ids, presence, height = [], [], []
    for bid, poly in polys.items():
        p = shapely.transform(poly, lambda q: np.column_stack(t.transform(q[:, 0], q[:, 1])))
        inner = p.buffer(-1)
        p = p if inner.is_empty else inner
        x0, y0, x1, y1 = p.bounds
        c0, r1 = ~transform * (x0, y0)
        c1, r0 = ~transform * (x1, y1)
        win = Window(max(int(c0), 0), max(int(r0), 0), int(c1 - c0) + 2, int(r1 - r0) + 2)
        rs, cs = win.toslices()
        mask = ~geometry_mask(
            [mapping(p)], (int(win.height), int(win.width)), window_transform(win, transform)
        )
        pr, hh = [], []
        for y in years:
            a = rasters[y][:, rs, cs]
            m = mask[: a.shape[1], : a.shape[2]] & (a[1] > -1)
            pr.append(float(a[2][m].mean()) if m.any() else 0.0)
            hh.append(float(np.percentile(a[1][m], 75)) if m.any() else 0.0)
        ids.append(bid)
        presence.append(pr)
        height.append(hh)
    # The model reads some years brighter than others: level them on the town's median.
    pres, high = np.array(presence), np.array(height)
    pres = np.clip(pres * (np.median(pres, 0).mean() / np.median(pres, 0)), 0, 1)
    high = high * (np.median(high) / np.median(high, 0))
    built, raised = {}, {}
    for bid, pr, hh in zip(ids, pres, high, strict=True):
        k = built_step(pr)
        if k is not None:
            built[bid] = years[k]
        elif (up := raised_step(hh)) is not None:
            raised[bid] = [years[up[0]], round(up[1], 1)]
    return built, raised


# ------------------------------------------------------------------------------- map data


def around(cfg: Config, half_m: float) -> BBox:
    t = from_local(cfg.origin_lat, cfg.origin_lon)
    west, south = t.transform(-half_m, -half_m)
    east, north = t.transform(half_m, half_m)
    return BBox(west=west, south=south, east=east, north=north)


def overture(cfg: Config) -> dict[str, list[dict[str, Any]]]:
    step2 = importlib.import_module("02_fetch_overture")
    release = cfg.raw["overture"]["release"]
    base = ("id", "geometry", "bbox", "names", "subtype", "class")
    jobs = [
        (step2.Theme("roads", "transportation", "segment", base), around(cfg, 7600)),
        (step2.Theme("infrastructure", "base", "infrastructure", base), around(cfg, 1200)),
    ]

    def run(job: tuple[Any, BBox]) -> tuple[str, list[dict[str, Any]]]:
        theme, area = job
        fs = step2.s3()
        index = step2.build_index(fs, release, theme, area)
        return theme.name, step2.read_rows(fs, index, theme, area).to_pylist()

    with ThreadPoolExecutor(max_workers=2) as pool:
        got = dict(pool.map(run, jobs))
    t = Transformer.from_crs("EPSG:4326", local_crs(cfg.origin_lat, cfg.origin_lon), always_xy=True)
    for rows in got.values():
        for row in rows:
            geom = shapely.from_wkb(row["geometry"])
            row["geom"] = shapely.transform(
                geom, lambda q: np.column_stack(t.transform(q[:, 0], q[:, 1]))
            )
    return got


def flat(line: LineString, tolerance: float) -> list[int]:
    """Scene coordinates (x, z = -north) in decimetres."""
    return [v for x, n in line.simplify(tolerance).coords for v in (round(x * 10), round(-n * 10))]


def lines(geom: Any) -> list[LineString]:
    parts = getattr(geom, "geoms", [geom])
    return [g for g in parts if isinstance(g, LineString) and g.length > 1]


def main() -> None:
    cfg = load_config()
    city = json.loads((CLIENT / "tiles" / "phase0.json").read_text(encoding="utf-8"))
    polys = {}
    for b in city["buildings"]:
        ring = b["polys"][0][0]
        polys[b["id"]] = Polygon([(ring[i], -ring[i + 1]) for i in range(0, len(ring), 2)])

    with ThreadPoolExecutor(max_workers=3) as pool:
        sat, tops, maps = (
            pool.submit(satellite, cfg),
            pool.submit(canopy, cfg),
            pool.submit(overture, cfg),
        )
        rgb, ndvi = sat.result()
        heights, px = tops.result()
        layers = maps.result()
    write_land(rgb)

    roofs = {bid: c for bid, p in polys.items() if (c := roof_colour(rgb, p))}
    built, raised = growth(cfg, polys)

    # Trees: never through a roof, never on a carriageway.
    footprints = list(polys.values())
    houses = STRtree(footprints)
    streets = [
        LineString([(p[i], -p[i + 1]) for i in range(0, len(p), 2)]).buffer(r["w"] * 0.42)
        for r in city["roads"]
        if len(p := r["pts"]) >= 4
    ]
    outer_streets = [
        g.buffer(ROAD_WIDTHS[r["class"]] * 0.5)
        for r in layers["roads"]
        if r["class"] in ROAD_WIDTHS
        for g in lines(r["geom"])
    ]
    roads = STRtree(streets + outer_streets)
    town_trees: list[int] = []
    far_trees: list[int] = []
    for x, north, h, radius in crowns(heights, px):
        town = max(abs(x), abs(north)) < TOWN_HALF_M
        if sample(ndvi, x, north) < (MIN_NDVI_TOWN if town else MIN_NDVI):
            continue
        if h > MAX_TOWN_TREE_M if town else h < 4:
            continue
        p = Point(x, north)
        if len(houses.query(p, predicate="intersects")) or len(
            roads.query(p, predicate="intersects")
        ):
            continue
        (town_trees if town else far_trees).extend(
            [round(x * 10), round(-north * 10), round(h * 10), round(radius * 10)]
        )

    limit = box(-LAND_HALF_M, -LAND_HALF_M, LAND_HALF_M, LAND_HALF_M)
    inner = box(-1040, -1040, 1040, 1040)
    outskirts_roads = []
    for r in layers["roads"]:
        w = ROAD_WIDTHS.get(r["class"])
        reach = 2600 if (w or 0) < 6 else LAND_HALF_M
        if not w:
            continue
        area = limit.intersection(box(-reach, -reach, reach, reach)).difference(inner)
        for g in lines(r["geom"].intersection(area)):
            outskirts_roads.append([round(w * 10), *flat(g, 1.5)])
    barriers = [
        [r["class"], *flat(g, 0.2)]
        for r in layers["infrastructure"]
        if r["class"] in ("wall", "fence")
        for part in getattr(r["geom"], "geoms", [r["geom"]])
        for g in lines(part.exterior if isinstance(part, Polygon) else part)
        if g.within(box(-1100, -1100, 1100, 1100))
    ]

    out = {
        "version": 1,
        "note": "Measured from open data by pipeline/06_surroundings.py. Lengths in decimetres.",
        "attribution": "Contains modified Copernicus Sentinel data 2023. Trees: Meta / WRI "
        "canopy height (CC BY 4.0). Growth: Google Open Buildings 2.5D Temporal (CC BY 4.0). "
        "Roads, walls: OpenStreetMap contributors / Overture Maps (ODbL).",
        "years": cfg.raw["heights"]["years"],
        "built": built,
        "raised": raised,
        "roofs": roofs,
        "trees": town_trees,
        "farTrees": far_trees,
        "barriers": barriers,
        "roads": outskirts_roads,
    }
    path = CLIENT / "tiles" / "extras.json"
    path.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    counts = {k: len(v) for k, v in out.items() if isinstance(v, (list, dict))}
    counts["trees"] //= 4
    counts["farTrees"] //= 4
    print(f"wrote {path.name} ({path.stat().st_size / 1e3:.0f} kB): {counts}")


if __name__ == "__main__":
    main()
