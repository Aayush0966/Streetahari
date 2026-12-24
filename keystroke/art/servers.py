"""One stretch of a data centre aisle, 2.4 m long, made to repeat. y runs down the aisle, z is up."""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F403
from kit import OUT

s = reset()
rnd = random.Random(21)
LEN, HALF, TALL, U = 2.4, 0.78, 2.16, 0.0445

frame = mat("frame", "#1d2427", 0.45, 0.5)
panel = mat("face", "#2b3438", 0.5, 0.4)
deep = mat("deep", "#0a0e10", 0.8)
steel = mat("steel", "#9aa7ab", 0.35, 0.9)
drive = mat("drive", "#3b474c", 0.4, 0.5)
tab = mat("tab", "#1f7f8c", 0.45)
gold = mat("gold", "#e0a02a", 0.5)
white = mat("white", "#d6dcdb", 0.6)
floor_m = mat("tile", "#8d999b", 0.25)
strip = mat("strip", "#eaf6ff", 0.4, glow=16)
all_, leds, bays = [], [], []


def A(o):
    (all_.extend if isinstance(o, list) else all_.append)(o)
    return o


def flat(name, size, at, m):
    return A(box(name, size, at, m, 0))


def unit(side, y, z, h):
    """One machine in a rack: `h` units high, its face at x = side * HALF."""
    X = lambda d: side * (HALF + d)
    zc = z + h * U / 2
    kind = rnd.random()
    if kind < 0.1:
        flat("blank", (0.02, 0.46, h * U - 0.003), (X(0.03), y, zc), panel)
        return
    flat("unit", (0.05, 0.445, h * U - 0.004), (X(0.045), y, zc), panel)
    for q in (-1, 1):  # ears
        flat("ear", (0.034, 0.02, h * U - 0.006), (X(0.026), y + q * 0.23, zc), steel)
    if h >= 2:
        n = 24 if rnd.random() < 0.5 else 12
        w = 0.41 / n
        m = tab if rnd.random() < 0.35 else drive
        for i in range(n):
            yy = y - 0.205 + (i + 0.5) * w
            flat("bay", (0.014, w * 0.84, h * U * 0.8), (X(0.016), yy, zc), m)
            flat("bayin", (0.004, w * 0.42, h * U * 0.46), (X(0.0085), yy, zc - h * U * 0.08), deep)
            leds.append([round(X(0.006), 4), round(yy, 4), round(zc + h * U * 0.31, 4), 0])
    elif kind < 0.32:  # a switch, with its leads
        for i in range(24):
            yy = y - 0.19 + i * 0.0145
            flat("port", (0.006, 0.0112, 0.0125), (X(0.02), yy, zc - 0.004), deep)
            if i % 2:
                leds.append([round(X(0.016), 4), round(yy, 4), round(zc + 0.0105, 4), 1])
            if rnd.random() < 0.42:
                m = rnd.choice((gold, gold, tab, white))
                yd = y + (0.262 if i > 11 else -0.262)
                dz = rnd.uniform(0.05, 0.16)
                p = [(X(0.02), yy, zc - 0.004), (X(-0.018), yy, zc - 0.008), (X(-0.024), yy + (yd - yy) * 0.4, zc - 0.03), (X(-0.004), yd, zc - dz), (X(0.02), yd, zc - dz - 0.12)]
                A(tube("lead", p, 0.0026, m, 3, 1))
    else:
        for i in range(8):
            yy = y - 0.2 + i * 0.034
            flat("bay", (0.012, 0.031, 0.031), (X(0.016), yy, zc), drive)
            leds.append([round(X(0.008), 4), round(yy + 0.011, 4), round(zc + 0.011, 4), 0])
        for i in range(9):
            flat("vent", (0.004, 0.009, 0.026), (X(0.0195), y + 0.085 + i * 0.0145, zc), deep)
        leds.append([round(X(0.016), 4), round(y + 0.216, 4), round(zc, 4), 2])


