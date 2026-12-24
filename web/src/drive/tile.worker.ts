/** Sürülen şehir ayrı iş parçacığında kurulur; direksiyon takılmaz. */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { buildGround, type GroundJob } from "./ground";

/** Sonucun içindeki bütün diziler; kopyalanmadan ana iş parçacığına geçer. */
function buffers(value: unknown, out = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (ArrayBuffer.isView(value)) out.add(value.buffer as ArrayBuffer);
  else if (value && typeof value === "object") for (const v of Object.values(value)) buffers(v, out);
  return out;
}

self.onmessage = async ({ data: job }: MessageEvent<GroundJob>) => {
  try {
    const response = await fetch(job.url.replace("{z}", `${job.z}`).replace("{x}", `${job.x}`).replace("{y}", `${job.y}`));
    if (!response.ok) throw new Error(String(response.status));
    const tile = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())));
    const n = 2 ** job.z;
    const { origin } = job;
    const corner: [number, number] = [(job.x / n - origin.x) / origin.unit, (origin.y - job.y / n) / origin.unit];
    const result = buildGround(tile, job, corner, 1 / n / origin.unit);
    self.postMessage({ id: job.id, result }, { transfer: [...buffers(result)] });
  } catch (err) {
    console.warn("Karo kurulamadı", job.x, job.y, err);
    self.postMessage({ id: job.id, result: null });
  }
};
