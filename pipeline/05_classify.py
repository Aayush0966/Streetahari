"""Step: classify each building into a Terai archetype (plan §8) and apply overrides.

Not implemented yet — see docs/ITAHARI-3D-CITY.md §7.
Run with: uv run python 05_classify.py
"""

from itahari_pipeline.config import load_config


def main() -> None:
    cfg = load_config()
    raise SystemExit(f"05_classify.py: not implemented yet (bbox={cfg.bbox})")


if __name__ == "__main__":
    main()
