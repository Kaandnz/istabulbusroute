"""Otobüs yolu ağı ve durak dizisini bu ağa oturtma (map matching).

Ağ, OpenStreetMap'te en az bir otobüs hattının geçtiği yollardan kurulur. Bir
güzergâhın çizgisi, duraklarından sırayla geçen en ucuz yol olarak bulunur
(Viterbi + kenar tabanlı Dijkstra). OSM'de aynı hat çizilmişse o yollar tercih edilir.
"""

from __future__ import annotations

import heapq
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

LAT0 = 41.05
M_LAT = 110_996.0
M_LON = 111_320.0 * math.cos(math.radians(LAT0))

CELL = 60.0
MAX_CANDIDATES = 8
SEARCH_RADII = (45.0, 90.0, 160.0)

WRONG_SIDE = 30.0  # Trafik sağdan akar: durak, gidiş yönünün sağında olmalı.
CONTRAFLOW = 6.0  # Tek yöne ters gitmek mümkün (otobüs şeridi) ama son çare.
SAME_LINE = 0.6  # OSM'de aynı hattın geçtiği yol daha ucuz.
UTURN = 250.0
JUMP_FACTOR, JUMP_BASE = 4.0, 600.0  # Yol bulunamazsa kuş uçuşu bağlantının bedeli.

ROAD_CLASS = {
    "motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
    "secondary", "secondary_link", "tertiary", "tertiary_link", "unclassified",
    "residential", "living_street", "service", "busway", "bus_guideway", "road",
    "pedestrian", "track", "construction",
}  # fmt: skip


def to_xy(lat: float, lon: float) -> tuple[float, float]:
    return lon * M_LON, lat * M_LAT


def to_latlon(x: float, y: float) -> tuple[float, float]:
    return y / M_LAT, x / M_LON


def norm_ref(ref: str | None) -> str:
    return (ref or "").strip().upper().replace(" ", "")


