"""Uygulamayı bu bilgisayarda açar: arayüz ve veri dosyaları. Hesabın tamamı tarayıcıdadır.

    .venv/bin/uvicorn server.app:app --port 8000

Açık kaldıkça günde bir kez yeni tarife var mı diye bakar ve kurar; internetteki yayın için gerekmez.
"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "data" / "build"
DIST = ROOT / "web" / "dist"
CHECK_EVERY = 24 * 3600
CHECK_STAMP = BUILD / "last_check"
UPDATE_LOG = ROOT / "data" / "update.log"
FOREVER = {"Cache-Control": "public, max-age=31536000, immutable"}


def update_loop() -> None:
    """Günde bir kez İBB dosyalarının değişip değişmediğine bakar, değiştiyse yeniden kurar."""
    while True:
        last = CHECK_STAMP.stat().st_mtime if CHECK_STAMP.exists() else 0
        wait = last + CHECK_EVERY - time.time()
        if wait > 0:
            time.sleep(min(wait, 3600))
            continue
        with UPDATE_LOG.open("a") as log:
            log.write(f"\n== {time.strftime('%Y-%m-%d %H:%M')}\n")
            log.flush()
            subprocess.run(
                [sys.executable, str(ROOT / "pipeline" / "build.py")],
                stdout=log,
                stderr=subprocess.STDOUT,
                check=False,
            )
        CHECK_STAMP.touch()


@asynccontextmanager
async def lifespan(_: FastAPI):
    if os.environ.get("OTOBUS_AUTO_UPDATE", "1") != "0":
        threading.Thread(target=update_loop, daemon=True).start()
    yield


app = FastAPI(title="İstanbul Ulaşım", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/veri/meta.json")
def meta() -> FileResponse:
    """Yayındaki veri sürümü."""
    version = (BUILD / "current").read_text().strip()
    return FileResponse(BUILD / version / "meta.json", headers={"Cache-Control": "no-cache"})


@app.get("/veri/{version}/{name}.dat")
def data(version: str, name: str) -> FileResponse:
    file = BUILD / version / "veri" / f"{name}.dat"
    # Adresle klasörün dışına çıkılmasın.
    if not (version.replace("-", "").isdigit() and name.isalpha() and file.is_file()):
        raise HTTPException(404)
    return FileResponse(file, media_type="application/octet-stream", headers=FOREVER)


if DIST.exists():
    app.mount("/", StaticFiles(directory=DIST, html=True))
