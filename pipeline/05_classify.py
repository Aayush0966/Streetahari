"""Step 05: apply overrides → data/buildings_final.geojson and data/landmarks.json.

1. Classifies every building into a facade archetype (plan §8), from its height, size and
   distance to the main roads (see `classify_archetype`).
2. Applies the hand-curated landmark file (overrides/landmarks.yaml): tags landmark
   buildings, applies their paint / height / roof / archetype overrides and resolves each
   landmark's label position.
Survey and user-fix overrides will join this step later; precedence will be
user fix > survey > landmark file > estimate.

Run with: uv run python 05_classify.py
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import geopandas as gpd
import yaml
from shapely.geometry import Point

from itahari_pipeline.config import PIPELINE_DIR, Config, load_config
from itahari_pipeline.geo import local_crs

LANDMARKS_FILE = PIPELINE_DIR / "overrides" / "landmarks.yaml"
ARCHETYPES = ("house", "shop", "modern", "shed", "plain")
# Front-row setback per road class: a footprint this close to the road's centre line faces
# it. Measured on the data: buildings along the Mahendra Highway (trunk) sit 20-28 m from
# its centre line (median 24 m), along the Koshi Highway (primary) 9-27 m (median 18 m).
SHOP_FRONT_M = {"trunk": 30.0, "primary": 22.0, "secondary": 16.0, "tertiary": 14.0}
MAIN_ROADS = set(SHOP_FRONT_M)
MODERN_MIN_HEIGHT_M = 18.0  # tall buildings near the highways: glass and cladding fronts
MODERN_NEAR_HIGHWAY_M = 60.0


def classify_archetype(
    height_m: float, floors: int, area_m2: float, on_main_road: bool, near_highway: bool
) -> str:
    """Facade archetype for the client's building kit.

    shop    ground-floor rolling shutters + signboard band (terai_rcc_shophouse, shop_row)
    modern  glazed / clad front (commercial_modern), e.g. Hotel Verandah, Gorakha Hotel
    house   painted concrete with windows (terai_rcc_house)
    shed    one storey and small (sheds, kitchens, kiosks, tin-roof houses)
    """
    if floors <= 1 and area_m2 < 45:
        return "shed"
    if near_highway and height_m >= MODERN_MIN_HEIGHT_M:
        return "modern"
    if on_main_road:
        return "shop"
    return "house"


def faces_main_road(geoms: gpd.GeoSeries, roads: gpd.GeoDataFrame) -> list[bool]:
    """True where a footprint is within its road class's front-row setback."""
    hit = [False] * len(geoms)
    for cls, limit in SHOP_FRONT_M.items():
        lines = roads[roads["class"] == cls].geometry
        if lines.empty:
            continue
        near = geoms.distance(lines.union_all()) < limit
        hit = [a or bool(b) for a, b in zip(hit, near, strict=True)]
    return hit


STATUSES = {"from_data", "from_photo", "needs_check"}
REQUIRED = ("id", "name_en", "kind", "status")


def load_landmarks(path: Path = LANDMARKS_FILE) -> list[dict[str, Any]]:
    items = yaml.safe_load(path.read_text(encoding="utf-8")) or []
    seen: set[str] = set()
    for lm in items:
        missing = [k for k in REQUIRED if not lm.get(k)]
        if missing:
            raise ValueError(f"landmark {lm.get('id', '?')}: missing {missing}")
        if lm["status"] not in STATUSES:
            raise ValueError(f"landmark {lm['id']}: unknown status {lm['status']!r}")
        if lm["id"] in seen:
            raise ValueError(f"duplicate landmark id {lm['id']}")
        if not (lm.get("buildings") or lm.get("water") or lm.get("at")):
            raise ValueError(f"landmark {lm['id']}: needs buildings, water or at")
        seen.add(lm["id"])
    return items


