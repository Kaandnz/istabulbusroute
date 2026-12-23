import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from server.data import BUILD, Live
from server.journeys import PREFS, TRANSFER_BUFFER

KADIKOY = (40.9925, 29.0236)
TAKSIM = (41.0370, 28.9850)
LEVENT = (41.0862, 29.0066)
BUSES = frozenset({"bus", "metrobus"})
AGVA = (41.1370, 29.8560)
SILIVRI = (41.0740, 28.2470)


def split(plan):
    direct = [j for j in plan["journeys"] if len(plan["options"][j[0]]["legs"]) == 1]
    change = [j for j in plan["journeys"] if len(plan["options"][j[0]]["legs"]) > 1]
    return direct, change


def walked(plan):
    totals = [sum(w["distance"] for w in plan["options"][j[0]]["walks"]) for j in plan["journeys"]]
    return sum(totals) / len(totals)


@unittest.skipUnless((BUILD / "current").exists(), "önce pipeline/build.py çalıştırılmalı")
class PlanTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Live().get()
        cls.there = cls.data.plan(TAKSIM, LEVENT, 0, BUSES)
        cls.back = cls.data.plan(LEVENT, TAKSIM, 0, BUSES)
        cls.crossing = cls.data.plan(KADIKOY, TAKSIM, 0, BUSES)

    def test_direct_buses_between_two_points(self):
        direct, _ = split(self.there)
        self.assertGreater(len(direct), 100)
        for _, board, alight in direct:
            self.assertGreater(alight, board)
            self.assertLess(alight - board, 3 * 3600)

    def test_journeys_are_in_departure_order(self):
        for plan in (self.there, self.crossing):
            leaves = [j[1] for j in plan["journeys"]]
            self.assertEqual(leaves, sorted(leaves))

    def test_transfer_connects_places_without_a_direct_bus(self):
        direct, change = split(self.crossing)
        self.assertEqual(direct, [])
        self.assertTrue(change)

    def test_every_transfer_can_be_caught(self):
        for plan in (self.there, self.back, self.crossing):
            for option, *times in split(plan)[1]:
                walks = plan["options"][option]["walks"]
                self.assertEqual(times, sorted(times))
                for leg in range(1, len(times) // 2):
                    off, on = times[leg * 2 - 1], times[leg * 2]
                    self.assertGreaterEqual(on - off, walks[leg]["seconds"] + TRANSFER_BUFFER - 2)

    def test_transfer_times_come_from_real_trips(self):
        for option, *times in split(self.crossing)[1]:
            for leg, on, off in zip(
                self.crossing["options"][option]["legs"], times[::2], times[1::2]
            ):
                trips = self.data.db.execute(
                    "SELECT start, duration FROM trips WHERE pattern_id=? AND service=0",
                    (leg["pattern"],),
                )
                a, b = leg["frac"]
                self.assertTrue(
                    any(abs(s + d * a - on) <= 1 and abs(s + d * b - off) <= 1 for s, d in trips)
                )

    def test_transfer_is_only_offered_when_it_saves_time(self):
        def door_to_door(j):
            walks = self.there["options"][j[0]]["walks"]
            return j[1] - walks[0]["seconds"], j[-1] + walks[-1]["seconds"]

        direct, change = split(self.there)
        rides = [door_to_door(j) for j in direct]
        for j in change:
            leave, arrive = door_to_door(j)
            # Yürüme süreleri saniyeye yuvarlandığı için 2 saniyelik pay bırakılır.
            better = [a for l, a in rides if l >= leave + 2 and a < arrive + PREFS["fast"].worth - 2]
            self.assertEqual(better, [])

    def test_two_transfers_cross_the_whole_city(self):
        plan = self.data.plan((41.0330, 28.6750), (40.9620, 29.2660), 0)
        most = max(len(o["legs"]) for o in plan["options"])
        self.assertEqual(most, 3)

    def test_preferences_change_the_result(self):
        fast = self.data.plan(KADIKOY, TAKSIM, 0)
        walk = self.data.plan(KADIKOY, TAKSIM, 0, prefer="walk")
        few = self.data.plan(KADIKOY, TAKSIM, 0, prefer="few")
        self.assertLess(walked(walk), walked(fast))
        self.assertLess(len(split(few)[1]), len(split(fast)[1]))

    def test_step_free_avoids_stations_without_a_known_lift(self):
        plan = self.data.plan((40.9800, 29.0700), (41.0250, 29.0990), 0, stepfree=True)
        used = {leg[k]["id"] for o in plan["options"] for leg in o["legs"] for k in ("board", "alight")}
        self.assertFalse(used & self.data.planner.no_lift)

    def test_unconnected_places_have_no_journey(self):
        self.assertEqual(self.data.plan(AGVA, SILIVRI, 0)["journeys"], [])

    def test_only_ring_buses_serve_both_directions(self):
        def patterns(plan):
            return {plan["options"][j[0]]["legs"][0]["pattern"] for j in split(plan)[0]}

        go, back = patterns(self.there), patterns(self.back)
        self.assertTrue(go and back)
        rings = {r[0] for r in self.data.db.execute("SELECT id FROM patterns WHERE ring")}
        self.assertEqual(go & back - rings, set())

    def test_ring_bus_shows_where_it_is_heading(self):
        ring = max(
            (p for p in self.data.line("63")["patterns"] if p["ring"]),
            key=lambda p: p["tripCount"],
        )
        self.assertNotEqual(ring["to"], ring["from"])
        early, late = ring["stops"][3]["id"], ring["stops"][-4]["id"]
        towards = lambda sid: {d[3] for d in self.data.stop(sid, 0)["departures"] if d[1] == "63"}
        self.assertIn(ring["to"], towards(early))
        self.assertIn(ring["from"], towards(late))

    def test_stop_times_match_line_times(self):
        line = self.data.line("14B")
        pattern = line["patterns"][0]
        stop = pattern["stops"][10]
        start, duration = pattern["trips"][0][0]
        expected = int(start + duration * stop["frac"])
        times = [d[0] for d in self.data.stop(stop["id"], 0)["departures"] if d[1] == "14B"]
        self.assertTrue(any(abs(t - expected) <= 1 for t in times))


@unittest.skipUnless((BUILD / "current").exists(), "önce pipeline/build.py çalıştırılmalı")
class ModesTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Live().get()
        cls.lines = {x[0]: x for x in cls.data.index()["lines"]}

    def lines_used(self, a, b, groups=None):
        plan = self.data.plan(a, b, 0, groups) if groups else self.data.plan(a, b, 0)
        return [
            [leg["line"] for leg in plan["options"][j[0]]["legs"]] for j in plan["journeys"]
        ]

    def test_bus_and_metro_with_same_code_stay_apart(self):
        self.assertEqual(self.lines["M5"][3], "bus")
        self.assertEqual(self.lines["metro:M5"][3], "metro")

    def test_every_rail_line_is_present(self):
        rail = {x[1] for x in self.lines.values() if x[3] in ("metro", "tram", "funicular", "cable")}
        expected = "M1A M1B M2 M3 M4 M5 M6 M7 M8 M9 M11 M12 T1 T3 T4 T5 F1 F2 F3 F4 TF1 TF2"
        self.assertLessEqual(set(expected.split()), rail)

    def test_marmaray_and_metro_connect_under_the_bosphorus(self):
        used = self.lines_used((40.8800, 29.2310), TAKSIM, frozenset({"rail"}))
        self.assertIn(["tren:Marmaray", "metro:M2"], used)

    def test_ferry_crosses_from_kadikoy_to_besiktas(self):
        used = self.lines_used(KADIKOY, (41.0422, 29.0068), frozenset({"ferry"}))
        self.assertTrue(used)
        self.assertTrue(all(x.startswith("vapur:") for legs in used for x in legs))

    def test_mode_filter_is_respected(self):
        used = self.lines_used(KADIKOY, TAKSIM, frozenset({"rail", "ferry"}))
        modes = {self.lines[x][3] for legs in used for x in legs}
        self.assertTrue(modes)
        self.assertLessEqual(modes, {"metro", "tram", "funicular", "cable", "train", "ferry"})

    def test_frequency_lines_have_matching_trips(self):
        line = max(
            (x for x in self.lines.values() if x[3] == "minibus"), key=lambda x: x[-1]
        )
        pattern = next(p for p in self.data.line(line[0])["patterns"] if p["bands"][0])
        starts = {t[0] for t in pattern["trips"][0]}
        first, last, every = pattern["bands"][0][0]
        self.assertLessEqual(set(range(first, last, every)), starts)


@unittest.skipUnless((BUILD / "current").exists(), "önce pipeline/build.py çalıştırılmalı")
class ReachTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Live().get()

    def test_reach_grows_with_time_and_respects_the_limit(self):
        found = self.data.planner.reach(KADIKOY, 9 * 3600, 0)
        self.assertLessEqual(max(found.values()), 3600)
        quarter = sum(t <= 900 for t in found.values())
        self.assertLess(quarter * 5, len(found))

    def test_reach_is_never_later_than_a_planned_journey(self):
        when = 9 * 3600
        found = self.data.planner.reach(KADIKOY, when, 0, horizon=2 * 3600)
        plan = self.data.plan(KADIKOY, TAKSIM, 0)
        for option, *times in plan["journeys"]:
            legs, walks = plan["options"][option]["legs"], plan["options"][option]["walks"]
            if times[0] - walks[0]["seconds"] < when or times[-1] > when + 2 * 3600:
                continue
            self.assertLessEqual(found[legs[-1]["alight"]["id"]], times[-1] - when + 2)

    def test_fewer_vehicles_reach_fewer_places(self):
        every = self.data.planner.reach(KADIKOY, 9 * 3600, 0)
        ferry = self.data.planner.reach(KADIKOY, 9 * 3600, 0, frozenset({"ferry"}))
        self.assertLess(len(ferry), len(every))


@unittest.skipUnless((BUILD / "current").exists(), "önce pipeline/build.py çalıştırılmalı")
class PlaceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = Live().get()
        cls.places = {p[0]: p for p in cls.data.index()["places"]}

    def test_all_districts_are_present(self):
        districts = [p for p in self.places.values() if p[2] == "ilçe"]
        self.assertEqual(len(districts), 39)

    def test_same_name_in_two_districts_stays_apart(self):
        self.assertEqual(self.places["cihangir-beyoglu"][3], "Beyoğlu")
        self.assertEqual(self.places["cihangir-avcilar"][3], "Avcılar")

    def test_every_place_is_near_a_stop(self):
        for _, name, _, _, lat, lon in self.places.values():
            self.assertTrue(self.data.planner.near(lat, lon, 450), name)

    def test_around_lists_lines_and_stops(self):
        _, _, _, _, lat, lon = self.places["kadikoy"]
        around = self.data.around(lat, lon, 0)
        self.assertIn("19F", {line[0] for line in around["lines"]})
        walks = [s["walk"] for s in around["stops"]]
        self.assertEqual(walks, sorted(walks))


if __name__ == "__main__":
    unittest.main()
