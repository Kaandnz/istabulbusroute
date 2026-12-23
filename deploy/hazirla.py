"""Firebase'e gidecek klasörleri kurar: `deploy/out/site` (Hosting) ve `deploy/out/functions`.

    npm --prefix web run build
    .venv/bin/python deploy/hazirla.py
    firebase deploy
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "deploy" / "out"
PYTHON = "python3.13"  # firebase.json'daki çalışma ortamıyla aynı

sys.path.insert(0, str(ROOT))

from server.data import BUILD, Live


def fresh(folder: Path) -> Path:
    """Sanal ortam dışında her şeyi siler; onu her seferinde kurmak dakika alır."""
    folder.mkdir(parents=True, exist_ok=True)
    for item in folder.iterdir():
        if item.name != "venv":
            shutil.rmtree(item) if item.is_dir() else item.unlink()
    return folder


def main() -> None:
    dist = ROOT / "web" / "dist"
    if not (dist / "index.html").exists():
        sys.exit("Önce arayüzü derle: npm --prefix web run build")
    data = Live().get()

    site = fresh(OUT / "site")
    shutil.copytree(dist, site, dirs_exist_ok=True)
    # Herkesin indirdiği iki büyük cevap dosya olarak sunulur; işlev hiç çalışmaz.
    (site / "api").mkdir()
    index = json.dumps(data.index(), ensure_ascii=False, separators=(",", ":"))
    (site / "api" / "index").write_text(index)
    shutil.copy(data.folder / "network.bin", site / "api" / "network.bin")
    video = ROOT / "docs" / "media" / "tanitim.mp4"
    if video.exists():
        shutil.copy(video, site / "tanitim.mp4")

    functions = fresh(OUT / "functions")
    for name in ("main.py", "requirements.txt"):
        shutil.copy(ROOT / "deploy" / name, functions / name)
    shutil.copytree(ROOT / "server", functions / "server", ignore=shutil.ignore_patterns("__pycache__"))
    (functions / "pipeline").mkdir()
    shutil.copy(ROOT / "pipeline" / "fares.json", functions / "pipeline" / "fares.json")
    target = functions / "data" / "build"
    # network.bin Hosting'den iner; işlevde yalnız veritabanı durur.
    shutil.copytree(data.folder, target / data.version, ignore=shutil.ignore_patterns("network.bin"))
    shutil.copy(BUILD / "current", target / "current")

    venv = functions / "venv"
    if not venv.exists():
        subprocess.run([PYTHON, "-m", "venv", str(venv)], check=True)
        subprocess.run(
            [str(venv / "bin" / "pip"), "install", "-q", "--disable-pip-version-check",
             "-r", str(functions / "requirements.txt")],
            check=True,
        )  # fmt: skip

    size = lambda f: sum(p.stat().st_size for p in f.rglob("*") if p.is_file() and "venv" not in p.parts) / 1e6
    print(f"Hazır: site {size(site):.0f} MB, işlev {size(functions):.0f} MB, veri {data.version}")


if __name__ == "__main__":
    main()
