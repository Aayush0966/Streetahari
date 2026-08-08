"""Step 04: merge footprints and attach heights → data/buildings.geojson.

Footprints come from step 02 (Overture already merges OSM with ML footprints,
preferring OSM). Heights, best source first:

  mapped_height  OSM `height` tag (rare here)
  gob25d         median Google Open Buildings 2.5D height inside the footprint (step 03)
  mapped_floors  OSM `building:levels` × floor height, when 2.5D has nothing usable
  gob25d_low     2.5D sees under 2 m there: one storey. These are mostly small (sheds,
                 kitchens, outbuildings), ML false positives, or built after the imagery
  placeholder    seeded 2–4 floors (1 under 25 m²): no height data at all (step 03 not
                 run, or the footprint is too small to sample)

Floors are derived from measured heights as round((height - roof_extra) / floor_height):
Terai flat roofs carry a parapet and a stair tower, so the measured height runs ~2 m above
the top floor slab. Mapped OSM floor counts win over derived ones.

Run with: uv run python 04_merge_buildings.py
"""

from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path

import geopandas as gpd
import numpy as np
import rasterio
from rasterio import features

from itahari_pipeline.config import load_config
from itahari_pipeline.geo import local_crs

SMALL_FOOTPRINT_M2 = 25.0
# Placeholder floor mix for buildings with no height data (plan §8: lanes are 2–4 floors).
PLACEHOLDER_FLOORS = ((2, 30), (3, 40), (4, 30))  # (floors, weight %)
MIN_MEASURED_HEIGHT_M = 2.0  # below this the 2.5D model saw no building there
MIN_PIXELS = 4  # 0.5 m pixels inside the footprint needed to trust the median
NODATA = -99.0


def seed_for(building_id: str) -> int:
    """Stable 31-bit seed from the building id, shared by the pipeline and the kit."""
    return int.from_bytes(hashlib.sha1(building_id.encode()).digest()[:4], "big") & 0x7FFFFFFF


def placeholder_floors(seed: int, area_m2: float) -> int:
    if area_m2 < SMALL_FOOTPRINT_M2:
        return 1
    roll = seed % 100
    for floors, weight in PLACEHOLDER_FLOORS:
        if roll < weight:
            return floors
        roll -= weight
    return PLACEHOLDER_FLOORS[-1][0]


def floors_from_height(height_m: float, cfg_b: dict) -> int:
    floor_h = float(cfg_b["floor_height_m"])
    extra = float(cfg_b.get("roof_extra_m", 0.0))
    floors = math.floor((height_m - extra) / floor_h + 0.5)
    return max(int(cfg_b["min_floors"]), min(int(cfg_b["max_floors"]), floors))


def _ok(v) -> bool:
    return v is not None and not (isinstance(v, float) and math.isnan(v)) and v > 0


def estimate(
    row, area_m2: float, cfg_b: dict, measured_m: float | None = None
) -> tuple[int, float, str]:
    """Return (floors, height_m, height_source) for one building."""
    floor_h = float(cfg_b["floor_height_m"])
    lo, hi = int(cfg_b["min_floors"]), int(cfg_b["max_floors"])
    mapped_floors = max(lo, min(hi, int(row["num_floors"]))) if _ok(row.get("num_floors")) else None
    if _ok(row.get("height")):
        h = float(row["height"])
        return mapped_floors or floors_from_height(h, cfg_b), h, "mapped_height"
    if measured_m is not None and measured_m >= MIN_MEASURED_HEIGHT_M:
        return mapped_floors or floors_from_height(measured_m, cfg_b), measured_m, "gob25d"
    if mapped_floors:
        return mapped_floors, mapped_floors * floor_h, "mapped_floors"
    if measured_m is not None:
        return 1, floor_h, "gob25d_low"
    floors = placeholder_floors(seed_for(row["id"]), area_m2)
    return floors, floors * floor_h, "placeholder"


