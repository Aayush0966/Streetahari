"""Leafy twigs for the trees and shrubs, modelled leaf by leaf and photographed from the front.

    python foliage.py --out ../../client/public/textures [--size 512]

Writes `leaves.webp`, two squares side by side: a spray of broad leaves (mango, pipal, litchi: the
shade trees of the Terai) and one of small leaves for hedges and median shrubs. And `palms.webp`:
a feather leaf of the betel palm and a torn banana leaf (client/src/kit/palms.ts). Colours are
near white; the city tints them tree by tree (client/src/kit/trees.ts).
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np
from tiles import lin, mesh

RNG = np.random.default_rng(11)


def leaf(long, wide, fold, curl, tip):
    """One blade along +x: folded at the rib, curling down, with a drawn-out tip."""
    u, v = np.meshgrid(np.linspace(0, 1, 13), np.linspace(-1, 1, 7))
    half = wide * np.sin(np.pi * np.clip(u, 0, 1) ** 0.8) ** 0.85 * (1 - tip * u**3)
    wave = 0.05 * wide * np.sin(u * 17 + v * 2) * np.abs(v)
    x = long * u
    y = v * half
    z = np.abs(y) * fold - curl * long * u**2 + wave
    a = np.arange(u.size).reshape(u.shape)
    f = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 4)
    rib = np.exp(-((v / 0.09) ** 2)) * (1 - 0.5 * u)
    veins = 0.5 + 0.5 * np.cos((u * 9 - np.abs(v) * 1.6) * 2 * np.pi)
    tone = 0.86 + 0.24 * rib + 0.07 * veins * (1 - rib) - 0.05 * np.abs(v)
    return np.stack([x, y, z], -1).reshape(-1, 3), f, tone.ravel()


def turn(axis, a):
    c, s = math.cos(a), math.sin(a)
    m = np.eye(3)
    i, j = [(1, 2), (2, 0), (0, 1)][axis]
    m[i, i], m[i, j], m[j, i], m[j, j] = c, -s, s, c
    return m


class Heap:
    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], 0

    def add(self, v, f, c):
        self.v.append(v)
        self.f.append(f + self.n)
        self.c.append(c)
        self.n += len(v)

    def build(self, name):
        v = np.concatenate(self.v)
        return mesh(name, v, np.concatenate(self.f), np.concatenate(self.c), np.zeros(len(v)))


def stick(heap, line, r0, r1, colour):
    line = np.asarray(line)
    n, k = len(line), 6
    a = np.linspace(0, 2 * np.pi, k, endpoint=False)
    d = np.gradient(line, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    up = np.array([0.1, 0.2, 1.0])
    s = np.cross(d, up)
    s /= np.linalg.norm(s, axis=1, keepdims=True)
    t = np.cross(s, d)
    r = np.linspace(r0, r1, n)[:, None, None]
    v = line[:, None] + r * (
        np.cos(a)[None, :, None] * s[:, None] + np.sin(a)[None, :, None] * t[:, None]
    )
    i = np.arange(n * k).reshape(n, k)
    f = np.stack([i[:-1], np.roll(i[:-1], -1, 1), np.roll(i[1:], -1, 1), i[1:]], -1).reshape(-1, 4)
    heap.add(v.reshape(-1, 3), f, np.tile(colour, (n * k, 1)))


def spray(twigs, steps, long, slim):
    """Twigs that fan out from the middle of the card, each with leaves on both sides."""
    leaves, wood = Heap(), Heap()
    shapes = [
        leaf(
            1,
            slim * RNG.uniform(0.8, 1.2),
            RNG.uniform(0.15, 0.5),
            RNG.uniform(0.05, 0.4),
            RNG.uniform(0.2, 0.6),
        )
        for _ in range(9)
    ]
    bark = lin(0.42, 0.34, 0.25)
    greens = [
        lin(0.90, 0.95, 0.72),
        lin(0.82, 0.90, 0.66),
        lin(0.95, 0.96, 0.70),
        lin(0.74, 0.84, 0.62),
    ]
    old = [lin(0.95, 0.86, 0.45), lin(0.72, 0.56, 0.36)]
    for t in range(twigs):
        a = t * 2.399963 + RNG.uniform(-0.25, 0.25)
        reach = (0.3, 0.88, 0.62, 0.8)[t % 4] * RNG.uniform(0.9, 1.08)
        bend, lift = RNG.uniform(-0.5, 0.5), RNG.uniform(-0.25, 0.3)
        s = np.linspace(0, 1, 9)
        th = a + bend * s
        line = np.cumsum(np.stack([np.cos(th), np.sin(th), lift - 0.4 * s], -1) * reach / 9, 0)
        line -= line[0] * [1, 1, 0]
        stick(wood, line - [0, 0, 0.05], 0.009, 0.003, bark)
        for k in range(steps):
            f = 0.04 + 0.96 * (k + RNG.uniform(0, 0.7)) / steps
            p = np.array([np.interp(f, s, line[:, i]) for i in range(3)])
            way = np.interp(f, s, th)
            for side in (-1, 1) if k < steps - 1 else (0,):
                v, faces, tone = shapes[RNG.integers(len(shapes))]
                size = (
                    long * RNG.uniform(0.7, 1.15) * (0.75 + 0.35 * math.sin(math.pi * min(f, 0.95)))
                )
                m = (
                    turn(2, way + side * RNG.uniform(0.55, 1.15) + RNG.normal(0, 0.12))
                    @ turn(1, RNG.normal(0.15, 0.4))
                    @ turn(0, RNG.normal(0, 0.55))
                )
                c = old[RNG.integers(2)] if RNG.random() < 0.035 else greens[RNG.integers(4)]
                c = c * RNG.uniform(0.82, 1.08) * tone[:, None]
                leaves.add(
                    v * size @ m.T + p + [0, 0, 0.01 + RNG.uniform(-0.03, 0.05)],
                    faces,
                    np.clip(c, 0, 1),
                )
    leaves.build("leaves")
    wood.build("wood")


def feather():
    """A palm leaf from its stalk at the bottom: two rows of narrow leaflets that hang a little."""
    heap, wood = Heap(), Heap()
    y = np.linspace(-0.98, 0.9, 12)
    line = np.stack([0.02 * np.sin(y * 3), y, 0.05 - 0.02 * y], -1)
    stick(wood, line, 0.018, 0.005, lin(0.93, 0.9, 0.62))
    for k in range(46):
        t = (k + 0.5) / 46
        reach = 0.44 * math.sin(math.pi * min(1, 0.2 + t * 0.78)) + 0.05
        for side in (-1, 1):
            v, f, tone = leaf(1, RNG.uniform(0.045, 0.06), 0.5, RNG.uniform(0.0, 0.25), 0.7)
            way = math.pi / 2 - side * RNG.normal(1.02 - 0.35 * t, 0.07)
            m = turn(2, way) @ turn(0, RNG.normal(0, 0.5))
            at = np.array([0, -0.86 + 1.74 * t, 0.05 + RNG.uniform(-0.03, 0.03)])
            c = lin(0.84, 0.93, 0.66) * RNG.uniform(0.75, 1.1) * tone[:, None]
            heap.add(v * reach * RNG.uniform(0.9, 1.08) @ m.T + at, f, np.clip(c, 0, 1))
    heap.build("leaves")
    wood.build("wood")


def banana():
    """One broad blade that the wind has torn along its veins."""
    heap, wood = Heap(), Heap()
    y = np.linspace(-1.0, 0.92, 12)
    stick(wood, np.stack([0 * y, y, 0.03 + 0 * y], -1), 0.022, 0.006, lin(0.96, 0.95, 0.72))
    edges = np.concatenate([[0], np.sort(RNG.uniform(0.03, 0.97, 17)), [1]])
    for side in (-1, 1):
        for lo, hi in zip(edges[:-1], edges[1:], strict=True):
            t, u = np.meshgrid(np.linspace(lo + 0.004, hi - 0.004, 7), np.linspace(0, 1, 8))
            half = 0.43 * np.sin(np.pi * np.clip(0.06 + 0.93 * t, 0, 1)) ** 0.55
            droop = RNG.uniform(0.0, 0.3)
            x = side * u * half * RNG.uniform(0.93, 1.0)
            yy = -0.86 + 1.76 * t + 0.13 * u
            z = 0.02 - droop * u**2 * half + RNG.uniform(-0.03, 0.03) * u
            a = np.arange(t.size).reshape(t.shape)
            f = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 4)
            tone = RNG.uniform(0.82, 1.0) * (0.92 + 0.08 * np.cos(t * 260)) * (1 - 0.22 * u**8)
            c = lin(0.88, 0.95, 0.68) * tone.ravel()[:, None]
            heap.add(np.stack([x, yy, z], -1).reshape(-1, 3), f, np.clip(c, 0, 1))
    heap.build("leaves")
    wood.build("wood")


def photograph(size, out, build, narrow=1):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    s = bpy.context.scene
    m = bpy.data.materials.new("leaf")
    m.use_nodes = True
    t = m.node_tree
    a = t.nodes.new("ShaderNodeAttribute")
    a.attribute_name = "tone"
    t.nodes.clear()
    a = t.nodes.new("ShaderNodeAttribute")
    a.attribute_name = "tone"
    d, tr = t.nodes.new("ShaderNodeBsdfDiffuse"), t.nodes.new("ShaderNodeBsdfTranslucent")
    mix, o = t.nodes.new("ShaderNodeMixShader"), t.nodes.new("ShaderNodeOutputMaterial")
    mix.inputs[0].default_value = 0.35
    t.links.new(a.outputs["Color"], d.inputs[0])
    t.links.new(a.outputs["Color"], tr.inputs[0])
    t.links.new(d.outputs[0], mix.inputs[1])
    t.links.new(tr.outputs[0], mix.inputs[2])
    t.links.new(mix.outputs[0], o.inputs[0])
    for ob in s.objects:
        ob.data.materials.append(m)
    s.render.engine = "CYCLES"
    s.cycles.samples = 48
    s.cycles.use_denoising = False
    s.render.film_transparent = True
    s.view_settings.view_transform = "Raw"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.06 if narrow > 1 else 1.8
    cam.location = (0, 0, 3)
    s.collection.objects.link(cam)
    s.camera = cam
    s.world = bpy.data.worlds.new("sky")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    wide = size // narrow
    s.render.resolution_x, s.render.resolution_y = wide, size
    path = os.path.join(out, "leaves-draft.exr")
    s.render.filepath = path
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_mode = "RGBA"
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    px = np.empty(wide * size * 4, np.float32)
    img.pixels.foreach_get(px)
    os.remove(path)
    px = px.reshape(size, wide, 4)[::-1]
    alpha = px[..., 3:]
    rgb = px[..., :3] / np.maximum(alpha, 1e-3)
    # The colour runs on under the clear parts, so that far leaves keep it at their edges.
    solid = (alpha[..., 0] > 0.5).astype(np.float32)
    fill, weight = rgb * solid[..., None], solid.copy()
    for step in (1, 2, 4, 8, 16, 32, 64):
        for axis in (0, 1):
            for way in (-step, step):
                fill = fill + np.roll(fill, way, axis) * 0.5
                weight = weight + np.roll(weight, way, axis) * 0.5
    fill /= np.maximum(weight, 1e-6)[..., None]
    rgb = np.where(solid[..., None] > 0, rgb, fill)
    rgb = np.clip(rgb / np.percentile(rgb[solid > 0], 96), 0, 1)
    rgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * rgb ** (1 / 2.4) - 0.055)
    return np.dstack([rgb, np.clip(alpha, 0, 1)])


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--size", type=int, default=512)
    args = p.parse_args(sys.argv[1:])
    from PIL import Image

    broad = photograph(args.size, args.out, lambda: spray(26, 8, 0.23, 0.2))
    small = photograph(args.size, args.out, lambda: spray(34, 10, 0.13, 0.3))
    frond = photograph(args.size, args.out, feather, 2)
    blade = photograph(args.size, args.out, banana, 2)
    # A white strip on top colours the trunks, which share the picture.
    for part in (frond, blade):
        part[: args.size // 50] = 1
    for name, pair in (("leaves", (broad, small)), ("palms", (frond, blade))):
        v = (np.concatenate(pair, 1) * 255 + 0.5).astype(np.uint8)
        path = os.path.join(args.out, f"{name}.webp")
        Image.fromarray(v).save(path, quality=80, alpha_quality=70, method=6, exact=True)
        cover = [round(float((p[..., 3] > 0.5).mean()), 2) for p in pair]
        print(path, os.path.getsize(path) // 1024, "kB, cover", cover)
