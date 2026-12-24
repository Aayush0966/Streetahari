"""Step 08: the country north of the town, from the Terai to the Himalaya.

What stands between Itahari and the snow, all from open data:

  region.webp     Sentinel-2 median of the same clear scenes as step 06, 60 km across: the
                  fields, the Charkose Jhadi forest, Dharan and the hills behind it, with the
                  sun's shading taken out of the slopes so the client can light them itself
  himalaya.webp   the horizon beyond that, ray-cast from the elevation model into a strip by
                  compass bearing: four grey planes (slope east, slope south, height, distance)
  region.bin      deflated grids and lists: hill heights, forest cover, the skyline and the
                  buildings of Dharan and Bhedetar
  region.json     the layout of region.bin, the Koshi Highway up to Bhedetar, the main roads,
                  the Budhi Khola and the places worth a name

Heights are drawn a little taller than life, as the eye remembers them: see `raised` and
`stretch`. Positions are real.

Run with: uv run --group facades python 08_region.py
"""

from __future__ import annotations

import heapq
import importlib
import io
import json
import math
import urllib.request
import zlib
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import shapely
from PIL import Image
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.windows import from_bounds
from scipy import ndimage
from shapely.geometry import LineString, Polygon, box

from itahari_pipeline.config import PIPELINE_DIR, BBox, Config, load_config
from itahari_pipeline.geo import from_local, local_crs

CLIENT = PIPELINE_DIR.parent / "client" / "public"
TERRAIN_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"

# The region in scene metres (x east, z south), inside one Sentinel-2 tile.
X0, X1, Z0, Z1 = -27200, 33000, -44500, 15000
TEXTURE = 2048
PLAIN_Z = -8000  # the flat, modelled land ends here; the ground rises beyond it
HEIGHT_CELL = 125
HEIGHT_STEP = 0.25  # metres per stored unit
FOREST_CELL = 50
FOREST_NDVI = (0.60, 0.72)  # from none to full cover

# The horizon strip.
BEARINGS = (-78.0, 78.0)
ANGLES = (-1.0, 11.5)  # degrees above the horizontal, after stretching
STRIP = (4096, 400)
NEAREST_M, FARTHEST_M = 43_000, 205_000
EYE_M = 1200  # as from the hills above Dharan, where the snow shows clear of the ridges
EARTH_M = 6_371_000 * 1.16  # with the usual refraction

MAIN_ROADS = {"trunk": 11, "primary": 9, "secondary": 7, "tertiary": 6}
TOWNS = BBox(west=87.235, south=26.775, east=87.345, north=26.885)
MIN_HOUSE_M2 = 28


# ------------------------------------------------------------------------------ elevation


def tile_xy(lon: Any, lat: Any, zoom: int) -> tuple[Any, Any]:
    """Web Mercator tile coordinates, with fractions."""
    n = 2**zoom
    lat = np.radians(lat)
    return (np.asarray(lon) + 180) / 360 * n, (1 - np.arcsinh(np.tan(lat)) / np.pi) / 2 * n


def terrain(area: BBox, zoom: int, cache: Path) -> Callable[[Any, Any], np.ndarray]:
    """Elevation (m) by longitude and latitude, from the open Terrain Tiles on AWS."""
    c0, r0 = (int(v) for v in tile_xy(area.west, area.north, zoom))
    c1, r1 = (int(v) for v in tile_xy(area.east, area.south, zoom))
    cache.mkdir(parents=True, exist_ok=True)

    def fetch(at: tuple[int, int]) -> np.ndarray:
        path = cache / f"{zoom}_{at[0]}_{at[1]}.png"
        if not path.exists():
            url = f"{TERRAIN_URL}/{zoom}/{at[0]}/{at[1]}.png"
            with urllib.request.urlopen(url, timeout=60) as r:
                path.write_bytes(r.read())
        px = np.asarray(Image.open(io.BytesIO(path.read_bytes())).convert("RGB"), np.float32)
        return px[..., 0] * 256 + px[..., 1] + px[..., 2] / 256 - 32768

    tiles = [(c, r) for r in range(r0, r1 + 1) for c in range(c0, c1 + 1)]
    with ThreadPoolExecutor(max_workers=16) as pool:
        got = list(pool.map(fetch, tiles))
    wide = c1 - c0 + 1
    grid = np.vstack([np.hstack(got[i : i + wide]) for i in range(0, len(got), wide)])
    # A few pixels hold no data and read far below the plain.
    clean = ndimage.median_filter(grid, 5)
    grid = np.where(np.abs(grid - clean) > 400, clean, grid)

    def sample(lon: Any, lat: Any) -> np.ndarray:
        c, r = tile_xy(lon, lat, zoom)
        at = np.array([(r - r0) * 256 - 0.5, (c - c0) * 256 - 0.5])
        return ndimage.map_coordinates(grid, at, order=1, mode="nearest")

    return sample


