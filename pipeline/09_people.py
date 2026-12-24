"""Step 9: the people of Itahari, for the game (client/public/people/).

Bodies, faces, hair, shirts, jeans and shoes come from MakeHuman (CC0 1.0). Sari, kurta
suruwal, daura, waistcoat, dhaka topi and school uniform are cut here (tailor.py).

    uv run --group people python 09_people.py            # everybody
    uv run --group people python 09_people.py --only didi --out /tmp/x
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from itahari_pipeline import makehuman as mh
from itahari_pipeline.figures import build, write
from itahari_pipeline.tailor import (
    LOWER,
    OWN,
    SKIN,
    TOP,
    Figure,
    Part,
    clear,
    cloth,
    cut,
    drape,
    flowers,
    grid,
    leave_out,
    noise,
    normals,
    rings,
    soft,
    top,
    trousers,
    tuck,
)

OUT = Path(__file__).parent.parent / "client" / "public" / "people"
SIDE = 1024
BUDGETS = [5200, 1600, 520]


def linear(c):
    return np.asarray(c, float) ** 2.2


@cache
def picture(name: str) -> Image.Image:
    return Image.open(mh.fetch() / "textures" / name)


def skin_picture(age: str, sex: str, dark: float) -> Image.Image:
    """Between the lightest and the darkest of MakeHuman's skins: browns of the eastern Terai."""
    light = picture(f"skin_{age}_asian_{sex}.jpg").convert("RGB")
    deep = picture(f"skin_{age}_african_{sex}.jpg").convert("RGB").resize(light.size)
    a, b = (np.asarray(i, np.float32) / 255 for i in (light, deep))
    c = (a**2.2) ** (1 - dark) * (np.maximum(b, 0.004) ** 2.2) ** dark
    c = c * 0.86 + c.mean(2, keepdims=True) * 0.14 * np.array([1.05, 1.0, 0.92], np.float32)
    return Image.fromarray((np.clip(c, 0, 1) ** (1 / 2.2) * 255).astype(np.uint8))


def grey(name: str, lift=1.0, top_level=0.9) -> Image.Image:
    """A picture without its colour, light enough to be dyed."""
    im = np.asarray(picture(name).convert("RGBA"), np.float32) / 255
    g = im[..., :3].mean(2)
    g = np.clip(g / max(np.percentile(g[im[..., 3] > 0.5], 92), 0.05), 0, 1.08) ** lift * top_level
    return Image.fromarray(
        (np.clip(np.dstack([g, g, g, im[..., 3]]), 0, 1) * 255).astype(np.uint8), "RGBA"
    )


def hair_picture(name: str, colour) -> Image.Image:
    im = np.asarray(picture(name).convert("RGBA"), np.float32) / 255
    g = im[..., :3].mean(2)
    g = np.clip(g / max(np.percentile(g[im[..., 3] > 0.5], 97), 0.02), 0, 1.3)
    c = np.asarray(colour, np.float32) * (0.35 + 1.0 * g[..., None])
    return Image.fromarray(
        (np.clip(np.dstack([c, im[..., 3]]), 0, 1) * 255).astype(np.uint8), "RGBA"
    )


BLACK = (0.135, 0.115, 0.105)
GREYING = (0.42, 0.41, 0.4)
WHITE = (0.74, 0.73, 0.71)


def ready_made(fig: Figure, name: str, image, zones, density=1.0, keep=1.0, whole=False, hide=True):
    """Something from MakeHuman's wardrobe; `zones` says what of it takes which dye."""
    v, f, fu, uv, refs, w, gone = mh.garment(name, fig.base * 10)
    v = v / 10
    weights = (fig.w[refs] * w[..., None]).sum(1)
    weights /= np.maximum(weights.sum(1, keepdims=True), 1e-9)
    if hide:
        fig.hidden[gone] = True
    part = Part(
        name, v, f, uv, fu, weights, np.zeros(len(f), int), None, image, density, keep, whole
    )
    part.zone = zones(part) if callable(zones) else np.full(len(f), zones)
    fig.parts.append(part)
    return part


def shirt_and_trousers(fig, name, belt=False, jacket=False):
    """Shirt above and trousers below, each to be dyed: told apart by island of the texture."""
    from itahari_pipeline.figures import charts

    def zones(part):
        label = charts(part)
        y = part.v[part.f].mean(1)[:, 1]
        hip = part.w[part.f].sum(1)
        out = np.zeros(len(part.f), int)
        for c in range(label.max() + 1):
            on = label == c
            legs = hip[on][:, [mh.BONES.index(b) for b in ("thighL", "thighR", "shinL", "shinR")]]
            out[on] = LOWER if legs.sum() / hip[on].sum() > 0.3 else TOP
            if jacket and y[on].min() > fig.knee:  # pockets of the jacket, not of the jeans
                out[on] = TOP
            if belt and np.ptp(y[on]) < 0.13 and abs(y[on].mean() - fig.hip) < 0.16:
                out[on] = OWN
        return out

    part = ready_made(fig, name, grey(f"{name}_dye.jpg"), zones)  # fmt: skip

    part.name = "clothes"
    return part


def shoes(fig, n: int, colour=(0.2, 0.17, 0.15)):
    im = np.asarray(picture(f"outfit_shoes0{n}.jpg").convert("RGB"), np.float32) / 255
    if colour is not None:
        g = im.mean(2, keepdims=True)
        im = np.clip(g / max(np.percentile(g, 90), 0.05), 0, 1.3) * np.asarray(colour)
    ready_made(
        fig,
        f"shoes_shoes0{n}",
        Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8)),
        OWN,
        density=0.8,
        keep=0.7,
    )


