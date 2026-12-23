"""Cloud Functions girişi: FastAPI sunucusu olduğu gibi çalışır.

Arayüz, hat dizini ve sefer dosyası Hosting'den iner; buraya yalnızca arama istekleri gelir.
"""

import re

from a2wsgi import ASGIMiddleware
from firebase_functions import https_fn, options

from server.app import app

# Veri yalnızca yeni yayınla değişir; aynı soru Hosting'in önbelleğinden cevaplanır.
LIVE = re.compile(r"^/api/(now|notices|meta)")
CACHE = "public, max-age=300, s-maxage=3600"
CACHE_LIVE = "public, max-age=60, s-maxage=300"

wsgi = ASGIMiddleware(app)


@https_fn.on_request(
    region="europe-west1",
    memory=options.MemoryOption.GB_1,
    cpu=1,
    timeout_sec=30,
    concurrency=20,
    # Beklenmedik yoğunlukta fatura büyümesin diye üst sınır.
    max_instances=3,
)
def api(request: https_fn.Request) -> https_fn.Response:
    if request.method not in ("GET", "HEAD"):
        return https_fn.Response("Yalnızca okuma", status=405)
    response = https_fn.Response.from_app(wsgi, request.environ, buffered=True)
    if response.status_code == 200:
        response.headers["Cache-Control"] = CACHE_LIVE if LIVE.match(request.path) else CACHE
    return response
