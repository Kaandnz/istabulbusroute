"""Metro İstanbul'un anlık işletme duyuruları (arıza, bakım, kapanan hat)."""

from __future__ import annotations

import html
import json
import re
import threading
import time
import urllib.request

URL = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetServiceStatuses"
MAX_AGE = 600
RETRY = 60


class Notices:
    """On dakikada bir tazelenir. Servise ulaşılamazsa son bilinen duyurular kalır."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._items: list[dict] = []
        self._until = 0.0

    def get(self) -> list[dict]:
        with self._lock:
            if time.time() >= self._until:
                try:
                    self._items = self._fetch()
                    self._until = time.time() + MAX_AGE
                except (OSError, ValueError, KeyError):
                    self._until = time.time() + RETRY
            return self._items

    @staticmethod
    def _fetch() -> list[dict]:
        req = urllib.request.Request(URL, headers={"User-Agent": "transit-data-fetcher/1.0"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            rows = json.loads(resp.read()).get("Data") or []
        return [
            {
                "line": "metro:" + r["LineName"].replace("\u200b", "").strip(),
                "text": html.unescape(re.sub(r"<[^>]+>|\s+", " ", r["Description"])).strip(),
                "updated": r["UpdateDate"][:10],
                "closed": "işletmeye kapalı" in r["Description"],
            }
            for r in rows
            if r["IsActive"] and r["Description"]
        ]
