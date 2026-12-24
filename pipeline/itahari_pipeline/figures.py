"""From a dressed figure to what the game loads: one picture per figure, three levels of detail,
soft shade worked out per vertex, seventeen bones."""

import ctypes
import json
import struct

import fast_simplification
import meshoptimizer
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from . import makehuman as mh
from .tailor import Figure, Part, normals

PAD = 3

# The Python wrapper leaves this one's arguments undeclared.
_u32, _f32 = (np.ctypeslib.ndpointer(t, flags="C_CONTIGUOUS") for t in (np.uint32, np.float32))
_size, _any = ctypes.c_size_t, ctypes.c_void_p
_simplify = meshoptimizer._loader.lib.meshopt_simplifyWithAttributes
_simplify.restype = _size
PRUNE, PERMISSIVE = meshoptimizer.SIMPLIFY_PRUNE, 1 << 5
_simplify.argtypes = [
    _u32,
    _u32,
    _size,
    _f32,
    _size,
    _size,
    _f32,
    _size,
    _f32,
    _size,
    _any,
    _size,
    ctypes.c_float,
    ctypes.c_uint,
    _any,
]  # noqa: E501


def charts(part: Part) -> np.ndarray:
    """Which island of the texture each triangle lies on."""
    if part.whole:
        return np.zeros(len(part.f), int)
    n = len(part.uv)
    a = part.fu[:, [0, 1]].ravel(), part.fu[:, [1, 2]].ravel()
    _, label = connected_components(coo_matrix((np.ones(len(a[0])), a), (n, n)), directed=False)
    return np.unique(label[part.fu[:, 0]], return_inverse=True)[1]


def pack_boxes(sizes: np.ndarray, side: int):
    """Skyline packing, tallest first; None when they do not fit in a square."""
    sky = np.zeros(side, int)
    at = np.zeros_like(sizes)
    for i in np.lexsort((-sizes[:, 0], -sizes[:, 1])):
        w, h = sizes[i]
        if w > side:
            return None
        tops = np.lib.stride_tricks.sliding_window_view(sky, w).max(1)
        x = int(tops.argmin())
        if tops[x] + h > side:
            return None
        at[i] = x, tops[x]
        sky[x : x + w] = tops[x] + h
    return at


def _area(p):
    if p.shape[2] == 2:
        a, b = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]
        return np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2
    return np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2


