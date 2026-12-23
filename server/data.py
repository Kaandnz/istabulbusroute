"""Yayındaki veri sürümüne sorgular."""

from __future__ import annotations

import json
import sqlite3
import threading
from functools import cached_property
from pathlib import Path

from .journeys import ALL_GROUPS, WALK_DETOUR, Planner
from .search import fold, search

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "data" / "build"

AROUND_RADII = (500, 800, 1200, 2500)
AROUND_ENOUGH = 6

SERVICES = (0, 6, 7)  # hafta içi, cumartesi, pazar


class Dataset:
    """Tek bir sürüm. Salt okunur; her iş parçacığı kendi bağlantısını açar."""

    def __init__(self, folder: Path):
        self.folder = folder
        self.version = folder.name
        self._local = threading.local()
        self.meta = {k: json.loads(v) for k, v in self.db.execute("SELECT key, value FROM meta")}
        changes = folder / "changes.json"
        self.changes = json.loads(changes.read_text()) if changes.exists() else None
        self.stops = {
            row["id"]: dict(row)
            for row in self.db.execute(
                "SELECT id, code, name, towards, lat, lon, line_count, kind, lifts FROM stops"
            )
        }
        self.modes = dict(self.db.execute("SELECT id, mode FROM lines"))
        # Kesin saati olmayan, "şu kadar dakikada bir" kalkan güzergâhlar
        self.banded = {r[0] for r in self.db.execute("SELECT DISTINCT pattern_id FROM bands")}
        self.planner = Planner(self)

    @property
    def db(self) -> sqlite3.Connection:
        if not hasattr(self._local, "db"):
            uri = f"file:{(self.folder / 'otobus.sqlite').as_posix()}?mode=ro"
            self._local.db = sqlite3.connect(uri, uri=True)
            self._local.db.row_factory = sqlite3.Row
        return self._local.db

    def index(self) -> dict:
        lines = self.db.execute(
            "SELECT id, code, name, mode, color, operator, source, note, weekday_trips"
            " FROM lines ORDER BY weekday_trips DESC"
        )
        return {
            "lines": [list(r) for r in lines],
            "stops": [
                [s["id"], s["name"], s["towards"], round(s["lat"], 6), round(s["lon"], 6),
                 s["line_count"], s["kind"], self._lift_state(s)]
                for s in self.stops.values()
            ],
            "places": [
                list(r)
                for r in self.db.execute("SELECT id, name, kind, district, lat, lon FROM places")
            ],
        }  # fmt: skip

    def _lift_state(self, stop: dict) -> int | None:
        """1: asansörlü, 0: bilgi yok (metro istasyonu), None: asansör konusu değil."""
        if stop["kind"] != "rail" or stop["lifts"] is None:
            return None
        return int(stop["id"] not in self.planner.no_lift)

    def crowding(self) -> dict:
        """Hat başına {gün: [24]}: o saatin, hattın en yoğun saatine oranı, yüzde."""
        raw: dict[str, dict[int, list[int]]] = {}
        for line, service, hour, n in self.db.execute(
            "SELECT line, service, hour, boardings FROM ridership"
        ):
            raw.setdefault(line, {}).setdefault(service, [0] * 24)[hour] = n
        out = {}
        for line, days in raw.items():
            peak = max(max(hours) for hours in days.values()) or 1
            out[line] = {d: [round(100 * n / peak) for n in hours] for d, hours in days.items()}
        return out

    @staticmethod
    def _shape(blob: bytes) -> list[list[float]]:
        values = memoryview(blob).cast("i")
        return [
            [values[i] / 1e6, values[i + 1] / 1e6, round(values[i + 2] / 65535, 5)]
            for i in range(0, len(values), 3)
        ]

    def shape(self, pattern_id: int) -> list[list[float]]:
        row = self.db.execute("SELECT shape FROM patterns WHERE id=?", (pattern_id,)).fetchone()
        return self._shape(row["shape"])

    def line(self, line_id: str) -> dict | None:
        info = self.db.execute("SELECT * FROM lines WHERE id=?", (line_id,)).fetchone()
        if not info:
            return None
        patterns = []
        for p in self.db.execute(
            "SELECT * FROM patterns WHERE line=? ORDER BY direction DESC, trip_count DESC", (line_id,)
        ).fetchall():
            stops = self.db.execute(
                "SELECT stop_id, dist_m, frac, approx FROM pattern_stops"
                " WHERE pattern_id=? ORDER BY seq",
                (p["id"],),
            )
            trips: dict[int, list] = {s: [] for s in SERVICES}
            for service, start, duration in self.db.execute(
                "SELECT service, start, duration FROM trips WHERE pattern_id=? ORDER BY start",
                (p["id"],),
            ):
                trips[service].append([start, duration])
            bands: dict[int, list] = {s: [] for s in SERVICES}
            for service, first, last, every in self.db.execute(
                "SELECT service, first, last, every FROM bands WHERE pattern_id=? ORDER BY first",
                (p["id"],),
            ):
                bands[service].append([first, last, every])
            patterns.append(
                {
                    "id": p["id"],
                    "bands": bands,
                    "direction": p["direction"],
                    "name": p["name"],
                    "note": p["note"],
                    "from": p["first_stop"],
                    "to": p["headsign"],
                    "ring": bool(p["ring"]),
                    "length": round(p["length_m"]),
                    "tripCount": p["trip_count"],
                    "shape": self._shape(p["shape"]),
                    "stops": [
                        {
                            "id": sid,
                            "name": self.stops[sid]["name"],
                            "lat": self.stops[sid]["lat"],
                            "lon": self.stops[sid]["lon"],
                            "dist": round(dist),
                            "frac": round(frac, 5),
                            "approx": bool(approx),
                        }
                        for sid, dist, frac, approx in stops
                    ],
                    "trips": trips,
                }
            )
        return {"id": line_id, "name": info["name"], "patterns": patterns}

    def stop(self, stop_id: int, service: int) -> dict | None:
        if stop_id not in self.stops:
            return None
        rows = self.db.execute(
            """SELECT p.id, p.line, p.direction, ps.seq,
                      CASE WHEN ps.seq < p.turn_seq THEN p.headsign ELSE p.last_stop END AS headsign,
                      (SELECT MAX(seq) FROM pattern_stops x WHERE x.pattern_id = p.id) AS last_seq,
                      CAST(t.start + t.duration * ps.frac AS INTEGER) AS time
               FROM pattern_stops ps
               JOIN patterns p ON p.id = ps.pattern_id
               JOIN trips t ON t.pattern_id = p.id AND t.service = ?
               WHERE ps.stop_id = ? ORDER BY time""",
            (service, stop_id),
        ).fetchall()
        # Seferin bittiği durakta otobüse binilmez.
        departures = [
            [r["time"], r["line"], r["direction"], r["headsign"], int(r["id"] in self.banded)]
            for r in rows
            if r["seq"] < r["last_seq"]
        ]
        return {**self.stops[stop_id], "departures": departures}

    def around(self, lat: float, lon: float, service: int) -> dict:
        """Bir yerin yürüme mesafesindeki duraklar ve oradan geçen hatlar."""
        near: dict[int, float] = {}
        for radius in AROUND_RADII:
            near = self.planner.near(lat, lon, radius)
            if len(near) >= AROUND_ENOUGH:
                break
        marks = ",".join("?" * len(near))
        lines = self.db.execute(
            f"""SELECT p.line, COUNT(DISTINCT t.rowid) AS n
                FROM pattern_stops ps JOIN patterns p ON p.id = ps.pattern_id
                JOIN trips t ON t.pattern_id = p.id AND t.service = ?
                WHERE ps.stop_id IN ({marks}) GROUP BY p.line ORDER BY n DESC""",
            (service, *near),
        )
        return {
            "lines": [list(r) for r in lines],
            "stops": [
                {"id": sid, "walk": round(dist * WALK_DETOUR)}
                for sid, dist in sorted(near.items(), key=lambda x: x[1])
            ],
        }

    def search(self, text: str, near: tuple[float, float] | None, limit: int) -> list[list]:
        # Mekânlardan önce kurulmuş sürümde tablo yoktur.
        if not self.meta.get("pois"):
            return []
        return search(self.db, text, near, limit, self.place_points)

    @cached_property
    def place_points(self) -> dict[str, tuple[float, float]]:
        """Semt adı -> merkezi. Aynı ad birkaç yerdeyse büyük olan: ilçe, semt, mahalle."""
        order = "CASE kind WHEN 'ilçe' THEN 2 WHEN 'semt' THEN 1 ELSE 0 END"
        rows = self.db.execute(f"SELECT name, lat, lon FROM places ORDER BY {order}")
        return {fold(name): (lat, lon) for name, lat, lon in rows}

    def poi(self, poi_id: str) -> list | None:
        if not self.meta.get("pois"):
            return None
        row = self.db.execute(
            "SELECT id, name, kind, area, lat, lon FROM pois WHERE id=?", (poi_id,)
        ).fetchone()
        return list(row) if row else None

    def plan(
        self,
        a: tuple[float, float],
        b: tuple[float, float],
        service: int,
        groups: frozenset[str] = ALL_GROUPS,
        prefer: str = "fast",
        stepfree: bool = False,
    ) -> dict:
        return self.planner.plan(a, b, service, groups, prefer, stepfree)


class Live:
    """`data/build/current` hangi sürümü gösteriyorsa onu sunar; sürüm değişince geçer."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._dataset: Dataset | None = None

    def get(self) -> Dataset:
        version = (BUILD / "current").read_text().strip()
        if self._dataset is None or self._dataset.version != version:
            with self._lock:
                if self._dataset is None or self._dataset.version != version:
                    self._dataset = Dataset(BUILD / version)
        return self._dataset
