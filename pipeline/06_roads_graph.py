"""Step: build the road graph (nodes, edges, lanes, speed) from OSM.

Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
Run with: uv run python 06_roads_graph.py
"""

from itahari_pipeline.config import load_config


def main() -> None:
    cfg = load_config()
    raise SystemExit(f"06_roads_graph.py: not implemented yet (bbox={cfg.bbox})")


if __name__ == "__main__":
    main()
