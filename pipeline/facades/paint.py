"""Painted facade tiles, drawn in metres from measured reference images.

Each painter draws one facade section with Pillow: layout (bands, panels, window grid,
signs) and colours are measured off the owner's reference captures, but no pixel of a
reference image is copied, so the atlas is ours to ship. When the owner's own photos are
available, `photo.py` turns them into tiles instead and these painters become fallbacks.

Coordinates: x from the left edge, y from the BOTTOM edge, both in metres.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONTS = Path("/usr/share/fonts/truetype")
LATIN_BOLD = FONTS / "liberation" / "LiberationSans-Bold.ttf"
LATIN = FONTS / "liberation" / "LiberationSans-Regular.ttf"
LATIN_SERIF = FONTS / "liberation" / "LiberationSerif-Bold.ttf"
DEVANAGARI = FONTS / "freefont" / "FreeSansBold.ttf"  # has Devanagari; Raqm shapes it

RGB = tuple[int, int, int]


def hexc(s: str) -> RGB:
    s = s.lstrip("#")
    return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))


class Facade:
    """A canvas measured in metres (origin bottom-left)."""

    def __init__(self, w_m: float, h_m: float, ppm: float, base: str):
        self.w, self.h, self.ppm = w_m, h_m, ppm
        self.img = Image.new("RGB", (round(w_m * ppm), round(h_m * ppm)), hexc(base))
        self.d = ImageDraw.Draw(self.img)

    def box(self, x0: float, y0: float, x1: float, y1: float) -> tuple[int, int, int, int]:
        p = self.ppm
        return (
            round(x0 * p),
            round((self.h - y1) * p),
            round(x1 * p) - 1,
            round((self.h - y0) * p) - 1,
        )

    def rect(self, x0, y0, x1, y1, colour: str, outline: str | None = None, width: float = 0.0):
        w = max(1, round(width * self.ppm)) if outline else 0
        self.d.rectangle(
            self.box(x0, y0, x1, y1),
            fill=hexc(colour),
            outline=hexc(outline) if outline else None,
            width=w,
        )

    def vgrad(self, x0, y0, x1, y1, bottom: str, top: str):
        """Vertical gradient (glass reflecting a brighter sky near the top)."""
        bx = self.box(x0, y0, x1, y1)
        h = max(1, bx[3] - bx[1] + 1)
        b, t = np.array(hexc(bottom), float), np.array(hexc(top), float)
        col = (
            t[None, :] * (1 - np.linspace(0, 1, h)[:, None])
            + b[None, :] * np.linspace(0, 1, h)[:, None]
        )
        strip = np.repeat(col[:, None, :], max(1, bx[2] - bx[0] + 1), axis=1).astype(np.uint8)
        self.img.paste(Image.fromarray(strip, "RGB"), (bx[0], bx[1]))

    def glass(
        self, x0, y0, x1, y1, tint: str = "#2D5590", sky: str = "#7FA7D2", mullions: float = 0.0
    ):
        self.vgrad(x0, y0, x1, y1, tint, sky)
        # A diagonal reflection band makes flat glass read as glass.
        bx = self.box(x0, y0, x1, y1)
        overlay = Image.new("L", self.img.size, 0)
        od = ImageDraw.Draw(overlay)
        w = bx[2] - bx[0]
        od.polygon(
            [
                (bx[0] + w * 0.15, bx[1]),
                (bx[0] + w * 0.35, bx[1]),
                (bx[0] + w * 0.05, bx[3]),
                (bx[0] - w * 0.15, bx[3]),
            ],
            fill=38,
        )
        mask = Image.new("L", self.img.size, 0)
        ImageDraw.Draw(mask).rectangle(bx, fill=255)
        from PIL import ImageChops

        overlay = ImageChops.multiply(overlay, mask)
        self.img.paste((255, 255, 255), (0, 0), overlay)
        if mullions > 0:
            x = x0 + mullions
            while x < x1 - 0.05:
                self.rect(x - 0.03, y0, x + 0.03, y1, "#3A3F46")
                x += mullions

    def window(
        self, x0, y0, x1, y1, frame: str = "#E8E6E0", tint: str = "#28323C", sky: str = "#6F8598"
    ):
        self.rect(x0 - 0.08, y0 - 0.08, x1 + 0.08, y1 + 0.08, frame)
        self.vgrad(x0, y0, x1, y1, tint, sky)
        self.rect((x0 + x1) / 2 - 0.03, y0, (x0 + x1) / 2 + 0.03, y1, frame)

    def shutter(self, x0, y0, x1, y1, colour: str = "#8B9097"):
        self.rect(x0, y0, x1, y1, colour)
        c = np.array(hexc(colour))
        y = y0
        while y < y1:
            dark = tuple(int(v) for v in c * 0.78)
            self.d.line(
                [
                    self.box(x0, y, x1, y)[0:2],
                    (self.box(x0, y, x1, y)[2], self.box(x0, y, x1, y)[1]),
                ],
                fill=dark,
                width=1,
            )
            y += 0.11
        self.rect(x0, y1 - 0.18, x1, y1, "#5B5F65")  # shutter box

    def text(
        self, x0, y0, x1, y1, s: str, colour: str, font: Path = LATIN_BOLD, align: str = "center"
    ):
        bx = self.box(x0, y0, x1, y1)
        bw, bh = bx[2] - bx[0], bx[3] - bx[1]
        size = max(6, int(bh * 0.95))
        while size > 6:
            f = ImageFont.truetype(str(font), size)
            left, t, r, b = self.d.textbbox((0, 0), s, font=f)
            if r - left <= bw * 0.96 and b - t <= bh * 0.9:
                break
            size -= 1
        f = ImageFont.truetype(str(font), size)
        left, t, r, b = self.d.textbbox((0, 0), s, font=f)
        x = bx[0] + (bw - (r - left)) / 2 - left if align == "center" else bx[0] - left + bw * 0.02
        y = bx[1] + (bh - (b - t)) / 2 - t
        self.d.text((x, y), s, font=f, fill=hexc(colour))

    def sign(self, x0, y0, x1, y1, s: str, bg: str, fg: str, font: Path = LATIN_BOLD):
        self.rect(x0, y0, x1, y1, bg)
        self.text(x0 + 0.1, y0 + 0.05, x1 - 0.1, y1 - 0.05, s, fg, font)

    def finish(
        self,
        grain: float = 5.0,
        streaks: float = 0.06,
        seed: int = 0,
        weather: float = 1.0,
        base_grime: bool = True,
    ) -> Image.Image:
        """Weather a painted tile so it reads as a real, monsoon-worn wall.

        Concrete grain; blotchy, sun-faded paint; rain streaks running down from the top
        edge and from random sills; rising damp and splash grime at the foot (ground-floor
        tiles only, `base_grime`); and a few hairline cracks. `weather` scales it all.
        Painted tiles only: a real photo tile already carries its own weathering.
        """
        rng = np.random.default_rng(seed)
        a = np.asarray(self.img, dtype=np.float32)
        h, w = a.shape[:2]
        ppm = self.ppm
        lum = np.ones((h, w), np.float32)

        # Blotchy, faded paint: a few octaves of smooth noise, 2-6 m blobs.
        for cell, amp in ((6.0, 0.07), (2.0, 0.05), (0.6, 0.03)):
            gh, gw = max(2, int(h / (cell * ppm)) + 2), max(2, int(w / (cell * ppm)) + 2)
            small = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8), "L")
            big = np.asarray(small.resize((w, h), Image.Resampling.BICUBIC), np.float32) / 255
            lum *= 1.0 + (big - 0.5) * 2 * amp * weather

        # Rain streaks: from the top edge, and from random "sills" lower down.
        n = int(w * streaks * 0.25)
        for _ in range(n):
            x = int(rng.integers(0, w))
            sw = int(rng.integers(1, max(2, int(0.12 * ppm))))
            top = 0 if rng.random() < 0.6 else int(rng.integers(0, h))
            length = int(rng.uniform(0.15, 0.7) * h)
            depth = rng.uniform(0.06, 0.2) * weather
            ramp = np.linspace(1.0, 0.0, max(1, min(length, h - top)))
            lum[top : top + len(ramp), x : x + sw] *= (1.0 - depth * ramp)[:, None]

        # Rising damp + splash grime in the bottom ~0.9 m of ground-floor tiles.
        if base_grime:
            band = int(0.9 * ppm)
            ys = np.arange(h)[:, None]
            edge = band * (0.7 + 0.5 * rng.random(w))[None, :]
            damp = np.clip(1.0 - (h - 1 - ys) / edge, 0, 1)
            lum *= 1.0 - 0.28 * damp * weather

        # Hairline cracks: short random walks.
        for _ in range(int(w * h / (ppm * ppm) / 18 * weather)):
            x, y = float(rng.integers(0, w)), float(rng.integers(0, h))
            ang = rng.uniform(0, np.pi)
            for _ in range(int(rng.integers(int(0.4 * ppm), int(1.5 * ppm)))):
                ang += rng.normal(0, 0.35)
                x, y = x + np.cos(ang), y + np.sin(ang)
                if 0 <= x < w and 0 <= y < h:
                    lum[int(y), int(x)] *= 0.72

        a *= lum[:, :, None]
        a += rng.normal(0, grain, a.shape[:2])[:, :, None]
        img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGB")
        return img.filter(ImageFilter.SMOOTH)


# --- Itahari Central Plaza (QFX Cinemas, Hotel Verandah) ------------------------------
# Measured on the owner's capture 7 (front, near head-on) and 6 / 8 (angled): ~25 m wide.

CP_GREY = "#8D9198"
CP_DARK = "#4C4F55"
CP_BLUEGREY = "#8E9DB0"
CP_BEIGE = "#C7A776"
CP_COPPER = "#8A4B31"


def cp_ground(ppm: float) -> Image.Image:
    f = Facade(25, 4.6, ppm, CP_GREY)
    # Shopfronts between grey cladding piers, entrance with steps left of centre.
    bays = [
        (0.4, 4.2, "shop"),
        (4.8, 8.8, "door"),
        (9.4, 13.6, "shop"),
        (14.2, 18.6, "shutter"),
        (19.2, 24.6, "shop"),
    ]
    for x0, x1, kind in bays:
        if kind == "shop":
            f.glass(x0, 0.0, x1, 3.0, tint="#1F2730", sky="#53606C", mullions=1.3)
            f.rect(x0, 3.0, x1, 3.5, "#C33A2E")  # shop board
        elif kind == "door":
            f.rect(x0, 0.0, x1, 3.4, "#24282D")
            for i in range(6):
                f.rect(x0 + 0.3, i * 0.18, x1 - 0.3, i * 0.18 + 0.1, "#9A9890")  # steps
        else:
            f.shutter(x0, 0.0, x1, 3.2, "#9DA2A8")
    f.rect(0, 3.75, 25, 4.6, "#5D6168")  # sign band
    f.text(1.5, 3.85, 5.3, 4.5, "Central", "#E9EAEC", LATIN, align="left")
    f.text(5.35, 3.85, 8.6, 4.5, "plaza", "#FFFFFF", LATIN_BOLD, align="left")
    return f.finish(seed=1)


def cp_podium(ppm: float) -> Image.Image:
    f = Facade(25, 8.4, ppm, CP_GREY)
    f.rect(0, 0, 25, 1.4, CP_DARK)  # dark band under the glass, with darker panels
    for i in range(8):
        f.rect(0.4 + i * 3.1, 0.25, 1.9 + i * 3.1, 1.15, "#3E4146" if i % 2 else "#64676D")
    f.rect(0.9, 1.6, 24.1, 8.0, "#C9CCD0")  # light frame
    f.rect(1.25, 1.95, 23.75, 7.65, CP_GREY)
    panes = [(1.6, 4.4), (5.4, 8.2), (9.2, 12.0), (13.0, 15.8), (16.8, 19.6), (20.6, 23.4)]
    for x0, x1 in panes:
        f.glass(x0, 2.2, x1, 7.4, tint="#2B568F", sky="#6F9AD1", mullions=1.4)
        f.rect(x0, 4.75, x1, 4.85, "#3A3F46")  # transom
    for x0, x1 in zip([p[1] for p in panes[:-1]], [p[0] for p in panes[1:]], strict=True):
        f.rect(x0, 2.2, x1, 7.4, "#5E6168")  # piers
    # CAN Canada consultancy sign, bottom centre of the glazing.
    f.rect(10.4, 3.6, 14.6, 5.4, "#F2EFE8")
    f.text(10.6, 4.3, 14.4, 5.3, "CAN", "#C0392B", LATIN_SERIF)
    f.sign(10.0, 2.6, 15.0, 3.55, "CANADA", "#D32F3C", "#FFFFFF")
    return f.finish(seed=2, base_grime=False)


def cp_qfx(ppm: float) -> Image.Image:
    f = Facade(25, 3.5, ppm, CP_BLUEGREY)
    f.rect(0, 0, 25, 0.35, "#6C7480")
    for i in range(5):
        x = 7.0 + i * 3.6
        f.window(x, 0.9, x + 1.9, 2.5, frame="#A9B2BC", tint="#222A33", sky="#4E5A66")
    # QFX Cinemas sign box, far left (lettering in a plain face, not the logo artwork).
    f.rect(0.2, 0.6, 5.4, 3.0, "#1D1E23")
    f.text(0.5, 1.35, 3.6, 2.85, "QFX", "#F4F4F4", LATIN_BOLD)
    f.rect(0.55, 1.45, 1.05, 2.75, "#E03A2F")  # red accent on the Q
    f.text(3.4, 1.3, 5.2, 1.9, "cinemas", "#D8D8D8", LATIN)
    return f.finish(seed=3, base_grime=False)


def cp_upper(ppm: float) -> Image.Image:
    f = Facade(25, 10.5, ppm, CP_BEIGE)
    # Left 46 %: beige tile bands with blue windows and a pale pilaster.
    for fl in range(3):
        y = fl * 3.5
        f.rect(0, y, 11.5, y + 0.45, "#B79563")
        for x0 in (0.8, 6.0):
            f.glass(x0, y + 0.9, x0 + 3.6, y + 3.0, tint="#244A80", sky="#6B93C6", mullions=1.2)
        # Tile joints
        for j in range(0, 12):
            f.rect(j * 1.0, y + 0.45, j * 1.0 + 0.03, y + 0.9, "#B08E5C")
    f.rect(4.6, 0, 5.4, 10.5, "#DADBD8")  # pilaster
    # Right 54 %: copper cladding frame round a grey column and a large dark glass opening.
    f.rect(11.5, 0, 25, 10.5, CP_COPPER)
    for j in range(13):
        f.rect(11.5 + j * 1.05, 0, 11.5 + j * 1.05 + 0.03, 10.5, "#7A412A")
    f.rect(13.4, 2.4, 16.0, 9.0, "#A6AAB0")  # grey panel column
    for j in range(5):
        f.rect(13.4, 2.4 + j * 1.3, 16.0, 2.43 + j * 1.3, "#8E9298")
    f.glass(16.4, 2.4, 24.0, 9.0, tint="#1B232B", sky="#46535F", mullions=1.9)
    return f.finish(seed=4, base_grime=False)


def cp_top(ppm: float) -> Image.Image:
    f = Facade(25, 3.5, ppm, CP_BLUEGREY)
    f.rect(0, 0, 25, 0.3, "#7B8798")
    for i in range(6):
        x = 1.2 + i * 4.0
        f.window(x, 0.9, x + 1.8, 2.3, frame="#B5BDC6", tint="#20272F", sky="#495564")
    return f.finish(seed=5, base_grime=False)


def cp_pergola(ppm: float) -> Image.Image:
    f = Facade(25, 3.0, ppm, "#59616B")  # shade behind the open frame
    f.rect(0, 2.4, 25, 3.0, "#B9BCC0")  # top beam
    f.rect(0, 0, 25, 0.35, "#A9ACB1")  # parapet
    for i in range(9):
        x = 0.2 + i * 3.05
        f.rect(x, 0, x + 0.45, 3.0, "#B2B5BA")  # posts
    return f.finish(seed=6, base_grime=False)


def cp_side(ppm: float) -> Image.Image:
    f = Facade(6.0, 3.5, ppm, "#7D8DA2")  # blue-grey painted side wall
    f.rect(0, 0, 6.0, 0.25, "#6E7D91")
    return f.finish(grain=4, seed=7, weather=0.5, base_grime=False)


def cp_side_letters(ppm: float) -> Image.Image:
    f = Facade(26.0, 3.5, ppm, "#7D8DA2")
    f.rect(0, 0, 26, 0.25, "#6E7D91")
    f.text(1.0, 1.0, 25.0, 3.2, "HOTEL VERANDAH", "#F1F2F3", LATIN_BOLD)
    return f.finish(grain=4, seed=8, base_grime=False)


# --- Hotel Swagat ---------------------------------------------------------------------
SW_PEACH = "#D8A97E"


def swagat_front(ppm: float) -> Image.Image:
    f = Facade(10.6, 12.6, ppm, SW_PEACH)
    # Ground floor: blue shutter, stair entrance, dark shopfront.
    f.shutter(0.3, 0.0, 4.2, 2.9, "#2F67B0")
    f.rect(4.5, 0.0, 5.6, 3.0, "#2A2C30")
    f.glass(5.9, 0.0, 10.3, 2.8, tint="#24282E", sky="#4D5560", mullions=1.1)
    f.rect(0, 3.0, 10.6, 3.45, "#E7C9A6")  # slab
    f.sign(6.0, 2.85, 10.3, 3.35, "Aashish Fancy", "#1E2A44", "#F2D9A0", LATIN)
    for fl in range(3):
        y = 3.45 + fl * 3.0
        # Projecting balcony slab and solid balcony wall on the right.
        f.rect(0, y + 2.75, 10.6, y + 3.0, "#EBCDAB")
        f.rect(4.6, y + 0.05, 10.6, y + 1.05, "#E2BC92")
        f.rect(4.6, y + 1.05, 10.6, y + 1.12, "#B98C62")
        f.window(1.0, y + 0.9, 3.4, y + 2.3)
        f.window(5.6, y + 1.4, 7.4, y + 2.4)
        f.window(8.2, y + 1.4, 10.0, y + 2.4)
    f.sign(5.0, 9.65, 9.8, 10.35, "HOTEL SWAGAT", "#1F1F22", "#F5F5F5")
    f.rect(0, 12.45, 10.6, 12.6, "#C39468")  # parapet cap
    return f.finish(seed=11)


def swagat_side(ppm: float) -> Image.Image:
    f = Facade(4.0, 3.0, ppm, SW_PEACH)
    f.rect(0, 0, 4.0, 0.2, "#C9976C")
    return f.finish(grain=4, seed=12, weather=0.5, base_grime=False)


# --- Kids House / Baral News & Book Center -------------------------------------------
KH_ORANGE = "#E08A4C"


def kids_house_front(ppm: float) -> Image.Image:
    f = Facade(14.1, 12.5, ppm, KH_ORANGE)
    # Ground floor shops (left → right): blue shutter, Coca-Cola stall, yellow shutter,
    # stationery shop, grey shutter.
    f.shutter(0.2, 0.0, 3.0, 2.9, "#2F6DB5")
    f.glass(3.2, 0.0, 5.2, 2.6, tint="#24282E", sky="#4D5560")
    f.sign(3.2, 2.6, 5.2, 3.1, "Coca-Cola", "#D2232A", "#FFFFFF")
    f.shutter(5.4, 0.0, 8.4, 2.9, "#E2B43C")
    f.glass(8.6, 0.0, 11.3, 2.6, tint="#24282E", sky="#4D5560", mullions=1.3)
    f.shutter(11.5, 0.0, 13.9, 2.9, "#4E5258")
    f.sign(5.4, 3.0, 8.4, 3.55, "किड्स हाउस", "#D83A2F", "#FFFFFF", DEVANAGARI)
    f.sign(8.5, 3.0, 13.9, 3.55, "बराल न्युज एण्ड बुक सेन्टर", "#26458C", "#FFFFFF", DEVANAGARI)
    f.rect(0, 3.55, 14.1, 3.8, "#C9733B")  # slab
    # First floor: white window grille left, long display window right.
    f.rect(1.0, 4.6, 3.3, 6.0, "#F1F0EC")
    for i in range(6):
        f.rect(1.15 + i * 0.36, 4.7, 1.27 + i * 0.36, 5.9, "#BDBDB8")
    f.glass(4.3, 4.3, 13.4, 6.2, tint="#7FA6BE", sky="#C9DCE6", mullions=1.1)
    f.sign(3.9, 6.45, 7.9, 7.15, "किड्स हाउस", "#F08C3C", "#C3262B", DEVANAGARI)
    f.sign(8.0, 6.45, 13.6, 7.15, "बराल न्युज एण्ड बुक सेन्टर", "#26458C", "#FFFFFF", DEVANAGARI)
    f.rect(0, 7.3, 14.1, 8.0, "#D27A3F")  # parapet
    # Rooftop billboard (dark frame, white panel).
    f.rect(0, 8.0, 14.1, 12.5, "#2B2C2F")
    f.rect(0.3, 8.3, 13.8, 12.2, "#EDEFF0")
    f.text(0.8, 10.6, 8.5, 11.8, "NEXON EV", "#1F3B66", LATIN_BOLD)
    f.text(0.8, 9.2, 7.0, 10.2, "Book a test drive", "#3F4B5A", LATIN)
    # Car, simplified: body, cabin, wheels.
    body = [(8.4, 9.2), (13.4, 9.2), (13.4, 9.9), (12.6, 10.25), (8.9, 10.25), (8.4, 9.9)]
    cabin = [(9.6, 10.25), (12.2, 10.25), (11.6, 11.0), (10.1, 11.0)]
    for poly, col in ((body, "#5B6B78"), (cabin, "#3E4A55")):
        f.d.polygon([f.box(x, y, x, y)[0:2] for x, y in poly], fill=hexc(col))
    for cx in (9.4, 12.3):
        f.d.ellipse(f.box(cx - 0.42, 8.85, cx + 0.42, 9.65), fill=hexc("#1E2226"))
    return f.finish(seed=21)


def kids_house_side(ppm: float) -> Image.Image:
    f = Facade(4.0, 3.5, ppm, KH_ORANGE)
    f.rect(0, 0, 4.0, 0.25, "#C9733B")
    return f.finish(grain=4, seed=22, weather=0.5, base_grime=False)


PAINTERS: dict[str, Callable[[float], Image.Image]] = {
    "cp_ground": cp_ground,
    "cp_podium": cp_podium,
    "cp_qfx": cp_qfx,
    "cp_upper": cp_upper,
    "cp_top": cp_top,
    "cp_pergola": cp_pergola,
    "cp_side": cp_side,
    "cp_side_letters": cp_side_letters,
    "swagat_front": swagat_front,
    "swagat_side": swagat_side,
    "kids_house_front": kids_house_front,
    "kids_house_side": kids_house_side,
}
