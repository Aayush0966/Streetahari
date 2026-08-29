import sys
from pathlib import Path

import pytest

FACADES = Path(__file__).resolve().parent.parent / "facades"
sys.path.insert(0, str(FACADES))

pytest.importorskip("PIL")  # the facades group (uv run --group facades pytest)

import build_atlas  # noqa: E402
import photo  # noqa: E402


def test_bearing_to_client_vector():
    assert build_atlas.bearing_to_vector(0) == [0.0, -1.0]  # north = -z
    assert build_atlas.bearing_to_vector(90) == [1.0, -0.0]  # east = +x
    assert build_atlas.bearing_to_vector(180) == [0.0, 1.0]


def test_pack_keeps_tiles_inside_and_apart():
    sizes = {"a": (900, 400), "b": (900, 300), "c": (1000, 200), "d": (300, 300)}
    pos = build_atlas.pack(sizes, 2048)
    rects = [(x, y, x + sizes[k][0], y + sizes[k][1]) for k, (x, y) in pos.items()]
    for x0, y0, x1, y1 in rects:
        assert 0 <= x0 and x1 <= 2048 and 0 <= y0 and y1 <= 2048
    for i, a in enumerate(rects):
        for b in rects[i + 1 :]:
            assert a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1]


def test_homography_maps_corners():
    import numpy as np

    src = [(10, 20), (210, 30), (200, 180), (15, 170)]
    dst = [(0, 0), (100, 0), (100, 50), (0, 50)]
    a, b, c, d, e, f, g, h = photo.homography(src, dst)
    for (x, y), (u, v) in zip(dst, src, strict=True):
        w = g * x + h * y + 1
        assert np.allclose(((a * x + b * y + c) / w, (d * x + e * y + f) / w), (u, v))


def test_steep_photos_are_refused(tmp_path):
    with pytest.raises(ValueError, match="too steeply"):
        photo.rectify(tmp_path / "x.jpg", [(0, 0), (100, 40), (100, 60), (0, 100)], 5, 3, 40)


def test_the_real_spec_builds_a_small_atlas(tmp_path, monkeypatch):
    import yaml

    spec = yaml.safe_load((FACADES / "facades.yaml").read_text())
    spec["atlas"]["out_image"] = str(tmp_path / "facades.webp")
    spec["atlas"]["out_json"] = str(tmp_path / "facades.json")
    path = tmp_path / "spec.yaml"
    path.write_text(yaml.safe_dump(spec))
    doc = build_atlas.build(path)
    assert (tmp_path / "facades.webp").stat().st_size < build_atlas.MAX_BYTES
    assert set(doc["sets"]) >= {"central_plaza", "hotel_swagat", "kids_house"}
    for st in doc["sets"].values():
        for wall in st["walls"].values():
            for s in wall["sections"]:
                u0, v0, u1, v1 = s["uv"]
                assert 0 <= u0 < u1 <= 1 and 0 <= v0 < v1 <= 1
