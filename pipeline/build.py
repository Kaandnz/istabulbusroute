"""Ham dosyalardan uygulamanın kullandığı veri sürümünü kurar.

    python pipeline/build.py            indir (gerekirse), kur, yayına al
    python pipeline/build.py --force    kaynaklar değişmemiş olsa da yeniden kur

Çıktı `data/build/<sürüm>/` altına yazılır. Kontrollerden geçerse `data/build/current`
yeni sürümü gösterir; geçmezse eski sürüm yayında kalır.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import multiprocessing as mp
import os
import shutil
import sqlite3
import statistics
import struct
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

import changes
import fetch
from clean import Pattern, Stop, load_patterns, load_stops
from places import Place, load_places
from roads import RoadNetwork, norm_ref, simplify, to_latlon, to_xy

BUILD = fetch.ROOT / "data" / "build"

CRUISE = 7.0  # m/sn; yalnızca duraklar arası süreyi paylaştırmak için, toplam süre tarifeden gelir
DWELL = 15.0  # durak başına sn
SHAPE_TOLERANCE = 2.5  # m
MAX_WORKERS = 7
KEEP_VERSIONS = 3  # geri dönebilmek için saklanan sürüm sayısı

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE stops (
    id INTEGER PRIMARY KEY, code TEXT, name TEXT, towards TEXT, lat REAL, lon REAL,
    line_count INTEGER
);
CREATE TABLE lines (code TEXT PRIMARY KEY, name TEXT, weekday_trips INTEGER, all_trips INTEGER);
CREATE TABLE patterns (
    id INTEGER PRIMARY KEY, line TEXT, direction TEXT, name TEXT, note TEXT,
    first_stop TEXT, last_stop TEXT, headsign TEXT, turn_seq INTEGER, ring INTEGER, length_m REAL, straight_m REAL, trip_count INTEGER,
    shape BLOB
);
CREATE TABLE pattern_stops (
    pattern_id INTEGER, seq INTEGER, stop_id INTEGER, dist_m REAL, frac REAL, approx INTEGER,
    PRIMARY KEY (pattern_id, seq)
) WITHOUT ROWID;
CREATE TABLE places (id TEXT PRIMARY KEY, name TEXT, kind TEXT, district TEXT, lat REAL, lon REAL);
CREATE TABLE trips (pattern_id INTEGER, service INTEGER, start INTEGER, duration INTEGER);
"""
INDEXES = """
CREATE INDEX idx_ps_stop ON pattern_stops (stop_id, pattern_id, seq, frac, dist_m);
CREATE INDEX idx_patterns_line ON patterns (line);
CREATE INDEX idx_trips ON trips (pattern_id, service, start);
"""

_net: RoadNetwork | None = None
_stops: dict[int, Stop] = {}


def repair_missing_stops(stops: dict[int, Stop], patterns: list[Pattern]) -> list[str]:
    """Koordinatı okunamayan durağı, seferlerdeki komşu duraklarının ortasına koyar."""
    repaired = []
    around = defaultdict(list)
    for pattern in patterns:
        for i, sid in enumerate(pattern.stops):
            if stops[sid].lat is None:
                for n in (i - 1, i + 1):
                    if 0 <= n < len(pattern.stops) and stops[pattern.stops[n]].lat is not None:
                        near = stops[pattern.stops[n]]
                        around[sid].append((near.lat, near.lon))
    for sid, points in around.items():
        stops[sid].lat = statistics.mean(p[0] for p in points)
        stops[sid].lon = statistics.mean(p[1] for p in points)
        repaired.append(stops[sid].name)
    return repaired


