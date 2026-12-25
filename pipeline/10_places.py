"""Step 10: the real places of the city, for signboards, grounds, fields and streams.

From data/overture_*.geojson (02_fetch_overture.py):

  places    public shops, schools, clinics, hotels… with their real names. Pins that many
            places share are a default spot and not a position, so those are dropped;
            overrides/places.yaml leaves out what should not hang a board
  grounds   school yards, the stadium, playgrounds, the hospital… as mapped outlines
  fields    farmland inside the city
  streams   Tengra Khola, the irrigation canals and ditches

Writes client/public/tiles/places.json, in metres (x east, z south).
Run with: uv run python 10_places.py
"""

from __future__ import annotations

import json
import re
from collections import Counter
from typing import Any

import geopandas as gpd
import yaml
from shapely.geometry import LineString, MultiPolygon, Polygon, box
from shapely.geometry.polygon import orient

from itahari_pipeline.config import PIPELINE_DIR, load_config
from itahari_pipeline.geo import local_crs

OUT = PIPELINE_DIR.parent / "client" / "public" / "tiles" / "places.json"
RULES = PIPELINE_DIR / "overrides" / "places.yaml"
HALF_M = 1130
MIN_CONFIDENCE = 0.55
MOST_ON_ONE_SPOT = 2

# What kind of board a place gets, by the words in its category.
KINDS = (
    ("temple", ("hindu", "worship", "meditation", "monastery")),
    ("school", ("school", "college", "education", "academy", "institute", "campus", "coaching")),
    ("health", ("hospital", "clinic", "health", "pharmacy", "doctor", "dental", "surgery")),
    ("bank", ("bank", "atm", "financial", "money", "insurance", "credit")),
    ("hotel", ("hotel", "lodg", "resort", "guest")),
    ("food", ("restaurant", "cafe", "coffee", "bakery", "bar", "food", "dessert", "tea")),
    ("motor", ("motor", "auto", "bike", "tire", "truck", "automotive")),
    ("office", ("government", "community", "service", "company", "agency", "software", "social")),
)
GROUNDS = {
    "school": "school",
    "college": "school",
    "hospital": "hospital",
    "stadium": "stadium",
    "pitch": "pitch",
    "playground": "pitch",
    "industrial": "depot",
    "military": "camp",
}
STREAM_WIDTHS = {"stream": 5.0, "canal": 6.0, "ditch": 1.6, "river": 12.0}


def kind_of(category: str | None, name: str) -> str:
    text = f"{category or ''} {name}".lower()
    for kind, words in KINDS:
        if any(w in text for w in words):
            return kind
    return "shop"


def tidy(name: str) -> str:
    """A name as a sign painter would letter it: no company form, no town at the end."""
    name = re.sub(r"\s+", " ", name).strip(" ,-|")
    name = re.sub(r"(?i)[\s,]*(pvt\.?|private)[\s.]*(ltd|limited)\.?$", "", name)
    name = re.sub(r"(?i)[\s,-]+itahari(?:[- ]?\d+)?[\s.,]*$", "", name) or name
    return name.strip(" ,-|.")


def pick_places(rows: list[dict[str, Any]], rules: dict[str, Any]) -> list[dict[str, Any]]:
    """`rows` carry name, category, confidence, status, x, z; the result is what gets a board."""
    spots = Counter((round(r["x"]), round(r["z"])) for r in rows)
    skip = {tidy(s).lower() for s in rules.get("skip") or []}
    names = rules.get("rename") or {}
    out, seen = [], set()
    for r in sorted(rows, key=lambda r: -r["confidence"]):
        if spots[(round(r["x"]), round(r["z"]))] > MOST_ON_ONE_SPOT:
            continue
        if r["confidence"] < MIN_CONFIDENCE or r.get("status") not in (None, "open"):
            continue
        if not r["name"] or tidy(r["name"]).lower() in skip:
            continue
        if "military" in (r["category"] or ""):
            continue
        name = names.get(r["name"], tidy(r["name"]))
        key = (name.lower(), round(r["x"] / 120), round(r["z"] / 120))
        if len(name) < 3 or key in seen:
            continue
        seen.add(key)
        out.append(
            {
                "n": name[:46],
                "k": kind_of(r["category"], name),
                "x": round(r["x"], 1),
                "z": round(r["z"], 1),
            }
        )
    return out