def texture(parts: list[Part], side: int):
    """Lay every island out on one square picture. Returns it and, for each part, its texture
    points on it (one per corner of each triangle)."""
    islands = []
    for k, p in enumerate(parts):
        label = charts(p)
        for c in range(label.max() + 1):
            on = label == c
            q = p.uv[p.fu[on]]
            lo, hi = q.reshape(-1, 2).min(0), q.reshape(-1, 2).max(0)
            ratio = np.sqrt(_area(p.v[p.f[on]]).sum() / max(_area(q).sum(), 1e-12))
            islands.append((k, on, lo, np.maximum(hi - lo, 1e-6), ratio * p.density))
    span = np.array([i[3] * i[4] for i in islands])
    lo, hi = 50.0, 4000.0
    for _ in range(22):
        s = (lo * hi) ** 0.5
        boxes = np.maximum(np.ceil(span * s).astype(int), 2) + 2 * PAD
        at = pack_boxes(boxes, side)
        if at is None:
            hi = s
        else:
            lo, best = s, (boxes, at)
    boxes, at = best
    rgba = np.zeros((side, side, 4))
    filled = np.zeros((side, side), bool)
    corner = [np.zeros((len(p.f), 3, 2)) for p in parts]
    for (k, on, low, size, _), (w, h), (x, y) in zip(islands, boxes, at, strict=True):
        p = parts[k]
        inner = np.array([w - 2 * PAD, h - 2 * PAD])
        t = (p.uv[p.fu[on]] - low) / size  # 0–1 across the island, v upwards
        px = np.stack([t[..., 0], 1 - t[..., 1]], 2) * inner + [x + PAD, y + PAD]
        corner[k][on] = px
        if p.image is not None:
            im = p.image
            grow = size * PAD / inner
            a, b = low - grow, low + size + grow
            box = [a[0] * im.width, (1 - b[1]) * im.height, b[0] * im.width, (1 - a[1]) * im.height]
            box = np.clip(box, 0, [im.width, im.height] * 2)
            tile = im.convert("RGBA").resize(
                (int(w), int(h)), Image.BOX, box=tuple(box), reducing_gap=None
            )
            rgba[y : y + h, x : x + w] = np.asarray(tile) / 255
            filled[y : y + h, x : x + w] = True
        if p.paint is None:
            continue
        # Points in space under each pixel of the island.
        pos = np.zeros((h, w, 3))
        loc = np.zeros((h, w, 2))
        hit = np.zeros((h, w), bool)
        for tri, verts, uvs in zip(px - [x, y], p.v[p.f[on]], p.uv[p.fu[on]], strict=True):
            x0, y0 = np.maximum(np.floor(tri.min(0) - 1).astype(int), 0)
            x1, y1 = np.minimum(np.ceil(tri.max(0) + 1).astype(int), [w, h])
            gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
            m = np.array([tri[1] - tri[0], tri[2] - tri[0]]).T
            det = m[0, 0] * m[1, 1] - m[0, 1] * m[1, 0]
            if abs(det) < 1e-9:
                continue
            dx, dy = gx - tri[0, 0], gy - tri[0, 1]
            b1 = (m[1, 1] * dx - m[0, 1] * dy) / det
            b2 = (m[0, 0] * dy - m[1, 0] * dx) / det
            slack = 0.8 / max(np.sqrt(abs(det)), 0.5)
            ok = (b1 > -slack) & (b2 > -slack) & (b1 + b2 < 1 + slack)
            ok &= ~hit[y0:y1, x0:x1] | ((b1 >= 0) & (b2 >= 0) & (b1 + b2 <= 1))
            if not ok.any():
                continue
            b = np.stack([1 - b1 - b2, b1, b2], 2)[ok]
            ys, xs = np.nonzero(ok)
            pos[y0 + ys, x0 + xs] = b @ verts
            loc[y0 + ys, x0 + xs] = b @ uvs
            hit[y0 + ys, x0 + xs] = True
        c = p.paint(pos[hit], loc[hit])
        view = rgba[y : y + h, x : x + w]
        if p.image is not None:
            view[hit, :3] = view[hit, :3] * (1 - c[:, 3:]) + c[:, :3] * c[:, 3:]
        else:
            view[hit] = c
            filled[y : y + h, x : x + w] |= hit
    # Colour runs on past the edges, so that smaller copies of the picture stay clean.
    solid = filled & (rgba[..., 3] > 0.3)
    near = distance_transform_edt(~solid, return_distances=False, return_indices=True)
    rgba[..., :3] = rgba[near[0], near[1], :3]
    im = Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    return im, [c / side for c in corner], lo


def _blockers(parts: list[Part]):
    """A few thousand triangles that stand for the whole figure."""
    size = np.array([_area(p.v[p.f]).sum() ** 0.5 for p in parts])
    out = []
    for p, share in zip(parts, size / size.sum(), strict=True):
        used, f = np.unique(p.f, return_inverse=True)
        v, f = p.v[used], f.reshape(-1, 3)
        if len(f) > 5000 * share:
            v, f = fast_simplification.simplify(
                v.astype(np.float32), f.astype(np.int32), target_count=int(5000 * share) + 8, agg=5
            )
        out.append(v[f])
    return np.concatenate(out).astype(float)


def shade(parts: list[Part]) -> list[np.ndarray]:
    """How open each vertex is to the sky and street, 0–1, from the other surfaces near it."""
    tri = _blockers(parts).astype(np.float32)
    centre = tri.mean(1)
    c = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    area = np.linalg.norm(c, axis=1) / 2
    n = c / np.maximum(area[:, None] * 2, 1e-12)
    out = []
    for p in parts:
        used = np.unique(p.f)
        vn = normals(p.v, p.f)[used].astype(np.float32)
        eye = p.v[used].astype(np.float32) + vn * 0.006
        blocked = np.zeros(len(eye))
        for start in range(0, len(eye), 400):
            r = slice(start, start + 400)
            d = centre[None] - eye[r, None]
            dist2 = (d * d).sum(2)
            d /= np.sqrt(np.maximum(dist2, 1e-9))[..., None]
            up = np.maximum((d * vn[r, None]).sum(2), 0)
            facing = np.maximum(-(d * n[None]).sum(2), 0)
            far = np.clip(1.5 - np.sqrt(dist2) / 0.3, 0, 1)
            blocked[r] = (area * up * facing * far / (np.pi * dist2 + area)).sum(1)
        open_ = np.ones(len(p.v))
        open_[used] = np.exp(-1.25 * blocked)
        out.append(open_)
    return out


