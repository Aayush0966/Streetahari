"""MakeHuman's body, shapes, clothes and skins (CC0 1.0), as packed by the npm package ara3d-data.

Only the parts released under CC0 are read; the package's motion capture is not used.
Lengths are decimetres, y up, the body looking along +z, its left at +x.
"""

import gzip
import hashlib
import io
import json
import struct
import tarfile
import urllib.request
from functools import cache
from pathlib import Path

import numpy as np

URL = "https://registry.npmjs.org/ara3d-data/-/ara3d-data-1.4.0.tgz"
SHA512 = (
    "aa07c2f18eb3c4506a1e7110a4b3c1c3bee8ae4e7dd95ec83181def941263565"
    "aa0bba8fb0fbed616f15bc578c371907ef23865d199c92e31440bd2ed6e76d19"
)
ROOT = Path(__file__).parent.parent / "data" / "cache" / "ara3d-data-1.4.0"
TYPES = {"Uint32Array": "<u4", "Uint16Array": "<u2", "Uint8Array": "u1", "Float32Array": "<f4"}
BODY = 13380  # vertices of the skin; the rest of the base mesh are helpers


def fetch() -> Path:
    """The package's files, downloaded once."""
    if not (ROOT / "catalog.json").exists():
        with urllib.request.urlopen(URL, timeout=120) as r:
            blob = r.read()
        if hashlib.sha512(blob).hexdigest() != SHA512:
            raise SystemExit(f"{URL} is not the file this script was written for")
        with tarfile.open(fileobj=io.BytesIO(blob)) as tar:
            for m in tar.getmembers():
                name = m.name.removeprefix("package/assets/")
                if not m.isfile() or name == m.name or ".." in name or name.startswith("web/"):
                    continue
                to = ROOT / name
                to.parent.mkdir(parents=True, exist_ok=True)
                to.write_bytes(tar.extractfile(m).read())
    return ROOT


@cache
def pack(name: str):
    b = gzip.decompress((fetch() / name).read_bytes())
    n = struct.unpack("<I", b[4:8])[0]
    head = json.loads(b[8 : 8 + n])
    start = 8 + n + (-n) % 4
    return head["meta"], {
        a["name"]: np.frombuffer(b, TYPES[a["type"]], a["length"], start + a["offset"])
        for a in head["arrays"]
    }


@cache
def catalog() -> dict:
    d = json.loads((fetch() / "catalog.json").read_text())
    kinds = {"outfit": "outfits", "hair": "hair", "shoes": "shoes", "eyebrows": "eyebrows"}
    return {f"{k}_{o['id']}": o["material"] for k, many in kinds.items() for o in d[many]}


def target(name: str):
    """One shape: which vertices move, and how far."""
    meta, a = pack("targets.pack")
    start, n, unit = meta["targets"][name]
    r = slice(start, start + n)
    lo_hi = [a[c + "lo"][r].astype(int) | (a[c + "hi"][r].astype(int) << 8) for c in "xyz"]
    d = np.cumsum(np.stack(lo_hi, 1), 0) & 0xFFFF  # stored as running differences
    return np.cumsum(a["idx"][r].astype(int)), np.where(d > 0x7FFF, d - 0x10000, d) * unit


def _three(v: float, low: str, high: str) -> dict:
    return {low: max(0, 1 - 2 * v), "average": 1 - abs(2 * v - 1), high: max(0, 2 * v - 1)}


def morph(gender, age, muscle=0.5, weight=0.5, height=0.5, proportions=0.6, race=None, extra=None):
    """A body. `gender` 0 woman … 1 man; `age` 0.19 a child of eleven, 0.5 grown up, 1 very old."""
    names = pack("targets.pack")[0]["targets"]
    v = pack("base.pack")[1]["positions"].reshape(-1, 3).astype(float).copy()
    race = race or {"caucasian": 0.6, "asian": 0.25, "african": 0.15}
    child = min(1, max(0, (0.5 - age) / 0.3125))
    ages = {
        "child": child,
        "young": 1 - child if age < 0.5 else 2 - 2 * age,
        "old": max(0, 2 * age - 1),
    }
    mixed: dict[str, float] = {}

    def add(name, w):
        if abs(w) > 1e-4 and name in names:
            mixed[name] = mixed.get(name, 0) + w

    for g, gw in (("female", 1 - gender), ("male", gender)):
        for a, aw in ages.items():
            for r, rw in race.items():
                add(f"macrodetails/{r}-{g}-{a}", gw * aw * rw)
            for m, mw in _three(muscle, "min", "max").items():
                for f, fw in _three(weight, "min", "max").items():
                    w = gw * aw * mw * fw
                    who = f"{g}-{a}-{m}muscle-{f}weight"
                    add(f"macrodetails/universal-{who}", w)
                    add(f"macrodetails/height/{who}-maxheight", w * max(0, 2 * height - 1))
                    add(f"macrodetails/height/{who}-minheight", w * max(0, 1 - 2 * height))
                    ideal = f"macrodetails/proportions/{who}"
                    add(f"{ideal}-idealproportions", w * max(0, 2 * proportions - 1))
                    add(f"{ideal}-uncommonproportions", w * max(0, 1 - 2 * proportions))
    for name, w in (extra or {}).items():
        if name not in names:
            raise KeyError(name)
        add(name, w)
    for name, w in mixed.items():
        i, d = target(name)
        v[i] += d * w
    return v


def triangles(sizes, verts, uvs):
    """Quads and triangles cut into triangles: their corners' vertices and texture points."""
    start = np.concatenate([[0], np.cumsum(sizes.astype(int))]).astype(int)[:-1]
    q = start[sizes == 4]
    c = np.concatenate([np.stack([start, start + 1, start + 2], 1), np.stack([q, q + 2, q + 3], 1)])
    return verts[c].astype(int), uvs[c].astype(int)


