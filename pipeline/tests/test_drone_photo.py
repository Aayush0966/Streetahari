import numpy as np
from conftest import load_step

d = load_step("07_drone_photo.py", "drone_photo")


def test_the_camera_puts_the_monument_where_the_photo_shows_it():
    (u, v), depth = (a[0] for a in d.project(np.array([[0.0, 0.0, 8.7]])))
    assert np.hypot(u - 1261, v - 472) < 8
    assert depth > 0


def test_near_buildings_hide_far_ones():
    # Two boxes in line with the camera's view; the near one is much taller.
    ahead = np.array([np.sin(d.CAMERA[3]), -np.cos(d.CAMERA[3])])

    def house(distance, h):
        x, z = np.array([d.CAMERA[0], d.CAMERA[2]]) + ahead * distance
        ring = [x - 15, z - 15, x + 15, z - 15, x + 15, z + 15, x - 15, z + 15]
        return {"id": str(distance), "h": h, "polys": [[ring]]}

    mask, seen = d.owners([house(400, 60), house(460, 4)])
    assert [b["id"] for b in seen] == ["460", "400"]
    assert not np.isin(mask, [1, 2]).any()
    assert (mask == 3).sum() > 400 and (mask == 4).sum() > 400


def test_painted_metal_is_told_from_concrete():
    blue = np.tile([0.3, 0.5, 0.75], (30, 1))
    grey = np.tile([0.6, 0.6, 0.58], (70, 1))
    assert d.roof_kind(blue) == "blue"
    assert d.roof_kind(grey) is None
    mixed = np.concatenate([blue, grey])
    assert d.roof_kind(mixed) is None
    assert d.roof_kind(mixed, "blue") == "blue"


def test_walls_are_paint_cement_or_brick():
    wall = lambda c: d.wall_colour(np.tile(c, (40, 1)))  # noqa: E731
    assert wall([0.45, 0.45, 0.44]) == ("concrete", None)
    assert wall([0.55, 0.36, 0.28])[0] == "brick"
    finish, paint = wall([0.8, 0.68, 0.35])
    assert finish == "paint" and d.tint(paint) is None
    assert d.tint("#4F80A8") == "blue" and d.tint("#E9E5DC") is None
