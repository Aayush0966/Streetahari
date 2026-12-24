"""The room. The origin is the middle of the keyboard, on the desk top; y points at the wall."""
import json
import math
import os
import random
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F403
from kit import HERE, OUT, SOURCES, rgb

QUICK = "quick" in sys.argv
GL = os.path.join(SOURCES, "gltf-sample-assets/Models")
TX = os.path.join(SOURCES, "three.js/examples/textures")
glb = lambda n: f"{GL}/{n}/glTF-Binary/{n}.glb"
s = reset()
rnd = random.Random(7)

WALL_Y, BACK_Y, LEFT_X, RIGHT_X, FLOOR, CEIL = 0.66, -3.0, -2.35, 2.1, -0.74, 1.95
WIN = (-1.93, -0.5, 0.1, 1.66)  # x0, x1, z0, z1

plaster = mat("wall", "#93b3a5", 0.9)
white = mat("paint", "#e6e9e4", 0.55)
ceiling = mat("ceiling", "#eef0ec", 0.95)
floor_m = mat("floor", rough=0.5, image=f"{TX}/hardwood2_diffuse.jpg")
walnut = mat("walnut", rough=0.42, image=os.path.join(HERE, "walnut.jpg"))
oak = mat("oak", rough=0.55, image=os.path.join(HERE, "oak.jpg"))
steel = mat("aluminium", "#c3c9cb", 0.3, 1)
brass = mat("brass", "#d9a441", 0.28, 1)
dark = mat("graphite", "#23282b", 0.45, 0.6)
black = mat("glass-black", "#050708", 0.1)
rubber = mat("rubber", "#15191b", 0.8)
petrol = mat("petrol", "#1f5663", 0.55)
paper = mat("paper", "#eae6da", 0.9)

far, near = [], []


def F(o):
    (far.extend if isinstance(o, list) else far.append)(o)
    return o


def N(o):
    (near.extend if isinstance(o, list) else near.append)(o)
    return o


# ---------- shell ----------
def panel(name, a, b, c, d, material, uv=0, cuts=1):
    v = []
    f = []
    A, B, C, D = map(Vector, (a, b, c, d))
    for i in range(cuts + 1):
        for j in range(cuts + 1):
            u, w = i / cuts, j / cuts
            v.append(A.lerp(B, u).lerp(D.lerp(C, u), w))
    for i in range(cuts):
        for j in range(cuts):
            p = i * (cuts + 1) + j
            f.append((p, p + cuts + 1, p + cuts + 2, p + 1))
    o = obj(name, v, f, material, smooth=False)
    if uv:
        project(o, uv)
    return o


T = 0.2  # thickness of the outside wall
x0, x1, z0, z1 = WIN
F(panel("wall_f1", (LEFT_X, WALL_Y, FLOOR), (x0, WALL_Y, FLOOR), (x0, WALL_Y, CEIL), (LEFT_X, WALL_Y, CEIL), plaster))
F(panel("wall_f2", (x1, WALL_Y, FLOOR), (RIGHT_X, WALL_Y, FLOOR), (RIGHT_X, WALL_Y, CEIL), (x1, WALL_Y, CEIL), plaster))
F(panel("wall_f3", (x0, WALL_Y, FLOOR), (x1, WALL_Y, FLOOR), (x1, WALL_Y, z0), (x0, WALL_Y, z0), plaster))
F(panel("wall_f4", (x0, WALL_Y, z1), (x1, WALL_Y, z1), (x1, WALL_Y, CEIL), (x0, WALL_Y, CEIL), plaster))
F(panel("wall_l", (LEFT_X, BACK_Y, FLOOR), (LEFT_X, WALL_Y, FLOOR), (LEFT_X, WALL_Y, CEIL), (LEFT_X, BACK_Y, CEIL), plaster))
F(panel("wall_r", (RIGHT_X, WALL_Y, FLOOR), (RIGHT_X, BACK_Y, FLOOR), (RIGHT_X, BACK_Y, CEIL), (RIGHT_X, WALL_Y, CEIL), plaster))
F(panel("wall_b", (RIGHT_X, BACK_Y, FLOOR), (LEFT_X, BACK_Y, FLOOR), (LEFT_X, BACK_Y, CEIL), (RIGHT_X, BACK_Y, CEIL), plaster))
F(panel("floor", (LEFT_X, BACK_Y, FLOOR), (RIGHT_X, BACK_Y, FLOOR), (RIGHT_X, WALL_Y, FLOOR), (LEFT_X, WALL_Y, FLOOR), floor_m, 1.6))
F(panel("ceiling", (LEFT_X, WALL_Y, CEIL), (RIGHT_X, WALL_Y, CEIL), (RIGHT_X, BACK_Y, CEIL), (LEFT_X, BACK_Y, CEIL), ceiling))
# window: reveal, sill, frame, bars
F(box("reveal_l", (0.02, T, z1 - z0), (x0 - 0.01, WALL_Y + T / 2, (z0 + z1) / 2), white, 0))
F(box("reveal_r", (0.02, T, z1 - z0), (x1 + 0.01, WALL_Y + T / 2, (z0 + z1) / 2), white, 0))
F(box("reveal_t", (x1 - x0 + 0.04, T, 0.02), ((x0 + x1) / 2, WALL_Y + T / 2, z1 + 0.01), white, 0))
F(box("sill", (x1 - x0 + 0.14, T + 0.09, 0.03), ((x0 + x1) / 2, WALL_Y + T / 2 - 0.045, z0 - 0.015), white, 0.008))
mid = (x0 + x1) / 2
fy = WALL_Y + 0.13
for i, (cx, cz, w, h) in enumerate(
    [
        (x0 + 0.03, (z0 + z1) / 2, 0.06, z1 - z0),
        (x1 - 0.03, (z0 + z1) / 2, 0.06, z1 - z0),
        (mid, (z0 + z1) / 2, 0.09, z1 - z0),
        (mid, z0 + 0.03, x1 - x0, 0.06),
        (mid, z1 - 0.03, x1 - x0, 0.06),
        (mid, z1 - 0.44, x1 - x0, 0.045),
    ]
):
    F(box(f"frame_{i}", (w, 0.055, h), (cx, fy, cz), white, 0.006))
