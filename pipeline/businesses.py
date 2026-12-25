"""Mağaza ve şirketler: OpenStreetMap'te olmayan işletmeler Overture Maps'ten aramaya eklenir.

    pip install pyarrow
    python pipeline/businesses.py           inmemişse indirir, dosyayı kurar
    python pipeline/businesses.py --yeni    son sürümü yeniden indirir

Önce `build.py` çalışmış olmalı: semtler, duraklar ve OpenStreetMap mekânları oradan okunur.
Çıktı `web/public/yer/<özet>.dat`; biçimi `pois.dat` ile aynıdır, yalnız arama açılınca iner.
Overture'da türler sık sık yanlış ("Genel Müdürlük" → laboratuvar); bu yüzden tür yazılmaz, semt yeter.
`manual_places.json`: iki kaynakta da olmayan ya da adı bozuk yazılmış yerler.
"""

from __future__ import annotations

import gzip
import hashlib
import json
import math
import sqlite3
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.fs as pafs
import pyarrow.parquet as pq

from export import _binary
from pois import fold, nearest, neighbourhoods
from places import NO_SERVICE_BEYOND, Place
from roads import to_xy

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "overture"
BUILD = ROOT / "data" / "build"
OUT = ROOT / "web" / "public" / "yer"
#: Uygulamanın hangi dosyayı isteyeceği
LINK = ROOT / "web" / "src" / "engine" / "businesses.json"
MANUAL = Path(__file__).with_name("manual_places.json")
BUCKET = "overturemaps-us-west-2/release"
SOUTH, WEST, NORTH, EAST = 40.80, 27.95, 41.60, 29.95
COLUMNS = ["bbox", "names", "confidence", "basic_category", "addresses", "operating_status"]
#: Overture'ın "burası gerçekten var" puanı; altındakilerde kapanmış ve uydurma kayıt çok
SURE = 0.77
#: Bu kadar yakındaki adaş aynı yerdir
TWIN_WITHIN = 200.0
LONGEST_NAME = 60


def download() -> Path:
    """Dünya dosyasının (13 GB) yalnız İstanbul'a değen parçalarını okur."""
    s3 = pafs.S3FileSystem(anonymous=True, region="us-west-2", connect_timeout=15, request_timeout=30)
    release = max(f.base_name for f in s3.get_file_info(pafs.FileSelector(BUCKET)))
    out = RAW / f"{release}.parquet"
    if out.exists():
        return out
    files = [f.path for f in s3.get_file_info(pafs.FileSelector(f"{BUCKET}/{release}/theme=places/type=place"))]

    def touching(path: str) -> list[tuple[str, int]]:
        meta = pq.ParquetFile(path, filesystem=s3).metadata
        first = meta.row_group(0)
        at = {first.column(i).path_in_schema: i for i in range(meta.num_columns)}
        found = []
        for g in range(meta.num_row_groups):
            x, y = (meta.row_group(g).column(at[f"bbox.{c}"]).statistics for c in ("xmin", "ymin"))
            if not (x.max < WEST or x.min > EAST or y.max < SOUTH or y.min > NORTH):
                found.append((path, g))
        return found

    def read(part: tuple[str, int]) -> pa.Table:
        table = pq.ParquetFile(part[0], filesystem=s3).read_row_group(part[1], columns=COLUMNS)
        x, y = (pc.struct_field(table["bbox"], c) for c in ("xmin", "ymin"))
        return table.filter(pc.and_(pc.and_(pc.greater_equal(x, WEST), pc.less_equal(x, EAST)), pc.and_(pc.greater_equal(y, SOUTH), pc.less_equal(y, NORTH))))

    with ThreadPoolExecutor(6) as pool:
        parts = [part for found in pool.map(touching, files) for part in found]
        table = pa.concat_tables(pool.map(read, parts))
    out.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(table, out, compression="zstd")
    return out


