"""Yolların yüksekliği: üst geçit, köprü rampası ve alt geçit. `streets.py` kullanır.

OpenStreetMap bir yolun köprü ya da tünel olduğunu söyler, kaç metre olduğunu söylemez. Köprüler altından otobüs
geçecek kadar kaldırılır; yükseklik yol ağı boyunca sabit eğimle iner. Böylece köprüden ayrılan yol bağlandığı
sokağa kadar kesintisizdir, köprünün altından geçen yol ise yerde kalır. Yükseklikler yerel zemine göredir.
"""

from __future__ import annotations

import heapq
import math
from collections import defaultdict

#: Üst geçidin ve alt geçidin yola göre yüksekliği, metre
OVER, UNDER = 5.6, -5.8
#: Olağan eğim, köprülerin uzun rampası ve sıkışınca çıkılabilen en dik eğim
EASY, LONG, STEEP = 0.062, 0.085, 0.16
#: Uzun parça bu kadar metrede bir köşe alır.
STEP = 18

#: Kendi modeli olan köprüler (`web/src/drive/decks.ts`): x, y, yön, düz yarı boy, yükseklik, yarı en. Düz bölüm
#: modelinkinden bir köşe arası uzundur; yol tabliyenin ucunda ona gömülmez.
DECKS = [
    (2875 - math.sin(math.radians(-52)) * 11, 611 + math.cos(math.radians(-52)) * 11, -52, 704, 64.32, 40),
    (5155 - math.sin(math.radians(3.5)), 5713 + math.cos(math.radians(3.5)), 3.5, 604, 64.32, 40),
    (9382 - math.sin(math.radians(149.1)) * 2, 18178 + math.cos(math.radians(149.1)) * 2, 149.1, 1044, 64.32, 46),
    (-2252, -2220, 61.4, 246, 6.82, 26),
]
UNIT = 1 / (40075016.686 * math.cos(math.radians(41.04)))


def mercator(lat: float, lon: float) -> tuple[float, float]:
    return (180 + lon) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2


OX, OY = mercator(41.04, 29)


def metres(lat: float, lon: float) -> tuple[float, float]:
    """Sahne metresi (`toWorld`)."""
    x, y = mercator(lat, lon)
    return (x - OX) / UNIT, (OY - y) / UNIT


def deck(x: float, y: float) -> float | None:
    for dx, dy, turn, flat, height, half in DECKS:
        a = math.radians(turn)
        u, v = x - dx, y - dy
        if abs(u * math.cos(a) + v * math.sin(a)) <= flat and abs(v * math.cos(a) - u * math.sin(a)) <= half:
            return height
    return None


def number(text: str) -> int:
    try:
        return int(float(text.split(";")[0]))
    except (ValueError, AttributeError):
        return 0


