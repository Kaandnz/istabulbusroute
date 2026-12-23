"""Saate göre trafik: lastik tekerlekli araçların tarifedeki sabit sürelerini gerçekçi yapar.

İETT ve İBB dosyalarında bir seferin süresi günün her saatinde aynıdır (~22 km/s). Güzergâhın
geçtiği yerlerdeki saatlik hızlardan o saatin gündüz ortalamasına oranı bulunur ve sefer süresi
buna göre uzatılır ya da kısaltılır. Sürenin bir kısmı (durakta bekleme, ışıklar) trafikten
bağımsız sayılır.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from clean import Line, Pattern

MODES = {"bus", "minibus", "dolmus"}  # metrobüs kendi yolunda gider
MOVING = 0.6  # sürenin trafikten etkilenen payı (varsayım)
LIMITS = (0.7, 1.7)
DAYTIME = slice(7, 21)
SLOWEST = 6.0  # km/s

BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"


def geohash6(lat: float, lon: float) -> str:
    lat_range, lon_range = [-90.0, 90.0], [-180.0, 180.0]
    code, value, even = "", 0, True
    for bit in range(30):
        box, x = (lon_range, lon) if even else (lat_range, lat)
        mid = (box[0] + box[1]) / 2
        upper = x >= mid
        value = value * 2 + upper
        box[0 if upper else 1] = mid
        even = not even
        if bit % 5 == 4:
            code += BASE32[value]
            value = 0
    return code


class Traffic:
    def __init__(self, path: Path):
        raw = json.loads(path.read_text())
        self.speed: dict[int, dict[str, np.ndarray]] = {}
        self.city: dict[int, np.ndarray] = {}
        for day, cells in raw.items():
            table = {
                k: np.array([np.nan if x is None else max(x, SLOWEST) for x in v], dtype=float)
                for k, v in cells.items()
            }
            self.speed[int(day)] = table
            self.city[int(day)] = np.nanmedian(np.stack(list(table.values())), axis=0)
        self._cells: dict[tuple[int, int], str] = {}

    def _cell(self, lat: float, lon: float) -> str:
        key = (round(lat * 1000), round(lon * 1000))
        if key not in self._cells:
            self._cells[key] = geohash6(lat, lon)
        return self._cells[key]

    def factors(self, shape: bytes) -> dict[int, np.ndarray]:
        """Güzergâh için {gün: [24 saatlik çarpan]}; gündüz ortalaması 1'dir."""
        points = np.frombuffer(shape, dtype="<i4").reshape(-1, 3)[:, :2] / 1e6
        gap = points[1:] - points[:-1]
        km = np.hypot(gap[:, 0] * 83.9, gap[:, 1] * 111)
        cells: dict[str, float] = {}
        for (lon, lat), length in zip((points[1:] + points[:-1]) / 2, km):
            cell = self._cell(lat, lon)
            cells[cell] = cells.get(cell, 0.0) + length
        out = {}
        for day, table in self.speed.items():
            hours = np.zeros(24)
            city = self.city[day]
            for cell, length in cells.items():
                speed = table.get(cell)
                speed = city if speed is None else np.where(np.isnan(speed), city, speed)
                hours += length / speed
            base = float(hours[DAYTIME].mean()) or 1.0
            out[day] = np.clip(1 - MOVING + MOVING * hours / base, *LIMITS)
        return out


def apply_traffic(
    traffic: Traffic, lines: dict[str, Line], patterns: list[Pattern], shapes: list[dict]
) -> dict[int, list[float]]:
    """Sefer sürelerini günceller. Dönüş: bütün seferlerin saatlik ortalama çarpanı."""
    seen: dict[int, list[list[float]]] = {d: [[] for _ in range(24)] for d in (0, 6, 7)}
    for pattern, shape in zip(patterns, shapes):
        if lines[pattern.line].mode not in MODES or not pattern.trips:
            continue
        factors = traffic.factors(shape["shape"])
        changed = []
        for day, start, duration in pattern.trips:
            hour = int((start + duration / 2) // 3600) % 24
            factor = float(factors[day][hour])
            seen[day][hour].append(factor)
            changed.append((day, start, round(duration * factor)))
        pattern.trips = changed
    return {
        d: [round(float(np.mean(h)), 3) if h else 1.0 for h in hours] for d, hours in seen.items()
    }
