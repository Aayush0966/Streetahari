import json
import struct

import numpy as np
import pytest

pytest.importorskip("scipy")
from itahari_pipeline import makehuman as mh  # noqa: E402
from itahari_pipeline import tailor  # noqa: E402


def cloth(rows=11, cols=11, size=1.0):
    """A square sheet, one metre wide unless told otherwise, lying at z = 0 and facing +z."""
    y, x = np.meshgrid(np.linspace(0, size, rows), np.linspace(0, size, cols), indexing="ij")
    v = np.stack([x.ravel(), y.ravel(), np.zeros(rows * cols)], 1)
    f = tailor.grid(rows, cols)
    w = np.zeros((len(v), len(mh.BONES)))
    w[:, 0] = 1
    return tailor.Part("cloth", v, f, v[:, :2].copy(), f.copy(), w, np.full(len(f), tailor.TOP))


def area(p):
    a, b, c = (p.v[p.f[:, k]] for k in range(3))
    return np.linalg.norm(np.cross(b - a, c - a), axis=1).sum() / 2


def test_scissors_leave_a_clean_edge_between_the_threads():
    p = tailor.cut(cloth(), lambda v: 0.537 - v[:, 1])
    used = p.v[np.unique(p.f)]
    assert used[:, 1].max() == pytest.approx(0.537)
    assert area(p) == pytest.approx(0.537)
    # The picture and the bones are cut along with the cloth.
    assert np.allclose(p.uv[p.fu], p.v[p.f][..., :2])
    assert np.allclose(p.w[np.unique(p.f)].sum(1), 1)


def test_a_garment_is_kept_outside_the_one_beneath():
    under, over = cloth(), cloth()
    way = np.sign(tailor.normals(under.v, under.f)[0, 2])
    over.v[:, 2] = -0.01 * way
    tailor.clear(over, [under], 0.02, rounds=4)
    assert (over.v[:, 2] * way > 0.015).all()


def test_what_a_loose_cloth_hides_is_left_out_but_not_near_its_edge():
    under, over = cloth(41, 41), cloth(41, 41)
    over.v[:, 2] = 0.005
    before = len(under.f)
    tailor.tuck(under, over)
    assert 0 < len(under.f) < before * 0.5
    seen = under.v[under.f].mean(1)
    assert np.minimum(seen, 1 - seen)[:, :2].min(1).max() < 0.08


def test_boxes_of_the_picture_never_overlap():
    pytest.importorskip("fast_simplification")
    pytest.importorskip("meshoptimizer")
    from itahari_pipeline import figures

    sizes = np.random.default_rng(3).integers(3, 40, (60, 2))
    at = figures.pack_boxes(sizes, 256)
    page = np.zeros((256, 256), int)
    for (x, y), (w, h) in zip(at, sizes, strict=True):
        page[y : y + h, x : x + w] += 1
    assert page.max() == 1
    assert page.sum() == sizes.prod(1).sum()
    assert figures.pack_boxes(sizes, 60) is None


def test_people_file_can_be_read_back(tmp_path):
    pytest.importorskip("fast_simplification")
    pytest.importorskip("meshoptimizer")
    from itahari_pipeline import figures

    p = cloth(4, 4)
    level = dict(
        v=p.v, n=tailor.normals(p.v, p.f), uv=p.uv, w=p.w, ao=np.full(len(p.v), 0.5),
        zone=np.full(len(p.v), tailor.TOP), f=p.f,
    )  # fmt: skip
    joints = {b: np.zeros(3) for b in mh.BONES}
    model = dict(name="sheet", kind="man", height=1.0, joints=joints, levels=[level])
    figures.write(tmp_path / "people.bin", [model])
    raw = (tmp_path / "people.bin").read_bytes()
    assert raw[:4] == b"ITPP"
    (n,) = struct.unpack_from("<I", raw, 4)
    head = json.loads(raw[8 : 8 + n])
    assert head["bones"] == list(mh.BONES)
    (m,) = head["models"]
    at = 8 + n + m["levels"][0]["at"]
    assert at % 4 == 0
    points = np.array([struct.unpack_from("<3H", raw, at + 24 * i) for i in range(len(p.v))])
    # The game looks along +x: the sheet's width, its x, lies along −z there.
    back = points / 65535 * m["size"] + m["low"]
    assert np.allclose(back, np.stack([p.v[:, 2], p.v[:, 1], -p.v[:, 0]], 1), atol=1e-4)
    tris = np.frombuffer(raw, "<u2", len(p.f) * 3, at + 24 * len(p.v))
    assert (tris.reshape(-1, 3) == p.f).all()


def test_fingers_curl_towards_the_palm():
    """Needs the MakeHuman package; skipped where it was never downloaded."""
    if not mh.ROOT.exists():
        pytest.skip("MakeHuman is not here")
    base = mh.morph(1, 0.5)
    meta, _ = mh.pack("base.pack")
    j = {k: base[v].mean(0) for k, v in meta["joints"].items()}
    tips = np.unique(meta["joints"]["finger3-3.R____tail"])
    palm = np.cross(
        j["finger3-1.R____head"] - j["wrist.R____head"],
        j["finger2-1.R____head"] - j["finger5-1.R____head"],
    )
    palm *= -np.sign(palm[1]) / np.linalg.norm(palm)  # looks down in MakeHuman's pose
    moved = (mh.relax_hands(base) - base)[tips].mean(0)
    assert moved @ palm > 0.05