def turning_point(pattern: Pattern) -> tuple[int, str, bool]:
    """Otobüsün oraya vardığı durak sırası, tabelasında yazan yer ve seferin ring olup olmadığı.

    Ring seferler başladıkları yere döner (Kağıthane – Kabataş – Kağıthane); tabelada son
    durak değil, hattın adındaki varış yeri yazar. Adı yardımcı olmuyorsa en uzak durak alınır.
    """
    stops = [_stops[s] for s in pattern.stops]
    away = [math.dist(to_xy(stops[0].lat, stops[0].lon), to_xy(s.lat, s.lon)) for s in stops]
    far = max(range(len(stops)), key=away.__getitem__)
    if away[-1] > 0.25 * away[far]:
        return len(stops) - 1, stops[-1].name, False
    goal = pattern.name.split(" – ")[-1]
    if " – " not in pattern.name or goal == stops[0].name or goal == pattern.name.split(" – ")[0]:
        return far, stops[far].name, True
    named = [i for i, s in enumerate(stops) if i and s.name.startswith(goal)]
    return (min(named, key=lambda i: abs(i - far)) if named else far), goal, True


def shape_pattern(pattern: Pattern, cache: dict, ways: set[int]) -> dict:
    """Güzergâhı yola oturtur; her nokta için mesafe ve seferin süre oranını hesaplar."""
    xy = [to_xy(_stops[s].lat, _stops[s].lon) for s in pattern.stops]
    line, at, jumps = _net.match(xy, ways, cache, list(pattern.stops))
    points = [line[0]]
    stop_at = [0]
    for a, b in zip(at, at[1:]):
        section = simplify(line[a : b + 1], SHAPE_TOLERANCE)
        points += section[1:] if len(section) > 1 else [line[b]]
        stop_at.append(len(points) - 1)
    dist = np.zeros(len(points))
    pts = np.array(points)
    dist[1:] = np.cumsum(np.hypot(*(pts[1:] - pts[:-1]).T))
    clock = dist / CRUISE
    for i in stop_at[1:-1]:
        clock[i + 1 :] += DWELL
    total = clock[-1] or 1.0
    frac = clock / total
    lonlat = np.array([to_latlon(x, y)[::-1] for x, y in points])
    shape = np.zeros((len(points), 3), dtype="<i4")
    shape[:, :2] = np.round(lonlat * 1e6)
    shape[:, 2] = np.round(frac * 65535)
    return {
        "shape": shape.tobytes(),
        # (mesafe, süre oranı, bu durağa kuş uçuşu mu gelindi)
        "stops": [
            (float(dist[i]), float(frac[i]), int(jump))
            for i, jump in zip(stop_at, [False, *jumps])
        ],
        # Kuş uçuşu çizilen kısımların nokta aralıkları
        "gaps": [(a + 1, b) for a, b, j in zip(stop_at, stop_at[1:], jumps) if j],
        "length": float(dist[-1]),
        "straight": float(
            sum(dist[b] - dist[a] for a, b, j in zip(stop_at, stop_at[1:], jumps) if j)
        ),
    }


def shape_line(job: tuple[str, list[Pattern]]) -> list[dict]:
    line, patterns = job
    ways = _net.line_ways.get(norm_ref(line), set())
    cache: dict = {}
    return [shape_pattern(p, cache, ways) for p in patterns]