def _alpha(p: Part, pos, uv):
    if p.image is None:
        return p.paint(pos, uv)[:, 3]
    if "A" not in p.image.mode:
        return np.ones(len(pos))
    a = np.asarray(p.image.getchannel("A")) / 255
    x = np.clip(uv[:, 0] * a.shape[1], 0, a.shape[1] - 1).astype(int)
    y = np.clip((1 - uv[:, 1]) * a.shape[0], 0, a.shape[0] - 1).astype(int)
    return a[y, x]


def strip(parts: list[Part], spacing=0.0022, pixel=0.004, margin=0.007):
    """Leave out every triangle that nobody walking by could see: skin under cloth, the inside
    of the mouth, the back of hair cards. The figure is looked at from fifty-odd sides."""
    rng = np.random.default_rng(1)
    pts, owner = [], []
    start = 0
    for p in parts:
        tri = p.v[p.f]
        many = np.maximum(np.ceil(_area(tri) / spacing**2).astype(int), 3)
        i = np.repeat(np.arange(len(tri)), many)
        r = rng.random((len(i), 2))
        r = np.where(r.sum(1, keepdims=True) > 1, 1 - r, r)
        b = np.stack([1 - r.sum(1), r[:, 0], r[:, 1]], 1)[:, :, None]
        pos = (b * tri[i]).sum(1)
        solid = _alpha(p, pos, (b * p.uv[p.fu[i]]).sum(1)) > 0.5
        pts.append(pos[solid])
        owner.append(i[solid] + start)
        start += len(tri)
    pts, owner = np.concatenate(pts), np.concatenate(owner)
    seen = np.zeros(start, bool)
    for up in (-0.25, 0.1, 0.5, 1.1):
        for a in np.arange(14) * 2 * np.pi / 14 + up:
            d = np.array([np.sin(a) * np.cos(up), np.sin(up), np.cos(a) * np.cos(up)])
            x = np.array([np.cos(a), 0, -np.sin(a)])
            y = np.cross(d, x)
            q = np.floor(np.stack([pts @ x, pts @ y], 1) / pixel).astype(int)
            q -= q.min(0)
            cell = q[:, 0] * (q[:, 1].max() + 1) + q[:, 1]
            near = pts @ d
            front = np.full(cell.max() + 1, -9.0)
            np.maximum.at(front, cell, near)
            seen[owner[near > front[cell] - margin]] = True
    start = 0
    for p in parts:
        mine = seen[start : start + len(p.f)]
        start += len(p.f)
        touched = np.zeros(len(p.v), bool)
        touched[p.f[mine]] = True
        keep = touched[p.f].any(1)  # and one more row, for when the cloth moves
        p.f, p.fu, p.zone = p.f[keep], p.fu[keep], p.zone[keep]
    return [p for p in parts if len(p.f)]


def _strays(v, f, less):
    """How far what is left lies from the original, and the other way round (metres)."""
    mix = np.random.default_rng(3).dirichlet((1, 1, 1), 6)
    mix = np.concatenate([np.eye(3), mix, [[1 / 3] * 3]])
    a, b = (np.einsum("ij,kjl->kil", mix, v[x.reshape(-1, 3)]).reshape(-1, 3) for x in (f, less))
    away = cKDTree(b).query(a)[0], cKDTree(a).query(b)[0]
    return sum(np.quantile(d, 0.93) + 0.3 * d.max() for d in away)


