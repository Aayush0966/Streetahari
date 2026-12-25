"""What stands about on a street in Itahari, modelled in Blender for client/src/world/clutter.ts.

    python props.py --out ../../client/public/models/props.bin [--look DIR]

Each thing is a few hundred triangles with its colour, and the shade in its folds and under it,
in the vertices, so that a whole street of them is one mesh without a texture. The file: a
length (uint32), that many bytes of JSON {name: [first vertex, vertices, first index, indices]},
then positions (3 x int16, 1/4096 m, and a spare), normals (4 x int8), colours (4 x uint8, sRGB)
and indices (uint16), each block for all things together.
"""

import argparse
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from tiles import lin

RNG = np.random.default_rng(5)


def hexc(h):
    return lin(*(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)))


class Thing:
    """Collects parts in metres, z up, standing on z = 0 and facing -y (the street)."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], 0

    def add(self, v, faces, colour, turn=0.0, at=(0, 0, 0), tip=(0, 0), var=0.0):
        v = np.asarray(v, float)
        for ax, a in ((0, tip[0]), (1, tip[1]), (2, turn)):
            c, s = math.cos(a), math.sin(a)
            i, j = [(1, 2), (2, 0), (0, 1)][ax]
            v = v.copy()
            v[:, i], v[:, j] = v[:, i] * c - v[:, j] * s, v[:, i] * s + v[:, j] * c
        v = v + at
        c = hexc(colour) if isinstance(colour, str) else np.asarray(colour)
        c = np.broadcast_to(c, (len(v), 3)) * (1 + (RNG.normal(0, var, (len(v), 1)) if var else 0))
        self.v.append(v)
        self.c.append(np.clip(c, 0, 1))
        self.f += [[i + self.n for i in f] for f in faces]
        self.n += len(v)

    def box(self, w, d, h, colour, bevel=0.0, **k):
        """Standing on its base; with `bevel` its edges are taken off."""
        b = min(bevel, w * 0.45, d * 0.45, h * 0.45)
        if not b:
            x, y = w / 2, d / 2
            v = [
                (sx * x, sy * y, z)
                for z in (0, h)
                for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ]
            f = [(3, 2, 1, 0), (4, 5, 6, 7)] + [
                (i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)
            ]
            return self.add(v, f, colour, **k)
        rings = [(b, 0), (0, b), (0, h - b), (b, h)]
        v = []
        for inset, z in rings:
            x, y = w / 2 - inset, d / 2 - inset
            cut = b * 0.8
            v += [(-x + cut, -y, z), (x - cut, -y, z), (x, -y + cut, z), (x, y - cut, z)]
            v += [(x - cut, y, z), (-x + cut, y, z), (-x, y - cut, z), (-x, -y + cut, z)]
        f = [tuple(reversed(range(8))), tuple(range(24, 32))]
        for r in range(3):
            f += [
                (r * 8 + i, r * 8 + (i + 1) % 8, r * 8 + 8 + (i + 1) % 8, r * 8 + 8 + i)
                for i in range(8)
            ]
        return self.add(v, f, colour, **k)

    def lathe(self, profile, colour, sides=14, **k):
        """`profile`: (radius, height) from the bottom up; `colour` one, or one per point."""
        a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        v = [(r * math.cos(t), r * math.sin(t), z) for r, z in profile for t in a]
        f = []
        for r in range(len(profile) - 1):
            f += [
                (
                    r * sides + i,
                    r * sides + (i + 1) % sides,
                    (r + 1) * sides + (i + 1) % sides,
                    (r + 1) * sides + i,
                )
                for i in range(sides)
            ]
        if profile[0][0] > 0.001:
            f.append(tuple(reversed(range(sides))))
        if profile[-1][0] > 0.001:
            f.append(tuple(range((len(profile) - 1) * sides, len(profile) * sides)))
        c = colour if isinstance(colour, str) else np.repeat([hexc(x) for x in colour], sides, 0)
        return self.add(v, f, c, **k)

    def blob(self, w, d, h, colour, power=2.6, rough=0.04, nu=12, nv=7, **k):
        """A stuffed sack, a heap, a stone: a rounded box with dents."""
        u = np.linspace(0, 2 * np.pi, nu, endpoint=False)
        t = np.linspace(-np.pi / 2, np.pi / 2, nv)
        uu, tt = np.meshgrid(u, t)
        e = 2 / power
        p = lambda q: np.sign(q) * np.abs(q) ** e  # noqa: E731
        x, y, z = p(np.cos(tt)) * p(np.cos(uu)), p(np.cos(tt)) * p(np.sin(uu)), p(np.sin(tt))
        q = 1 + rough * (
            np.sin(uu * 3 + RNG.uniform(0, 6)) + np.sin(uu * 5 + tt * 4 + RNG.uniform(0, 6))
        ) * np.cos(tt)
        v = np.stack([x * q * w / 2, y * q * d / 2, (z * q + 1) * h / 2], -1).reshape(-1, 3)
        f = [
            (r * nu + i, r * nu + (i + 1) % nu, (r + 1) * nu + (i + 1) % nu, (r + 1) * nu + i)
            for r in range(nv - 1)
            for i in range(nu)
        ]
        return self.add(v, f, colour, **k)

    def rod(self, a, b, r, colour, sides=6):
        a, b = np.array(a, float), np.array(b, float)
        d = b - a
        long = np.linalg.norm(d)
        d /= long
        s = np.cross(d, [0.3, 0.2, 1] if abs(d[2]) < 0.9 else [1, 0, 0])
        s /= np.linalg.norm(s)
        t = np.cross(d, s)
        w = np.linspace(0, 2 * np.pi, sides, endpoint=False)
        ring = r * (np.cos(w)[:, None] * s + np.sin(w)[:, None] * t)
        f = [(i, (i + 1) % sides, (i + 1) % sides + sides, i + sides) for i in range(sides)]
        return self.add(
            np.concatenate([a + ring, b + ring]), [*f, tuple(range(sides, 2 * sides))], colour
        )


def chair():
    t = Thing()
    c = "d8d6d0"
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        t.rod((sx * 0.24, sy * 0.23, 0), (sx * 0.2, sy * 0.19, 0.42), 0.02, c, 5)
    t.box(0.46, 0.44, 0.03, c, 0.012, at=(0, 0, 0.41))
    # The back: a curved plate with slots, and arms that run into it.
    for k in range(7):
        a = (k - 3) / 3
        y0 = 0.2 - 0.05 * a * a
        t.rod((a * 0.19, y0, 0.43), (a * 0.2, y0 + 0.08, 0.76), 0.016, c, 5)
    for k in range(6):
        a, b = (k - 3) / 3, (k - 2) / 3
        t.rod(
            (a * 0.21, 0.29 - 0.05 * a * a, 0.78),
            (b * 0.21, 0.29 - 0.05 * b * b, 0.78),
            0.026,
            c,
            6,
        )
    for s in (-1, 1):
        t.rod((s * 0.24, -0.2, 0.42), (s * 0.25, -0.17, 0.63), 0.018, c, 5)
        t.rod((s * 0.25, -0.2, 0.64), (s * 0.24, 0.22, 0.65), 0.024, c, 5)
    return t


def stool():
    t = Thing()
    c = "d8d6d0"
    for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        t.rod((sx * 0.17, sy * 0.17, 0), (sx * 0.12, sy * 0.12, 0.42), 0.022, c, 5)
    t.box(0.3, 0.3, 0.05, c, 0.015, at=(0, 0, 0.4))
    t.box(0.29, 0.29, 0.02, c, 0.008, at=(0, 0, 0.2))
    return t


def cylinder():
    t = Thing()
    red, steel = "b3281e", "8f8c86"
    one = [
        (0.13, 0),
        (0.15, 0.02),
        (0.15, 0.06),
        (0.158, 0.08),
        (0.16, 0.12),
        (0.16, 0.42),
        (0.15, 0.48),
        (0.11, 0.53),
        (0.045, 0.555),
        (0.03, 0.56),
    ]
    for x, y in ((0, 0), (0.37, 0.05), (0.17, 0.34)):
        t.lathe(one, [red] * 10, 14, at=(x, y, 0), var=0.05)
        t.lathe([(0.02, 0.55), (0.02, 0.6), (0.03, 0.61), (0.03, 0.63)], steel, 8, at=(x, y, 0))
        for k in range(5):  # the guard round the valve
            a, b = k * 1.0, (k + 1) * 1.0
            t.rod(
                (x + 0.09 * math.cos(a), y + 0.09 * math.sin(a), 0.64),
                (x + 0.09 * math.cos(b), y + 0.09 * math.sin(b), 0.64),
                0.012,
                red,
                5,
            )
            if k % 2 == 0:
                t.rod(
                    (x + 0.09 * math.cos(a), y + 0.09 * math.sin(a), 0.52),
                    (x + 0.09 * math.cos(a), y + 0.09 * math.sin(a), 0.64),
                    0.01,
                    red,
                    4,
                )
    return t


def sacks():
    t = Thing()
    for x, y, z, a, c in (
        (-0.46, 0, 0, 0.08, "cfc6b0"), (0.44, 0.03, 0, -0.1, "d9d2c0"),
        (0.02, 0.04, 0.24, 0.05, "d4ccb8"),
        (-0.4, 0.05, 0.47, 0.15, "c9b48c"), (0.5, 0.0, 0.25, -0.2, "ded8c8"),
    ):  # fmt: skip
        t.blob(0.88, 0.5, 0.27, c, 3.2, 0.03, 14, 8, at=(x, y, z), turn=a, var=0.03)
        for s in (-1, 1):  # the stitched ends
            q = np.array([math.cos(a), math.sin(a)]) * s * 0.44
            t.blob(
                0.06,
                0.4,
                0.05,
                "b9ad92",
                2.5,
                0.05,
                8,
                4,
                at=(x + q[0], y + q[1], z + 0.11),
                turn=a,
            )
        # A band of print.
        t.box(
            0.34,
            0.3,
            0.005,
            ("a3483a", "3f6a8f", "4d7a4a")[RNG.integers(3)],
            at=(x, y, z + 0.268),
            turn=a,
        )
    return t


def crates():
    t = Thing()
    for i, (x, y, z, c) in enumerate(
        (
            (0, 0, 0, "a8322a"),
            (0, 0, 0.27, "a8322a"),
            (0.02, 0.01, 0.54, "b58a24"),
            (0.46, 0.02, 0, "a8322a"),
            (0.45, 0, 0.27, "2d5b8c"),
        )
    ):
        a = 0.04 * (i % 3 - 1)
        w, d, h = 0.42, 0.32, 0.25
        t.box(w, d, 0.02, c, at=(x, y, z), turn=a)
        for zz in (0.03, 0.12, 0.2):
            for s in (-1, 1):
                t.box(
                    w, 0.014, 0.055 if zz < 0.2 else 0.045, c, at=(x, y + s * d / 2, z + zz), turn=a
                )
                t.box(
                    0.014, d, 0.055 if zz < 0.2 else 0.045, c, at=(x + s * w / 2, y, z + zz), turn=a
                )
        for sx in (-1, 0, 1):
            for s in (-1, 1):
                t.box(0.03, 0.022, h, c, at=(x + sx * w * 0.47, y + s * d / 2, z), turn=a)
        t.box(w - 0.02, d - 0.02, 0.01, "2a2622", at=(x, y, z + 0.13), turn=a)
        if z > 0.5 or i == 4:
            for k in range(12) if z > 0.5 else ():
                p = (x - 0.15 + 0.1 * (k % 4), y - 0.1 + 0.1 * (k // 4))
                t.lathe(
                    [(0.03, 0.13), (0.03, 0.2), (0.012, 0.26), (0.013, 0.285), (0.0, 0.287)],
                    ["2f4a2c"] * 3 + ["c9b037"] * 2,
                    6,
                    at=(*p, z),
                )
    return t


def cartons():
    t = Thing()
    for w, d, h, x, y, z, a, c in (
        (0.5, 0.4, 0.36, 0, 0, 0, 0.05, "a07d52"), (0.42, 0.36, 0.3, 0.5, 0.04, 0, -0.12, "b08c60"),
        (0.46, 0.38, 0.28, 0.03, 0.02, 0.36, -0.08, "a9855a"),
        (0.3, 0.3, 0.24, 0.48, 0.03, 0.3, 0.3, "8f6f48"),
        (0.34, 0.26, 0.2, 0.0, 0.02, 0.64, 0.22, "c8c2b4"),
    ):  # fmt: skip
        t.box(w, d, h, c, 0.006, at=(x, y, z), turn=a, var=0.02)
        t.box(0.055, d + 0.004, h + 0.003, "c4a878", at=(x, y, z), turn=a)
        t.box(
            w * 0.4,
            d + 0.006,
            h * 0.3,
            ("8c3a30", "35506e", "3f3a34")[RNG.integers(3)],
            at=(x, y, z + h * 0.35),
            turn=a,
        )
    return t


def jars():
    t = Thing()
    p = [
        (0.12, 0),
        (0.135, 0.015),
        (0.135, 0.11),
        (0.128, 0.125),
        (0.135, 0.14),
        (0.135, 0.24),
        (0.128, 0.255),
        (0.135, 0.27),
        (0.13, 0.35),
        (0.08, 0.42),
        (0.03, 0.445),
        (0.03, 0.48),
        (0.032, 0.49),
        (0.0, 0.495),
    ]
    for x, y, z, _tip in (
        (0, 0, 0, 0),
        (0.3, 0.02, 0, 0),
        (0.6, -0.01, 0, 0),
        (0.15, 0.27, 0, 0),
        (0.46, 0.27, 0, 0),
    ):
        t.lathe(p, ["4f86b0"] * 11 + ["e6e4dc"] * 3, 14, at=(x, y, z), var=0.05)
    return t


def drum():
    t = Thing()
    c = "2c5f96"
    p = [
        (0.26, 0),
        (0.28, 0.02),
        (0.285, 0.25),
        (0.3, 0.27),
        (0.285, 0.29),
        (0.285, 0.57),
        (0.3, 0.59),
        (0.285, 0.61),
        (0.28, 0.84),
        (0.29, 0.86),
        (0.29, 0.89),
        (0.26, 0.89),
        (0.255, 0.86),
        (0.0, 0.855),
    ]
    t.lathe(p, [c] * 12 + ["1c2a33"] * 2, 18, var=0.05)
    b = [(0.1, 0), (0.14, 0.26), (0.15, 0.27), (0.135, 0.265), (0.1, 0.06), (0.0, 0.06)]
    t.lathe(b, "b8443a", 14, at=(0.52, -0.08, 0))
    t.lathe(b, "3f8a5a", 14, at=(0.5, 0.28, 0), var=0.04)
    return t


def bricks():
    t = Thing()
    for z in range(6):
        for r in range(2):
            for k in range(6 - (z == 5) * 3):
                a = z % 2 * math.pi / 2
                u, v = ((k - 2.5) * 0.115, (r - 0.5) * 0.24)
                x, y = (u, v) if not z % 2 else (v * 1.45, u * 0.72)
                c = ("a5563c", "b06a4c", "8c4632", "b87a5c")[RNG.integers(4)]
                t.box(
                    0.105,
                    0.225 if not z % 2 else 0.33,
                    0.07,
                    c,
                    at=(x + RNG.normal(0, 0.008), y, z * 0.073),
                    turn=a * 0 + RNG.normal(0, 0.03),
                    var=0.05,
                )
    for _ in range(9):
        a, r = RNG.uniform(0, 6.28), RNG.uniform(0.45, 0.9)
        t.box(
            0.105,
            0.22 * RNG.uniform(0.4, 1),
            0.07,
            "a5563c",
            at=(math.cos(a) * r, math.sin(a) * r * 0.7, -0.005),
            turn=RNG.uniform(0, 3),
            tip=(RNG.normal(0, 0.15), 0),
            var=0.08,
        )
    return t


def heap(colours, stone):
    """Sand or gravel tipped from a truck."""
    t = Thing()
    n, m = 26, 9
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    wob = 1 + 0.1 * np.sin(a * 2 + 1) + 0.07 * np.sin(a * 5) + 0.04 * np.sin(a * 9 + 2)
    v, c = [], []
    for k in range(m):
        q = k / (m - 1)
        r = 1.25 * (1 - q) * wob * (1 + 0.02 * RNG.normal(size=n))
        z = 0.66 * (q**0.92) - 0.03 + RNG.normal(0, 0.012, n) * (0 < k < m - 1)
        v.append(np.stack([r * np.cos(a), r * np.sin(a) * 0.8, z], -1))
        c.append(hexc(colours[0]) * (1 + RNG.normal(0, 0.07, (n, 1))))
    f = [
        (k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
        for k in range(m - 1)
        for i in range(n)
    ]
    t.add(np.concatenate(v), f, np.concatenate(c))
    for _ in range(stone):
        w, q = RNG.uniform(0, 6.28), RNG.uniform(0, 1) ** 0.6
        s = RNG.uniform(0.03, 0.08)
        r = 1.3 * q
        t.blob(
            s,
            s * 0.8,
            s * 0.7,
            colours[1 + RNG.integers(len(colours) - 1)],
            2.2,
            0.12,
            6,
            4,
            at=(math.cos(w) * r, math.sin(w) * r * 0.8, max(0, 0.66 * (1 - q)) - 0.02),
            turn=w,
            var=0.05,
        )
    return t


def tyres():
    t = Thing()
    p = []
    for k in range(9):
        a = k / 8 * 2 * math.pi
        p.append((0.24 + 0.075 * math.cos(a + math.pi), 0.075 + 0.075 * math.sin(a + math.pi)))
    for z in range(4):
        t.lathe(
            p, ["262524"] * 9, 18, at=(RNG.normal(0, 0.02), RNG.normal(0, 0.02), z * 0.15), var=0.12
        )
    q = [(r, h - 0.075) for r, h in p]
    t.lathe(q, ["2b2a29"] * 9, 18, at=(0.42, 0.06, 0.3), tip=(0, math.pi / 2 - 0.22), var=0.1)
    return t


def fruit():
    """A sloping stall front: crates of oranges, apples, bananas and greens."""
    t = Thing()
    wood = "8a6a44"
    for x in (-0.85, 0.0, 0.85):
        t.rod((x, -0.3, 0), (x, -0.3, 0.45), 0.025, wood, 5)
        t.rod((x, 0.35, 0), (x, 0.35, 0.78), 0.025, wood, 5)
    tip = 0.42
    for i, kind in enumerate(("e08a1e", "b32a26", "d9b52c", "5f8a34")):
        x = -0.69 + 0.46 * i
        t.box(0.44, 0.72, 0.03, wood, at=(x, 0.0, 0.52), tip=(tip, 0), var=0.05)
        for s in (-1, 1):
            t.box(0.02, 0.72, 0.1, wood, at=(x + s * 0.215, 0, 0.53), tip=(tip, 0))
        t.box(0.44, 0.02, 0.1, wood, at=(x, -0.34, 0.375), tip=(tip, 0))
        r = 0.042 if i < 2 else 0.05
        for row in range(6):
            for k in range(4):
                y = -0.27 + row * 0.105
                p = (
                    x - 0.15 + 0.1 * k + 0.02 * (row % 2),
                    y,
                    0.555 + y * math.tan(tip) + RNG.uniform(0, 0.012),
                )
                if i == 2:
                    t.blob(
                        0.045,
                        0.17,
                        0.04,
                        kind,
                        2,
                        0.02,
                        5,
                        4,
                        at=p,
                        turn=RNG.normal(0, 0.3),
                        tip=(0.4, 0),
                        var=0.08,
                    )
                elif i == 3:
                    t.blob(
                        0.13,
                        0.12,
                        0.09,
                        kind,
                        2,
                        0.12,
                        7,
                        4,
                        at=p,
                        turn=RNG.uniform(0, 3),
                        var=0.18,
                    )
                else:
                    t.blob(2 * r, 2 * r, 2 * r, kind, 2, 0.0, 6, 4, at=p, var=0.05)
    return t


def board():
    """An A-board on the pavement."""
    t = Thing()
    for s in (-1, 1):
        t.box(0.6, 0.025, 0.95, "d8d4c8", at=(0, s * 0.16, 0.02), tip=(s * 0.16, 0))
        t.box(0.52, 0.03, 0.2, "b5342a", at=(0, s * 0.17 - s * 0.1, 0.66), tip=(s * 0.16, 0))
        for k in range(3):
            t.box(
                0.4 - 0.08 * k,
                0.03,
                0.05,
                "3a4a66",
                at=(0, s * 0.17 - s * (0.055 - 0.02 * k), 0.5 - 0.12 * k),
                tip=(s * 0.16, 0),
            )
    return t


def blades(t, n, high, wide, spread, lean, colours):
    for _ in range(n):
        a, r = RNG.uniform(0, 6.28), spread * math.sqrt(RNG.random())
        b = a + RNG.normal(0, 0.9)
        x, y = r * math.cos(a), r * math.sin(a)
        h = high * RNG.uniform(0.5, 1.1)
        out = lean * h * RNG.uniform(0.3, 1.2)
        dx, dy = math.cos(b), math.sin(b)
        v = []
        for q, w in ((0, 1), (0.5, 0.8), (1, 0.05)):
            px, py, pz = x + dx * out * q * q, y + dy * out * q * q, h * (q - 0.25 * lean * q * q)
            v += [
                (px - dy * wide * w / 2, py + dx * wide * w / 2, pz),
                (px + dy * wide * w / 2, py - dx * wide * w / 2, pz),
            ]
        c = hexc(colours[RNG.integers(len(colours))]) * RNG.uniform(0.75, 1.15)
        t.add(
            v,
            [(0, 1, 3, 2), (2, 3, 5, 4)],
            np.stack([c * k for k in (0.45, 0.45, 0.9, 0.9, 1.2, 1.2)]),
        )


def grass():
    t = Thing()
    blades(t, 52, 0.24, 0.014, 0.24, 0.8, ("6f8238", "7f8c42", "9a9250", "5c7430", "a89a5c"))
    return t


def weeds():
    t = Thing()
    blades(t, 24, 0.3, 0.014, 0.2, 0.7, ("6f8238", "8c8f48", "5c7430"))
    for _ in range(9):
        a, r = RNG.uniform(0, 6.28), 0.2 * math.sqrt(RNG.random())
        x, y, h = r * math.cos(a), r * math.sin(a), RNG.uniform(0.25, 0.55)
        t.rod((x, y, 0), (x * 1.3, y * 1.3, h), 0.005, "6c6a3a", 3)
        for _ in range(9):
            q, w = RNG.uniform(0.25, 1), RNG.uniform(0, 6.28)
            s = RNG.uniform(0.035, 0.075) * (1.3 - 0.5 * q)
            p = np.array([x * (1 + 0.3 * q), y * (1 + 0.3 * q), h * q])
            d, n = (
                np.array([math.cos(w), math.sin(w), 0.25]),
                np.array([-math.sin(w), math.cos(w), 0]) * 0.42,
            )
            v = [p, p + (d * 0.5 + n) * s, p + d * s - [0, 0, 0.3 * s], p + (d * 0.5 - n) * s]
            t.add(
                v,
                [(0, 1, 2, 3)],
                hexc(("5f7d34", "6f8c3e", "55702e")[RNG.integers(3)]) * RNG.uniform(0.8, 1.2),
            )
    return t


def litter():
    t = Thing()
    kinds = (
        "d8d4cc",
        "c9b48c",
        "b8423a",
        "4a78a8",
        "d0b040",
        "8a6a40",
        "8a6a40",
        "6a5a34",
        "e6e6e2",
    )
    for _ in range(26):
        a, r = RNG.uniform(0, 6.28), 1.1 * math.sqrt(RNG.random())
        s, w = RNG.uniform(0.02, 0.075), RNG.uniform(0.4, 1)
        h = RNG.uniform(0.1, 0.5) * s
        v = [
            (-s, -s * w, h * RNG.random()),
            (0, -s * w, h),
            (s, -s * w, 0),
            (s, s * w, h * RNG.random()),
            (0, s * w, h),
            (-s, s * w, 0),
        ]
        t.add(
            v,
            [(0, 1, 4, 5), (1, 2, 3, 4)],
            kinds[RNG.integers(len(kinds))],
            at=(r * math.cos(a), r * math.sin(a), 0.006),
            turn=a,
            var=0.02,
        )
    return t


THINGS = {
    "chair": chair, "stool": stool, "cylinder": cylinder, "sacks": sacks,
    "crates": crates, "cartons": cartons,
    "jars": jars, "drum": drum, "bricks": bricks, "tyres": tyres, "fruit": fruit, "board": board,
    "sand": lambda: heap(("b09c78", "9a8a6c"), 14),
    "gravel": lambda: heap(("8f8a80", "a39c90", "77736c", "b5ada0"), 60),
    "grass": grass, "weeds": weeds, "litter": litter,
}  # fmt: skip
OPEN = {"grass", "weeds", "litter"}  # single leaves, lit alike on both sides


def finish(name, t):
    """Blender's normals, and how open the sky is at every corner."""
    v, c = np.concatenate(t.v), np.concatenate(t.c)
    m = bpy.data.meshes.new(name)
    m.from_pydata(v.tolist(), [], t.f)
    m.update()
    if name not in OPEN:
        m.shade_smooth()
        m.set_sharp_from_angle(angle=math.radians(38))
    m.calc_loop_triangles()
    ground = [(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)]
    tree = BVHTree.FromPolygons(
        [*map(tuple, v), *ground], [*t.f, tuple(len(v) + i for i in range(4))]
    )
    k = 48
    i = np.arange(k)
    up = 1 - (i + 0.5) / k
    th = i * 2.399963
    fan = np.stack([np.sqrt(1 - up**2) * np.cos(th), np.sqrt(1 - up**2) * np.sin(th), up], -1)
    corner = np.array([n.vector[:] for n in m.corner_normals])
    seen, pos, nrm, col, index = {}, [], [], [], []
    for tri in m.loop_triangles:
        for loop in tri.loops:
            vi = m.loops[loop].vertex_index
            n = corner[loop]
            if name in OPEN:
                n = np.array([n[0], n[1], abs(n[2])]) * 0.4 + [0, 0, 1]
                n /= np.linalg.norm(n)
            key = (vi, *np.round(n * 40).astype(int))
            if key not in seen:
                seen[key] = len(pos)
                side = np.cross(n, [0.31, 0.17, 0.93] if abs(n[2]) < 0.9 else [1, 0, 0])
                side /= np.linalg.norm(side)
                ways = fan @ np.stack([side, np.cross(n, side), n])
                ways = ways[ways[:, 2] > -0.6]
                o = Vector(v[vi] + n * 0.004)
                light, full = 0.0, 0.0
                for w in ways:
                    share = max(0.0, float(w @ n)) * (0.35 + 0.65 * max(0, w[2]))
                    full += max(0.0, float(w @ n))
                    if tree.ray_cast(o, Vector(w), 1.6)[0] is None:
                        light += share
                # Against an open side wall, which the city's own light darkens already.
                base = 0.35 + 0.65 * max(0.0, 0.5 + 0.5 * n[2]) * 0.9
                shade = min(1.0, light / max(full, 1e-6) / base * 1.05)
                if name in OPEN:
                    shade = 0.75 + 0.25 * shade
                pos.append(v[vi])
                nrm.append(n)
                col.append(c[vi] * (0.18 + 0.82 * shade))
            index.append(seen[key])
    return np.array(pos), np.array(nrm), np.array(col), np.array(index)


