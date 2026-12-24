"""The street outside, at blue hour. y runs down the road; the cabinet stands at the origin."""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: F403
from kit import OUT, SOURCES

GL = os.path.join(SOURCES, "gltf-sample-assets/Models")
TX = os.path.join(SOURCES, "three.js/examples/textures")
SCR = os.environ.get("ART_PREVIEW", "/tmp")
s = reset()
rnd = random.Random(11)

asphalt = mat("asphalt", "#4a4d50", 0.55)
paving = mat("paving", "#8d8f8a", 0.85)
kerb = mat("kerb", "#a9aaa3", 0.8)
line = mat("line", "#e8e6da", 0.7)
trim = mat("trim", "#e9e7dd", 0.6)
slate = mat("slate", "#3d4850", 0.7)
tile = mat("tile", "#7a5140", 0.8)
glass = mat("pane", "#18242b", 0.08)
lit = mat("pane-lit", "#ffcf8f", 0.4, glow=2.6)
lit2 = mat("pane-lit2", "#ffe6bd", 0.4, glow=1.8)
iron = mat("iron", "#1c2326", 0.5, 0.5)
cabm = mat("cabinet", "#3c6b5c", 0.45)
bark = mat("bark", "#4b3b2e", 0.95)
leaf = mat("leaf", "#5f7f3e", 0.8)
hedge = mat("hedge", "#48683a", 0.95)
concrete = mat("concrete", "#b3b4ae", 0.85)
lampglow = mat("lampglow", "#ffd9a0", 0.4, glow=18)
BRICK = f"{TX}/brick_diffuse.jpg"
walls = [
    mat("w-cream", "#ddd3ba", 0.9),
    mat("w-sage", "#8fae9c", 0.9),
    mat("w-petrol", "#2f6069", 0.9),
    mat("w-white", "#e4e4dc", 0.9),
    mat("w-gold", "#d2a04a", 0.9),
    mat("w-sky", "#8fb0c0", 0.9),
    mat("brick", rough=0.9, image=BRICK),
]
doors = [mat("d1", "#1f5663", 0.4), mat("d2", "#d99a2b", 0.4), mat("d3", "#26303f", 0.4), mat("d4", "#e8e6da", 0.4)]
town, extra = [], []


def A(o):
    (town.extend if isinstance(o, list) else town.append)(o)
    return o


def quad(name, x0, y0, x1, y1, z, material, nx=1, ny=1, bump=0.0):
    v = [(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny, z + (rnd.random() * bump)) for j in range(ny + 1) for i in range(nx + 1)]
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    return obj(name, v, f, material, smooth=False)


Y0, Y1 = -14, 92
ROAD = 4.0  # half width
A(quad("road", -ROAD, Y0, ROAD, Y1, 0, asphalt, 4, 40))
for sx in (-1, 1):
    A(quad(f"walk{sx}", *sorted((sx * ROAD, sx * (ROAD + 2.6)))[:1], Y0, sorted((sx * ROAD, sx * (ROAD + 2.6)))[1], Y1, 0.13, paving, 2, 60))
    for i in range(int((Y1 - Y0) / 2)):
        A(box("kerb", (0.16, 1.98, 0.17), (sx * (ROAD + 0.06), Y0 + 1 + i * 2, 0.065), kerb, 0.02, 2))
    A(quad(f"yard{sx}", *sorted((sx * (ROAD + 2.6), sx * 40))[:1], Y0, sorted((sx * (ROAD + 2.6), sx * 40))[1], Y1, 0.1, hedge, 6, 20))
for i in range(int((Y1 - Y0) / 5)):
    A(quad("dash", -0.06, Y0 + i * 5, 0.06, Y0 + i * 5 + 2.4, 0.006, line))


