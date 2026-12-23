import json
import sqlite3
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

from traffic import LIMITS, geohash6

BUILD = ROOT / "data" / "build"
# Repodaki hazır veriyle kurulan kopyada ara tablolar yoktur.
FULL = (BUILD / "current").exists() and (BUILD / (BUILD / "current").read_text().strip() / "otobus.sqlite").exists()


class TrafficTest(unittest.TestCase):
    def test_geohash_matches_the_source_cells(self):
        # İBB dosyasındaki hücre merkezleri ve kodları
        self.assertEqual(geohash6(41.1575317382813, 28.8885498046875), "sxkd1k")
        self.assertEqual(geohash6(41.0037231445313, 29.3060302734375), "sxkc6b")

    @unittest.skipUnless(FULL, "önce pipeline/build.py çalıştırılmalı")
    def test_only_road_vehicles_slow_down(self):
        db = sqlite3.connect(BUILD / (BUILD / "current").read_text().strip() / "otobus.sqlite")
        spread = """SELECT MAX(duration) * 1.0 / MIN(duration) FROM trips WHERE service = 0 AND pattern_id =
                    (SELECT id FROM patterns WHERE line = ? ORDER BY trip_count DESC LIMIT 1)"""
        self.assertGreater(db.execute(spread, ("500T",)).fetchone()[0], 1.2)
        self.assertEqual(db.execute(spread, ("metro:M4",)).fetchone()[0], 1)
        meta = dict(db.execute("SELECT key, value FROM meta"))
        hours = json.loads(meta["traffic"])["0"]
        self.assertGreater(hours[18], hours[13])
        self.assertLess(hours[3], hours[13])
        self.assertTrue(all(LIMITS[0] <= h <= LIMITS[1] for h in hours))


if __name__ == "__main__":
    unittest.main()
