"""Metro, tramvay, füniküler ve teleferik: Metro İstanbul'un güncel istasyon ve tarifeleri.

`manual_lines.json` hiçbir kaynakta tarifesi olmayan hatlar içindir (şimdilik M11). Yeni açılan bir
hattı İBB'nin dosyalarını beklemeden eklemek için de oraya yazmak yeterlidir.
"""

from __future__ import annotations

import heapq
import json
import math
import re
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

from clean import Line, Pattern, Stop
from geometry import follow, pack_shape
from places import slug
from roads import to_xy

API_OFFSET = 20_000_000
MANUAL_OFFSET = 30_000_000
MANUAL = Path(__file__).with_name("manual_lines.json")

MODES = {"M": "metro", "T": "tram", "F": "funicular", "TF": "cable"}
# Durmalar dahil ortalama hız, km/s. İBB'nin 2024 tarifesindeki uçtan uca sürelerden.
SPEEDS = {
    "M1A": 36, "M1B": 38.5, "M2": 39, "M3": 39.5, "M4": 40, "M5": 38, "M6": 25, "M7": 37, "M8": 38,
    "M9": 31, "T1": 16, "T4": 16, "T3": 13, "F1": 16, "TF1": 5, "TF2": 8,
}  # fmt: skip
DEFAULT_SPEED = {"metro": 38, "tram": 18, "funicular": 15, "cable": 6}
# Ana hattın dışında kalan istasyon; yalnızca kendi mekik seferinde durulur.
BRANCH = {"M2": {"Seyrantepe"}}
LOOPS = {"T3"}  # tek yönde dolaşır
# M1B'nin Yenikapı–Otogar arası M1A ile ortaktır, çizimi de oradadır.
DRAWINGS = {"M1B": ("M1B Otogar", "M1A")}
PLATFORM = 70.0  # m; istasyon noktasının iki yanındaki raylar
LINK = 60.0  # m; çizimde uçları birleşmemiş ray parçalarını bağlar


class Rails:
    """Mevcut ray çizimlerinden, istasyonlar arasında yol bulunabilen ağ."""

    def __init__(self, path: Path):
        self.features = json.loads(path.read_text("utf-8-sig"))["features"]
        self._graphs: dict[str, tuple[list, dict]] = {}

    def _graph(self, code: str) -> tuple[list, dict]:
        if code in self._graphs:
            return self._graphs[code]
        starts = DRAWINGS.get(code, (code,))
        named = [
            f
            for f in self.features
            if any(re.match(rf"{re.escape(s)}\b", f["properties"]["PROJE_AD_KISA"]) for s in starts)
        ]
        # Uzatmaların çizimleri de aynı adla başlar. Yalnızca hattın mevcut çizimi hiç yoksa
        # (M12 gibi, açıldığı halde "inşaat" görünenler) inşaat etiketlisi kullanılır.
        built = [f for f in named if f["properties"]["PROJE_ASAMA"] != "İnşaat Aşamasında"]
        nodes: list[tuple[float, float]] = []
        index: dict[tuple[int, int], int] = {}
        edges = defaultdict(list)
        tips = []
        for f in built or named:
            g = f["geometry"]
            for part in g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
                last = None
                ids = []
                for lon, lat, *_ in part:
                    x, y = to_xy(lat, lon)
                    key = (round(x), round(y))
                    if key not in index:
                        index[key] = len(nodes)
                        nodes.append((x, y))
                    i = index[key]
                    if last is not None and i != last:
                        d = math.dist(nodes[i], nodes[last])
                        edges[i].append((last, d))
                        edges[last].append((i, d))
                    last = i
                    ids.append(i)
                tips += [ids[0], ids[-1]]
        for a in set(tips):
            for b, xy in enumerate(nodes):
                d = math.dist(nodes[a], xy)
                if 0 < d <= LINK:
                    edges[a].append((b, d * 2))
                    edges[b].append((a, d * 2))
        self._graphs[code] = nodes, edges
        return self._graphs[code]

    def path(self, code: str, stops: list[tuple[float, float]]) -> list[tuple[float, float]] | None:
        nodes, edges = self._graph(code)
        if not nodes:
            return None
        # Gidiş ve dönüş rayı ayrı çizilmiş: istasyonda hangisi yakınsa değil, hangisi kısa yol
        # veriyorsa o kullanılır.
        near = []
        for s in stops:
            away = [math.dist(n, s) for n in nodes]
            reach = max(PLATFORM, min(away) + 5)
            near.append({i: d for i, d in enumerate(away) if d <= reach})
        out: list[tuple[float, float]] = []
        for a, b, p, q in zip(near, near[1:], stops, stops[1:]):
            leg = self._shortest(edges, a, b, 3 * math.dist(p, q) + 1500)
            out += [nodes[i] for i in leg] if leg else [p, q]
        return out

    @staticmethod
    def _shortest(edges: dict, a: dict, b: dict, limit: float) -> list[int] | None:
        """`a` ve `b`: istasyonun yakınındaki ray noktaları ve uzaklıkları."""
        heap = [(d, i, i) for i, d in a.items()]
        heapq.heapify(heap)
        done, prev = set(), {}
        while heap:
            cost, i, parent = heapq.heappop(heap)
            if i in done:
                continue
            if cost > limit:
                return None
            done.add(i)
            prev[i] = parent
            if i in b:
                path = [i]
                while prev[path[-1]] != path[-1]:
                    path.append(prev[path[-1]])
                return path[::-1]
            for j, d in edges[i]:
                if j not in done:
                    heapq.heappush(heap, (cost + d, j, i))
        return None