@cache
def skin():
    a = pack("base.pack")[1]
    f, fu = triangles(np.full(len(a["faceVerts"]) // 4, 4), a["faceVerts"], a["faceUVs"])
    return f, fu, a["uvs"].reshape(-1, 2).astype(float)


def garment(name: str, base):
    """Clothes, hair or shoes fitted to a body."""
    meta, a = pack(f"proxies/{name}.pack")
    refs = a["refs"].reshape(-1, 3).astype(int)
    w = a["weights"].reshape(-1, 3).astype(float)
    scale = np.ones(3)
    for k, s in enumerate(meta.get("scale") or []):
        if s:
            scale[k] = abs(base[s[0]][k] - base[s[1]][k]) / s[2]
    v = (base[refs] * w[..., None]).sum(1) + a["offsets"].reshape(-1, 3) * scale
    f, fu = triangles(a["faceSizes"], a["faceVerts"], a["faceUVs"])
    uv = a["uvs"].reshape(-1, 2).astype(float)
    return v, f, fu, uv, refs, w, a.get("deleteVerts", np.zeros(0, int)).astype(int)


# ---------------------------------------------------------------------------- the skeleton

PARENTS = {
    "hips": None, "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck",
    "armL": "chest", "armR": "chest", "foreL": "armL", "foreR": "armR",
    "handL": "foreL", "handR": "foreR", "thighL": "hips", "thighR": "hips",
    "shinL": "thighL", "shinR": "thighR", "footL": "shinL", "footR": "shinR",
}  # fmt: skip
BONES = list(PARENTS)


def _group(bone: str) -> str:
    """MakeHuman's 163 bones, down to the seventeen that a passer-by needs."""
    stem, _, side = bone.partition(".")
    for start, to in {
        "upperarm": "arm", "lowerarm": "fore", "wrist": "hand", "finger": "hand",
        "metacarpal": "hand", "upperleg": "thigh", "lowerleg": "shin", "foot": "foot",
        "toe": "foot",
    }.items():  # fmt: skip
        if stem.startswith(start):
            return to + side
    if stem in ("root", "pelvis", "spine05"):
        return "hips"
    if stem in ("spine04", "spine03"):
        return "spine"
    if stem in ("spine02", "spine01", "breast", "clavicle", "shoulder01"):
        return "chest"
    return "neck" if stem.startswith("neck") else "head"


@cache
def weights():
    """How much each vertex of the base follows each of the seventeen bones."""
    meta, a = pack("base.pack")
    column = np.array([BONES.index(_group(b["name"])) for b in meta["bones"]])
    of = np.repeat(np.arange(len(a["wOff"]) - 1), np.diff(a["wOff"].astype(int)))
    w = np.zeros((len(a["wOff"]) - 1, len(BONES)))
    np.add.at(w, (of, column[a["wBone"]]), a["wVal"])
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def joints(base) -> dict[str, np.ndarray]:
    j = {k: base[v].mean(0) for k, v in pack("base.pack")[0]["joints"].items()}
    at = {
        "spine": "spine04", "chest": "spine02", "neck": "neck01", "head": "head",
        "arm": "upperarm01", "fore": "lowerarm01", "hand": "wrist",
        "thigh": "upperleg01", "shin": "lowerleg01", "foot": "foot",
    }  # fmt: skip
    out = {}
    for b in BONES[1:]:
        side = b[-1] if b[-1] in "LR" else ""
        out[b] = j[f"{at[b.removesuffix(side)]}{'.' + side if side else ''}____head"]
    out["hips"] = (out["thighL"] + out["thighR"]) / 2 + [0, 0.4, 0]
    return {b: out[b] for b in BONES}


def _turn(axis, angle):
    x, y, z = axis / np.linalg.norm(axis)
    k = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * k + (1 - np.cos(angle)) * k @ k


def relax_hands(base):
    """MakeHuman spreads the fingers like a star; let them curl as they do in a hanging hand."""
    meta, a = pack("base.pack")
    j = {k: base[v].mean(0) for k, v in meta["joints"].items()}
    names = [b["name"] for b in meta["bones"]]
    of = np.repeat(np.arange(len(a["wOff"]) - 1), np.diff(a["wOff"].astype(int)))
    full = np.zeros((len(base), len(names)))
    np.add.at(full, (of, a["wBone"].astype(int)), a["wVal"])
    out = base.copy()
    for side, s in (("L", 1), ("R", -1)):
        across = j[f"finger2-1.{side}____head"] - j[f"finger5-1.{side}____head"]
        across /= np.linalg.norm(across)
        moved = np.zeros_like(base)
        total = np.zeros(len(base))
        for finger in range(1, 6):
            rot, shift = np.eye(3), np.zeros(3)
            spread = (3 - finger) * 0.09
            for part, bend in ((1, 0.26), (2, 0.52), (3, 0.3)):
                bone = f"finger{finger}-{part}.{side}"
                pivot = j[f"{bone}____head"]
                if finger == 1:
                    bend = 0.16
                bent = _turn(across, -bend * s * (1 + (finger - 2) * 0.09))
                if part == 1 and finger > 1:
                    along = j[f"{bone}____tail"] - pivot
                    bent = bent @ _turn(np.cross(across, along), -spread * s)
                shift = shift + rot @ (pivot - bent @ pivot)
                rot = rot @ bent
                w = full[:, names.index(bone)]
                moved += w[:, None] * (base @ rot.T + shift)
                total += w
        out += moved - total[:, None] * base
    return out
