"""Step 7: true wall and roof colours from one openly licensed drone photo.

"Itahari and Itahari Chowk Drone Shot" by Thulung Photo, 1 August 2023, CC BY-SA 4.0:
https://commons.wikimedia.org/wiki/File:Itahari_and_Itahari_Chowk_Drone_Shot.png

CAMERA is where that photo was taken from. It was solved once from the monument, the corners
of three tall buildings and the lines of both highways: outlines fall within about 5 pixels of
the buildings, and roads 3 km away within 4. With it, every pixel belongs to a known building:

  1. all buildings are drawn from the drone's position, far ones first, so each pixel holds
     the building (and whether its roof or a wall) seen there
  2. small errors in the footprints are taken out by nudging each block of outlines onto
     the edges in the photo
  3. haze is removed, grey concrete is set to neutral and the whitest walls to white
  4. a building gets a colour only if enough clear pixels agree

Only the colours are kept. The photo itself is never stored in the repository.
Writes client/public/tiles/colours.json, in the format of client/public/fixes/buildings.json.
Run with: uv run --group facades python 07_drone_photo.py
"""

from __future__ import annotations

import colorsys
import json
import sys
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter

PIPELINE_DIR = Path(__file__).resolve().parent
TILES = PIPELINE_DIR.parent / "client" / "public" / "tiles"
PHOTO = PIPELINE_DIR / "data" / "drone_2023.png"
PHOTO_URL = (
    "https://upload.wikimedia.org/wikipedia/commons/thumb/d/d6/"
    "Itahari_and_Itahari_Chowk_Drone_Shot.png/1280px-Itahari_and_Itahari_Chowk_Drone_Shot.png"
)
ATTRIBUTION = (
    "Colours of buildings north-west of the chowk read from a photo by Thulung Photo "
    "(Wikimedia Commons, CC BY-SA 4.0)"
)
SIZE = (1280, 706)
# x, height, z (metres, z south), heading clockwise from north, pitch, roll (radians),
# focal length (pixels), radial distortion
CAMERA = (-457.205, 230.55, 117.365, 0.674, -0.442, 0.015, 918.133, 0.008)
REACH_M = 900  # further out a house is only a few pixels
CELL_PX = 90
NUDGE_PX = 7
UNCLEAR = {"pathibhara_mandir"}  # behind a taller neighbour: its colour would be a guess
MIN_ROOF_PX = 14
MIN_WALL_PX = 26
MARKS = [(840, 455, 1015, 575), (1170, 440, 1280, 480), (670, 200, 805, 275), (0, 640, 400, 690)]
"""Lettering on the photo: x0, y0, x1, y1."""


def axes(yaw: float, pitch: float, roll: float) -> np.ndarray:
    """Right, up and forward of the camera, as rows. North is -z."""
    ahead = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), -np.cos(yaw) * np.cos(pitch)])
    right = np.array([np.cos(yaw), 0, np.sin(yaw)])
    up = np.cross(right, ahead)
    c, s = np.cos(roll), np.sin(roll)
    return np.array([c * right + s * up, -s * right + c * up, ahead])


def project(
    points: np.ndarray, camera: tuple[float, ...] = CAMERA
) -> tuple[np.ndarray, np.ndarray]:
    """Pixels and distance along the view for (x, height, z) points."""
    q = (np.atleast_2d(points) - np.array(camera[:3])) @ axes(*camera[3:6]).T
    depth = q[:, 2]
    safe = np.where(np.abs(depth) < 1e-6, 1e-6, depth)
    x, y = q[:, 0] / safe, q[:, 1] / safe
    k = 1 + camera[7] * (x * x + y * y)
    return (
        np.stack([SIZE[0] / 2 + camera[6] * x * k, SIZE[1] / 2 - camera[6] * y * k], 1),
        depth,
    )


def ring_points(flat: list[float]) -> np.ndarray:
    return np.array(flat, float).reshape(-1, 2)


def at_height(ring: np.ndarray, h: float) -> np.ndarray:
    return np.stack([ring[:, 0], np.full(len(ring), h), ring[:, 1]], 1)


