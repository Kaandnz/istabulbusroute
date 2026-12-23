"""İETT dosyalarındaki bozuklukları düzeltip temiz Python yapılarına çevirir."""

from __future__ import annotations

import csv
import io
import re
import zipfile
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

LAT_RANGE = (40.7, 41.7)
LON_RANGE = (27.9, 30.0)

# Başlık biçimine çevrilirken büyük kalması gereken kısaltmalar.
ACRONYMS = {
    "İETT", "TOKİ", "İSKİ", "AVM", "KİPTAŞ", "OSB", "İTÜ", "TEM", "PTT", "İBB", "THY", "SSK",
    "DSİ", "TRT", "İDO", "TÜYAP", "KYK", "İSTOÇ", "İMES", "YTÜ", "İÜ", "FSM", "BJK", "TCDD",
    "İGDAŞ", "TEDAŞ", "BEDAŞ", "İSPARK", "İSTAÇ", "GOP", "ODTÜ", "İKEA", "TEK", "DES", "MESKO",
    "II", "III", "IV", "VI", "VII", "KİT", "EML", "İHL", "TBMM", "UEFA", "İSTON", "İSBAK",
}  # fmt: skip
SMALL = {"VE", "İLE"}


@dataclass
class Stop:
    id: int
    code: str
    name: str
    towards: str
    lat: float | None
    lon: float | None
    kind: str = "bus"  # bus, rail, ferry, minibus: haritadaki ve aramadaki simgesi
    lifts: int | None = None  # istasyondaki asansör sayısı; bilinmiyorsa None


@dataclass
class Line:
    """Bir hat. `id` bütün türler içinde tektir: İETT'nin M5 otobüsü "M5", metro "metro:M5"."""

    id: str
    code: str
    name: str
    mode: str  # bus, metrobus, metro, tram, funicular, cable, train, ferry, minibus, dolmus
    operator: str = "İETT"
    color: str = ""  # resmî hat rengi, varsa
    source: str = "iett"  # tarifenin nereden ve ne zamandan olduğu; arayüz buna göre uyarır
    note: str = ""


@dataclass
class Pattern:
    """Aynı durakları aynı sırayla geçen seferler. `line`, Line.id'dir."""

    route_id: str
    line: str
    direction: str  # G: gidiş, D: dönüş
    name: str
    note: str
    stops: tuple[int, ...]
    trips: list[tuple[int, int, int]] = field(default_factory=list)  # (gün, kalkış sn, süre sn)
    # Kesin saati olmayan hatlarda "şu saatler arası şu kadar dakikada bir": (gün, ilk, son, sn)
    bands: list[tuple[int, int, int, int]] = field(default_factory=list)
    shape: dict | None = None  # hazır çizgisi olanlarda; İETT'ninki yola oturtularak bulunur


def fix_encoding(text: str) -> str:
    """'KADIKÃ–Y' -> 'KADIKÖY': iki kez kodlanmış UTF-8'i geri çevirir."""
    raw = bytearray()
    for ch in text:
        try:
            raw += ch.encode("cp1252")
        except UnicodeEncodeError:
            if ord(ch) > 255:
                return text
            raw.append(ord(ch))
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return text


def tr_lower(text: str) -> str:
    return text.replace("I", "ı").replace("İ", "i").lower()


def _title_word(word: str) -> str:
    # "29D", "E5" kod olarak kalır; "RIHTIM1" ise bir ad.
    if word in ACRONYMS or (
        any(c.isdigit() for c in word) and sum(c.isalpha() for c in word) < 4
    ):
        return word
    if word in SMALL:
        return tr_lower(word)
    if word == "RING":  # bazı kayıtlarda noktasız yazılmış
        return "Ring"
    low = tr_lower(word)
    return {"i": "İ", "ı": "I"}.get(low[:1], low[:1].upper()) + low[1:]


def tr_title(text: str) -> str:
    text = re.sub(r"\s+", " ", text).strip()
    out = re.sub(r"[^\W_]+", lambda m: _title_word(m.group()), text)
    # "Paşa'Nın" gibi ekleri küçült.
    out = re.sub(r"(['’])(\w+)", lambda m: m.group(1) + tr_lower(m.group(2)), out)
    return out[:1].upper() + out[1:] if out[:1] != "i" else "İ" + out[1:]


