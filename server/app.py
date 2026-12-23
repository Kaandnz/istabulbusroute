"""API ve derlenmiş arayüz. Çalıştır: .venv/bin/uvicorn server.app:app --port 8000"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .data import BUILD, ROOT, SERVICES, Live
from .journeys import ALL_GROUPS
from .notices import lift_faults, notices, traffic_index, weather

CHECK_EVERY = 24 * 3600
CHECK_STAMP = BUILD / "last_check"
UPDATE_LOG = ROOT / "data" / "update.log"

live = Live()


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


app = FastAPI(title="İstanbul Ulaşım", lifespan=lifespan)
app.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=5)


def groups_of(modes: str) -> frozenset[str]:
    return frozenset(modes.split(",")) & ALL_GROUPS if modes else ALL_GROUPS


def check_service(day: int) -> int:
    if day not in SERVICES:
        raise HTTPException(422, "day 0 (hafta içi), 6 (cumartesi) veya 7 (pazar) olmalı")
    return day


@app.get("/api/meta")
def meta() -> dict:
    data = live.get()
    checked = CHECK_STAMP.stat().st_mtime if CHECK_STAMP.exists() else None
    return {**data.meta, "version": data.version, "changes": data.changes, "checked_at": checked}


@app.get("/api/index")
def index() -> dict:
    return live.get().index()


@app.get("/api/network.bin")
def network(request: Request) -> Response:
    data = live.get()
    tag = f'"{data.version}"'
    if request.headers.get("if-none-match") == tag:
        return Response(status_code=304)
    return FileResponse(
        data.folder / "network.bin",
        media_type="application/octet-stream",
        headers={"ETag": tag, "Cache-Control": "no-cache"},
    )


@app.get("/api/lines/{line_id}")
def line(line_id: str) -> dict:
    found = live.get().line(line_id)
    if not found:
        raise HTTPException(404, "Böyle bir hat yok")
    return found


@app.get("/api/stops/{stop_id}")
def stop(stop_id: int, day: int = 0) -> dict:
    found = live.get().stop(stop_id, check_service(day))
    if not found:
        raise HTTPException(404, "Böyle bir durak yok")
    return found


@app.get("/api/notices")
def metro_notices() -> list[dict]:
    return notices.get()


@app.get("/api/around")
def around(
    lat: float = Query(ge=40, le=42), lon: float = Query(ge=27, le=31), day: int = 0
) -> dict:
    return live.get().around(lat, lon, check_service(day))


@app.get("/api/search")
def search(
    q: str = Query(max_length=80),
    lat: float | None = Query(None, ge=40, le=42),
    lon: float | None = Query(None, ge=27, le=31),
    limit: int = Query(8, ge=1, le=20),
) -> list[list]:
    """Mekânlar: [kimlik, ad, tür, semt, enlem, boylam]. Konum verilirse yakındaki şube öne geçer."""
    near = (lat, lon) if lat is not None and lon is not None else None
    return live.get().search(q, near, limit)


@app.get("/api/pois/{poi_id}")
def poi(poi_id: str) -> list:
    found = live.get().poi(poi_id)
    if not found:
        raise HTTPException(404, "Böyle bir mekân yok")
    return found


@app.get("/api/plan")
def plan(
    from_lat: float = Query(ge=40, le=42),
    from_lon: float = Query(ge=27, le=31),
    to_lat: float = Query(ge=40, le=42),
    to_lon: float = Query(ge=27, le=31),
    day: int = 0,
    modes: str = "",
    prefer: Literal["fast", "walk", "few"] = "fast",
    stepfree: bool = False,
) -> dict:
    a, b = (from_lat, from_lon), (to_lat, to_lon)
    return live.get().plan(a, b, check_service(day), groups_of(modes), prefer, stepfree)


@app.get("/api/reach")
def reach(
    lat: float = Query(ge=40, le=42),
    lon: float = Query(ge=27, le=31),
    at: int = Query(ge=0, lt=86400),
    day: int = 0,
    modes: str = "",
    stepfree: bool = False,
) -> dict:
    """Bir saat içinde varılan duraklar: [durak, saniye] çiftleri."""
    found = live.get().planner.reach(
        (lat, lon), at, check_service(day), groups_of(modes), stepfree=stepfree
    )
    return {"stops": list(found.items())}


@app.get("/api/crowding")
def crowding() -> dict:
    return live.get().crowding()


@app.get("/api/fares")
def fares() -> FileResponse:
    return FileResponse(ROOT / "pipeline" / "fares.json")


@app.get("/api/now")
def now() -> dict:
    """Anlık durum: trafik indeksi (0-100), arızalı asansörler ve bugünün saatlik havası."""
    return {"traffic": traffic_index.get(), "lifts": lift_faults.get(), "weather": weather.get()}


if (ROOT / "web" / "dist").exists():
    app.mount("/", StaticFiles(directory=ROOT / "web" / "dist", html=True))
