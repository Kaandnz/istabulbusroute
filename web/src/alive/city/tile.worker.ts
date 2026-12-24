/** Haritanın 3D şehri ve denizi ayrı iş parçacığında kurulur; harita takılmaz. */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { buildCity, buildWater, type TileJob } from "./build";

self.onmessage = async ({ data: job }: MessageEvent<TileJob>) => {
  try {
    const response = await fetch(job.url.replace("{z}", `${job.z}`).replace("{x}", `${job.x}`).replace("{y}", `${job.y}`));
    if (!response.ok) throw new Error(String(response.status));
    const tile = new VectorTile(new PbfReader(new Uint8Array(await response.arrayBuffer())));
    const n = 2 ** job.z;
    const { origin } = job;
    const corner: [number, number] = [(job.x / n - origin.x) / origin.unit, (origin.y - job.y / n) / origin.unit];
    const size = 1 / n / origin.unit;
    const result = job.kind === "city" ? buildCity(tile, job, corner, size) : buildWater(tile, corner, size);
    const buffers = Object.values(result).flatMap((v) => (ArrayBuffer.isView(v) ? [v.buffer as ArrayBuffer] : []));
    self.postMessage({ id: job.id, result }, { transfer: buffers });
  } catch {
    self.postMessage({ id: job.id, result: null });
  }
};
