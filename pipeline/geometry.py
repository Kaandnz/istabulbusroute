"""Güzergâh çizgisini duraklarına bölüp uygulamanın kullandığı biçime çevirir."""

from __future__ import annotations

import math

import numpy as np

from roads import simplify, to_latlon

SHAPE_TOLERANCE = 2.5  # m


def pack_shape(
    line: list[tuple[float, float]],
    at: list[int],
    jumps: list[bool],
    frac: list[float] | None = None,
    cruise: float = 7.0,
    dwell: float = 15.0,
) -> dict:
    """`line`: noktalar (m), `at`: her durağın nokta sırası, `jumps`: aralık kuş uçuşu mu.

    `frac` verilirse (gerçek durak saatleri biliniyorsa) seferin süre oranı ondan gelir; yoksa
    toplam süre, seyir ve durma payına göre duraklar arasında bölüştürülür.
    """
    points = [line[0]]
    stop_at = [0]
    for a, b in zip(at, at[1:]):
        section = simplify(line[a : b + 1], SHAPE_TOLERANCE)
        points += section[1:] if len(section) > 1 else [line[b]]
        stop_at.append(len(points) - 1)
    pts = np.array(points)
    dist = np.zeros(len(points))
    dist[1:] = np.cumsum(np.hypot(*(pts[1:] - pts[:-1]).T))
    if frac is None:
        clock = dist / cruise
        for i in stop_at[1:-1]:
            clock[i + 1 :] += dwell
        share = clock / (clock[-1] or 1.0)
    else:
        share = np.zeros(len(points))
        for (a, b), f0, f1 in zip(zip(stop_at, stop_at[1:]), frac, frac[1:]):
            span = dist[b] - dist[a]
            inner = (dist[a : b + 1] - dist[a]) / span if span else np.linspace(0, 1, b - a + 1)
            share[a : b + 1] = f0 + (f1 - f0) * inner
        share[-1] = 1.0
    shape = np.zeros((len(points), 3), dtype="<i4")
    shape[:, :2] = np.round(np.array([to_latlon(x, y)[::-1] for x, y in points]) * 1e6)
    shape[:, 2] = np.round(share * 65535)
    return {
        "shape": shape.tobytes(),
        # (mesafe, süre oranı, bu durağa kuş uçuşu mu gelindi)
        "stops": [
            (float(dist[i]), float(share[i]), int(jump))
            for i, jump in zip(stop_at, [False, *jumps])
        ],
        # Kuş uçuşu çizilen kısımların nokta aralıkları
        "gaps": [(a + 1, b) for a, b, j in zip(stop_at, stop_at[1:], jumps) if j],
        "length": float(dist[-1]),
        "straight": float(
            sum(dist[b] - dist[a] for a, b, j in zip(stop_at, stop_at[1:], jumps) if j)
        ),
    }


def resample(points: list[tuple[float, float]], step: float) -> np.ndarray:
    """Çizgiyi eşit aralıklı noktalara böler; sütunlar x, y, baştan uzaklık."""
    pts = np.array(points, dtype=float)
    dist = np.r_[0, np.cumsum(np.hypot(*np.diff(pts, axis=0).T))]
    where = np.append(np.arange(0, dist[-1], step), dist[-1])
    return np.c_[np.interp(where, dist, pts[:, 0]), np.interp(where, dist, pts[:, 1]), where]


def follow(
    stops: list[tuple[float, float]], path: list[tuple[float, float]] | None
) -> tuple[list[tuple[float, float]], list[int], list[bool]]:
    """Durakları sırayı bozmadan hazır çizgiye oturtur: (noktalar, durak sıraları, kuş uçuşu)."""
    if not path or len(path) < 2:
        return list(stops), list(range(len(stops))), [True] * (len(stops) - 1)
    fine = resample(path, 12.0)
    n, m = len(stops), len(fine)
    away = np.stack([np.hypot(fine[:, 0] - x, fine[:, 1] - y) for x, y in stops]) ** 2
    # Her durak bir öncekinden geride olamaz: satır satır, soldan birikimli en küçük.
    came = np.zeros((n, m), dtype=np.int32)
    total = away[0]
    for i in range(1, n):
        best = np.minimum.accumulate(total)
        is_new = np.r_[True, total[1:] < best[:-1]]
        came[i] = np.maximum.accumulate(np.where(is_new, np.arange(m), 0))
        total = best + away[i]
    spot = [int(total.argmin())]
    for i in range(n - 1, 0, -1):
        spot.append(int(came[i][spot[-1]]))
    spot.reverse()
    straight = sum(math.dist(p, q) for p, q in zip(stops, stops[1:]))
    if fine[spot[-1], 2] - fine[spot[0], 2] < 0.7 * straight:
        # Çizgi başka bir sefere veya yöne ait: duraklarla uyuşmuyor.
        return follow(stops, None)
    line: list[tuple[float, float]] = [tuple(fine[spot[0], :2])]
    at = [0]
    for a, b in zip(spot, spot[1:]):
        line += [tuple(p) for p in fine[a + 1 : b + 1, :2]] or [line[-1]]
        at.append(len(line) - 1)
    return line, at, [False] * (n - 1)


def cells(points: np.ndarray, size: float) -> set[tuple[int, int]]:
    return {
        (int(x // size) + i, int(y // size) + j)
        for x, y in points[:, :2]
        for i in (-1, 0, 1)
        for j in (-1, 0, 1)
    }


def coverage(points: np.ndarray, area: set[tuple[int, int]], size: float) -> float:
    """Çizginin ne kadarı ötekinin yakınından geçiyor."""
    sample = points[::3]
    return sum((int(x // size), int(y // size)) in area for x, y in sample[:, :2]) / len(sample)