def lighter(part: Part, corner, ao, budget: int, seam=None):
    """The part with about `budget` triangles. Only original vertices are used, so texture,
    bones and shade stay exact, and hems and lips stay in line."""
    n = normals(part.v, part.f)
    key = np.stack([part.f.ravel(), part.fu.ravel(), np.repeat(part.zone, 3)], 1)
    _, first, f = np.unique(key, axis=0, return_index=True, return_inverse=True)
    f = f.reshape(-1).astype(np.uint32)
    at = part.f.ravel()[first]
    v = part.v[at]
    out = dict(
        v=v, n=n[at], uv=corner.reshape(-1, 2)[first], w=part.w[at], ao=ao[at], zone=key[first, 2]
    )
    if budget * 3 < len(f):
        size = np.ptp(v, axis=0).max()
        flat = part.uv[part.fu.ravel()[first]]
        ratio = np.sqrt(_area(part.v[part.f]).sum() / max(_area(part.uv[part.fu]).sum(), 1e-12))
        attr = np.concatenate([n[at] * 0.25, flat * ratio / size * 1.0, part.w[at] * 0.12], 1)
        attr = np.ascontiguousarray(attr, np.float32)
        lock = None if seam is None else np.ascontiguousarray(seam[at], np.uint8)
        # Leaving small pieces out can empty a whole shirt, keeping them all can leave spikes:
        # try both ways, and across the seams of the picture, and keep the truest.
        tries = []
        for flags in (0, PRUNE, PERMISSIVE, PRUNE | PERMISSIVE):
            got = np.zeros(len(f), np.uint32)
            count = _simplify(
                got, f, len(f), np.ascontiguousarray(v, np.float32), len(v), 12,
                attr, attr.strides[0], np.ones(attr.shape[1], np.float32), attr.shape[1],
                None if lock is None else lock.ctypes.data, budget * 3, 1e3, flags, None,
            )  # fmt: skip
            if count:
                over = max(0.0, count / (budget * 3) - 1.15)
                tries.append((_strays(v, f, got[:count]) + over * 0.02 * size, got[:count]))
        f = min(tries, key=lambda t: t[0])[1] if tries else f
    used, f = np.unique(f, return_inverse=True)
    return {k: x[used] for k, x in out.items()} | {"f": f.reshape(-1, 3)}


def farthest(part: Part, corner, ao, budget: int):
    """A few hundred triangles for someone across the street. The shape is thinned out whole,
    seams and all; each new triangle then takes its piece of the picture from the nearest one."""
    if len(part.f) <= budget:
        return lighter(part, corner, ao, budget)
    v, f = fast_simplification.simplify(
        part.v.astype(np.float32), part.f.astype(np.uint32), target_count=budget
    )
    f = f.reshape(-1, 3).astype(int)
    pairs = np.concatenate([part.fu[:, [0, 1]], part.fu[:, [1, 2]]])
    size = len(part.uv)
    links = coo_matrix((np.ones(len(pairs)), (pairs[:, 0], pairs[:, 1])), (size, size))
    chart = connected_components(links, directed=False)[1][part.fu[:, 0]]
    mix = np.concatenate([np.eye(3) * 0.94 + 0.02, [[1 / 3] * 3], (1 - np.eye(3)) * 0.46 + 0.03])
    mix /= mix.sum(1, keepdims=True)

    def spread(x):
        return np.einsum("ij,kj...->ki...", mix, x).reshape(-1, *x.shape[2:])

    at, uv, dim = spread(part.v[part.f]), spread(corner), spread(ao[part.f])
    chart, zone = (np.repeat(x, len(mix)) for x in (chart, part.zone))
    centre = v[f].mean(1)
    mid = cKDTree(at).query(centre)[1]
    own = np.repeat(chart[mid], 3)
    points = v[f].reshape(-1, 3)
    near = np.zeros(len(points), int)
    for c in np.unique(own):
        here, there = np.flatnonzero(own == c), np.flatnonzero(chart == c)
        near[here] = there[cKDTree(at[there]).query(points[here])[1]]
    # Pieces of the picture folded far across the cloth would smear: one colour for those.
    scale = np.sqrt(_area(part.v[part.f]).sum() / max(_area_flat(corner).sum(), 1e-12))
    t = uv[near].reshape(-1, 3, 2)
    long = np.linalg.norm(t - np.roll(t, 1, 1), axis=2) * scale
    edge = np.linalg.norm(v[f] - np.roll(v[f], 1, 1), axis=2)
    smear = (long > edge * 2.5 + 0.03).any(1)
    t[smear] = uv[mid[smear], None]
    body = cKDTree(part.v).query(points)[1]
    got = dict(
        v=points, n=normals(part.v, part.f)[body], uv=t.reshape(-1, 2), w=part.w[body],
        ao=dim[near], zone=np.repeat(zone[mid], 3),
    )  # fmt: skip
    key = np.concatenate([got["v"], got["uv"], got["zone"][:, None]], 1).round(5)
    _, first, f = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return {k: x[first] for k, x in got.items()} | {"f": f.reshape(-1, 3)}


def _area_flat(t):
    a, b = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    return np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2