def window(cx, z, w, h, face, X, lit_=None, arch=False):
    """One sash window on the plane x = X, looking towards -face."""
    parts = []
    g = rnd.random()
    pane = lit_ or (lit if g < 0.3 else lit2 if g < 0.45 else glass)
    d = 0.13
    y0 = cx
    parts.append(box("pane", (0.02, w, h), (X + face * d, y0, z), pane, 0))
    for q in (-1, 1):
        parts.append(box("jamb", (d + 0.07, 0.07, h + 0.14), (X + face * (d / 2 - 0.035), y0 + q * (w / 2 + 0.035), z), trim, 0.008, 1))
        parts.append(box("head", (d + 0.07, w + 0.14, 0.07), (X + face * (d / 2 - 0.035), y0, z + q * (h / 2 + 0.035)), trim, 0.008, 1))
    parts.append(box("bar", (0.05, w, 0.05), (X + face * (d - 0.03), y0, z), trim, 0))
    parts.append(box("bar", (0.05, 0.035, h), (X + face * (d - 0.03), y0, z), trim, 0))
    parts.append(box("ledge", (0.16, w + 0.24, 0.06), (X - face * 0.06, y0, z - h / 2 - 0.09), trim, 0.012, 1))
    return parts


def house(sx, y, w, floors, wall, style):
    """A terraced house whose front is at x = sx * 8.4, `w` metres along the road."""
    X = sx * 8.4
    depth = 9.0
    H = floors * 2.95 + 0.5
    xs = (X, X + sx * depth)
    # front wall with holes for the windows, built from strips
    cols = [y - w * 0.27, y + w * 0.27]
    ww, wh = 1.05, 1.55
    front = []
    ys = sorted({y - w / 2, y + w / 2, *[c + q * ww / 2 for c in cols for q in (-1, 1)]})
    zs = sorted({0.1, H, *[f_ * 2.95 + 1.75 + q * wh / 2 for f_ in range(floors) for q in (-1, 1)]})
    hole = lambda a, b: any(abs((a[0] + a[1]) / 2 - c) < ww / 2 for c in cols) and any(abs((b[0] + b[1]) / 2 - (f_ * 2.95 + 1.75)) < wh / 2 for f_ in range(floors))
    v, f = [], []
    for i in range(len(ys) - 1):
        for j in range(len(zs) - 1):
            a, b = (ys[i], ys[i + 1]), (zs[j], zs[j + 1])
            ground_door = i == 1 and j <= 1
            if hole(a, b) and not (ground_door and False):
                continue
            n = len(v)
            q = [(X, a[0], b[0]), (X, a[1], b[0]), (X, a[1], b[1]), (X, a[0], b[1])]
            v += q if sx < 0 else q[::-1]
            f.append((n, n + 1, n + 2, n + 3))
    A(project(obj("front", v, f, wall, smooth=False), 1.6))
    side = []
    for yy, flip in ((y - w / 2, 1), (y + w / 2, -1)):
        q = [(X, yy, 0.1), (xs[1], yy, 0.1), (xs[1], yy, H), (X, yy, H)]
        side.append(q if flip * sx > 0 else q[::-1])
    q = [(xs[1], y - w / 2, 0.1), (xs[1], y + w / 2, 0.1), (xs[1], y + w / 2, H), (xs[1], y - w / 2, H)]
    side.append(q if sx > 0 else q[::-1])
    v = [p for q in side for p in q]
    A(project(obj("sides", v, [(i, i + 1, i + 2, i + 3) for i in range(0, 12, 4)], wall, smooth=False), 1.6))
    for f_ in range(floors):
        for k, c in enumerate(cols):
            if f_ == 0 and k == style % 2:
                continue
            A(window(c, f_ * 2.95 + 1.75, ww, wh, sx, X))
    # door fills one ground-floor hole
    c = cols[style % 2]
    A(box("door", (0.07, ww, 2.15), (X + sx * 0.12, c, 1.35 + 0.05), rnd.choice(doors), 0.01, 1))
    A(box("fanlight", (0.03, ww, 0.3), (X + sx * 0.1, c, 2.62 - 0.1), lit, 0))
    A(box("doorcase", (0.2, 0.12, 2.6), (X - sx * 0.03, c - ww / 2 - 0.04, 1.4), trim, 0.015, 1))
    A(box("doorcase", (0.2, 0.12, 2.6), (X - sx * 0.03, c + ww / 2 + 0.04, 1.4), trim, 0.015, 1))
    A(box("porch", (0.55, ww + 0.5, 0.09), (X - sx * 0.2, c, 2.76), trim, 0.02, 1))
    A(box("under", (0.3, ww, 0.9), (X + sx * 0.14, c, 0.5), wall, 0))
    for st in range(2):
        A(box("step", (0.5 - st * 0.22, ww + 0.3, 0.16), (X - sx * (0.25 - st * 0.11), c, 0.18 + st * 0.15), kerb, 0.012, 1))
    A(box("cornice", (0.34, w, 0.2), (X - sx * 0.1, y, H - 0.02), trim, 0.03, 2))
    # roof
    rise = 2.5 + rnd.random() * 0.5
    mx = X + sx * depth / 2
    e = 0.32
    v = [(X - sx * e, y - w / 2, H + 0.02), (X - sx * e, y + w / 2, H + 0.02), (mx, y + w / 2, H + rise), (mx, y - w / 2, H + rise),
         (xs[1] + sx * e, y - w / 2, H), (xs[1] + sx * e, y + w / 2, H)]
    fs = [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2)]
    if sx > 0:
        fs = [tuple(reversed(q)) for q in fs]
    A(obj("roof", v, fs, slate if style % 3 else tile, smooth=False))
    # rows of tiles catch the light
    for i in range(1, 11):
        t = i / 11
        p = (X - sx * e + (mx - X + sx * e) * t, y, H + 0.02 + (rise - 0.02) * t)
        A(box("course", (0.05, w, 0.035), p, slate if style % 3 else tile, 0, rot=(0, -sx * math.atan2(rise, depth / 2), 0)))
    if style % 2:
        A(box("dormer", (1.7, 1.5, 1.25), (X + sx * 1.9, y, H + 1.15), wall, 0.02, 1))
        A(window(y, H + 1.15, 0.9, 0.9, sx, X + sx * 1.02))
        A(box("dormer_top", (2.0, 1.75, 0.12), (X + sx * 1.85, y, H + 1.82), slate, 0.02, 1))
    ch = (mx + sx * 0.4, y + w / 2 - 0.4, H + rise + 0.25)
    A(project(box("chimney", (0.9, 0.65, 1.7), ch, walls[6], 0.02, 1), 1.6))
    for q in (-0.24, 0.24):
        pot = lathe("pot", [(0.11, 0), (0.09, 0.4), (0.12, 0.44), (0.08, 0.44), (0.07, 0.1)], tile, 12)
        pot.location = (ch[0] + q, ch[1], ch[2] + 0.85)
        A(pot)
    # front garden: low wall and hedge
    A(box("gwall", (0.16, w - 1.5, 0.7), (sx * (ROAD + 2.72), y + (0.75 if c < y else -0.75), 0.45), walls[6], 0.02, 1))
    A(box("ghedge", (0.42, w - 1.7, 0.55), (sx * (ROAD + 3.0), y + (0.75 if c < y else -0.75), 0.95), hedge, 0.15, 3))