class Taken:
    """Adı ve yeri aynı olan ikinci kez girmesin."""

    def __init__(self) -> None:
        self.at: dict[tuple, list[tuple[float, float]]] = defaultdict(list)

    def add(self, key: str, x: float, y: float) -> bool:
        i, j = int(x // TWIN_WITHIN), int(y // TWIN_WITHIN)
        for a in (i - 1, i, i + 1):
            for b in (j - 1, j, j + 1):
                if any(math.hypot(x - p, y - q) < TWIN_WITHIN for p, q in self.at.get((key, a, b), ())):
                    return False
        self.at[key, i, j].append((x, y))
        return True


def wanted(row: dict) -> str | None:
    name = " ".join(((row["names"] or {}).get("primary") or "").split())
    if (row["confidence"] or 0) < SURE or row["operating_status"] == "permanently_closed" or row["basic_category"] == "atm":
        return None
    return name if 2 <= len(name) <= LONGEST_NAME else None


def collect(rows: list[dict], db: sqlite3.Connection) -> list[tuple]:
    """(ad, semt, enlem, boylam, önem, öteki adlar)"""
    places = [Place(*r) for r in db.execute("SELECT id, name, kind, district, lat, lon FROM places")]
    stops = np.array([to_xy(*r) for r in db.execute("SELECT lat, lon FROM stops WHERE lat IS NOT NULL")])
    # "Pendik" adlı bar, ilçenin kendisiyle karışır.
    quarters = {fold(p.name) for p in places}
    taken = Taken()
    for name, lat, lon in db.execute("SELECT name, lat, lon FROM pois"):
        taken.add(fold(name).replace(" ", ""), *to_xy(lat, lon))

    found = [(m["name"], m["lat"], m["lon"], "", 6, fold(m.get("alt", ""))) for m in json.loads(MANUAL.read_text())]
    # Elle yazılan yerin bozuk adlı aslı ikinci kez çıkmasın.
    replaced = {fold(n) for m in json.loads(MANUAL.read_text()) for n in m.get("instead", [])}
    skip = quarters | replaced
    for row in sorted(rows, key=lambda r: -(r["confidence"] or 0)):
        name = wanted(row)
        if name and fold(name) not in skip:
            town = (row["addresses"] or [{}])[0].get("locality") or ""
            found.append((name, row["bbox"]["ymin"], row["bbox"]["xmin"], town, 0, ""))
    kept = []
    for one in found:
        key = fold(one[0]).replace(" ", "")
        if any("a" <= c <= "z" or c.isdigit() for c in key) and len(key) > 1 and taken.add(key, *to_xy(one[1], one[2])):
            kept.append(one)
    at = np.array([to_xy(lat, lon) for _, lat, lon, *_ in kept])
    served = nearest(at, stops, 1)[1][:, 0] <= NO_SERVICE_BEYOND
    areas = neighbourhoods(at, [town for *_, town, _, _ in kept], places)
    return sorted((name, area, lat, lon, weight, alt) for (name, lat, lon, _, weight, alt), area, ok in zip(kept, areas, served) if ok)


def pack(rows: list[tuple]) -> bytes:
    rows = sorted(rows, key=lambda r: (r[1], r[0], r[2]))
    areas = sorted({r[1] for r in rows})
    area_at = {a: i for i, a in enumerate(areas)}
    header = {"count": len(rows), "kinds": [""], "areas": areas, "names": "\n".join(r[0] for r in rows), "alts": {i: r[5] for i, r in enumerate(rows) if r[5]}}
    data = _binary(
        header,
        np.array([r[2] for r in rows], dtype="<f4"),
        np.array([r[3] for r in rows], dtype="<f4"),
        np.array([area_at[r[1]] for r in rows], dtype="<u2"),
        np.zeros(len(rows), dtype="<u1"),
        np.array([r[4] for r in rows], dtype="<u1"),
    )
    return gzip.compress(data, 9, mtime=0)


def main() -> None:
    saved = sorted(RAW.glob("*.parquet"))
    source = download() if "--yeni" in sys.argv or not saved else saved[-1]
    version = (BUILD / "current").read_text().strip()
    db = sqlite3.connect(f"file:{(BUILD / version / 'otobus.sqlite').as_posix()}?mode=ro", uri=True)
    rows = collect(pq.read_table(source, columns=COLUMNS).to_pylist(), db)
    data = pack(rows)
    OUT.mkdir(parents=True, exist_ok=True)
    name = f"{hashlib.sha256(data).hexdigest()[:10]}.dat"
    for old in OUT.glob("*.dat"):
        old.unlink()
    (OUT / name).write_bytes(data)
    LINK.write_text(json.dumps({"file": name}) + "\n")
    print(f"{len(rows)} işletme, {len(data) / 1e6:.1f} MB, kaynak {source.name}")


if __name__ == "__main__":
    main()