def owners(buildings: list[dict]) -> tuple[np.ndarray, list[dict]]:
    """Per pixel: 0 nothing, 2n+1 a wall and 2n+2 the roof of the n-th building returned."""
    eye = np.array([CAMERA[0], CAMERA[2]])
    seen = []
    for b in buildings:
        ring = ring_points(b["polys"][0][0])
        far = float(np.hypot(*(ring.mean(0) - eye)))
        if far < REACH_M * 1.6:
            seen.append((far, b))
    seen.sort(key=lambda s: -s[0])
    image = Image.new("I", SIZE, 0)
    pen = ImageDraw.Draw(image)
    for n, (_, b) in enumerate(seen):
        for poly in b["polys"]:
            ring = ring_points(poly[0])
            top, d1 = project(at_height(ring, b["h"]))
            foot, d0 = project(at_height(ring, 0))
            if min(d0.min(), d1.min()) < 20:
                continue
            # Back walls first, so that the near ones cover them.
            middle = (ring + np.roll(ring, -1, 0)) / 2
            for i in np.argsort(-np.hypot(*(middle - eye).T)):
                j = (i + 1) % len(ring)
                quad = [tuple(p) for p in (top[i], top[j], foot[j], foot[i])]
                pen.polygon(quad, fill=2 * n + 1)
            pen.polygon([tuple(p) for p in top], fill=2 * n + 2)
    return np.asarray(image), [b for _, b in seen]


def inner(mask: np.ndarray, r: int = 2) -> np.ndarray:
    """Pixels whose whole neighbourhood has the same owner."""
    keep = mask > 0
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            keep &= np.roll(mask, (dy, dx), (0, 1)) == mask
    keep[:r] = keep[-r:] = False
    keep[:, :r] = keep[:, -r:] = False
    return keep


def edges(photo: Image.Image) -> tuple[np.ndarray, np.ndarray]:
    """Strongest colour change per pixel, relative to its surroundings."""
    a = np.asarray(photo.filter(ImageFilter.GaussianBlur(1.2)), float)
    gx, gy = np.zeros(a.shape), np.zeros(a.shape)
    gx[:, 1:-1] = (a[:, 2:] - a[:, :-2]) / 2
    gy[1:-1] = (a[2:] - a[:-2]) / 2
    best = np.argmax(gx**2 + gy**2, 2)[..., None]
    gx = np.take_along_axis(gx, best, 2)[..., 0]
    gy = np.take_along_axis(gy, best, 2)[..., 0]
    size = np.hypot(gx, gy)
    r = 24
    c = np.pad(np.cumsum(np.cumsum(np.pad(size, r + 1, mode="edge"), 0), 1), 0)
    k = 2 * r + 1
    near = (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k])[: size.shape[0], : size.shape[1]]
    near = near / k**2 + 1.5
    return gx / near, gy / near


def outline(b: dict) -> tuple[np.ndarray, np.ndarray]:
    """Pixels along the roof edge and the direction across it."""
    spots, across = [], []
    for poly in b["polys"]:
        top, depth = project(at_height(ring_points(poly[0]), b["h"]))
        if depth.min() < 20:
            continue
        for p, q in zip(top, np.roll(top, -1, 0), strict=True):
            length = np.hypot(*(q - p))
            if length < 3:
                continue
            t = np.arange(0.5, length)[:, None] / length
            spots.append(p + (q - p) * t)
            across.append(np.repeat([[-(q - p)[1] / length, (q - p)[0] / length]], len(t), 0))
    if not spots:
        return np.zeros((0, 2)), np.zeros((0, 2))
    return np.concatenate(spots), np.concatenate(across)


def nudges(photo: Image.Image, buildings: list[dict]) -> np.ndarray:
    """How far each building's outline must move to sit on the edges in the photo."""
    gx, gy = edges(photo)
    lines = [outline(b) for b in buildings]
    middle = np.array([p.mean(0) if len(p) else (-1e4, -1e4) for p, _ in lines])
    steps = range(-NUDGE_PX, NUDGE_PX + 1)
    score = np.zeros((len(buildings), len(steps), len(steps)))
    for n, (p, across) in enumerate(lines):
        if not len(p):
            continue
        for i, dy in enumerate(steps):
            for j, dx in enumerate(steps):
                x = np.round(p[:, 0] + dx).astype(int)
                y = np.round(p[:, 1] + dy).astype(int)
                ok = (x > 0) & (x < SIZE[0]) & (y > 0) & (y < SIZE[1])
                hit = np.abs(gx[y[ok], x[ok]] * across[ok, 0] + gy[y[ok], x[ok]] * across[ok, 1])
                score[n, i, j] = np.minimum(hit, 3).sum()
    ii, jj = np.meshgrid(steps, steps, indexing="ij")
    stay = 1 - 0.0025 * (ii**2 + jj**2)
    out = np.zeros((len(buildings), 2), int)
    for n in range(len(buildings)):
        # One house has few edges, so it moves together with its neighbours.
        w = np.exp(-(np.hypot(*(middle - middle[n]).T) ** 2) / (2 * (CELL_PX / 2) ** 2))
        w[n] *= 3
        total = (score * w[:, None, None]).sum(0) * stay
        i, j = np.unravel_index(np.argmax(total), total.shape)
        out[n] = steps[j], steps[i]
    return out


