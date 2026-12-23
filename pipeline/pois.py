"""OpenStreetMap'teki mekânları (AVM, hastane, okul, kafe, dükkân...) aranabilir hâle getirir."""

from __future__ import annotations

import json
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from clean import Stop
from places import NO_SERVICE_BEYOND, Place
from roads import to_xy

# Aynı mekân hem nokta hem bina olarak çizilmiş olabilir; bu kadar yakındaki adaş tek sayılır.
TWIN_WITHIN = 180.0
# İstanbul dışında kalan ama sınırdaki duraklarımızın yakınına düşen ilçeler
NEIGHBOURS = ("Gebze", "Çayırova", "Darıca", "Dilovası", "Kandıra", "Çerkezköy", "Kapaklı", "Çorlu", "Marmaraereğlisi", "Saray")

# Etiket -> (Türkçe tür, önem). Önem, aynı derecede eşleşen adlardan hangisinin önce geleceğidir:
# "Acıbadem" yazan önce hastaneyi, "Cevahir" yazan önce AVM'yi arıyordur.
KINDS: dict[str, dict[str, tuple[str, int]]] = {
    "aeroway": {"aerodrome": ("havalimanı", 10)},
    "amenity": {
        "hospital": ("hastane", 8), "university": ("üniversite", 8), "bus_station": ("otogar", 7),
        "courthouse": ("adliye", 6), "conference_centre": ("kongre merkezi", 6),
        "events_venue": ("etkinlik yeri", 4), "exhibition_centre": ("fuar merkezi", 6),
        "college": ("yüksekokul", 4), "theatre": ("tiyatro", 5), "cinema": ("sinema", 5),
        "townhall": ("belediye", 5), "arts_centre": ("kültür merkezi", 5),
        "community_centre": ("kültür merkezi", 3), "library": ("kütüphane", 4),
        "clinic": ("poliklinik", 4), "doctors": ("muayenehane", 2), "dentist": ("diş kliniği", 2),
        "school": ("okul", 4), "kindergarten": ("anaokulu", 1), "marketplace": ("çarşı, pazar", 5),
        "police": ("karakol", 3), "post_office": ("postane", 2), "pharmacy": ("eczane", 1),
        "bank": ("banka", 1), "fuel": ("benzinlik", 1), "restaurant": ("restoran", 2),
        "cafe": ("kafe", 2), "fast_food": ("büfe", 1), "bar": ("bar", 2), "pub": ("bar", 2),
        "nightclub": ("gece kulübü", 2), "ice_cream": ("dondurmacı", 1),
        "ferry_terminal": ("iskele", 0), "driving_school": ("sürücü kursu", 0),
        "social_facility": ("sosyal tesis", 2), "government": ("resmî kurum", 4),
        "public_building": ("resmî kurum", 4), "fire_station": ("itfaiye", 1),
        "veterinary": ("veteriner", 1), "taxi": ("taksi durağı", 0), "public_bath": ("hamam", 3),
        "social_centre": ("kültür merkezi", 2), "music_school": ("kurs", 1), "dancing_school": ("kurs", 1),
        "grave_yard": ("mezarlık", 2), "prison": ("cezaevi", 3), "parking": ("otopark", 0),
        "car_rental": ("oto kiralama", 0), "animal_shelter": ("hayvan barınağı", 2), "language_school": ("kurs", 1), "prep_school": ("kurs", 1),
    },
    "tourism": {
        "museum": ("müze", 7), "attraction": ("gezi noktası", 5), "gallery": ("galeri", 4),
        "viewpoint": ("seyir yeri", 4), "theme_park": ("eğlence parkı", 6), "zoo": ("hayvanat bahçesi", 6),
        "aquarium": ("akvaryum", 6), "hotel": ("otel", 3), "hostel": ("otel", 2), "guest_house": ("otel", 1),
        "apartment": ("otel", 1), "motel": ("otel", 2), "chalet": ("otel", 1), "camp_site": ("kamp yeri", 2),
    },
    "leisure": {
        "stadium": ("stadyum", 8), "park": ("park", 4), "nature_reserve": ("doğa parkı", 5),
        "garden": ("bahçe", 2), "marina": ("marina", 5), "sports_centre": ("spor tesisi", 4),
        "fitness_centre": ("spor salonu", 1), "ice_rink": ("buz pisti", 4), "water_park": ("su parkı", 5),
        "beach_resort": ("plaj", 4), "golf_course": ("golf sahası", 3), "bowling_alley": ("bovling", 3),
        "sports_hall": ("spor tesisi", 3), "swimming_pool": ("havuz", 1), "turkish_bath": ("hamam", 3),
        "pitch": ("spor sahası", 1), "playground": ("çocuk parkı", 0),
    },
    "shop": {
        "mall": ("AVM", 9), "department_store": ("mağaza", 3), "supermarket": ("market", 1),
        "convenience": ("bakkal", 0), "bakery": ("fırın", 1), "pastry": ("pastane", 1),
        "confectionery": ("tatlıcı", 1), "butcher": ("kasap", 0), "greengrocer": ("manav", 0),
        "books": ("kitapçı", 2), "clothes": ("giyim", 1), "shoes": ("ayakkabı", 0),
        "furniture": ("mobilya", 2), "doityourself": ("yapı market", 2), "electronics": ("elektronik", 1),
        "hairdresser": ("kuaför", 0), "beauty": ("güzellik salonu", 0), "optician": ("gözlükçü", 0),
        "car": ("oto galeri", 1), "car_repair": ("oto servis", 0), "jewelry": ("kuyumcu", 0),
        "coffee": ("kafe", 1),
    },
    "historic": {"*": ("tarihî yer", 4)},
    "office": {
        "government": ("resmî kurum", 5), "diplomatic": ("konsolosluk", 6),
        "educational_institution": ("kurs", 1), "*": ("iş yeri", 1),
    },
    "building": {
        "hospital": ("hastane", 6), "university": ("üniversite", 5), "school": ("okul", 3),
        "mosque": ("cami", 3), "hotel": ("otel", 2), "office": ("iş merkezi", 3),
        "commercial": ("iş merkezi", 3), "retail": ("iş merkezi", 3), "public": ("resmî kurum", 3),
        "civic": ("resmî kurum", 3), "government": ("resmî kurum", 4),
    },
    "landuse": {
        "cemetery": ("mezarlık", 3), "industrial": ("sanayi sitesi", 4), "retail": ("çarşı, pazar", 3),
        "commercial": ("iş merkezi", 3), "residential": ("site", 2),
    },
}  # fmt: skip
SHOP = ("dükkân", 0)
TEMPLES = {"muslim": ("cami", 3), "christian": ("kilise", 4), "jewish": ("sinagog", 4)}
TEMPLE = ("ibadet yeri", 2)