def y_up(a):
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], -1)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--look", help="also save a picture of them all into this folder")
    args = p.parse_args(sys.argv[1:])
    table, P, N, C, X = {}, [], [], [], []
    nv = ni = 0
    for name, make in THINGS.items():
        pos, nrm, col, index = finish(name, make())
        table[name] = [nv, len(pos), ni, len(index)]
        P.append(np.concatenate([y_up(pos), np.zeros((len(pos), 1))], 1) * 4096)
        N.append(np.concatenate([y_up(nrm), np.zeros((len(pos), 1))], 1) * 127)
        s = np.clip(col, 0, 1)
        s = np.where(s <= 0.0031308, s * 12.92, 1.055 * s ** (1 / 2.4) - 0.055)
        C.append(np.concatenate([s, np.ones((len(s), 1))], 1) * 255)
        X.append(index)
        nv += len(pos)
        ni += len(index)
        print(f"{name}: {len(index) // 3} triangles, {len(pos)} vertices")
    head = json.dumps(table, separators=(",", ":")).encode()
    head += b" " * (-(len(head) + 4) % 8)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "wb") as f:
        f.write(struct.pack("<I", len(head)) + head)
        f.write(np.round(np.concatenate(P)).astype("<i2").tobytes())
        f.write(np.round(np.concatenate(N)).astype("i1").tobytes())
        f.write(np.round(np.concatenate(C)).astype("u1").tobytes())
        f.write(np.concatenate(X).astype("<u2").tobytes())
    print(args.out, os.path.getsize(args.out) // 1024, "kB,", ni // 3, "triangles")
    if args.look:
        look(args.look, table, P, C, X)


def look(folder, table, P, C, X):
    s = bpy.context.scene
    for o in list(s.objects):
        bpy.data.objects.remove(o)
    m = bpy.data.materials.new("m")
    m.use_nodes = True
    a = m.node_tree.nodes.new("ShaderNodeAttribute")
    a.attribute_name = "tone"
    m.node_tree.links.new(
        a.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"]
    )
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.6
    from tiles import mesh

    for i, name in enumerate(table):
        pos = P[i][:, :3] / 4096
        s8 = C[i][:, :3] / 255
        linear = np.where(s8 <= 0.04045, s8 / 12.92, ((s8 + 0.055) / 1.055) ** 2.4)
        o = mesh(
            name, np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], -1), X[i].reshape(-1, 3), linear, 0.5
        )
        o.data.polygons.foreach_set("use_smooth", np.zeros(len(o.data.polygons), dtype=bool))
        o.location = ((i % 6) * 2.3 - 5.7, (i // 6) * 2.6, 0)
        o.data.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=60)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle = 4, 0.02
    sun.rotation_euler = (0.8, 0.2, 0.7)
    s.collection.objects.link(sun)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.location, cam.rotation_euler = (0, -9.5, 6.4), (math.radians(60), 0, 0)
    s.collection.objects.link(cam)
    s.camera = cam
    s.world = bpy.data.worlds.new("w")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.65, 0.9, 1)
    s.render.engine, s.cycles.samples = "CYCLES", 24
    s.render.resolution_x, s.render.resolution_y = 1280, 640
    s.render.image_settings.file_format = "PNG"
    s.render.filepath = os.path.join(folder, "props.png")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
