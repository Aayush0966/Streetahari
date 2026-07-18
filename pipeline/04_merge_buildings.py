"""Step: merge and dedupe OSM + Overture footprints, attach 2.5D heights, estimate floors.

Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
Run with: uv run python 04_merge_buildings.py
"""

from itahari_pipeline.config import load_config


def main() -> None:
    cfg = load_config()
    raise SystemExit(f"04_merge_buildings.py: not implemented yet (bbox={cfg.bbox})")


if __name__ == "__main__":
    main()