def build(fig: Figure, side: int, budgets: list[int]):
    """The picture and the levels of detail of a dressed figure."""
    parts = strip(fig.parts)
    im, corner, density = texture(parts, side)
    ao = shade(parts)
    size = np.array([_area(p.v[p.f]).sum() ** 0.5 * p.keep for p in parts])
    have = np.array([len(p.f) for p in parts])
    levels = []
    # Where head and body meet they keep the same points, or the neck would show a crack.
    skins = [p for p in parts if p.name in ("head", "skin")]
    both = {tuple(x) for x in np.round(skins[0].v[np.unique(skins[0].f)], 5)}
    both &= {tuple(x) for x in np.round(skins[-1].v[np.unique(skins[-1].f)], 5)}
    seams = [
        np.array([tuple(x) in both for x in np.round(p.v, 5)])
        if any(p is q for q in skins)
        else None
        for p in parts
    ]
    for total in budgets:
        want = np.zeros(len(parts))
        left, open_ = total, np.ones(len(parts), bool)
        for _ in range(6):  # what small parts do not need goes to the others
            share = left * size * open_ / max((size * open_).sum(), 1e-9)
            full = open_ & (share >= have)
            if not full.any():
                want[open_] = share[open_]
                break
            want[full] = have[full]
            left -= have[full].sum()
            open_ &= ~full
        got = [
            lighter(p, c, a, int(k), s) if total > 1000 else farthest(p, c, a, int(k))
            for p, c, a, k, s in zip(parts, corner, ao, want, seams, strict=True)
            if k >= 3
        ]
        shift = np.cumsum([0] + [len(g["v"]) for g in got])
        level = {k: np.concatenate([g[k] for g in got]) for k in got[0] if k != "f"}
        level["f"] = np.concatenate([g["f"] + s for g, s in zip(got, shift, strict=False)])
        levels.append(level)
    return im, levels, density


def write(path, models: list[dict]):
    """people.bin: a small JSON index, then 24 bytes per vertex and 16-bit triangles.

    A vertex: position 3 × u16 within the model's box, what it is dyed with u16; normal 3 × i8,
    shade u8; texture 2 × u16; four bones u8, their weights u8. In the game's axes: facing +x,
    y up, right hand at +z."""
    blob = bytearray()
    index = []

    def turn(p):
        return np.stack([p[:, 2], p[:, 1], -p[:, 0]], 1)

    for m in models:
        v = np.concatenate([turn(level["v"]) for level in m["levels"]])
        low, size = v.min(0), np.ptp(v, axis=0).max()
        entry = {
            "name": m["name"], "kind": m["kind"], "height": round(m["height"], 4),
            "low": low.round(5).tolist(), "size": round(float(size), 5),
            "joints": turn(np.array(list(m["joints"].values()))).round(4).tolist(), "levels": [],
        }  # fmt: skip
        for level in m["levels"]:
            n = len(level["v"])
            row = np.zeros(
                n,
                [
                    ("p", "<u2", 3),
                    ("z", "<u2"),
                    ("n", "i1", 3),
                    ("a", "u1"),
                    ("t", "<u2", 2),
                    ("b", "u1", 4),
                    ("w", "u1", 4),
                ],
            )
            row["p"] = np.clip((turn(level["v"]) - low) / size * 65535 + 0.5, 0, 65535)
            row["z"] = level["zone"]
            nn = turn(level["n"])
            row["n"] = np.round(
                nn / np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9) * 127
            )
            row["a"] = np.round(np.clip(level["ao"], 0, 1) * 255)
            row["t"] = np.clip(level["uv"] * 65535 + 0.5, 0, 65535)
            top = np.argsort(-level["w"], axis=1)[:, :4]
            w = np.take_along_axis(level["w"], top, 1)
            w = np.floor(w / w.sum(1, keepdims=True) * 255 + 0.5).astype(int)
            w[:, 0] += 255 - w.sum(1)
            row["b"], row["w"] = top, w
            entry["levels"].append({"at": len(blob), "vertices": n, "triangles": len(level["f"])})
            blob += row.tobytes()
            blob += level["f"].astype("<u2").tobytes()
            blob += bytes(-len(blob) % 4)
        index.append(entry)
    head = json.dumps({"bones": mh.BONES, "models": index}, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(b"ITPP" + struct.pack("<I", len(head)) + head + blob)
