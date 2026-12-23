"""Anlık servisler: İBB'den metro duyuruları, asansör arızaları, trafik indeksi; Open-Meteo'dan hava."""

from __future__ import annotations

import html
import json
import re
import threading
import time
import urllib.request
from collections.abc import Callable

METRO = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2"
TRAFFIC = "https://api.ibb.gov.tr/tkmservices/api/TrafficData/v1/TrafficIndexHistory/1/5M"
WEATHER = (
    "https://api.open-meteo.com/v1/forecast?latitude=41.03&longitude=28.98"
    "&hourly=temperature_2m,weather_code,wind_speed_10m&timezone=Europe%2FIstanbul&forecast_days=1"
)
API_OFFSET = 20_000_000  # pipeline/rail.py ile aynı: istasyon numarası -> durak numarası
RETRY = 60


class Cached:
    """Belli aralıkla tazelenen bilgi. Servise ulaşılamazsa son bilinen değer kalır."""

    def __init__(self, fetch: Callable, max_age: int, empty) -> None:
        self._fetch, self._max_age, self._value = fetch, max_age, empty
        self._until = 0.0
        self._lock = threading.Lock()

    def get(self):
        with self._lock:
            if time.time() >= self._until:
                try:
                    self._value = self._fetch()
                    self._until = time.time() + self._max_age
                except (OSError, ValueError, KeyError, IndexError, TypeError):
                    self._until = time.time() + RETRY
            return self._value


def _json(url: str, body: dict | None = None):
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode() if body else None,
        headers={
            "User-Agent": "transit-data-fetcher/1.0",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        return json.loads(resp.read())


def _notices() -> list[dict]:
    return [
        {
            "line": "metro:" + r["LineName"].replace("\u200b", "").strip(),
            "text": html.unescape(re.sub(r"<[^>]+>|\s+", " ", r["Description"])).strip(),
            "updated": r["UpdateDate"][:10],
            "closed": "işletmeye kapalı" in r["Description"],
        }
        for r in _json(f"{METRO}/GetServiceStatuses").get("Data") or []
        if r["IsActive"] and r["Description"]
    ]


def _lift_faults() -> dict[int, int]:
    """Durak numarası -> arızalı veya bakımdaki asansör sayısı."""
    found: dict[int, int] = {}
    body = {"EquipmentGroupName": "Asansör"}
    for item in _json(f"{METRO}/GetFaultyEquipmentDetails", body).get("Data") or []:
        for e in item["Equipments"]:
            stop = API_OFFSET + int(e["StationId"])
            found[stop] = found.get(stop, 0) + 1
    return found


def _traffic_index() -> dict | None:
    latest = max(_json(TRAFFIC), key=lambda x: x["TrafficIndexDate"])
    return {"value": int(latest["TrafficIndex"]), "at": latest["TrafficIndexDate"]}


def _weather() -> dict:
    """Bugünün 24 saati: sıcaklık, hava kodu (WMO) ve rüzgâr (km/sa)."""
    hourly = _json(WEATHER)["hourly"]
    fields = {"temp": "temperature_2m", "code": "weather_code", "wind": "wind_speed_10m"}
    return {name: hourly[key][:24] for name, key in fields.items()}


notices = Cached(_notices, 600, [])
lift_faults = Cached(_lift_faults, 600, {})
traffic_index = Cached(_traffic_index, 300, None)
weather = Cached(_weather, 1800, None)
