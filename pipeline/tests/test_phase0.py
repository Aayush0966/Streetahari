from conftest import load_step
from shapely.geometry import Polygon

merge = load_step("04_merge_buildings.py", "merge_buildings")
export = load_step("export_phase0.py", "export_phase0")

CFG = {"floor_height_m": 3.0, "min_floors": 1, "max_floors": 12}


def test_seed_is_stable():
    assert merge.seed_for("abc") == merge.seed_for("abc")
    assert merge.seed_for("abc") != merge.seed_for("abd")
    assert 0 <= merge.seed_for("abc") < 2**31


def test_placeholder_floors_range_and_small_sheds():
    floors = {merge.placeholder_floors(s, 100.0) for s in range(1000)}
    assert floors == {2, 3, 4}
    assert merge.placeholder_floors(5, 12.0) == 1


def test_estimate_prefers_mapped_data():
    nan = float("nan")
    assert merge.estimate({"id": "a", "height": 10.4, "num_floors": nan}, 80, CFG) == (
        3,
        10.4,
        "mapped_height",
    )
    assert merge.estimate({"id": "a", "height": nan, "num_floors": 5}, 80, CFG) == (
        5,
        15.0,
        "mapped_floors",
    )
    floors, height, source = merge.estimate({"id": "a", "height": nan, "num_floors": nan}, 80, CFG)
    assert source == "placeholder" and height == floors * 3.0


def test_polygon_rings_flip_north_to_minus_z_and_drop_closing_point():
    # Clockwise square in (east, north): orient() must make it counter-clockwise.
    sq = Polygon([(0, 0), (0, 10), (10, 10), (10, 0)])
    (outer,) = export.polygon_rings(sq)
    assert len(outer) == 8  # 4 points, no closing point
    pts = list(zip(outer[::2], outer[1::2], strict=True))
    assert all(z <= 0 for _, z in pts)  # north of origin → negative z
    # Shoelace in (east, north) space must be positive (CCW).
    north = [(x, -z) for x, z in pts]
    area2 = sum(
        x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(north, north[1:] + north[:1], strict=True)
    )
    assert area2 > 0
