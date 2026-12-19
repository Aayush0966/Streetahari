"""Hand-paint the surface, interior and sign sheet for the remaining Chowk frontages.

Elevations for the north, south and west approaches and the east side opposite QFX
were drawn from the owner's local Street View captures in
survey/reference-new/itahari_chowk_screenshots (reference only, never shipped).
This sheet uses no reference pixels: every tile is painted here from scratch.
Tenant names appear only where a sign is readable in those captures; unreadable
boards get abstract lettering. Layout is mirrored in client/src/kit/chowkRows.ts.
"""

from pathlib import Path

import numpy as np
from fonts import load_font
from PIL import Image, ImageDraw

sheet = Image.new("RGB", (1024, 1024), "#5a5048")
pen = ImageDraw.Draw(sheet)
rng = np.random.default_rng(20261202)
FONTS = {
    "sans": "/usr/share/fonts/liberation/LiberationSans-Bold.ttf",
    "serif": "/usr/share/fonts/liberation/LiberationSerif-Italic.ttf",
    "deva": "/usr/share/fonts/noto/NotoSansDevanagari-Bold.ttf",
}


def lettering(box, text, ink, font="sans", fill_w=0.9, fill_h=0.62, dy=0):
    x, y, w, h = box
    face = load_font(FONTS[font], 72)
    left, top, right, bottom = face.getbbox(text)
    mask = Image.new("L", (right - left + 4, bottom - top + 4))
    ImageDraw.Draw(mask).text((2 - left, 2 - top), text, font=face, fill=255)
    mask.thumbnail((int(w * fill_w), int(h * fill_h)), Image.Resampling.LANCZOS)
    sheet.paste(ink, (x + (w - mask.width) // 2, y + (h - mask.height) // 2 + dy), mask)


def board(box, text, fill, ink, font="sans", border=None, end=None, **kw):
    x, y, w, h = box
    pen.rectangle((x, y, x + w - 1, y + h - 1), fill=fill)
    if end:  # coloured end panel, as on the bank and collection boards
        pen.rectangle((x + w - w // 7, y, x + w - 1, y + h - 1), fill=end)
        box = (x, y, w - w // 7, h)
    if border:
        pen.rectangle((x + 3, y + 3, x + w - 4, y + h - 4), outline=border, width=4)
    lettering(box, text, ink, font, **kw)


def grain(w, h, base, amount=3.0):
    rgb = np.array(base, dtype=float) + rng.normal(0, amount, (h, w, 1))
    return rgb


def put(rgb, x, y):
    sheet.paste(Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), (x, y))


# --- Row 0: wall surfaces (256 px tiles) -------------------------------------------
yy, xx = np.mgrid[:256, :256]
# Clear glass: sky reflection fading to a dim room, with a soft diagonal sheen.
glass = grain(256, 256, (92, 122, 138), 2)
glass += ((1 - yy / 256) * 40)[:, :, None]
glass += (np.clip(1 - abs((xx + yy * 0.6) % 180 - 60) / 28, 0, 1) * 22)[:, :, None]
glass[170:] -= 26
put(glass, 0, 0)
# Roller shutter: light neutral slats so vertex colours tint it.
slat = np.take([18, 8, 0, -16, -20, -4], yy % 6)
shutter = grain(256, 256, (196, 196, 192), 2) + (slat - 10 * yy / 256)[:, :, None]
shutter[:, :5] -= 30
shutter[:, -5:] -= 30
put(shutter, 256, 0)
# Blue curtain wall with spandrel bands, as on the tower beside the Kids House.
blue = grain(256, 256, (46, 96, 150), 2)
blue += ((1 - yy / 256) * 36)[:, :, None]
blue[(yy % 128) < 18] = (205, 178, 74)
blue[(xx % 64) < 3] = (170, 180, 186)
put(blue, 512, 0)
# Dark tinted glass for the lounge front at the south-west corner.
dark = grain(256, 256, (44, 48, 52), 2)
dark += ((1 - yy / 256) * 22)[:, :, None]
dark[(xx % 85) < 3] = (95, 98, 100)
put(dark, 768, 0)


# --- Row 1: approximate interiors (back walls seen through open shopfronts) --------
def shelves(x0, colours, rows=(70, 140, 210), item=(7, 15)):
    pen.rectangle((x0, 256, x0 + 255, 511), fill="#e4dccb")
    for y in rows:
        for x in range(x0 + 8, x0 + 246, 13):
            top = y + 256 - int(rng.integers(18, 46))
            pen.rectangle(
                (x, top, x + int(rng.integers(*item)), y + 256), fill=str(rng.choice(colours))
            )
        pen.rectangle((x0, y + 256, x0 + 255, y + 262), fill="#8d7a63")


# Clothes shop: hanging garments on two rails and folded stock above.
pen.rectangle((0, 256, 255, 511), fill="#efe6d4")
for rail in (330, 430):
    pen.rectangle((6, rail - 6, 249, rail - 3), fill="#8a8a88")
    for x in range(10, 246, 9):
        c = rng.choice(
            ["#b2373a", "#2f4f8c", "#d79b2b", "#6f2d6a", "#2e7a5a", "#d8d3c6", "#c45a7c"]
        )
        pen.polygon(
            [(x, rail), (x + 9, rail), (x + 11, rail + 70), (x - 2, rail + 70)], fill=str(c)
        )
for x in range(10, 246, 18):
    for k in range(3):
        c = rng.choice(["#a63c3c", "#3b5b94", "#c2a04a", "#7d4b8c", "#3f8a70"])
        pen.rectangle((x, 272 + k * 11, x + 14, 281 + k * 11), fill=str(c))
# Phone / electronics shop: lit shelves of boxed stock and a counter.
shelves(256, ["#273a63", "#2b2b2f", "#d6d8dc", "#3c74b8", "#b8282d", "#e9e9e6"])
pen.rectangle((256, 470, 511, 511), fill="#3c3d40")
pen.rectangle((256, 466, 511, 471), fill="#c9cbcd")
# Beauty parlour: mirrors with warm lights and chairs.
pen.rectangle((512, 256, 767, 511), fill="#f1e2e0")
for x in (522, 606, 690):
    pen.rectangle((x, 296, x + 66, 410), fill="#a9bcc4")
    pen.rectangle((x + 6, 302, x + 60, 404), fill="#c7d6db")
    for b in range(5):
        pen.ellipse((x + 4 + b * 13, 286, x + 12 + b * 13, 294), fill="#fff4c8")
    pen.rectangle((x + 18, 430, x + 48, 486), fill="#5b2b3a")
    pen.rectangle((x + 28, 486, x + 38, 511), fill="#2c2c2c")
# Lobby / stair hall: reception counter, key board and a stair rising at the back.
pen.rectangle((768, 256, 1023, 511), fill="#e6dcc8")
for i in range(9):
    pen.rectangle((900 + i * 13, 470 - i * 22, 1023, 478 - i * 22), fill="#9e9384")
pen.rectangle((780, 300, 860, 360), fill="#6b4b33")
for r in range(3):
    for c in range(5):
        pen.rectangle((788 + c * 14, 308 + r * 17, 796 + c * 14, 318 + r * 17), fill="#d9c07a")
pen.rectangle((776, 420, 890, 511), fill="#7a4f33")
pen.rectangle((776, 414, 890, 422), fill="#c9b494")

# --- Sign boards ------------------------------------------------------------------
board((0, 512, 512, 64), "न्यु आकेश कलेक्सन", "#e8edf1", "#2552a0", "deva", end="#e5c33e")
board((512, 512, 512, 64), "आकेश कलेक्सन", "#2b62ae", "#f4f6f8", "deva", end="#dfe8f0")
board((0, 576, 512, 64), "स्वनिल ब्युटिपार्लर एण्ड ट्रेनिङ सेन्टर", "#2e6a3b", "#f3efdc", "deva")
board((512, 576, 512, 64), "आकर्षण वस्त्रालय", "#c63720", "#f8d54a", "deva", border="#f0b030")
board((0, 640, 512, 64), "Lumbini Bikas Bank Ltd.", "#2a5ea8", "#ffffff", end="#e8c22e")
board((512, 640, 512, 64), "PLANET FITNESS & SPA", "#efebe2", "#c39315")
board((0, 704, 512, 64), "टिकटक होटल एण्ड लज", "#e6cd52", "#7c2a1a", "deva", border="#3f8a3a")
board((512, 704, 256, 64), "Kohinoor Collection", "#1c1c1e", "#ece4cc", "serif")
board((768, 704, 256, 64), "KANCHANJUNGA", "#1e2220", "#dcd8cc", fill_h=0.42)
board((0, 768, 256, 64), "PARI", "#3a2923", "#ead7ae", "serif", fill_h=0.5, dy=-11)
lettering((0, 814, 256, 16), "FASHION BOUTIQUE", "#d9c49a", fill_w=0.7, fill_h=0.9)
board((256, 768, 256, 64), "WorldLink", "#2b58a6", "#ffffff")
board((512, 768, 256, 64), "MOBILE STATION", "#f1efe9", "#272727", fill_h=0.5)
board((768, 768, 256, 64), "मिलन फोटो स्टुडियो", "#e7ecf2", "#2a4e98", "deva")
board((0, 832, 256, 64), "Center Point", "#595b5d", "#ebe9e2", "serif")
board((256, 832, 256, 64), "OASIS FITNESS", "#29292a", "#f3efe3", fill_h=0.5)
board((512, 832, 256, 64), "change", "#3a3b3e", "#eeeeee", "serif", fill_h=0.7)
board((768, 832, 256, 64), "SAMSUNG", "#1428a0", "#ffffff", fill_h=0.48)
board((0, 896, 256, 64), "TATTOO", "#f0ede5", "#222222", fill_h=0.55)
board((256, 896, 256, 64), "ROYAL", "#d23a2f", "#ffffff", fill_h=0.55)

# Unreadable boards: abstract lettering only, never invented names.
for x, y, base, accent in [
    (512, 896, "#e6e1d6", "#a2392f"),
    (768, 896, "#2d5f8a", "#e4ecee"),
    (0, 960, "#f0d35a", "#5b3a1e"),
    (256, 960, "#3f7d4c", "#edf0e2"),
]:
    pen.rectangle((x, y, x + 255, y + 63), fill=base)
    pen.ellipse((x + 12, y + 14, x + 48, y + 50), outline=accent, width=4)
    for n in range(3):
        k = y + 15 + 13 * n
        for start in range(x + 62, x + 228, 16):
            pen.rectangle((start, k, start + int(rng.integers(6, 13)), k + 3), fill=accent)
# Two generic rooftop billboards: colour fields and a product silhouette, no brand.
pen.rectangle((512, 960, 767, 1023), fill="#d9e8ea")
pen.polygon([(512, 1023), (600, 960), (767, 960), (767, 1023)], fill="#2f7fa0")
pen.ellipse((660, 972, 720, 1016), fill="#f2c94c")
for n in range(3):
    pen.rectangle((528, 972 + n * 10, 590 - n * 14, 977 + n * 10), fill="#1d3f52")
pen.rectangle((768, 960, 1023, 1023), fill="#7cbf4a")
pen.rectangle((768, 960, 860, 1023), fill="#f2e04e")
pen.ellipse((790, 968, 840, 1018), fill="#d9a37a")
pen.rectangle((800, 1000, 830, 1023), fill="#2b5c8c")
for n in range(3):
    pen.rectangle((880, 974 + n * 13, 1005 - n * 22, 980 + n * 13), fill="#173b1c")

if __name__ == "__main__":
    sheet.save(Path(__file__).resolve().parents[2] / "client/src/kit/chowk-rows.webp", quality=90)
