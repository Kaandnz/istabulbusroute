"""Hatların saatlik doluluk eğrisi: İBB'nin Eylül 2024 biniş sayılarından."""

from __future__ import annotations

import json
from pathlib import Path

from clean import Line, tr_lower

# Turnikede hangi hatta binildiği bilinmeyen yerlerde veri tek adla toplanmış.
SHARED = {
    "OTOYOL": {"34": ["34", "34A", "34AS", "34B", "34BZ", "34C", "34G", "34Z"]},
    "RAYLI": {
        "M1": ["metro:M1A", "metro:M1B"],
        "TCDD-GH": ["tren:Marmaray"],
        "TUNEL": ["metro:F2"],
    },
}
MIN_BOARDINGS = 200  # günde bundan az binişli hattın eğrisi rastlantısaldır


def _key(text: str) -> str:
    return "".join(c for c in tr_lower(text) if c.isalnum())


def load_ridership(path: Path, lines: dict[str, Line]) -> dict[str, dict[int, list[int]]]:
    """{hat kimliği: {gün: [24 biniş]}}. Vapur ve minibüs verisi hat adıyla eşleşmediği için yok."""
    raw = json.loads(path.read_text())
    tyres = ("bus", "metrobus")
    known = {
        "OTOYOL": {_key(x.code): x.id for x in lines.values() if x.mode in tyres},
        "RAYLI": {_key(x.code): x.id for x in lines.values() if x.mode not in tyres and x.code},
    }
    out: dict[str, dict[int, list[int]]] = {}
    for day, kinds in raw.items():
        for kind, table in kinds.items():
            for name, hours in table.items():
                if sum(hours) < MIN_BOARDINGS:
                    continue
                one = known.get(kind, {}).get(_key(name))
                for line in SHARED.get(kind, {}).get(name, [one] if one else []):
                    into = out.setdefault(line, {}).setdefault(int(day), [0] * 24)
                    for h, n in enumerate(hours):
                        into[h] += n
    return out
