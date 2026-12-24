from conftest import load_step

places = load_step("10_places.py", "places")


def pin(name, x=0.0, z=0.0, confidence=0.9, category="cafe", status="open"):
    return {
        "name": name,
        "category": category,
        "confidence": confidence,
        "status": status,
        "x": x,
        "z": z,
    }


def test_names_read_like_signboards():
    assert places.tidy("Vedanta Hospital Pvt. Ltd.") == "Vedanta Hospital"
    assert places.tidy("Himalayan Java  Itahari") == "Himalayan Java"
    assert places.tidy("Itahari Mall") == "Itahari Mall"


def test_default_spots_low_confidence_and_closed_places_are_dropped():
    rows = [pin(f"Heap {i}", 5, 5) for i in range(3)]
    rows += [pin("Good Cafe", 50, 5), pin("Doubtful", 80, 5, 0.2), pin("Gone", 90, 5, status="x")]
    assert [p["n"] for p in places.pick_places(rows, {})] == ["Good Cafe"]


def test_skipped_and_military_places_get_no_board():
    rows = [pin("Someone Niwas", 1), pin("HQ", 40, category="military_site"), pin("Shop", 80)]
    got = places.pick_places(rows, {"skip": ["Someone Niwas"], "rename": {"Shop": "The Shop"}})
    assert [p["n"] for p in got] == ["The Shop"]


def test_kinds():
    assert places.kind_of("hindu_place_of_worship", "Pathibhara Mandir") == "temple"
    assert places.kind_of("bank_or_credit_union", "NIC ASIA Bank") == "bank"
    assert places.kind_of("clothing_store", "Puja Fancy Store") == "shop"


def test_empty_cells_are_no_names():
    assert places.text(float("nan")) is None
    assert places.text("Sano Janata Ground") == "Sano Janata Ground"
