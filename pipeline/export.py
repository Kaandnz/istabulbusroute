"""Tarayıcının okuyacağı veri dosyaları: `data/build/<sürüm>/veri/`.

Sunucu yoktur; yol tarifi, arama ve durak saatleri ziyaretçinin tarayıcısında bu dosyalardan
hesaplanır. Hepsi gzip'lidir ama uzantısı `.dat`: kimi barındırma hizmeti ikili dosyayı sıkıştırmaz,
kimisi `.gz` uzantısını kendi açmaya kalkar. Böylece her yerde aynı boyda iner.

    index.dat     hatlar, duraklar, ilçe ve mahalleler (JSON)
    network.dat   çizgiler ve bütün seferler (network.bin)
    routes.dat    güzergâhların durakları; yol tarifi için
    pois.dat      mekânlar; arama için
    tables.dat    ücretler ve doluluk (JSON)
"""

from __future__ import annotations

import gzip
import json
import math
import sqlite3
import struct
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from pois import fold

FARES = Path(__file__).resolve().parent / "fares.json"
SERVICES = (0, 6, 7)
SAME_STATION = 300.0  # bu kadar yakındaki adaş istasyon aynı istasyonun öteki hattıdır


def _pack(folder: Path, name: str, data: bytes) -> int:
    # mtime=0: içerik aynıysa dosya da bayt bayt aynı kalsın.
    packed = gzip.compress(data, 9, mtime=0)
    (folder / f"{name}.dat").write_bytes(packed)
    return len(packed)


def _json(value) -> bytes:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def _binary(header: dict, *arrays: np.ndarray) -> bytes:
    """Başlık (JSON) ve ardından diziler; her dizi 4'ün katında başlar."""
    head = _json(header)
    head += b" " * (-len(head) % 4)
    out = [struct.pack("<I", len(head)), head]
    for a in arrays:
        raw = a.tobytes()
        out += [raw, b"\0" * (-len(raw) % 4)]
    return b"".join(out)


def without_lift(stops: list[sqlite3.Row]) -> set[int]:
    """Asansörü doğrulanamayan metro istasyonları.

    Kaynakta 0, yeni istasyonlarda "bilgi girilmemiş" demek; aynı yerdeki öteki hattın kaydında
    asansör varsa istasyon asansörlü sayılır.
    """
    rail = [s for s in stops if s["lifts"] is not None]
    found = set()
    for s in rail:
        near = lambda o: math.hypot(
            (o["lon"] - s["lon"]) * 111_320 * math.cos(math.radians(s["lat"])),
            (o["lat"] - s["lat"]) * 110_996,
        )
        if s["lifts"] == 0 and not any(
            o["lifts"] > 0 and o["name"] == s["name"] and near(o) <= SAME_STATION for o in rail
        ):
            found.add(s["id"])
    return found


def index(db: sqlite3.Connection, stops: list[sqlite3.Row]) -> dict:
    no_lift = without_lift(stops)

    def lift(s) -> int | None:
        """1: asansörlü, 0: bilgi yok (metro istasyonu), None: asansör konusu değil."""
        return None if s["kind"] != "rail" or s["lifts"] is None else int(s["id"] not in no_lift)

    return {
        "lines": [
            list(r)
            for r in db.execute(
                "SELECT id, code, name, mode, color, operator, source, note, weekday_trips"
                " FROM lines ORDER BY weekday_trips DESC"
            )
        ],
        "stops": [
            [s["id"], s["name"], s["towards"], round(s["lat"], 6), round(s["lon"], 6),
             s["line_count"], s["kind"], lift(s)]
            for s in stops
        ],
        "places": [
            list(r) for r in db.execute("SELECT id, name, kind, district, lat, lon FROM places")
        ],
    }  # fmt: skip


