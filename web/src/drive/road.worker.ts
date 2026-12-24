/** Araba rotası ve ray yüzeyi soruları; direksiyon takılmasın diye ayrı iş parçacığında. */
import type { LatLon } from "../types";
import { type FetchTile, Roads, surfaceAt } from "./road";

export type RoadAsk = { id: number; planet: string } & ({ what: "route"; from: LatLon; to: LatLon; heading: number | null } | { what: "surface"; points: LatLon[] });

let made: Promise<{ fetchTile: FetchTile; roads: Roads }> | null = null;
const ready = (planet: string) =>
  (made ??= fetch(planet)
    .then((r) => r.json())
    .then((source: { tiles: string[] }) => {
      const fetchTile: FetchTile = async (z, x, y) => {
        const response = await fetch(source.tiles[0].replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`));
        if (!response.ok) throw new Error(`karo ${response.status}`);
        return response.arrayBuffer();
      };
      return { fetchTile, roads: new Roads(fetchTile) };
    }));

self.onmessage = async ({ data }: MessageEvent<RoadAsk>) => {
  try {
    const { fetchTile, roads } = await ready(data.planet);
    const value = data.what === "route" ? await roads.route(data.from, data.to, data.heading) : await surfaceAt(fetchTile, data.points);
    self.postMessage({ id: data.id, value });
  } catch (err) {
    made = null;
    console.warn("Rota bulunamadı", err);
    self.postMessage({ id: data.id, value: null });
  }
};
