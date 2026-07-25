from conftest import load_step

ov = load_step("02_fetch_overture.py", "fetch_overture")

BB = ov.BBox(west=87.2695, south=26.6585, east=87.2795, north=26.6675)


def test_osm_id_from_record_id():
    assert ov.osm_id([{"dataset": "OpenStreetMap", "record_id": "w123456@4"}]) == "way/123456"
    assert ov.osm_id([{"dataset": "OpenStreetMap", "record_id": "r42@1"}]) == "relation/42"
    assert ov.osm_id([{"dataset": "Microsoft ML Buildings", "record_id": "abc"}]) is None
    assert ov.osm_id(None) is None


def test_footprint_source_prefers_whole_feature_source():
    sources = [
        {"property": "/properties/height", "dataset": "OpenStreetMap"},
        {"property": "", "dataset": "Google Open Buildings"},
    ]
    assert ov.footprint_source(sources) == "Google Open Buildings"


def test_overlaps():
    assert ov.overlaps(BB, 87.27, 87.28, 26.66, 26.67)
    assert ov.overlaps(BB, 80, 90, 20, 30)  # contains ours
    assert not ov.overlaps(BB, 87.28, 87.29, 26.66, 26.67)  # east of us
    assert not ov.overlaps(BB, 87.27, 87.28, 26.60, 26.65)  # south of us