for sx in (-1, 1):
    y = -9.0 if sx < 0 else -10.5
    i = 0 if sx < 0 else 3
    while y < 62:
        w = rnd.choice((5.6, 6.2, 6.8))
        house(sx, y + w / 2, w, rnd.choice((2, 2, 3)), walls[(i * 3 + (1 if sx > 0 else 0)) % 7], i)
        y += w
        i += 1

# the exchange, where every line in the neighbourhood ends
EX = (0, 78)
for k in range(3):
    A(box("ex_slab", (17, 13, 0.4), (0, EX[1], 0.35 + k * 4.0), concrete, 0.04, 2))
A(box("ex_core", (15.6, 11.6, 8.1), (0, EX[1], 4.3), mat("ex_dark", "#26343a", 0.5), 0))
for i in range(33):
    x = -8 + i * 0.5
    for k in range(2):
        A(box("fin", (0.09, 0.5, 3.6), (x, EX[1] - 6.15, 2.35 + k * 4.0), mat("fin", "#d5a24a" if False else "#c9ccc4", 0.5), 0.01, 1))
for i in range(8):
    for k in range(2):
        if i in (3, 4) and k == 0:
            continue
        A(box("ex_win", (1.7, 0.05, 2.9), (-7 + i * 2, EX[1] - 5.83, 2.3 + k * 4), lit2 if (i * 7 + k * 3) % 4 else lit, 0))
