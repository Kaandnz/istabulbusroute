"""Sürüş modunda gerçek yol: OpenStreetMap'in ham verisinden şerit, yüzey, yaya geçidi ve trafik ışığı.

    .venv/bin/python pipeline/streets.py           inmemiş parçaları indirir, dosyaları kurar
    .venv/bin/python pipeline/streets.py --yeni    hepsini yeniden indirir

Harita karoları bu bilgileri taşımaz. İl, 13. basamak karolarına bölünür: `web/public/yol/<x>-<y>.json`.
Tarayıcı yalnız sürülen yerin parçasını indirir. Üstünde bilgi olmayan yol yazılmaz.
"""

from __future__ import annotations

import json
import math
import shutil
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import levels

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "streets"
#: Köprü, tünel ve onlara bağlanan yollar; yükseklik hesabı kopmasın diye bilgisi olmayanlar da
LEVELS = ROOT / "data" / "raw" / "levels.json"
OUT = ROOT / "web" / "public" / "yol"
SERVERS = ("https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter")
#: İlin kapladığı alan; güneybatı köşesinden başlayan gözler, derece
SOUTH, WEST, TALL, WIDE, ROWS, COLUMNS = 40.80, 27.96, 0.13, 0.165, 6, 12
ZOOM = 13
#: Karonun kenarı bu kadar birimdir (yaklaşık 11 cm). `real.ts` aynısını kullanır.
UNITS = 32768
#: Karoya bu kadar yakın geçen yol da yazılır.
MARGIN = 300

#: Sıra `real.ts`teki `KINDS` ile aynı
KINDS = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "busway"]
SAME = {"residential": "minor", "unclassified": "minor", "living_street": "minor"}
ROADS = "^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service|busway)(_link)?$"
STONE = {"paving_stones", "sett", "cobblestone", "unhewn_cobblestone"}
TAR = {"asphalt", "concrete", "paved"}


def fetch(cell: tuple[float, float]) -> None:
    south, west = cell
    file = RAW / f"{south:.3f}_{west:.3f}.json"
    if file.exists():
        return
    query = (
        f'[out:json][timeout:90][bbox:{south:.3f},{west:.3f},{south + TALL:.3f},{west + WIDE:.3f}];'
        'node["highway"~"^(crossing|traffic_signals)$"]->.n;'
        f'(way["highway"~"{ROADS}"]["lanes"];way["highway"~"{ROADS}"]["surface"];'
        f'way["highway"="busway"];way(bn.n)["highway"~"{ROADS}"];)->.w;(.n;.w;);out tags geom;'
    )
    data = urllib.parse.urlencode({"data": query}).encode()
    for attempt in range(40):
        try:
            request = urllib.request.Request(SERVERS[attempt % 2], data, {"User-Agent": "yol-verisi/1.0"})
            with urllib.request.urlopen(request, timeout=110) as response:
                body = response.read()
            if "error" in json.loads(body).get("remark", ""):
                raise RuntimeError("sunucu yarıda kesti")
            file.write_bytes(body)
            time.sleep(1)
            return
        except Exception as error:  # noqa: BLE001 - herkese açık sunucu sık sık meşguldür
            print(f"{file.stem}: {error}, yeniden denenecek", flush=True)
            time.sleep(min(60, 8 + attempt * 4))
    sys.exit(f"{file.stem} inmedi; biraz sonra yeniden çalıştır, inenler durur.")


def mark(tags: dict) -> tuple[int, int, int] | None:
    """(boyalı geçit mi, ışıklı mı, ışığın baktığı yön); ikisi de değilse None."""
    crossing = tags.get("crossing", "")
    lines = tags.get("crossing:markings", "")
    lit = tags["highway"] == "traffic_signals" or crossing == "traffic_signals"
    walk = tags["highway"] == "crossing" or bool(crossing)
    painted = walk and crossing != "unmarked" and lines != "no"
    way = {"forward": 1, "backward": -1}.get(tags.get("traffic_signals:direction", ""), 0)
    return (int(painted), int(lit), way) if painted or lit else None


def world(point: dict) -> tuple[float, float]:
    """Noktanın yeri, karo birimiyle."""
    n = 2**ZOOM * UNITS
    lat = math.radians(point["lat"])
    return (point["lon"] + 180) / 360 * n, (1 - math.asinh(math.tan(lat)) / math.pi) / 2 * n


