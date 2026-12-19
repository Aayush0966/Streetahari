"""Hand-paint signs and small surface details for the QFX-side storefronts.

The elevations were drawn from the local July 2024 and May 2025 Street View
reference captures. This sheet uses no reference image pixels.
"""

from pathlib import Path

import numpy as np
from fonts import load_font
from PIL import Image, ImageDraw

sheet = Image.new("RGB", (1024, 1024), "#584d46")
pen = ImageDraw.Draw(sheet)
rng = np.random.default_rng(1071839599)


def label(box, name, fill, ink, font="LiberationSans-Bold.ttf"):
    x, y, w, h = box
    pen.rectangle((x, y, x + w - 1, y + h - 1), fill=fill)
    face = load_font(font, 66)
    left, top, right, bottom = face.getbbox(name)
    lettering = Image.new("L", (right - left, bottom - top))
    ImageDraw.Draw(lettering).text((-left, -top), name, font=face, fill=255)
    lettering.thumbnail((int(w * 0.93), int(h * 0.66)), Image.Resampling.LANCZOS)
    sheet.paste(ink, (x + (w - lettering.width) // 2, y + (h - lettering.height) // 2), lettering)


# Repainted EV billboard, including perspective and highlights on the car body.
pen.rectangle((0, 0, 511, 255), fill="#e5e6df")
label((16, 27, 220, 56), "NEXON EV", "#e5e6df", "#263a4a")
label((23, 93, 167, 27), "BOOK A TEST DRIVE", "#e5e6df", "#586373")
label((23, 119, 164, 22), "TATA MOTORS", "#e5e6df", "#586373")
pen.ellipse((177, 173, 478, 217), fill="#adadab")
pen.polygon(
    [
        (189, 162),
        (213, 138),
        (270, 122),
        (320, 87),
        (402, 81),
        (450, 105),
        (477, 143),
        (468, 176),
        (445, 187),
        (268, 211),
        (206, 196),
    ],
    fill="#293845",
)
pen.polygon(
    [
        (189, 162),
        (225, 137),
        (274, 126),
        (317, 95),
        (400, 87),
        (447, 107),
        (466, 139),
        (453, 160),
        (258, 186),
        (209, 179),
    ],
    fill="#567b8d",
)
pen.polygon([(281, 126), (323, 97), (399, 92), (437, 111), (371, 123), (299, 138)], fill="#202e39")
pen.polygon([(332, 99), (362, 95), (380, 121), (300, 133)], fill="#557384")
pen.line([(217, 152), (283, 145), (378, 128), (452, 117)], fill="#a6b9bb", width=3)
pen.polygon([(204, 159), (247, 154), (242, 162), (197, 169)], fill="#c4d8da")
for x, y, radius in [(262, 184, 25), (438, 158, 22)]:
    pen.ellipse((x - radius, y - radius, x + radius, y + radius), fill="#293039")
    pen.ellipse((x - radius + 6, y - radius + 6, x + radius - 6, y + radius - 6), fill="#788791")
    for i in range(5):
        a = 6.283 * i / 5
        pen.line(
            (x, y, x + np.cos(a) * (radius - 6), y + np.sin(a) * (radius - 6)),
            fill="#b3c0c3",
            width=3,
        )

# Alternate surface tiles with understated grain, hand-painted reflection and grime.
for i, (r, g, b) in enumerate([(46, 99, 125), (111, 114, 111), (45, 102, 132), (144, 133, 111)]):
    y, x = np.mgrid[:256, :256]
    variation = rng.normal(0, 2, y.shape)
    if i in (0, 2):
        variation += (1 - y / 256) * 38 + np.clip((y - 175 - 11 * np.sin(x / 21)) / 22, 0, 1) * -17
    else:
        variation += 5 * np.sin(x / 14) + 2 * np.sin(y / 5) - 12 * y / 256
        if i == 1:
            variation += np.take([14, 5, 0, -14, -13, 0], y % 6)
    rgb = np.array([r, g, b], dtype=float) + variation[:, :, None]
    sheet.paste(Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)), (i * 256, 256))

# Tenant strips use name text only where a sign is readable in the survey.
label((0, 512, 512, 64), "HOTEL SWAGAT", "#222222", "#eee5c9")
label((512, 512, 256, 64), "Aashish Fancy", "#28252b", "#e9d7c7", "LiberationSerif-Italic.ttf")
label((768, 512, 256, 64), "Coca-Cola", "#913a3e", "#f5efe6", "LiberationSerif-Italic.ttf")
label((0, 576, 256, 64), "किड्स हाउस", "#a53e38", "#f9dcb0", "NotoSansDevanagari-Bold.ttf")
label(
    (256, 576, 512, 64), "बराल न्युज एण्ड बुक सेन्टर", "#2e5666", "#f0daa4", "NotoSansDevanagari-Bold.ttf"
)
for x, y, w, h, base, accent in [
    (768, 576, 256, 64, "#2d3230", "#c3ad5e"),
    (0, 640, 256, 64, "#e3dfd6", "#47787e"),
    (256, 640, 256, 64, "#1d7596", "#d2e4e1"),
    (512, 640, 256, 64, "#e4ddd0", "#8e483d"),
    (768, 640, 256, 64, "#377576", "#d0dece"),
    (0, 704, 256, 64, "#e2e0d3", "#427d91"),
    (256, 704, 256, 64, "#1c5269", "#bbcfcf"),
]:
    pen.rectangle((x, y, x + w - 1, y + h - 1), fill=base)
    pen.polygon([(x + 19, y + 43), (x + 33, y + 15), (x + 47, y + 43)], outline=accent, width=3)
    for n in range(3):
        k = y + 16 + 13 * n
        for start in range(x + 60, x + w - 30, 17):
            pen.rectangle((start, k, start + int(rng.integers(6, 14)), k + 2), fill=accent)

# Showroom contents and fruit stall stock, painted behind the geometry.
for sx in (0, 256, 512, 768):
    if sx < 512:
        pen.rectangle((sx, 768, sx + 255, 1023), fill="#393839")
        for sy in (824, 881, 940):
            for x in range(sx + 7, sx + 241, 14):
                top = sy - int(rng.integers(9, 43))
                pen.rectangle(
                    (x, top, x + int(rng.integers(6, 14)), sy),
                    fill=rng.choice(
                        ["#65717c", "#605249", "#917954", "#afaf99", "#9a756c", "#575961"]
                    ),
                )
            pen.rectangle((sx, sy, sx + 255, sy + 4), fill="#8c8173")
        pen.rectangle((sx + 18, 786, sx + 82, 790), fill="#d7cba9")
        pen.rectangle((sx + 180, 786, sx + 238, 790), fill="#d7cba9")
    else:
        pen.rectangle((sx, 768, sx + 255, 1023), fill="#465545")
        for y in range(800, 972, 34):
            pen.rectangle((sx + 3, y + 15, sx + 252, y + 28), fill="#73624b")
            for x in range(sx + 5, sx + 247, 11):
                pen.ellipse(
                    (x, y + int(rng.integers(0, 8)), x + 13, y + 14),
                    fill=rng.choice(["#c7952c", "#b88136", "#9b4233", "#92974d", "#b4a652"]),
                )

if __name__ == "__main__":
    sheet.save(Path(__file__).resolve().parents[2] / "client/src/kit/street-row.webp", quality=90)
