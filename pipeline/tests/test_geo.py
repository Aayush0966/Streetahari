from itahari_pipeline.config import load_config
from itahari_pipeline.geo import from_local, to_local


def test_origin_maps_to_zero():
    cfg = load_config()
    x, y = to_local(cfg.origin_lat, cfg.origin_lon).transform(cfg.origin_lon, cfg.origin_lat)
    assert abs(x) < 1e-6 and abs(y) < 1e-6


def test_bbox_reaches_one_km_each_way():
    cfg = load_config()
    t = to_local(cfg.origin_lat, cfg.origin_lon)
    x0, y0 = t.transform(cfg.bbox.west, cfg.bbox.south)
    x1, y1 = t.transform(cfg.bbox.east, cfg.bbox.north)
    assert all(1000 < v < 1100 for v in (-x0, x1, -y0, y1))


def test_round_trip():
    cfg = load_config()
    fwd = to_local(cfg.origin_lat, cfg.origin_lon)
    back = from_local(cfg.origin_lat, cfg.origin_lon)
    lon, lat = back.transform(*fwd.transform(87.28, 26.67))
    assert abs(lon - 87.28) < 1e-9 and abs(lat - 26.67) < 1e-9
