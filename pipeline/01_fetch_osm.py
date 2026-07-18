"""Step: download OSM roads, paths, water, land use, POIs and buildings for the bbox (Overpass).

Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
Run with: uv run python 01_fetch_osm.py
"""

from itahari_pipeline.config import load_config


def main() -> None:
    cfg = load_config()
    raise SystemExit(f"01_fetch_osm.py: not implemented yet (bbox={cfg.bbox})")


if __name__ == "__main__":
    main()
