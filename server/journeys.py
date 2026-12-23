"""A'dan B'ye toplu taşıma yolculukları (en çok iki aktarma) ve bir noktadan erişilebilen yerler.

Aktarmalı arama iki adımdır. Önce saatlere bakmadan, A'dan binilip B'de inilebilen güzergâh
zincirleri ve en iyi aktarma noktaları bulunur; belirgin biçimde uzun olanlar elenir. Sonra günün
bütün seferleri bu zincirlere yerleştirilir ve başka bir yolculuğun hem daha geç çıkıp hem daha
erken vardığı yolculuklar atılır.
"""

from __future__ import annotations

import math
from bisect import bisect_left
from collections import defaultdict
from dataclasses import dataclass

WALK_SPEED = 1.25  # m/sn
WALK_DETOUR = 1.25  # kuş uçuşu mesafeyi yaklaşık yürüme mesafesine çevirir
ENOUGH_LINES = 3  # bundan az hat bulunursa daha uzağa bakılır

TRANSFER_BUFFER = 120  # saatler yaklaşık; aktarmada en az bu kadar pay
MAX_TRANSFER_WAIT = 45 * 60
SLACK = 30 * 60
MARGIN = 5 * 60
MAX_PAIRS = 1200
MAX_TRIPLES = 900
BRANCHES = 4  # iki aktarmalı aramada her durakta akılda tutulan ayrı hat sayısı

REACH_WALK = 1200  # "nereye ulaşırım"da ilk durağa en çok bu kadar yürünür
REACH_BUFFER = 60
REACH_BOARDINGS = 3

CELL = 0.005  # derece; durak arama ızgarası

# Kullanıcının açıp kapattığı araç grupları
GROUP_OF = {
    "bus": "bus", "metrobus": "metrobus", "ferry": "ferry", "minibus": "minibus",
    "dolmus": "minibus", "metro": "rail", "tram": "rail", "funicular": "rail", "cable": "rail",
    "train": "rail",
}  # fmt: skip
ALL_GROUPS = frozenset(GROUP_OF.values())


@dataclass(frozen=True, slots=True)
class Prefs:
    """Yolcunun tercihi. Süreler saniye, uzaklıklar metre."""

    walk_weight: float = 1.6  # yürümek, araçta oturmaktan bu kadar zahmetli sayılır
    walk_extra: float = 0.0  # iki yolculuk karşılaştırılırken yürümenin varışa eklenen cezası
    worth: float = 300.0  # her aktarma, en az bu kadar erken vardırıyorsa değer
    radii: tuple[int, ...] = (450, 800, 1200)  # A ve B çevresinde durak aranan uzaklıklar
    transfer_radius: int = 350  # iki araç arasında en çok bu kadar yürünür


PREFS = {
    "fast": Prefs(),
    "walk": Prefs(walk_weight=4.0, walk_extra=2.0, radii=(300, 500, 800), transfer_radius=250),
    "few": Prefs(worth=900.0),
}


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


Leg = tuple[Route, int, int]  # güzergâh, biniş ve iniş durağının sırası
Way = tuple[float, Route, int, int]  # zahmet, güzergâh, biniş, iniş


@dataclass(slots=True)
class Query:
    service: int
    groups: frozenset[str]
    prefs: Prefs
    blocked: frozenset[int]  # kullanılamayan duraklar (asansörsüz istasyon)

    def walk(self, distance: float) -> float:
        return self.prefs.walk_weight * walk_seconds(distance)


