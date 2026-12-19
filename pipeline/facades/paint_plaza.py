"""Paint the QFX mesh's detail sheet. All coordinates and artwork are hand-authored.

Layout references in run-4kb6k5ep: front_near_05 (entrance/elevation), front_main_07
(sunlit colours), front_near_01 and front_main_10 (returns), rear_lane_12 (box office).
east_left_03 in itahari_chowk_screenshots shows the podium and shop fascia.
"""

from pathlib import Path

import numpy as np
from fonts import load_font
from PIL import Image, ImageDraw, ImageFilter

SIZE = 1024
rng = np.random.default_rng(455058983)
sheet = Image.new("RGB", (SIZE, SIZE), "#454347")
pen = ImageDraw.Draw(sheet)


def cloud(w, h, scale):
    field = rng.integers(0, 255, (max(2, h // scale), max(2, w // scale)), dtype=np.uint8)
    return np.asarray(Image.fromarray(field).resize((w, h), Image.Resampling.BICUBIC)) / 255 - 0.5


def panel(x, y, rgb):
    sheet.paste(Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), (x, y))


def lettering(box, words, face, fill):
    x, y, w, h = box
    font = load_font(face, 96)
    left, top, right, bottom = font.getbbox(words)
    mask = Image.new("L", (right - left, bottom - top))
    ImageDraw.Draw(mask).text((-left, -top), words, font=font, fill=255)
    sheet.paste(fill, (x, y, x + w, y + h), mask.resize((w, h), Image.Resampling.LANCZOS))


sans = "LiberationSans-Regular.ttf"
bold = "LiberationSans-Bold.ttf"
serif = "LiberationSerif-Bold.ttf"

# Continuous sky / opposite roofline reflection in the curtain wall. Adjacent panes
# sample adjacent parts of this painting so the skyline carries across the mullions.
w, h = 512, 512
yy, xx = np.mgrid[:h, :w]
ripple = 4 * np.sin(xx / 29) + 2 * np.sin(xx / 7)
sky = (1 - yy / h) * 35 + cloud(w, h, 66) * 21 + cloud(w, h, 19) * 4
sky += 4 * np.sin(xx / 67 + yy / 190)
glass = np.array([25, 66, 103]) + sky[:, :, None] * [0.9, 1.3, 1.7]
reflection = Image.new("L", (w, h))
r = ImageDraw.Draw(reflection)
for x in range(-10, w, 24):
    roof = int(rng.integers(302, 378))
    r.rectangle((x, roof, x + 26, 512), fill=int(rng.integers(70, 150)))
    for wy in range(roof + 12, 508, 28):
        for wx in range(x + 2, x + 20, 9):
            r.rectangle((wx, wy, wx + 4, wy + 9), fill=190)
terrain = np.asarray(reflection.filter(ImageFilter.GaussianBlur(1.8))) / 255
glass -= terrain[np.clip((yy + ripple).astype(int), 0, h - 1), xx, None] * [12, 26, 36]
panel(0, 0, glass)

# Blue-grey render, including patches of discolouration and fine vertical rain marks.
weather = cloud(w, h, 60) * 10 + cloud(w, h, 12) * 4 + rng.normal(0, 2.0, (h, w))
stains = np.maximum(0, cloud(w, 8, 3)[0])
weather -= stains[None, :] * (18 * np.exp(-yy / 120) + 10 * yy / h)
panel(512, 0, np.array([139, 149, 157]) + weather[:, :, None])

# Original cinema banner: a dusk ridge, silhouetted cast and faded billing block.
poster = Image.new("RGB", (256, 224))
p = ImageDraw.Draw(poster)
for y in range(224):
    p.line((0, y, 255, y), fill=(167 - y // 4, 170 - y // 3, 173 - y // 3))
p.ellipse((146, 27, 181, 62), fill="#bfb5a0")
p.polygon(
    [
        (0, 142),
        (39, 91),
        (61, 107),
        (98, 61),
        (123, 95),
        (150, 77),
        (198, 109),
        (225, 80),
        (256, 115),
        (256, 224),
        (0, 224),
    ],
    fill="#777c80",
)
p.polygon(
    [(0, 151), (60, 123), (95, 143), (146, 99), (202, 137), (255, 97), (256, 224), (0, 224)],
    fill="#596068",
)
for x, y, k, coat in [
    (48, 111, 0.69, "#564a49"),
    (193, 100, 0.8, "#48464a"),
    (121, 78, 1.22, "#6f4b44"),
]:
    p.ellipse((x - 9 * k, y - 19 * k, x + 8 * k, y + 3 * k), fill="#38373a")
    p.polygon(
        [(x - 7 * k, y), (x + 4 * k, y + 2 * k), (x + 7 * k, y + 12 * k), (x - 6 * k, y + 12 * k)],
        fill="#948273",
    )
    p.polygon(
        [
            (x - 5 * k, y + 7 * k),
            (x - 22 * k, y + 16 * k),
            (x - 30 * k, y + 62 * k),
            (x + 25 * k, y + 64 * k),
            (x + 18 * k, y + 13 * k),
            (x + 5 * k, y + 7 * k),
        ],
        fill=coat,
    )
p.polygon(
    [(0, 179), (91, 159), (136, 173), (206, 154), (255, 163), (255, 224), (0, 224)], fill="#474448"
)
for y in (198, 202, 209):
    for x in range(37, 221, 8):
        p.line((x, y, x + int(rng.integers(3, 7)), y), fill="#b4a79b")
panel(768, 0, np.asarray(poster) + cloud(256, 224, 5)[:, :, None] * 12)
# Display cases behind open street-level glazing: stocked shelves and counter lights.
store = Image.new("RGB", (256, 256), "#30343a")
p = ImageDraw.Draw(store)
for y in (51, 99, 147):
    for x in range(6, 242, 14):
        hgt = int(rng.integers(8, 27))
        p.rectangle(
            (x, y - hgt, x + 8, y),
            fill=["#8c8985", "#a59a90", "#996a50", "#636f7b"][int(rng.integers(4))],
        )
    p.rectangle((0, y, 256, y + 3), fill="#80756b")
p.polygon([(0, 193), (200, 180), (255, 194), (255, 252), (0, 256)], fill="#6f665e")
p.line((0, 196, 255, 195), fill="#b6ada4", width=2)
overlay = ImageDraw.Draw(store, "RGBA")
overlay.polygon([(7, 0), (124, 0), (46, 187), (7, 188)], fill=(139, 166, 181, 28))
sheet.paste(store, (768, 256))

# Satin copper composite panels with folded edges and expansion joints.
w, h = 512, 256
yy, xx = np.mgrid[:h, :w]
metal = cloud(w, h, 55) * 6 + rng.normal(0, 1.1, (h, w))
metal += 7 * np.sin(xx / 230) - 5 * yy / h
for row in range(4):
    for col in range(6):
        metal[row * 64 : (row + 1) * 64, col * 86 : (col + 1) * 86] += rng.uniform(-5, 5)
metal[:, ::86] -= 27
metal[::64, :] -= 24
metal[1::64, :] += 10
panel(0, 512, np.array([133, 81, 65]) + metal[:, :, None])

# Separate tenant boards, sized for the physical sign cases on the building.
pen.rectangle((512, 512, 1023, 639), fill="#23262d")
lettering((553, 548, 61, 51), "Q", bold, "#e4542e")
lettering((616, 548, 100, 49), "FX", sans, "#faf7ee")
lettering((736, 573, 157, 22), "CINEMAS", bold, "#e2e2df")
pen.rectangle((512, 640, 1023, 767), fill="#4c4848")
lettering((549, 669, 191, 51), "Central", sans, "#c6c7c3")
lettering((753, 667, 209, 57), "plaza", bold, "#faf9f6")
pen.rectangle((0, 768, 255, 897), fill="#9b302a")
pen.rectangle((7, 775, 248, 890), outline="#e4b79a", width=2)
lettering((20, 787, 213, 58), "CAN", serif, "#f8e9d5")
lettering((20, 855, 213, 12), "EDUCATION CONSULTANCY", sans, "#f4e4cd")
pen.rectangle((256, 768, 511, 897), fill="#25262b")
lettering((280, 812, 208, 34), "SAMSUNG", bold, "#e7e8e5")
pen.rectangle((512, 768, 767, 897), fill="#484342")
lettering((527, 810, 226, 28), "BOX OFFICE", bold, "#e5ded2")
pen.rectangle((768, 768, 1023, 897), fill="#343b37")
lettering((777, 803, 237, 38), "CENTRAL MART", bold, "#8ec196")

# Dim lobby behind the front steps: lit ceiling strips, glazed double doors,
# poster cases and warm light beyond the ticket counter.
pen.rectangle((0, 898, 1023, 1023), fill="#302e30")
for x in (50, 272, 707, 930):
    pen.rectangle((x, 908, x + 45, 910), fill="#d1b997")
for x in (100, 223, 346, 469, 592, 715, 838):
    pen.rectangle((x, 925, x + 118, 1023), fill="#202830", outline="#585556", width=3)
    pen.polygon([(x + 4, 930), (x + 81, 930), (x + 25, 1018), (x + 4, 1018)], fill="#2e363b")
for x in (390, 622):
    pen.rectangle((x, 943, x + 27, 980), fill="#a56142")
    pen.rectangle((x + 3, 969, x + 24, 977), fill="#d9bd93")

lettering((786, 226, 216, 21), "REMITTANCE SERVICE", bold, "#ddd6c6")

if __name__ == "__main__":
    out = Path(__file__).resolve().parents[2] / "client/src/kit/plaza-details.webp"
    sheet.save(out, quality=92, method=6)
