import numpy as np
from conftest import load_step
from shapely import box

s = load_step("06_surroundings.py", "surroundings")


def test_a_building_appears_once_and_stays():
    assert s.built_step(np.array([0.05, 0.05, 0.08, 0.7, 0.8, 0.75, 0.8, 0.8])) == 3
    always = np.array([0.7, 0.72, 0.68, 0.7, 0.74, 0.7, 0.71, 0.7])
    assert s.built_step(always) is None
    flicker = np.array([0.05, 0.05, 0.7, 0.75, 0.1, 0.7, 0.8, 0.8])
    assert s.built_step(flicker) is None


def test_only_a_whole_floor_counts_as_growth():
    k, gained = s.raised_step(np.array([6.0, 6.2, 5.9, 6.1, 9.8, 9.9, 10.1, 10.0]))
    assert k == 4 and 3.5 < gained < 4.2
    assert s.raised_step(np.array([6.0, 6.2, 5.9, 6.1, 7.4, 7.2, 7.5, 7.3])) is None


def test_crowns_finds_each_tree_with_its_height():
    a = np.zeros((80, 80), dtype=np.float32)
    rows, cols = np.mgrid[:80, :80]
    for r, c, h in ((20, 20, 9.0), (55, 60, 14.0)):
        a = np.maximum(a, h * np.exp(-((rows - r) ** 2 + (cols - c) ** 2) / 18))
    tops = sorted(s.crowns(a, 1.0), key=lambda t: t[2])
    assert len(tops) == 2
    (x1, n1, h1, _), (x2, n2, h2, _) = tops
    assert h1 < h2 <= 14.5
    assert x2 - x1 == 40 and n1 - n2 == 35  # columns run east, rows run south


def test_quadkey_matches_the_bing_tile_scheme():
    assert s.quadkey(-179.9, 85.0, 1) == "0"
    assert s.quadkey(179.9, -85.0, 1) == "3"
    town = s.quadkey(87.2745, 26.663)
    assert len(town) == 9 and set(town) <= set("0123")
    assert town.startswith(s.quadkey(87.2745, 26.663, 5))


def test_roof_colour_needs_a_clear_tint():
    grid = np.full((3, 1600, 1600), 90, dtype=np.float32)
    roof = box(-15, -15, 15, 15)
    assert s.roof_colour(grid, roof) is None
    grid[2] += 30
    assert s.roof_colour(grid, roof) == "blue"


def test_flat_writes_scene_decimetres():
    line = s.LineString([(1.04, 2.0), (3.0, -4.0)])
    assert s.flat(line, 0) == [10, -20, 30, 40]
