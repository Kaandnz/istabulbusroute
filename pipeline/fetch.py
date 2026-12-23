"""Ham veriyi indirir: İBB Açık Veri'deki tarifeler ve hat çizgileri, OpenStreetMap yolları
ve yer adları.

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
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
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

# Vapur, metro, Marmaray, minibüs ve dolmuş. Takvimi 2024'te bitiyor ama başka tarife yok.
TRANSIT_RESOURCES = {
    "agency": "42ae499d-ae9c-4906-ac5c-96e0c155e00b",
    "calendar": "c84ca913-29ac-4f15-87cd-076aef3dccd6",
    "frequencies": "a4c86ce6-64da-41e2-9584-5d83b5fb895c",
    "routes": "36b554c7-cae0-4b7e-978f-fc6a43664e88",
    "shapes": "83317085-aa56-41b0-9447-ea579567f2cb",
    "stop_times": "ac646b83-3b6f-4ca2-afb4-9071ab44d9af",
    "stops": "d1f7c258-bbc1-406f-9ab2-7a7c1797c673",
    "trips": "dcee1700-e59f-4a5f-8009-f602045a4507",
}

# Tek GeoJSON dosyası olan veri setleri: kaynak adı -> portaldaki adı
GEOJSON_PACKAGES = {
    "minibus-lines": "minibus-hatlari-verisi",
    "minibus-stops": "minibus-duraklari-verisi",
    "dolmus-lines": "taksi-dolmus-hatlari-verisi",
    "dolmus-stops": "taksi-dolmus-duraklari-verisi",
    "ferry-lines": "deniz-ulasim-hatlari-vektor-verisi",
    "ferry-stops": "deniz-ulasim-istasyonlari-vektor-verisi",
    "rail-lines": "rayli-ulasim-hatlari-vektor-verisi",
    "rail-stops": "rayli-sistem-istasyon-noktalari-verisi",
}

METRO_API = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2"
METRO_HOURS = range(4, 25)
METRO_MAX_AGE_DAYS = 14  # hat ve duyurular her gün, saatlerin tamamı iki haftada bir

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

# Adı olan her mekân: AVM, hastane, okul, kafe, dükkân, park, iş merkezi, site...
OSM_POIS_QUERY = f"""[out:json][timeout:170][bbox:{OSM_BBOX}];
(
  nwr["name"]["amenity"];
  nwr["name"]["shop"];
  nwr["name"]["tourism"];
  nwr["name"]["leisure"];
  nwr["name"]["office"];
  nwr["name"]["historic"];
  nwr["name"]["aeroway"="aerodrome"];
  nwr["name"]["landuse"~"^(residential|commercial|retail|industrial|cemetery)$"];
  nwr["name"]["building"~"^(office|commercial|retail|public|government|civic|hospital|school|university|mosque|hotel)$"];
);
out tags center qt;"""
# Overpass aynı anda gelen sorguları geri çevirir; sırayla sorulur.
OSM_TURN = threading.Lock()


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


def geojson_resource(package: str) -> str:
    with _open(f"{CKAN}/package_show?id={package}") as resp:
        resources = json.loads(_read(resp))["result"]["resources"]
    return next(r["id"] for r in resources if r["format"].lower() == "geojson")


def fetch_resource(source: str, name: str, resource_id: str, check_only: bool) -> dict:
    meta = resource_meta(resource_id)
    ext = Path(urllib.parse.urlparse(meta["url"]).path).suffix.lower() or ".csv"
    dest = RAW / source / meta["modified"] / f"{name}{ext}"
    is_new = not dest.exists()
    if is_new and not check_only:
        _download(meta["url"], dest)
    return {"source": source, "version": meta["modified"], "new": is_new, "path": str(dest)}


def slim_pois(data: dict) -> dict:
    """Yalnızca aramada işe yarayan etiketler saklanır; dosya beşte birine iner."""
    from pois import KEEP, kind_of  # noqa: PLC0415

    kept = []
    for e in data["elements"]:
        at = e if e["type"] == "node" else e.get("center")
        if at and kind_of(e["tags"]):
            tags = {k: v for k, v in e["tags"].items() if k in KEEP}
            kept.append({"type": e["type"], "id": e["id"], "lat": at["lat"], "lon": at["lon"], "tags": tags})
    return {"elements": kept}


def fetch_pois(check_only: bool) -> dict:
    """Mekânlar aramayı zenginleştirir ama şart değildir: sunucu cevap vermezse eskisi kullanılır."""
    source = "osm-pois"
    try:
        return fetch_osm(source, OSM_POIS_QUERY, check_only, slim_pois)
    except (OSError, RuntimeError, ValueError) as err:
        versions = sorted((RAW / source).glob("*/data.json"))
        print(f"Mekânlar indirilemedi ({err}); {'eskisi kullanılıyor' if versions else 'bu sürümde olmayacak'}.")
        last = versions[-1] if versions else RAW / source / "yok" / "data.json"
        return {"source": source, "version": last.parent.name, "new": False, "path": str(last)}


def fetch_osm(source: str, query: str, check_only: bool, slim=None) -> dict:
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
        for attempt in range(5):
            try:
                with OSM_TURN, _open(OVERPASS, data=body, timeout=180) as resp:
                    payload = _read(resp)
                break
            except urllib.error.HTTPError as err:
                if err.code not in (429, 502, 503, 504) or attempt == 4:
                    raise
                time.sleep(8 * (attempt + 1))
        parsed = json.loads(payload)
        if parsed.get("remark") or not parsed.get("elements"):
            raise RuntimeError(f"OSM cevabı eksik: {parsed.get('remark')}")
        if slim:
            payload = json.dumps(slim(parsed), ensure_ascii=False, separators=(",", ":")).encode()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(payload)
    return {
        "source": source,
        "version": today.isoformat(),
        "new": True,
        "path": str(dest),
    }


def _metro(path: str, body: dict | None = None) -> list:
    """Servis bir saatlik pencere döndürür; ara sıra boş cevap verdiği için yeniden dener."""
    for attempt in range(4):
        try:
            req = urllib.request.Request(
                f"{METRO_API}/{path}",
                data=json.dumps(body).encode() if body else None,
                headers={"User-Agent": USER_AGENT, "Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read()).get("Data") or []
        except (OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(1.5 * (attempt + 1))
    return []


def _next_day(weekday: int) -> dt.date:
    """Tarifesi sorulacak yakın gün. 1 Ocak gibi sabit tatiller hafta içini yansıtmaz."""
    day = dt.date.today() + dt.timedelta(1)
    while day.weekday() != weekday or (day.month, day.day) in {(1, 1), (4, 23), (5, 1), (5, 19)}:
        day += dt.timedelta(1)
    return day


def fetch_metro(check_only: bool) -> dict:
    """Metro İstanbul: hatlar, istasyonlar, duyurular ve ilk istasyondan kalkış saatleri."""
    source = "metro-istanbul"
    folder = RAW / source
    versions = sorted(folder.glob("*/data.json")) if folder.exists() else []
    known = {"source": source, "new": False}
    if versions:
        known |= {"version": versions[-1].parent.name, "path": str(versions[-1])}
    try:
        lines = [
            {k: x[k] for k in ("Id", "Name", "Color")} for x in _metro("GetLines") if x["IsActive"]
        ]
        with ThreadPoolExecutor(4) as pool:
            directions = dict(
                zip(
                    (str(x["Id"]) for x in lines),
                    pool.map(lambda x: _metro(f"GetDirectionById/{x['Id']}"), lines),
                )
            )
        notices = [
            {k: n[k] for k in ("LineId", "LineName", "Description", "UpdateDate")}
            for n in _metro("GetServiceStatuses")
            if n["IsActive"]
        ]
        # Her duyuruda bütün saatleri yeniden sorma; yalnızca kapanan veya açılan hat önemli.
        closed = sorted(n["LineId"] for n in notices if "işletmeye kapalı" in n["Description"])
        shape = json.dumps([lines, directions, closed], sort_keys=True)
        if versions:
            old = json.loads(versions[-1].read_text())
            age = (dt.date.today() - dt.date.fromisoformat(old["fetched"])).days
            if old["fingerprint"] == shape and age < METRO_MAX_AGE_DAYS:
                return known
        version = dt.datetime.now().strftime("%Y-%m-%dT%H%M%S")
        dest = folder / version / "data.json"
        if check_only:
            return {"source": source, "version": version, "new": True, "path": str(dest)}
        stations = _metro("GetStations")
        dates = {"0": _next_day(2), "6": _next_day(5), "7": _next_day(6)}
        first_of = {}
        # Kalkış durağının numarası gerekiyor; ada göre eşleştirme rail.py'dekiyle aynı.
        from rail import _sequence  # noqa: PLC0415

        jobs = []
        for line in lines:
            mine = sorted((s for s in stations if s["LineId"] == line["Id"]), key=lambda s: s["Order"])
            code = line["Name"].replace("\u200b", "").strip()
            for d in directions[str(line["Id"])]:
                start, end = (x.strip() for x in d["DirectionName"].split("->"))
                first_of[d["DirectionId"]] = _sequence(code, mine, start, end)[0]["Id"]
                jobs += [(d["DirectionId"], day, h) for day in dates for h in METRO_HOURS]

        def ask(job):
            direction, day, hour = job
            when = f"{dates[day] + dt.timedelta(hour // 24)}T{hour % 24:02d}:00:00"
            body = {
                "BoardingStationId": first_of[direction],
                "DirectionId": direction,
                "DateTime": when,
            }
            found = _metro("GetTimeTable", body)
            return found[0]["TimeInfos"]["Times"] if found and found[0].get("TimeInfos") else []

        timetables: dict[str, dict[str, list[str]]] = {}
        with ThreadPoolExecutor(5) as pool:
            for (direction, day, _), times in zip(jobs, pool.map(ask, jobs)):
                timetables.setdefault(str(direction), {}).setdefault(day, []).extend(times)
        data = {
            "fetched": dt.date.today().isoformat(),
            "fingerprint": shape,
            "lines": lines,
            "stations": stations,
            "directions": directions,
            "notices": notices,
            "timetables": timetables,
        }
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(data, ensure_ascii=False))
        return {"source": source, "version": version, "new": True, "path": str(dest)}
    except OSError as err:
        # Servis kapalıysa eldeki son tarife kullanılır; hiç yoksa kurulum yapılamaz.
        if not versions:
            raise
        print(f"Metro İstanbul servisine ulaşılamadı ({err}); eldeki tarife kullanılıyor.")
        return known


# Trafik hızı ve biniş sayısı için dolu olduğu görülen birer hafta içi, cumartesi ve pazar.
# Aylık dosyalar yüzlerce MB; yalnızca bu günlerin satırları sorulup özetlenir.
TRAFFIC_RESOURCE = "57cb067b-1a0b-460b-8342-7884bd4537e8"
TRAFFIC_DAYS = {"0": "2025-01-15", "6": "2025-01-18", "7": "2025-01-19"}
RIDERSHIP_RESOURCE = "4546fb79-e598-4dc7-888b-626361110e37"
RIDERSHIP_DAYS = {"0": "2024-09-04", "6": "2024-09-07", "7": "2024-09-08"}
PAGE = 32000


def _rows(resource: str, filters: dict, fields: str, offset: int = 0) -> dict:
    query = urllib.parse.urlencode(
        {
            "resource_id": resource,
            "filters": json.dumps(filters),
            "fields": fields,
            "sort": "_id",
            "limit": PAGE,
            "offset": offset,
        }
    )
    for attempt in range(4):
        try:
            with _open(f"{CKAN}/datastore_search?{query}", timeout=90) as resp:
                return json.loads(_read(resp))["result"]
        except (OSError, ValueError):
            if attempt == 3:
                raise
            time.sleep(3 * (attempt + 1))
    raise AssertionError


def _once(source: str, version: str, check_only: bool, make) -> dict:
    """Geçmiş bir güne ait, değişmeyecek özet: bir kez çekilir."""
    dest = RAW / source / version / "data.json"
    is_new = not dest.exists()
    if is_new and not check_only:
        data = make()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    return {"source": source, "version": version, "new": is_new, "path": str(dest)}


def fetch_traffic(check_only: bool) -> dict:
    """Yaklaşık 1 km'lik hücrelerde saatlik ortalama hız: {gün: {geohash: [24 hız]}}."""

    def make() -> dict:
        jobs = [(day, hour) for day in TRAFFIC_DAYS for hour in range(24)]
        out: dict[str, dict[str, list]] = {day: {} for day in TRAFFIC_DAYS}

        def ask(job):
            day, hour = job
            when = f"{TRAFFIC_DAYS[day]} {hour:02d}:00:00"
            return _rows(TRAFFIC_RESOURCE, {"DATE_TIME": when}, "GEOHASH,AVERAGE_SPEED")["records"]

        with ThreadPoolExecutor(4) as pool:
            for (day, hour), rows in zip(jobs, pool.map(ask, jobs)):
                for r in rows:
                    cell = out[day].setdefault(r["GEOHASH"], [None] * 24)
                    cell[hour] = int(float(r["AVERAGE_SPEED"]))
        return out

    return _once("traffic", "2025-01", check_only, make)