def tr_sentence(text: str) -> str:
    low = tr_lower(re.sub(r"\s+", " ", text).strip().rstrip("."))
    return ("İ" if low[:1] == "i" else low[:1].upper()) + low[1:]


def fix_coordinate(text: str, bounds: tuple[float, float]) -> float | None:
    """'410.191.700.005.564' -> 41.0191700005564: Excel'in eklediği noktaları temizler."""
    match = re.match(r"\d[\d.]*", text.strip())
    if not match or "E" in text.upper():
        return None
    digits = match.group().replace(".", "")
    if len(digits) < 6:
        return None
    value = float(f"{digits[:2]}.{digits[2:]}")
    return value if bounds[0] <= value <= bounds[1] else None


def _reader(handle, delimiter: str):
    return csv.reader(io.TextIOWrapper(handle, encoding="utf-8-sig", newline=""), delimiter=delimiter)


def load_stops(path: Path) -> dict[int, Stop]:
    stops = {}
    with path.open("rb") as handle:
        rows = _reader(handle, ";")
        next(rows)
        for row in rows:
            lat = lon = None
            # İsminde ';' olan birkaç satır sağa kaymış; koordinat çiftini tarayarak bul.
            for i in range(4, len(row) - 1):
                lat = fix_coordinate(row[i], LAT_RANGE)
                lon = fix_coordinate(row[i + 1], LON_RANGE)
                if lat and lon:
                    break
            else:
                lat = lon = None
            towards = next((c for c in row[3:6] if c.startswith("direction:")), "")
            stops[int(row[0])] = Stop(
                int(row[0]),
                row[1],
                tr_title(row[2]),
                tr_title(towards.removeprefix("direction:")),
                lat,
                lon,
            )
    return stops


def _seconds(text: str) -> int:
    h, m, s = text.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def load_patterns(routes: Path, trips: Path, stop_times: Path) -> tuple[list[Pattern], dict]:
    route_info = {}
    with routes.open("rb") as handle:
        rows = _reader(handle, ";")
        next(rows)
        for row in rows:
            code = fix_encoding(row[6])
            line = fix_encoding(row[2]).strip()
            direction = "D" if code[len(line) :].startswith("_D_") else "G"
            route_info[row[0]] = (
                line,
                direction,
                re.sub(r"\s+-\s+", " – ", tr_title(fix_encoding(row[3]))),
                tr_sentence(fix_encoding(row[5])),
            )
    trip_info = {}
    with trips.open("rb") as handle:
        rows = _reader(handle, ";")
        next(rows)
        for row in rows:
            trip_info[row[0]] = (row[1], int(row[2]))

    sequence: dict[str, list[tuple[int, int]]] = defaultdict(list)
    timed: dict[str, list[tuple[int, int]]] = defaultdict(list)
    with zipfile.ZipFile(stop_times) as archive, archive.open(archive.namelist()[0]) as handle:
        rows = _reader(handle, ",")
        next(rows)
        for trip, stop, seq, arrival, _, _ in rows:
            sequence[trip].append((int(seq), int(stop)))
            if arrival:
                timed[trip].append((int(seq), _seconds(arrival)))

    patterns: dict[tuple, Pattern] = {}
    report = {"trips": len(trip_info), "zero_duration": 0, "too_long": 0, "too_short": 0}
    for trip, (route_id, service) in trip_info.items():
        ids = []
        for _, stop in sorted(sequence[trip]):
            if not ids or ids[-1] != stop:
                ids.append(stop)
        if len(ids) < 2:
            report["too_short"] += 1
            continue
        # Dosyada satırlar durak sırasına göre dizili değil; saatleri sıraya göre al.
        start, end = min(timed[trip])[1], max(timed[trip])[1]
        if end < start:
            end += 86400
        duration = end - start
        if duration == 0:
            report["zero_duration"] += 1
        if duration > 5 * 3600:
            report["too_long"] += 1
        key = (route_id, tuple(ids))
        if key not in patterns:
            patterns[key] = Pattern(route_id, *route_info[route_id], tuple(ids))
        patterns[key].trips.append((service, start, duration))
    for pattern in patterns.values():
        pattern.trips.sort()
    return list(patterns.values()), report