def sandals(fig, colour=(0.2, 0.13, 0.1)):
    """Chappal: a sole under the foot and a strap over it; the foot stays bare."""
    for s, side in (("L", 1), ("R", -1)):
        foot = mh.BONES.index("foot" + s)
        b = fig.base[: mh.BODY][fig.w[: mh.BODY, foot] > 0.6]
        low = b[b[:, 1] < 0.03]
        z0, z1 = low[:, 2].min() - 0.008, low[:, 2].max() + 0.008
        rows, v = 9, []
        for z in np.linspace(z0, z1, rows):
            at = low[np.abs(low[:, 2] - z) < 0.02]
            a, c = at[:, 0].min() - 0.005, at[:, 0].max() + 0.005
            pinch = 0.012 if z in (z0, z1) else 0
            for x, y in (
                (a + pinch, -0.014),
                (a + pinch, 0.002),
                (c - pinch, 0.002),
                (c - pinch, -0.014),
            ):
                v.append((x, y, z))
        v = np.array(v)
        f = grid(rows, 4)
        caps = np.array(
            [
                [0, 1, 2],
                [0, 2, 3],
                [4 * rows - 4, 4 * rows - 2, 4 * rows - 3],
                [4 * rows - 4, 4 * rows - 1, 4 * rows - 2],
            ]
        )
        f = np.concatenate([f, caps])
        w = np.zeros((len(v), len(mh.BONES)))
        w[:, foot] = 1
        uv = np.stack([v[:, 0] * side + v[:, 1], v[:, 2]], 1)
        plain = lambda p, uv: np.tile([*colour, 1.0], (len(p), 1))  # noqa: E731
        fig.parts.append(
            Part(
                f"sole{s}",
                v,
                f,
                uv,
                f.copy(),
                w,
                np.zeros(len(f), int),
                plain,
                density=0.4,
                keep=0.4,
            )
        )
        # Strap: over the arch.
        strap = []
        z = z0 + (z1 - z0) * 0.68
        for dz in (-0.016, 0.016):
            ring = b[np.abs(b[:, 2] - z - dz) < 0.014]
            for t in np.linspace(0, 1, 7):
                x = ring[:, 0].min() + t * np.ptp(ring[:, 0])
                near = ring[np.abs(ring[:, 0] - x) < 0.014]
                strap.append((x, (near[:, 1].max() if len(near) else 0.02) + 0.004, z + dz))
        strap = np.array(strap)
        f = grid(2, 7)
        f = f[:, [0, 2, 1]] if normals(strap, f)[:, 1].sum() < 0 else f
        w = np.zeros((len(strap), len(mh.BONES)))
        w[:, foot] = 1
        fig.parts.append(
            Part(
                f"strap{s}",
                strap,
                f,
                strap[:, [0, 2]],
                f.copy(),
                w,
                np.zeros(len(f), int),
                plain,
                density=0.4,
                keep=0.5,
            )
        )


def face_paint(
    fig: Figure,
    brow="eyebrow001",
    tika=None,
    sindoor=False,
    moustache=None,
    scalp=BLACK,
    stubble=0.0,
    socks=None,
):
    """What is drawn on the skin itself: brows, moustache, tika, the shade of hair at the roots."""
    v, f, fu, uv, *_ = mh.garment(f"eyebrows_{brow}", fig.base * 10)
    v = v / 10
    im = np.asarray(picture(f"eyebrows_{brow}.png").convert("RGBA"), np.float32) / 255
    # The brow cards, sampled as points in space.
    k = np.random.default_rng(3).random((len(f), 60, 2))
    k = np.where(k.sum(2, keepdims=True) > 1, 1 - k, k)
    b = np.stack([1 - k.sum(2), k[..., 0], k[..., 1]], 2)
    pts = np.einsum("fsk,fkd->fsd", b, v[f]).reshape(-1, 3)
    at = np.einsum("fsk,fkd->fsd", b, uv[fu]).reshape(-1, 2)
    px = np.clip((at * [1, -1] + [0, 1]) * [im.shape[1], im.shape[0]], 0, im.shape[1] - 1).astype(
        int
    )
    thick = im[px[:, 1], px[:, 0], 3]
    tree = cKDTree(pts)
    j = _marks(fig)
    locks = [p.v[p.f].mean(1) for p in fig.parts if p.name == "hair"]
    locks = cKDTree(np.concatenate([*locks, *(p.v for p in fig.parts if p.name == "hair")]))
    lip, brow_mid, crown = j["lip"], j["brow"], j["crown"]

    def paint(p, uv):
        d, i = tree.query(p, k=5, distance_upper_bound=0.012)
        ok = np.isfinite(d)
        w = np.where(ok, 1 / np.maximum(d, 4e-4) ** 2, 0)
        hair = (w * np.where(ok, thick[np.minimum(i, len(thick) - 1)], 0)).sum(1) / np.maximum(
            w.sum(1), 1e-9
        )
        hair *= np.clip(1.6 - d.min(1) / 0.006, 0, 1)
        out = np.zeros((len(p), 4))
        out[:, :3] = scalp
        out[:, 3] = np.clip(hair * 1.25, 0, 0.94)
        # Under the hair the skin has its colour, so no gap between two locks shows.
        far, _ = locks.query(p, distance_upper_bound=0.05)
        face = (p[:, 2] > j["eyes"][2] - 0.035) & (p[:, 1] < crown[1] - 0.045)
        roots = np.clip((0.021 - far) / 0.008, 0, 1) * ~face * (p[:, 1] > lip[1])
        out[:, 3] = np.maximum(out[:, 3], roots * 0.96)
        strands = 0.75 + 0.35 * noise(p * [900, 160, 300], 4)
        if moustache:
            q = p - lip
            up = q[:, 1] - 0.0075 + 7.0 * q[:, 0] ** 2
            m = (
                np.clip(1 - np.abs(up) / 0.0062, 0, 1)
                * (np.abs(q[:, 0]) < 0.03)
                * (q[:, 2] > -0.03)
            )
            m *= np.clip((0.031 - np.abs(q[:, 0])) / 0.006, 0, 1)
            m = np.clip(m * 2.2, 0, 1) * strands
            out[:, :3] = np.where((m > out[:, 3])[:, None], moustache, out[:, :3])
            out[:, 3] = np.maximum(out[:, 3], np.clip(m, 0, 0.93))
        if stubble:
            q = p - lip
            jaw = np.clip((0.012 - q[:, 1]) / 0.03, 0, 1) * np.clip((q[:, 2] + 0.09) / 0.04, 0, 1)
            jaw *= p[:, 1] > lip[1] - 0.075
            s = jaw * stubble * (0.8 + 0.4 * noise(p * 800, 6))
            out[:, 3] = np.maximum(out[:, 3], s)
        if tika:
            r = np.linalg.norm((p - brow_mid) * [1, tika[1], 0.4], axis=1)
            m = soft(tika[0] - r, 0.0012)
            out[:, :3] = np.where(m[:, None] > 0.3, (0.62, 0.05, 0.06), out[:, :3])
            out[:, 3] = np.maximum(out[:, 3], m * 0.95)
        if sindoor:
            m = (
                soft(0.0045 - np.abs(p[:, 0]), 0.002)
                * (p[:, 1] > crown[1] - 0.044)
                * (p[:, 2] > crown[2])
            )
            out[:, :3] = np.where(m[:, None] > 0.3, (0.62, 0.07, 0.05), out[:, :3])
            out[:, 3] = np.maximum(out[:, 3], m * 0.9)
        if socks:
            m = soft(socks[0] - p[:, 1]) * (p[:, 1] < 0.6)
            out[:, :3] = np.where(
                m[:, None] > 0.3,
                np.clip(np.asarray(socks[1:]) + 0.04 * noise(p * [300, 30, 300])[:, None], 0, 1),
                out[:, :3],
            )
            out[:, 3] = np.maximum(out[:, 3], m)
        return out

    return paint


