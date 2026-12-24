"""Paints the wood grain used on the desk and shelves."""
import os

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng(5)


def noise(h, w, cells_y, cells_x, octaves=5, fall=0.5):
    out = np.zeros((h, w), np.float32)
    a = 1.0
    for _ in range(octaves):
        g = rng.random((max(2, cells_y), max(2, cells_x))).astype(np.float32)
        g = np.pad(g, ((0, 3), (0, 3)), mode="wrap")
        im = Image.fromarray(g).resize((int(w * g.shape[1] / (g.shape[1] - 3)), int(h * g.shape[0] / (g.shape[0] - 3))), Image.BICUBIC)
        out += np.asarray(im)[:h, :w] * a
        a *= fall
        cells_y *= 2
        cells_x *= 2
    return (out - out.min()) / (out.max() - out.min())


def plank(w, h, dark, light, rings=9):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    y /= h
    x /= w
    warp = noise(h, w, 3, 3, 4)
    heart = 0.5 + 0.18 * (noise(h, w, 1, 3, 2) - 0.5)
    d = np.sqrt((y - heart) ** 2 * (1.1 + warp) + (0.10 * (x - 0.35)) ** 2) + warp * 0.10
    ring = (d * rings * 3.1) % 1
    ring = np.where(ring < 0.8, ring / 0.8, (1 - ring) / 0.2) ** 1.7
    fibre = noise(h, w, h // 3, 7, 2)
    pores = noise(h, w, h // 2, w // 60, 1)
    tone = 0.52 - 0.34 * ring + 0.22 * (fibre - 0.5) + 0.35 * (noise(h, w, 2, 2, 3) - 0.5)
    tone -= 0.28 * np.clip((pores - 0.8) / 0.2, 0, 1)
    tone = np.clip(tone + 0.18, 0, 1)[..., None]
    c = np.array(dark) * (1 - tone) + np.array(light) * tone
    return c.astype(np.float32)


def save(name, planks, w, h, dark, light, rings):
    rows = [plank(w, h // planks, dark, light, rings) * (0.93 + 0.14 * rng.random()) for _ in range(planks)]
    im = np.concatenate(rows, 0)
    for i in range(1, planks):
        im[i * (h // planks) - 1 : i * (h // planks) + 1] *= 0.55
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)).save(os.path.join(HERE, name), quality=88)


save("walnut.jpg", 3, 2048, 1024, (58, 33, 20), (158, 104, 66), 7)
save("oak.jpg", 2, 1024, 512, (142, 100, 60), (214, 172, 122), 8)