A(box("ex_door", (3.6, 0.3, 3.2), (0, EX[1] - 6.3, 1.9), mat("ex_glow", "#cfeaff", 0.3, glow=6), 0.03, 2))
A(box("ex_canopy", (5, 1.8, 0.2), (0, EX[1] - 7, 3.7), concrete, 0.04, 2))
for i in range(4):
    A(box("ex_ac", (2.4, 1.8, 1.1), (-5.4 + i * 3.6, EX[1] + 1.4, 9.1), iron, 0.06, 2))
mast = [(0, 0, 8.6), (0, 0, 15), (0, 0, 22)]
A(tube("ex_mast", [(5.8, EX[1] - 2, 8.6), (5.8, EX[1] - 2, 16), (5.8, EX[1] - 2, 23)], 0.12, iron, 2))
for i in range(3):
    a = i * 2.09
    A(box("ex_panel", (0.34, 0.16, 1.9), (5.8 + math.cos(a) * 0.55, EX[1] - 2 + math.sin(a) * 0.55, 20.6), trim, 0.04, 2, rot=(0, 0, a + math.pi / 2)))

# street lamps
LAMPS = [(-1, 8), (1, 20), (-1, 33), (1, 46), (-1, 59)]
bulbs = []
for sx, y in LAMPS:
    x = sx * (ROAD + 0.45)
    p = lathe("post", [(0.11, 0), (0.11, 0.35), (0.075, 0.45), (0.05, 5.0), (0.05, 5.1), (0, 5.1)], iron, 20)
    p.location = (x, y, 0.13)
    A(p)
    A(tube("arm", [(x, y, 5.1), (x, y, 5.55), (x - sx * 0.5, y, 5.75), (x - sx * 1.1, y, 5.7)], 0.035, iron, 6))
    h = lathe("head", [(0, 0.16), (0.1, 0.15), (0.24, 0.02), (0.25, 0), (0.2, -0.005), (0, 0.0)], iron, 28)
    h.location = (x - sx * 1.1, y, 5.62)
    A(h)
    d = lathe("lens", [(0.18, 0), (0.12, -0.05), (0, -0.07)], lampglow, 24)
    d.location = (x - sx * 1.1, y, 5.61)
    A(d)
    bulbs.append((x - sx * 1.1, y, 5.4))

# the cabinet
CW, CD, CH = 1.25, 0.42, 1.38
cx, cy = ROAD + 2.2, 0.0
CAB = (cx, cy)
A(box("cab_plinth", (CD + 0.08, CW + 0.08, 0.14), (cx, cy, 0.2), concrete, 0.015, 2))
A(box("cab_body", (CD, CW, CH), (cx, cy, 0.27 + CH / 2), cabm, 0.02, 3))
A(box("cab_top", (CD + 0.08, CW + 0.08, 0.06), (cx, cy, 0.29 + CH), cabm, 0.02, 3))
for q in (-1, 1):
    A(box("cab_door", (0.025, CW / 2 - 0.04, CH - 0.12), (cx - CD / 2 - 0.008, cy + q * CW / 4, 0.27 + CH / 2), cabm, 0.012, 2))
    for i in range(9):
        A(box("cab_vent", (0.022, 0.36, 0.014), (cx - CD / 2 - 0.026, cy + q * CW / 4, 0.27 + CH * 0.72 + i * 0.032), cabm, 0.004, 1, rot=(0, 0.6, 0)))
    A(box("cab_slot", (0.004, 0.36, 0.3), (cx - CD / 2 - 0.021, cy + q * CW / 4, 0.27 + CH * 0.72 + 0.128), iron, 0))
A(box("cab_handle", (0.03, 0.022, 0.12), (cx - CD / 2 - 0.03, cy + 0.05, 0.27 + CH * 0.5), iron, 0.006, 2))
A(box("cab_label", (0.004, 0.16, 0.07), (cx - CD / 2 - 0.0225, cy - 0.32, 0.27 + CH * 0.5), trim, 0))


