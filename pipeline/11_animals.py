"""Model the animals of the streets in Blender: zebu cows, street dogs and goats.

Each is a set of tapered limbs melted together, smoothed and thinned out to a few hundred
triangles, with its coat painted on the corners. Run it with a Python that has Blender as a
module (`pip install bpy`), it needs nothing else and downloads nothing:

    python 11_animals.py            # writes client/public/tiles/animals.json

The shapes are our own; nothing here is a scan or somebody's model.
"""
# ruff: noqa: E501 — the limbs read best with one to a line

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector, noise

OUT = Path(__file__).resolve().parent.parent / "client/public/tiles/animals.json"

# A limb is a list of (forward, side, up, radius[, flat]); `flat` narrows it sideways.
Limb = list[tuple[float, ...]]


def both(limb: Limb) -> list[Limb]:
    return [limb, [(p[0], -p[1], *p[2:]) for p in limb]]


def legs(
    front: tuple[float, float, float], back: tuple[float, float, float], r: float
) -> list[Limb]:
    """Four standing legs from (forward, side, up) of the shoulder and the hip."""
    fx, fy, fz = front
    bx, by, bz = back
    out = []
    for side, step in ((1, 0.05), (-1, -0.04)):
        s = step * fz / 0.9
        out.append([(fx, side * fy, fz, r * 1.7), (fx + s * 0.4, side * fy, fz * 0.5, r), (fx + s, side * fy, fz * 0.27, r * 0.62), (fx + s, side * fy, fz * 0.1, r * 0.62), (fx + s + r * 0.3, side * fy, r * 0.5, r * 0.85)])  # fmt: skip
        out.append([(bx, side * by, bz, r * 2.2), (bx + r * 0.9, side * by, bz * 0.66, r * 1.35), (bx - r * 0.8 - s, side * by, bz * 0.44, r * 0.75), (bx - r * 0.2 - s, side * by, bz * 0.12, r * 0.62), (bx + r * 0.1 - s, side * by, r * 0.5, r * 0.85)])  # fmt: skip
    return out


def zebu(lying: bool) -> list[Limb]:
    d = -0.62 if lying else 0.0  # how far the body is let down
    limbs: list[Limb] = [
        [(-0.66, 0, 1.0 + d, 0.2), (-0.35, 0, 0.93 + d, 0.29, 0.86), (0.05, 0, 0.9 + d, 0.33, 0.86), (0.4, 0, 0.95 + d, 0.28, 0.8), (0.56, 0, 1.0 + d, 0.2, 0.8)],
        [(-0.62, 0, 1.14 + d, 0.1), (0.0, 0, 1.13 + d, 0.09), (0.36, 0, 1.2 + d, 0.09)],
        [(0.34, 0, 1.24 + d, 0.13, 0.6), (0.42, 0, 1.33 + d, 0.09, 0.6)],  # the hump
        [(0.46, 0, 1.03 + d, 0.23, 0.72), (0.74, 0, 1.17 + d, 0.165, 0.7), (0.93, 0, 1.29 + d, 0.125, 0.8)],
        [(0.52, 0, 0.82 + d, 0.09, 0.3), (0.74, 0, 0.99 + d, 0.08, 0.3), (0.95, 0, 1.17 + d, 0.05, 0.4)],  # dewlap
        [(0.95, 0, 1.33 + d, 0.105, 0.85), (1.1, 0, 1.22 + d, 0.085, 0.8), (1.27, 0, 1.08 + d, 0.066, 0.95)],
        *both([(0.94, 0.09, 1.34 + d, 0.035), (0.9, 0.2, 1.3 + d, 0.045), (0.87, 0.3, 1.22 + d, 0.022)]),
        *both([(0.97, 0.06, 1.41 + d, 0.028), (0.96, 0.12, 1.5 + d, 0.021), (0.99, 0.13, 1.59 + d, 0.013)]),
    ]  # fmt: skip
    if lying:
        limbs += [
            [(-0.8, 0.02, 0.42, 0.03), (-0.92, 0.12, 0.2, 0.022), (-0.86, 0.3, 0.05, 0.04)],
            *both([(0.42, 0.2, 0.24, 0.11), (0.66, 0.26, 0.1, 0.07), (0.46, 0.27, 0.05, 0.05), (0.3, 0.27, 0.05, 0.055)]),
            [(-0.5, 0.2, 0.3, 0.19), (-0.2, 0.4, 0.13, 0.1), (-0.42, 0.52, 0.06, 0.05), (-0.18, 0.62, 0.05, 0.055)],
            [(-0.5, -0.16, 0.24, 0.18), (-0.14, -0.3, 0.1, 0.09), (-0.4, -0.34, 0.05, 0.05)],
        ]  # fmt: skip
    else:
        limbs += legs((0.42, 0.13, 0.8), (-0.58, 0.14, 0.88), 0.075)
        limbs += [
            [(-0.83, 0, 1.08, 0.035), (-0.9, 0.01, 0.8, 0.022), (-0.88, 0.02, 0.52, 0.02), (-0.88, 0.02, 0.4, 0.04)],
            [(-0.42, 0, 0.62, 0.09), (-0.34, 0, 0.57, 0.05)],
        ]  # fmt: skip
    return limbs


