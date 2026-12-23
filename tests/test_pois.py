import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / "pipeline")]

import pois
from places import Place
from server.data import BUILD, Live
from server.search import fold

KADIKOY = (40.9913, 29.0246)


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


@unittest.skipUnless((BUILD / "current").exists(), "önce pipeline/build.py çalıştırılmalı")
class SearchTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Live().get()
        if not cls.data.meta.get("pois"):
            raise unittest.SkipTest("bu sürüm mekânsız kurulmuş")

    def first(self, text, near=None):
        found = self.data.search(text, near, 5)
        self.assertTrue(found, text)
        return found[0]

    def test_the_mall_comes_before_the_shop_of_the_same_name(self):
        for text in ("cevahir", "cevahir avm", "CEVAHİR"):
            self.assertEqual(self.first(text)[2], "AVM", text)

    def test_spelling_does_not_matter(self):
        for text, name in (("istinye park", "İstinyePark"), ("mc donalds", "McDonald's"), ("bogazici universitesi", "Boğaziçi Üniversitesi")):
            self.assertEqual(self.first(text)[1], name)

    def test_the_nearest_branch_comes_first(self):
        _, name, _, area, _, _ = self.first("migros", KADIKOY)
        self.assertEqual((name, area.split(", ")[-1]), ("Migros", "Kadıköy"))

    def test_a_big_place_is_not_pushed_down_by_distance(self):
        self.assertEqual(self.first("koç üni", KADIKOY)[1], "Koç Üniversitesi")
        self.assertEqual(self.first("cevahir", KADIKOY)[2], "AVM")

    def test_a_bare_kind_lists_what_is_close(self):
        for _, _, kind, area, _, _ in self.data.search("eczane", KADIKOY, 5):
            self.assertEqual((kind, area.split(", ")[-1]), ("eczane", "Kadıköy"))

    def test_brand_with_a_quarter_looks_around_that_quarter(self):
        self.assertIn("Beyoğlu", self.first("burger king taksim")[3])

    def test_short_or_odd_text_is_harmless(self):
        for text in ("", "a", "ab", '"', "a* OR b", "'; DROP TABLE pois", "()"):
            self.assertIsInstance(self.data.search(text, None, 5), list)

    def test_a_venue_can_be_opened_by_its_id(self):
        found = self.first("cevahir")
        self.assertEqual(self.data.poi(found[0]), found)
        self.assertIsNone(self.data.poi("n0"))

    def test_fold(self):
        self.assertEqual(fold("Şişli  IĞDIR-İğne Café'si"), "sisli igdir igne cafesi")


if __name__ == "__main__":
    unittest.main()
