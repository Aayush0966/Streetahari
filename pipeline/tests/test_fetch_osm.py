from conftest import load_step

fetch_osm = load_step("01_fetch_osm.py", "fetch_osm")


def sq(x0, y0, d=0.0001):
    pts = [(x0, y0), (x0 + d, y0), (x0 + d, y0 + d), (x0, y0 + d), (x0, y0)]
    return [{"lon": x, "lat": y} for x, y in pts]


RAW = {
    "elements": [
        {
            "type": "way",
            "id": 1,
            "tags": {"building": "yes", "building:levels": "3"},
            "geometry": sq(87.2745, 26.6630),
        },
        {
            "type": "relation",
            "id": 2,
            "tags": {"building": "commercial", "type": "multipolygon"},
            "members": [
                {"type": "way", "role": "outer", "geometry": sq(87.2750, 26.6630, 0.0003)},
                {"type": "way", "role": "inner", "geometry": sq(87.2751, 26.6631, 0.0001)},
            ],
        },
        {"type": "way", "id": 3, "tags": {"building": "yes"}, "geometry": sq(0, 0)[:3]},
        {
            "type": "way",
            "id": 4,
            "tags": {"highway": "trunk", "ref": "NH01"},
            "geometry": [{"lon": 87.27, "lat": 26.663}, {"lon": 87.28, "lat": 26.663}],
        },
    ]
}


def test_to_frames():
    b, r = fetch_osm.to_frames(RAW)
    assert list(b["osm_id"]) == ["way/1", "relation/2"]
    assert b.iloc[0]["building:levels"] == "3"
    hole = b.iloc[1].geometry
    assert len(hole.interiors) == 1
    assert list(r["highway"]) == ["trunk"]


def test_query_uses_bbox_order_south_west_north_east():
    q = fetch_osm.build_query(fetch_osm.BBox(west=1, south=2, east=3, north=4))
    assert "(2.0,1.0,4.0,3.0)" in q or "(2,1,4,3)" in q