def raised(above: np.ndarray) -> np.ndarray:
    """Height over the plain as drawn: true on the plain, up to 1.4 times on the hills."""
    t = np.clip((above - 150) / 550, 0, 1)
    return above * (1 + 0.4 * t * t * (3 - 2 * t))


def region_heights(cfg: Config, sample: Callable[[Any, Any], np.ndarray]) -> np.ndarray:
    """Scene heights on a regular grid from (X0, Z0) to the edge of the flat land."""
    cols = round((X1 - X0) / HEIGHT_CELL) + 1
    rows = round((PLAIN_Z - Z0) / HEIGHT_CELL) + 1
    x, z = np.meshgrid(X0 + np.arange(cols) * HEIGHT_CELL, Z0 + np.arange(rows) * HEIGHT_CELL)
    back = from_local(cfg.origin_lat, cfg.origin_lon)
    h = sample(*back.transform(x, -z))
    # The plain itself tilts gently up to the hills; the town stands on a flat one.
    px, pz = np.meshgrid(np.arange(-8000, 8001, 500), np.arange(-7000, 8001, 500))
    flat = sample(*back.transform(px, -pz)).ravel()
    fit = np.column_stack([np.ones(px.size), px.ravel(), pz.ravel()])
    plane = np.linalg.lstsq(fit, flat, rcond=None)[0]
    above = h - (plane[0] + plane[1] * x + plane[2] * z)
    # Roofs and tree tops roughen the model on the plain: smooth what is nearly level.
    smooth = ndimage.gaussian_filter(above, 3)
    rough = np.clip((ndimage.gaussian_filter(np.abs(above - smooth), 3) - 4) / 10, 0, 1)
    above = np.maximum(0, smooth + (above - smooth) * rough)
    t = np.clip((PLAIN_Z - z) / 5000, 0, 1)
    return raised(above * t * t * (3 - 2 * t)).astype(np.float32)


# ------------------------------------------------------------------------------ satellite


def satellite(cfg: Config) -> tuple[np.ndarray, np.ndarray]:
    """Median true colour (3, n, n) and NDVI (n, n) of the region."""
    step6 = importlib.import_module("06_surroundings")

    def read(job: tuple[str, str]) -> np.ndarray:
        scene, asset = job
        with (
            step6.gdal_env(),
            rasterio.open(f"/vsicurl/{step6.S2_URL}/{scene}/{asset}.tif") as src,
        ):
            t = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
            cx, cy = t.transform(cfg.origin_lon, cfg.origin_lat)
            win = from_bounds(cx + X0, cy - Z1, cx + X1, cy - Z0, src.transform)
            shape = (src.count, TEXTURE, TEXTURE)
            return src.read(window=win, out_shape=shape, resampling=Resampling.average)

    jobs = [(s, a) for s in step6.SCENES for a in ("TCI", "B04", "B08")]
    with ThreadPoolExecutor(max_workers=8) as pool:
        got = {k: v.astype(np.float32) for k, v in zip(jobs, pool.map(read, jobs), strict=True)}
    rgb = np.median([got[(s, "TCI")] for s in step6.SCENES], axis=0)
    red = np.median([got[(s, "B04")][0] for s in step6.SCENES], axis=0)
    nir = np.median([got[(s, "B08")][0] for s in step6.SCENES], axis=0)
    return rgb, (nir - red) / np.maximum(nir + red, 1)