def write_network(folder: Path, patterns: list[Pattern], shapes: list[dict]) -> None:
    """Canlandırma için tüm ağ ve sefer kalkışları: küçük, tarayıcıda doğrudan okunur."""
    codes = sorted({p.line for p in patterns})
    index = {c: i for i, c in enumerate(codes)}
    arrays = [np.frombuffer(s["shape"], dtype="<i4").reshape(-1, 3) for s in shapes]
    offsets = np.cumsum([0] + [len(a) for a in arrays]).astype("<u4")
    vertices = np.concatenate(arrays)
    services = sorted({t[0] for p in patterns for t in p.trips})
    chunks = [
        offsets.tobytes(),
        np.array([index[p.line] for p in patterns], dtype="<u4").tobytes(),
        (vertices[:, :2] / 1e6).astype("<f4").tobytes(),
        vertices[:, 2].astype("<u4").tobytes(),
    ]
    counts = {}
    for service in services:
        trips = sorted(
            (start, duration, i)
            for i, p in enumerate(patterns)
            for s, start, duration in p.trips
            if s == service and duration > 0
        )
        counts[service] = len(trips)
        chunks.append(np.array(trips, dtype="<u4").T.tobytes())  # start[], duration[], pattern[]
    signs = [turning_point(p) for p in patterns]
    header = json.dumps(
        {
            "codes": codes,
            "patterns": len(patterns),
            "vertices": len(vertices),
            "trips": counts,
            "signs": [
                f"{name} ring" if ring and not name.endswith("Ring") else name
                for _, name, ring in signs
            ],
            "gaps": [
                [int(offsets[i]) + a, int(offsets[i]) + b]
                for i, s in enumerate(shapes)
                for a, b in s["gaps"]
            ],
        },
        ensure_ascii=False,
    ).encode()
    header += b" " * (-len(header) % 4)
    (folder / "network.bin").write_bytes(struct.pack("<I", len(header)) + header + b"".join(chunks))


def write_database(
    folder: Path, stops, patterns: list[Pattern], shapes, places: list[Place], meta: dict
) -> None:
    lines_at = defaultdict(set)
    by_line = defaultdict(list)
    for pattern in patterns:
        by_line[pattern.line].append(pattern)
        for sid in pattern.stops:
            lines_at[sid].add(pattern.line)
    db = sqlite3.connect(folder / "otobus.sqlite")
    db.executescript(SCHEMA)
    db.executemany(
        "INSERT INTO stops VALUES (?,?,?,?,?,?,?)",
        [
            (s.id, s.code, s.name, s.towards, s.lat, s.lon, len(lines_at[s.id]))
            for s in stops.values()
            if s.id in lines_at and s.lat is not None
        ],
    )
    for code, group in by_line.items():
        main = max(group, key=lambda p: (len(p.trips), p.direction == "G"))
        weekday = sum(t[0] == 0 for p in group for t in p.trips)
        total = sum(len(p.trips) for p in group)
        # 34G gibi birkaç hattın adı dosyada boş; uç duraklarından kur.
        name = main.name or f"{stops[main.stops[0]].name} – {stops[main.stops[-1]].name}"
        db.execute("INSERT INTO lines VALUES (?,?,?,?)", (code, name, weekday, total))
    for i, (p, s) in enumerate(zip(patterns, shapes)):
        turn, headsign, ring = turning_point(p)
        db.execute(
            "INSERT INTO patterns VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                i, p.line, p.direction, p.name, p.note, stops[p.stops[0]].name,
                stops[p.stops[-1]].name, headsign, turn, int(ring), s["length"], s["straight"], len(p.trips), s["shape"],
            ),
        )  # fmt: skip
        db.executemany(
            "INSERT INTO pattern_stops VALUES (?,?,?,?,?,?)",
            [(i, n, sid, *s["stops"][n]) for n, sid in enumerate(p.stops)],
        )
        db.executemany("INSERT INTO trips VALUES (?,?,?,?)", [(i, *t) for t in p.trips])
    db.executemany(
        "INSERT INTO places VALUES (?,?,?,?,?,?)",
        [(p.id, p.name, p.kind, p.district, p.lat, p.lon) for p in places],
    )
    db.executescript(INDEXES)
    db.executemany(
        "INSERT INTO meta VALUES (?,?)",
        [(k, json.dumps(v, ensure_ascii=False)) for k, v in meta.items()],
    )
    db.execute("ANALYZE")
    db.commit()
    db.close()


def current_version() -> str | None:
    pointer = BUILD / "current"
    return pointer.read_text().strip() if pointer.exists() else None


def publish(version: str) -> None:
    pointer = BUILD / "current"
    part = pointer.with_suffix(".part")
    part.write_text(version)
    os.replace(part, pointer)