def text(value: Any) -> str | None:
    """A name, or None: empty cells of the table read as NaN."""
    return value if isinstance(value, str) and value else None


def ring(p: Polygon) -> list[float]:
    pts = list(orient(p, sign=1.0).exterior.coords)[:-1]
    return [round(v, 1) for x, n in pts for v in (x, -n)]


def polygons(geom: Any) -> list[Polygon]:
    parts = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    return [p for p in parts if isinstance(p, Polygon) and p.area > 20]


def line_parts(geom: Any) -> list[LineString]:
    return [g for g in getattr(geom, "geoms", [geom]) if isinstance(g, LineString)]


def main() -> None:
    cfg = load_config()
    crs = local_crs(cfg.origin_lat, cfg.origin_lon)

    def layer(name: str) -> gpd.GeoDataFrame:
        return gpd.read_file(cfg.data_dir / f"overture_{name}.geojson").to_crs(crs)

    here = box(-HALF_M, -HALF_M, HALF_M, HALF_M)
    rules = yaml.safe_load(RULES.read_text(encoding="utf-8"))
    pins = layer("places")
    places = pick_places(
        [
            {
                "name": r["name"],
                "category": text(r["category"]),
                "confidence": float(r["confidence"]),
                "status": text(r["operating_status"]),
                "x": r.geometry.x,
                "z": -r.geometry.y,
            }
            for _, r in pins.iterrows()
            if text(r["name"])
        ],
        rules,
    )

    grounds, fields = [], []
    for _, r in layer("land_use").iterrows():
        for p in polygons(r.geometry.intersection(here)):
            if r["class"] == "farmland":
                fields.append(ring(p.simplify(0.8)))
            elif r["class"] in GROUNDS and p.area > 300:
                rec: dict[str, Any] = {"k": GROUNDS[r["class"]], "ring": ring(p.simplify(0.4))}
                if text(r["name"]) and rec["k"] != "camp":
                    rec["n"] = r["name"]
                grounds.append(rec)
    for _, r in layer("infrastructure").iterrows():
        if r["class"] == "bus_station":
            for p in polygons(r.geometry):
                grounds.append(
                    {
                        "k": "buses",
                        "ring": ring(p.simplify(0.4)),
                        "n": text(r["name"]) or "Bus Park",
                    }
                )

    streams = []
    for _, r in layer("water").iterrows():
        for g in line_parts(r.geometry.intersection(here)):
            if g.length < 12 or r["class"] == "river":
                continue  # Budhi Khola has a model of its own
            pts = [round(v, 1) for x, n in g.simplify(0.5).coords for v in (x, -n)]
            rec = {"w": STREAM_WIDTHS.get(r["class"], 2.0), "pts": pts}
            if text(r["name"]):
                rec["n"] = r["name"]
            streams.append(rec)

    doc = {
        "version": 1,
        "note": "Public places only; see pipeline/10_places.py and overrides/places.yaml.",
        "attribution": "Places: Overture Maps Foundation (CDLA Permissive 2.0). Grounds, "
        "fields and streams: OpenStreetMap contributors / Overture Maps (ODbL).",
        "places": places,
        "grounds": grounds,
        "fields": fields,
        "streams": streams,
    }
    OUT.write_text(
        json.dumps(doc, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n", "utf-8"
    )
    kinds = Counter(p["k"] for p in places)
    print(
        f"wrote {OUT.name} ({OUT.stat().st_size / 1e3:.0f} kB): {len(places)} places "
        f"{dict(kinds)}, {len(grounds)} grounds, {len(fields)} fields, {len(streams)} streams"
    )


if __name__ == "__main__":
    main()