def _marks(fig: Figure):
    """Points on the face, found from its shape."""
    head = fig.base[: mh.BODY][fig.w[: mh.BODY, mh.BONES.index("head")] > 0.6]
    mid = head[np.abs(head[:, 0]) < 0.006]
    face = mid[mid[:, 2] > np.percentile(head[:, 2], 60)]
    nose = face[face[:, 2].argmax()]
    j = {
        k: fig.base[i].mean(0)
        for k, i in mh.pack("base.pack")[0]["joints"].items()
        if "eye" in k or "oris" in k
    }
    eyes = (j["eye.L____head"] + j["eye.R____head"]) / 2
    mouth = (j["oris01____tail"] + j["oris05____tail"]) / 2
    z = lambda y: face[np.abs(face[:, 1] - y).argmin(), 2]  # noqa: E731
    lip_y = (nose[1] * 0.42 + mouth[1] * 0.58) - 0.001
    brow_y = eyes[1] + 0.028
    return {
        "lip": np.array([0, lip_y, z(lip_y)]),
        "brow": np.array([0, brow_y, z(brow_y)]),
        "crown": mid[mid[:, 1].argmax()],
        "eyes": eyes,
    }


def bare(fig: Figure, image, paint):
    """The skin that shows, head and hands sharper than the rest."""
    f, fu = fig.f, fig.fu
    show = ~fig.hidden[f].all(1)
    f, fu = f[show], fu[show]
    head = fig.w[f][:, :, [mh.BONES.index("head"), mh.BONES.index("neck")]].sum(2).mean(1) > 0.5
    for name, on, density, keep in (("head", head, 2.6, 2.3), ("skin", ~head, 1.0, 1.0)):
        if not on.any():
            continue
        used, g = np.unique(f[on], return_inverse=True)
        uvs, gu = np.unique(fu[on], return_inverse=True)
        fig.parts.append(
            Part(
                name,
                fig.base[used],
                g.reshape(-1, 3),
                fig.uv[uvs],
                gu.reshape(-1, 3),
                fig.w[used],
                np.full(on.sum(), SKIN),
                paint,
                image,
                density,
                keep,
            )
        )


def eyes(fig: Figure):
    im = np.asarray(picture("eyes_darkbrown.png").convert("RGB"), np.float32) / 255
    im = Image.fromarray((np.clip(im * 0.86, 0, 1) * 255).astype(np.uint8))
    v, f, fu, uv, refs, w, _ = mh.garment("eyes_low-poly", fig.base * 10)
    weights = np.zeros((len(v), len(mh.BONES)))
    weights[:, mh.BONES.index("head")] = 1
    fig.parts.append(
        Part("eyes", v / 10, f, uv, fu, weights, np.zeros(len(f), int), None, im, 2.4, 1.2)
    )


def hair(fig, name, colour=BLACK, keep=2.2, density=1.3):
    image = mh.catalog()[f"hair_{name}"]["diffuse"]
    ready_made(fig, f"hair_{name}", hair_picture(image, colour), OWN, density, keep, whole=True)
    part = fig.parts[-1]
    part.name = "hair"
    # Single loose strands turn into wires when simplified.
    n = len(part.v)
    a, b = part.f[:, [0, 1]].ravel(), part.f[:, [1, 2]].ravel()
    _, lock = connected_components(coo_matrix((np.ones(len(a)), (a, b)), (n, n)), directed=False)
    side = part.v[part.f]
    area = np.linalg.norm(np.cross(side[:, 1] - side[:, 0], side[:, 2] - side[:, 0]), axis=1)
    size = np.bincount(lock[part.f[:, 0]], area, n)
    leave_out(part, size[lock[part.f[:, 0]]] < 0.012 * area.sum())


# ---------------------------------------------------------------------------- local dress