def clear_haze(rgb: np.ndarray, far: np.ndarray, air: np.ndarray, reach: float) -> np.ndarray:
    """Undo the grey veil that thickens with distance."""
    through = np.exp(-far / reach)[..., None]
    return np.clip((rgb - air * (1 - through)) / through, 0, 1.4)


def roof_kind(rgb: np.ndarray, satellite: str | None = None) -> str | None:
    """Painted metal, or None for concrete. Less of it is enough where Sentinel-2 agrees."""
    votes = {"blue": 0, "red": 0, "green": 0}
    for r, g, b in np.clip(rgb, 0, 1):
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if s < 0.2 or v < 0.16:
            continue
        if 0.5 < h < 0.7:
            votes["blue"] += 1
        elif (h > 0.92 or h < 0.045) and s > 0.26:
            votes["red"] += 1
        elif 0.36 < h < 0.5:
            votes["green"] += 1
    kind = max(votes, key=lambda k: votes[k])
    return kind if votes[kind] > (0.2 if kind == satellite else 0.4) * len(rgb) else None


def wall_colour(rgb: np.ndarray) -> tuple[str, str | None]:
    """What a wall is made of and its paint, from the sunlit plain part between windows."""
    light = rgb @ np.array([0.3, 0.59, 0.11])
    lo, hi = np.quantile(light, [0.5, 0.88])
    r, g, b = np.clip(np.median(rgb[(light >= lo) & (light <= hi)], 0), 0, 1)
    h, s, v = colorsys.rgb_to_hsv(float(r), float(g), float(b))
    if s < (0.12 if v > 0.6 else 0.2):  # shade is bluish, so a dark wall needs more colour
        if v > 0.66:
            # Old whitewash still reads as white next to grey cement.
            return "paint", hexed(*(c * min(1.12, 0.9 / v) for c in (r, g, b)))
        return ("plaster" if v > 0.47 else "concrete"), None
    if (h < 0.085 or h > 0.97) and 0.2 < s < 0.6 and v < 0.56:
        return "brick", None
    return "paint", hexed(
        *colorsys.hsv_to_rgb(h, min(0.62, s * 1.1), min(0.93, max(v, 0.5) * 1.08))
    )


def hexed(r: float, g: float, b: float) -> str:
    return "#" + "".join(f"{round(255 * min(1, max(0, c))):02X}" for c in (r, g, b))


def tint(paint: str) -> str | None:
    """Which roof colour this wall paint could be mistaken for."""
    h, s, _ = colorsys.rgb_to_hsv(*(int(paint[i : i + 2], 16) / 255 for i in (1, 3, 5)))
    if s < 0.16:
        return None
    return (
        "blue" if 0.48 < h < 0.7 else "green" if 0.36 < h <= 0.48 else "red" if h > 0.92 else None
    )


def fetch() -> Image.Image:
    if not PHOTO.exists():
        res = requests.get(PHOTO_URL, headers={"User-Agent": "itahari-pipeline/1.0"}, timeout=60)
        res.raise_for_status()
        PHOTO.parent.mkdir(exist_ok=True)
        PHOTO.write_bytes(res.content)
    photo = Image.open(PHOTO).convert("RGB")
    if photo.size != SIZE:
        sys.exit(f"{PHOTO.name} is {photo.size}, the camera was solved for {SIZE}")
    return photo


