"""The table where the message arrives. Metres; the table top is z = 0 and the window is towards +y."""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F403
from kit import HERE, OUT, SOURCES

GL = os.path.join(SOURCES, "gltf-sample-assets/Models")
glb = lambda n: f"{GL}/{n}/glTF-Binary/{n}.glb"
s = reset()
rnd = random.Random(4)
oak = mat("oak", rough=0.45, image=os.path.join(HERE, "oak.jpg"))
wal = mat("walnut", rough=0.42, image=os.path.join(HERE, "walnut.jpg"))
wall_m = mat("wall", "#c9b893", 0.92)
white = mat("paint", "#e9e8e2", 0.5)
black = mat("glass-black", "#050708", 0.08)
body = mat("phone-body", "#20353b", 0.32, 0.85)
brass = mat("brass", "#d9a441", 0.28, 1)
globe = mat("globe", "#fff0d8", 0.6)
paper = mat("paper", "#eae6da", 0.9)
petrol = mat("petrol", "#1f5663", 0.6)
linen = mat("linen", "#d9d4c4", 0.95)
all_ = []


def A(o):
    (all_.extend if isinstance(o, list) else all_.append)(o)
    return o


t = A(box("table", (1.7, 0.86, 0.036), (0, 0.1, -0.018), oak, 0.008))
project(t, 1.1)
WY = 0.62
X0, X1, Z0, Z1 = -0.62, 0.72, 0.04, 1.3
for n, sz, at in (
    ("wl", (1.4, 0.1, 3), (X0 - 0.7, WY + 0.05, 0.6)),
    ("wr", (1.4, 0.1, 3), (X1 + 0.7, WY + 0.05, 0.6)),
    ("wb", (X1 - X0, 0.1, 1), (0.05, WY + 0.05, Z0 - 0.5)),
    ("wt", (X1 - X0, 0.1, 0.6), (0.05, WY + 0.05, Z1 + 0.3)),
):
    A(box("wall_" + n, sz, at, wall_m, 0))
A(box("sill", (X1 - X0 + 0.14, 0.17, 0.028), (0.05, WY - 0.02, Z0 + 0.0), white, 0.006))
mid = (X0 + X1) / 2
for x, w in ((X0 + 0.031, 0.06), (X1 - 0.03, 0.06), (mid - 0.16, 0.045)):
    A(box("bar", (w, 0.05, Z1 - Z0), (x, WY + 0.05, (Z0 + Z1) / 2), white, 0.006))
A(box("bar", (X1 - X0 + 0.004, 0.057, 0.06), (mid, WY + 0.05, Z0 + 0.045), white, 0.006))
A(box("bar", (X1 - X0, 0.044, 0.035), (mid, WY + 0.05, Z0 + 0.62), white, 0.005))
# the phone, on a small walnut stand
TILT = 0.30
W, H, T = 0.0745, 0.158, 0.0085
rot = (math.pi / 2 - TILT, 0, 0)
R = Matrix.Rotation(rot[0], 4, "X")
C = Vector((0, 0, 0.094))
loops = []
for z, k in ((-T / 2, 0.0022), (-T / 2 + 0.0008, 0.0008), (-T / 2 + 0.0024, 0), (T / 2 - 0.0024, 0), (T / 2 - 0.0008, 0.0008), (T / 2, 0.0022)):
    loops.append((round_rect(W - 2 * k, H - 2 * k, 0.0125 - k, 8), z))
ph = A(loft("phone_body", loops, body))
gl = A(loft("phone_glass", [(round_rect(W - 0.0045, H - 0.0045, 0.0104, 8), T / 2 - 0.0002), (round_rect(W - 0.005, H - 0.005, 0.0102, 8), T / 2 + 0.0003)], black))
SW, SH = W - 0.0075, H - 0.0075
rr = round_rect(SW, SH, 0.009, 8)
sc = A(obj("phone_screen", [(p[0], p[1], T / 2 + 0.0005) for p in rr], [tuple(range(len(rr)))], mat("screen", "#0a0c0d", 0.2), [(p[0] / SW + 0.5, p[1] / SH + 0.5) for p in rr], False))
A(box("phone_key", (0.0012, 0.017, 0.0032), (W / 2 + 0.0003, 0.028, 0), body, 0.0005, 2))
A(box("phone_key", (0.0012, 0.028, 0.0032), (-W / 2 - 0.0003, 0.03, 0), body, 0.0005, 2))
phone = [o for o in all_ if o.name.startswith("phone")]
for o in phone:
    o.matrix_world = Matrix.Translation(C) @ R @ o.matrix_world
