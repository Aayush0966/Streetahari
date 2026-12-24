"""Clothes that MakeHuman does not have: sari, kurta suruwal and shawl, daura, waistcoat,
dhaka topi, school shirt, skirt and bag. Each is cut from the body it is worn on.

Lengths are metres, y up from the ground, the body looking along +z, its left at +x.
"""

from collections.abc import Callable
from dataclasses import dataclass, field

import numpy as np
from scipy.ndimage import gaussian_filter, grey_closing
from scipy.spatial import ConvexHull, cKDTree

from . import makehuman as mh

# What a passer-by's own colours go on: nothing, the main garment, the second one, the skin.
OWN, TOP, LOWER, SKIN = 0, 1, 2, 3
ARMS = [mh.BONES.index(b) for b in ("armL", "armR", "foreL", "foreR", "handL", "handR")]
LEGS = [mh.BONES.index(b) for b in ("thighL", "thighR", "shinL", "shinR", "footL", "footR")]

Paint = Callable[[np.ndarray, np.ndarray], np.ndarray]


@dataclass
class Part:
    """A piece of a figure. `paint` gives RGBA for points in space and on the cloth (metres)."""

    name: str
    v: np.ndarray
    f: np.ndarray
    uv: np.ndarray
    fu: np.ndarray
    w: np.ndarray
    zone: np.ndarray
    paint: Paint | None = None
    image: object = None  # a PIL picture; `paint` then goes over it
    density: float = 1.0
    keep: float = 1.0  # share of the triangle budget compared with its size
    whole: bool = False  # one chart for the whole picture, e.g. hair with hundreds of strands
    two_sided: bool = False


@dataclass
class Figure:
    base: np.ndarray  # MakeHuman's vertices in metres, feet at y = 0
    parts: list[Part] = field(default_factory=list)
    hidden: np.ndarray | None = None  # skin under clothes

    def __post_init__(self):
        self.w = mh.weights()
        self.j = {k: v / 10 for k, v in mh.joints(self.base * 10).items()}
        self.f, self.fu, self.uv = mh.skin()
        self.hidden = np.zeros(len(self.base), bool)
        body = self.base[: mh.BODY]
        self.height = body[:, 1].max()
        self.torso = np.flatnonzero(
            (self.w[: mh.BODY][:, ARMS].sum(1) < 0.3) & (body[:, 1] < self.j["neck"][1] + 0.02)
        )
        self.n = normals(self.base, self.f)
        trunk = np.isin(self.f, self.torso).all(1)
        real, flat = self.base[self.f[trunk]], self.uv[self.fu[trunk]]
        a = np.linalg.norm(np.cross(real[:, 1] - real[:, 0], real[:, 2] - real[:, 0]), axis=1)
        d, e = flat[:, 1] - flat[:, 0], flat[:, 2] - flat[:, 0]
        b = np.abs(d[:, 0] * e[:, 1] - d[:, 1] * e[:, 0])
        self.metres = float((a.sum() / b.sum()) ** 0.5)  # one unit of the skin's texture
        self.tree = cKDTree(body[self.torso])
        self.hip = self.j["thighL"][1]
        self.knee = self.j["shinL"][1]
        self.waist = self.hip + 0.62 * (self.j["chest"][1] - self.hip)
        # Along each arm: 0 at the shoulder, 1 at the wrist.
        self.arm = np.zeros(len(self.base))
        for s in "LR":
            a, b = self.j["arm" + s], self.j["hand" + s]
            t = (self.base - a) @ (b - a) / ((b - a) @ (b - a))
            near = self.w[:, [mh.BONES.index(p + s) for p in ("arm", "fore", "hand")]].sum(1) > 0.02
            self.arm = np.where(near, np.maximum(self.arm, t), self.arm)

    def along_arm(self, p):
        """0 at the shoulder … 1 at the wrist for points in space, 0 on the body."""
        out = np.zeros(len(p))
        for s in "LR":
            a, b = self.j["arm" + s], self.j["hand" + s]
            t = (p - a) @ (b - a) / ((b - a) @ (b - a))
            far = np.linalg.norm(p - a - np.clip(t, 0, 1)[:, None] * (b - a), axis=1)
            out = np.where(far < 0.13, np.maximum(out, t), out)
        return out


