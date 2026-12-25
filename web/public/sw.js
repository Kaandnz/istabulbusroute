/*
 * Çevrimdışı çalışma. Arayüz ve veri ilk açılışta saklanır; yol tarifi tarayıcıda hesaplandığı için
 * internetsiz de çalışır. Bakılan harita parçaları birikir. Veri sürümü her açılışta ağdan sorulur.
 */
const SHELL = "kabuk-2";
const DATA = "veri-2";
const TILES = "harita-1";
const MOST_TILES = 700;
const ROOT = new URL("./", self.location.href).href;
/** Bunlar inince yeni veri sürümü tek başına yeter, eskisi silinebilir. */
const NEEDED = ["index", "network", "routes"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll([ROOT, `${ROOT}manifest.webmanifest`]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  const keep = [SHELL, DATA, TILES];
  e.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => !keep.includes(n)).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

async function store(name, request, response) {
  if (!response.ok) return;
  const cache = await caches.open(name);
  await cache.put(request, response);
  if (name === TILES) {
    const keys = await cache.keys();
    for (const old of keys.slice(0, Math.max(0, keys.length - MOST_TILES))) await cache.delete(old);
  }
  if (name === DATA) await dropOldVersions(cache, request.url);
}

async function dropOldVersions(cache, url) {
  const folder = url.slice(0, url.lastIndexOf("/") + 1);
  if (folder === `${ROOT}veri/`) return;
  const keys = await cache.keys();
  const have = new Set(keys.map((k) => k.url));
  if (!NEEDED.every((n) => have.has(`${folder}${n}.dat`))) return;
  for (const k of keys) if (!k.url.startsWith(folder) && !k.url.endsWith("/meta.json")) await cache.delete(k);
}

/** Önce ağ; olmazsa son saklanan. */
async function fresh(name, request) {
  try {
    const response = await fetch(request);
    store(name, request, response.clone());
    return response;
  } catch (err) {
    const saved = await caches.match(request);
    if (saved) return saved;
    throw err;
  }
}

/** Önce saklanan; yoksa ağ. İçeriği değişmeyen adresler için. */
async function saved(name, request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  store(name, request, response.clone());
  return response;
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.hostname === "tiles.openfreemap.org") {
    // Karoların güncel adresi hep ağdan sorulur; saklanan eski adres bir gün boşa çıkar.
    return e.respondWith(url.pathname === "/planet" ? fresh(TILES, request) : saved(TILES, request));
  }
  if (!url.href.startsWith(ROOT)) return;
  const path = url.href.slice(ROOT.length);
  if (path.startsWith("veri/meta.json")) e.respondWith(fresh(DATA, request));
  else if (path.startsWith("veri/")) e.respondWith(saved(DATA, request));
  else if (path.startsWith("assets/") || path.startsWith("yer/")) e.respondWith(saved(SHELL, request));
  else if (!path.endsWith(".mp4")) e.respondWith(fresh(SHELL, request));
});