def _alike(a: str, b: str) -> float:
    a, b = slug(a).replace("-", ""), slug(b).replace("-", "")
    if a in b or b in a:
        return 1.0 - abs(len(a) - len(b)) / 200
    return SequenceMatcher(None, a, b).ratio()


def _sequence(code: str, stations: list[dict], start: str, end: str) -> list[dict]:
    pick = lambda name: max(stations, key=lambda s: _alike(s["Description"], name))
    a, b = pick(start), pick(end)
    if len(stations) == 2 and a is b:
        b = next(s for s in stations if s is not a)
    if code in LOOPS:
        i = stations.index(a)
        return stations[i:] + stations[:i]
    skip = BRANCH.get(code, set()) - {a["Description"], b["Description"]}
    lo, hi = sorted((a["Order"], b["Order"]))
    between = [s for s in stations if lo <= s["Order"] <= hi and s["Description"] not in skip]
    return between if a["Order"] <= b["Order"] else between[::-1]


def _start_times(times: list[str]) -> list[int]:
    out = set()
    for t in times:
        h, m = map(int, t.split(":"))
        out.add((h + (24 if h < 4 else 0)) * 3600 + m * 60)
    return sorted(out)


def load_rail(
    metro: Path, drawings: Path, station_points: Path
) -> tuple[list[Line], list[Pattern], dict[int, Stop]]:
    data = json.loads(metro.read_text())
    rails = Rails(drawings)
    lines, patterns, stops = [], [], {}
    by_line = defaultdict(list)
    for s in data["stations"]:
        by_line[s["LineId"]].append(s)
    notices = {n["LineId"]: n["Description"] for n in data["notices"]}
    for raw in data["lines"]:
        code = raw["Name"].replace("\u200b", "").strip()
        mode = MODES[re.match(r"[A-Z]+", code).group()]
        stations = sorted(by_line[raw["Id"]], key=lambda s: s["Order"])
        rgb = (int(raw["Color"][f"Color_{c}"]) for c in "RGB")
        first, last = stations[0]["Description"].strip(), stations[-1]["Description"].strip()
        closed = "işletmeye kapalı" in notices.get(raw["Id"], "")
        line = Line(
            f"metro:{code}", code, f"{first} – {last}", mode, "Metro İstanbul",
            "#{:02X}{:02X}{:02X}".format(*rgb), "metro-istanbul",
        )  # fmt: skip
        lines.append(line)
        for s in stations:
            detail = s["DetailInfo"]
            sid = API_OFFSET + s["Id"]
            stops[sid] = Stop(
                sid, s["FunctionalCode"] or "", s["Description"].strip(), f"{code} istasyonu",
                float(detail["Latitude"]), float(detail["Longitude"]), "rail",
                # Tramvay durakları yol seviyesinde; asansör olmaması engel değildir.
                None if mode in ("tram", "cable") else int(detail["Lift"] or 0),
            )  # fmt: skip
        for d in data["directions"][str(raw["Id"])]:
            start, end = (x.strip() for x in d["DirectionName"].split("->"))
            seq = _sequence(code, stations, start, end)
            if len(seq) < 2:
                continue
            ids = tuple(API_OFFSET + s["Id"] for s in seq)
            shape = _shape(rails, code, [stops[i] for i in ids])
            speed = SPEEDS.get(code, DEFAULT_SPEED[mode]) / 3.6
            duration = max(60, round(shape["length"] / speed / 30) * 30)
            pattern = Pattern(
                f"metro-{d['DirectionId']}", line.id, "G" if seq[0]["Order"] < seq[-1]["Order"] else "D",
                f"{seq[0]['Description'].strip()} – {seq[-1]['Description'].strip()}", "", ids, shape=shape,
            )  # fmt: skip
            if not closed:
                for day, times in data["timetables"].get(str(d["DirectionId"]), {}).items():
                    pattern.trips += [(int(day), t, duration) for t in _start_times(times)]
            pattern.trips.sort()
            patterns.append(pattern)
    points = json.loads(station_points.read_text("utf-8-sig"))["features"]
    for n, item in enumerate(json.loads(MANUAL.read_text())):
        _manual(item, n, rails, points, lines, patterns, stops)
    return lines, patterns, stops


