"""Step 04: merge footprints and attach heights → data/buildings.geojson.

Phase 0 version:
  - footprints come from step 02 (Overture already merges OSM with ML footprints,
    preferring OSM, so there is nothing left to dedupe yet);
  - heights are PLACEHOLDERS until the Google 2.5D export (step 03) exists:
    the mapped floor count if OSM has one, otherwise a seeded 2–4 floors, and
    1 floor for sheds and kiosks under 25 m².
Every building gets `height_source` so placeholder heights are easy to replace.

Run with: uv run python 04_merge_buildings.py
"""

from __future__ import annotations

import hashlib
import json

import geopandas as gpd

from itahari_pipeline.config import load_config
from itahari_pipeline.geo import local_crs

SMALL_FOOTPRINT_M2 = 25.0
# Placeholder floor mix for unmapped buildings (plan §8: residential lanes are 2–4 floors).
PLACEHOLDER_FLOORS = ((2, 30), (3, 40), (4, 30))  # (floors, weight %)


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


def estimate(row, area_m2: float, cfg_b: dict) -> tuple[int, float, str]:
    """Return (floors, height_m, height_source) for one building."""
    floor_h = float(cfg_b["floor_height_m"])
    lo, hi = int(cfg_b["min_floors"]), int(cfg_b["max_floors"])
    seed = seed_for(row["id"])
    if row.get("height") and row["height"] > 0:
        height = float(row["height"])
        floors = round(height / floor_h)
        return max(lo, min(hi, floors)), height, "mapped_height"
    if row.get("num_floors") and row["num_floors"] > 0:
        floors = max(lo, min(hi, int(row["num_floors"])))
        return floors, floors * floor_h, "mapped_floors"
    floors = placeholder_floors(seed, area_m2)
    return floors, floors * floor_h, "placeholder"


def main() -> None:
    cfg = load_config()
    src = cfg.data_dir / "overture_buildings.geojson"
    if not src.exists():
        raise SystemExit(f"{src} not found — run 02_fetch_overture.py first")

    b = gpd.read_file(src)
    areas = b.to_crs(local_crs(cfg.origin_lat, cfg.origin_lon)).area
    cfg_b = cfg.raw["buildings"]

    floors, heights, sources, seeds = [], [], [], []
    for (_, row), area in zip(b.iterrows(), areas, strict=True):
        f, h, s = estimate(row, float(area), cfg_b)
        floors.append(f)
        heights.append(round(h, 2))
        sources.append(s)
        seeds.append(seed_for(row["id"]))
    b["floors"] = floors
    b["height_m"] = heights
    b["height_source"] = sources
    b["seed"] = seeds
    b["area_m2"] = areas.round(1).to_numpy()

    out = cfg.data_dir / "buildings.geojson"
    b.to_file(out, driver="GeoJSON")
    summary = {
        "buildings": len(b),
        "height_source": b["height_source"].value_counts().to_dict(),
        "floors": {int(k): int(v) for k, v in b["floors"].value_counts().sort_index().items()},
    }
    print(f"wrote {out}")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