# trees
def tree(name, h, seed):
    r = random.Random(seed)
    trunk = tube(name + "_trunk", [(0, 0, 0), (0.03, 0.02, h * 0.25), (-0.04, 0.05, h * 0.45), (0.05, 0, h * 0.7)], 0.085, bark, 4, 3)
    tips = []
    for i in range(9):
        a, z = i * 2.4, h * (0.4 + 0.035 * i)
        q = Vector((math.cos(a) * h * (0.24 - i * 0.012), math.sin(a) * h * (0.24 - i * 0.012), z + h * 0.16))
        tips.append(q)
        extra.append(tube(name + "_limb", [(0, 0, z), (q.x * 0.5, q.y * 0.5, z + h * 0.06), tuple(q)], 0.03, bark, 3, 1))
        town.append(extra[-1])
    tips += [Vector((0, 0, h * 0.8)), Vector((0.1, 0.1, h * 0.68))]
    v, f = [], []
    fine = "window" in sys.argv
    for i in range(11000 if fine else 3400):
        c = r.choice(tips)
        d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 0.8)))
        d.normalize()
        p = c + d * h * 0.155 * r.random() ** 0.35
        n = (d + Vector((r.uniform(-0.6, 0.6), r.uniform(-0.6, 0.6), 0.5))).normalized()
        t = n.orthogonal().normalized()
        b = n.cross(t)
        z = (0.05 + r.random() * 0.04) if fine else (0.075 + r.random() * 0.06)
        k = len(v)
        # a leaf is folded along its spine
        v += [p - t * z, p + b * z * 0.55 + n * z * 0.25, p + t * z * 1.15, p - b * z * 0.55 + n * z * 0.25]
        f += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    crown = obj(name + "_crown", v, f, leaf, smooth=False)
    return [trunk, crown]


t0 = tree("tree", 6.2, 3)
A(t0)
tree_parts = [o for o in town if o.name.startswith("tree")]
TREES = [(-5.6, 14), (5.7, 12.5), (-5.6, 27), (5.7, 28), (-5.6, 40), (5.7, 38), (-5.6, 52), (5.7, 55), (-12, 72), (12.5, 73), (-13, 84), (14, 86)]
for o in tree_parts:
    o.location = Vector(o.location) + Vector((*TREES[0], 0.13))
car = bring(f"{GL}/ToyCar/glTF-Binary/ToyCar.glb", (-3.1, 5.0, 0.01), 62, math.pi / 2, keep=("ToyCar", "Glass"), faces=9000, name="car")
bpy.context.view_layer.update()
print("CAR", [round(v, 2) for v in car[0].dimensions])
A(car)
CARS = [(-3.1, 21), (3.1, 24), (3.1, 33), (-3.1, 45), (3.1, 50), (-3.1, 58)]
# far rooftops so that the town goes on
far_roof = []
for i in range(90):
    x = rnd.choice((-1, 1)) * rnd.uniform(24, 110)
    y = rnd.uniform(-20, 170)
    w, d, h = rnd.uniform(6, 12), rnd.uniform(8, 16), rnd.uniform(5, 10)
    b = box("far", (w, d, h), (x, y, h / 2), rnd.choice(walls[:6]), 0)
    v = [(x - w / 2 - 0.3, y - d / 2, h), (x + w / 2 + 0.3, y - d / 2, h), (x + w / 2 + 0.3, y + d / 2, h), (x - w / 2 - 0.3, y + d / 2, h), (x, y - d / 2, h + 3), (x, y + d / 2, h + 3)]
    r_ = obj("far_roof", v, [(0, 4, 5, 3), (1, 2, 5, 4), (0, 1, 4), (3, 5, 2)], rnd.choice((slate, tile)), smooth=False)
    A([b, r_])
    for k in range(rnd.randint(2, 6)):
        ny, nz = rnd.uniform(-d / 2 + 0.8, d / 2 - 0.8), rnd.choice((1.6, 4.4))
        if nz < h - 1:
            A(box("far_win", (0.05, 0.9, 1.2), (x - math.copysign(w / 2 + 0.01, x), y + ny, nz), rnd.choice((lit, lit2, glass)), 0))