A(box("stand", (0.092, 0.075, 0.016), (0, 0.014, 0.008), wal, 0.004, uv=0.4))
A(box("stand_lip", (0.092, 0.007, 0.022), (0, -0.0235, 0.011), wal, 0.0025, uv=0.4))
b = A(box("stand_back", (0.05, 0.009, 0.105), (0, 0.032, 0.062), wal, 0.003, uv=0.4))
b.rotation_euler = (-TILT, 0, 0)
# a cup of tea, flowers, a book, a lamp
A(bring(glb("DiffuseTransmissionTeacup"), (0.235, 0.05, 0), 1.0, 0.6, faces=12000, name="cup"))
A(bring(glb("GlassVaseFlowers"), (-0.2, 0.3, 0), 1.0, 0.5, faces=16000, name="vase"))
for i, (m, w, d, h, a) in enumerate(((petrol, 0.15, 0.21, 0.022, 0.32), (paper, 0.13, 0.19, 0.016, 0.18))):
    z = 0 if i == 0 else 0.022
    k = A(box("book", (w, d, h), (-0.33, -0.05, z + h / 2), m, 0.0015, 2))
    k.rotation_euler.z = a
L = Vector((0.36, 0.33, 0))
q = lathe("lamp_base", [(0, 0), (0.05, 0), (0.05, 0.006), (0.047, 0.011), (0.012, 0.014), (0.0075, 0.02), (0.0075, 0.085), (0.02, 0.092), (0.022, 0.1), (0, 0.1)], brass, 40)
q.location = L
A(q)
g = []
for i in range(25):
    a = -math.pi / 2 + math.pi * i / 24
    g.append((0.068 * math.cos(a) + 1e-5, 0.068 * math.sin(a)))
q = lathe("lamp_globe", g, globe, 48, 80)
q.location = L + Vector((0, 0, 0.16))
A(q)
bpy.context.view_layer.update()
print("POLYS", sum(len(o.data.polygons) for o in all_))

only_day = [
    light("SUN", (3, 4.2, 3.0), 11, "#ffe2b8", look=(0, 0, 0), angle=0.012, name="sun"),
    light("AREA", (mid, WY + 0.3, 0.8), 46, "#dcebff", look=(mid, -1, 0.0), size=X1 - X0, size_y=Z1 - Z0, name="sky"),
    light("AREA", (-0.6, -1.7, 1.1), 14, "#fff0dc", look=(0, 0, 0), size=1.4, name="room"),
]
only_night = [
    light("POINT", L + Vector((0, 0, 0.16)), 4.2, "#ffbe78", size=0.066, name="globe light"),
    light("AREA", (mid, WY + 0.3, 0.7), 5, "#5f86e0", look=(mid, -1, 0.0), size=X1 - X0, size_y=Z1 - Z0, name="dusk"),
    light("AREA", C + R.to_3x3() @ Vector((0, 0, 0.012)), 0.12, "#cfe8ff", look=C + R.to_3x3() @ Vector((0, 0, 1)), size=SW, size_y=SH, name="screen"),
    light("AREA", (-0.7, -1.6, 1.0), 4, "#ffb878", look=(0, 0, 0), size=1.2, name="room night"),
]


def mode(day):
    for o in only_day:
        o.hide_render = not day
    for o in only_night:
        o.hide_render = day
    sky(None, 0.8 if day else 0.05, "#c4dcf6" if day else "#2a3e74")
    p = globe.node_tree.nodes["Principled BSDF"].inputs
    p["Emission Color"].default_value = (1, 0.72, 0.42, 1)
    p["Emission Strength"].default_value = 0 if day else 5


for o in all_:
    if o.name.startswith("lamp_globe"):
        o.visible_shadow = False
json.dump(dict(screen=[SW, SH], centre=list(C), tilt=TILT, thick=T / 2, window=[X0, X1, Z0, Z1], wall=WY, globe=list(L + Vector((0, 0, 0.16))), tops=[8, 5]), open(os.path.join(OUT, "phone.json"), "w"))
if "quick" in sys.argv:
    for n in ("day", "night"):
        mode(n == "day")
        shot(os.environ.get("ART_PREVIEW", "/tmp") + f"/phone_{n}.png", (0.06, -0.44, 0.17), (0.03, 0.05, 0.1), 38, size=(800, 450), samples=24)
    sys.exit()
unwrap(all_, {"wall": 0.12, "table": 0.8, "sill": 0.6, "bar": 0.5, "phone": 1.6, "stand": 1.6, "cup": 1.3, "vase": 0.8, "book": 1.0, "lamp_globe": 0.4}, 0.001)
one = fuse(all_)
for n in ("day", "night"):
    mode(n == "day")
    bake([one], f"phone-{n}", 1536, 64, 8 if n == "day" else 5)
bpy.data.objects.remove(one)
keep = [o for o in all_ if o.name in ("phone_screen", "lamp_globe")]
body_ = fuse([o for o in phone if o.name != "phone_screen"], "phone")
rest = fuse([o for o in all_ if o not in phone and o not in keep], "still")
export([rest, body_, *keep], "phone")