def sari(fig: Figure, border=(0.72, 0.52, 0.16), motif=True):
    """Blouse, the wrapped length with its pleats, and the end of it over the left shoulder."""

    def woven(p, uv):
        return cloth(p, uv, 0.86, 0.04, 3)

    bust = fig.j["chest"][1] + 0.01
    top(fig, 0.42, bust - 0.035, 0.006, LOWER, woven, name="blouse", drop=0.42, r=0.092)
    low, high = 0.022, fig.waist + 0.005
    ys = np.concatenate([np.linspace(high, fig.hip, 6), np.linspace(fig.hip - 0.06, low, 11)])

    def pleats(phi, y):
        front = np.exp(-((phi - 0.12) ** 2) / 0.12)
        down = np.clip((high - y) / (high - low), 0, 1)
        return front * (0.010 * np.sin(phi * 34) + 0.012) * (0.35 + down) + 0.014 * down

    def wrap(p, uv):
        c = cloth(p, uv, 0.88, 0.05, 5)
        phi = np.arctan2(p[:, 0], p[:, 2])
        front = np.exp(-((phi - 0.12) ** 2) / 0.12)
        c[:, :3] *= (1 - 0.13 * front * (0.5 + 0.5 * np.sin(phi * 34 + 0.9)))[:, None]
        # The wrap pulls up towards the hip: long slanting creases.
        slant = np.sin((p[:, 1] * 16 + phi * 2.2) * 2.4 + 2 * noise(p * 5, 8))
        c[:, :3] *= (1 + 0.035 * slant * (1 - front))[:, None]
        if motif:
            m = flowers(uv, 0.075, 0.011, 50) * (p[:, 1] > low + 0.12)
            c[:, :3] = c[:, :3] * (1 - m[:, None]) + np.asarray(border) * m[:, None]
        edge = p[:, 1] - low
        band = soft(0.062 - edge) * soft(edge - 0.006) - 0.75 * soft(0.05 - edge) * soft(
            edge - 0.018
        )
        band += (
            0.6
            * soft(0.0035 - np.abs(((edge * 60) % 1 - 0.5) / 60), 0.002)
            * soft(0.05 - edge)
            * soft(edge - 0.018)
        )
        band = np.clip(band, 0, 1)[:, None]
        c[:, :3] = c[:, :3] * (1 - band) + np.asarray(border) * band
        return c

    rings(fig, "skirt", ys, 0.12, 0.012, TOP, wrap, seg=56, flare=pleats, keep=1.1)
    fig.hidden |= (
        (fig.base[:, 1] < high - 0.04)
        & (fig.base[:, 1] > 0.12)
        & (fig.w[:, [mh.BONES.index(b) for b in ("handL", "handR", "foreL", "foreR")]].sum(1) < 0.1)
    )

    def pallu(p, uv):
        c = cloth(p, uv, 0.9, 0.06, 9)
        x = np.abs(uv[:, 0]) / np.abs(uv[:, 0]).max()
        c[:, :3] *= (1 - 0.1 * (0.5 + 0.5 * np.sin(uv[:, 0] * 160 + 2 * noise(p * 6))))[:, None]
        end = uv[:, 1].max() - uv[:, 1]
        band = np.maximum(
            soft(x - 0.9, 0.02), soft(0.16 - end) * (0.45 + 0.55 * (np.sin(end * 190) > 0))
        )
        band = band[:, None] * 0.95
        c[:, :3] = c[:, :3] * (1 - band) + np.asarray(border) * band
        return c

    s, neck = fig.height / 1.6, fig.j["neck"][1]
    x = fig.j["armL"][0] * 0.62
    drape(
        fig, "pallu",
        [
            ("front", -0.095 * s, high - 0.03, 0.2, -0.3),
            ("front", -0.072 * s, high + 0.045 * s, 0.25, -0.45),
            ("front", -0.04 * s, high + 0.12 * s, 0.29, -0.5),
            ("front", -0.005 * s, high + 0.19 * s, 0.29, -0.52),
            ("front", 0.035 * s, neck - 0.135 * s, 0.25, -0.5),
            ("front", x * 0.85, neck - 0.065 * s, 0.17, -0.3),
            ("top", x, 0.035, 0.125, -0.1),
            ("top", x, -0.01, 0.11, 0.0),
            ("top", x, -0.05, 0.12, 0.0),
            ("back", x * 0.95, neck - 0.075 * s, 0.17, 0.0),
            ("back", x * 0.8, neck - 0.19 * s, 0.22, 0.0),
            ("back", x * 0.65, neck - 0.33 * s, 0.26, 0.0),
            ("back", x * 0.55, neck - 0.5 * s, 0.29, 0.0),
            ("back", x * 0.5, neck - 0.68 * s, 0.31, 0.0),
            ("back", x * 0.45, neck - 0.84 * s, 0.32, 0.0),
        ],
        TOP, pallu, across=17, lift=0.018, pleat=0.006, two_sided=True, keep=1.4,
    )  # fmt: skip
    clear(fig.parts[-1], [p for p in fig.parts if p.name in ("blouse", "skirt")], 0.02, 5)
    tuck(next(p for p in fig.parts if p.name == "blouse"), fig.parts[-1])


def tunic(
    fig,
    sleeve,
    hem,
    paint,
    ease=0.016,
    slack=0.07,
    puff=0.012,
    zone=TOP,
    drop=0.5,
    r=0.085,
    flare=0.025,
):
    """Kurta or daura: close at the shoulders, falling from the bust to `hem`."""
    split = fig.j["chest"][1] - 0.045
    top(fig, sleeve, split - 0.02, puff, zone, paint, name="tunic", drop=drop, r=r)
    ys = np.concatenate([np.linspace(split, fig.hip, 8), np.linspace(fig.hip - 0.05, hem, 7)])

    def swing(phi, y):
        down = np.clip((fig.hip + 0.05 - y) / 0.4, 0, 1)
        return flare * down * (0.75 + 0.3 * np.cos(phi * 5 + 1)) + 0.002 * np.sin(phi * 3 + y * 9)

    def slit(p):
        """Open at the sides below the hip, as every kurta is."""
        off = np.abs(np.abs(np.arctan2(p[:, 0], p[:, 2])) - np.pi / 2) * 0.16
        return np.maximum(off - 0.05 * (fig.hip - 0.02 - p[:, 1]), p[:, 1] - fig.hip + 0.02)

    def dye(p, uv):
        c = paint(p, uv)
        c[:, :3] *= (1 - 0.2 * np.exp(-(((slit(p) - 0.008) / 0.003) ** 2)) * (p[:, 1] < fig.hip))[
            :, None
        ]
        return c

    part = rings(
        fig,
        "tunic skirt",
        ys,
        slack,
        ease,
        zone,
        dye,
        seg=48,
        flare=swing,
        legs=1.0,
        two_sided=True,
    )
    cut(part, slit)
    arms = fig.w[
        :, [mh.BONES.index(b) for b in ("armL", "armR", "foreL", "foreR", "handL", "handR")]
    ].sum(1)
    for p in fig.parts:
        if p.name == "trousers":
            leave_out(p, p.v[p.f][:, :, 1].min(1) > hem + 0.045)
    fig.hidden |= (fig.base[:, 1] < split) & (fig.base[:, 1] > hem + 0.1) & (arms < 0.1)


