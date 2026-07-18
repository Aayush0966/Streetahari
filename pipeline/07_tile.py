"""Step: cut into 250 m tiles and write buildings.bin, roads.bin, props.json plus far LOD tiles.

Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
Run with: uv run python 07_tile.py
"""

from itahari_pipeline.config import load_config


def main() -> None:
    cfg = load_config()
    raise SystemExit(f"07_tile.py: not implemented yet (bbox={cfg.bbox})")


if __name__ == "__main__":
    main()