def normals(v, f):
    n = np.zeros_like(v)
    c = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], c)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def noise(p, seed=0):
    """Smooth value noise, −1 … 1."""
    p = np.asarray(p, float)
    i = np.floor(p).astype(int)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = 0
    for corner in range(2 ** p.shape[1]):
        bits = np.array([(corner >> k) & 1 for k in range(p.shape[1])])
        c = i + bits
        h = sum(c[:, k] * m for k, m in enumerate((127.1, 311.7, 74.7)[: p.shape[1]]))
        r = np.modf(np.abs(np.sin(h + seed * 13.7) * 43758.5453))[0]
        out = out + r * np.prod(np.where(bits, f, 1 - f), axis=1)
    return out * 2 - 1


def cloth(p, uv, base=0.9, folds=0.05, seed=0):
    """Plain woven cloth, a little creased: grey, to be dyed."""
    g = np.full(len(p), base)
    g += folds * noise(p * [9, 4, 9], seed) + folds * 0.7 * noise(p * [26, 11, 26], seed + 1)
    g += 0.012 * noise(uv * 400, seed + 2)
    return np.stack([g, g, g, np.ones(len(p))], 1)


def flowers(uv, space=0.045, size=0.012, seed=0):
    """A small five-petalled print, scattered evenly: 0–1. `uv` in metres."""
    q = uv / space
    q = q + [[0.5, 0]] * (np.floor(q[:, 1:]) % 2)
    cell = np.floor(q)
    d = (q - cell - 0.5) * space
    d += 0.12 * space * np.stack([noise(cell * 7.3, seed), noise(cell * 5.1, seed + 1)], 1)
    a = np.arctan2(d[:, 1], d[:, 0]) + 3 * noise(cell * 3.7, seed + 2)
    r = np.linalg.norm(d, axis=1) / (size * (0.72 + 0.28 * np.cos(5 * a)))
    return np.clip((1 - r) * 4, 0, 1)


def near_weights(fig: Figure, p, legs=False):
    """Bone weights borrowed from the nearest skin of the trunk."""
    d, i = fig.tree.query(p, k=6)
    w = (fig.w[fig.torso[i]] / np.maximum(d, 0.004)[..., None]).sum(1)
    w[:, ARMS] = 0
    if not legs:
        w[:, mh.BONES.index("hips")] += w[:, LEGS].sum(1)
        w[:, LEGS] = 0
    return w / w.sum(1, keepdims=True)


def shell(fig: Figure, name, inside, puff, zone, paint, smooth=5, **more) -> Part:
    """A close garment: the skin where `inside`, moved out by `puff` metres and eased."""
    ok = inside(fig.base)
    f = fig.f[ok[fig.f].all(1)]
    fu = fig.fu[ok[fig.f].all(1)]
    used, f = np.unique(f, return_inverse=True)
    f = f.reshape(-1, 3)
    v = fig.base[used]
    n = fig.n[used]
    out = np.broadcast_to(puff(v) if callable(puff) else puff, len(v))
    e = np.unique(np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1), axis=0)
    deg = np.bincount(e.ravel(), minlength=len(v))[:, None]
    p = v + n * out[:, None]
    for _ in range(smooth):
        s = np.zeros_like(p)
        np.add.at(s, e[:, 0], p[e[:, 1]])
        np.add.at(s, e[:, 1], p[e[:, 0]])
        p = p + 0.6 * (s / np.maximum(deg, 1) - p)
        short = np.maximum(0, out * 0.7 - ((p - v) * n).sum(1))
        p = p + n * short[:, None]
    uv_used, fu = np.unique(fu, return_inverse=True)
    part = Part(
        name, p, f, fig.uv[uv_used], fu.reshape(-1, 3), fig.w[used], np.full(len(f), zone), paint
    )
    for k, x in more.items():
        setattr(part, k, x)
    fig.parts.append(part)
    return part


def grid(rows, cols, wrap=False):
    a = np.arange((rows - 1) * (cols - 1)).reshape(rows - 1, cols - 1)
    r, c = np.divmod(a.ravel(), cols - 1)
    i = r * cols + c
    quads = np.stack([i, i + 1, i + cols + 1, i + cols], 1)
    return np.concatenate([quads[:, [0, 2, 1]], quads[:, [0, 3, 2]]])