for side in (-1, 1):
    for r in range(4):
        y = 0.3 + r * 0.6
        X = lambda d: side * (HALF + d)
        for q in (-1, 1):
            A(box("post", (0.06, 0.05, TALL), (X(0.02), y + q * 0.272, TALL / 2 + 0.04), frame, 0.006, 1))
            flat("rail", (0.02, 0.016, TALL - 0.12), (X(0.045), y + q * 0.238, TALL / 2 + 0.04), steel)
        A(box("head", (0.07, 0.6, 0.1), (X(0.02), y, TALL + 0.02), frame, 0.006, 1))
        A(box("foot", (0.07, 0.6, 0.09), (X(0.02), y, 0.045), frame, 0.006, 1))
        flat("label", (0.004, 0.13, 0.045), (X(-0.017), y, TALL + 0.02), white)
        flat("back", (0.02, 0.6, TALL), (X(0.3), y, TALL / 2), deep)
        z = 0.12
        while z < TALL - 0.1:
            h = rnd.choice((1, 1, 1, 2, 2))
            if z + h * U > TALL - 0.06:
                h = 1
            unit(side, y, z, h)
            z += h * U
        bays.append([side, y])

for i in range(4):
    for j in (-1, 0, 1):
        flat("tile", (0.594, 0.594, 0.02), (j * 0.6, 0.3 + i * 0.6, -0.01), floor_m)
# above: a ceiling, two lines of light, and a tray for the fibre
flat("ceil", (2.4, LEN, 0.02), (0, LEN / 2, 2.86), white)
for x in (-0.42, 0.42):
    flat("housing", (0.1, LEN, 0.05), (x, LEN / 2, 2.8), white)
    flat("strip", (0.06, LEN, 0.012), (x, LEN / 2, 2.77), strip)
for q in (-1, 1):
    A(box("tray_side", (0.012, LEN, 0.07), (q * 0.15, LEN / 2, 2.44), gold, 0.002, 1))
for i in range(6):
    flat("rung", (0.3, 0.03, 0.01), (0, 0.2 + i * 0.4, 2.41), gold)
for i in range(2):
    for q in (-1, 1):
        A(tube("rod", [(q * 0.15, 0.6 + i * 1.2, 2.44), (q * 0.15, 0.6 + i * 1.2, 2.6), (q * 0.15, 0.6 + i * 1.2, 2.86)], 0.005, steel, 3, 1))
for i in range(9):
    x = -0.11 + i * 0.027
    m = [gold, white, tab][i % 3]
    A(tube("trunk", [(x, 0, 2.43 + (i % 3) * 0.012), (x + 0.004, LEN / 2, 2.432), (x, LEN, 2.43 + (i % 3) * 0.012)], 0.011, m, 4, 2))
for side in (-1, 1):
    flat("over", (0.02, LEN, 0.62), (side * (HALF + 0.03), LEN / 2, 2.54), panel)

bpy.context.view_layer.update()
print("POLYS", sum(len(o.data.polygons) for o in all_), "leds", len(leds))
json.dump(dict(length=LEN, half=HALF, tall=TALL, leds=leds, tray=2.47), open(os.path.join(OUT, "servers.json"), "w"))

sky(None, 0.02, "#8fb4d0")
light("AREA", (0, LEN / 2, 2.75), 34, "#e6f4ff", look=(0, LEN / 2, 0), size=0.9, size_y=LEN * 3, name="wash")
W = {"tile": 0.7, "ceil": 0.2, "back": 0.15, "deep": 0.2, "bayin": 0.5, "strip": 0.05, "housing": 0.2, "over": 0.4, "lead": 0.6, "trunk": 0.4}
quick = "quick" in sys.argv
if not quick:
    unwrap(all_, W, 0.0006)
one = fuse(all_, "servers")
for k in (-2, -1, 1, 2):  # neighbours, so that light and shadow carry on past the ends
    c = one.copy()
    c.location.y = k * LEN
    s.collection.objects.link(c)
if quick:
    shot(os.environ.get("ART_PREVIEW", "/tmp") + "/servers.png", (0.1, -2.2, 1.45), (-0.25, 2, 1.25), 52, size=(800, 450), samples=24)
    sys.exit()
bake([one], "servers-light", 2048, 64, 3.0)
export([one], "servers")