def used_stops(stops: dict[int, Stop], patterns: list[Pattern]) -> dict[int, Stop]:
    served = {s for p in patterns for s in p.stops}
    return {sid: s for sid, s in stops.items() if sid in served}


def prune() -> None:
    """Yayındaki ve ondan önceki birkaç sürüm dışındakileri siler."""
    versions = sorted(p for p in BUILD.iterdir() if (p / "otobus.sqlite").exists())
    keep = {p.name for p in versions[-KEEP_VERSIONS:]} | {current_version()}
    for folder in versions:
        if folder.name not in keep:
            shutil.rmtree(folder)


def build(sources: list[dict]) -> tuple[str, dict]:
    global _net, _stops
    paths = {s["source"]: Path(s["path"]) for s in sources}
    clock = time.time()

    def log(message: str) -> None:
        print(f"[{time.time() - clock:5.1f} sn] {message}", flush=True)

    _stops = load_stops(paths["iett-stops"])
    patterns, report = load_patterns(
        paths["iett-routes"], paths["iett-trips"], paths["iett-stop_times"]
    )
    repaired = repair_missing_stops(_stops, patterns)
    log(f"{len(patterns)} güzergâh, {report['trips']} sefer okundu")
    _net = RoadNetwork(paths["osm-bus-routes"])
    log(f"yol ağı: {len(_net.geom)} kenar")

    groups = defaultdict(list)
    for p in patterns:
        groups[p.line].append(p)
    # Uzun işler önce başlasın ki çekirdekler sonda boş kalmasın.
    jobs = sorted(groups.items(), key=lambda g: -sum(len(p.stops) for p in g[1]))
    workers = max(1, min(MAX_WORKERS, (os.cpu_count() or 2) - 2))
    with mp.get_context("fork").Pool(workers) as pool:
        results = pool.map(shape_line, jobs, chunksize=1)
    patterns = [p for _, group in jobs for p in group]
    shapes = [s for group in results for s in group]
    log(f"rotalar yola oturtuldu ({workers} çekirdek)")

    places = load_places(paths["osm-places"], used_stops(_stops, patterns))
    calendar = paths["iett-calendar"].read_text("utf-8-sig").splitlines()[1].split(";")
    length = sum(s["length"] for s in shapes)
    straight = sum(s["straight"] for s in shapes)
    meta = {
        "built_at": dt.datetime.now().isoformat(timespec="seconds"),
        "sources": {s["source"]: s["version"] for s in sources},
        "timetable_from": calendar[-2],
        "timetable_to": calendar[-1],
        "lines": len(groups),
        "stops": len({s for p in patterns for s in p.stops}),
        "places": len(places),
        "patterns": len(patterns),
        "trips": report["trips"],
        "zero_duration_trips": report["zero_duration"],
        "repaired_stops": repaired,
        "straight_share": round(straight / length, 4),
    }
    version = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    folder = BUILD / version
    folder.mkdir(parents=True)
    write_database(folder, _stops, patterns, shapes, places, meta)
    write_network(folder, patterns, shapes)
    log(f"yazıldı: {folder.relative_to(fetch.ROOT)}")
    return version, meta


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    sources = fetch.fetch_all()
    old = current_version()
    if old and not args.force:
        built = changes.read_meta(BUILD / old)["sources"]
        if built == {s["source"]: s["version"] for s in sources}:
            print("Veri güncel, yapılacak bir şey yok.")
            return 0

    version, meta = build(sources)
    problems = changes.problems(BUILD / version, BUILD / old if old else None)
    if problems:
        print("YAYINA ALINMADI, eski sürüm duruyor:")
        for p in problems:
            print("  -", p)
        return 1
    summary = changes.compare(BUILD / old, BUILD / version) if old else None
    if summary:
        (BUILD / version / "changes.json").write_text(
            json.dumps(summary, ensure_ascii=False, indent=1)
        )
        print(changes.describe(summary))
    publish(version)
    prune()
    print(f"Yayında: {version} ({meta['lines']} hat, {meta['trips']} sefer)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