def kurta(
    fig: Figure, shawl="both", pattern="flowers", long=0.36, sleeve=0.72, trim=(0.72, 0.52, 0.2)
):
    neck = fig.j["neck"]

    def dye(p, uv):
        c = cloth(p, uv, 0.86, 0.055, 11)
        if pattern == "flowers":
            m = flowers(uv, 0.05, 0.014, 60)[:, None] * 0.85
            c[:, :3] = c[:, :3] * (1 - m) + np.asarray(trim) * m
        elif pattern == "stripes":
            on_body = np.clip(1 - fig.along_arm(p) / 0.06, 0, 1)
            c[:, :3] *= (1 - 0.3 * on_body * (np.sin(np.arctan2(p[:, 0], p[:, 2]) * 60) > 0.55))[
                :, None
            ]
        # Embroidered yoke, cuffs and hem.
        q = p - neck
        yoke = (q[:, 2] > 0) & (np.abs(q[:, 0]) < 0.035) & (q[:, 1] > -0.24)
        weave = 0.5 + 0.5 * np.sin(q[:, 1] * 420) * np.sin(q[:, 0] * 420)
        cuff = np.abs(fig.along_arm(p) - sleeve + 0.045) < 0.03
        line = (yoke | cuff | (np.abs(p[:, 1] - hem - 0.028) < 0.018)) * (0.35 + 0.6 * weave)
        c[:, :3] = c[:, :3] * (1 - line[:, None]) + np.asarray(trim) * line[:, None]
        return c

    hem = fig.knee + (0.5 - long) * 0.35
    ankle = fig.j["footL"][1] + 0.018
    trousers(
        fig,
        ankle,
        lambda p: 0.012 + 0.014 * np.clip((p[:, 1] - 0.12) / 0.5, 0, 1),
        LOWER,
        lambda p, uv: cloth(p, uv, 0.88, 0.07, 15),
    )
    tunic(fig, sleeve, hem, dye)
    s, n = fig.height / 1.6, neck[1]
    x = fig.j["armL"][0] * 0.66

    def light(p, uv):
        c = cloth(p, uv, 0.92, 0.07, 19)
        c[:, :3] *= (1 - 0.12 * (0.5 + 0.5 * np.sin(uv[:, 0] * 190 + 2 * noise(p * 7))))[:, None]
        end = np.minimum(uv[:, 1].max() - uv[:, 1], uv[:, 1])
        band = (soft(0.045 - end) * 0.7)[:, None]
        c[:, :3] = c[:, :3] * (1 - band) + np.asarray(trim) * band
        return c

    def over(q):
        return [
            ("top", q, 0.03, 0.1, 0.0),
            ("top", q, -0.012, 0.1, 0.0),
            ("top", q, -0.05, 0.105, 0.0),
        ]

    def down(q, many):
        return [
            ("back", q, n - (0.075 + 0.125 * k) * s, 0.13 + 0.008 * k, 0.0) for k in range(many)
        ]

    if shawl == "both":
        bow = [
            ("front", q * x, n - (0.18 - 0.115 * q * q) * s, 0.12, np.arctan(-q * 0.9) + np.pi / 2)
            for q in (-0.95, -0.72, -0.45, -0.15, 0.15, 0.45, 0.72, 0.95)
        ]  # noqa: E501
        path = down(-x, 6)[::-1] + over(-x)[::-1] + bow + over(x) + down(x, 6)
    else:
        path = (
            [("front", x * 0.95, n - (0.07 + 0.12 * k) * s, 0.135, 0.0) for k in range(5)][::-1]
            + over(x)
            + down(x, 6)
        )  # noqa: E501
    if shawl:
        drape(
            fig,
            "shawl",
            path,
            LOWER,
            light,
            across=7,
            lift=0.012,
            pleat=0.007,
            two_sided=True,
            keep=1.5,
        )
        clear(fig.parts[-1], [p for p in fig.parts if p.name.startswith("tunic")], 0.015, 3)


def daura(fig: Figure):
    """Daura suruwal: crossed over in front and tied, waistcoat above it."""

    def dye(p, uv):
        c = cloth(p, uv, 0.9, 0.05, 23)
        q = p - fig.j["neck"]
        line = np.abs(q[:, 0] - 0.055 - 0.16 * np.clip(-q[:, 1] - 0.05, 0, 0.35)) * (
            q[:, 2] > 0
        ) + (q[:, 2] <= 0)
        c[:, :3] *= (1 - 0.3 * np.exp(-((line / 0.003) ** 2)))[:, None]
        return c

    trousers(
        fig,
        fig.j["footL"][1] + 0.01,
        lambda p: 0.012 + 0.018 * np.clip((p[:, 1] - 0.2) / 0.5, 0, 1),
        LOWER,
        lambda p, uv: cloth(p, uv, 0.9, 0.08, 27),
    )
    tunic(fig, 0.95, fig.knee + 0.17, dye, ease=0.02, flare=0.022, drop=0.85, r=0.074)
    waistcoat(fig)


