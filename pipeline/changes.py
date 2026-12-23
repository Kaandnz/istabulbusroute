"""Yeni veri sürümünü denetler ve eskisiyle arasındaki farkı çıkarır."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

# Tek güncellemede bundan büyük düşüş gerçek değişiklik değil, bozuk dosya sayılır.
MAX_DROP = 0.25
MAX_STRAIGHT_SHARE = 0.05


def _open(folder: Path) -> sqlite3.Connection:
    return sqlite3.connect(f"file:{folder / 'otobus.sqlite'}?mode=ro", uri=True)


def read_meta(folder: Path) -> dict:
    db = _open(folder)
    try:
        return {k: json.loads(v) for k, v in db.execute("SELECT key, value FROM meta")}
    finally:
        db.close()


def problems(new: Path, old: Path | None) -> list[str]:
    meta = read_meta(new)
    found = []
    if meta["lines"] < 100 or meta["trips"] < 10_000:
        found.append(f"veri çok az: {meta['lines']} hat, {meta['trips']} sefer")
    if meta["straight_share"] > MAX_STRAIGHT_SHARE:
        found.append(f"rotaların %{meta['straight_share'] * 100:.1f}'i yola oturmadı")
    if old:
        before = read_meta(old)
        for key, label in (("lines", "hat"), ("stops", "durak"), ("trips", "sefer")):
            if meta[key] < before[key] * (1 - MAX_DROP):
                found.append(f"{label} sayısı {before[key]} -> {meta[key]} düştü")
    return found


def _snapshot(folder: Path) -> dict:
    db = _open(folder)
    try:
        lines = {
            lid: {"code": code, "name": name, "trips": trips}
            for lid, code, name, trips in db.execute(
                "SELECT id, code, name, weekday_trips FROM lines"
            )
        }
        # Güzergâh değişikliğini, her yönde en çok sefer yapan güzergâhın duraklarından anla.
        stop_names = dict(db.execute("SELECT id, name FROM stops"))
        for line, direction, pid, _ in db.execute(
            "SELECT line, direction, id, MAX(trip_count) FROM patterns GROUP BY line, direction"
        ).fetchall():
            ids = [
                r[0]
                for r in db.execute(
                    "SELECT stop_id FROM pattern_stops WHERE pattern_id=? ORDER BY seq", (pid,)
                )
            ]
            lines[line][direction] = ids
        return {"lines": lines, "stops": stop_names}
    finally:
        db.close()


def _entry(lid: str, line: dict) -> dict:
    return {"line": lid, "code": line["code"], "name": line["name"]}


def compare(old: Path, new: Path) -> dict:
    a, b = _snapshot(old), _snapshot(new)
    added = sorted(set(b["lines"]) - set(a["lines"]))
    removed = sorted(set(a["lines"]) - set(b["lines"]))
    rerouted, retimed = [], []
    for code in sorted(set(a["lines"]) & set(b["lines"])):
        x, y = a["lines"][code], b["lines"][code]
        gone, came = set(), set()
        for direction in ("G", "D"):
            before, after = set(x.get(direction, ())), set(y.get(direction, ()))
            gone |= before - after
            came |= after - before
        if gone or came:
            rerouted.append(
                {
                    "line": code,
                    "code": x["code"],
                    "removed_stops": sorted(a["stops"].get(s, str(s)) for s in gone),
                    "added_stops": sorted(b["stops"].get(s, str(s)) for s in came),
                }
            )
        if x["trips"] != y["trips"]:
            retimed.append({"line": code, "before": x["trips"], "after": y["trips"]})
    return {
        "from": old.name,
        "to": new.name,
        "added": [_entry(c, b["lines"][c]) for c in added],
        "removed": [_entry(c, a["lines"][c]) for c in removed],
        "rerouted": rerouted,
        "retimed": retimed,
    }


def describe(summary: dict) -> str:
    rows = [
        f"{len(summary['added'])} hat eklendi, {len(summary['removed'])} hat kalktı, "
        f"{len(summary['rerouted'])} hattın güzergâhı, "
        f"{len(summary['retimed'])} hattın sefer sayısı değişti"
    ]
    rows += [f"  + {x['line']} {x['name']}" for x in summary["added"][:20]]
    rows += [f"  - {x['line']} {x['name']}" for x in summary["removed"][:20]]
    rows += [
        f"  ~ {x['line']}: +{len(x['added_stops'])} / -{len(x['removed_stops'])} durak"
        for x in summary["rerouted"][:20]
    ]
    return "\n".join(rows)
