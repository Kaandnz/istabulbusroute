"""A'dan B'ye toplu taşıma yolculukları: aktarmasız ve tek aktarmalı.

Aktarmalı arama iki adımdır. Önce saatlere bakmadan, A'dan binilip B'de inilebilen güzergâh
çiftleri ve en iyi aktarma noktaları bulunur; belirgin biçimde uzun olanlar elenir. Sonra günün
bütün seferleri bu çiftlere yerleştirilir ve başka bir yolculuğun hem daha geç çıkıp hem daha
erken vardığı yolculuklar atılır.
"""

from __future__ import annotations

import math
from bisect import bisect_left
from collections import defaultdict
from dataclasses import dataclass

WALK_SPEED = 1.25  # m/sn
WALK_DETOUR = 1.25  # kuş uçuşu mesafeyi yaklaşık yürüme mesafesine çevirir
WALK_WEIGHT = 1.6  # yürümek, otobüste oturmaktan daha zahmetli sayılır
RADII = (450, 800, 1200)  # A ve B çevresinde durak aranan uzaklıklar
ENOUGH_LINES = 3  # bundan az hat bulunursa daha uzağa bakılır

TRANSFER_RADIUS = 350  # iki otobüs arasında en çok bu kadar uzaktaki durağa yürünür
TRANSFER_BUFFER = 120  # saatler yaklaşık; aktarmada en az bu kadar pay
TRANSFER_PENALTY = 300  # aktarmanın zahmeti, saniye karşılığı
MAX_TRANSFER_WAIT = 45 * 60
SLACK = 30 * 60
MAX_PAIRS = 1200
WORTH_TRANSFER = 300  # aktarmasızdan en az bu kadar erken varmıyorsa aktarmaya değmez

# Kullanıcının açıp kapattığı araç grupları
GROUP_OF = {
    "bus": "bus", "metrobus": "metrobus", "ferry": "ferry", "minibus": "minibus",
    "dolmus": "minibus", "metro": "rail", "tram": "rail", "funicular": "rail", "cable": "rail",
    "train": "rail",
}  # fmt: skip
ALL_GROUPS = frozenset(GROUP_OF.values())

CELL = 0.005  # derece; durak arama ızgarası


def meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    x = (lon2 - lon1) * 111_320 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(x, (lat2 - lat1) * 110_996)


def walk_seconds(distance: float) -> float:
    return distance * WALK_DETOUR / WALK_SPEED


@dataclass(slots=True)
class Route:
    """Bir güzergâhın aramada gereken hali. `time`: ilk duraktan tipik süre, saniye."""

    id: int
    line: str
    group: str
    direction: str
    note: str
    headsign: str
    last_stop: str
    turn_seq: int
    stops: list[int]
    frac: list[float]
    dist: list[float]
    time: list[float]


@dataclass(slots=True)
class Pair:
    """İki otobüslük yolculuk: r1'in b1-e1, r2'nin b2-e2 durakları arası."""

    cost: float
    r1: Route
    b1: int
    e1: int
    r2: Route
    b2: int
    e2: int
    walk: float  # aktarma yürüyüşü, kuş uçuşu m