class Planner:
    def __init__(self, data) -> None:
        self.data = data
        self._trips: dict[tuple[int, int], tuple[list[int], list[int], int]] = {}
        self._around: dict[tuple[int, int], list[tuple[int, float]]] = {}
        self._grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for sid, s in data.stops.items():
            self._grid[int(s["lat"] / CELL), int(s["lon"] / CELL)].append(sid)
        self.routes = self._load_routes()
        self.at: dict[int, list[tuple[int, int]]] = defaultdict(list)  # durak -> (güzergâh, sıra)
        for r in self.routes.values():
            for seq, sid in enumerate(r.stops):
                self.at[sid].append((r.id, seq))
        self.no_lift = self._without_lift()

    # --- Veri ---

    def _load_routes(self) -> dict[int, Route]:
        db = self.data.db
        typical = dict(
            db.execute("SELECT pattern_id, AVG(duration) FROM trips GROUP BY pattern_id").fetchall()
        )
        routes = {}
        for p in db.execute(
            "SELECT id, line, direction, note, headsign, last_stop, turn_seq FROM patterns"
        ):
            routes[p[0]] = Route(
                p[0], p[1], GROUP_OF[self.data.modes[p[1]]], p[2], p[3], p[4], p[5], p[6],
                [], [], [], [],
            )  # fmt: skip
        for pid, sid, frac, dist in db.execute(
            "SELECT pattern_id, stop_id, frac, dist_m FROM pattern_stops ORDER BY pattern_id, seq"
        ):
            r = routes[pid]
            r.stops.append(sid)
            r.frac.append(frac)
            r.dist.append(dist)
            r.time.append(typical.get(pid, 0.0) * frac)
        return routes

    def _without_lift(self) -> frozenset[int]:
        """Asansörü doğrulanamayan metro istasyonları.

        Kaynakta 0, yeni istasyonlarda "bilgi girilmemiş" demek; aynı yerdeki öteki hattın
        kaydında asansör varsa istasyon asansörlü sayılır.
        """
        found = set()
        for sid, s in self.data.stops.items():
            if s["lifts"] == 0 and not any(
                (self.data.stops[o]["lifts"] or 0) > 0
                and self.data.stops[o]["name"] == s["name"]
                for o in self.near(s["lat"], s["lon"], 300)
            ):
                found.add(sid)
        return frozenset(found)

    def trips(self, pid: int, service: int) -> tuple[list[int], list[int], int]:
        """Kalkışlar, süreler ve en uzun süre; kalkışa göre sıralı."""
        key = (pid, service)
        if key not in self._trips:
            rows = self.data.db.execute(
                "SELECT start, duration FROM trips WHERE pattern_id=? AND service=? ORDER BY start",
                key,
            ).fetchall()
            durations = [r[1] for r in rows]
            self._trips[key] = [r[0] for r in rows], durations, max(durations, default=0)
        return self._trips[key]

    def wait(self, pid: int, service: int) -> float:
        """Ortalama bekleme. Zahmete katılmazsa seyrek ama kısa hat, sık geçeni listeden iter."""
        return min(20 * 60, 9 * 3600 / len(self.trips(pid, service)[0]))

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

    def around(self, sid: int, radius: int) -> list[tuple[int, float]]:
        key = (sid, radius)
        if key not in self._around:
            s = self.data.stops[sid]
            self._around[key] = list(self.near(s["lat"], s["lon"], radius).items())
        return self._around[key]

    def calls(self, stops: dict[int, float], q: Query, any_day: bool = False) -> dict[int, dict]:
        """Bu duraklardan geçen güzergâhlar: güzergâh -> {durak sırası: yürüme uzaklığı}."""
        calls: dict[int, dict[int, float]] = defaultdict(dict)
        for sid, dist in stops.items():
            if sid not in q.blocked:
                for pid, seq in self.at.get(sid, ()):
                    calls[pid][seq] = dist
        return {
            pid: hits
            for pid, hits in calls.items()
            if self.routes[pid].group in q.groups
            and (any_day or self.trips(pid, q.service)[0])
        }

    # --- Yolculuk ---

    def plan(
        self,
        a: tuple[float, float],
        b: tuple[float, float],
        service: int,
        groups: frozenset[str] = ALL_GROUPS,
        prefer: str = "fast",
        stepfree: bool = False,
    ) -> dict:
        prefs = PREFS[prefer]
        q = Query(service, groups, prefs, self.no_lift if stepfree else frozenset())
        radii = prefs.radii
        result = self._search(a, b, q, radii)
        if not result["journeys"] and radii[-1] < PREFS["fast"].radii[-1]:
            # Az yürüme istendi ama yakında hiçbir şey yok: hiç göstermemektense uzağa bak.
            result = self._search(a, b, q, PREFS["fast"].radii)
        return result

    def _search(self, a, b, q: Query, radii: tuple[int, ...]) -> dict:
        near_a, near_b = self.near(*a, radii[-1]), self.near(*b, radii[-1])
        direct: list[Leg] = []
        for radius in radii:
            direct = self._direct(a, b, radius, q)
            if len({r.line for r, _, _ in direct}) >= ENOUGH_LINES:
                break
        chains: list[tuple[Leg, ...]] = [(leg,) for leg in direct]
        # Yürüyerek varılacak kadar yakınsa aktarma aranmaz.
        if walk_seconds(meters(*a, *b)) > 20 * 60:
            # Aktarma, aktarmasızdan hızlı olmak zorunda: ondan uzun sürecekler hiç hesaplanmaz.
            cap = min(
                (
                    q.walk(near_a[r.stops[i]] + near_b[r.stops[j]])
                    + r.time[j] - r.time[i] + self.wait(r.id, q.service)
                    for r, i, j in direct
                ),
                default=math.inf,
            )  # fmt: skip
            chains += self._transfers(near_a, near_b, q, cap)

        journeys = []  # (evden çıkış, varış, zincir sırası, saatler)
        boards: dict = {}
        cost_of_walk = []
        for n, chain in enumerate(chains):
            walks = self._walks(chain, near_a, near_b)
            cost_of_walk.append(sum(walks))
            journeys += self._ride(chain, walks, n, q.service, boards)

        kept = self._worthwhile(journeys, chains, cost_of_walk, q.prefs)
        used = list(dict.fromkeys(j[2] for j in kept))
        index = {n: i for i, n in enumerate(used)}
        shapes = {r.id for n in used for r, _, _ in chains[n]}
        return {
            "options": [self._describe(chains[n], near_a, near_b) for n in used],
            "journeys": [[index[n], *times] for _, _, n, times in kept],
            "shapes": {pid: self.data.shape(pid) for pid in shapes},
            # Bugün yok ama başka gün var mı: kullanıcıya gün değiştirmesini söylemek için.
            "otherDays": not direct and bool(self._direct(a, b, radii[-1], q, any_day=True)),
        }

    def _direct(self, a, b, radius: float, q: Query, any_day: bool = False) -> list[Leg]:
        from_a = self.calls(self.near(*a, radius), q, any_day)
        from_b = self.calls(self.near(*b, radius), q, any_day)
        straight = meters(*a, *b)
        found = []
        for pid in from_a.keys() & from_b.keys():
            r = self.routes[pid]
            best = None
            for i, walk_a in from_a[pid].items():
                for j, walk_b in from_b[pid].items():
                    if j <= i:
                        continue
                    cost = r.time[j] - r.time[i] + q.walk(walk_a + walk_b)
                    if best is None or cost < best[0]:
                        best = (cost, i, j, walk_a + walk_b)
            # Yürüyüşü yolculuktan uzun olan veya ters yöne dolanan seçenek işe yaramaz.
            if best and best[3] < straight and r.dist[best[2]] - r.dist[best[1]] <= (
                2.5 * straight + 3000
            ):
                found.append((r, best[1], best[2]))
        return found

    def _reaching(self, near: dict[int, float], q: Query) -> dict[int, list[Way]]:
        """durak -> A'dan tek araçla bu durağa gelmenin yolları, az zahmetliden çoğa."""
        ways: dict[int, list[Way]] = defaultdict(list)
        for pid, hits in self.calls(near, q).items():
            r = self.routes[pid]
            pause = self.wait(pid, q.service)
            best, board = math.inf, -1
            for seq, sid in enumerate(r.stops):
                if board >= 0 and sid not in q.blocked:
                    ways[sid].append((best + r.time[seq], r, board, seq))
                if seq in hits:
                    value = q.walk(hits[seq]) + pause - r.time[seq]
                    if value < best:
                        best, board = value, seq
        for w in ways.values():
            w.sort(key=lambda x: x[0])
        return ways

    def _leaving(self, near: dict[int, float], q: Query) -> dict[int, list[Way]]:
        """durak -> buradan tek araçla B'ye varmanın yolları, az zahmetliden çoğa."""
        ways: dict[int, list[Way]] = defaultdict(list)
        for pid, hits in self.calls(near, q).items():
            r = self.routes[pid]
            pause = self.wait(pid, q.service)
            best, alight = math.inf, -1
            for seq in range(len(r.stops) - 1, -1, -1):
                sid = r.stops[seq]
                if alight >= 0 and sid not in q.blocked:
                    ways[sid].append((best - r.time[seq], r, seq, alight))
                if seq in hits:
                    value = q.walk(hits[seq]) + pause + r.time[seq]
                    if value < best:
                        best, alight = value, seq
        for w in ways.values():
            w.sort(key=lambda x: x[0])
        return ways

    def _transfers(self, near_a, near_b, q: Query, cap: float) -> list[tuple[Leg, ...]]:
        reach, leave = self._reaching(near_a, q), self._leaving(near_b, q)
        pairs, best = self._pairs(reach, leave, q, cap)
        triples = self._triples(reach, leave, q, best, cap)

        chosen = sorted(pairs, key=lambda c: c[0])[:MAX_PAIRS]
        chosen += sorted(triples, key=lambda c: c[0])[:MAX_TRIPLES]
        return [chain for _, chain in chosen]

    def _pairs(self, reach, leave, q: Query, cap: float) -> tuple[list, float]:
        links = []
        for x, ways in reach.items():
            for y, walk in self.around(x, q.prefs.transfer_radius):
                if y in leave:
                    base = q.walk(walk)
                    links.append((ways[0][0] + base + leave[y][0][0], x, y, base))
        if not links:
            return [], math.inf
        best = min(link[0] for link in links)
        # Pay geniş tutulur: en kısa yolun aracı seyrekse, biraz uzunu daha erken vardırabilir.
        limit = min(best + max(SLACK, 0.6 * best), cap + MARGIN)
        found: dict[tuple[int, int], tuple[float, tuple[Leg, ...]]] = {}
        for cost, x, y, base in links:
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
                    known = found.get((r1.id, r2.id))
                    if known is None or total < known[0]:
                        found[r1.id, r2.id] = (total, ((r1, b1, e1), (r2, b2, e2)))
        return list(found.values()), best

    def _triples(self, reach, leave, q: Query, best_pair: float, cap: float) -> list:
        """A'dan bir araçla gelinen ve B'ye bir araçla gidilen yerleri bağlayan üçüncü araçlar."""

        def spread(ways: dict[int, list[Way]]) -> dict[int, list[Way]]:
            """Aktarma yürüyüşüyle komşu duraklara yay; durak başına en iyi birkaç ayrı hat kalır."""
            out: dict[int, dict[str, Way]] = defaultdict(dict)
            for x, options in ways.items():
                if options[0][0] > cap:
                    continue
                lines: dict[str, Way] = {}
                for o in options:
                    if o[1].line not in lines:
                        lines[o[1].line] = o
                        if len(lines) == BRANCHES:
                            break
                for y, walk in self.around(x, q.prefs.transfer_radius):
                    if y in q.blocked:
                        continue
                    base = q.walk(walk) + TRANSFER_BUFFER
                    here = out[y]
                    for line, o in lines.items():
                        known = here.get(line)
                        if known is None or o[0] + base < known[0]:
                            here[line] = (o[0] + base, *o[1:])
            return {
                y: sorted(here.values(), key=lambda w: w[0])[:BRANCHES] for y, here in out.items()
            }

        come, go = spread(reach), spread(leave)
        if not come or not go:
            return []
        middles = {p for s in come for p, _ in self.at.get(s, ())}
        middles &= {p for s in go for p, _ in self.at.get(s, ())}
        found = []
        best = best_pair
        for pid in middles:
            r = self.routes[pid]
            if r.group not in q.groups or not self.trips(pid, q.service)[0]:
                continue
            pause = self.wait(pid, q.service)
            value, board = math.inf, -1
            total, spot = math.inf, (0, 0)
            for seq, sid in enumerate(r.stops):
                t = r.time[seq]
                if board >= 0 and sid in go:
                    cost = value + t + go[sid][0][0]
                    if cost < total:
                        total, spot = cost, (board, seq)
                if sid in come:
                    v = come[sid][0][0] + pause - t
                    if v < value:
                        value, board = v, seq
            if total < math.inf:
                found.append((total, r, *spot))
                best = min(best, total)
        limit = min(best + max(SLACK, 0.5 * best), cap)
        chains = []
        for _, r, i, j in found:
            ride = r.time[j] - r.time[i] + self.wait(r.id, q.service)
            for c1, r1, b1, e1 in come[r.stops[i]]:
                for c3, r3, b3, e3 in go[r.stops[j]]:
                    if c1 + ride + c3 <= limit and len({r1.line, r.line, r3.line}) == 3:
                        legs = ((r1, b1, e1), (r, i, j), (r3, b3, e3))
                        chains.append((c1 + ride + c3, legs))
        return chains

    def _walks(self, chain: tuple[Leg, ...], near_a, near_b) -> list[float]:
        """İlk durağa, aktarmalarda ve son duraktan sonra yürünen süreler, saniye."""
        first, last = chain[0], chain[-1]
        walks = [walk_seconds(near_a[first[0].stops[first[1]]])]
        for (r1, _, e1), (r2, b2, _) in zip(chain, chain[1:]):
            walks.append(walk_seconds(self._between(r1.stops[e1], r2.stops[b2])))
        walks.append(walk_seconds(near_b[last[0].stops[last[2]]]))
        return walks

    def _between(self, a: int, b: int) -> float:
        x, y = self.data.stops[a], self.data.stops[b]
        return meters(x["lat"], x["lon"], y["lat"], y["lon"])

    def _ride(self, chain, walks: list[float], n: int, service: int, boards: dict) -> list[tuple]:
        """Zincire günün seferlerini yerleştirir: inince yetişilen ilk araca binilir."""
        rest = []
        for (r, i, j), walk in zip(chain[1:], walks[1:]):
            key = (r.id, i)
            if key not in boards:
                starts, durations, _ = self.trips(r.id, service)
                rows = sorted((s + d * r.frac[i], s, d) for s, d in zip(starts, durations))
                boards[key] = [x[0] for x in rows], rows
            rest.append((*boards[key], r.frac[j], walk + TRANSFER_BUFFER))
        r, i, j = chain[0]
        fi, fj = r.frac[i], r.frac[j]
        out = []
        starts, durations, _ = self.trips(r.id, service)
        for start, duration in zip(starts, durations):
            off = start + duration * fj
            times = [int(start + duration * fi), int(off)]
            for when, rows, frac, change in rest:
                k = bisect_left(when, off + change)
                if k == len(when) or when[k] - off > MAX_TRANSFER_WAIT:
                    break
                on, s, d = rows[k]
                off = s + d * frac
                times += (int(on), int(off))
            else:
                out.append((times[0] - walks[0], off + walks[-1], n, tuple(times)))
        return out

    @staticmethod
    def _worthwhile(journeys: list, chains: list, walked: list[float], prefs: Prefs) -> list:
        """Aktarmasızların hepsi kalır; her aktarma ancak yeterince zaman kazandırıyorsa kalır."""
        # Geç çıkandan erkene doğru: sonradan çıkıp daha erken varan varsa bekleyen kazanır.
        scored = [(j[1] + prefs.walk_extra * walked[j[2]], j) for j in journeys]
        scored.sort(key=lambda x: (-x[1][0], x[0], len(x[1][3])))
        best = [math.inf, math.inf, math.inf, math.inf]  # araç sayısına göre en erken varış
        kept = []
        for arrive, journey in scored:
            legs = len(chains[journey[2]])
            if legs > 1:
                fewer = min(best[:legs])
                if arrive + prefs.worth > fewer or arrive >= best[legs]:
                    continue
            best[legs] = min(best[legs], arrive)
            kept.append(journey)
        kept.sort(key=lambda j: (j[3][0], j[1]))
        return kept

    def _describe(self, chain: tuple[Leg, ...], near_a, near_b) -> dict:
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
                for r, i, j in chain
            ],
            "walks": [
                {"distance": round(s * WALK_SPEED), "seconds": round(s)}
                for s in self._walks(chain, near_a, near_b)
            ],
        }

    def _place(self, sid: int) -> dict:
        s = self.data.stops[sid]
        return {"id": sid, "name": s["name"], "lat": s["lat"], "lon": s["lon"]}

    # --- Nereye ulaşırım ---

    def reach(
        self,
        at: tuple[float, float],
        when: int,
        service: int,
        groups: frozenset[str] = ALL_GROUPS,
        horizon: int = 3600,
        stepfree: bool = False,
    ) -> dict[int, int]:
        """`when` saatinde yola çıkınca `horizon` içinde varılan duraklar ve geçen saniye."""
        blocked = self.no_lift if stepfree else frozenset()
        # Gece yarısından sonraki seferler tarifede önceki günün 24:00 sonrasıdır.
        now = when + 86400 if when < 3 * 3600 else when
        deadline = now + horizon
        best = {
            s: now + walk_seconds(d) for s, d in self.near(*at, REACH_WALK).items() if s not in blocked
        }
        fresh = set(best)
        for boarding in range(REACH_BOARDINGS):
            pause = REACH_BUFFER if boarding else 0
            earlier = dict(best)
            queue: dict[int, int] = {}
            for s in fresh:
                for pid, seq in self.at.get(s, ()):
                    if seq < queue.get(pid, 1 << 30):
                        queue[pid] = seq
            changed: dict[int, float] = {}
            for pid, first in queue.items():
                r = self.routes[pid]
                if r.group not in groups:
                    continue
                starts, durations, longest = self.trips(pid, service)
                if not starts:
                    continue
                start = duration = 0
                riding = False
                for seq in range(first, len(r.stops)):
                    sid, f = r.stops[seq], r.frac[seq]
                    here = start + duration * f if riding else math.inf
                    if riding and here > deadline:
                        riding, here = False, math.inf
                    if sid in blocked:
                        continue
                    if here < best.get(sid, math.inf):
                        best[sid] = changed[sid] = here
                    if sid in fresh:
                        ready = earlier[sid] + pause
                        if ready < here:
                            k = bisect_left(starts, ready - longest * f)
                            while k < len(starts) and starts[k] + durations[k] * f < ready:
                                k += 1
                            if k < len(starts) and starts[k] + durations[k] * f < min(here, deadline):
                                start, duration, riding = starts[k], durations[k], True
            fresh = set(changed)
            for s, t in changed.items():
                for y, walk in self.around(s, PREFS["fast"].transfer_radius):
                    then = t + walk_seconds(walk)
                    if then < best.get(y, math.inf) and then <= deadline and y not in blocked:
                        best[y] = then
                        fresh.add(y)
            if not fresh:
                break
        return {s: round(t - now) for s, t in best.items() if t <= deadline}