def rings(fig, name, ys, slack, ease, zone, paint, seg=44, flare=None, legs=1.0, **more) -> Part:
    """Cloth hanging round the body from ys[0] down to ys[-1]. It follows the body where that
    is widest and falls from there; `slack` is how fast it comes in again (metres per metre)."""
    body = fig.base[fig.torso]
    for p in fig.parts:  # whatever is worn under it counts as body
        if p.name in ("trousers", "blouse", "top"):
            body = np.concatenate([body, p.v[p.w[:, ARMS].sum(1) < 0.1]])
    phi = np.linspace(-np.pi, np.pi, seg + 1)  # 0 in front, the seam behind
    way = np.stack([np.sin(phi), np.cos(phi)], 1)
    hips = body[np.abs(body[:, 1] - fig.hip) < 0.03]
    cz = (hips[:, 2].max() + hips[:, 2].min()) / 2
    radius = []
    for y in ys:
        at = body[np.abs(body[:, 1] - max(y, 0.09)) < 0.022][:, [0, 2]] - [0, cz]
        hull = ConvexHull(at)
        # The hull as half planes: how far along each direction until the first is met.
        reach = way @ hull.equations[:, :2].T
        r = np.where(reach > 1e-6, -hull.equations[:, 2] / np.maximum(reach, 1e-6), np.inf).min(1)
        radius.append(r)
    r = np.array(radius)
    r = gaussian_filter(r, (1.0, 1.2), mode=("nearest", "wrap"))
    ease = np.broadcast_to(ease, len(ys))
    out = np.empty_like(r)
    for k, y in enumerate(ys):
        want = r[k] + ease[k]
        out[k] = want if k == 0 else np.maximum(want, out[k - 1] - slack * (ys[k - 1] - y))
    if flare is not None:
        out = out + flare(phi[None, :], np.asarray(ys)[:, None])
    v = np.stack(
        [
            out * way[:, 0],
            np.broadcast_to(np.asarray(ys)[:, None], out.shape),
            out * way[:, 1] + cz,
        ],
        2,
    ).reshape(-1, 3)
    u = np.broadcast_to(phi * out.mean(), out.shape)
    uv = np.stack([u.ravel(), v[:, 1]], 1)
    f = grid(len(ys), seg + 1)
    # The texture is cut in front as well as behind, so no triangle spans the whole of it.
    fu = f.copy()
    left = np.isin(f, np.flatnonzero(np.tile(phi < -1e-6, len(ys)))).any(1)
    fu[left] += len(uv)
    uv = np.concatenate([uv, uv + [10, 0]])
    w = near_weights(fig, v)
    # Below the hips the cloth goes with whichever leg is behind it.
    down = np.clip((fig.hip - v[:, 1]) / (fig.hip - fig.knee), 0, 1)
    low = np.clip((fig.knee - v[:, 1]) / (fig.knee - fig.j["footL"][1]), 0, 1)
    side = np.clip(v[:, 0] / 0.2 + 0.5, 0, 1)
    side = side * side * (3 - 2 * side)
    follow = legs * down
    w *= (1 - follow)[:, None]
    for s, share in (("L", side), ("R", 1 - side)):
        w[:, mh.BONES.index("thigh" + s)] += follow * share * (1 - 0.55 * low)
        w[:, mh.BONES.index("shin" + s)] += follow * share * 0.55 * low
    part = Part(name, v, f, uv, fu, w, np.full(len(f), zone), paint)
    for k, x in more.items():
        setattr(part, k, x)
    fig.parts.append(part)
    return part


def clear(part: Part, under: list[Part], gap: float, rounds=2):
    """Keep a garment outside the ones beneath it."""
    v = np.concatenate([u.v for u in under])
    n = np.concatenate([normals(u.v, u.f) for u in under])
    tree = cKDTree(v)
    for _ in range(rounds):
        d, i = tree.query(part.v, k=4)
        w = 1 / np.maximum(d, 1e-3) ** 2
        w /= w.sum(1, keepdims=True)
        m = (n[i] * w[..., None]).sum(1)
        m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)
        out = ((part.v[:, None] - v[i]) * w[..., None]).sum(1)
        short = np.where(d[:, 0] < 0.09, np.maximum(0, gap - (out * m).sum(1)), 0)
        part.v = part.v + m * short[:, None]