F(box("handle", (0.018, 0.045, 0.13), (mid + 0.025, fy - 0.045, 0.72), brass, 0.006))
# skirting and picture rail
for n, a, b in (
    ("f", (LEFT_X, WALL_Y), (RIGHT_X, WALL_Y)),
    ("b", (LEFT_X, BACK_Y), (RIGHT_X, BACK_Y)),
    ("l", (LEFT_X, BACK_Y), (LEFT_X, WALL_Y)),
    ("r", (RIGHT_X, BACK_Y), (RIGHT_X, WALL_Y)),
):
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    c = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    horizontal = n in "fb"
    F(box(f"skirt_{n}", (L, 0.03, 0.11) if horizontal else (0.03, L, 0.11), (*c, FLOOR + 0.055), white, 0.007))
    F(box(f"cove_{n}", (L, 0.07, 0.07) if horizontal else (0.07, L, 0.07), (*c, CEIL - 0.03), white, 0.02))
# radiator under the window
for i in range(15):
    F(box(f"rad_{i}", (0.052, 0.07, 0.5), (mid - 0.42 + i * 0.06, WALL_Y - 0.07, FLOOR + 0.36), white, 0.016))
# curtains: long folds either side
linen = mat("linen", "#d9ddd2", 0.95)


def curtain(name, cx, w, y=WALL_Y - 0.07, phase=0.0):
    nx, nz = 90, 14
    v, f = [], []
    top, bottom = z1 + 0.17, FLOOR + 0.03
    for j in range(nz + 1):
        k = j / nz
        spread = 0.86 + 0.14 * k
        for i in range(nx + 1):
            t = i / nx
            fold = math.sin(t * math.tau * 5.5 + phase) * (0.028 + 0.016 * k) + math.sin(t * 23 + phase * 3 + k) * 0.008
            v.append((cx + (t - 0.5) * w * spread, y + fold, top + (bottom - top) * k))
    for j in range(nz):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append((a, a + 1, a + nx + 2, a + nx + 1))
    return obj(name, v, f, linen)


F(curtain("curtain_l", x0 - 0.12, 0.36))
F(curtain("curtain_r", x1 + 0.06, 0.2, phase=2.0))
F(tube("curtain_rod", [(x0 - 0.36, WALL_Y - 0.075, z1 + 0.18), (mid, WALL_Y - 0.075, z1 + 0.18), (x1 + 0.2, WALL_Y - 0.075, z1 + 0.18)], 0.011, brass))
for q in (x0 - 0.37, x1 + 0.21):
    b = lathe("rod_end", [(0, -0.022), (0.016, -0.014), (0.022, 0), (0.016, 0.014), (0, 0.022)], brass, 20)
    b.location = (q, WALL_Y - 0.075, z1 + 0.18)
    F(b)

# ---------- desk ----------
top = box("desktop", (1.86, 0.84, 0.032), (0, 0.24 - 0.02, -0.016), walnut, 0.007, 4)
project(top, 1.3)
N(top)
for sx in (-0.86, 0.86):
    for y in (-0.13, 0.57):
        leg = lathe("leg", [(0.0, 0), (0.014, 0), (0.017, 0.01), (0.027, 0.69), (0.0, 0.69)], walnut, 24)
        leg.location = (sx, y, FLOOR)
        F(leg)
F(box("rail_f", (1.7, 0.022, 0.07), (0, -0.13, -0.07), walnut, 0.004))
F(box("rail_b", (1.7, 0.022, 0.07), (0, 0.57, -0.07), walnut, 0.004))

# ---------- keyboard ----------
P = 0.01905
PETROL, BONE, GOLD = "p", "b", "g"
ROWS = [
    [(c, 1) for c in "Backquote Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal".split()] + [("Backspace", 2)],
    [("Tab", 1.5)] + [(f"Key{c}", 1) for c in "QWERTYUIOP"] + [("BracketLeft", 1), ("BracketRight", 1), ("Backslash", 1.5)],
    [("CapsLock", 1.75)] + [(f"Key{c}", 1) for c in "ASDFGHJKL"] + [("Semicolon", 1), ("Quote", 1), ("Enter", 2.25)],
    [("ShiftLeft", 2.25)] + [(f"Key{c}", 1) for c in "ZXCVBNM"] + [("Comma", 1), ("Period", 1), ("Slash", 1), ("ShiftRight", 2.75)],
    [("ControlLeft", 1.25), ("AltLeft", 1.25), ("MetaLeft", 1.25), ("Space", 6.25), ("MetaRight", 1.25), ("AltRight", 1.25), ("ControlRight", 2.5)],
]
UNITS, BAY = 15, 1.9
KW, KH = (UNITS + BAY) * P, 5 * P
kb = bpy.data.objects.new("keyboard", None)
s.collection.objects.link(kb)
kb.location = (0, 0, 0.0165)
kb.rotation_euler = (0.075, 0, 0)
capm = mat("caps", "#dfe4e1", 0.6)
HEIGHT = [0.0112, 0.0100, 0.0090, 0.0090, 0.0092]
TIP = [0.0019, 0.0006, -0.0010, -0.0024, -0.0028]


