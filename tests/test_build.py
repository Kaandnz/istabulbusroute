import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / "pipeline")]

from build import split_trips
from clean import Pattern


def pattern(trips, bands):
    p = Pattern.__new__(Pattern)
    p.trips, p.bands = trips, bands
    return p


class SplitTripsTest(unittest.TestCase):
    """Sefer dosyasında her sefer tam bir kez olmalı."""

    def check(self, trips, bands):
        rows, single = split_trips(pattern(trips, bands), 0)
        opened = [(start, d) for first, last, every, d in rows for start in range(first, last, every)]
        self.assertEqual(sorted(opened + single), sorted((s, d) for day, s, d in trips if day == 0 and d > 0))
        return rows, single

    def test_band_is_split_where_the_duration_changes(self):
        trips = [(0, 0, 60), (0, 10, 60), (0, 20, 90), (0, 30, 90)]
        rows, single = self.check(trips, [(0, 0, 40, 10)])
        self.assertEqual((rows, single), ([(0, 20, 10, 60), (20, 40, 10, 90)], []))

    def test_timed_trips_of_a_band_line_are_kept(self):
        _, single = self.check([(0, 0, 60), (0, 10, 60), (0, 500, 60), (6, 700, 60)], [(0, 0, 20, 10)])
        self.assertEqual(single, [(500, 60)])

    def test_overlapping_bands_are_not_counted_twice(self):
        self.check([(0, s, 60) for s in (0, 10, 15, 20, 30)], [(0, 0, 40, 10), (0, 0, 40, 15)])

    def test_trip_without_a_duration_is_left_out(self):
        self.check([(0, 0, 0), (0, 10, 60)], [(0, 0, 20, 10)])


if __name__ == "__main__":
    unittest.main()
