"""Build the facade atlas (one WebP) and its JSON map from facades.yaml.

Run with:  cd pipeline && uv run --group facades python facades/build_atlas.py
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import numpy as np
import yaml
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from paint import PAINTERS  # noqa: E402
from photo import rectify  # noqa: E402

MAX_BYTES = 1_000_000


def make_tile(name: str, spec: dict[str, Any], ppm: float) -> Image.Image:
    if "paint" in spec:
        if spec["paint"] not in PAINTERS:
            raise SystemExit(f"tile {name}: no painter {spec['paint']!r}")
        return PAINTERS[spec["paint"]](ppm)
    if "photo" in spec:
        return rectify(HERE / spec["photo"], spec["corners"], spec["w_m"], spec["h_m"], ppm)
    raise SystemExit(f"tile {name}: needs paint or photo")


def pad_edges(img: Image.Image, pad: int) -> Image.Image:
    a = np.asarray(img)
    return Image.fromarray(np.pad(a, ((pad, pad), (pad, pad), (0, 0)), mode="edge"))


def pack(sizes: dict[str, tuple[int, int]], size: int) -> dict[str, tuple[int, int]]:
    """Shelf packing, tallest first. Returns top-left positions of the padded tiles."""
    order = sorted(sizes, key=lambda k: (-sizes[k][1], -sizes[k][0]))
    pos: dict[str, tuple[int, int]] = {}
    x = y = shelf_h = 0
    for k in order:
        w, h = sizes[k]
        if w > size:
            raise SystemExit(f"tile {k} is wider ({w}px) than the atlas")
        if x + w > size:
            x, y, shelf_h = 0, y + shelf_h, 0
        if y + h > size:
            raise SystemExit("atlas full: lower ppm or split the atlas")
        pos[k] = (x, y)
        x += w
        shelf_h = max(shelf_h, h)
    return pos


def bearing_to_vector(deg: float) -> list[float]:
    """Compass bearing → client (x = east, z = -north) unit vector."""
    r = math.radians(deg)
    return [round(math.sin(r), 4), round(-math.cos(r), 4)]


def build(spec_path: Path = HERE / "facades.yaml") -> dict[str, Any]:
    spec = yaml.safe_load(spec_path.read_text(encoding="utf-8"))
    cfg = spec["atlas"]
    size, ppm, pad = int(cfg["size"]), float(cfg["ppm"]), int(cfg["pad"])

    used = {
        s["tile"]
        for st in spec["sets"].values()
        for w in st["walls"].values()
        for s in w["sections"]
    }
    missing = used - set(spec["tiles"])
    if missing:
        raise SystemExit(f"sections use undefined tiles: {sorted(missing)}")
    tiles = {name: make_tile(name, spec["tiles"][name], ppm) for name in sorted(used)}
    padded = {k: pad_edges(v, pad) for k, v in tiles.items()}
    pos = pack({k: v.size for k, v in padded.items()}, size)

    atlas = Image.new("RGB", (size, size), (128, 128, 128))
    uv: dict[str, list[float]] = {}
    for k, img in padded.items():
        x, y = pos[k]
        atlas.paste(img, (x, y))
        w, h = tiles[k].size
        uv[k] = [(x + pad) / size, (y + pad) / size, (x + pad + w) / size, (y + pad + h) / size]

    out_img = (HERE / cfg["out_image"]).resolve()
    out_json = (HERE / cfg["out_json"]).resolve()
    out_img.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(out_img, "WEBP", quality=int(cfg["quality"]), method=6)
    nbytes = out_img.stat().st_size
    if nbytes > MAX_BYTES:
        raise SystemExit(f"atlas is {nbytes} bytes (> {MAX_BYTES}); lower quality or ppm")

    sets: dict[str, Any] = {}
    for name, st in spec["sets"].items():
        walls = {}
        for group, wall in st["walls"].items():
            walls[group] = {
                "fit": bool(wall.get("fit")),
                "sections": [
                    {
                        "uv": [round(v, 6) for v in uv[s["tile"]]],
                        "h": s.get("h"),
                        "anchor": s.get("anchor", "bottom"),
                        "fill": bool(s.get("fill")),
                        "tile_w": s.get("tile_w"),
                        "tile_h": s.get("tile_h"),
                        "overlay": bool(s.get("overlay")),
                    }
                    for s in wall["sections"]
                ],
            }
        sets[name] = {"front": bearing_to_vector(st["front_bearing_deg"]), "walls": walls}

    doc = {
        "version": 1,
        "atlas": out_img.name,
        "size": size,
        "note": "Painted from measured references; see pipeline/facades/facades.yaml.",
        "sets": sets,
    }
    out_json.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    used_px = sum(v.size[0] * v.size[1] for v in padded.values())
    print(
        f"wrote {out_img.name}: {nbytes / 1024:.0f} KB, {len(tiles)} tiles, "
        f"{100 * used_px / size**2:.0f}% of {size}² used"
    )
    print(f"wrote {out_json.name}: {len(sets)} sets ({', '.join(sets)})")
    return doc


if __name__ == "__main__":
    build()
