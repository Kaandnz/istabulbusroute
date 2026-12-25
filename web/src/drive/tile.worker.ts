/** Sürülen şehir ayrı iş parçacığında kurulur; direksiyon takılmaz. */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { buildGround, type GroundJob } from "./ground";
import { placeQuarter, type QuarterFile } from "./quarter";
import quarters from "./quarters.json";
import { localize, type Real, REAL_ZOOM, type RealFile } from "./real";

/** Sonucun içindeki bütün diziler; kopyalanmadan ana iş parçacığına geçer. */
function buffers(value: unknown, out = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) out.add(value.buffer as ArrayBuffer);
  else if (value && typeof value === "object") for (const v of Object.values(value)) buffers(v, out);
  return out;
}

/** Bina türleri hazırlanmış karolar; ilin dışı için boşuna istek gitmez. */
const QUARTERS = new Set<string>(quarters);

/** Gerçek yolun parçaları; bir parça dört karoya yeter. */
const files = new Map<string, Promise<unknown>>();
function fileAt<T>(url: string): Promise<T | null> {
  const known = files.get(url) as Promise<T | null> | undefined;
  if (known) return known;
  const made = fetch(url, { signal: AbortSignal.timeout(8000) }).then((r) => {
    if (r.ok) return r.json() as Promise<T>;
    if (r.status === 404) return null;
    throw new Error(String(r.status));
  });
  // Bağlantı koptuysa sokak yine kurulur; sonraki karo yeniden dener.
  const safe = made.catch(() => {
    files.delete(url);
    return null;
  });
  files.set(url, safe);
  if (files.size > 16) files.delete(files.keys().next().value!);
  return safe;
}

async function realAt(job: GroundJob, size: number): Promise<Real | undefined> {
  if (!job.detail || !job.home || job.z !== REAL_ZOOM + 1) return;
  const file = await fileAt<RealFile>(`${job.home}yol/${job.x >> 1}-${job.y >> 1}.json`);
  return file ? localize(file, job.x & 1, job.y & 1, size) : undefined;
}

/** Karonun bina türleri ve semti. */
async function quarterAt(job: GroundJob, size: number, corner: [number, number]) {
  if (!job.home || job.z !== REAL_ZOOM + 1 || !QUARTERS.has(`${job.x >> 1}-${job.y >> 1}`)) return;
  const file = await fileAt<QuarterFile>(`${job.home}bina/${job.x >> 1}-${job.y >> 1}.json`);
  // Dosya inmese de semtin mimarisi bellidir; yalnız türler tahmin edilir.
  return placeQuarter(file ?? { b: [] }, job.x & 1, job.y & 1, size, [corner[0] + job.base[0], corner[1] + job.base[1]]);
}

self.onmessage = async ({ data: job }: MessageEvent<GroundJob>) => {
  try {
    const response = await fetch(job.url.replace("{z}", `${job.z}`).replace("{x}", `${job.x}`).replace("{y}", `${job.y}`));
    if (!response.ok) throw new Error(String(response.status));
    const tile = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())));
    const n = 2 ** job.z;
    const { origin } = job;
    const corner: [number, number] = [(job.x / n - origin.x) / origin.unit, (origin.y - job.y / n) / origin.unit];
    const size = 1 / n / origin.unit;
    const result = buildGround(tile, { ...job, real: await realAt(job, size), quarter: await quarterAt(job, size, corner) }, corner, size);
    self.postMessage({ id: job.id, result }, { transfer: [...buffers(result)] });
  } catch (err) {
    console.warn("Karo kurulamadı", job.x, job.y, err);
    self.postMessage({ id: job.id, result: null });
  }
};