def routes(db: sqlite3.Connection, stops: list[sqlite3.Row]) -> bytes:
    """Her güzergâhın durakları, sırayla. Süre oranı 1/65535, uzaklık metre duyarlığında."""
    order = {s["id"]: i for i, s in enumerate(stops)}
    typical = dict(db.execute("SELECT pattern_id, AVG(duration) FROM trips GROUP BY pattern_id"))
    patterns = db.execute("SELECT * FROM patterns ORDER BY id").fetchall()
    at = defaultdict(list)
    for row in db.execute(
        "SELECT pattern_id, stop_id, frac, dist_m, approx FROM pattern_stops ORDER BY pattern_id, seq"
    ):
        at[row[0]].append(row)
    offsets, stop, frac, step, approx = [0], [], [], [], []
    for p in patterns:
        before = 0
        for _, sid, f, dist, loose in at[p["id"]]:
            if loose:
                approx.append(len(stop))
            stop.append(order[sid])
            frac.append(round(f * 65535))
            # Uzaklık, bir öncekinden farkıyla yazılır: iki bayta sığar ve iyi sıkışır.
            step.append(round(dist) - before)
            before = round(dist)
        offsets.append(len(stop))
    if max(step) > 65535 or min(step) < 0 or len(stops) > 65535:
        raise ValueError("Durak aralığı veya durak sayısı iki bayta sığmıyor")
    bands = defaultdict(list)
    for pid, service, first, last, every in db.execute(
        "SELECT pattern_id, service, first, last, every FROM bands ORDER BY pattern_id, service, first"
    ):
        bands[pid].append([service, first, last, every])
    header = {
        "count": len(stop),
        "direction": "".join(p["direction"] for p in patterns),
        "name": [p["name"] for p in patterns],
        "note": [p["note"] for p in patterns],
        # Tabelada yazan yer çoğunlukla son duraktır; yalnızca farklıysa yazılır.
        "sign": ["" if p["headsign"] == p["last_stop"] else p["headsign"] for p in patterns],
        "turn": [p["turn_seq"] for p in patterns],
        "ring": [p["id"] for p in patterns if p["ring"]],
        "length": [round(p["length_m"]) for p in patterns],
        "trips": [p["trip_count"] for p in patterns],
        "typical": [round(typical.get(p["id"], 0.0), 1) for p in patterns],
        "bands": bands,
        "approx": approx,
        "codes": [s["code"] for s in stops],
    }
    return _binary(
        header,
        np.array(offsets, dtype="<u4"),
        np.array(stop, dtype="<u2"),
        np.array(frac, dtype="<u2"),
        np.array(step, dtype="<u2"),
    )


def pois(db: sqlite3.Connection) -> bytes:
    """Mekânlar. Komşular yan yana dursun ki iyi sıkışsın."""
    rows = db.execute(
        "SELECT name, kind, area, lat, lon, weight, alt FROM pois ORDER BY area, name, lat"
    ).fetchall()
    kinds = sorted({r["kind"] for r in rows})
    areas = sorted({r["area"] for r in rows})
    kind_at = {k: i for i, k in enumerate(kinds)}
    area_at = {a: i for i, a in enumerate(areas)}
    header = {
        "count": len(rows),
        "kinds": kinds,
        "areas": areas,
        "names": "\n".join(r["name"] for r in rows),
        "alts": {i: r["alt"] for i, r in enumerate(rows) if r["alt"]},
    }
    return _binary(
        header,
        np.array([r["lat"] for r in rows], dtype="<f4"),
        np.array([r["lon"] for r in rows], dtype="<f4"),
        np.array([area_at[r["area"]] for r in rows], dtype="<u2"),
        np.array([kind_at[r["kind"]] for r in rows], dtype="<u1"),
        np.array([r["weight"] for r in rows], dtype="<u1"),
    )


def crowding(db: sqlite3.Connection) -> dict:
    """Hat başına {gün: [24]}: o saatin, hattın en yoğun saatine oranı, yüzde."""
    raw: dict[str, dict[int, list[int]]] = {}
    for line, service, hour, n in db.execute("SELECT line, service, hour, boardings FROM ridership"):
        raw.setdefault(line, {}).setdefault(service, [0] * 24)[hour] = n
    out = {}
    for line, days in raw.items():
        peak = max(max(hours) for hours in days.values()) or 1
        out[line] = {d: [round(100 * n / peak) for n in hours] for d, hours in days.items()}
    return out


def export(folder: Path) -> dict[str, int]:
    """Bir veri sürümünün dosyalarını yazar; dosya adı -> bayt."""
    target = folder / "veri"
    target.mkdir(exist_ok=True)
    db = sqlite3.connect(f"file:{(folder / 'otobus.sqlite').as_posix()}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    try:
        stops = db.execute("SELECT * FROM stops").fetchall()
        tables = {"fares": json.loads(FARES.read_text()), "crowding": crowding(db)}
        return {
            "index": _pack(target, "index", _json(index(db, stops))),
            "network": _pack(target, "network", (folder / "network.bin").read_bytes()),
            "routes": _pack(target, "routes", routes(db, stops)),
            "pois": _pack(target, "pois", pois(db)),
            "tables": _pack(target, "tables", _json(tables)),
        }
    finally:
        db.close()


def write_meta(folder: Path) -> None:
    """Uygulamanın ilk okuduğu küçük dosya; öteki dosyaların adresi buradaki sürümden bulunur."""
    db = sqlite3.connect(f"file:{(folder / 'otobus.sqlite').as_posix()}?mode=ro", uri=True)
    meta = {k: json.loads(v) for k, v in db.execute("SELECT key, value FROM meta")}
    db.close()
    changes = folder / "changes.json"
    keep = ("built_at", "timetable_from", "timetable_to", "metro_from", "lines", "stops", "trips", "places", "pois")
    (folder / "meta.json").write_bytes(
        _json(
            {"version": folder.name}
            | {k: meta[k] for k in keep}
            | {"changes": json.loads(changes.read_text()) if changes.exists() else None}
        )
    )