def cap(code, u, r, cx, cy, cell):
    k = P / 0.8
    w, h = u * P - 0.9e-3, P - 0.9e-3
    convex = code == "Space"
    height = HEIGHT[r]

    def ring(inset, drop=0.0):
        pts = round_rect(w - inset * 2 * k, h - inset * 2 * k, max(0.03, 0.13 - inset * 0.25) * k, 5)
        out = []
        for x, y in pts:
            nx, ny = x / (w / 2 - 0.09 * k), y / (h / 2 - 0.09 * k)
            dish = -0.045 * k * ny * ny if convex else 0.036 * k * (nx**8 if u > 1.6 else nx * nx)
            out.append((x, y + 0.02 * k, height + TIP[r] * y / (0.5 * P) * 0.5 + dish - drop * k))
        return out

    loops = [
        [(x, y, -0.0005) for x, y in round_rect(w, h, 0.05 * k, 5)],
        [(x, y, 0.0012) for x, y in round_rect(w - 0.01 * k, h - 0.01 * k, 0.06 * k, 5)],
        ring(0.07, 0.055), ring(0.076, 0.026), ring(0.086, 0.01), ring(0.1, 0.003), ring(0.125), ring(0.2), ring(0.3),
    ]
    n = len(loops[0])
    v = [p for l in loops for p in l] + [(0, 0.02 * k, height)]
    f = []
    for l in range(len(loops) - 1):
        for i in range(n):
            a, b = l * n + i, l * n + (i + 1) % n
            f.append((a, b, b + n, a + n))
    last = (len(loops) - 1) * n
    f += [(last + i, last + (i + 1) % n, len(v) - 1) for i in range(n)]
    lerp = lambda a, b, t: a + (b - a) * min(0.97, max(0.03, t))
    uv = [(lerp(cell[0], cell[2], x / w + 0.5), lerp(cell[1], cell[3], (y - 0.02 * k) / h + 0.5)) for x, y, _ in v]
    o = obj(f"key_{code}", v, f, capm, uv)
    o.parent = kb
    o.location = (cx, cy, 0)
    return N(o)


keys = {}
for r, row in enumerate(ROWS):
    x = 0.0
    for code, u in row:
        cell = (x / (UNITS + 0.5), 1 - (r + 1) / 5, (x + u) / (UNITS + 0.5), 1 - r / 5)
        cx, cy = (x + u / 2 - UNITS / 2 - BAY / 2) * P, (2 - r) * P
        cap(code, u, r, cx, cy, cell)
        keys[code] = dict(at=[round(cx, 5), round(cy, 5)], cell=[x, r, u], top=HEIGHT[r])
        x += u


def in_kb(o, at=None):
    o.parent = kb
    if at:
        o.location = at
    return N(o)


m = 0.005
R = lambda d, r, z: (round_rect(KW + d * 2, KH + d * 2, r, 8), z)
shell = mat("case", "#b4c0bf", 0.32, 1)
in_kb(
    loft(
        "kb_case",
        [R(m - 0.003, 0.006, -0.0145), R(m, 0.0075, -0.0125), R(m + 0.0012, 0.008, -0.006), R(m + 0.0012, 0.008, 0.0022),
         R(m + 0.0006, 0.0078, 0.0034), R(m - 0.0006, 0.007, 0.0038), R(0.0012, 0.0026, 0.0038), R(0.0006, 0.002, 0.0032), R(0.0006, 0.002, -0.0024)],
        shell,
    )
)
kx = KW / 2 - BAY * P / 2 + 0.0012
in_kb(
    loft("kb_bay", [(round_rect(BAY * P - 0.003, KH - 0.001, 0.0024), z) for z in (-0.002, 0.0036)]
         + [(round_rect(BAY * P - 0.0045, KH - 0.0025, 0.002), 0.0044)], dark), (kx, 0, 0))
knurl = [0.0114 if i % 2 else 0.0119 for i in range(120)]
ringp = lambda q, z: ([(math.cos(i / 120 * math.tau) * v * q, math.sin(i / 120 * math.tau) * v * q) for i, v in enumerate(knurl)], z)
circ = lambda r, z: ([(math.cos(i / 120 * math.tau) * r, math.sin(i / 120 * math.tau) * r) for i in range(120)], z)
in_kb(loft("knob", [ringp(1, 0), ringp(1, 0.0088), circ(0.0109, 0.0097), circ(0.0099, 0.0101), circ(0.0095, 0.0097), circ(0.002, 0.0096)], brass, (False, True)),
      (kx, KH / 2 - 0.0165, 0.0044))