# Fetch bu etiketleri saklar; gerisi atılır.
KEEP = (
    *KINDS, "name", "name:tr", "name:en", "alt_name", "short_name", "old_name", "official_name", "brand", "religion", "wikidata",
    "addr:district", "disused", "abandoned",
)  # fmt: skip


OTHER_NAMES = ("name", "name:en", "alt_name", "short_name", "old_name", "official_name", "brand")
# Haritada geçmeyen ama hâlâ söylenen adlar
ALIASES = {
    "tupras stadyumu": "vodafone park vodafone arena inonu stadi besiktas stadi",
    "istanbul adalet sarayi savci mehmet selim kiraz yerleskesi": "caglayan adliyesi",
}
# Kampüsü park, AVM'yi iş merkezi diye çizenler var; adı daha doğrusunu söylüyor.
HINTS = (("universitesi", ("üniversite", 8)), ("alisveris merkezi", ("AVM", 9)), ("avm", ("AVM", 9)))
VAGUE = {"park", "site", "iş merkezi", "iş yeri", "dükkân", "resmî kurum"}


@dataclass
class Poi:
    id: str
    name: str
    kind: str
    area: str
    lat: float
    lon: float
    weight: int
    alt: str = ""
    """Haritadaki öteki adları, sadeleşmiş; adında, türünde ve semtinde geçen sözcükler çıkarılmış."""


def fold(text: str) -> str:
    """"Şişli" ile "sisli" aynı aramadır. Arayüzdeki `engine/text.ts` ile aynı kural."""
    text = text.replace("I", "ı").replace("İ", "i").lower().replace("ı", "i")
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).lower()
    text = text.replace("'", "").replace("’", "")
    return " ".join("".join(c if c.isalnum() else " " for c in text).split())


def kind_of(tags: dict) -> tuple[str, int] | None:
    if tags.get("amenity") == "place_of_worship":
        return TEMPLES.get(tags.get("religion"), TEMPLE)
    for key, values in KINDS.items():
        value = tags.get(key)
        if not value:
            continue
        if value in values:
            return values[value]
        if key == "shop" and value not in ("vacant", "no"):
            return SHOP
        if "*" in values:
            return values["*"]
    return None


def all_kinds() -> set[str]:
    return {kind for values in KINDS.values() for kind, _ in values.values()} | {
        SHOP[0], TEMPLE[0], *(kind for kind, _ in TEMPLES.values())
    }  # fmt: skip


