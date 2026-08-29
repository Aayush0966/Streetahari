"""Turn the owner's own facade photo into a straight, wall-sized tile.

Give the four corners of a wall area (top-left, top-right, bottom-right, bottom-left, in
photo pixels) and its real size in metres; the area is perspective-corrected into a
rectangle at `ppm` pixels per metre. Use only photos you took yourself or that are openly
licensed — never Street View or other copyrighted imagery.

Find the corners by opening the photo in any image viewer that shows pixel positions.
Skip a photo when the wall is badly occluded (trees, poles, vehicles) or turned more than
~45° away from the camera: the stretched far end turns to mush.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

Point = tuple[float, float]


def homography(src: list[Point], dst: list[Point]) -> list[float]:
    """Coefficients for PIL's PERSPECTIVE transform mapping output (dst) → input (src)."""
    rows, rhs = [], []
    for (x, y), (u, v) in zip(dst, src, strict=True):
        rows.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        rhs.append(u)
        rows.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        rhs.append(v)
    return list(np.linalg.solve(np.array(rows, float), np.array(rhs, float)))


def max_skew(corners: list[Point]) -> float:
    """Ratio of the shorter to the longer of opposite edges (1 = head-on, ~0.5 = steep)."""
    (tl, tr, br, bl) = [np.array(c, float) for c in corners]
    left, right = np.linalg.norm(bl - tl), np.linalg.norm(br - tr)
    top, bottom = np.linalg.norm(tr - tl), np.linalg.norm(br - bl)
    return min(min(left, right) / max(left, right), min(top, bottom) / max(top, bottom))


def rectify(path: Path, corners: list[Point], w_m: float, h_m: float, ppm: float) -> Image.Image:
    if len(corners) != 4:
        raise ValueError("corners must be TL, TR, BR, BL")
    if max_skew(corners) < 0.55:
        raise ValueError(f"{path.name}: wall is too steeply angled to rectify cleanly; skip it")
    w, h = round(w_m * ppm), round(h_m * ppm)
    coeffs = homography(corners, [(0, 0), (w, 0), (w, h), (0, h)])
    with Image.open(path) as im:
        return im.convert("RGB").transform(
            (w, h), Image.Transform.PERSPECTIVE, coeffs, Image.Resampling.BICUBIC
        )
