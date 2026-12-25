"""Sürüş modunda bütün ilin binaları: OpenStreetMap'in ham verisinden türü ve kat sayısı.

    .venv/bin/python pipeline/buildings.py           inmemiş parçaları indirir, dosyaları kurar
    .venv/bin/python pipeline/buildings.py --yeni    hepsini yeniden indirir
    .venv/bin/python pipeline/buildings.py --eldeki  yalnız inmiş olanlardan kurar

Harita karoları binanın türünü taşımaz. Çıktı 13. basamak karolarıdır: `web/public/bina/<x>-<y>.json`.
Binanın mimarisini semti belirler (`web/src/drive/quarters.ts`); buradaki bilgi yalnız tür ve kattır.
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

from streets import COLUMNS, ROOT, ROWS, SOUTH, TALL, UNITS, WEST, WIDE, world

RAW = ROOT / "data" / "raw" / "buildings"
OUT = ROOT / "web" / "public" / "bina"
#: Dünyayı taşıyan açık Overpass sunucuları; ilki meşgulse öteki denenir
SERVERS = ("https://maps.mail.ru/osm/tools/overpass/api/interpreter", "https://overpass-api.de/api/interpreter")
#: Tarayıcının hangi karoda dosya arayacağı
LIST = ROOT / "web" / "src" / "drive" / "quarters.json"
#: Sıra `quarter.ts`teki `TYPE` ile aynı; 0 bilinmiyor
TYPES = {
    "apartments": 1, "residential": 1, "hotel": 1, "detached": 2, "house": 2, "semidetached_house": 2, "villa": 2, "terrace": 2, "bungalow": 2,
    "mosque": 3, "school": 4, "kindergarten": 4, "university": 4, "college": 4, "hospital": 4, "public": 4, "government": 4, "civic": 4, "dormitory": 4,
    "commercial": 5, "retail": 5, "office": 5, "supermarket": 5,
    "industrial": 6, "warehouse": 6, "barn": 6, "garage": 6, "garages": 6, "roof": 6, "shed": 6, "hangar": 6, "greenhouse": 6, "carport": 6, "hut": 6,
    "church": 7, "synagogue": 7, "cathedral": 7, "chapel": 7,
}  # fmt: skip


def fetch(cell: tuple[float, float]) -> None:
    south, west = cell
    file = RAW / f"{south:.3f}_{west:.3f}.csv"
    if file.exists():
        return
    box = f"{south:.3f},{west:.3f},{south + TALL:.3f},{west + WIDE:.3f}"
    # Yalnız gereken sütunlar istenir: yanıt beşte bire iner, sunucu daha az yorulur.
    columns = '::type,::id,::lat,::lon,"building","building:levels","amenity","religion"'
    query = f'[out:csv({columns};false;"|")][timeout:120][bbox:{box}];(nwr["building"]["building"!="yes"];nwr["building"]["building:levels"];nwr["amenity"="place_of_worship"]["building"];);out center;'
    data = urllib.parse.urlencode({"data": query}).encode()
    for attempt in range(40):
        try:
            request = urllib.request.Request(SERVERS[attempt % 3 // 2], data, {"User-Agent": "bina-verisi/1.0"})
            with urllib.request.urlopen(request, timeout=130) as response:
                body = response.read()
            if body.lstrip().startswith(b"<"):
                raise RuntimeError("sunucu yarıda kesti")
            file.write_bytes(body)
            print(f"{file.stem}: {len(body) / 1e6:.1f} MB", flush=True)
            time.sleep(1.5)
            return
        except Exception as error:  # noqa: BLE001 - herkese açık sunucu sık sık meşguldür
            print(f"{file.stem}: {error}, yeniden denenecek", flush=True)
            time.sleep(min(60, 8 + attempt * 4))
    sys.exit(f"{file.stem} inmedi; biraz sonra yeniden çalıştır, inenler durur.")


def main() -> None:
    if "--yeni" in sys.argv and RAW.exists():
        shutil.rmtree(RAW)
    RAW.mkdir(parents=True, exist_ok=True)
    # Yol dosyası olan karolar ili kaplar; bina dosyası da onlara yazılır.
    names = sorted(f.stem for f in (ROOT / "web" / "public" / "yol").glob("*.json"))
    tiles: dict[str, list[int]] = {name: [] for name in names}
    cells = [(SOUTH + TALL * r, WEST + WIDE * c) for r in range(ROWS) for c in range(COLUMNS)]
    cells.sort(key=lambda c: math.hypot(c[0] + TALL / 2 - 41.03, (c[1] + WIDE / 2 - 29.0) * 0.75))
    if "--eldeki" not in sys.argv:
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(fetch, cells))
    seen = set()
    for file in sorted(RAW.glob("4*_*.csv")):
        for line in file.read_text().splitlines():
            row = line.split("|")
            if len(row) != 8 or not row[2]:
                continue
            what, number, lat, lon, building, levels, amenity, religion = row
            if (what, number) in seen:
                continue
            seen.add((what, number))
            tags = {"building": building, "building:levels": levels, "amenity": amenity, "religion": religion or "muslim"}
            px, py = world({"lat": float(lat), "lon": float(lon)})
            kind = TYPES.get(tags["building"], 0)
            if tags.get("amenity") == "place_of_worship":
                kind = 3 if tags.get("religion", "muslim") == "muslim" else 7
            levels = tags.get("building:levels", "")
            levels = int(levels) if levels.isdigit() and int(levels) < 70 else 0
            x, y = int(px // UNITS), int(py // UNITS)
            if (kind or levels) and f"{x}-{y}" in tiles:
                tiles[f"{x}-{y}"] += [round(px - x * UNITS), round(py - y * UNITS), kind, levels]
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    for name, spots in tiles.items():
        (OUT / f"{name}.json").write_text(json.dumps({"b": spots}, separators=(",", ":")))
    LIST.write_text(json.dumps(names) + "\n")
    sizes = sorted(f.stat().st_size for f in OUT.iterdir())
    print(f"{sum(len(s) for s in tiles.values()) // 4} bina, {len(tiles)} parça, toplam {sum(sizes) / 1e6:.1f} MB, en büyüğü {sizes[-1] / 1000:.0f} KB")


if __name__ == "__main__":
    main()