class Planner:
    def __init__(self, data) -> None:
        self.data = data
        self._routes: dict[int, Route] = {}
        self._trips: dict[tuple[int, int], list[tuple[int, int]]] = {}
        self._around: dict[int, list[tuple[int, float]]] = {}
        self._grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for sid, s in data.stops.items():
            self._grid[int(s["lat"] / CELL), int(s["lon"] / CELL)].append(sid)

    # --- Veriye erişim, ilk kullanımda okunup saklanır ---

    def route(self, pid: int) -> Route:
        if pid not in self._routes:
            p = self.data.db.execute("SELECT * FROM patterns WHERE id=?", (pid,)).fetchone()
            rows = self.data.db.execute(
                "SELECT stop_id, frac, dist_m FROM pattern_stops WHERE pattern_id=? ORDER BY seq",
                (pid,),
            ).fetchall()
            durations = sorted(
                r[0] for r in self.data.db.execute(
                    "SELECT duration FROM trips WHERE pattern_id=?", (pid,)
                )
            )  # fmt: skip
            typical = durations[len(durations) // 2] if durations else 0
            self._routes[pid] = Route(
                pid, p["line"], GROUP_OF[self.data.modes[p["line"]]], p["direction"], p["note"], p["headsign"], p["last_stop"],
                p["turn_seq"], [r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows],
                [typical * r[1] for r in rows],
            )  # fmt: skip
        return self._routes[pid]

    def trips(self, pid: int, service: int) -> list[tuple[int, int]]:
        key = (pid, service)
        if key not in self._trips:
            self._trips[key] = [
                (start, duration)
                for start, duration in self.data.db.execute(
                    "SELECT start, duration FROM trips WHERE pattern_id=? AND service=?"
                    " ORDER BY start",
                    key,
                )
            ]
        return self._trips[key]

    def near(self, lat: float, lon: float, radius: float) -> dict[int, float]:
        reach = math.ceil(radius / 83_000 / CELL)
        row, col = int(lat / CELL), int(lon / CELL)
        found = {}
        for i in range(row - reach, row + reach + 1):
            for j in range(col - reach, col + reach + 1):
                for sid in self._grid.get((i, j), ()):
                    s = self.data.stops[sid]
                    dist = meters(lat, lon, s["lat"], s["lon"])
                    if dist <= radius:
                        found[sid] = dist
        return found

    def around(self, sid: int) -> list[tuple[int, float]]:
        if sid not in self._around:
            s = self.data.stops[sid]
            self._around[sid] = list(self.near(s["lat"], s["lon"], TRANSFER_RADIUS).items())
        return self._around[sid]

    def calls(
        self, stops: dict[int, float], service: int | None, groups: frozenset[str] = ALL_GROUPS
    ) -> dict[int, dict[int, float]]:
        """Bu duraklardan geçen güzergâhlar: güzergâh -> {durak sırası: yürüme uzaklığı}."""
        calls: dict[int, dict[int, float]] = defaultdict(dict)
        ids = list(stops)
        for i in range(0, len(ids), 500):
            chunk = ids[i : i + 500]
            marks = ",".join("?" * len(chunk))
            for pid, seq, sid in self.data.db.execute(
                f"SELECT pattern_id, seq, stop_id FROM pattern_stops WHERE stop_id IN ({marks})",
                chunk,
            ):
                calls[pid][seq] = stops[sid]
        return {
            pid: hits
            for pid, hits in calls.items()
            if self.route(pid).group in groups and (service is None or self.trips(pid, service))
        }

    # --- Arama ---

    def plan(
        self,
        a: tuple[float, float],
        b: tuple[float, float],
        service: int,
        groups: frozenset[str] = ALL_GROUPS,
    ) -> dict:
        direct = []
        radius = RADII[0]
        for radius in RADII:
            direct = self._direct(a, b, radius, service, groups)
            if len({r.line for r, _, _ in direct}) >= ENOUGH_LINES:
                break

        journeys = []  # (evden çıkış, varış, seçenek anahtarı, saatler)
        options: dict[tuple, list[tuple[Route, int, int]]] = {}
        near_a, near_b = self.near(*a, RADII[-1]), self.near(*b, RADII[-1])
        for r, i, j in direct:
            key = (r.id, i, j)
            options[key] = [(r, i, j)]
            out = walk_seconds(near_a[r.stops[i]])
            back = walk_seconds(near_b[r.stops[j]])
            for start, duration in self.trips(r.id, service):
                t1, t2 = int(start + duration * r.frac[i]), int(start + duration * r.frac[j])
                journeys.append((t1 - out, t2 + back, key, (t1, t2)))

        # Yürüyerek varılacak kadar yakınsa aktarma aranmaz.
        if walk_seconds(meters(*a, *b)) > 20 * 60:
            # Hep en geniş çevreye bakılır: biraz uzaktaki metrobüs, kapıdaki seyrek hattan iyidir.
            pairs = self._pairs(a, b, RADII[-1], service, groups)
            journeys += self._ride_pairs(pairs, near_a, near_b, service, options)

        kept = self._worthwhile(journeys, options)
        used = list(dict.fromkeys(j[2] for j in kept))
        index = {key: i for i, key in enumerate(used)}
        shapes = {r.id for key in used for r, _, _ in options[key]}
        return {
            "options": [self._describe(options[key], near_a, near_b) for key in used],
            "journeys": [[index[key], *times] for _, _, key, times in kept],
            "shapes": {pid: self.data.shape(pid) for pid in shapes},
            # Bugün yok ama başka gün var mı: kullanıcıya gün değiştirmesini söylemek için.
            "otherDays": not direct and bool(self._direct(a, b, RADII[-1], None, groups)),
        }

    def _direct(
        self, a, b, radius: float, service: int | None, groups: frozenset[str]
    ) -> list[tuple[Route, int, int]]:
        from_a = self.calls(self.near(*a, radius), service, groups)
        from_b = self.calls(self.near(*b, radius), service, groups)
        straight = meters(*a, *b)
        found = []
        for pid in from_a.keys() & from_b.keys():
            r = self.route(pid)
            best = None
            for i, walk_a in from_a[pid].items():
                for j, walk_b in from_b[pid].items():
                    if j <= i:
                        continue
                    ride = r.time[j] - r.time[i]
                    cost = ride + WALK_WEIGHT * walk_seconds(walk_a + walk_b)
                    if best is None or cost < best[0]:
                        best = (cost, i, j, walk_a + walk_b)
            # Yürüyüşü yolculuktan uzun olan veya ters yöne dolanan seçenek işe yaramaz.
            if best and best[3] < straight and r.dist[best[2]] - r.dist[best[1]] <= (
                2.5 * straight + 3000
            ):
                found.append((r, best[1], best[2]))
        return found

    def _pairs(
        self, a, b, radius: float, service: int, groups: frozenset[str]
    ) -> list[Pair]:
        """Saatlere bakmadan, en az zahmetli güzergâh çiftleri ve aktarma yerleri."""
        # reach[durak]: A'dan bir otobüsle bu durağa gelmenin yolları
        reach: dict[int, list[tuple[float, Route, int, int]]] = defaultdict(list)
        for pid, hits in self.calls(self.near(*a, radius), service, groups).items():
            r = self.route(pid)
            best, board = math.inf, -1
            for seq, sid in enumerate(r.stops):
                if board >= 0:
                    reach[sid].append((best + r.time[seq], r, board, seq))
                if seq in hits:
                    value = WALK_WEIGHT * walk_seconds(hits[seq]) - r.time[seq]
                    if value < best:
                        best, board = value, seq
        # leave[durak]: bu duraktan bir otobüsle B'ye varmanın yolları
        leave: dict[int, list[tuple[float, Route, int, int]]] = defaultdict(list)
        for pid, hits in self.calls(self.near(*b, radius), service, groups).items():
            r = self.route(pid)
            best, alight = math.inf, -1
            for seq in range(len(r.stops) - 1, -1, -1):
                if alight >= 0:
                    leave[r.stops[seq]].append((best - r.time[seq], r, seq, alight))
                if seq in hits:
                    value = WALK_WEIGHT * walk_seconds(hits[seq]) + r.time[seq]
                    if value < best:
                        best, alight = value, seq
        for ways in (*reach.values(), *leave.values()):
            ways.sort(key=lambda w: w[0])

        links = []
        for x, ways in reach.items():
            for y, walk in self.around(x):
                if y in leave:
                    base = WALK_WEIGHT * walk_seconds(walk)
                    links.append((ways[0][0] + base + leave[y][0][0], x, y, walk, base))
        if not links:
            return []
        # Pay geniş tutulur: en kısa yolun otobüsü seyrekse, biraz uzunu daha erken vardırabilir.
        limit = min(link[0] for link in links)
        limit += max(SLACK, 0.6 * limit)

        best_pair: dict[tuple[int, int], Pair] = {}
        for cost, x, y, walk, base in links:
            if cost > limit:
                continue
            for c1, r1, b1, e1 in reach[x]:
                if c1 + base + leave[y][0][0] > limit:
                    break
                for c2, r2, b2, e2 in leave[y]:
                    total = c1 + base + c2
                    if total > limit:
                        break
                    if r1.line == r2.line:
                        continue
                    known = best_pair.get((r1.id, r2.id))
                    if known is None or total < known.cost:
                        best_pair[r1.id, r2.id] = Pair(total, r1, b1, e1, r2, b2, e2, walk)

        def effort(p: Pair) -> float:
            # Seyrek geçen hatta ortalama bekleme de zahmettir.
            waits = (18 * 3600 / len(self.trips(r.id, service)) / 2 for r in (p.r1, p.r2))
            return p.cost + sum(min(w, 20 * 60) for w in waits)

        return sorted(best_pair.values(), key=effort)[:MAX_PAIRS]

    def _ride_pairs(self, pairs: list[Pair], near_a, near_b, service: int, options: dict) -> list:
        """Çiftlere günün seferlerini yerleştirir: ilk otobüsten inince yetişilen ilk ikinci."""
        boards: dict[tuple[int, int], tuple[list[float], list[tuple[int, int]]]] = {}
        journeys = []
        for p in pairs:
            at = (p.r2.id, p.b2)
            if at not in boards:
                rows = sorted(
                    (start + duration * p.r2.frac[p.b2], start, duration)
                    for start, duration in self.trips(p.r2.id, service)
                )
                boards[at] = [r[0] for r in rows], [(r[1], r[2]) for r in rows]
            times, trips = boards[at]
            key = (p.r1.id, p.b1, p.e1, p.r2.id, p.b2, p.e2)
            options[key] = [(p.r1, p.b1, p.e1), (p.r2, p.b2, p.e2)]
            out = walk_seconds(near_a[p.r1.stops[p.b1]])
            back = walk_seconds(near_b[p.r2.stops[p.e2]])
            change = walk_seconds(p.walk) + TRANSFER_BUFFER
            for start, duration in self.trips(p.r1.id, service):
                t1 = start + duration * p.r1.frac[p.b1]
                t2 = start + duration * p.r1.frac[p.e1]
                n = bisect_left(times, t2 + change)
                if n == len(times) or times[n] - t2 > MAX_TRANSFER_WAIT:
                    continue
                t4 = trips[n][0] + trips[n][1] * p.r2.frac[p.e2]
                journeys.append(
                    (t1 - out, t4 + back, key, (int(t1), int(t2), int(times[n]), int(t4)))
                )
        return journeys

    @staticmethod
    def _worthwhile(journeys: list, options: dict) -> list:
        """Aktarmasızların hepsi kalır; aktarmalı olan ancak zaman kazandırıyorsa kalır."""
        # Geç çıkandan erkene doğru: sonradan çıkıp daha erken varan varsa bekleyen kazanır.
        journeys.sort(key=lambda j: (-j[0], j[1], len(j[3])))
        best_direct = best_change = math.inf
        kept = []
        for journey in journeys:
            arrive = journey[1]
            if len(options[journey[2]]) == 1:
                best_direct = min(best_direct, arrive)
            elif arrive + WORTH_TRANSFER <= best_direct and arrive < best_change:
                best_change = arrive
            else:
                continue
            kept.append(journey)
        kept.sort(key=lambda j: (j[3][0], j[1]))
        return kept

    def _describe(self, legs: list[tuple[Route, int, int]], near_a, near_b) -> dict:
        first, last = legs[0], legs[-1]
        walks = [near_a[first[0].stops[first[1]]]]
        for (r1, _, e1), (r2, b2, _) in zip(legs, legs[1:]):
            x, y = self.data.stops[r1.stops[e1]], self.data.stops[r2.stops[b2]]
            walks.append(meters(x["lat"], x["lon"], y["lat"], y["lon"]))
        walks.append(near_b[last[0].stops[last[2]]])
        return {
            "legs": [
                {
                    "pattern": r.id,
                    "line": r.line,
                    "direction": r.direction,
                    "headsign": r.headsign if i < r.turn_seq else r.last_stop,
                    "note": r.note,
                    "board": self._place(r.stops[i]),
                    "alight": self._place(r.stops[j]),
                    "frac": [r.frac[i], r.frac[j]],
                    "distance": round(r.dist[j] - r.dist[i]),
                    "stopCount": j - i,
                    # Saatleri kesin değil, sıklıktan türetildi
                    "loose": r.id in self.data.banded,
                }
                for r, i, j in legs
            ],
            "walks": [
                {"distance": round(w * WALK_DETOUR), "seconds": round(walk_seconds(w))}
                for w in walks
            ],
        }

    def _place(self, sid: int) -> dict:
        s = self.data.stops[sid]
        return {"id": sid, "name": s["name"], "lat": s["lat"], "lon": s["lon"]}