def tuck(under: Part, over: Part, gap=0.01):
    """Press what is beneath a loose cloth in, wherever it would still show through."""
    # Points all over the loose cloth: its corners alone are a hand's breadth apart.
    a, b = np.meshgrid(np.linspace(0, 1, 7), np.linspace(0, 1, 7))
    a, b = a[a + b < 1.001], b[a + b < 1.001]
    mix = np.stack([1 - a - b, a, b], 1)
    points, n, w = (
        np.einsum("kj,ijd->ikd", mix, x[over.f]).reshape(-1, x.shape[1])
        for x in (over.v, normals(over.v, over.f), over.w)
    )
    i = cKDTree(points).query(under.v)[1]
    out = n[i] * np.sign((n[i] * normals(under.v, under.f)).sum(1, keepdims=True) + 1e-9)
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
    off = under.v - points[i]
    high = (off * out).sum(1)
    covered = (np.linalg.norm(off - high[:, None] * out, axis=1) < 0.012) & (abs(high) < 0.09)
    edges = np.sort(np.concatenate([over.f[:, [0, 1]], over.f[:, [1, 2]], over.f[:, [2, 0]]]), 1)
    pairs, count = np.unique(edges, axis=0, return_counts=True)
    p, q = over.v[pairs[count == 1].T]
    rim = (p[:, None] + (q - p)[:, None] * np.linspace(0, 1, 7)[:, None]).reshape(-1, 3)
    inside = cKDTree(rim).query(under.v)[0]
    # Deeper further in: the cloth above is drawn with fewer, flatter triangles.
    gap = gap + 0.014 * np.clip((inside - 0.01) / 0.025, 0, 1)
    under.v = under.v - out * np.where(covered, np.clip(high + gap, 0, 0.045), 0)[:, None]
    # The two move as one, or a swinging arm would push the lower one through.
    along = np.where(covered, np.clip(inside / 0.02, 0, 1), 0)[:, None]
    under.w = under.w * (1 - along) + w[i] * along
    # Well inside its edges nobody sees what is beneath: leave that out altogether.
    hidden = covered & (inside > 0.045)
    seen = ~hidden[under.f].all(1)
    under.f, under.fu, under.zone = under.f[seen], under.fu[seen], under.zone[seen]


def cut(part: Part, field):
    """Scissors: only what lies where `field` is positive stays, with a clean new edge."""
    d = field(part.v)
    s = d[part.f] > 0
    many = s.sum(1)
    whole = many == 3
    out_f, out_u, out_z = [part.f[whole]], [part.fu[whole]], [part.zone[whole]]
    v, uv, w = [part.v], [part.uv], [part.w]
    nv, nu = len(part.v), len(part.uv)
    mixed = np.flatnonzero((many == 1) | (many == 2))
    if len(mixed):
        lone = np.where(many[mixed] == 1, s[mixed].argmax(1), (~s[mixed]).argmax(1))
        turn = (lone[:, None] + np.arange(3)) % 3
        f = np.take_along_axis(part.f[mixed], turn, 1)
        u = np.take_along_axis(part.fu[mixed], turn, 1)
        new_v, new_u = [], []
        for k in (1, 2):
            a, b, ua, ub = f[:, 0], f[:, k], u[:, 0], u[:, k]
            swap = a > b
            a, b = np.where(swap, b, a), np.where(swap, a, b)
            ua, ub = np.where(swap, ub, ua), np.where(swap, ua, ub)
            t = d[a] / (d[a] - d[b])
            new_v.append((a, b, t))
            new_u.append((ua, ub, t))
        a, b, t = (np.concatenate(x) for x in zip(*new_v, strict=True))
        _, at, vi = np.unique(np.stack([a, b], 1), axis=0, return_index=True, return_inverse=True)
        a, b, t = a[at], b[at], t[at][:, None]
        v.append(part.v[a] * (1 - t) + part.v[b] * t)
        w.append(part.w[a] * (1 - t) + part.w[b] * t)
        a, b, t = (np.concatenate(x) for x in zip(*new_u, strict=True))
        _, at, ui = np.unique(np.stack([a, b], 1), axis=0, return_index=True, return_inverse=True)
        a, b, t = a[at], b[at], t[at][:, None]
        uv.append(part.uv[a] * (1 - t) + part.uv[b] * t)
        p, q = vi.reshape(2, -1) + nv
        pu, qu = ui.reshape(2, -1) + nu
        one = many[mixed] == 1
        z = part.zone[mixed]
        for on, tri, tru in (
            (one, (f[:, 0], p, q), (u[:, 0], pu, qu)),
            (~one, (p, f[:, 1], f[:, 2]), (pu, u[:, 1], u[:, 2])),
            (~one, (p, f[:, 2], q), (pu, u[:, 2], qu)),
        ):
            out_f.append(np.stack(tri, 1)[on])
            out_u.append(np.stack(tru, 1)[on])
            out_z.append(z[on])
    part.v, part.uv, part.w = np.concatenate(v), np.concatenate(uv), np.concatenate(w)
    part.f, part.fu, part.zone = (np.concatenate(x) for x in (out_f, out_u, out_z))
    return part