def load_pois(path: Path, stops: dict[int, Stop], places: list[Place]) -> list[Poi]:
    found = []
    for e in json.loads(path.read_text())["elements"]:
        tags = e["tags"]
        name = (tags.get("name:tr") or tags["name"]).split(";")[0]
        name = " ".join(name.split())
        kind = kind_of(tags)
        if kind and kind[0] in VAGUE:
            folded = fold(name)
            kind = next((k for ending, k in HINTS if folded.endswith(ending)), kind)
        if not kind or len(name) < 2 or "disused" in tags or "abandoned" in tags:
            continue
        # Harita üstünde büyük çizilen veya ansiklopedide yeri olan mekân daha çok aranır.
        weight = kind[1] + (3 if "wikidata" in tags else 0) + (1 if e["type"] != "node" else 0)
        found.append((name, kind[0], weight, e, tags))
    if not found:
        return []

    at = np.array([to_xy(e["lat"], e["lon"]) for *_, e, _ in found])
    grid = np.array([to_xy(s.lat, s.lon) for s in stops.values() if s.lat is not None])
    served = nearest(at, grid, 1)[1][:, 0] <= NO_SERVICE_BEYOND
    areas = neighbourhoods(at, [tags.get("addr:district", "") for *_, tags in found], places)

    kept: dict[str, list[tuple[float, float]]] = defaultdict(list)
    out = []
    # Önemli kayıt önce gelsin ki ikizi elenirken tarifi zengin olan kalsın.
    for i in sorted(range(len(found)), key=lambda i: -found[i][2]):
        name, kind, weight, e, tags = found[i]
        if not served[i]:
            continue
        key = fold(name)
        x, y = at[i]
        # Yalnızca Kiril veya Arap harfli adlar burada yazılarak aranamaz.
        if not any("a" <= c <= "z" or c.isdigit() for c in key) or any(np.hypot(x - a, y - b) < TWIN_WITHIN for a, b in kept[key]):
            continue
        kept[key].append((x, y))
        others = " ".join(tags.get(k, "") for k in OTHER_NAMES)
        known = set(fold(f"{name} {kind} {areas[i]}").split())
        words = dict.fromkeys(fold(f"{others} {ALIASES.get(key, '')}").split())
        alt = " ".join(w for w in words if w not in known)
        out.append(
            Poi(f"{e['type'][0]}{e['id']}", name, kind, areas[i],
                round(e["lat"], 6), round(e["lon"], 6), weight, alt)
        )  # fmt: skip
    return out


def neighbourhoods(at: np.ndarray, tagged: list[str], places: list[Place]) -> list[str]:
    """Her mekânın "Caferağa, Kadıköy" gibi semti.

    İlçesi haritada yazılı olanlar çoğunluktadır; yazılı olmayan, çevresindeki beş mekânın ilçesini
    alır. Yalnızca en yakın mahalle merkezine bakmak ilçe sınırlarında yanılıyordu.
    """
    districts = {fold(p.name): p.name for p in places if p.kind == "ilçe"}
    districts |= {"eyup": "Eyüpsultan"} | {fold(n): n for n in NEIGHBOURS}
    # Alana mahalle adı yazılmış kayıtlar da var ("Levent"); onlar yazılmamış sayılır.
    known = [districts.get(fold(t), "") for t in tagged]
    sure = [i for i, d in enumerate(known) if d]
    areas = [p for p in places if p.kind != "ilçe"]
    where = np.array([to_xy(p.lat, p.lon) for p in areas])
    if sure:
        index, away = nearest(at, at[sure], 5)
        for i, name in enumerate(known):
            votes = Counter(known[sure[j]] for j, d in zip(index[i], away[i]) if d < 1500)
            if not name and votes:
                known[i] = votes.most_common(1)[0][0]
    close = nearest(at, where, 12)[0]
    out = []
    for i, name in enumerate(known):
        if name in NEIGHBOURS:
            out.append(name)
            continue
        mine = [areas[j] for j in close[i] if not name or areas[j].district == name]
        out.append(f"{mine[0].name}, {mine[0].district}" if mine else name)
    return out


def nearest(points: np.ndarray, targets: np.ndarray, k: int) -> tuple[np.ndarray, np.ndarray]:
    """Her noktaya en yakın k hedefin sırası ve uzaklığı (metre).

    Şehir karelere bölünür, her karede yalnızca çevredeki hedeflere bakılır; orada yeterince
    hedef yoksa hepsine.
    """
    size, margin = 2500.0, 2600.0
    index = np.zeros((len(points), k), dtype=int)
    away = np.full((len(points), k), np.inf)
    tiles = defaultdict(list)
    for i, (x, y) in enumerate(points // size):
        tiles[x, y].append(i)
    for (x, y), rows in tiles.items():
        low = np.array([x, y]) * size - margin
        pool = np.flatnonzero(((targets >= low) & (targets <= low + size + 2 * margin)).all(1))
        if len(pool) < k:
            pool = np.arange(len(targets))
        for part in range(0, len(rows), 1000):
            mine = rows[part : part + 1000]
            dx, dy = (np.subtract.outer(points[mine, c], targets[pool, c]) for c in (0, 1))
            d = np.sqrt(dx * dx + dy * dy)
            n = min(k, len(pool))
            first = np.argpartition(d, n - 1, 1)[:, :n]
            first = np.take_along_axis(first, np.argsort(np.take_along_axis(d, first, 1), 1), 1)
            index[mine, :n] = pool[first]
            away[mine, :n] = np.take_along_axis(d, first, 1)
    return index, away