def fetch_ridership(check_only: bool) -> dict:
    """Hat başına saatlik biniş: {gün: {tür: {hat: [24 biniş]}}}."""

    def make() -> dict:
        fields = "road_type,line_name,transition_hour,number_of_passage"
        out: dict[str, dict] = {day: {} for day in RIDERSHIP_DAYS}

        def add(day: str, rows: list[dict]) -> None:
            for r in rows:
                kind = out[day].setdefault(r["road_type"] or "", {})
                hours = kind.setdefault((r["line_name"] or "").strip(), [0] * 24)
                hours[int(r["transition_hour"])] += int(r["number_of_passage"])

        for day, date in RIDERSHIP_DAYS.items():
            filters = {"transition_date": date}
            first = _rows(RIDERSHIP_RESOURCE, filters, fields)
            add(day, first["records"])
            with ThreadPoolExecutor(4) as pool:
                pages = range(PAGE, first["total"], PAGE)
                for page in pool.map(
                    lambda at: _rows(RIDERSHIP_RESOURCE, filters, fields, at)["records"], pages
                ):
                    add(day, page)
        return out

    return _once("ridership", "2024-09", check_only, make)


def fetch_all(check_only: bool = False) -> list[dict]:
    with ThreadPoolExecutor(6) as pool:
        jobs = [
            pool.submit(fetch_resource, f"{prefix}-{name}", name, rid, check_only)
            for prefix, resources in (("iett", IETT_RESOURCES), ("transit", TRANSIT_RESOURCES))
            for name, rid in resources.items()
        ]
        jobs += [
            pool.submit(lambda s, p: fetch_resource(s, s, geojson_resource(p), check_only), s, p)
            for s, p in GEOJSON_PACKAGES.items()
        ]
        jobs.append(pool.submit(fetch_osm, "osm-bus-routes", OSM_QUERY, check_only))
        jobs.append(pool.submit(fetch_osm, "osm-places", OSM_PLACES_QUERY, check_only))
        others = (fetch_pois, fetch_metro, fetch_traffic, fetch_ridership)
        jobs += [pool.submit(f, check_only) for f in others]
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
