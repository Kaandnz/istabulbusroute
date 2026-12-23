import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

from geometry import follow, pack_shape
from rail import _sequence, _start_times
from transit import pier_name


class TransitTest(unittest.TestCase):
    def test_pier_names(self):
        self.assertEqual(pier_name("Üsküdar ŞH."), "Üsküdar İskelesi")
        self.assertEqual(pier_name("Karaköy Turyol"), "Karaköy İskelesi")
        self.assertEqual(pier_name("Eminönü Camlı İskele ŞH."), "Eminönü Camlı İskele")

    def test_stops_follow_the_line_in_order(self):
        path = [(0, 0), (1000, 0), (1000, 1000)]
        line, at, jumps = follow([(0, 20), (980, 500), (1000, 990)], path)
        self.assertEqual(at, sorted(at))
        self.assertFalse(any(jumps))
        self.assertAlmostEqual(line[at[1]][0], 1000, delta=15)

    def test_unrelated_drawing_falls_back_to_straight_lines(self):
        _, _, jumps = follow([(0, 0), (5000, 0)], [(0, 0), (0, 50)])
        self.assertEqual(jumps, [True])

    def test_known_stop_times_are_kept(self):
        shape = pack_shape([(0, 0), (100, 0), (1000, 0)], [0, 1, 2], [False, False], [0, 0.5, 1])
        self.assertEqual([round(s[1], 2) for s in shape["stops"]], [0, 0.5, 1])

    def test_branch_station_is_skipped_on_the_main_line(self):
        names = ["Yenikapı", "Sanayi Mahallesi", "Seyrantepe", "Hacıosman"]
        stations = [{"Description": n, "Order": i} for i, n in enumerate(names)]
        main = _sequence("M2", stations, "Hacıosman", "Yenikapı")
        self.assertEqual([s["Description"] for s in main], ["Hacıosman", "Sanayi Mahallesi", "Yenikapı"])
        shuttle = _sequence("M2", stations, "Sanayi Mahallesi", "Seyrantepe")
        self.assertEqual(len(shuttle), 2)

    def test_after_midnight_departures_stay_on_the_same_day(self):
        self.assertEqual(_start_times(["00:00", "06:00", "06:00"]), [21600, 86400])


if __name__ == "__main__":
    unittest.main()