def read_colours(
    photo: Image.Image, buildings: list[dict], satellite: dict[str, str]
) -> dict[str, dict[str, str]]:
    mask, seen = owners(buildings)
    shift = nudges(photo, seen)
    sharp = inner(mask)
    for x0, y0, x1, y1 in MARKS:
        sharp[y0:y1, x0:x1] &= mask[y0:y1, x0:x1] % 2 == 0  # letters are thin: roofs outvote them
    rgb = np.asarray(photo, float) / 255
    eye = np.array(CAMERA[:3])
    ys, xs = np.nonzero(sharp)
    order = np.argsort(mask[ys, xs], kind="stable")
    ys, xs = ys[order], xs[order]
    codes, starts = np.unique(mask[ys, xs], return_index=True)
    parts = {}
    for code, a, b in zip(codes, starts, [*starts[1:], len(ys)], strict=True):
        n = (int(code) - 1) // 2
        if seen[n].get("lm") in UNCLEAR:
            continue
        dx, dy = shift[n]
        x, y = np.clip(xs[a:b] + dx, 0, SIZE[0] - 1), np.clip(ys[a:b] + dy, 0, SIZE[1] - 1)
        ring = ring_points(seen[n]["polys"][0][0]).mean(0)
        far = float(np.linalg.norm(np.array([ring[0], seen[n]["h"], ring[1]]) - eye))
        if far < REACH_M:
            parts[int(code)] = (rgb[y, x], far)

    # Haze: the darkest things in view get lighter with distance.
    air = np.array([0.66, 0.68, 0.7])
    darkest = [(far, np.quantile(p.min(1), 0.04)) for p, far in parts.values() if len(p) > 60]
    d = np.array(darkest)
    veil = np.clip(d[:, 1] / air.mean(), 0.01, 0.9)
    reach = float(np.median(d[:, 0] / -np.log(1 - np.quantile(veil, 0.25))))
    clean = {
        code: clear_haze(p, np.full(len(p), far), air, reach) for code, (p, far) in parts.items()
    }
    # Balance: bare concrete roofs are neutral grey, and the whitest walls are white.
    greys = np.array(
        [m for code, p in clean.items() if code % 2 == 0 and len(p) >= MIN_ROOF_PX
         if np.ptp(m := np.median(p, 0)) < 0.09]
    )  # fmt: skip
    neutral = np.quantile(greys, 0.6, 0)
    neutral = neutral.mean() / neutral
    bright = [
        np.quantile((p * neutral).mean(1), 0.7)
        for code, p in clean.items()
        if code % 2 == 1 and len(p) >= MIN_WALL_PX
    ]
    gain = neutral * 0.92 / np.quantile(bright, 0.96)
    print(f"haze reach {reach:.0f} m, white balance {np.round(gain, 2)}, {len(greys)} grey roofs")

    out: dict[str, dict[str, str]] = {}
    for code, p in clean.items():
        bid = seen[(code - 1) // 2]["id"]
        entry = out.setdefault(bid, {})
        if code % 2 == 0 and len(p) >= MIN_ROOF_PX:
            entry["roof"] = roof_kind(p * gain, satellite.get(bid)) or "flat"
        elif code % 2 == 1 and len(p) >= MIN_WALL_PX:
            finish, paint = wall_colour(p * gain)
            entry["finish"] = finish
            if paint:
                entry["wall"] = paint
    for entry in out.values():
        # A wall in the colour of its own roof is more likely a bit of that roof.
        if "wall" in entry and "roof" in entry and tint(entry["wall"]) == entry["roof"]:
            del entry["wall"], entry["finish"]
    return {k: v for k, v in sorted(out.items()) if v}


def main() -> None:
    city = json.loads((TILES / "phase0.json").read_text(encoding="utf-8"))
    satellite = json.loads((TILES / "extras.json").read_text(encoding="utf-8"))["roofs"]
    colours = read_colours(fetch(), city["buildings"], satellite)
    path = TILES / "colours.json"
    doc = {"version": 1, "attribution": ATTRIBUTION, "buildings": colours}
    path.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    tally: dict[str, int] = {}
    for v in colours.values():
        for k in ("roof", "finish"):
            if k in v:
                tally[f"{k} {v[k]}"] = tally.get(f"{k} {v[k]}", 0) + 1
    print(f"wrote {path.name}: {len(colours)} buildings {dict(sorted(tally.items()))}")


if __name__ == "__main__":
    main()