def dog(lying: bool) -> list[Limb]:
    if lying:  # on its side of the road, nose on the tail
        ring = [(math.cos(a) * 0.2, math.sin(a) * 0.2) for a in (2.6, 1.7, 0.8, 0.0, -0.8)]
        return [
            [(x, y, 0.1, r) for (x, y), r in zip(ring, (0.1, 0.12, 0.115, 0.12, 0.08), strict=True)],
            [(ring[4][0], ring[4][1], 0.11, 0.07), (-0.02, -0.24, 0.1, 0.065), (-0.13, -0.22, 0.06, 0.035)],
            *[[(0.0, y - 0.21, 0.15, 0.025), (0.02, y * 1.4 - 0.21, 0.19, 0.012)] for y in (0.05, -0.05)],
            [(-0.18, 0.1, 0.06, 0.06), (-0.12, -0.04, 0.04, 0.03), (0.02, -0.08, 0.03, 0.025)],
            [(-0.22, 0.12, 0.05, 0.03), (-0.3, -0.02, 0.03, 0.022), (-0.24, -0.16, 0.03, 0.014)],
        ]  # fmt: skip
    return [
        [(-0.27, 0, 0.45, 0.085), (-0.05, 0, 0.45, 0.085, 0.85), (0.16, 0, 0.44, 0.115, 0.82), (0.25, 0, 0.47, 0.09, 0.85)],
        [(0.24, 0, 0.5, 0.075), (0.36, 0, 0.62, 0.058)],
        [(0.37, 0, 0.65, 0.066), (0.45, 0, 0.63, 0.048), (0.54, 0, 0.6, 0.027)],
        *both([(0.35, 0.04, 0.69, 0.026), (0.34, 0.055, 0.76, 0.01)]),
        [(-0.34, 0, 0.5, 0.026), (-0.45, 0, 0.6, 0.02), (-0.47, 0, 0.72, 0.017), (-0.38, 0, 0.77, 0.012)],
        *legs((0.18, 0.062, 0.4), (-0.27, 0.065, 0.42), 0.033),
    ]  # fmt: skip


def goat() -> list[Limb]:
    return [
        [(-0.32, 0, 0.53, 0.12), (-0.05, 0, 0.5, 0.155, 0.88), (0.2, 0, 0.52, 0.13, 0.85), (0.28, 0, 0.56, 0.1, 0.8)],
        [(0.28, 0, 0.6, 0.085, 0.8), (0.42, 0, 0.77, 0.055)],
        [(0.42, 0, 0.8, 0.062, 0.9), (0.52, 0, 0.74, 0.045), (0.59, 0, 0.69, 0.034)],
        [(0.52, 0, 0.69, 0.018), (0.52, 0, 0.6, 0.012)],  # beard
        *both([(0.41, 0.05, 0.8, 0.02), (0.41, 0.12, 0.74, 0.024), (0.42, 0.14, 0.66, 0.012)]),
        *both([(0.4, 0.025, 0.86, 0.018), (0.34, 0.035, 0.94, 0.013), (0.27, 0.05, 0.96, 0.008)]),
        [(-0.42, 0, 0.6, 0.026), (-0.47, 0, 0.68, 0.018)],
        *legs((0.2, 0.07, 0.46), (-0.31, 0.075, 0.48), 0.034),
    ]  # fmt: skip