in_kb(box("knob_mark", (0.0012, 0.004, 0.0004), (0, 0, 0), dark, 0), (kx, KH / 2 - 0.0165, 0.0142))
lampm = mat("lamps", "#0c1416", 0.2)
for i in range(8):
    l = lathe(f"lamp_{i}", [(0.0014, 0), (0.0013, 0.0006), (0.0009, 0.0011), (0, 0.0013)], lampm, 14)
    in_kb(l, (kx - 0.0058 + (i // 4) * 0.0116, -0.0012 - (i % 4) * 0.0092, 0.0044))
for x in (-KW / 2 + 0.03, KW / 2 - 0.03):
    in_kb(box("kb_foot", (0.03, 0.01, 0.007), (0, 0, 0), rubber, 0.002), (x, KH / 2 - 0.006, -0.0165))

# ---------- monitor ----------
SW, SH, TILT = 0.598, 0.3365, 0.085
mon = bpy.data.objects.new("monitor", None)
s.collection.objects.link(mon)
MON = (0, 0.29, 0.128)
mon.location = MON  # the middle of the bottom edge of the glass
mon.rotation_euler = (math.pi / 2 - TILT, 0, 0)


def in_mon(o, at=(0, 0, 0)):
    o.parent = mon
    o.location = at
    return N(o)


slab = lambda w, h, r, z0, z1, b=0.0012: [(round_rect(w - 2 * b, h - 2 * b, r, 8), z0), (round_rect(w, h, r + b * 0.4, 8), z0 + b), (round_rect(w, h, r + b * 0.4, 8), z1 - b), (round_rect(w - 2 * b, h - 2 * b, r, 8), z1)]
in_mon(loft("mon_shell", slab(SW + 0.018, SH + 0.018, 0.011, -0.0185, -0.0012), steel), (0, SH / 2, 0))
in_mon(loft("mon_glass", slab(SW + 0.0145, SH + 0.0145, 0.0095, -0.002, -0.0002, 0.0004), black), (0, SH / 2, 0))
screen_m = mat("screen", "#dfe9ea", 0.3)
scr = obj("mon_screen", [(-SW / 2, 0, 0), (SW / 2, 0, 0), (SW / 2, SH, 0), (-SW / 2, SH, 0)], [(0, 1, 2, 3)], screen_m, [(0, 0), (1, 0), (1, 1), (0, 1)], False)
in_mon(scr, (0, 0, 0.0001))
in_mon(box("mon_hub", (0.11, 0.11, 0.02), (0, 0, 0), steel, 0.008), (0, 0.15, -0.026))
N(loft("stand_neck", [(round_rect(0.062, 0.014, 0.0068, 8), z) for z in (0.004, 0.3)], steel)).location = (0, 0.345, 0)
N(loft("stand_foot", slab(0.23, 0.19, 0.02, 0, 0.0065, 0.0012), steel)).location = (0, 0.315, 0)
N(loft("stand_foot2", [(round_rect(0.09, 0.03, 0.008, 6), 0.006), (round_rect(0.064, 0.016, 0.007, 6), 0.011)], steel)).location = (0, 0.345, 0)

# coiled cable, keyboard to monitor
cx = -0.1
pts = [(cx, KH / 2 + 0.006, 0.0125), (cx, KH / 2 + 0.018, 0.010)]
turns = 13
for i in range(turns * 10 + 1):
    a = i / 10 * math.tau
    pts.append((cx - 0.012 + i / (turns * 10) * 0.075, KH / 2 + 0.034 + math.cos(a) * 0.0062, 0.0082 + math.sin(a) * 0.0062))
pts += [(cx + 0.075, KH / 2 + 0.043, 0.004), (cx + 0.085, 0.2, 0.002), (-0.03, 0.3, 0.002), (-0.012, 0.345, 0.03), (-0.01, 0.352, 0.13), (0, 0.33, 0.2)]
cord = mat("cable", "#e0a02a", 0.55)
c = tube("cable", pts, 0.0018, cord, 4, 2)
N(c)

# ---------- on the desk ----------
mat_o = box("deskmat", (0.62, 0.27, 0.003), (0.06, 0.005, 0.0015), mat("felt", "#35504f", 0.97), 0.0012)
N(mat_o)
kb.location.z += 0.0028


# mouse
def mouse():
    n, rows = 36, 12
    v, f = [], []
    for j in range(rows + 1):
        t = j / rows
        z = math.sin(t * math.pi / 2)
        q = math.cos(t * math.pi / 2) ** 0.62
        for i in range(n):
            a = i / n * math.tau
            x, y = math.cos(a) * 0.031 * q, math.sin(a) * 0.056 * q
            v.append((x * (1 - 0.1 * math.sin(a)), y, 0.003 + 0.034 * z * (1 - 0.18 * y / 0.056)))
    for j in range(rows):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            f.append((a, b, b + n, a + n))
    return obj("mouse", v, f, mat("mouse", "#e6eae8", 0.35))


mo = N(mouse())
mo.location = (0.255, -0.005, 0.003)
mo.rotation_euler.z = -0.12
wh = lathe("mouse_wheel", [(0, -0.003), (0.008, -0.003), (0.0085, 0), (0.008, 0.003), (0, 0.003)], dark, 24)
wh.rotation_euler = (0, math.pi / 2, -0.12)
wh.location = (0.2598, 0.03, 0.031)
N(wh)

N(bring(glb("DiffuseTransmissionTeacup"), (-0.33, 0.02, 0.0005), 1.0, 0.9, faces=5000, name="cup"))
tea = lathe("tea", [(0.0415, 0.0), (0, 0.0002)], mat("tea", "#5a2509", 0.08), 40)
tea.location = (-0.33, 0.02, 0.054)
N(tea)
N(bring(glb("GlassVaseFlowers"), (-0.6, 0.36, 0.0005), 1.0, 0.4, faces=9000, name="vase", drop=("GlassAlpha", "Flowers1")))
N(bring(glb("DiffuseTransmissionPlant"), (0.66, 0.40, 0.0005), 0.46, 2.2, faces=16000, name="plant", drop=("firefly",)))


def book(name, at, w, d, h, colour, rot=0.0, upright=False, fn=N):
    cover = mat("cover_" + colour[1:], colour, 0.7)
    t = 0.0022
    parts = [
        box(name + "_a", (w, d, t), (0, 0, t / 2), cover, 0.0008),
        box(name + "_b", (w, d, t), (0, 0, h - t / 2), cover, 0.0008),
        box(name + "_s", (t, d, h), (-w / 2 + t / 2, 0, h / 2), cover, 0.001),
        box(name + "_p", (w - 0.006, d - 0.008, h - 2 * t), (0.001, 0, h / 2), paper, 0),
    ]
    e = bpy.data.objects.new(name, None)
    s.collection.objects.link(e)
    e.location = at
    e.rotation_euler = (0, 0, rot)
    if upright:
        e.rotation_euler = (math.pi / 2, 0, math.pi / 2 + rot)
    for p in parts:
        p.parent = e
        fn(p)
    return e


book("note1", (0.45, 0.02, 0.0), 0.15, 0.21, 0.016, "#234e59", 0.16)
book("note2", (0.452, 0.026, 0.016), 0.13, 0.185, 0.012, "#dfa62f", 0.05)
pencil = lathe("pencil", [(0, 0), (0.0036, 0), (0.0036, 0.15), (0.0009, 0.166), (0, 0.168)], mat("pencil", "#2d7a72", 0.4), 6, 20)
pencil.rotation_euler = (math.pi / 2, 0, 0.7)
pencil.location = (0.49, -0.04, 0.0316)
N(pencil)

# desk lamp: base, two arms, joints, shade
LAMP = Vector((-0.74, 0.12, 0))
enamel = mat("enamel", "#e3a12c", 0.35)
b = lathe("lamp_base", [(0, 0), (0.082, 0), (0.085, 0.004), (0.083, 0.014), (0.02, 0.022), (0.011, 0.03), (0.011, 0.05), (0, 0.05)], enamel, 64)
b.location = LAMP
N(b)
E1 = LAMP + Vector((-0.075, 0.13, 0.33))
E2 = LAMP + Vector((0.17, 0.09, 0.53))
for a, c_ in ((LAMP + Vector((0, 0, 0.045)), E1), (E1, E2)):
    for off in (-0.007, 0.007):
        q = Vector((0, off, 0))
        N(tube("lamp_arm", [a + q, a.lerp(c_, 0.33) + q, a.lerp(c_, 0.66) + q, c_ + q], 0.0032, brass, 2, 3))
for q in (LAMP + Vector((0, 0, 0.045)), E1, E2):
    j = lathe("lamp_joint", [(0, -0.013), (0.011, -0.013), (0.0125, -0.011), (0.0125, 0.011), (0.011, 0.013), (0, 0.013)], dark, 28)
    j.rotation_euler = (math.pi / 2, 0, 0)
    j.location = q
    N(j)
prof = [(0.012, 0.075), (0.018, 0.07), (0.022, 0.045), (0.04, 0.03), (0.066, 0.0), (0.0665, -0.018), (0.0655, -0.018), (0.064, 0.0), (0.038, 0.028), (0.02, 0.043), (0.0, 0.044)]
sh = lathe("lamp_shade", prof, enamel, 64)
SHADE = E2 + Vector((0.03, -0.012, -0.045))
sh.location = SHADE
sh.rotation_euler = (0.22, -0.42, 0)
N(sh)
bulb = lathe("lamp_bulb", [(0, -0.012), (0.014, -0.008), (0.02, 0.006), (0.014, 0.022), (0.009, 0.034), (0, 0.036)], mat("bulb", "#fff2dc", 0.3), 28)
bulb.location = SHADE
bulb.rotation_euler = sh.rotation_euler
N(bulb)

# ---------- shelf wall ----------
TOPS = dict(day=10.0, night=4.0)
ENV = dict(day=12.0, night=12.0)
SX0, SX1, SZ = 0.47, 1.95, 0.5
for i, z in enumerate((SZ, SZ + 0.42)):
    p = box(f"shelf_{i}", (SX1 - SX0, 0.21, 0.024), ((SX0 + SX1) / 2, WALL_Y - 0.105, z), oak, 0.004)
    project(p, 1.0)
    N(p)
    for q in (SX0 + 0.16, SX1 - 0.16):
        N(box("bracket", (0.02, 0.19, 0.006), (q, WALL_Y - 0.095, z - 0.0155), brass, 0.002))
        N(box("bracket_v", (0.02, 0.006, 0.12), (q, WALL_Y - 0.004, z - 0.07), brass, 0.002))
top1 = SZ + 0.012
# the router: a low rounded box with three aerials and a row of lamps
RT = (0.78, WALL_Y - 0.115, top1)
rtm = mat("router", "#20292c", 0.4)
q = loft("router", [(round_rect(0.2, 0.125, 0.02, 8), 0.003), (round_rect(0.212, 0.137, 0.026, 8), 0.007), (round_rect(0.212, 0.137, 0.026, 8), 0.026), (round_rect(0.2, 0.125, 0.022, 8), 0.0325), (round_rect(0.186, 0.111, 0.018, 8), 0.034)], rtm)
q.location = RT
N(q)
for i, dx in enumerate((-0.085, 0, 0.085)):
    h = lathe("aerial", [(0, 0), (0.0062, 0), (0.0062, 0.02), (0.0052, 0.026), (0.0046, 0.165), (0.0030, 0.17), (0, 0.171)], rtm, 18)
    h.location = (RT[0] + dx, RT[1] + 0.066, RT[2] + 0.018)
    h.rotation_euler = (0.06, (-0.24, 0, 0.24)[i], 0)
    N(h)
for i in range(5):
    N(box(f"router_led_{i}", (0.007, 0.0022, 0.0028), (RT[0] - 0.036 + i * 0.018, RT[1] - 0.0686, RT[2] + 0.0165), mat("led", "#0b1a18", 0.3), 0.0006))
for i in range(9):
    N(box("router_vent", (0.09, 0.0022, 0.0008), (RT[0], RT[1] - 0.036 + i * 0.008, RT[2] + 0.0341), rubber, 0))
N(tube("router_cable", [(RT[0] + 0.05, RT[1] + 0.066, RT[2] + 0.016), (RT[0] + 0.05, RT[1] + 0.105, RT[2] + 0.014), (RT[0] + 0.05, WALL_Y - 0.008, RT[2] - 0.05), (RT[0] + 0.055, WALL_Y - 0.008, 0.3), (RT[0] + 0.05, WALL_Y - 0.008, 0.02), (RT[0] + 0.05, WALL_Y - 0.008, -0.45)], 0.003, mat("fibre", "#e9ecea", 0.5), 8))
F(box("socket", (0.09, 0.012, 0.09), (RT[0] + 0.05, WALL_Y - 0.006, -0.47), white, 0.006))

N(bring(glb("BoomBox"), (1.42, WALL_Y - 0.115, top1), 9.4, 0.0, faces=6100, name="radio"))
colours = ["#234e59", "#dfa62f", "#e6e2d4", "#3f7d74", "#16323a", "#8fb4a6", "#c9882a", "#2b3f6b", "#d8dedb"]


def shelf_books(x, z, count, lean=False, fn=N):
    for i in range(count):
        th = rnd.uniform(0.016, 0.04)
        h = rnd.uniform(0.165, 0.245)
        d = rnd.uniform(0.12, 0.165)
        e = book(f"bk{x:.2f}_{z:.2f}_{i}", (x + th if False else x, WALL_Y - 0.02 - d / 2, z + h / 2), d, h, th, colours[(i * 5 + int(x * 10)) % len(colours)], fn=fn)
        e.rotation_euler = (math.pi / 2, 0, -math.pi / 2)
        e.location = (x + th, WALL_Y - 0.015 - d / 2, z + h / 2)
        x += th + 0.0012
    return x


shelf_books(1.0, top1, 7)
top2 = SZ + 0.42 + 0.012
shelf_books(0.56, top2, 12)
N(bring(glb("AntiqueCamera"), (1.12, WALL_Y - 0.11, top2), 0.062, math.pi * 0.86, keep=("camera",), faces=9000, name="camera"))
N(bring(glb("ToyCar"), (1.42, WALL_Y - 0.11, top2), 2.1, 2.5, keep=("ToyCar", "Glass"), faces=14000, name="car"))
shelf_books(1.62, top2, 8)

# ---------- the rest of the room ----------
F(bring(glb("SheenChair"), (0.55, BACK_Y + 0.52, FLOOR), 1.75, math.pi, faces=14000, name="bench", drop=("label",)))
F(bring(glb("DiffuseTransmissionPlant"), (-1.95, -0.35, FLOOR), 1.15, 0.7, faces=16000, name="bigplant", drop=("firefly",)))
rug = lathe("rug", [(0, 0.012), (1.02, 0.012), (1.05, 0.006), (1.05, 0)], mat("rug", "#c9d2c8", 1.0), 72)
rug.location = (0.3, -1.45, FLOOR)
F(rug)
for i, r_ in enumerate((0.42, 0.72, 0.93)):
    q = lathe(f"rug_ring_{i}", [(r_ - 0.035, 0.0128), (r_ + 0.035, 0.0128)], petrol, 72)
    q.location = rug.location
    F(q)
# sideboard on the right wall
SB = (RIGHT_X - 0.22, -1.55)
F(project(box("side_top", (0.42, 1.5, 0.6), (SB[0], SB[1], FLOOR + 0.44), walnut, 0.006), 1.0))
for i in range(3):
    F(project(box(f"side_door_{i}", (0.02, 0.47, 0.52), (SB[0] - 0.215, SB[1] - 0.49 + i * 0.49, FLOOR + 0.44), oak, 0.004), 1.0))
    F(box("side_pull", (0.014, 0.09, 0.01), (SB[0] - 0.231, SB[1] - 0.49 + i * 0.49, FLOOR + 0.63), brass, 0.003))
for y in (-0.66, 0.66):
    for x in (-0.15, 0.15):
        g = lathe("side_leg", [(0, 0), (0.011, 0), (0.019, 0.15), (0, 0.15)], brass, 16)
        g.location = (SB[0] + x, SB[1] + y, FLOOR)
        F(g)
g = lathe("vase_big", [(0, 0), (0.055, 0), (0.085, 0.05), (0.095, 0.12), (0.07, 0.2), (0.034, 0.25), (0.03, 0.29), (0.04, 0.31), (0.034, 0.31), (0.024, 0.28), (0.0, 0.2)], mat("glaze", "#2f7a78", 0.2), 48)
g.location = (SB[0], SB[1] - 0.45, FLOOR + 0.74)
F(g)
# framed prints: runway of shapes drawn later on a canvas
frame_m = mat("frame", "#c58a3a", 0.5)
print_m = mat("print", "#eef0e6", 0.8)


def picture(name, c, w, h, face):
    """face: 'l' hangs on the left wall, 'r' right, 'b' back."""
    ry = {"l": math.pi / 2, "r": -math.pi / 2, "b": 0}[face]
    e = bpy.data.objects.new(name, None)
    s.collection.objects.link(e)
    e.location = c
    e.rotation_euler = (math.pi / 2, 0, {"l": math.pi / 2, "r": -math.pi / 2, "b": math.pi}[face])
    parts = [
        box(name + "_f1", (w + 0.05, 0.025, 0.03), (0, h / 2 + 0.0125, 0.015), frame_m, 0.004),
        box(name + "_f2", (w + 0.05, 0.025, 0.03), (0, -h / 2 - 0.0125, 0.015), frame_m, 0.004),
        box(name + "_f3", (0.025, h, 0.03), (w / 2 + 0.0125, 0, 0.015), frame_m, 0.004),
        box(name + "_f4", (0.025, h, 0.03), (-w / 2 - 0.0125, 0, 0.015), frame_m, 0.004),
        obj(name + "_print", [(-w / 2, -h / 2, 0.012), (w / 2, -h / 2, 0.012), (w / 2, h / 2, 0.012), (-w / 2, h / 2, 0.012)], [(0, 1, 2, 3)], print_m, [(0, 0), (1, 0), (1, 1), (0, 1)], False),
    ]
    for p in parts:
        p.parent = e
        F(p)


picture("pic1", (LEFT_X, -1.05, 0.72), 0.62, 0.86, "l")
picture("pic2", (RIGHT_X, -1.75, 0.86), 0.5, 0.7, "r")
picture("pic3", (RIGHT_X, -1.12, 0.78), 0.36, 0.5, "r")
picture("pic4", (-0.95, BACK_Y, 0.62), 0.95, 0.66, "b")
# door in the back wall
DX = -1.55
picture_z = 0
F(box("door", (0.84, 0.04, 2.05), (1.52, BACK_Y + 0.02, FLOOR + 1.025), white, 0.004))
for z, h in ((0.62, 0.8), (1.52, 0.72)):
    F(box("door_panel", (0.58, 0.012, h), (1.52, BACK_Y + 0.044, FLOOR + z), white, 0.005))
for n, sz, c_ in (("a", (0.09, 0.05, 2.13), (1.055, 0, 1.065)), ("b", (0.09, 0.05, 2.13), (1.985, 0, 1.065)), ("c", (1.024, 0.058, 0.09), (1.52, 0, 2.1))):
    F(box("door_case_" + n, sz, (c_[0], BACK_Y + 0.025, FLOOR + c_[2]), white, 0.008))
h = lathe("door_knob", [(0, 0), (0.011, 0), (0.011, 0.03), (0.024, 0.04), (0.029, 0.055), (0.022, 0.07), (0, 0.074)], brass, 28)
h.rotation_euler = (-math.pi / 2, 0, 0)
h.location = (1.17, BACK_Y + 0.04, FLOOR + 1.0)
F(h)
# paper lantern
lan = []
for i in range(41):
    a = -math.pi / 2 + math.pi * i / 40
    lan.append((max(0.05, 0.23 * math.cos(a)) + (0.003 if i % 2 else 0), 0.2 * math.sin(a)))
q = lathe("lantern", lan, mat("lantern", "#f3efe2", 0.95), 56, 80)
q.location = (0.1, -1.3, CEIL - 0.42)
F(q)
F(tube("lantern_cord", [(0.1, -1.3, CEIL - 0.23), (0.1, -1.3, CEIL - 0.12), (0.1, -1.3, CEIL)], 0.003, rubber))
# copper lamp on the wall above the shelf
N(bring(glb("AnisotropyBarnLamp"), (0.42, WALL_Y - 0.115, 1.22), 1.0, math.pi, faces=9000, name="barn"))

for o in near + far:
    for m_ in o.data.materials:
        if m_.name.startswith("SheenChair_fabric") or "fabric" in m_.name.lower():
            m_.name = "bench_fabric"
            p_ = m_.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
            for l_ in list(p_.links):
                m_.node_tree.links.remove(l_)
            p_.default_value = (*rgb("#2f7f80"), 1)

bpy.context.view_layer.update()
print("POLYS near", sum(len(o.data.polygons) for o in near), "far", sum(len(o.data.polygons) for o in far))

# ---------- light ----------
SUN_DIR = Vector((-1.0, 0.52, 0.70)).normalized()
only_day, only_night = [], []
only_day.append(light("SUN", SUN_DIR * 5, 26.0, "#ffdcae", look=(0, 0, 0), angle=0.012, name="sun"))
port = light("AREA", (mid, WALL_Y + 0.16, (z0 + z1) / 2), 1, look=(mid, WALL_Y - 1, (z0 + z1) / 2), size=x1 - x0, size_y=z1 - z0, name="portal")
port.data.cycles.is_portal = True
only_day.append(light("AREA", (mid, WALL_Y + 0.3, (z0 + z1) / 2 + 0.1), 190, "#d6e8ff", look=(mid + 0.1, -1.4, -0.1), size=x1 - x0, size_y=z1 - z0, name="skylight"))
bd = (sh.rotation_euler.to_matrix() @ Vector((0, 0, -1)))
only_night.append(light("SPOT", SHADE + bd * 0.012, 30, "#ffc27a", look=SHADE + bd, size=0.018, spot=2.35, name="desk lamp"))
only_night.append(light("POINT", (0.42, WALL_Y - 0.17, 1.19), 5, "#ffb469", size=0.02, name="barn"))
only_night.append(light("AREA", (0, MON[1] - 0.03, MON[2] + SH / 2), 2.6, "#cfeaff", look=(0, -1, 0.2), size=SW, size_y=SH, name="monitor glow"))
only_night.append(light("AREA", (mid, WALL_Y + 0.3, (z0 + z1) / 2), 14, "#4a78d8", look=(mid + 0.3, -1.4, -0.3), size=x1 - x0, size_y=z1 - z0, name="dusk"))

# warm strips under the shelves, and the hall light left on behind you
for i, z in enumerate((top1 - 0.026, top2 - 0.026)):
    only_night.append(light("AREA", ((SX0 + SX1) / 2, WALL_Y - 0.19, z), 5.5, "#ffb873", look=((SX0 + SX1) / 2, WALL_Y - 0.10, z - 0.3), size=SX1 - SX0 - 0.1, size_y=0.008, name="strip"))
only_night.append(light("AREA", (-0.6, BACK_Y + 0.3, 1.5), 9, "#ffc088", look=(0.1, 0.4, 0.0), size=1.6, size_y=1.0, name="hall night"))

# daylight from the glazed hall behind you, so that the far side of things is never black
only_day.append(light("AREA", (-0.6, BACK_Y + 0.3, 1.2), 42, "#fff1dc", look=(0.2, 0.6, 0.2), size=2.2, size_y=1.4, name="hall"))


def mode(day):
    for o in only_day:
        o.hide_render = not day
    for o in only_night:
        o.hide_render = day
    sky(None, 0.9 if day else 0.05, "#bfd9f5" if day else "#1b2c52")
    glow = MATS["bulb"].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
    MATS["bulb"].node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (1, 0.75, 0.45, 1)
    glow.default_value = 0 if day else 25
    paper_ = MATS["lantern"].node_tree.nodes["Principled BSDF"].inputs
    paper_["Emission Color"].default_value = (1, 0.72, 0.42, 1)
    paper_["Emission Strength"].default_value = 0 if day else 9


# ---------- camera data for the page ----------
json.dump(
    dict(
        pitch=P, keys=keys, keyboard=dict(at=list(kb.location), tilt=kb.rotation_euler.x, w=KW, h=KH, columns=UNITS + 0.5),
        monitor=dict(at=MON, tilt=TILT, w=SW, h=SH), router=list(RT), window=list(WIN), wall=WALL_Y, floor=FLOOR, ceil=CEIL,
        shade=list(SHADE), sun=list(SUN_DIR), tops=[TOPS["day"], TOPS["night"]], env=[ENV["day"], ENV["night"]], left=LEFT_X, right=RIGHT_X, back=BACK_Y,
    ),
    open(os.path.join(OUT, "room.json"), "w"),
)

SCR = os.environ.get("ART_PREVIEW", "/tmp")
views = {
    "hero": ((0, -0.64, 0.43), (0.03, 0.3, 0.215), 48),
    "right": ((0.0, -0.75, 0.55), (1.15, 0.6, 0.66), 50),
    "back": ((-0.6, 0.2, 0.75), (0.4, -3, 0.0), 62),
    "left": ((0.7, -0.9, 0.5), (-1.4, 0.4, 0.5), 60),
}
if QUICK:
    pick = [a for a in sys.argv if a in views] or list(views)
    for n in ("day", "night") if "night" in sys.argv else ("day",):
        mode(n == "day")
        for k in pick:
            shot(f"{SCR}/room_{n}_{k}.png", *views[k], size=(800, 450), samples=24, exposure=0.0)
    sys.exit()

W_NEAR = {"key_": 2.3, "kb_": 1.6, "knob": 2, "desktop": 1.0, "deskmat": 1.2, "plant": 0.7, "bk": 0.55, "bracket": 0.4, "mon_screen": 0.1, "mon_": 0.6, "shelf": 0.8, "cable": 0.8}
W_FAR = {"wall": 1, "floor": 1.3, "ceiling": 0.5, "bigplant": 0.7, "bench": 1.2, "rad": 0.6, "curtain": 0.6, "skirt": 0.5, "cove": 0.35, "lantern": 0.6}
unwrap(near, W_NEAR)
unwrap(far, W_FAR)
near_one, far_one = fuse(near), fuse(far)
SIZE, SPP = (1024, 48) if "draft" in sys.argv else (2048, 72)
for n in ("day", "night") if "nobake" not in sys.argv else ():
    mode(n == "day")
    top_ = TOPS[n]
    bake([near_one], f"room-near-{n}", SIZE, SPP, top_)
    bake([far_one], f"room-far-{n}", SIZE, SPP, top_)
    if "draft" not in sys.argv:
        pano(f"room-env-{n}", (0, -0.35, 0.35), ENV[n], 260)
for o in (near_one, far_one):
    bpy.data.objects.remove(o)

def heal(maps):
    """Where two window bars cross they share a surface, so each bakes black in the other's shadow.
    Fill those patches from the lit wood around them."""
    frames = [o for o in far if o.name.startswith("frame_")]
    rect = {}
    for o in frames:
        c = [o.matrix_world @ v.co for v in o.data.vertices]
        rect[o.name] = (min(v.x for v in c), max(v.x for v in c), min(v.z for v in c), max(v.z for v in c))
    pictures = [np.asarray(Image.open(m).convert("RGB")).astype(float) for m in maps]
    H, W = pictures[0].shape[:2]
    filled = 0
    for o in frames:
        uv = o.data.uv_layers["light"].data
        for face in o.data.polygons:
            if abs(face.normal.y) < 0.9 or face.area < 0.01:
                continue
            at = np.array([[(o.matrix_world @ o.data.vertices[o.data.loops[i].vertex_index].co)[k] for k in (0, 2)] + [1] for i in face.loop_indices])
            to = np.array([[uv[i].uv[0] * W, (1 - uv[i].uv[1]) * H] for i in face.loop_indices])
            fit = np.linalg.lstsq(at, to, rcond=None)[0]
            lo, hi = np.floor(to.min(0)).astype(int) - 2, np.ceil(to.max(0)).astype(int) + 3
            gx, gy = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1]))
            back = np.linalg.inv(np.column_stack([fit, [0, 0, 1]]))
            xz = np.stack([gx + 0.5, gy + 0.5, np.ones_like(gx)], -1) @ back
            hole = np.zeros(gx.shape, bool)
            for other in frames:
                a, b, c, d = rect[other.name]
                if other is not o:
                    e = 0.006
                    hole |= (xz[..., 0] > a - e) & (xz[..., 0] < b + e) & (xz[..., 1] > c - e) & (xz[..., 1] < d + e)
            a, b, c, d = rect[o.name]
            inside = (xz[..., 0] > a + 0.004) & (xz[..., 0] < b - 0.004) & (xz[..., 1] > c + 0.004) & (xz[..., 1] < d - 0.004)
            near_bar = (xz[..., 0] > a - 0.004) & (xz[..., 0] < b + 0.004) & (xz[..., 1] > c - 0.004) & (xz[..., 1] < d + 0.004)
            for pic in pictures:
                part = pic[lo[1] : hi[1], lo[0] : hi[0]]
                known = inside & ~hole
                val = np.where(known[..., None], part, 0.0)
                have = known.astype(float)
                fixed = known.copy()
                while not (have > 0).all():  # grow outwards from the good texels
                    n = sum(np.roll(have, s, ax) for s, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)))
                    t = sum(np.roll(val * have[..., None], s, ax) for s, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1)))
                    new = (have == 0) & (n > 0)
                    val[new] = t[new] / n[new][:, None]
                    have[new] = 1
                for _ in range(300):  # then smooth what was filled
                    avg = sum(np.roll(val, s, ax) for s, ax in ((1, 0), (-1, 0), (1, 1), (-1, 1))) / 4
                    val = np.where(fixed[..., None], val, avg)
                patch = hole & near_bar
                part[patch] = val[patch]
            filled += int(hole.sum())
    for m, pic in zip(maps, pictures):
        Image.fromarray(pic.round().clip(0, 255).astype("uint8")).save(m, quality=92, method=6)
    print("HEALED", filled, "texels")