def leave_out(part: Part, gone: np.ndarray):
    """Leave out the triangles that nobody can see."""
    keep = ~gone
    part.f, part.fu, part.zone = part.f[keep], part.fu[keep], part.zone[keep]


class Surface:
    """The clothed body seen from the front, from behind and from above, one value per
    centimetre, for cloth to be laid on. Hollows are bridged, as cloth does."""

    CELL = 0.01

    def __init__(self, fig: Figure, bridge=9):
        layers = [(fig.base, fig.f[fig.w[fig.f[:, 0]][:, ARMS].sum(1) < 0.75])]
        layers += [(p.v, p.f) for p in fig.parts if p.name not in ("hair", "topi")]
        neck = fig.j["neck"][1] + 0.03
        pts = []
        for v, f in layers:
            t = v[f]
            t = t[t[:, :, 1].max(1) < neck]
            for a, b in (
                (1 / 3, 1 / 3),
                (0.1, 0.1),
                (0.8, 0.1),
                (0.1, 0.8),
                (0.45, 0.45),
                (0.45, 0.1),
                (0.1, 0.45),
            ):
                pts.append(t[:, 0] * (1 - a - b) + t[:, 1] * a + t[:, 2] * b)
        p = np.concatenate(pts)
        p = p[np.abs(p[:, 0]) < 0.54]
        self.front = self._field(p[:, 0], p[:, 1], p[:, 2], bridge)
        self.back = self._field(p[:, 0], p[:, 1], -p[:, 2], bridge)
        self.top = self._field(p[:, 0], p[:, 2] + 1, p[:, 1], 5)

    def _field(self, a, b, h, bridge):
        z = np.full((110, 180), -np.inf)
        np.maximum.at(z, (self._cell(a + 0.55), self._cell(b)), h)
        known = np.isfinite(z)
        spot = np.argwhere(known)
        near = cKDTree(spot).query(np.argwhere(~known))[1]
        z[~known] = z[known][near]
        return gaussian_filter(grey_closing(z, (bridge, bridge)), 1.0)

    def _cell(self, a):
        return np.clip((np.asarray(a) / self.CELL).astype(int), 0, 179)

    def at(self, field_, a, b):
        x = np.clip((np.asarray(a) + 0.55) / self.CELL - 0.5, 0, 108.999)
        y = np.clip(np.asarray(b) / self.CELL - 0.5, 0, 178.999)
        i, j = x.astype(int), y.astype(int)
        fx, fy = x - i, y - j
        z = getattr(self, field_)
        return (
            z[i, j] * (1 - fx) * (1 - fy) + z[i + 1, j] * fx * (1 - fy)
            + z[i, j + 1] * (1 - fx) * fy + z[i + 1, j + 1] * fx * fy
        )  # fmt: skip


