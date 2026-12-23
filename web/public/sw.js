/*
 * Çevrimdışı çalışma. Arayüz ve hat dizini ilk açılışta saklanır; açılan hatlar, duraklar ve bakılan
 * harita parçaları da birikir. İnternet varken veri hep ağdan tazelenir.
 */
const SHELL = "kabuk-1";
const DATA = "veri-1";
const TILES = "harita-1";
const MAX = { [DATA]: 120, [TILES]: 700 };

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(["/", "/manifest.webmanifest"]))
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
  const keys = await cache.keys();
  for (const old of keys.slice(0, Math.max(0, keys.length - (MAX[name] ?? Infinity)))) await cache.delete(old);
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
  if (url.hostname === "tiles.openfreemap.org") e.respondWith(saved(TILES, request));
  else if (url.origin !== location.origin) return;
  // Her harfte değişen arama cevapları saklanırsa kayıtlı hat ve durakları iter.
  else if (url.pathname === "/api/search") return;
  else if (url.pathname.startsWith("/api/")) e.respondWith(fresh(DATA, request));
  else if (url.pathname.startsWith("/assets/")) e.respondWith(saved(SHELL, request));
  else e.respondWith(fresh(SHELL, request));
});
