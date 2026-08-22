import geopandas as gpd
import pytest
from conftest import load_step
from shapely.geometry import LineString, Polygon

from itahari_pipeline.config import load_config
from itahari_pipeline.geo import from_local

classify = load_step("05_classify.py", "classify")
export = load_step("export_phase0.py", "export_phase0")

CFG = load_config()


def test_real_landmarks_file_is_valid():
    landmarks = classify.load_landmarks()
    ids = [lm["id"] for lm in landmarks]
    assert "chowk" in ids and len(ids) == len(set(ids))
    for lm in landmarks:
        assert lm["status"] in classify.STATUSES
        assert lm.get("evidence"), f"{lm['id']} needs an evidence note"


def test_bad_status_is_rejected(tmp_path):
    bad = tmp_path / "lm.yaml"
    bad.write_text("- {id: x, name_en: X, kind: civic, status: guessed, at: [0, 0]}\n")
    with pytest.raises(ValueError, match="unknown status"):
        classify.load_landmarks(bad)


def _square_wgs84(x0, n0, size):
    t = from_local(CFG.origin_lat, CFG.origin_lon)
    pts = [(x0, n0), (x0 + size, n0), (x0 + size, n0 + size), (x0, n0 + size)]
    return Polygon([t.transform(x, n) for x, n in pts])


def test_apply_landmarks_tags_overrides_and_anchors():
    buildings = gpd.GeoDataFrame(
        {
            "id": ["a", "b"],
            "osm_id": ["way/1", "way/2"],
            "height_m": [3.0, 12.0],
            "height_source": ["gob25d_low", "gob25d"],
        },
        geometry=[_square_wgs84(100, 50, 6), _square_wgs84(0, 0, 10)],
        crs="EPSG:4326",
    )
    landmarks = [
        {
            "id": "pavilion",
            "name_en": "Pavilion",
            "kind": "water",
            "status": "from_photo",
            "buildings": ["way/1"],
            "paint": "#FFFFFF",
            "height_m": 4.5,
            "roof": "pyramid",
        },
        {
            "id": "missing",
            "name_en": "M",
            "kind": "civic",
            "status": "from_data",
            "buildings": ["way/999"],
        },
    ]
    b, labels, warnings = classify.apply_landmarks(buildings, gpd.GeoDataFrame(), landmarks, CFG)
    row = b.iloc[0]
    assert (row["landmark"], row["paint"], row["roof"]) == ("pavilion", "#FFFFFF", "pyramid")
    assert (row["height_m"], row["height_source"]) == (4.5, "landmark")
    assert b.iloc[1]["landmark"] is None  # untouched
    (label,) = labels
    assert label["id"] == "pavilion" and label["top"] == pytest.approx(7.0)
    assert 100 < label["x"] < 106 and -56 < label["z"] < -50  # z is -north
    assert any("way/999" in w for w in warnings)


def _cross_with_ring():
    ring = [(-20, -20), (20, -20), (20, 20), (-20, 20), (-20, -20)]
    lines = [LineString(ring[i : i + 2]) for i in range(4)]
    lines += [LineString([(0, 20), (0, 80)]), LineString([(0, -20), (0, -80)])]
    return gpd.GeoDataFrame({"class": ["trunk"] * 6}, geometry=lines)


def test_roundabout_center_is_the_ring_face_centroid():
    c = export.roundabout_center(_cross_with_ring(), 3, -4)
    assert (round(c.x, 6), round(c.y, 6)) == (0, 0)


def test_junction_surface_is_one_paved_area_without_buildings():
    from shapely.geometry import Point

    roads = _cross_with_ring()
    shop = Polygon([(25, 25), (40, 25), (40, 40), (25, 40)])
    buildings = gpd.GeoDataFrame(geometry=[shop])
    surface = export.junction_surface(roads, buildings, Point(0, 0), radius=42)
    assert isinstance(surface, Polygon) and not surface.interiors  # one sheet, no holes
    assert surface.contains(Point(0, 0)) and surface.contains(Point(15, 15))
    assert not surface.intersects(shop.buffer(0.5))  # stops at the kerb
    assert surface.bounds[2] <= 42.01  # within the radius


def test_archetypes():
    assert classify.classify_archetype(3, 1, 30, True, True) == "shed"
    assert classify.classify_archetype(30, 9, 300, False, True) == "modern"
    assert classify.classify_archetype(12, 3, 120, True, True) == "shop"
    assert classify.classify_archetype(12, 3, 120, False, False) == "house"