def waistcoat(fig: Figure, colour=(0.19, 0.175, 0.16)):
    n = fig.j["neck"]
    hem = fig.hip + 0.03

    def edges(p):
        q = p - n
        gap = 0.012 + 0.32 * np.clip(q[:, 1] + 0.24, 0, 1) + 0.12 * np.clip(-q[:, 1] - 0.36, 0, 1)
        front = np.abs(q[:, 0]) - gap + 4 * np.clip(-q[:, 2], 0, 1)
        collar = np.linalg.norm(q - [0, 0.035, 0.0], axis=1) - 0.088
        return np.minimum.reduce([front, collar, 0.075 - 0.6 * fig.along_arm(p), p[:, 1] - hem])

    def dye(p, uv):
        c = cloth(p, uv, 0.9, 0.06, 31)
        g = c[:, :3].mean(1) + 0.09 * noise(uv * [900, 900], 5)
        c[:, :3] = g[:, None] * np.asarray(colour)
        q = p - n
        edge = edges(p)
        c[:, :3] *= (1 + 0.5 * np.exp(-(((edge - 0.008) / 0.0014) ** 2)))[:, None]
        # Three buttons and a breast pocket with a pen in it.
        for k in range(3):
            b = np.hypot(q[:, 0] - 0.024, q[:, 1] + 0.27 + 0.075 * k) - 0.006
            c[:, :3] = np.where(
                (b < 0)[:, None] & (q[:, 2] > 0)[:, None], (0.45, 0.4, 0.32), c[:, :3]
            )
        return c

    top_ = top(fig, 0.12, hem, 0.024, OWN, dye, name="waistcoat", neck_hem=False)
    top_.paint = dye
    clear(top_, [p for p in fig.parts if p.name.startswith("tunic")], 0.011)
    cut(top_, edges)
    top_.two_sided = True


def cap(fig: Figure, lift=0.082, paint=None, tilt=0.014, fold=True):
    """Dhaka topi: fits the head above the brows, taller on one side, creased along the top."""
    m = _marks(fig)
    head = fig.base[: mh.BODY][fig.w[: mh.BODY, mh.BONES.index("head")] > 0.6]
    line = m["brow"][1] + 0.036
    at = head[(np.abs(head[:, 1] - line) < 0.012)]
    c = np.array([0, 0, (at[:, 2].max() + at[:, 2].min()) / 2])
    a, b = np.abs(at[:, 0]).max() + 0.012, np.ptp(at[:, 2]) / 2 + 0.012
    crown = m["crown"][1]
    seg, rows = 28, []
    phi = np.linspace(0, 2 * np.pi, seg + 1)
    high = crown - line + 0.024
    levels = [
        (0.0, 1.0),
        (0.3, 1.0),
        (0.62, 0.965),
        (0.9, 0.9),
        (1.0, 0.8),
        (0.985, 0.55),
        (0.95, 0.25),
        (0.93, 0.0),
    ]
    for h, r in levels:
        x, z = a * r * np.sin(phi), b * r * np.cos(phi)
        y = line - 0.012 * np.cos(phi) * -1 * (h == 0) + h * (high + tilt * x / a + 0.01 * z / b)
        if fold and h > 0.9:
            y = y - 0.016 * np.exp(-((x / 0.02) ** 2))
        rows.append(np.stack([x, y, z + c[2] - 0.004 * h], 1))
    v = np.concatenate(rows)
    uv = np.stack(
        [
            np.tile(phi * 0.09, len(levels)),
            np.repeat(np.cumsum([0, 0.03, 0.035, 0.03, 0.015, 0.02, 0.025, 0.02]), seg + 1),
        ],
        1,
    )
    w = np.zeros((len(v), len(mh.BONES)))
    w[:, mh.BONES.index("head")] = 1
    f = grid(len(levels), seg + 1)
    n = normals(v, f)
    if (n * (v - c - [0, line, 0])).sum() < 0:
        f = f[:, [0, 2, 1]]

    def dhaka(p, uv):
        """Handwoven dhaka: rows of steps and diamonds in red, orange, black and white."""
        q = uv / 0.0042
        i, j = np.floor(q).astype(int).T
        row = j // 5
        step = (np.abs((i + row * 3) % 10 - 5) + np.abs(j % 5 - 2)) % 5
        palette = np.array(
            [
                (0.55, 0.12, 0.16),
                (0.82, 0.76, 0.66),
                (0.12, 0.1, 0.13),
                (0.78, 0.36, 0.14),
                (0.6, 0.15, 0.2),
            ]
        )  # noqa: E501
        k = np.where(row % 3 == 1, (step + 2) % 5, step)
        col = palette[k] * (0.92 + 0.1 * noise(uv * 900))[:, None]
        return np.concatenate([col, np.ones((len(p), 1))], 1)

    fig.parts.append(
        Part(
            "topi",
            v,
            f,
            uv,
            f.copy(),
            w,
            np.zeros(len(f), int),
            paint or dhaka,
            density=1.6,
            keep=1.2,
            two_sided=True,
        )
    )
    return line


def school_bag(fig: Figure, colour=(0.16, 0.2, 0.36)):
    from itahari_pipeline.tailor import Surface

    s = fig.height / 1.6
    n = fig.j["neck"][1]
    surf = Surface(fig)
    mid = n - 0.215 * s
    size = np.array([0.145, 0.2, 0.075]) * s
    back = -surf.at("back", 0.0, mid) - size[2] * 0.8
    u, t = np.meshgrid(np.linspace(-np.pi, np.pi, 25), np.linspace(-np.pi / 2, np.pi / 2, 13))
    p = lambda a, e: np.sign(a) * np.abs(a) ** e  # noqa: E731
    v = np.stack(
        [
            p(np.cos(t), 0.45) * p(np.sin(u), 0.5),
            p(np.sin(t), 0.5),
            p(np.cos(t), 0.45) * p(np.cos(u), 0.6),
        ],
        2,
    )  # noqa: E501
    v = v.reshape(-1, 3) * size + [0, mid, back]
    uv = np.stack([u.ravel() * 0.09, t.ravel() * 0.14], 1)
    w = np.zeros((len(v), len(mh.BONES)))
    w[:, mh.BONES.index("chest")] = 0.75
    w[:, mh.BONES.index("spine")] = 0.25
    f = grid(13, 25)
    f = f[:, [0, 2, 1]] if (normals(v, f) * (v - [0, mid, back])).sum() < 0 else f

    def canvas(p, uv):
        g = 1 + 0.12 * noise(p * 30, 2) + 0.08 * noise(uv * 700, 3)
        c = np.asarray(colour) * g[:, None]
        q = (p - [0, mid, back]) / size
        pocket = np.maximum(np.abs(q[:, 0]) - 0.72, np.abs(q[:, 1] + 0.36) - 0.42)
        zip_ = np.minimum(np.abs(pocket) * 0.1, np.abs(q[:, 1] - 0.45 + 0.25 * q[:, 0] ** 2) * 0.12)
        near = (q[:, 2] < 0) * np.exp(-((zip_ / 0.004) ** 2))
        c = c * (1 - 0.55 * near[:, None])
        c = np.where((pocket < 0)[:, None] & (q[:, 2] < 0)[:, None], c * [1.25, 1.1, 1.0], c)
        return np.concatenate([np.clip(c, 0, 1), np.ones((len(p), 1))], 1)

    fig.parts.append(
        Part("bag", v, f, uv, f.copy(), w, np.zeros(len(f), int), canvas, density=0.7, keep=0.8)
    )
    x = fig.j["armL"][0] * 0.62

    def dark(p, uv):
        return np.concatenate(
            [np.tile(np.asarray(colour) * 0.75, (len(p), 1)), np.ones((len(p), 1))], 1
        )

    for q in (x, -x):
        drape(
            fig, "strap",
            [
                ("front", q * 1.12, n - 0.3 * s, 0.035, 0.0),
                ("front", q * 1.05, n - 0.2 * s, 0.035, 0.0),
                ("front", q, n - 0.1 * s, 0.035, 0.0),
                ("top", q, 0.03, 0.035, 0.0),
                ("top", q, -0.012, 0.035, 0.0),
                ("top", q, -0.05, 0.035, 0.0),
                ("back", q, n - 0.09 * s, 0.035, 0.0),
            ],
            OWN, dark, across=3, lift=0.01, two_sided=True, density=0.5,
        )  # fmt: skip
        clear(fig.parts[-1], [p for p in fig.parts if p.name in ("top", "clothes")], 0.012, 3)


