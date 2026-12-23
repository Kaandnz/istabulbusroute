"""Mekân araması: yazılan her sözcük adın, türün veya semtin başıyla eşleşir."""

from __future__ import annotations

import math
import sqlite3
import unicodedata

MIN_LENGTH = 3
# "cami" gibi binlerce sonucu olan aramada bakılacak en çok kayıt.
MAX_MATCHES = 6000
# Zincir mağazanın bütün şubeleri listeyi doldurmasın; yakındakiler yeter.
SAME_NAME = 3
# "Burger King Taksim": semtin merkezinden bu kadar uzağa bakılır, km.
NEARBY_KM = 2.5

Point = tuple[float, float]


def fold(text: str) -> str:
    """"Şişli" ile "sisli" aynı aramadır. Kesme işareti atılır, öteki noktalama boşluk sayılır."""
    text = text.replace("I", "ı").replace("İ", "i").lower().replace("ı", "i")
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    text = text.replace("'", "").replace("’", "")
    return " ".join("".join(c if c.isalnum() else " " for c in text).split())


def _closeness(name: str, query: str) -> int:
    """Ad, yazılana ne kadar benziyor. "İstinyePark" ile "istinye park" aynıdır."""
    joined, tight = name.replace(" ", ""), query.replace(" ", "")
    if joined == tight:
        return 34
    if name.startswith(query) or joined.startswith(tight):
        # "koç üni" önce "Koç Üniversitesi", sonra "Koç Üniversitesi Hastanesi"
        return 31 if name.count(" ") == query.count(" ") else 28
    if f" {query}" in name:
        return 25
    padded = f" {name}"
    return 20 if all(f" {w}" in padded for w in query.split()) else 8


def _without_kind(words: list[str], kind: str) -> str:
    """ "cevahir avm" → AVM türündeki kayıt için "cevahir"."""
    kinds = kind.split()
    return " ".join(w for w in words if not any(k.startswith(w) or w.startswith(k) for k in kinds))


def _away(at: Point, near: Point) -> float:
    return math.hypot((at[0] - near[0]) * 111, (at[1] - near[1]) * 84)


def _find(db: sqlite3.Connection, query: str, near: Point | None) -> list[tuple[str, list]]:
    """Eşleşenler, iyiden kötüye: (sadeleşmiş ad, gösterilecek kayıt)."""
    words = query.split()
    match = " ".join(f'"{w}"*' for w in words)
    if len(words) > 1:
        match = f'({match}) OR "{"".join(words)}"*'
    rows = db.execute(
        "SELECT p.id, p.name, p.kind, p.area, p.lat, p.lon, p.weight, p.folded, p.folded_kind"
        " FROM pois_text t JOIN pois p ON p.rowid = t.rowid WHERE pois_text MATCH ? LIMIT ?",
        (match, MAX_MATCHES),
    )
    ranked = []
    for *shown, weight, folded, kind in rows:
        far = _away((shown[4], shown[5]), near) if near else 0.0
        rest = _without_kind(words, kind)
        if near and not rest:
            # Yalnızca tür yazılmış ("eczane"): adı değil yakınlığı önemli.
            rank = 38 + weight * 0.2 - min(30, 9 * math.log2(1 + far))
        else:
            rank = _closeness(folded, query)
            if rest and rest != query:
                rank = max(rank, _closeness(folded, rest) - 1)
            # Marketin yakını, üniversitenin kendisi aranır: yer büyüdükçe uzaklık önemsizleşir.
            rank += weight - min(14, 2.2 * math.log2(1 + far)) * max(0.4, 1 - weight / 20)
        ranked.append((-rank, folded, shown))
    ranked.sort(key=lambda x: x[:2])
    return [(folded, shown) for _, folded, shown in ranked]


def search(
    db: sqlite3.Connection,
    text: str,
    near: Point | None,
    limit: int,
    places: dict[str, Point] | None = None,
) -> list[list]:
    query = fold(text)
    if len(query) < MIN_LENGTH:
        return []
    out: list[list] = []
    seen: dict[str, int] = {}
    ids = set()

    def add(found: list[tuple[str, list]]) -> None:
        for folded, shown in found:
            if len(out) == limit:
                return
            if shown[0] in ids or seen.get(folded, 0) >= SAME_NAME:
                continue
            seen[folded] = seen.get(folded, 0) + 1
            ids.add(shown[0])
            out.append(shown)

    add(_find(db, query, near))
    # "burger king taksim": semt adı kaydın kendi semtinde geçmese de o çevreye bakılır.
    words = query.split()
    for cut in range(1, len(words)) if places and len(out) < limit else ():
        for what, where in ((words[:-cut], words[-cut:]), (words[cut:], words[:cut])):
            at = places.get(" ".join(where))
            if at and len("".join(what)) >= MIN_LENGTH:
                found = _find(db, " ".join(what), at)
                add([x for x in found if _away((x[1][4], x[1][5]), at) < NEARBY_KM])
    return out
