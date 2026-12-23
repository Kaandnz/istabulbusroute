"""Vapur, Marmaray, minibüs ve dolmuş: İBB'nin toplu ulaşım GTFS'i.

Bu tarife 2024'te kalmış. O günden beri kalkan hatları göstermemek için her hat, İBB'nin güncel
hat çizimleriyle karşılaştırılır; çizimi kalmamış olan alınmaz.
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
from collections import defaultdict
from pathlib import Path

from clean import Line, Pattern, Stop, tr_title
from geometry import cells, coverage, follow, pack_shape, resample
from roads import to_xy

STOP_OFFSET = 10_000_000  # İETT durak numaralarıyla çakışmasın

SEHIR_HATLARI, IDO, TURYOL, DENTUR = "6", "20", "48", "33"
MARMARAY, METRO, MINIBUS, DOLMUS = "4", "11", "37", "19"
FERRIES = {
    SEHIR_HATLARI: "Şehir Hatları",
    IDO: "İDO",
    TURYOL: "Turyol",
    DENTUR: "Dentur Avrasya",
}
# Metro İstanbul'un servisinde olmayan iki hat; gerisi oradan güncel geliyor (bkz. rail.py).
RAIL_HERE = {
    "F2": ("Karaköy – Beyoğlu", "funicular", "İETT", "#7C7358"),
    "F3": ("Seyrantepe – Vadistanbul", "funicular", "Metro İstanbul", "#7C7358"),
}
# (çizim kaynağı, numara alanı, ad alanı, karşılaştırma toleransı m)
DRAWINGS = {
    MINIBUS: ("minibus-lines", "HATNO", "GUZERGAH", 50.0),
    DOLMUS: ("dolmus-lines", "HAT_NO", "HAT_ADI", 60.0),
    **{a: ("ferry-lines", "ISIM_HAT", "ISIM_HAT", 220.0) for a in FERRIES},
}
STILL_RUNNING = 0.5
# Dosya dolmuşları trafiksiz, sabit 40 km/s varsayıyor. Aynı dosyadaki minibüslerin ortancası
# olan 24 km/s kullanılır; yoksa her yolculukta dolmuş haksız yere en hızlı çıkar.
DOLMUS_SPEED = 24 / 3.6
MIN_SPEED = 0.9  # m/sn; bundan yavaş seferin saatleri yanlış girilmiştir
# İDO'nun şehir içi seferlerinden yalnızca Sirkeci–Harem güncel çizimlerde var; takvimde gün
# bilgisi boş olduğundan üç takvim numarası sırayla hafta içi, cumartesi, pazar sayılır.
IDO_LINE = "SİRKECİ - HAREM"
IDO_DAYS = {"43": [0], "45": [6], "46": [7]}


def _rows(path: Path) -> list[dict]:
    raw = path.read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1254")
    rows = []
    for row in csv.DictReader(io.StringIO(text)):
        first = next(iter(row))
        if row[first] and "," in row[first]:  # satırın tamamı tırnağa alınmış
            values = next(csv.reader([row[first]]))
            row = dict(zip(row, values))
        rows.append(row)
    return rows


def _seconds(text: str) -> int:
    h, m, s = text.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def _days(calendar: list[dict]) -> dict[str, list[int]]:
    """Takvimi hafta içi (0), cumartesi (6), pazar (7) üçlüsüne indirir; eskimişleri atar."""
    days = {}
    for c in calendar:
        if c["end_date"] < "20241231":
            continue
        found = [d for d, name in ((0, "wednesday"), (6, "saturday"), (7, "sunday")) if c[name] == "1"]
        days[c["service_id"]] = found
    return days


def xy_of(ids: list[str], raw: dict[str, dict]) -> list[tuple[float, float]]:
    return [to_xy(float(raw[i]["stop_lat"]), float(raw[i]["stop_lon"])) for i in ids]


def pier_name(name: str) -> str:
    base = re.sub(r"\s*(ŞH\.?|TURYOL|Turyol|DENTUR|Dentur|İDO|Feribot)(?=\s|\(|$)", "", name)
    base = re.sub(r"\)(Turyol|Dentur)", ")", base).replace("2(", " (")
    base = re.sub(r"\s+", " ", base).strip()
    return base if "İskele" in base else f"{base} İskelesi"


def _drawings(path: Path, code: str, name: str, size: float) -> list[tuple]:
    out = []
    for f in json.loads(path.read_text("utf-8-sig"))["features"]:
        g = f["geometry"]
        for part in g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]:
            if len(part) > 1:
                pts = resample([to_xy(p[1], p[0]) for p in part], 25.0)
                props = f["properties"]
                box = (*pts[:, :2].min(0) - size, *pts[:, :2].max(0) + size)
                out.append(
                    (props.get(code) or "", props.get(name) or "", pts, cells(pts, size), box)
                )
    return out


def _match(line: list[tuple[float, float]], drawings: list[tuple], size: float) -> tuple:
    """Eski çizgiye en çok benzeyen güncel çizim: (benzerlik, numara, ad)."""
    pts = resample(line, 25.0)
    area = cells(pts, size)
    x0, y0, x1, y1 = *pts[:, :2].min(0), *pts[:, :2].max(0)
    best = (0.0, "", "")
    for code, name, other, other_area, box in drawings:
        # Eski hattın kutusunun yarısından azını kaplayan çizimle uğraşma.
        wide = max(0.0, min(x1, box[2]) - max(x0, box[0])) / max(x1 - x0, 1.0)
        tall = max(0.0, min(y1, box[3]) - max(y0, box[1])) / max(y1 - y0, 1.0)
        if min(wide, tall) < 0.4:
            continue
        # Güncel hat uzamış olabilir; eskisinin yolu duruyorsa ve çoğu ortaksa aynı hattır.
        there = coverage(pts, other_area, size)
        if there <= best[0]:
            continue
        both = min(there, coverage(other, area, size) + 0.25)
        if both > best[0]:
            best = (both, code, name)
    return best


def load_transit(paths: dict[str, Path]) -> tuple[list[Line], list[Pattern], dict[int, Stop], dict]:
    get = lambda name: _rows(paths[f"transit-{name}"])
    routes = {r["route_id"]: r for r in get("routes")}
    days = _days(get("calendar"))
    raw_stops = {s["stop_id"]: s for s in get("stops")}
    bands = defaultdict(list)
    for f in get("frequencies"):
        first, last = _seconds(f["start_time"]), _seconds(f["end_time"])
        if last <= first:  # 17:00-01:00 gibi gece yarısını aşan aralık
            last += 86400
        bands[f["trip_id"]].append((first, last, int(f["headway_secs"])))
    calls = defaultdict(list)
    for c in get("stop_times"):
        if c["stop_id"] in raw_stops and c["arrival_time"]:
            calls[c["trip_id"]].append(
                (int(c["stop_sequence"]), c["stop_id"], _seconds(c["arrival_time"]))
            )
    points = defaultdict(list)
    for p in get("shapes"):
        points[p["shape_id"]].append(
            (int(p["shape_pt_sequence"]), float(p["shape_pt_lat"]), float(p["shape_pt_lon"]))
        )
    drawings = {
        source: _drawings(paths[source], code, name, size)
        for source, code, name, size in set(DRAWINGS.values())
    }

    lines: dict[str, Line] = {}
    patterns: dict[tuple, Pattern] = {}
    stops: dict[int, Stop] = {}
    report = defaultdict(int)
    chosen: dict[str, tuple | None] = {}  # rota -> güncel çizimi; None: hat kalkmış

    trips = [t for t in get("trips") if t["route_id"] in routes]
    longest = {}
    for t in trips:
        path = points.get(t["shape_id"], ())
        if len(path) > len(longest.get(t["route_id"], ())):
            longest[t["route_id"]] = path
    for t in trips:
        route = routes[t["route_id"]]
        agency = route["agency_id"]
        short = (route["route_short_name"] or "").strip()
        service_days = days.get(t["service_id"], [])
        if agency == IDO:
            service_days = IDO_DAYS.get(t["service_id"], []) if short == IDO_LINE else []
        if agency == METRO and short not in RAIL_HERE:
            continue
        seq = sorted(calls.get(t["trip_id"], ()))
        if not service_days or len(seq) < 2 or "TUR" in re.split(r"\W+", route["route_long_name"]):
            continue
        rid = t["route_id"]
        if agency in DRAWINGS and rid not in chosen:
            source, _, _, size = DRAWINGS[agency]
            line_xy = [to_xy(a, b) for _, a, b in sorted(longest.get(rid, ()))]
            found = _match(line_xy, drawings[source], size) if len(line_xy) > 1 else (0.0, "", "")
            chosen[rid] = found if found[0] >= STILL_RUNNING else None
            report["kept" if chosen[rid] else "gone"] += 1
        if agency in DRAWINGS and chosen[rid] is None:
            continue
        line = _line(route, agency, short, chosen.get(rid))
        lines.setdefault(line.id, line)
        ids, times = [], []
        for _, sid, sec in seq:
            if not ids or ids[-1] != sid:
                ids.append(sid)
                times.append(sec)
        # Birkaç vapur seferinde saatler geri gidiyor; durağın saatini öncekinden küçültme.
        for i in range(1, len(times)):
            times[i] = max(times[i], times[i - 1])
        duration = times[-1] - times[0]
        places = xy_of(ids, raw_stops)
        length = sum(math.dist(p, q) for p, q in zip(places, places[1:]))
        if len(ids) < 2 or duration <= 0 or length < MIN_SPEED * duration:
            report["bad_trips"] += 1
            continue
        direction = "D" if t["direction_id"] == "1" else "G"
        key = (line.id, direction, tuple(ids))
        if key not in patterns:
            for sid in ids:
                stops.setdefault(STOP_OFFSET + int(sid), _stop(raw_stops[sid], agency, short))
            path = [to_xy(a, b) for _, a, b in sorted(points.get(t["shape_id"], ()))]
            frac = [(x - times[0]) / duration for x in times]
            names = [stops[STOP_OFFSET + int(s)].name for s in (ids[0], ids[-1])]
            patterns[key] = Pattern(
                rid, line.id, direction, " – ".join(names), "",
                tuple(STOP_OFFSET + int(s) for s in ids),
                shape=pack_shape(*follow(places, path), frac=frac),
            )  # fmt: skip
        pattern = patterns[key]
        if agency == DOLMUS:
            duration = round(pattern.shape["length"] / DOLMUS_SPEED)
        for day in service_days:
            if t["trip_id"] not in bands:
                pattern.trips.append((day, times[0], duration))
                continue
            for first, last, every in sorted(bands[t["trip_id"]]):
                pattern.bands.append((day, first, last, every))
                pattern.trips += [(day, s, duration) for s in range(first, last, every)]
    for pattern in patterns.values():
        pattern.trips = sorted(set(pattern.trips))
        pattern.bands = sorted(set(pattern.bands))
    used = {p.line for p in patterns.values()}
    return [x for x in lines.values() if x.id in used], list(patterns.values()), stops, dict(report)


def _line(route: dict, agency: str, short: str, drawing: tuple | None) -> Line:
    rid = route["route_id"]
    long = re.sub(r"\s*[-–]\s*", " – ", tr_title(route["route_long_name"]))
    if agency in FERRIES:
        if short.startswith("BĞZ-"):
            # Boğaz'ı boydan boya geçen 25 ayrı sefer, yolcu için tek hattır.
            return Line("vapur:bogaz", "", "Boğaz hattı", "ferry", FERRIES[agency], source="ibb-2024")
        return Line(f"vapur:{rid}", "", long, "ferry", FERRIES[agency], source="ibb-2024")
    if agency == MARMARAY:
        # Kısa seferler (Söğütlüçeşme–Zeytinburnu) ve Bahçeşehir uzantısı aynı hattın güzergâhları.
        return Line(
            "tren:Marmaray", "Marmaray", "Gebze – Halkalı", "train", "TCDD Taşımacılık",
            "#6D7F8B", "ibb-2024",
        )  # fmt: skip
    if agency == METRO:
        name, mode, operator, color = RAIL_HERE[short]
        return Line(f"metro:{short}", short, name, mode, operator, color, "ibb-2024")
    _, code, name = drawing
    if "GRUBU" in name.upper() or len(name) < 5:
        name = short
    # "4. Güzergâh: Paşabahçe-Kavacık" -> "Paşabahçe – Kavacık"; "SRY/07 Tarabya..." -> SRY7
    name = re.sub(r"^\s*\d+\s*\.?\s*güzerg[âa]h(\s+adı)?\s*:\s*", "", name, flags=re.IGNORECASE)
    if group := re.match(r"\s*SRY/0*(\d+)\s*", name):
        code, name = f"SRY{group[1]}", name[group.end() :]
    name = re.sub(r"\s*[-–?]+\s*", " – ", tr_title(name)).strip(" –")
    kind = "minibus" if agency == MINIBUS else "dolmus"
    label = "Minibüs" if agency == MINIBUS else "Taksi dolmuş"
    return Line(f"{kind}:{rid}", code, name, kind, label, source="ibb-2024")


def _stop(raw: dict, agency: str, short: str) -> Stop:
    name, towards, kind = tr_title(raw["stop_name"]), "minibüs durağı", "minibus"
    if agency in FERRIES:
        name, towards, kind = pier_name(raw["stop_name"].strip()), "vapur iskelesi", "ferry"
    elif agency == MARMARAY:
        towards, kind = "Marmaray istasyonu", "rail"
    elif agency == METRO:
        towards, kind = f"{short} istasyonu", "rail"
    elif agency == DOLMUS:
        towards = "dolmuş durağı"
    return Stop(
        STOP_OFFSET + int(raw["stop_id"]), raw["stop_code"] or "", name, towards,
        float(raw["stop_lat"]), float(raw["stop_lon"]), kind,
    )  # fmt: skip
