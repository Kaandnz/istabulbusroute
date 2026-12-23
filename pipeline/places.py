"""OpenStreetMap'teki ilçe, mahalle, semt ve köy adlarını aranabilir tek listeye indirir."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from clean import Stop, tr_lower
from roads import to_xy

# Yerin merkezi durağa uzaksa (koru, baraj, tepe) yolculuk en yakın duraktan başlasın.
SNAP_BEYOND = 400.0
# Bundan uzakta durak yoksa oraya otobüs gitmiyor demektir; aramada göstermek yanıltır.
NO_SERVICE_BEYOND = 2500.0


@dataclass
class Place:
    id: str
    name: str
    kind: str  # ilçe, mahalle, semt, köy
    district: str
    lat: float
    lon: float


def slug(text: str) -> str:
    text = tr_lower(text).translate(str.maketrans("ışçğöüâî", "iscgouai"))
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def _plain(name: str) -> str:
    return re.sub(r"\s+(Mahallesi|Mah\.?)$", "", name).strip()


def load_places(path: Path, stops: dict[int, Stop]) -> list[Place]:
    groups: list[tuple[dict, list[dict]]] = []
    for e in json.loads(path.read_text())["elements"]:
        if e["type"] == "relation" and e["tags"].get("admin_level") == "6":
            groups.append((e, []))
        elif groups and e["tags"].get("name"):
            groups[-1][1].append(e)

    found: list[tuple[str, str, str, float, float]] = []
    for district, members in groups:
        name = district["tags"]["name"]
        nodes = {}
        for m in members:
            if m["type"] == "node":
                nodes.setdefault(slug(_plain(m["tags"]["name"])), m)
        # İlçenin sınır merkezi çoğu zaman ormanda kalır; ilçe merkezi noktası daha doğru.
        at = nodes.pop(slug(name), None) or district["center"]
        found.append((name, "ilçe", name, at["lat"], at["lon"]))
        for m in members:
            if m["type"] == "relation":
                plain = _plain(m["tags"]["name"])
                at = nodes.pop(slug(plain), None) or m["center"]
                found.append((plain, "mahalle", name, at["lat"], at["lon"]))
        for m in nodes.values():
            kind = "köy" if m["tags"]["place"] == "village" else "semt"
            found.append((_plain(m["tags"]["name"]), kind, name, m["lat"], m["lon"]))

    where = [(s.lat, s.lon) for s in stops.values() if s.lat is not None]
    grid = np.array([to_xy(*p) for p in where])
    places, taken = [], set()
    for name, kind, district, lat, lon in found:
        away = np.hypot(*(grid - to_xy(lat, lon)).T)
        nearest = int(away.argmin())
        if away[nearest] > NO_SERVICE_BEYOND:
            continue
        if away[nearest] > SNAP_BEYOND:
            lat, lon = where[nearest]
        key = slug(district) if kind == "ilçe" else f"{slug(name)}-{slug(district)}"
        while key in taken:
            key += "-2"
        taken.add(key)
        places.append(Place(key, name, kind, district, round(lat, 6), round(lon, 6)))
    return places