def school_shirt(fig: Figure, hem):
    n = fig.j["neck"]

    def dye(p, uv):
        c = cloth(p, uv, 0.93, 0.045, 41)
        q = p - n
        front = q[:, 2] > 0
        c[:, :3] *= (1 - 0.14 * np.exp(-(((np.abs(q[:, 0]) - 0.013) / 0.0016) ** 2)) * front)[
            :, None
        ]
        tie = np.where(q[:, 1] > -0.045, 0.013, 0.011 + 0.07 * np.clip(-q[:, 1] - 0.045, 0, 0.21))
        m = front & (np.abs(q[:, 0]) < tie) & (q[:, 1] > -0.3 * fig.height / 1.6) & (q[:, 1] < 0.02)
        stripe = (np.sin((q[:, 1] + q[:, 0]) * 190) > 0.82)[:, None]
        c[:, :3] = np.where(
            m[:, None], np.where(stripe, (0.75, 0.62, 0.25), (0.12, 0.15, 0.32)), c[:, :3]
        )
        return c

    top(fig, 0.4, hem, 0.013, TOP, dye, drop=0.8, r=0.072)


def pleated_skirt(fig: Figure, hem):
    high = fig.waist + 0.01

    def pleats(phi, y):
        down = np.clip((high - y) / (high - hem), 0, 1)
        return down * (0.045 + 0.007 * np.sign(np.sin(phi * 20)))

    def dye(p, uv):
        c = cloth(p, uv, 0.88, 0.03, 43)
        phi = np.arctan2(p[:, 0], p[:, 2])
        down = np.clip((high - p[:, 1]) / 0.06, 0, 1)
        saw = (phi * 20 / (2 * np.pi)) % 1
        c[:, :3] *= (1 - down * (0.32 * np.exp(-(((saw - 0.04) / 0.07) ** 2)) + 0.1 * saw))[:, None]
        c[:, 3] = soft(p[:, 1] - hem)
        return c

    ys = np.linspace(high, hem - 0.004, 9)
    rings(fig, "skirt", ys, 0.0, 0.012, LOWER, dye, seg=60, flare=pleats, legs=0.75, two_sided=True)
    fig.hidden |= (fig.base[:, 1] < high - 0.03) & (fig.base[:, 1] > hem + 0.1) & (fig.arm < 0.01)


# ---------------------------------------------------------------------------- who they are

EAST = {"asian": 0.75, "caucasian": 0.2, "african": 0.05}  # Rai, Limbu, Gurung, Tamang faces
HILL = {"caucasian": 0.6, "asian": 0.33, "african": 0.07}
PLAIN = {"caucasian": 0.62, "asian": 0.13, "african": 0.25}  # Tharu, Madhesi


def person(gender, age, mood=1.0, extra=None, **body):
    """A body with a friendly face: a trace of a smile, open eyes."""
    e = "expression/units/caucasian/"
    look = {e + "mouth-corner-puller": 0.34, e + "mouth-elevation": 0.12}
    look |= {e + f"eyebrows-{s}-inner-up": 0.22 for s in ("left", "right")}
    look |= {e + f"eye-{s}-opened-up": 0.25 for s in ("left", "right")}
    look = {k: x * mood for k, x in look.items()}
    base = mh.morph(gender, age, extra=look | (extra or {}), **body)
    base = mh.relax_hands(base) / 10
    base[:, 1] -= base[: mh.BODY, 1].min()
    return Figure(base)


def finish(fig, skin, **marks):
    bare(fig, skin_picture(*skin), face_paint(fig, **marks))
    eyes(fig)
    return fig


def dai():
    """A man in shirt and trousers."""
    f = person(1, 0.56, race=HILL, weight=0.55, muscle=0.45, height=0.5)
    shirt_and_trousers(f, "outfit_male_casualsuit01", belt=True)
    shoes(f, 1, (0.23, 0.15, 0.1))
    hair(f, "short01")
    return finish(f, ("young", "male", 0.42), moustache=BLACK, stubble=0.18)


def bhai():
    """A young man, T-shirt and jeans."""
    f = person(1, 0.46, race=EAST, weight=0.4, muscle=0.5, height=0.48)
    shirt_and_trousers(f, "outfit_male_casualsuit06")
    shoes(f, 3, (0.62, 0.6, 0.57))
    hair(f, "short04")
    return finish(f, ("young", "male", 0.3), brow="eyebrow006")


