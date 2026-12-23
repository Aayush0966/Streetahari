import numpy as np
import pytest
from conftest import load_step
from shapely import LineString, box

pytest.importorskip("scipy")
s = load_step("08_region.py", "region")


def test_far_ranges_are_stretched_more_than_near_hills():
    d = np.array([10_000, 45_000, 90_000, 200_000])
    k = s.stretch(d)
    assert (np.diff(k) >= 0).all()
    assert k[0] < 1.5 and k[-1] > 3


def test_route_takes_the_shortest_way_over_shared_corners():
    roads = [
        LineString([(0, 0), (100, 0)]),
        LineString([(100, 0), (100, 100)]),
        LineString([(0, 0), (0, 400), (100, 400), (100, 100)]),
    ]
    assert s.route(roads, (2, 1), (99, 99)) == [(0.0, 0.0), (100.0, 0.0), (100.0, 100.0)]
    assert s.route([], (0, 0), (1, 1)) == []


def test_river_sections_measure_the_bed_on_each_side():
    # Flowing south (z grows): left is east, right is west.
    stream = LineString([(0, 0), (0, 1000)])
    sections = s.river_sections(stream, box(-20, -100, 40, 1100))
    x, z, left, right = sections[len(sections) // 2]
    assert x == 0 and 400 < z < 600
    assert left == pytest.approx(41, abs=2)
    assert right == pytest.approx(21, abs=2)


def test_delta_round_trips():
    a = np.array([[3, 5, 4], [10, 9, 9]])
    d = s.delta(a).reshape(2, 3).astype(int)
    first = np.cumsum(d[:, 0])
    back = np.column_stack([first, first[:, None] + np.cumsum(d[:, 1:], axis=1)])
    assert (back == a).all()