def apply_landmarks(
    buildings: gpd.GeoDataFrame,
    water: gpd.GeoDataFrame,
    landmarks: list[dict[str, Any]],
    cfg: Config,
) -> tuple[gpd.GeoDataFrame, list[dict[str, Any]], list[str]]:
    """Tag + override landmark buildings; return (buildings, label records, warnings)."""
    b = buildings.copy()
    b["landmark"] = None
    b["paint"] = None
    b["roof"] = None
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    b_local = b.geometry.to_crs(crs)
    w_local = water.set_index("osm_id").geometry.to_crs(crs) if len(water) else None
    by_osm = {osm: i for i, osm in b["osm_id"].items() if isinstance(osm, str)}

    labels, warnings = [], []
    for lm in landmarks:
        rows = []
        for osm in lm.get("buildings") or []:
            if osm in by_osm:
                rows.append(by_osm[osm])
            else:
                warnings.append(f"{lm['id']}: building {osm} not in the data")
        for i in rows:
            b.at[i, "landmark"] = lm["id"]
            if lm.get("paint"):
                b.at[i, "paint"] = lm["paint"]
            if lm.get("roof"):
                b.at[i, "roof"] = lm["roof"]
            if lm.get("archetype"):
                if lm["archetype"] not in ARCHETYPES:
                    raise ValueError(f"landmark {lm['id']}: unknown archetype {lm['archetype']}")
                b.at[i, "archetype"] = lm["archetype"]
            if lm.get("height_m"):
                b.at[i, "height_m"] = float(lm["height_m"])
                b.at[i, "height_source"] = "landmark"

        # Label anchor: explicit point, else the largest footprint, else the water body.
        top = max((float(b.at[i, "height_m"]) for i in rows), default=0.0)
        if lm.get("roof") == "pyramid":
            top += 2.5
        if lm.get("at"):
            x, z = lm["at"]
        elif rows:
            biggest = max(rows, key=lambda i: b_local[i].area)
            c = b_local[biggest].representative_point()
            x, z = c.x, -c.y
        elif w_local is not None and any(o in w_local.index for o in lm.get("water") or []):
            c = w_local[[o for o in lm["water"] if o in w_local.index][0]]
            c = c.representative_point() if not isinstance(c, Point) else c
            x, z = c.x, -c.y
        else:
            warnings.append(f"{lm['id']}: nothing to anchor the label to")
            continue
        labels.append(
            {
                "id": lm["id"],
                "en": lm["name_en"],
                "ne": lm.get("name_ne"),
                "kind": lm["kind"],
                "status": lm["status"],
                "x": round(float(x), 1),
                "z": round(float(z), 1),
                "top": round(top, 1),
                "water": lm.get("water") or [],
                "junction": bool(lm.get("junction")),
                "monument": lm.get("monument"),
            }
        )
    return b, labels, warnings


def main() -> None:
    cfg = load_config()
    src = cfg.data_dir / "buildings.geojson"
    if not src.exists():
        raise SystemExit(f"{src} not found — run 04_merge_buildings.py first")
    water_path = cfg.data_dir / "overture_water.geojson"
    water = gpd.read_file(water_path) if water_path.exists() else gpd.GeoDataFrame()

    buildings = gpd.read_file(src)
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)
    roads = gpd.read_file(cfg.data_dir / "overture_roads.geojson").to_crs(crs)
    local = buildings.geometry.to_crs(crs)
    on_main = faces_main_road(local, roads)
    highways = roads[roads["class"].isin(["trunk", "primary"])].geometry.union_all()
    near_hw = local.distance(highways) < MODERN_NEAR_HIGHWAY_M
    buildings["archetype"] = [
        classify_archetype(float(h), int(f), float(a), m, bool(n))
        for h, f, a, m, n in zip(
            buildings["height_m"],
            buildings["floors"],
            buildings["area_m2"],
            on_main,
            near_hw,
            strict=True,
        )
    ]

    landmarks = load_landmarks()
    buildings, labels, warnings = apply_landmarks(buildings, water, landmarks, cfg)
    for w in warnings:
        print(f"warning: {w}")

    buildings.to_file(cfg.data_dir / "buildings_final.geojson", driver="GeoJSON")
    out = cfg.data_dir / "landmarks.json"
    out.write_text(json.dumps(labels, ensure_ascii=False, indent=1), encoding="utf-8")
    tagged = int(buildings["landmark"].notna().sum())
    print(f"wrote buildings_final.geojson ({tagged} landmark buildings) and {out.name}")
    print(f"landmarks: {len(labels)} ({', '.join(lm['id'] for lm in labels)})")
    print(f"archetypes: {buildings['archetype'].value_counts().to_dict()}")


if __name__ == "__main__":
    main()
