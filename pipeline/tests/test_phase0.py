from conftest import load_step
from shapely.geometry import Polygon

merge = load_step("04_merge_buildings.py", "merge_buildings")
export = load_step("export_phase0.py", "export_phase0")

CFG = {"floor_height_m": 3.0, "roof_extra_m": 2.0, "min_floors": 1, "max_floors": 12}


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


def test_estimate_uses_measured_height_and_derives_floors():
    row = {"id": "a", "height": float("nan"), "num_floors": float("nan")}
    assert merge.estimate(row, 80, CFG, measured_m=11.5) == (3, 11.5, "gob25d")
    # OSM floor count wins over the derived one, but the measured height is kept.
    assert merge.estimate({**row, "num_floors": 4}, 80, CFG, measured_m=11.5) == (
        4,
        11.5,
        "gob25d",
    )
    # Too low to be a building in the 2.5D data: one storey, not a random 2-4.
    assert merge.estimate(row, 80, CFG, measured_m=0.5) == (1, 3.0, "gob25d_low")


def test_floors_from_height_allows_for_parapet_and_stair_tower():
    assert merge.floors_from_height(5.0, CFG) == 1
    assert merge.floors_from_height(8.0, CFG) == 2
    assert merge.floors_from_height(14.0, CFG) == 4
    assert merge.floors_from_height(200.0, CFG) == 12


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


def test_registration_finds_known_offset():
    import numpy as np
    from rasterio.transform import from_origin

    tr = from_origin(0, 100, 0.5, 0.5)  # 200 × 200 px, 0.5 m pixels
    presence = np.zeros((200, 200), dtype="float32")
    presence[80:100, 60:90] = 1.0  # building at x 30–45 m, y 50–60 m
    # Footprint drawn 3 m south and 1 m east of where the raster sees the building.
    footprint = Polygon([(31, 47), (46, 47), (46, 57), (31, 57)])
    east, north = merge.registration_offset([footprint], presence, tr)
    assert (east, north) == (-1.0, 3.0)