def kaka():
    """An older man with a belly, shirt over his trousers, greying."""
    f = person(
        1,
        0.7,
        race=PLAIN,
        weight=0.74,
        muscle=0.42,
        height=0.45,
        extra={"stomach/stomach-tone-decr": 0.5},
    )  # noqa: E501
    shirt_and_trousers(f, "outfit_male_casualsuit03")
    shoes(f, 1, (0.16, 0.13, 0.11))
    hair(f, "short01", GREYING)
    return finish(
        f,
        ("middleage", "male", 0.55),
        moustache=(0.3, 0.29, 0.28),
        scalp=(0.2, 0.18, 0.17),
        stubble=0.3,
    )  # noqa: E501


def winter():
    """A man in a jacket."""
    f = person(1, 0.53, race=PLAIN, weight=0.48, muscle=0.5, height=0.55)
    shirt_and_trousers(f, "outfit_male_casualsuit05", jacket=True)
    shoes(f, 4, (0.2, 0.19, 0.19))
    hair(f, "short03")
    return finish(f, ("young", "male", 0.52), stubble=0.35)


def didi():
    """A woman in a sari."""
    f = person(0, 0.6, race=HILL, weight=0.6, muscle=0.4, height=0.46)
    hair(f, "rehmanpolanski_hair_bun_brown")
    sari(f)
    sandals(f)
    return finish(f, ("middleage", "female", 0.52), tika=(0.0058, 1.0), sindoor=True)


def aama():
    """An older woman in a plain cotton sari."""
    f = person(0, 0.78, race=EAST, weight=0.62, muscle=0.35, height=0.38)
    hair(f, "elvs_reverse_french_braid_bun", GREYING)
    sari(f, border=(0.5, 0.2, 0.16), motif=False)
    sandals(f, (0.3, 0.2, 0.15))
    return finish(f, ("old", "female", 0.5), tika=(0.006, 0.55), scalp=(0.24, 0.22, 0.21))


def bahini():
    """A young woman in kurta suruwal, shawl over both shoulders."""
    f = person(0, 0.47, race=HILL, weight=0.45, muscle=0.4, height=0.5)
    hair(f, "braid01")
    kurta(f)
    sandals(f, (0.35, 0.12, 0.14))
    return finish(f, ("young", "female", 0.5), tika=(0.0042, 1.0))


def bhauju():
    """A woman in a plainer kurta, shawl over one shoulder."""
    f = person(0, 0.56, race=PLAIN, weight=0.58, muscle=0.4, height=0.47)
    hair(f, "elvs_french_braid_variation")
    kurta(f, shawl="one", pattern="stripes", long=0.55, sleeve=0.9, trim=(0.62, 0.3, 0.14))
    sandals(f)
    return finish(f, ("middleage", "female", 0.62), tika=(0.0045, 1.0), sindoor=True)


def nani():
    """A young woman in T-shirt and jeans."""
    f = person(0, 0.45, race=EAST, weight=0.42, muscle=0.45, height=0.5)
    shirt_and_trousers(f, "outfit_female_casualsuit01")
    shoes(f, 3, (0.66, 0.62, 0.6))
    hair(f, "ponytail01")
    return finish(f, ("young", "female", 0.36))


def schoolboy():
    f = person(1, 0.27, race=HILL, weight=0.45, height=0.5)
    shirt_and_trousers(f, "outfit_male_casualsuit01", belt=True)
    shoes(f, 1, (0.09, 0.085, 0.085))
    hair(f, "short01")
    school_bag(f)
    return finish(f, ("young", "male", 0.4))


def schoolgirl():
    f = person(0, 0.27, race=EAST, weight=0.45, height=0.48)
    hair(f, "elvs_double_mh_braid")
    school_shirt(f, f.waist - 0.02)
    pleated_skirt(f, f.knee + 0.01)
    shoes(f, 1, (0.09, 0.085, 0.085))
    school_bag(f, (0.42, 0.16, 0.24))
    return finish(f, ("young", "female", 0.34), socks=(f.knee * 0.72, 0.86, 0.86, 0.84))


def baje():
    """An old man in daura suruwal, waistcoat and dhaka topi."""
    f = person(1, 0.88, race=HILL, weight=0.42, muscle=0.35, height=0.42)
    hair(f, "short01", WHITE)
    daura(f)
    line = cap(f)
    keep = f.parts[0].v[f.parts[0].f][:, :, 1].max(1) < line + 0.012
    f.parts[0].f, f.parts[0].fu, f.parts[0].zone = (
        a[keep] for a in (f.parts[0].f, f.parts[0].fu, f.parts[0].zone)
    )  # noqa: E501
    shoes(f, 1, (0.15, 0.11, 0.09))
    return finish(f, ("old", "male", 0.46), moustache=WHITE, scalp=(0.5, 0.49, 0.47), stubble=0.3)


CAST = {
    "dai": ("man", dai), "bhai": ("man", bhai), "kaka": ("man", kaka), "winter": ("man", winter),
    "didi": ("sari", didi), "aama": ("sari", aama),
    "bahini": ("kurta", bahini), "bhauju": ("kurta", bhauju), "nani": ("kurta", nani),
    "schoolboy": ("pupil", schoolboy), "schoolgirl": ("pupil", schoolgirl),
    "baje": ("elder", baje),
}  # fmt: skip


def make(name: str):
    kind, dress = CAST[name]
    fig = dress()
    im, levels, density = build(fig, SIDE, BUDGETS)
    report = f"{name}: {fig.height:.2f} m, {density:.0f} px/m, " + ", ".join(
        f"{len(x['f'])} triangles / {len(x['v'])} points" for x in levels
    )
    return dict(name=name, kind=kind, height=fig.height, joints=fig.j, levels=levels), im, report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", nargs="*", default=list(CAST))
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    mh.fetch()
    models = []
    with ProcessPoolExecutor(3) as pool:
        for m, im, report in pool.map(make, a.only):
            print(report, flush=True)
            im.save(a.out / f"{m['name']}.webp", quality=80, method=6, exact=True)
            models.append(m)
    write(a.out / "people.bin", models)
    size = sum(p.stat().st_size for p in a.out.iterdir()) / 1e6
    print(f"{len(models)} people, {size:.2f} MB in {a.out}")


if __name__ == "__main__":
    main()