def drape(fig, name, path, zone, paint, across=9, lift=0.012, pleat=0.0, **more) -> Part:
    """A length of cloth along `path`: rows of (side, x, y or z, width, tilt). 'front' and
    'back' lie on the body at (x, y); 'top' goes over the shoulder at (x, z)."""
    s = Surface(fig)
    keys = np.array([[x, h, width, tilt] for _, x, h, width, tilt in path], float)
    v = []
    hang = None
    for (side, *_), (x, h, width, tilt) in zip(path, keys, strict=True):
        t = np.linspace(-0.5, 0.5, across)
        a = x + t * width * np.cos(tilt)
        b = h + t * width * np.sin(tilt)
        fold = lift + pleat * (0.5 + 0.5 * np.cos(t * np.pi * 2 * 3.5))
        if side == "top":
            v.append(np.stack([a, s.at("top", a, b + 1) + fold, b], 1))
        else:
            z = s.at(side, a, b) + fold
            if side == "back":
                # Behind, it falls straight from the shoulder blades.
                hang = z if hang is None else np.maximum(z, hang - 0.004)
                z = hang
            v.append(np.stack([a, b, z if side == "front" else -z], 1))
    v = np.array(v)
    for _ in range(2):
        v[1:-1] = v[1:-1] * 0.5 + (v[:-2] + v[2:]) * 0.25
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(v.mean(1), axis=0), axis=1))])
    u, r = np.meshgrid(np.linspace(-0.5, 0.5, across), along)
    uv = np.stack([u.ravel() * keys[:, 2].max(), r.ravel()], 1)
    f = grid(len(path), across)
    v = v.reshape(-1, 3)
    # Front and back are seen from outside: turn the triangles that way.
    n = normals(v, f)
    outward = v - [0, 0, fig.j["chest"][2]]
    if (n * outward).sum() < 0:
        f = f[:, [0, 2, 1]]
    part = Part(name, v, f, uv, f.copy(), near_weights(fig, v), np.full(len(f), zone), paint)
    for k, x in more.items():
        setattr(part, k, x)
    fig.parts.append(part)
    return part


# ---------------------------------------------------------------------------- the wardrobe


def neckline(fig, drop=0.55, r=0.082):
    """True where there is cloth: outside a round opening, deeper in front."""
    at = fig.j["neck"] + [0, 0.035, 0.012]

    def cut(p, grow=0.0):
        q = p - at
        q[:, 1] *= np.where(q[:, 2] > 0, drop, 1.0)
        return np.linalg.norm(q, axis=1) - (r + grow)

    return cut


def soft(d, width=0.002):
    """1 where `d` is positive, 0 where negative, with a soft edge."""
    return np.clip(d / width + 0.5, 0, 1)


def top(fig, sleeve, hem, puff, zone, paint, name="top", drop=0.55, r=0.082, neck_hem=True):
    """Shirt, blouse or the upper half of a tunic: sleeves to `sleeve` (1 = wrist), down to y =
    `hem`."""
    collar = neckline(fig, drop, r)
    metres = fig.metres
    trunk = fig.w[:, [mh.BONES.index(b) for b in ("chest", "spine", "hips")]].sum(1)
    legs = fig.w[:, LEGS].sum(1)
    arm = fig.w[:, ARMS].sum(1)

    def inside(v):
        ok = (trunk + arm + legs > 0.35) & (v[:, 1] > hem - 0.05) & (fig.arm < sleeve + 0.13)
        ok &= fig.w[:, [mh.BONES.index(b) for b in ("handL", "handR")]].sum(1) < 0.5
        ok[mh.BODY :] = False
        return ok & (collar(v.copy()) > -0.05)

    def edges(p):
        a = fig.along_arm(p)
        edge = np.minimum(collar(p.copy()), (sleeve - a) * 0.5)
        return np.where(a > 0.12, edge, np.minimum(edge, p[:, 1] - hem))

    def dye(p, uv):
        c = paint(p, uv * metres)
        edge = edges(p)
        if neck_hem:
            c[:, :3] *= (1 - 0.22 * np.exp(-(((edge - 0.012) / 0.0016) ** 2)))[:, None]
        return c

    part = cut(shell(fig, name, inside, puff, zone, dye), edges)
    covered = (
        inside(fig.base)
        & (collar(fig.base.copy()) > 0.02)
        & (fig.arm < sleeve - 0.08)
        & (fig.base[:, 1] > hem + 0.03)
    )
    fig.hidden |= covered
    return part


def trousers(fig, ankle, puff, zone, paint, rise=0.0):
    """Suruwal: loose at the thigh, narrow at the ankle."""
    legs = fig.w[:, LEGS].sum(1) + fig.w[:, mh.BONES.index("hips")]
    waist = fig.hip + 0.09 + rise

    def inside(v):
        ok = (legs > 0.5) & (v[:, 1] < waist) & (v[:, 1] > ankle - 0.055)
        ok[mh.BODY :] = False
        return ok

    part = shell(fig, "trousers", inside, puff, zone, paint, smooth=8)
    cut(part, lambda p: p[:, 1] - ankle)
    fig.hidden |= inside(fig.base) & (fig.base[:, 1] > ankle + 0.035)
    return part