class RoadNetwork:
    """Yönlü kenar `d`: `d >> 1` fiziksel yol parçası, `d & 1` ise ters yön."""

    def __init__(self, osm_file: Path):
        elements = json.loads(Path(osm_file).read_text())["elements"]
        ways = {
            e["id"]: e
            for e in elements
            if e["type"] == "way"
            and e.get("tags", {}).get("highway") in ROAD_CLASS
            and len(e.get("geometry") or ()) >= 2
        }
        self.line_ways: dict[str, set[int]] = defaultdict(set)
        self.relations = []
        for e in elements:
            if e["type"] != "relation":
                continue
            members = [
                m["ref"]
                for m in e["members"]
                if m["type"] == "way" and m["ref"] in ways and "platform" not in m.get("role", "")
            ]
            for ref in (e.get("tags", {}).get("ref") or "").split(";"):
                if norm_ref(ref):
                    self.line_ways[norm_ref(ref)].update(members)
            self.relations.append((e.get("tags", {}), members))
        self.way_xy = {
            wid: [to_xy(p["lat"], p["lon"]) for p in w["geometry"]] for wid, w in ways.items()
        }

        use = Counter(n for w in ways.values() for n in w["nodes"])
        for w in ways.values():
            use[w["nodes"][0]] += 1
            use[w["nodes"][-1]] += 1

        self.geom: list[list[tuple[float, float]]] = []
        self.cum: list[list[float]] = []
        self.way_of: list[int] = []
        self.tail: list[int] = []  # yönlü kenarın çıktığı düğüm
        self.head: list[int] = []
        self.factor: list[float] = []
        for wid, w in ways.items():
            tags, nodes, pts = w["tags"], w["nodes"], self.way_xy[wid]
            oneway = tags.get("oneway")
            forward, backward = True, True
            if oneway in ("yes", "true", "1") or tags.get("junction") == "roundabout":
                backward = False
            elif oneway == "-1":
                forward = False
            if "no" in (tags.get("oneway:bus"), tags.get("oneway:psv")):
                forward = backward = True
            start = 0
            for i in range(1, len(nodes)):
                if use[nodes[i]] < 2 and i != len(nodes) - 1:
                    continue
                part = pts[start : i + 1]
                cum = [0.0]
                for a, b in zip(part, part[1:]):
                    cum.append(cum[-1] + math.dist(a, b))
                if cum[-1] > 0:
                    self.geom.append(part)
                    self.cum.append(cum)
                    self.way_of.append(wid)
                    self.tail += [nodes[start], nodes[i]]
                    self.head += [nodes[i], nodes[start]]
                    self.factor += [
                        1.0 if forward else CONTRAFLOW,
                        1.0 if backward else CONTRAFLOW,
                    ]
                start = i

        self.out: dict[int, list[int]] = defaultdict(list)
        for d, node in enumerate(self.tail):
            self.out[node].append(d)

        self.grid: dict[tuple[int, int], set[tuple[int, int]]] = defaultdict(set)
        for e, part in enumerate(self.geom):
            for s, (a, b) in enumerate(zip(part, part[1:])):
                steps = max(1, math.ceil(math.dist(a, b) / (CELL / 2)))
                for k in range(steps + 1):
                    x = a[0] + (b[0] - a[0]) * k / steps
                    y = a[1] + (b[1] - a[1]) * k / steps
                    self.grid[int(x // CELL), int(y // CELL)].add((e, s))

    def length(self, d: int) -> float:
        return self.cum[d >> 1][-1]

    def candidates(self, xy: tuple[float, float]) -> list[tuple[int, float, float]]:
        """Durağın yakınındaki yönlü kenarlar: (kenar, kenar üzerindeki konum, bedel)."""
        px, py = xy
        for radius in SEARCH_RADII:
            reach = math.ceil(radius / CELL)
            cx, cy = int(px // CELL), int(py // CELL)
            best: dict[int, tuple[float, float, float]] = {}
            for gx in range(cx - reach, cx + reach + 1):
                for gy in range(cy - reach, cy + reach + 1):
                    for e, s in self.grid.get((gx, gy), ()):
                        (ax, ay), (bx, by) = self.geom[e][s], self.geom[e][s + 1]
                        dx, dy = bx - ax, by - ay
                        seg2 = dx * dx + dy * dy
                        t = 0.0
                        if seg2:
                            t = min(1.0, max(0.0, ((px - ax) * dx + (py - ay) * dy) / seg2))
                        dist = math.hypot(px - ax - t * dx, py - ay - t * dy)
                        if dist <= radius and (e not in best or dist < best[e][0]):
                            side = dx * (py - ay) - dy * (px - ax)  # > 0: durak solda
                            best[e] = (dist, self.cum[e][s] + t * math.sqrt(seg2), side)
            if best:
                found = []
                for e, (dist, pos, side) in best.items():
                    off_center = dist > 3
                    for rev in (0, 1):
                        d = e * 2 + rev
                        left = side < 0 if rev else side > 0
                        cost = dist * 1.5 + (WRONG_SIDE if left and off_center else 0.0)
                        cost += 40.0 if self.factor[d] > 1 else 0.0
                        found.append((d, self.cum[e][-1] - pos if rev else pos, cost))
                found.sort(key=lambda c: c[2])
                return found[:MAX_CANDIDATES]
        return []

    def _search(self, src: int, targets: set[int], limit: float, prefer: set[int]):
        """`src` kenarının sonundan `targets` kenarlarının başına en ucuz yollar."""
        out, head, factor, way_of, cum = self.out, self.head, self.factor, self.way_of, self.cum
        done: dict[int, float] = {}
        prev: dict[int, int] = {}
        left = set(targets)
        heap = []
        for d in out[head[src]]:
            heap.append((UTURN if d == src ^ 1 else 0.0, d, -1))
        heapq.heapify(heap)
        while heap and left:
            cost, d, parent = heapq.heappop(heap)
            if d in done:
                continue
            if cost > limit:
                break
            done[d] = cost
            prev[d] = parent
            left.discard(d)
            step = cum[d >> 1][-1] * factor[d]
            if way_of[d >> 1] in prefer:
                step *= SAME_LINE
            for n in out[head[d]]:
                if n not in done:
                    heapq.heappush(heap, (cost + step + (UTURN if n == d ^ 1 else 0.0), n, d))
        paths = {}
        for t in targets:
            if t in done:
                path, cur = [], prev[t]
                while cur != -1:
                    path.append(cur)
                    cur = prev[cur]
                paths[t] = (done[t], path[::-1])
        return paths

    def match(self, stops: list[tuple[float, float]], prefer: set[int], cache: dict, ids: list):
        """Durak dizisini yola oturtur.

        Dönüş: (çizgi noktaları, her durağın çizgideki nokta sırası, durak aralığı başına
        kuş uçuşu bağlandı mı)
        """
        # Yakınında yol olmayan durak, konumu değişmeden kuş uçuşu bağlanır.
        layers = [self.candidates(p) or [(-1, 0.0, 0.0)] for p in stops]
        score = [c[2] for c in layers[0]]
        back: list[list[tuple[int, list[int] | None]]] = []
        for i in range(1, len(stops)):
            table = self._transitions(stops, layers, i, prefer, cache, ids)
            new_score, new_back = [], []
            for j, (_, _, emission) in enumerate(layers[i]):
                best = min(
                    (score[k] + table[k][j][0], k) for k in range(len(layers[i - 1]))
                )
                new_score.append(best[0] + emission)
                new_back.append((best[1], table[best[1]][j][1]))
            score = new_score
            back.append(new_back)

        choice = [min(range(len(score)), key=score.__getitem__)]
        links = []
        for step in reversed(back):
            k, path = step[choice[-1]]
            links.append(path)
            choice.append(k)
        choice.reverse()
        links.reverse()

        line: list[tuple[float, float]] = []
        at: list[int] = []
        jumps: list[bool] = []
        for i, k in enumerate(choice):
            d, pos, _ = layers[i][k]
            point = self._point(d, pos) if d >= 0 else stops[i]
            if i == 0:
                line.append(point)
            else:
                pd, ppos, _ = layers[i - 1][choice[i - 1]]
                path = links[i - 1]
                jumps.append(path is None)
                if path is None:
                    pass
                elif path == [] and pd == d and pos >= ppos - 5:
                    line += self._slice(d, ppos, pos)
                else:
                    line += self._slice(pd, ppos, self.length(pd))
                    for e in path:
                        line += self._slice(e, 0.0, self.length(e))
                    line += self._slice(d, 0.0, pos)
                line.append(point)
            at.append(len(line) - 1)
        return line, at, jumps

    def _transitions(self, stops, layers, i, prefer, cache, ids):
        key = (ids[i - 1], ids[i])
        if key in cache:
            return cache[key]
        gap = math.dist(stops[i - 1], stops[i])
        jump = JUMP_BASE + JUMP_FACTOR * gap
        limit = jump
        targets = {d for d, _, _ in layers[i] if d >= 0}
        table = []
        for pd, ppos, _ in layers[i - 1]:
            row = []
            paths = self._search(pd, targets, limit, prefer) if pd >= 0 else {}
            f_prev = self._unit_cost(pd, prefer) if pd >= 0 else 1.0
            for d, pos, _ in layers[i]:
                option = (jump, None)
                if pd >= 0 and d == pd and pos >= ppos - 5:
                    option = min(option, (max(0.0, pos - ppos) * f_prev, []), key=lambda o: o[0])
                if d in paths:
                    cost, path = paths[d]
                    total = (
                        (self.length(pd) - ppos) * f_prev + cost + pos * self._unit_cost(d, prefer)
                    )
                    if total < option[0]:
                        option = (total, path)
                row.append(option)
            table.append(row)
        cache[key] = table
        return table

    def _unit_cost(self, d: int, prefer: set[int]) -> float:
        return self.factor[d] * (SAME_LINE if self.way_of[d >> 1] in prefer else 1.0)

    def _oriented(self, d: int):
        pts, cum = self.geom[d >> 1], self.cum[d >> 1]
        if d & 1:
            total = cum[-1]
            return pts[::-1], [total - c for c in reversed(cum)]
        return pts, cum

    def _point(self, d: int, pos: float) -> tuple[float, float]:
        pts, cum = self._oriented(d)
        for i in range(1, len(cum)):
            if pos <= cum[i] or i == len(cum) - 1:
                span = cum[i] - cum[i - 1] or 1.0
                t = min(1.0, max(0.0, (pos - cum[i - 1]) / span))
                (ax, ay), (bx, by) = pts[i - 1], pts[i]
                return ax + (bx - ax) * t, ay + (by - ay) * t
        return pts[-1]

    def _slice(self, d: int, start: float, end: float) -> list[tuple[float, float]]:
        """Kenarın (start, end) aralığında kalan ara noktaları."""
        pts, cum = self._oriented(d)
        return [p for p, c in zip(pts, cum) if start < c < end or (c == end == cum[-1])]


def simplify(points: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Douglas-Peucker, özyinelemesiz."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = points[a], points[b]
        dx, dy = bx - ax, by - ay
        norm = dx * dx + dy * dy
        worst, index = tolerance, -1
        for i in range(a + 1, b):
            px, py = points[i]
            t = min(1.0, max(0.0, ((px - ax) * dx + (py - ay) * dy) / norm)) if norm else 0.0
            dist = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if dist > worst:
                worst, index = dist, i
        if index >= 0:
            keep[index] = True
            stack += [(a, index), (index, b)]
    return [p for p, k in zip(points, keep) if k]
