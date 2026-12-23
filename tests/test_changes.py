"""Gerçek sürümün bir kopyasını değiştirip farkın yakalandığını sınar."""

import shutil
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import changes

BUILD = ROOT / "data" / "build"
# Repodaki hazır veriyle kurulan kopyada ara tablolar yoktur.
FULL = (BUILD / "current").exists() and (BUILD / (BUILD / "current").read_text().strip() / "otobus.sqlite").exists()


@unittest.skipUnless(FULL, "önce pipeline/build.py çalıştırılmalı")
class ChangesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.old = BUILD / (BUILD / "current").read_text().strip()
        self.new = Path(self.tmp.name) / "yeni"
        self.new.mkdir()
        shutil.copy(self.old / "otobus.sqlite", self.new)

    def tearDown(self):
        self.tmp.cleanup()

    def edit(self, *statements):
        db = sqlite3.connect(self.new / "otobus.sqlite")
        for s in statements:
            db.execute(s)
        db.commit()
        db.close()

    def test_same_data_has_no_changes(self):
        diff = changes.compare(self.old, self.new)
        self.assertFalse(diff["added"] or diff["removed"] or diff["rerouted"] or diff["retimed"])
        self.assertEqual(changes.problems(self.new, self.old), [])

    def test_added_removed_and_rerouted_lines(self):
        self.edit(
            "INSERT INTO lines VALUES ('YENI1', 'YENI1', 'Deneme – Hat', 'bus', 'İETT', '', 'iett', '', 10, 20)",
            "DELETE FROM patterns WHERE line='15F'",
            "DELETE FROM lines WHERE id='15F'",
            "DELETE FROM pattern_stops WHERE seq=5 AND pattern_id IN"
            " (SELECT id FROM patterns WHERE line='14B')",
        )
        diff = changes.compare(self.old, self.new)
        self.assertEqual([x["line"] for x in diff["added"]], ["YENI1"])
        self.assertEqual([x["line"] for x in diff["removed"]], ["15F"])
        self.assertEqual([x["line"] for x in diff["rerouted"]], ["14B"])
        self.assertEqual(diff["rerouted"][0]["added_stops"], [])

    def test_sudden_drop_is_rejected(self):
        self.edit("UPDATE meta SET value='300' WHERE key='lines'")
        self.assertTrue(any("hat sayısı" in p for p in changes.problems(self.new, self.old)))


if __name__ == "__main__":
    unittest.main()