def mesh(limbs: list[Limb], voxel: float, faces: int) -> bpy.types.Mesh:
    verts: list[Vector] = []
    polys: list[tuple[int, ...]] = []
    ball = [
        Vector((math.sin(a) * math.cos(b), math.sin(a) * math.sin(b), math.cos(a)))
        for a in (0.52, 1.05, 1.57, 2.09, 2.62)
        for b in [k * math.tau / 10 for k in range(10)]
    ]
    for limb in limbs:
        for p, q in zip(limb, limb[1:], strict=False):
            a, b = (Vector(t[:3]) for t in (p, q))
            fa, fb = (t[4] if len(t) > 4 else 1.0 for t in (p, q))
            n = max(1, int((b - a).length / (min(p[3], q[3]) * 0.5)))
            for k in range(n + 1):
                t = k / n
                c, r, f = a.lerp(b, t), p[3] + (q[3] - p[3]) * t, fa + (fb - fa) * t
                base = len(verts)
                verts += [c + Vector((v.x * r, v.y * r * f, v.z * r)) for v in ball]
                verts += [c + Vector((0, 0, r)), c - Vector((0, 0, r))]
                for i in range(4):
                    for j in range(10):
                        o, w = base + i * 10, (j + 1) % 10
                        polys.append((o + j, o + 10 + j, o + 10 + w, o + w))
                for j in range(10):
                    w = (j + 1) % 10
                    polys.append((base + 50, base + j, base + w))
                    polys.append((base + 51, base + 40 + w, base + 40 + j))
    data = bpy.data.meshes.new("animal")
    data.from_pydata(verts, [], polys)
    obj = bpy.data.objects.new("animal", data)
    bpy.context.collection.objects.link(obj)
    melt = obj.modifiers.new("melt", "REMESH")
    melt.mode, melt.voxel_size = "VOXEL", voxel
    soft = obj.modifiers.new("soft", "SMOOTH")
    soft.factor, soft.iterations = 0.5, 5
    graph = bpy.context.evaluated_depsgraph_get()
    full = len(obj.evaluated_get(graph).to_mesh().polygons) * 2
    thin = obj.modifiers.new("thin", "DECIMATE")
    thin.ratio = min(1.0, faces / full)
    thin.use_symmetry = False
    graph = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    done.calc_loop_triangles()
    bpy.data.objects.remove(obj)
    return done


def shade(kind: str, p: Vector, down: float) -> float:
    """How light the coat is here (times the colour of the animal), 0–255."""
    speck = noise.noise(p * 3.1) * 0.09
    v = 0.94 + speck
    if kind == "cow":
        z = p.z + down
        if z < 0.12 and not down:
            v = 0.2  # hooves
        if p.x > 1.2:
            v = 0.32  # the muzzle
        elif p.x > 0.92 and abs(p.y) < 0.18 and z > 1.42:
            v = 0.3  # horns
        elif (p - Vector((1.02, 0.09 if p.y > 0 else -0.09, 1.31 - down))).length < 0.04:
            v = 0.12  # eyes
        elif p.x < (-0.88 if down else -0.8) and p.z < 0.46:
            v = 0.24  # the tuft of the tail
        elif 0.25 < p.x < 0.6 and z > 1.12:
            v -= 0.16
        elif z < 0.72:
            v -= 0.08
    else:
        high = 0.61 if kind == "dog" else 0.77
        if p.x > (0.53 if kind == "dog" else 0.6):
            v = 0.15
        elif not down and (p - Vector((0.45, 0.045 if p.y > 0 else -0.045, high + 0.04))).length < 0.022:  # fmt: skip
            v = 0.12
        elif kind == "goat" and (p.z > 0.86 or p.z < 0.05):
            v = 0.35
        elif p.z < (0.4 if kind == "dog" else 0.42) and not down:
            v += 0.05
        elif noise.noise(p * 5.0 + Vector((7, 3, 1))) > 0.28:
            v -= 0.25
    return max(0.0, min(1.0, v)) * 255


def main() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    made = {}
    for name, limbs, voxel, faces, kind, down in (
        ("cow", zebu(False), 0.021, 1300, "cow", 0.0),
        ("cowLying", zebu(True), 0.021, 1100, "cow", 0.62),
        ("dog", dog(False), 0.0095, 760, "dog", 0.0),
        ("dogLying", dog(True), 0.0095, 460, "dog", 0.3),
        ("goat", goat(), 0.0105, 760, "goat", 0.0),
    ):
        m = mesh(limbs, voxel, faces)
        low = min(v.co.z for v in m.vertices)
        # Blender's up is z, the city's is y; everything faces +x. In millimetres.
        pos = [round(c * 1000) for v in m.vertices for c in (v.co.x, v.co.z - low, -v.co.y)]
        made[name] = {
            "pos": pos,
            "shade": [round(shade(kind, v.co, down)) for v in m.vertices],
            "index": [i for t in m.loop_triangles for i in t.vertices],
        }
        print(name, len(m.vertices), "corners", len(m.loop_triangles), "triangles", file=sys.stderr)
    OUT.write_text(json.dumps(made, separators=(",", ":")) + "\n")
    print(f"wrote {OUT.name} ({OUT.stat().st_size / 1000:.0f} kB)")


if __name__ == "__main__":
    main()