def write_picture(rgb: np.ndarray, ndvi: np.ndarray, heights: np.ndarray) -> None:
    """Lifted like land.webp, with most of the morning sun's light and shade taken out."""
    cell = (X1 - X0) / TEXTURE
    down = round((PLAIN_Z - Z0) / (Z1 - Z0) * TEXTURE)
    at = np.meshgrid(
        np.linspace(0, heights.shape[0] - 1, down),
        np.linspace(0, heights.shape[1] - 1, TEXTURE),
        indexing="ij",
    )
    hills = np.zeros((TEXTURE, TEXTURE), np.float32)
    hills[:down] = ndimage.map_coordinates(heights, at, order=1) / 1.4
    gz, gx = np.gradient(hills, cell)
    # 10:40 local time in mid-November: the sun in the south-east, 41 degrees up.
    sun = np.array([0.31, 0.67, 0.67])
    cos = (-gx * sun[0] + sun[1] - gz * sun[2]) / np.sqrt(1 + gx * gx + gz * gz)
    lit = 0.72 + 0.28 * np.clip(cos, 0, None) / sun[1]
    x = np.clip(rgb / 255 / ndimage.gaussian_filter(lit, 1), 0, 1)
    # Shaded woods are lit by the blue sky alone; bring them back to green.
    wood = np.clip((ndvi - 0.45) / 0.2, 0, 1)
    x[2] += (np.minimum(x[2], x[1] * 0.68) - x[2]) * wood
    # What is left of the relief: level the light over a few hundred metres on the slopes.
    steep = np.clip(ndimage.gaussian_filter(np.hypot(gx, gz), 4) * 4, 0, 1)
    dim = x.mean(0)
    around = ndimage.gaussian_filter(dim, 14)
    x = np.clip(x * (around / np.maximum(dim, 0.02)) ** (0.45 * steep), 0, 1)
    lum = x.mean(0, keepdims=True)
    lifted = np.clip(lum * 1.35, 0, 1) ** 0.72
    out = np.clip(x / np.maximum(lum, 1e-3) * lifted, 0, 1)
    img = Image.fromarray((out.transpose(1, 2, 0) * 255).astype(np.uint8))
    img.save(CLIENT / "textures" / "region.webp", quality=74, method=6)


def forest_cover(ndvi: np.ndarray) -> np.ndarray:
    """0-15 on a grid of FOREST_CELL metres. Dense, even canopy only, not orchards."""
    lo, hi = FOREST_NDVI
    cover = np.clip((ndvi - lo) / (hi - lo), 0, 1)
    cover = np.minimum(cover, ndimage.uniform_filter(cover, 5) * 1.35)
    rows, cols = round((Z1 - Z0) / FOREST_CELL), round((X1 - X0) / FOREST_CELL)
    at = np.meshgrid(
        (np.arange(rows) + 0.5) / rows * TEXTURE - 0.5,
        (np.arange(cols) + 0.5) / cols * TEXTURE - 0.5,
        indexing="ij",
    )
    return np.round(ndimage.map_coordinates(cover, at, order=1, mode="nearest") * 15)


# -------------------------------------------------------------------------------- horizon


def stretch(d: np.ndarray) -> np.ndarray:
    """How much taller than life a range at distance d (m) is drawn. The snow peaks really
    stand under 3 degrees high, behind nearer hills; people remember them far taller."""
    return np.interp(d, [40_000, 60_000, 90_000, 120_000], [1.3, 1.5, 2.4, 3.3])


