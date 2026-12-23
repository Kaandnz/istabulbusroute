import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "pipeline")]

import pois
from places import Place


def element(i, name, lat=40.99, lon=29.02, type="node", **tags):
    tags = {k.replace("_", ":", 1) if k.startswith("addr") else k: v for k, v in tags.items()}
    return {"type": type, "id": i, "lat": lat, "lon": lon, "tags": {"name": name, **tags}}


class LoadTest(unittest.TestCase):
    STOPS = {1: SimpleNamespace(lat=40.99, lon=29.02)}
    PLACES = [
        Place("kadikoy", "Kadıköy", "ilçe", "Kadıköy", 40.99, 29.02),
        Place("uskudar", "Üsküdar", "ilçe", "Üsküdar", 41.02, 29.01),
        Place("a", "Caferağa", "mahalle", "Kadıköy", 40.986, 29.025),
        Place("b", "Altunizade", "mahalle", "Üsküdar", 40.9905, 29.0205),
    ]

    def load(self, *elements):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "data.json"
            path.write_text(json.dumps({"elements": elements}))
            return pois.load_pois(path, self.STOPS, self.PLACES)

    def test_node_and_building_of_the_same_venue_are_one(self):
        found = self.load(
            element(1, "Kadıköy Hastanesi", amenity="hospital"),
            element(2, "Kadıköy Hastanesi", lat=40.9905, type="way", amenity="hospital", wikidata="Q1"),
            element(3, "Kadıköy Hastanesi", lat=41.0, amenity="hospital"),
        )
        self.assertEqual([p.id for p in found], ["w2", "n3"])

    def test_places_without_a_stop_nearby_are_left_out(self):
        self.assertEqual(self.load(element(1, "Dağ Evi", lat=41.2, tourism="hotel")), [])

    def test_written_district_wins_over_the_nearest_neighbourhood(self):
        tags = {"amenity": "cafe", "addr_district": "Kadıköy"}
        self.assertEqual(self.load(element(1, "Kafe", **tags))[0].area, "Caferağa, Kadıköy")

    def test_missing_district_is_taken_from_the_neighbours(self):
        shops = [element(i, f"Dükkân {i}", shop="yes", addr_district="Kadıköy") for i in range(5)]
        found = self.load(*shops, element(9, "Etiketsiz", shop="yes"))
        self.assertEqual({p.area for p in found}, {"Caferağa, Kadıköy"})

    def test_campus_drawn_as_a_park_is_still_a_university(self):
        self.assertEqual(self.load(element(1, "Boğaziçi Üniversitesi", leisure="park"))[0].kind, "üniversite")

    def test_every_kind_has_an_english_name(self):
        english = (ROOT / "web" / "src" / "en.ts").read_text()
        missing = {k for k in pois.all_kinds() if f'"{k}":' not in english and f"\n  {k}:" not in english}
        self.assertEqual(missing, set())


class FoldTest(unittest.TestCase):
    def test_matches_the_browser(self):
        # web/tests/venues.test.ts aynı örnekleri tarayıcıdaki karşılığıyla dener.
        for text, want in (
            ("Şişli  IĞDIR-İğne Café'si", "sisli igdir igne cafesi"),
            ("Mc Donald’s (Acil)", "mc donalds acil"),
            ("Çağlayan & Kâğıthane № 5", "caglayan kagithane no 5"),
            ("Ǆ ﬁ Ünlü", "dz fi unlu"),
        ):
            self.assertEqual(pois.fold(text), want)


if __name__ == "__main__":
    unittest.main()