def _shape(rails: Rails, code: str, stops: list[Stop]) -> dict:
    xy = [to_xy(s.lat, s.lon) for s in stops]
    return pack_shape(*follow(xy, rails.path(code, xy)), cruise=16.0, dwell=30.0)


def _manual(item: dict, n: int, rails: Rails, points: list, lines, patterns, stops) -> None:
    line = Line(
        item["id"], item["code"], item["name"], item["mode"], item["operator"], item["color"],
        "manual", item["note"],
    )  # fmt: skip
    lines.append(line)
    ids = []
    for i, s in enumerate(item["stops"]):
        lat, lon = s.get("lat"), s.get("lon")
        if lat is None:
            lon, lat = next(
                f["geometry"]["coordinates"]
                for f in points
                if f["properties"]["ISTASYON"] == s["as"]
                and f["properties"]["PROJE_ADI"].startswith(item["drawing"])
            )
        sid = MANUAL_OFFSET + n * 1000 + i
        kind = "rail" if item["mode"] in MODES.values() else item["mode"]
        stops[sid] = Stop(sid, "", s["name"], f"{item['code']} istasyonu", lat, lon, kind)
        ids.append(sid)
    clock = lambda text: int(text[:2]) * 3600 + int(text[3:]) * 60
    for direction, order in (("G", ids), ("D", ids[::-1])):
        pattern = Pattern(
            f"{item['id']}-{direction}", line.id, direction,
            f"{stops[order[0]].name} – {stops[order[-1]].name}", "", tuple(order),
            shape=_shape(rails, item["drawing"], [stops[i] for i in order]),
        )  # fmt: skip
        for band in item["bands"]:
            first, last, every = clock(band["from"]), clock(band["to"]), band["every"] * 60
            for day in band["days"]:
                pattern.bands.append((day, first, last, every))
                pattern.trips += [(day, t, item["minutes"] * 60) for t in range(first, last, every)]
        pattern.trips.sort()
        patterns.append(pattern)