class Net:
    """Köşeleri paylaşan yollar tek ağdır; köşe anahtarı koordinatın kendisidir."""

    def __init__(self, ways: list[dict]):
        self.at: dict[tuple, tuple[float, float]] = {}
        self.links: dict[tuple, list[tuple[tuple, float]]] = defaultdict(list)
        self.chains: dict[int, list[tuple]] = {}
        self.kind: dict[int, int] = {}
        #: Büyük köprünün üstünden geçebilecek yollar; altındaki mahalle köprüsü değil
        self.great: set[int] = set()
        for w in ways:
            tags = w["tags"]
            layer = number(tags.get("layer", "0"))
            bridge = tags.get("bridge", "no") != "no"
            tunnel = tags.get("tunnel", "no") not in ("no", "building_passage")
            self.kind[w["id"]] = max(1, layer) if bridge else -1 if tunnel else 0
            if tags["highway"].removesuffix("_link") in ("motorway", "trunk", "busway", "primary"):
                self.great.add(w["id"])
            chain: list[tuple] = []
            for p in w["geometry"]:
                key = (p["lat"], p["lon"])
                if chain and chain[-1] == key:
                    continue
                self.at[key] = metres(*key)
                if chain:
                    a, b = chain[-1], key
                    (ax, ay), (bx, by) = self.at[a], self.at[b]
                    n = max(1, math.ceil(math.hypot(bx - ax, by - ay) / STEP))
                    for i in range(1, n):
                        mid = (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
                        self.at[mid] = (ax + (bx - ax) * i / n, ay + (by - ay) * i / n)
                        chain.append(mid)
                chain.append(key)
            self.chains[w["id"]] = chain
            for a, b in zip(chain, chain[1:]):
                (ax, ay), (bx, by) = self.at[a], self.at[b]
                l = math.hypot(bx - ax, by - ay)
                self.links[a].append((b, l))
                self.links[b].append((a, l))

    def spread(self, sources: dict[tuple, float], slope: float) -> dict[tuple, float]:
        """Kaynaklardan ağ boyunca `slope` eğimiyle sıfıra inen yükseklik (hep artı)."""
        best = dict(sources)
        heap = [(-h, k) for k, h in sources.items()]
        heapq.heapify(heap)
        while heap:
            h, k = heapq.heappop(heap)
            h = -h
            if h < best.get(k, 0) - 1e-9:
                continue
            for other, l in self.links[k]:
                down = h - slope * l
                if down > 0.02 and down > best.get(other, 0) + 1e-6:
                    best[other] = down
                    heapq.heappush(heap, (-down, other))
        return best

    def away(self, sources: set[tuple], reach: float) -> dict[tuple, float]:
        """Kaynaklara ağ boyunca uzaklık, en çok `reach`."""
        near = self.spread({k: reach for k in sources}, 1.0)
        return {k: reach - v for k, v in near.items()}


def crossed(net: Net) -> set[tuple]:
    """Köprünün altından, aynı yere bağlanmadan geçen yer yollarının köşeleri."""
    cell = 40
    grid = defaultdict(list)
    for way, chain in net.chains.items():
        if net.kind[way] != 0:
            continue
        for a, b in zip(chain, chain[1:]):
            (ax, ay), (bx, by) = net.at[a], net.at[b]
            for cx in range(int(min(ax, bx) // cell), int(max(ax, bx) // cell) + 1):
                for cy in range(int(min(ay, by) // cell), int(max(ay, by) // cell) + 1):
                    grid[cx, cy].append((a, b))
    out = set()
    for way, chain in net.chains.items():
        if net.kind[way] < 1:
            continue
        for p, q in zip(chain, chain[1:]):
            (px, py), (qx, qy) = net.at[p], net.at[q]
            seen = set()
            for cx in range(int(min(px, qx) // cell), int(max(px, qx) // cell) + 1):
                for cy in range(int(min(py, qy) // cell), int(max(py, qy) // cell) + 1):
                    for a, b in grid[cx, cy]:
                        if (a, b) in seen or p in (a, b) or q in (a, b):
                            continue
                        seen.add((a, b))
                        (ax, ay), (bx, by) = net.at[a], net.at[b]
                        rx, ry, sx, sy = qx - px, qy - py, bx - ax, by - ay
                        k = rx * sy - ry * sx
                        if abs(k) < 1e-9:
                            continue
                        t = ((ax - px) * sy - (ay - py) * sx) / k
                        u = ((ax - px) * ry - (ay - py) * rx) / k
                        if 0 <= t <= 1 and 0 <= u <= 1:
                            out |= {a, b}
    return out


def solve(ways: list[dict]) -> dict[int, list[tuple[tuple, float]]]:
    """Yol numarası → [(köşe, yükseklik)]; yalnız yerden ayrılan yollar."""
    net = Net(ways)
    easy: dict[tuple, float] = {}
    long: dict[tuple, float] = {}
    deep: dict[tuple, float] = {}
    on: set[tuple] = set()
    for way, chain in net.chains.items():
        kind = net.kind[way]
        for key in chain:
            high = deck(*net.at[key]) if kind > 0 and way in net.great else None
            if high:
                (long if high > 20 else easy)[key] = high
                on.add(key)
            elif kind > 0:
                easy[key] = max(easy.get(key, 0), OVER + 4.6 * min(2, kind - 1))
                on.add(key)
            elif kind < 0:
                deep[key] = -UNDER
    up = net.spread(easy, EASY)
    for key, h in net.spread(long, LONG).items():
        up[key] = max(up.get(key, 0), h)
    # Alttan geçen yol yerde kalmalı: ona bağlanan rampalar da oraya kadar inmiş olur.
    floor = crossed(net)
    free = net.away(floor, 90)
    for key, d in free.items():
        if key in up and key not in on:
            up[key] = min(up[key], max(0.0, (d - 8) * STEEP))
    # Yine de hiçbir yerde basamak kalmaz: köprünün ucundan en dik eğimle inilir.
    for key, h in net.spread({k: up[k] for k in on}, STEEP).items():
        up[key] = max(up.get(key, 0), h)
    down = net.spread(deep, EASY)
    out = {}
    for way, chain in net.chains.items():
        heights = []
        for key in chain:
            heights.append(up.get(key, 0.0) - down.get(key, 0.0))
        if any(abs(h) > 0.05 for h in heights):
            out[way] = list(zip(chain, heights))
    return out