def registration_offset(
    footprints: gpd.GeoSeries, presence: np.ndarray, transform, max_shift_m: float = 6.0
) -> tuple[float, float]:
    """Shift (east, north) in metres that best aligns footprints with 2.5D building presence.

    OSM outlines (traced from aerial imagery) and the 2.5D raster (from Sentinel-2) each
    carry a few metres of position error. With ~4 m effective resolution, a 3 m offset
    puts street pixels into every footprint's edge, so heights are sampled with the
    footprints shifted by this offset. The footprints themselves are not moved.
    """
    mask = features.rasterize(
        ((g, 1) for g in footprints if g is not None and not g.is_empty),
        out_shape=presence.shape,
        transform=transform,
        fill=0,
        dtype="uint8",
    ).astype(bool)
    pres = np.where(presence < 0, 0, presence)
    px = abs(transform.a)
    steps = int(max_shift_m / px)
    best = (-1.0, 0, 0)
    for dy in range(-steps, steps + 1):
        rolled = np.roll(mask, dy, axis=0)
        for dx in range(-steps, steps + 1):
            score = float(pres[np.roll(rolled, dx, axis=1)].mean())
            if score > best[0]:
                best = (score, dx, dy)
    _, dx, dy = best
    return dx * px, -dy * px  # rows grow southward


def sample_heights(
    footprints: gpd.GeoSeries, raster: Path, register: bool = True
) -> tuple[np.ndarray, tuple[float, float]]:
    """Median 2.5D height (metres) inside each footprint; NaN where there are too few pixels.

    Returns the heights and the registration offset (east, north) that was applied.
    """
    with rasterio.open(raster) as src:
        heights = src.read(2)
        geoms = footprints.to_crs(src.crs)
        offset = (0.0, 0.0)
        if register:
            offset = registration_offset(geoms, src.read(3), src.transform)
            geoms = geoms.translate(xoff=offset[0], yoff=offset[1])
        labels = features.rasterize(
            ((g, i + 1) for i, g in enumerate(geoms) if g is not None and not g.is_empty),
            out_shape=heights.shape,
            transform=src.transform,
            fill=0,
            dtype="int32",
        )
    order = np.argsort(labels, axis=None, kind="stable")
    lab = labels.ravel()[order]
    vals = heights.ravel()[order]
    edges = np.searchsorted(lab, np.arange(1, len(footprints) + 2))
    out = np.full(len(footprints), np.nan)
    for i in range(len(footprints)):
        v = vals[edges[i] : edges[i + 1]]
        v = v[v > NODATA]
        if len(v) >= MIN_PIXELS:
            out[i] = float(np.median(v))
    return out, offset


def main() -> None:
    cfg = load_config()
    src = cfg.data_dir / "overture_buildings.geojson"
    if not src.exists():
        raise SystemExit(f"{src} not found — run 02_fetch_overture.py first")

    b = gpd.read_file(src)
    areas = b.to_crs(local_crs(cfg.origin_lat, cfg.origin_lon)).area
    cfg_b = cfg.raw["buildings"]

    year = cfg.raw["heights"]["year"]
    raster = cfg.data_dir / f"gob25d_{year}.tif"
    offset = (0.0, 0.0)
    if raster.exists():
        measured, offset = sample_heights(b.geometry, raster)
    else:
        print(f"{raster.name} not found — run 03_fetch_heights.py for real heights")
        measured = np.full(len(b), np.nan)

    rows = []
    for (_, row), area, m in zip(b.iterrows(), areas, measured, strict=True):
        f, h, s = estimate(row, float(area), cfg_b, None if np.isnan(m) else float(m))
        rows.append((f, round(h, 2), s, seed_for(row["id"])))
    b["floors"], b["height_m"], b["height_source"], b["seed"] = map(list, zip(*rows, strict=True))
    b["height_gob25d_m"] = np.round(measured, 2)
    b["area_m2"] = areas.round(1).to_numpy()

    out = cfg.data_dir / "buildings.geojson"
    b.to_file(out, driver="GeoJSON")
    summary = {
        "buildings": len(b),
        "gob25d_registration_offset_m": {"east": offset[0], "north": offset[1]},
        "height_source": b["height_source"].value_counts().to_dict(),
        "floors": {int(k): int(v) for k, v in b["floors"].value_counts().sort_index().items()},
        "height_m": b["height_m"].describe().round(1).to_dict(),
    }
    mapped = b[b["num_floors"].notna() & b["height_gob25d_m"].notna()]
    if len(mapped):
        derived = [floors_from_height(h, cfg_b) for h in mapped["height_gob25d_m"]]
        diff = np.abs(np.array(derived) - mapped["num_floors"].to_numpy())
        summary["check_vs_osm_floors"] = {
            "buildings": len(mapped),
            "exact": int((diff == 0).sum()),
            "within_one": int((diff <= 1).sum()),
        }
    print(f"wrote {out}")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
