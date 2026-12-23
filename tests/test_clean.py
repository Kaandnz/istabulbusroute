import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

import clean


class CleanTest(unittest.TestCase):
    def test_coordinate_repair(self):
        fix = clean.fix_coordinate
        self.assertAlmostEqual(fix("410.191.700.005.564", clean.LAT_RANGE), 41.0191700005564)
        self.assertAlmostEqual(fix("29.167.881.999.992", clean.LON_RANGE), 29.167881999992)
        self.assertAlmostEqual(
            fix("41.00506785536913:17 17.03.20268", clean.LAT_RANGE), 41.005067855369
        )
        self.assertIsNone(fix("4,1E+14", clean.LAT_RANGE))
        self.assertIsNone(fix("direction: GİDİŞ", clean.LAT_RANGE))
        self.assertIsNone(fix("990.191.700.005.564", clean.LAT_RANGE))

    def test_double_encoding(self):
        self.assertEqual(clean.fix_encoding("KADIKÃ–Y"), "KADIKÖY")
        self.assertEqual(clean.fix_encoding("KADIKÖY"), "KADIKÖY")

    def test_turkish_title_case(self):
        self.assertEqual(clean.tr_title("KİRAZLITEPE  IŞIKLAR"), "Kirazlıtepe Işıklar")
        self.assertEqual(clean.tr_title("İSKİ VE 4.LEVENT"), "İSKİ ve 4.Levent")
        self.assertEqual(clean.tr_title("PAŞA'NIN YERİ"), "Paşa'nın Yeri")
        self.assertEqual(clean.tr_title("RIHTIM1 PERON 29D"), "Rıhtım1 Peron 29D")


if __name__ == "__main__":
    unittest.main()
