"""Ham veriyi indirir: İETT GTFS (İBB Açık Veri), OpenStreetMap otobüs rotaları ve yer adları.

Her kaynak, portaldaki son değişiklik tarihine göre kendi klasörüne iner:
    data/raw/<kaynak>/<tarih>/<dosya>
Aynı tarih zaten inmişse tekrar indirilmez; `--check` hiç indirmeden sadece bakar.
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"

CKAN = "https://data.ibb.gov.tr/api/3/action"
OVERPASS = "https://overpass-api.de/api/interpreter"
USER_AGENT = "transit-data-fetcher/1.0"

# stop_times CSV'si Excel satır sınırında (1.048.576) kesildiği için ZIP kullanılıyor.
IETT_RESOURCES = {
    "calendar": "6c9623b1-3858-4b37-b936-8ffa78de2a69",
    "routes": "46dbe388-c8c2-45c4-ac72-c06953de56a2",
    "stops": "2299bc82-983b-4bdf-8520-5cef8c555e29",
    "trips": "7ff49bdd-b0d2-4a6e-9392-b598f77f5070",
    "stop_times": "80401c1c-c240-4a32-8f40-ef697100a681",
}

OSM_BBOX = "40.80,27.95,41.60,29.95"
OSM_MAX_AGE_DAYS = 7
OSM_QUERY = f"""[out:json][timeout:120];
relation["type"="route"]["route"="bus"]({OSM_BBOX})->.r;
.r out body;
way(r.r);
out geom;"""

# Her ilçenin ardından o ilçedeki mahalle ve semtler gelir; ilçe-mahalle bağı bu sıradan okunur.
OSM_PLACES_QUERY = """[out:json][timeout:120];
area["name"="İstanbul"]["admin_level"="4"]->.city;
rel(area.city)["boundary"="administrative"]["admin_level"="6"]->.districts;
foreach.districts->.d(
  .d out tags center;
  .d map_to_area->.inside;
  rel(area.inside)["boundary"="administrative"]["admin_level"="8"];
  out tags center;
  node(area.inside)["place"~"^(town|suburb|quarter|neighbourhood|village)$"]["name"];
  out;
);"""


def _open(url: str, data: bytes | None = None, timeout: int = 60):
    req = urllib.request.Request(
        url, data=data, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"}
    )
    return urllib.request.urlopen(req, timeout=timeout)


def _read(resp) -> bytes:
    body = resp.read()
    return gzip.decompress(body) if resp.headers.get("Content-Encoding") == "gzip" else body


def resource_meta(resource_id: str) -> dict:
    with _open(f"{CKAN}/resource_show?id={resource_id}") as resp:
        result = json.loads(_read(resp))["result"]
    modified = result.get("last_modified") or result.get("created") or "unknown"
    return {"url": result["url"], "modified": modified[:19].replace(":", "")}


def _download(url: str, dest: Path) -> int:
    """Yarım kalan indirme geçerli sanılmasın diye önce .part dosyasına yazar."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    with _open(url, timeout=120) as resp, part.open("wb") as out:
        if resp.headers.get("Content-Encoding") == "gzip":
            out.write(_read(resp))
        else:
            shutil.copyfileobj(resp, out, 1 << 20)
    part.replace(dest)
    return dest.stat().st_size


def fetch_iett(name: str, check_only: bool) -> dict:
    meta = resource_meta(IETT_RESOURCES[name])
    ext = ".zip" if meta["url"].lower().endswith(".zip") else ".csv"
    dest = RAW / f"iett-{name}" / meta["modified"] / f"{name}{ext}"
    is_new = not dest.exists()
    if is_new and not check_only:
        _download(meta["url"], dest)
    return {"source": f"iett-{name}", "version": meta["modified"], "new": is_new, "path": str(dest)}


def fetch_osm(source: str, query: str, check_only: bool) -> dict:
    folder = RAW / source
    versions = sorted(folder.glob("*/data.json")) if folder.exists() else []
    today = dt.date.today()
    if versions:
        age = (today - dt.date.fromisoformat(versions[-1].parent.name)).days
        if age < OSM_MAX_AGE_DAYS:
            return {
                "source": source,
                "version": versions[-1].parent.name,
                "new": False,
                "path": str(versions[-1]),
            }
    dest = folder / today.isoformat() / "data.json"
    if not check_only:
        body = urllib.parse.urlencode({"data": query}).encode()
        for attempt in range(3):
            try:
                with _open(OVERPASS, data=body, timeout=150) as resp:
                    payload = _read(resp)
                break
            except urllib.error.HTTPError as err:
                if err.code not in (429, 502, 503, 504) or attempt == 2:
                    raise
                time.sleep(8 * (attempt + 1))
        parsed = json.loads(payload)
        if parsed.get("remark") or not parsed.get("elements"):
            raise RuntimeError(f"OSM cevabı eksik: {parsed.get('remark')}")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(payload)
    return {
        "source": source,
        "version": today.isoformat(),
        "new": True,
        "path": str(dest),
    }


def fetch_all(check_only: bool = False) -> list[dict]:
    with ThreadPoolExecutor(6) as pool:
        jobs = [pool.submit(fetch_iett, name, check_only) for name in IETT_RESOURCES]
        jobs.append(pool.submit(fetch_osm, "osm-bus-routes", OSM_QUERY, check_only))
        jobs.append(pool.submit(fetch_osm, "osm-places", OSM_PLACES_QUERY, check_only))
        return [job.result() for job in jobs]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="indirmeden sadece kontrol et")
    args = parser.parse_args()
    for item in fetch_all(args.check):
        path = Path(item["path"])
        size = f"{path.stat().st_size / 1e6:.1f} MB" if path.exists() else "-"
        state = "YENİ" if item["new"] else "aynı"
        print(f"{state:5} {item['source']:16} {item['version']:18} {size}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
