"""Sürüş modunun arazisi: açık yükseklik verisinden (Terrain Tiles on AWS, burada SRTM) küçük ızgaralar.

    .venv/bin/python pipeline/hills.py

Çıktı `web/public/arazi/<x>-<y>.bin`: 13. basamak karo başına 65 x 65 yükseklik, desimetre, Int16. Kenar sırası
komşu karonunkiyle aynıdır, arada basamak kalmaz. Uydu çatıları da ölçer; bu yüzden arazi yumuşatılır. Deniz sıfırdır.
"""

from __future__ import annotations

import math
import struct
import time
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "hills"
OUT = ROOT / "web" / "public" / "arazi"
SOURCE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
ZOOM = 13
#: güney, batı, kuzey, doğu
BOX = (40.80, 27.96, 41.58, 29.94)
CELLS = 64
#: Yumuşatmanın yarıçapı, metre
SOFT = 34


def column(lon: float) -> int:
    return int((lon + 180) / 360 * 2**ZOOM)


def row(lat: float) -> int:
    return int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2**ZOOM)


def pixels(png: bytes) -> np.ndarray:
    """8 bit RGB PNG'yi açar; başka kütüphane istemesin diye elle."""
    at, data = 8, b""
    while at < len(png):
        size, kind = struct.unpack(">I4s", png[at : at + 8])
        if kind == b"IHDR":
            wide, tall, depth, color = struct.unpack(">IIBB", png[at + 8 : at + 18])
        elif kind == b"IDAT":
            data += png[at + 8 : at + 8 + size]
        at += size + 12
    channels = {2: 3, 6: 4}[color]
    assert depth == 8
    rows = np.frombuffer(zlib.decompress(data), np.uint8).reshape(tall, wide * channels + 1)
    out = np.zeros((tall, wide * channels), np.uint8)
    above = np.zeros(wide * channels, np.int32)
    for y in range(tall):
        kind, line = rows[y, 0], rows[y, 1:].astype(np.int32)
        if kind == 2:
            line = (line + above) & 255
        elif kind in (1, 3, 4):
            for x in range(len(line)):
                a = line[x - channels] if x >= channels else 0
                b, c = above[x], above[x - channels] if x >= channels else 0
                if kind == 1:
                    guess = a
                elif kind == 3:
                    guess = (a + b) >> 1
                else:
                    p = a + b - c
                    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                    guess = a if pa <= pb and pa <= pc else b if pb <= pc else c
                line[x] = (line[x] + guess) & 255
        out[y], above = line, line
    return out.reshape(tall, wide, channels)


def load(tile: tuple[int, int]) -> np.ndarray:
    x, y = tile
    file = RAW / f"{x}-{y}.png"
    if not file.exists():
        for attempt in range(8):
            try:
                with urllib.request.urlopen(f"{SOURCE}/{ZOOM}/{x}/{y}.png", timeout=30) as response:
                    file.write_bytes(response.read())
                break
            except OSError:
                time.sleep(2 + attempt * 2)
    p = pixels(file.read_bytes()).astype(np.float32)
    return p[..., 0] * 256 + p[..., 1] + p[..., 2] / 256 - 32768


def blur(field: np.ndarray, sigma: float) -> np.ndarray:
    n = int(sigma * 3)
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma) ** 2)
    k /= k.sum()
    for axis in (0, 1):
        field = np.apply_along_axis(lambda v: np.convolve(np.pad(v, n, mode="edge"), k, mode="valid"), axis, field)
    return field


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    south, west, north, east = BOX
    xs, ys = range(column(west), column(east) + 1), range(row(north), row(south) + 1)
    tiles = [(x, y) for y in ys for x in xs]
    with ThreadPoolExecutor(8) as pool:
        parts = dict(zip(tiles, pool.map(load, tiles)))
    whole = np.vstack([np.hstack([parts[x, y] for x in xs]) for y in ys])
    # Denizin üstündeki gürültü ve çukurlar sıfırdır; kıyı sıfırdan başlar.
    whole = np.maximum(whole, 0)
    metres = 40075016.686 * math.cos(math.radians(41.04)) / 2**ZOOM / 256
    soft = blur(whole, SOFT / metres)
    soft = np.where(soft < 1.2, 0, soft - 1.2)
    step = 256 // CELLS
    tall, wide = soft.shape
    OUT.mkdir(parents=True, exist_ok=True)
    kept = 0
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            # Izgara noktası pikselin köşesindedir: dört komşunun ortası, iki karoda da aynı.
            v = np.clip(np.arange(CELLS + 1) * step + i * 256, 1, tall - 1)
            u = np.clip(np.arange(CELLS + 1) * step + j * 256, 1, wide - 1)
            g = (soft[np.ix_(v - 1, u - 1)] + soft[np.ix_(v, u - 1)] + soft[np.ix_(v - 1, u)] + soft[np.ix_(v, u)]) / 4
            if g.max() < 0.3:
                continue
            (OUT / f"{x}-{y}.bin").write_bytes(np.round(g * 10).astype("<i2").tobytes())
            kept += 1
    print(f"{kept} karo, {kept * (CELLS + 1) ** 2 * 2 / 1e6:.1f} MB, en yüksek {soft.max():.0f} m")


if __name__ == "__main__":
    main()