def build(elements: list[dict]) -> dict[tuple[int, int], dict]:
    """Karo → {"w": [[sınıf, şerit, yüzey, noktalar, işaretler, yükseklikler?, tünel?]], "m": [x, y, ...]}"""
    heights = levels.solve([e for e in elements if e["type"] == "way" and e.get("tags", {}).get("area") != "yes"])
    spot = lambda p: (p["lat"], p["lon"])
    marks = {}
    for e in elements:
        if e["type"] == "node" and (m := mark(e["tags"])):
            marks[spot(e)] = m
    tiles: dict[tuple[int, int], dict] = {}
    into = lambda x, y: tiles.setdefault((x, y), {"w": [], "m": []})
    around = lambda x0, x1, y0, y1: [
        (x, y)
        for x in range(int((x0 - MARGIN) // UNITS), int((x1 + MARGIN) // UNITS) + 1)
        for y in range(int((y0 - MARGIN) // UNITS), int((y1 + MARGIN) // UNITS) + 1)
    ]
    for e in elements:
        tags = e.get("tags", {})
        if e["type"] != "way" or tags.get("area") == "yes":
            continue
        kind = tags["highway"].removesuffix("_link")
        kind = SAME.get(kind, kind)
        # Yükselen yol sık köşe alır; köşelerin yüksekliği desimetreyle yazılır.
        high = heights.get(e["id"])
        geometry = [{"lat": k[0], "lon": k[1]} for k, _ in high] if high else e["geometry"]
        points = [world(p) for p in geometry]
        on = [(i, *marks[spot(p)]) for i, p in enumerate(geometry) if spot(p) in marks]
        lanes = tags.get("lanes", "")
        lanes = int(lanes) if lanes.isdigit() and int(lanes) < 13 else 0
        surface = tags.get("surface")
        face = 2 if surface in STONE else 1 if surface in TAR else 0
        if not (on or lanes or face or high or kind == "busway"):
            continue
        xs, ys = [p[0] for p in points], [p[1] for p in points]
        for x, y in around(min(xs), max(xs), min(ys), max(ys)):
            local = [round(v) for px, py in points for v in (px - x * UNITS, py - y * UNITS)]
            # İlk nokta tam, sonrakiler bir öncekine göre: dosya yarıya iner.
            steps = local[:2] + [local[i] - local[i - 2] for i in range(2, len(local))]
            row = [KINDS.index(kind), lanes, face, steps, [v for m in on for v in m]]
            if high:
                row += [[round(h * 10) for _, h in high], int(tags.get("tunnel", "no") not in ("no", "building_passage"))]
            into(x, y)["w"].append(row)
    for lat, lon in marks:
        px, py = world({"lat": lat, "lon": lon})
        for x, y in around(px, px, py, py):
            if (x, y) in tiles:
                into(x, y)["m"] += [round(px - x * UNITS), round(py - y * UNITS)]
    return tiles


def main() -> None:
    if "--yeni" in sys.argv and RAW.exists():
        shutil.rmtree(RAW)
    RAW.mkdir(parents=True, exist_ok=True)
    cells = [(SOUTH + TALL * r, WEST + WIDE * c) for r in range(ROWS) for c in range(COLUMNS)]
    # Önce merkez: iş yarıda kalırsa en çok sürülen yer hazır olur.
    cells.sort(key=lambda c: math.hypot(c[0] - 40.97, (c[1] - 28.95) * 0.75))
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(fetch, cells))
    found = {}
    for file in [*sorted(RAW.glob("*.json")), *([LEVELS] if LEVELS.exists() else [])]:
        for e in json.loads(file.read_text())["elements"]:
            found[e["type"], e["id"]] = e
    tiles = build(list(found.values()))
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for (x, y), tile in tiles.items():
        (OUT / f"{x}-{y}.json").write_text(json.dumps(tile, separators=(",", ":")))
    sizes = sorted(f.stat().st_size for f in OUT.iterdir())
    print(f"{len(found)} kayıt, {len(sizes)} parça, toplam {sum(sizes) / 1e6:.1f} MB, en büyüğü {sizes[-1] / 1000:.0f} KB")


if __name__ == "__main__":
    main()
