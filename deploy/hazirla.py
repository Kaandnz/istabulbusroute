"""Yayınlanacak klasörü kurar: `deploy/out/site`. İçinde yalnızca dosya vardır, sunucu gerekmez.

    npm --prefix web run build
    .venv/bin/python deploy/hazirla.py

Klasörün içindekiler herhangi bir dosya barındırma hizmetine konabilir; alt klasörde de çalışır.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "deploy" / "out" / "site"
BUILD = ROOT / "data" / "build"
DIST = ROOT / "web" / "dist"


def main() -> None:
    if not (DIST / "index.html").exists():
        sys.exit("Önce arayüzü derle: npm --prefix web run build")
    if not (BUILD / "current").exists():
        sys.exit("Önce veriyi kur: .venv/bin/python pipeline/build.py")
    version = (BUILD / "current").read_text().strip()
    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(DIST, SITE)
    shutil.copytree(BUILD / version / "veri", SITE / "veri" / version)
    shutil.copy(BUILD / version / "meta.json", SITE / "veri" / "meta.json")
    video = ROOT / "docs" / "media" / "tanitim.mp4"
    if video.exists():
        shutil.copy(video, SITE / "tanitim.mp4")
    # GitHub Pages dosyaları Jekyll'den geçirmesin.
    (SITE / ".nojekyll").touch()
    files = [f for f in SITE.rglob("*") if f.is_file()]
    print(f"Hazır: {SITE.relative_to(ROOT)}, {len(files)} dosya, {sum(f.stat().st_size for f in files) / 1e6:.0f} MB, veri {version}")


if __name__ == "__main__":
    main()