def horizon(cfg: Config, sample: Callable[[Any, Any], np.ndarray]) -> np.ndarray:
    """Ray-cast the ranges into himalaya.webp; returns the skyline in rows from the foot."""
    wide, tall = STRIP
    bearing = np.radians(np.linspace(*BEARINGS, wide))
    d = np.arange(NEAREST_M, FARTHEST_M, 80.0)
    lat = cfg.origin_lat + d[None] * np.cos(bearing)[:, None] / 110_850
    lon = cfg.origin_lon + d[None] * np.sin(bearing)[:, None] / (111_320 * np.cos(np.radians(lat)))
    h = sample(lon, lat)
    step = 0.0012  # degrees: about 130 m
    east = (sample(lon + step, lat) - sample(lon - step, lat)) / (2 * step * 98_500)
    south = (sample(lon, lat - step) - sample(lon, lat + step)) / (2 * step * 110_850)
    angle = np.degrees((h - EYE_M - d * d / (2 * EARTH_M)) / d) * stretch(d)
    seen = np.maximum.accumulate(angle, axis=1)
    rows = np.linspace(*ANGLES, tall)
    planes = np.zeros((4, tall, wide), np.float32)
    skyline = (seen[:, -1] - ANGLES[0]) / (ANGLES[1] - ANGLES[0]) * (tall - 1)
    for c in range(wide):
        # The first ground along the ray that reaches this high; sky repeats the crest.
        k = np.minimum(np.searchsorted(seen[c], np.minimum(rows, seen[c, -1])), len(d) - 1)
        planes[0, :, c] = east[c, k]
        planes[1, :, c] = south[c, k]
        planes[2, :, c] = h[c, k] / 8900
        planes[3, :, c] = (d[k] - NEAREST_M) / (FARTHEST_M - NEAREST_M)
    planes[:2] = 0.5 + 0.5 * planes[:2] / np.sqrt(1 + planes[0] ** 2 + planes[1] ** 2)
    stack = np.clip(planes[:, ::-1], 0, 1).reshape(4 * tall, wide)
    img = Image.fromarray(np.round(stack * 255).astype(np.uint8), "L")
    img.save(CLIENT / "textures" / "himalaya.webp", quality=62, method=6)
    return np.clip(skyline / (tall - 1), 0, 1)


# ------------------------------------------------------------------------------- map data


def overture(cfg: Config) -> dict[str, list[dict[str, Any]]]:
    step2 = importlib.import_module("02_fetch_overture")
    release = cfg.raw["overture"]["release"]
    base = ("id", "geometry", "bbox", "names", "subtype", "class")
    valley = BBox(west=87.15, south=26.62, east=87.40, north=26.90)
    jobs = [
        (step2.Theme("roads", "transportation", "segment", base), valley),
        (step2.Theme("water", "base", "water", base), valley),
        (step2.Theme("houses", "buildings", "building", ("id", "geometry", "bbox")), TOWNS),
    ]

    def run(job: tuple[Any, BBox]) -> tuple[str, list[dict[str, Any]]]:
        theme, area = job
        fs = step2.s3()
        index = step2.build_index(fs, release, theme, area)
        return theme.name, step2.read_rows(fs, index, theme, area).to_pylist()

    with ThreadPoolExecutor(max_workers=3) as pool:
        got = dict(pool.map(run, jobs))
    t = Transformer.from_crs("EPSG:4326", local_crs(cfg.origin_lat, cfg.origin_lon), always_xy=True)

    def scene(q: np.ndarray) -> np.ndarray:
        x, north = t.transform(q[:, 0], q[:, 1])
        return np.column_stack([x, -north])

    for rows in got.values():
        for row in rows:
            row["geom"] = shapely.transform(shapely.from_wkb(row["geometry"]), scene)
    return got


def lines(geom: Any) -> list[LineString]:
    return [g for g in getattr(geom, "geoms", [geom]) if isinstance(g, LineString) and g.length > 1]


def route(
    roads: list[LineString], start: tuple[float, float], end: tuple[float, float]
) -> list[tuple[float, float]]:
    """Shortest way along the roads between the vertices nearest to two points."""
    links: dict[tuple[float, float], list[tuple[float, tuple[float, float]]]] = {}
    for g in roads:
        pts = [(round(x, 1), round(z, 1)) for x, z in g.coords]
        for a, b in pairwise(pts):
            d = math.dist(a, b)
            links.setdefault(a, []).append((d, b))
            links.setdefault(b, []).append((d, a))
    if not links:
        return []
    first, last = (min(links, key=lambda p, q=q: math.dist(p, q)) for q in (start, end))
    came: dict[tuple[float, float], tuple[float, float] | None] = {}
    heap: list[tuple[float, tuple[float, float], tuple[float, float] | None]] = [(0, first, None)]
    while heap:
        d, at, before = heapq.heappop(heap)
        if at in came:
            continue
        came[at] = before
        if at == last:
            break
        for step, to in links[at]:
            if to not in came:
                heapq.heappush(heap, (d + step, to, at))
    path = []
    at: tuple[float, float] | None = last if last in came else None
    while at:
        path.append(at)
        at = came[at]
    return path[::-1]