for i in range(70):
    a = rnd.uniform(0, math.tau)
A(quad("ground", -260, -120, 260, 320, -0.02, hedge, 12, 12))

bpy.context.view_layer.update()
print("POLYS", sum(len(o.data.polygons) for o in town), len(town))

# ---------- light ----------
sun = light("SUN", (-30, 60, 40), 5.5, "#ffe0b5", look=(0, 0, 0), angle=0.01, name="sun")
warm = [light("SPOT", p, 900, "#ffb45e", look=(p[0], p[1], 0), size=0.14, spot=2.6, name="lamp") for p in bulbs]
warm.append(light("AREA", (0, EX[1] - 7.4, 2.2), 260, "#cfeaff", look=(0, 40, 0), size=3.4, size_y=3, name="door"))
SKY = f"{TX}/equirectangular/spruit_sunrise_1k.hdr"


def mode(day):
    sun.hide_render = not day
    for w in warm:
        w.hide_render = day
    if day:
        sky(SKY, 1.15, turn=2.2 + math.pi)
    else:
        sky(None, 0.42, "#4a6db0")
    for m_, k in ((lit, 2.6), (lit2, 1.8), (lampglow, 18), (MATS["ex_glow"], 6)):
        m_.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0 if day else k


json.dump(dict(cabinet=[cx - CD / 2, cy, 0.27 + CH * 0.8], exchange=[0, EX[1] - 6.4, 1.9], lamps=bulbs, trees=TREES, cars=CARS, car0=[-3.1, 5.0], road=ROAD),
          open(os.path.join(OUT, "street.json"), "w"))
if "quick" in sys.argv or "window" in sys.argv:
    # copies, only for pictures
    for o in tree_parts:
        for t in TREES[1:]:
            c = o.copy()
            c.location = Vector(o.location) + Vector((t[0] - TREES[0][0], t[1] - TREES[0][1], 0))
            c.rotation_euler.z = t[1]
            s.collection.objects.link(c)
    for o in car:
        for i, t in enumerate(CARS):
            c = o.copy()
            c.location = (t[0], t[1], o.location.z)
            c.rotation_euler.z = math.pi * (i % 2)
            s.collection.objects.link(c)
if "quick" in sys.argv:
    mode("day" in sys.argv)
    views = {"low": ((3.0, -3.4, 1.7), (3.4, 14, 1.9), 50), "high": ((9, -12, 15), (0, 40, 0), 45), "cab": ((3.6, -1.1, 1.3), (6.0, 0.15, 1.05), 45)}
    for k in [a for a in sys.argv if a in views]:
        shot(f"{SCR}/street_{k}.png", *views[k], size=(800, 450), samples=24)
    sys.exit()
if "window" in sys.argv:
    # what you see from the room: two floors up, looking across the road
    for n in ("day", "night"):
        mode(n == "day")
        shot(f"{SCR}/window_{n}.png", (7.6, 3, 5.6), (-9.5, 26, 3.4), 46, size=(1280, 1100), samples=64, exposure=0.2 if n == "day" else 0.9)
    sys.exit()

mode(False)
W = {"far": 0.16, "ground": 0.03, "yard": 0.12, "cab": 4.5, "road": 1.3, "walk": 1.2, "kerb": 0.5, "course": 0.25, "roof": 0.6, "tree_crown": 0.5, "tree": 0.6, "jamb": 0.4, "head": 0.4, "bar": 0.2, "pane": 0.2, "car": 1.2, "sides": 0.5}
unwrap(town, W, 0.0008)
one = fuse(town)
draft = "draft" in sys.argv
bake([one], "street-light", 1024 if draft else 3072, 48 if draft else 56, 4.0)
bpy.data.objects.remove(one)
out = []
for part, objs in (("tree", tree_parts), ("car", car), ("town", [o for o in town if o not in tree_parts and o not in car])):
    out.append(fuse(objs, part))
export(out, "street")
