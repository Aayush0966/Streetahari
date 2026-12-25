"""Seamless surface tiles, built as real geometry in Blender and photographed from above.

    python tiles.py asphalt soil brick plaster concrete --out DIR [--size 1024]

Every tile gives two pictures: `<name>_colour.png` (RGB colour, A height) and
`<name>_relief.png` (R, G slope, B shade in the gaps, A gloss). Whatever crosses an edge is built
again on the other side, and all noise is periodic, so the tiles repeat without a seam.

    python tiles.py --pack ../../client/public/textures --out DIR

puts the finished tiles under each other in the two files that the city loads
(client/src/world/surfaces.ts): `skins.webp`, colour and shade against the tile's own average
(sRGB-like, 0.5 is the average), and `relief.webp`, slope in R and G and height in B.
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np

RNG = np.random.default_rng(7)


# ---------------------------------------------------------------- periodic noise and meshes


def noise(n: int, low: float, high: float, power: float = 1.6, seed: int = 0) -> np.ndarray:
    """Periodic noise with `low` to `high` waves across the tile, 0 to 1, evenly spread."""
    f = np.fft.fftfreq(n) * n
    r = np.hypot(*np.meshgrid(f, f))
    amp = np.where((r >= low) & (r <= high), 1.0 / np.maximum(r, 1) ** power, 0)
    g = np.random.default_rng(seed)
    z = np.fft.ifft2(amp * np.exp(2j * np.pi * g.random((n, n)))).real
    order = z.ravel().argsort().argsort()
    return (order / (n * n - 1)).reshape(n, n)


def sample(img: np.ndarray, x: np.ndarray, y: np.ndarray, tile: float) -> np.ndarray:
    n = img.shape[0]
    i = np.floor(y / tile * n).astype(int) % n
    j = np.floor(x / tile * n).astype(int) % n
    return img[i, j]


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mesh(name, verts, faces, colours, rough) -> bpy.types.Object:
    """An object whose vertices carry a linear colour and, in alpha, a roughness."""
    m = bpy.data.meshes.new(name)
    verts = np.asarray(verts, np.float32)
    faces = np.asarray(faces, np.int32)
    k = faces.shape[1]
    m.vertices.add(len(verts))
    m.vertices.foreach_set("co", verts.ravel())
    m.loops.add(faces.size)
    m.loops.foreach_set("vertex_index", faces.ravel())
    m.polygons.add(len(faces))
    m.polygons.foreach_set("loop_start", np.arange(0, faces.size, k, dtype=np.int32))
    m.update(calc_edges=True)
    a = m.attributes.new("tone", "FLOAT_COLOR", "POINT")
    rgba = np.concatenate(
        [colours, np.broadcast_to(np.reshape(rough, (-1, 1)), (len(verts), 1))], 1
    )
    a.data.foreach_set("color", rgba.astype(np.float32).ravel())
    m.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    return o


def sheet(tile, height, colour, rough, n=None):
    """The ground itself: a grid lifted by `height`, a little larger than the tile."""
    n = n or height.shape[0]
    step = tile / n
    pad = 12
    i = np.arange(-pad, n + pad + 1)
    x, y = np.meshgrid(i * step, i * step)
    s = height.shape[0] // n
    pick = (np.mod(i, n) * s).astype(int)
    z = height[np.ix_(pick, pick)]
    c = colour[np.ix_(pick, pick)].reshape(-1, 3)
    r = rough[np.ix_(pick, pick)].ravel()
    m = len(i)
    a = np.arange(m * m).reshape(m, m)
    f = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 4)
    return mesh("sheet", np.stack([x, y, z], -1).reshape(-1, 3), f, c, r)


def pebbles(kinds: int, level: int, rough: float, flat=(0.45, 0.9)):
    """A few broken stones of radius 1."""
    out = []
    for _ in range(kinds):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=level, radius=1)
        o = bpy.context.object
        v = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", v)
        v = v.reshape(-1, 3)
        f = np.array([p.vertices[:] for p in o.data.polygons])
        bpy.data.objects.remove(o)
        # Broken along planes, then worn.
        for _ in range(9):
            d = RNG.normal(size=3)
            d /= np.linalg.norm(d)
            cut = RNG.uniform(0.55, 0.92)
            over = v @ d - cut
            v = v - np.where(over > 0, over, 0)[:, None] * d * rough
        v *= [1, RNG.uniform(0.6, 1), RNG.uniform(*flat)]
        out.append((v, f))
    return out


def scatter(name, tile, shapes, x, y, z, size, colour, rough, sink=0.4, tip=0.4):
    """One mesh with a stone at every point, repeated across the edges."""
    n = len(x)
    kind = RNG.integers(len(shapes), size=n)
    turn = RNG.uniform(0, 2 * math.pi, n)
    lean = RNG.normal(0, tip, (n, 2))
    edge = size * 1.6
    keep = [(x, y, np.arange(n))]
    for dx in (-tile, 0, tile):
        for dy in (-tile, 0, tile):
            if dx or dy:
                px, py = x + dx, y + dy
                m = (px > -edge) & (px < tile + edge) & (py > -edge) & (py < tile + edge)
                keep.append((px[m], py[m], np.flatnonzero(m)))
    px, py, idx = (np.concatenate(v) for v in zip(*keep, strict=True))
    vs, fs, cs, rs = [], [], [], []
    base = 0
    for k, (v, f) in enumerate(shapes):
        m = kind[idx] == k
        i = idx[m]
        if not len(i):
            continue
        c, s = np.cos(turn[i])[:, None], np.sin(turn[i])[:, None]
        w = v[None] * size[i][:, None, None]
        wz = w[..., 2] + w[..., 0] * lean[i][:, :1] + w[..., 1] * lean[i][:, 1:]
        wx, wy = w[..., 0] * c - w[..., 1] * s, w[..., 0] * s + w[..., 1] * c
        top = size[i] * np.ptp(v[:, 2]) * 0.5
        wz = wz + (z[i] + top * (1 - 2 * sink))[:, None]
        vs.append(np.stack([wx + px[m][:, None], wy + py[m][:, None], wz], -1).reshape(-1, 3))
        fs.append((f[None] + (np.arange(len(i)) * len(v))[:, None, None] + base).reshape(-1, 3))
        cs.append(np.repeat(colour[i], len(v), 0))
        rs.append(np.repeat(rough[i], len(v)))
        base += len(i) * len(v)
    return mesh(name, *(np.concatenate(a) for a in (vs, fs, cs, rs)))


def spread(tile, count, size, tries=1):
    """Points that keep their distance: a jittered grid, denser than plain chance looks."""
    n = int(math.sqrt(count))
    i, j = np.meshgrid(np.arange(n), np.arange(n))
    x = (i.ravel() + RNG.uniform(0, 1, n * n)) * tile / n
    y = (j.ravel() + RNG.uniform(0, 1, n * n)) * tile / n
    return x, y


def lin(*rgb):
    c = np.asarray(rgb, float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def tones(n, *hexes, spread_=0.08, weights=None):
    base = np.array([lin(*(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))) for h in hexes])
    pick = RNG.choice(len(base), n, p=weights)
    return np.clip(base[pick] * (1 + RNG.normal(0, spread_, (n, 1))), 0, 1)


def mixc(a, b, t):
    return a * (1 - t[..., None]) + b * t[..., None]


# ---------------------------------------------------------------- what the tiles are made of


def asphalt(n):
    """An old highway: crushed river stone in worn bitumen, dust in the gaps, fine cracks."""
    tile = 1.8
    wide = noise(n, 1, 7, 1.4, 1)
    fine = noise(n, 60, 400, 0.6, 2)
    mid = noise(n, 6, 60, 1.2, 3)
    # Cracks: the borders between periodic cells, bent, and only where the wide noise is high.
    pts = RNG.uniform(0, tile, (7, 2))
    gx, gy = np.meshgrid((np.arange(n) + 0.5) * tile / n, (np.arange(n) + 0.5) * tile / n)
    bend = (noise(n, 2, 30, 1.5, 4) - 0.5) * 0.16
    bend2 = (noise(n, 2, 30, 1.5, 5) - 0.5) * 0.16
    d = np.full((2, n, n), 9.0)
    for p in pts:
        dx = np.abs(gx + bend - p[0])
        dy = np.abs(gy + bend2 - p[1])
        e = np.hypot(np.minimum(dx, tile - dx) % tile, np.minimum(dy, tile - dy) % tile)
        d = np.sort(np.concatenate([d, e[None]]), 0)[:2]
    open_ = smooth(0.4, 0.62, noise(n, 1, 5, 1.2, 6))
    crack = (1 - smooth(0.0015, 0.005 + 0.004 * mid, d[1] - d[0])) * open_
    height = 0.0016 * wide + 0.0012 * mid + 0.0007 * fine - 0.011 * crack
    tar = lin(0.27, 0.262, 0.25)
    dust = lin(0.56, 0.515, 0.44)
    dusty = np.clip(0.3 + 0.16 * (wide - 0.4) + 0.5 * crack + 0.3 * (fine - 0.5), 0, 0.85)
    colour = mixc(np.broadcast_to(tar, (n, n, 3)), dust, dusty)
    colour = colour * (0.85 + 0.3 * fine[..., None])
    sheet(tile, height, colour, 0.86 - 0.1 * (1 - dusty))
    for count, low, high, sink, seed in (
        (26000, 0.0028, 0.0052, 0.62, 0),
        (6500, 0.005, 0.0085, 0.7, 1),
    ):
        x, y = spread(tile, count, high)
        k = len(x)
        size = RNG.uniform(low, high, k)
        gone = sample(crack, x, y, tile) > 0.3
        gone |= RNG.random(k) < 0.12 + 0.12 * smooth(0.6, 0.95, sample(wide, x, y, tile))
        x, y, size = x[~gone], y[~gone], size[~gone]
        k = len(x)
        c = tones(
            k,
            "8b8780",
            "7a7670",
            "9c968b",
            "6b6862",
            "a69a86",
            "8a7667",
            "c4beb2",
            weights=[0.26, 0.24, 0.17, 0.14, 0.1, 0.06, 0.03],
        )
        # Dust lies on the stones too, less where tyres run.
        film = 0.2 + 0.1 * smooth(0.45, 0.9, sample(wide, x, y, tile))
        c = c * (1 - film[:, None]) + dust * film[:, None]
        z = sample(height, x, y, tile)
        scatter(
            f"stones{seed}",
            tile,
            pebbles(6, 2, 1.0, (0.5, 0.8)),
            x,
            y,
            z,
            size,
            c,
            RNG.uniform(0.55, 0.8, k),
            sink,
            0.12,
        )
    return tile, 0.012


def soil(n):
    """The dusty strip beside every road: packed earth, grit, pebbles, brick chips, dry leaves."""
    tile = 2.4
    wide, mid = noise(n, 1, 6, 1.5, 11), noise(n, 5, 40, 1.3, 12)
    fine, grain = noise(n, 40, 200, 1.0, 13), noise(n, 200, 500, 0.2, 14)
    height = 0.02 * wide + 0.013 * mid + 0.0035 * fine + 0.0012 * grain
    pale, dark = lin(0.665, 0.585, 0.47), lin(0.47, 0.385, 0.285)
    colour = mixc(
        np.broadcast_to(dark, (n, n, 3)),
        pale,
        np.clip(0.15 + 0.75 * mid + 0.3 * (fine - 0.5), 0, 1),
    )
    colour = colour * (0.88 + 0.24 * grain[..., None])
    sheet(tile, height, colour, np.full((n, n), 0.96))
    crowd = smooth(0.35, 0.8, noise(n, 1, 9, 1.0, 15))
    for name, count, low, high, sink, level, cols, w in (
        ("grit", 30000, 0.0018, 0.004, 0.45, 1, ("9d8f7a", "857866", "b3a68f", "6d6457"), None),
        (
            "gravel",
            4200,
            0.005,
            0.012,
            0.5,
            2,
            ("9a9186", "7f7a72", "b0a593", "8d7762", "6c6a66"),
            None,
        ),
        ("pebble", 260, 0.012, 0.026, 0.55, 3, ("8f8a82", "a39a8c", "77736d", "9b7f68"), None),
        ("brick", 160, 0.006, 0.02, 0.5, 2, ("a8583e", "b46a4c", "8f4634"), None),
    ):
        x, y = spread(tile, count, high)
        keep = RNG.random(len(x)) < 0.25 + 0.75 * sample(crowd, x, y, tile)
        x, y = x[keep], y[keep]
        k = len(x)
        size = low + (high - low) * RNG.random(k) ** 2.2
        c = tones(k, *cols, spread_=0.13, weights=w)
        film = RNG.uniform(0.15, 0.5, k)[:, None]
        c = c * (1 - film) + pale * film
        flat = (0.35, 0.6) if name == "brick" else (0.5, 0.95)
        scatter(
            name,
            tile,
            pebbles(7, level, 0.9, flat),
            x,
            y,
            sample(height, x, y, tile),
            size,
            c,
            np.full(k, 0.9),
            sink,
            0.35,
        )
    # Dry leaves: curled lozenges, a few to the square metre.
    u, v = np.meshgrid(np.linspace(-1, 1, 11), np.linspace(-1, 1, 7))
    leaves = []
    for _ in range(4):
        half = 0.42 * (1 - u**2) ** 0.8 * (1 - 0.25 * u)
        curl = RNG.uniform(0.15, 0.5)
        z = curl * u**2 + RNG.uniform(0.2, 0.6) * (v * half) ** 2 + 0.05 * np.abs(v)
        a = np.arange(u.size).reshape(u.shape)
        t1 = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:]], -1).reshape(-1, 3)
        t2 = np.stack([a[:-1, :-1], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 3)
        leaves.append((np.stack([u, v * half, z], -1).reshape(-1, 3), np.concatenate([t1, t2])))
    k = 46
    x, y = RNG.uniform(0, tile, (2, k))
    scatter(
        "leaves",
        tile,
        leaves,
        x,
        y,
        sample(height, x, y, tile) + 0.004,
        RNG.uniform(0.018, 0.04, k),
        tones(k, "8a6a3c", "a07b45", "6b5233", "75703c", spread_=0.15),
        np.full(k, 0.75),
        0.25,
        0.25,
    )
    return tile, 0.05


def brick(n):
    """Hand-made bricks in rough mortar, the bare side wall of half the town."""
    tile = 1.92  # 8 bricks of 240 mm, 24 courses of 80 mm
    fine, mid = noise(n, 60, 400, 0.7, 21), noise(n, 5, 60, 1.2, 22)
    height = 0.004 * mid + 0.003 * fine
    mortar = mixc(np.broadcast_to(lin(0.5, 0.47, 0.42), (n, n, 3)), lin(0.68, 0.64, 0.57), mid)
    sheet(tile, height, mortar * (0.85 + 0.3 * fine[..., None]), np.full((n, n), 0.95))
    m = 18
    u, v = np.meshgrid(np.linspace(-1, 1, 3 * m), np.linspace(-1, 1, m))
    shapes = []
    for s in range(12):
        a = noise(64, 1, 12, 1.2, 100 + s)
        b = noise(64, 6, 31, 0.6, 200 + s)
        pick = lambda q: q[((v + 1) * 20).astype(int), ((u + 1) * 31).astype(int)]  # noqa: E731
        edge = np.minimum((1 - np.abs(u)) * 0.115, (1 - np.abs(v)) * 0.034)
        chip = 0.0035 + 0.006 * pick(a)
        z = (
            0.011 * smooth(0, chip, edge)
            + 0.0035 * (pick(a) - 0.5)
            + 0.0022 * (pick(b) - 0.5)
            - 0.004
        )
        x = u * 0.1135 + 0.003 * (pick(b) - 0.5)
        y = v * 0.0335 + 0.003 * (pick(a) - 0.5)
        g = np.arange(u.size).reshape(u.shape)
        t1 = np.stack([g[:-1, :-1], g[:-1, 1:], g[1:, 1:]], -1).reshape(-1, 3)
        t2 = np.stack([g[:-1, :-1], g[1:, 1:], g[1:, :-1]], -1).reshape(-1, 3)
        tint = 0.82 + 0.3 * pick(a) + 0.16 * (pick(b) - 0.5)
        shapes.append(
            (np.stack([x, y, z], -1).reshape(-1, 3), np.concatenate([t1, t2]), tint.ravel())
        )
    vs, fs, cs, rs, base = [], [], [], [], 0
    look = tones(
        8 * 24,
        "a85e44",
        "b56f52",
        "96503b",
        "bd7f60",
        "7d4537",
        "a4705a",
        spread_=0.09,
        weights=[0.3, 0.22, 0.2, 0.12, 0.08, 0.08],
    )
    for row in range(24):
        for col in range(-1, 9):
            i = row * 8 + col % 8
            r = np.random.default_rng(i)
            sv, sf, tint = shapes[r.integers(12)]
            lean, turn = r.normal(0, 0.006, 2), r.normal(0, 0.012)
            p = sv.copy() * [r.choice([-1, 1]), 1, 1]
            if p[0, 0] > 0:
                sf = sf[:, ::-1]
            p[:, 2] += p[:, 0] * lean[0] + p[:, 1] * lean[1] * 3 + 0.005 + r.normal(0, 0.0016)
            p[:, 1] += p[:, 0] * turn
            p[:, 0] += (col + 0.5 + 0.5 * (row % 2)) * 0.24 + r.normal(0, 0.002)
            p[:, 1] += (row + 0.5) * 0.08 + r.normal(0, 0.0015)
            vs.append(p)
            fs.append(sf + base)
            grime = sample(mid, p[:, 0], p[:, 1], tile)[:, None]
            cs.append(np.clip(look[i] * tint[:, None], 0, 1) * (0.8 + 0.3 * grime))
            rs.append(np.full(len(p), 0.88))
            base += len(p)
    mesh("bricks", *(np.concatenate(a) for a in (vs, fs, cs, rs)))
    return tile, 0.016


def plaster(n):
    """Painted cement render: trowel sweeps, hairline cracks, flaked paint, runs of dirt."""
    tile = 2.6
    wide, mid = noise(n, 1, 6, 1.6, 31), noise(n, 6, 50, 1.4, 32)
    sand = noise(n, 200, 500, 0.2, 33)
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f, f)
    amp = np.exp(-(((np.hypot(fx, fy * 0.35) - 14) / 7) ** 2))
    z = np.fft.ifft2(amp * np.exp(2j * np.pi * np.random.default_rng(34).random((n, n)))).real
    trowel = (z.ravel().argsort().argsort() / (n * n - 1)).reshape(n, n)
    edge = noise(n, 3, 120, 1.5, 35)
    flake = smooth(0.985, 0.988, edge)
    rim = smooth(0.975, 0.985, edge) - flake
    ridge = np.abs(noise(n, 2, 90, 1.75, 36) - 0.5)
    crack = (1 - smooth(0.0, 0.0045, ridge)) * smooth(0.6, 0.75, wide)
    height = 0.004 * wide + 0.0016 * trowel + 0.0012 * mid + 0.00035 * sand
    height = height - 0.0014 * flake + 0.0005 * rim - 0.0022 * crack
    paint = 0.62 * (0.94 + 0.09 * mid + 0.05 * trowel + 0.05 * (sand - 0.5))
    colour = np.repeat(paint[..., None], 3, 2)
    colour = mixc(colour, lin(0.60, 0.575, 0.53) * (0.8 + 0.4 * sand[..., None]), flake)
    colour = colour * (1 - 0.6 * crack[..., None])
    grime = smooth(0.55, 1.0, noise(n, 2, 24, 1.5, 37)) * 0.22
    colour = mixc(colour, lin(0.52, 0.49, 0.43), grime)
    sheet(tile, height, colour, 0.72 + 0.18 * flake + 0.1 * grime)
    return tile, 0.008


def concrete(n):
    """Cast against rough boards: grain, seams, air holes and rain stains."""
    tile = 2.4
    y = (np.arange(n) + 0.5) / n
    boards = 12
    b = np.floor(y * boards).astype(int)
    lift = np.random.default_rng(41).normal(0, 1, boards)[b]
    seam = np.minimum(y * boards % 1, 1 - y * boards % 1) * tile / boards
    g = np.random.default_rng(42)
    f = np.fft.fftfreq(n) * n
    fx, fy = np.meshgrid(f, f)
    amp = np.where(
        (np.abs(fy) > 20) & (np.abs(fy) < 300) & (np.abs(fx) < 14), 1 / np.abs(fy).clip(1) ** 0.5, 0
    )
    z = np.fft.ifft2(amp * np.exp(2j * np.pi * g.random((n, n)))).real
    grain = (z.ravel().argsort().argsort() / (n * n - 1)).reshape(n, n)
    cloud, mid, sand = (
        noise(n, 1, 9, 1.5, 43),
        noise(n, 8, 60, 1.2, 44),
        noise(n, 200, 500, 0.2, 45),
    )
    height = 0.0011 * lift[:, None] + 0.0009 * grain + 0.002 * cloud + 0.0012 * mid + 0.0004 * sand
    fin = np.exp(-((seam / 0.004) ** 2))[:, None] * (noise(n, 2, 40, 1.0, 46) - 0.35)
    height = height + 0.0035 * fin
    gx, gy = np.meshgrid((np.arange(n) + 0.5) * tile / n, (np.arange(n) + 0.5) * tile / n)
    pit = np.zeros((n, n))
    px = tile / n
    for _ in range(900):
        cx, cy = g.uniform(0, n, 2)
        r = 0.0015 + 0.006 * g.random() ** 4
        w = int(r / px) + 2
        ii, jj = np.arange(int(cy) - w, int(cy) + w + 1), np.arange(int(cx) - w, int(cx) + w + 1)
        dd = np.hypot(*np.meshgrid(jj - cx, ii - cy)) * px
        ix = np.ix_(ii % n, jj % n)
        pit[ix] = np.maximum(pit[ix], 1 - smooth(r * 0.6, r, dd))
    height = height - 0.004 * pit
    t = 0.4 * (0.86 + 0.22 * cloud + 0.06 * grain + 0.05 * (sand - 0.5) + 0.018 * lift[:, None])
    colour = t[..., None] * np.array([1.03, 1.0, 0.94])
    colour = colour * (0.94 + 0.12 * mid[..., None])
    colour = colour * (1 - 0.45 * pit[..., None])
    sheet(tile, height, colour, 0.8 + 0.1 * cloud)
    return tile, 0.012


TILES = {f.__name__: f for f in (asphalt, soil, brick, plaster, concrete)}


# ---------------------------------------------------------------- the camera


def material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    build(t, out)
    return m


def shoot(size, tile, samples, mat, path):
    s = bpy.context.scene
    for o in s.objects:
        if o.type == "MESH":
            o.data.materials.clear()
            o.data.materials.append(mat)
    s.cycles.samples = samples
    s.render.use_persistent_data = True
    s.render.resolution_x = s.render.resolution_y = size
    s.render.filepath = path
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_mode = "RGBA"
    s.render.image_settings.color_depth = "32"
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    os.remove(path)
    return px.reshape(size, size, 4)


def photograph(name, size, out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    tile, deep = TILES[name](min(size, 1024))
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.use_denoising = False
    s.cycles.filter_width = 1.0
    s.view_settings.view_transform = "Raw"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = tile
    cam.location = (tile / 2, tile / 2, 1)
    s.collection.objects.link(cam)
    s.camera = cam
    s.world = bpy.data.worlds.new("sky")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)

    def emit(t, o, source):
        e = t.nodes.new("ShaderNodeEmission")
        t.links.new(source, e.inputs[0])
        t.links.new(e.outputs[0], o.inputs[0])

    def colour(t, o):
        a = t.nodes.new("ShaderNodeAttribute")
        a.attribute_name = "tone"
        emit(t, o, a.outputs["Color"])

    def gloss(t, o):
        a = t.nodes.new("ShaderNodeAttribute")
        a.attribute_name = "tone"
        p = t.nodes.new("ShaderNodeSeparateXYZ")
        g = t.nodes.new("ShaderNodeNewGeometry")
        t.links.new(g.outputs["Position"], p.inputs[0])
        c = t.nodes.new("ShaderNodeCombineXYZ")
        t.links.new(a.outputs["Alpha"], c.inputs[0])
        t.links.new(p.outputs[2], c.inputs[1])
        emit(t, o, c.outputs[0])

    def slope(t, o):
        g = t.nodes.new("ShaderNodeNewGeometry")
        v = t.nodes.new("ShaderNodeVectorMath")
        v.operation = "MULTIPLY_ADD"
        v.inputs[1].default_value = v.inputs[2].default_value = (0.5, 0.5, 0.5)
        t.links.new(g.outputs["Normal"], v.inputs[0])
        emit(t, o, v.outputs[0])

    def white(t, o):
        d = t.nodes.new("ShaderNodeBsdfDiffuse")
        d.inputs[0].default_value = (0.35, 0.35, 0.35, 1)
        t.links.new(d.outputs[0], o.inputs[0])

    tmp = os.path.join(out, f"{name}.exr")
    c = shoot(size, tile, 12, material("colour", colour), tmp)
    g = shoot(size, tile, 12, material("gloss", gloss), tmp)
    n = shoot(size, tile, 12, material("slope", slope), tmp)
    s.cycles.use_denoising = False
    a = shoot(size, tile, 48, material("white", white), tmp)[..., 0]
    a = a / np.percentile(a, 97)
    h = g[..., 1]
    lo, hi = np.percentile(h, [0.2, 99.8])
    h = np.clip((h - lo) / (hi - lo), 0, 1)
    rgb = np.clip(c[..., :3], 0, 1)
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)
    from PIL import Image

    def save(kind, *channels):
        v = np.dstack(channels)[::-1]
        Image.fromarray((np.clip(v, 0, 1) * 255 + 0.5).astype(np.uint8)).save(
            os.path.join(out, f"{name}_{kind}.png")
        )

    save("colour", srgb, h)
    save("relief", n[..., 0], n[..., 1], a, 1 - g[..., 0])
    print(
        f"{name}: tile {tile} m, height {hi - lo:.4f} m, "
        f"colour {rgb.mean((0, 1)).round(3)}, shade {a.mean():.3f}"
    )


ORDER = ("plaster", "concrete", "asphalt", "soil", "brick")  # as SURFACE in surfaces.ts


def pack(src, to):
    from PIL import Image

    skins, relief = [], []
    for name in ORDER:
        c = np.asarray(Image.open(os.path.join(src, f"{name}_colour.png")), float) / 255
        r = np.asarray(Image.open(os.path.join(src, f"{name}_relief.png")), float) / 255
        rgb = np.where(
            c[..., :3] <= 0.04045, c[..., :3] / 12.92, ((c[..., :3] + 0.055) / 1.055) ** 2.4
        )
        rgb = rgb * r[..., 2:3]
        skins.append(np.sqrt(np.clip(rgb / rgb.mean((0, 1)) * 0.25, 0, 1)))
        relief.append(np.dstack([r[..., 0], r[..., 1], c[..., 3]]))
    for name, parts, q in (("skins", skins, 72), ("relief", relief, 80)):
        v = (np.concatenate(parts) * 255 + 0.5).astype(np.uint8)
        path = os.path.join(to, f"{name}.webp")
        Image.fromarray(v).save(path, quality=q, method=6, use_sharp_yuv=True)
        print(path, os.path.getsize(path) // 1024, "kB")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("names", nargs="*", default=list(TILES))
    p.add_argument("--out", required=True)
    p.add_argument("--size", type=int, default=1024)
    p.add_argument("--pack", metavar="TO")
    args = p.parse_args(sys.argv[1:])
    if args.pack:
        pack(args.out, args.pack)
        sys.exit()
    for name in args.names:
        photograph(name, args.size, args.out)