def river_sections(stream: LineString, bed: Any, gap: float = 25) -> list[list[int]]:
    """Along the stream every `gap` metres: x, z and how far the bed reaches to the left and
    right (metres, looking downstream). Smoothed: the mapped banks jump about."""
    points, reach = [], []
    for d in np.arange(0, stream.length, gap):
        p, q = stream.interpolate(d), stream.interpolate(d + 5)
        dx, dz = (q.x - p.x) / 5, (q.y - p.y) / 5
        sides = []
        for hand in (-1, 1):
            t = 0
            while t < 70 and bed.contains(shapely.Point(p.x - dz * t * hand, p.y + dx * t * hand)):
                t += 2
            sides.append(max(12, t))
        points.append((p.x, p.y))
        reach.append(sides)
    wide = ndimage.gaussian_filter1d(np.array(reach, float), 2, axis=0)
    bends = ndimage.gaussian_filter1d(np.array(points), 1, axis=0, mode="nearest")
    return [[round(v) for v in (*p, *w)] for p, w in zip(bends, wide, strict=True)]


def flat(points: Any) -> list[int]:
    return [round(v) for x, z in points for v in (x, z)]


def house_lists(rows: list[dict[str, Any]], centre: tuple[float, float]) -> list[np.ndarray]:
    """Each footprint as an oriented box: x, z (half metres), width, depth, turn, floors."""
    out = []
    for r in rows:
        for part in getattr(r["geom"], "geoms", [r["geom"]]):
            if not isinstance(part, Polygon) or part.area < MIN_HOUSE_M2:
                continue
            ring = np.array(part.minimum_rotated_rectangle.exterior.coords)
            u, v = ring[1] - ring[0], ring[2] - ring[1]
            x, z = ring[:4].mean(0)
            # Floors are not mapped here: taller towards the bazaar and on bigger plots.
            near = max(0.0, 1 - math.hypot(x - centre[0], z - centre[1]) / 2600)
            luck = (abs(math.sin(x * 12.9 + z * 78.2)) * 43758.5) % 1
            floors = 1 + 2.4 * near + 1.6 * luck * (0.4 + near) + min(0.8, part.area / 700)
            turn = math.atan2(u[1], u[0]) % math.pi
            out.append(
                (x * 2, (z + 20000) * 2, np.hypot(*u) * 2, np.hypot(*v) * 2, turn, min(6, floors))
            )
    a = np.array(out)
    a = a[np.lexsort((a[:, 0] // 200, a[:, 1] // 200))]
    return [
        np.round(a[:, 0]).astype(np.int16),
        np.round(a[:, 1]).astype(np.int16),
        np.clip(np.round(a[:, 2]), 4, 255).astype(np.uint8),
        np.clip(np.round(a[:, 3]), 4, 255).astype(np.uint8),
        np.round(a[:, 4] / math.pi * 255).astype(np.uint8),
        np.round(a[:, 5]).astype(np.uint8),
    ]


def delta(a: np.ndarray) -> np.ndarray:
    """Difference from the value to the left (first column: from the row above)."""
    a = a.astype(np.int32)
    out = np.diff(a, axis=1, prepend=0)
    out[:, 0] = np.diff(a[:, 0], prepend=0)
    return out.astype(np.int16)


def main() -> None:
    cfg = load_config()
    raw = cfg.data_dir / "terrain"
    near = BBox(west=86.95, south=26.55, east=87.65, north=27.12)
    far = BBox(west=84.6, south=26.9, east=90.2, north=28.75)
    with ThreadPoolExecutor(max_workers=4) as pool:
        hills, ranges = pool.submit(terrain, near, 11, raw), pool.submit(terrain, far, 10, raw)
        sat, maps = pool.submit(satellite, cfg), pool.submit(overture, cfg)
        rgb, ndvi = sat.result()
        layers = maps.result()
        heights = region_heights(cfg, hills.result())
        skyline = horizon(cfg, ranges.result())
    write_picture(rgb, ndvi, heights)
    forest = forest_cover(ndvi)

    named = json.loads((PIPELINE_DIR / "overrides" / "region_places.json").read_text("utf-8"))
    spots = {p["id"]: (p["x"], p["z"]) for p in named}
    streets = [
        (r["class"], g)
        for r in layers["roads"]
        if r["class"] in MAIN_ROADS
        for g in lines(r["geom"])
    ]
    highway = LineString(route([g for _, g in streets], (0, 0), spots["bhedetar"])).simplify(2)
    beyond = box(-13000, -30000, 14000, PLAIN_Z)
    corridor = highway.buffer(20)
    roads = [
        [MAIN_ROADS[c], *flat(part.simplify(4).coords)]
        for c, g in streets
        for part in lines(g.intersection(beyond).difference(corridor))
        if part.length > 120
    ]
    town = box(-3000, -3000, 4000, 3500)
    named_so = [r["geom"] for r in layers["water"] if (r["names"] or {}).get("primary") == "Burhi"]
    stream = max(
        lines(shapely.line_merge(shapely.union_all(named_so)).intersection(town)),
        key=lambda g: g.length,
    )
    bed = shapely.union_all(
        [
            r["geom"].buffer(0)
            for r in layers["water"]
            if r["class"] == "river" and r["geom"].geom_type.endswith("Polygon")
        ]
    )
    khola = river_sections(stream, bed)
    # The East–West Highway where it crosses the river, for the bridge.
    trunk = shapely.union_all([g for c, g in streets if c == "trunk"])
    near = stream.intersection(box(900, 0, 1500, 800)).buffer(500)
    bridge = min(
        (g for g in lines(shapely.line_merge(trunk).intersection(near)) if g.intersects(stream)),
        key=lambda g: abs(g.intersection(stream).centroid.y - spots["budhi_khola"][1]),
    )

    arrays = {
        "heights": delta(np.round(heights / HEIGHT_STEP)),
        "forest": forest.astype(np.uint8),
        "skyline": np.round(skyline * 65535).astype(np.uint16),
        **dict(
            zip(
                ("houseX", "houseZ", "houseW", "houseD", "houseTurn", "houseFloors"),
                house_lists(layers["houses"], spots["dharan"]),
                strict=True,
            )
        ),
    }
    layout, blob = {}, b""
    for name, a in arrays.items():
        blob += b"\0" * (-len(blob) % 4)
        layout[name] = {"type": a.dtype.name, "at": len(blob), "length": a.size}
        blob += a.astype(a.dtype.newbyteorder("<")).tobytes()
    (CLIENT / "tiles" / "region.bin").write_bytes(zlib.compress(blob, 9))
    out = {
        "version": 1,
        "note": "The country north of Itahari, by pipeline/08_region.py. Lengths in metres.",
        "attribution": "Contains modified Copernicus Sentinel data 2023. Elevation: Terrain "
        "Tiles (Mapzen, AWS), with SRTM and GMTED2010 data courtesy of the U.S. Geological "
        "Survey. Roads, water, buildings: OpenStreetMap contributors / Overture Maps (ODbL).",
        "extent": [X0, Z0, X1, Z1],
        "heights": {
            "cell": HEIGHT_CELL,
            "cols": heights.shape[1],
            "rows": heights.shape[0],
            "step": HEIGHT_STEP,
        },
        "forest": {"cell": FOREST_CELL, "cols": forest.shape[1], "rows": forest.shape[0]},
        "horizon": {"bearings": BEARINGS, "angles": ANGLES},
        "bin": layout,
        "highway": flat(highway.coords),
        "roads": roads,
        "khola": khola,
        "bridge": flat(bridge.simplify(1).coords),
        "places": named,
    }
    path = CLIENT / "tiles" / "region.json"
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False) + "\n", "utf-8")
    sizes = {
        p.name: f"{p.stat().st_size / 1e3:.0f} kB"
        for p in (path, path.with_suffix(".bin"), *sorted((CLIENT / "textures").glob("*.webp")))
    }
    print(
        sizes,
        "houses",
        layout["houseX"]["length"],
        "highway",
        round(highway.length),
        "m",
        "roads",
        len(roads),
        "river",
        len(khola),
        "highest",
        round(float(heights.max())),
    )


if __name__ == "__main__":
    main()