heal([os.path.join(OUT, f"room-far-{n}.webp") for n in ("day", "night")])
if "heal" in sys.argv:
    sys.exit()

# the curtains are one sheet of cloth: light the side that faces the room, on a picture of their own
cloth = [o for o in far if o.name.startswith(("curtain_l", "curtain_r")) and "rod" not in o.name]
for o in near + far:
    o.hide_render = False
for o in cloth:
    o.data.flip_normals()
    o.data.uv_layers.remove(o.data.uv_layers["light"])
unwrap(cloth, {}, 0.004)
if "geometry" not in sys.argv:
    sheet = fuse(cloth)
    for n in ("day", "night"):
        mode(n == "day")
        bake([sheet], f"room-cloth-{n}", 1024, 96, TOPS[n])
    bpy.data.objects.remove(sheet)

# everything that never moves becomes two objects; what moves keeps its name
MOVES = re.compile(r"key_|knob|lamp_\d|router_led_|mon_screen|lamp_shade|lamp_bulb|pic\d_print")
out = []
for group, label in ((near, "near"), (far, "far")):
    still = [o for o in group if not MOVES.match(o.name)]
    for o in group:
        o["set"] = label
        if o not in still:
            out.append(o)
    one = fuse(still, "still_" + label)
    one["set"] = label
    out.append(one)
for o in (kb, mon):
    out.append(o)
export(out, "room")
