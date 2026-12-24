/**
 * Arabayla yol tarifi. Uzun yolda önce kaba karolardan (ana yollar) bir hat bulunur, sonra yalnız o hattın
 * geçtiği ayrıntılı karolar inip gerçek sokaklardan kesin yol çıkarılır. İşçide çalışır.
 */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { clip, type Street, StreetGraph, toXY } from "../engine/streets.ts";
import type { LatLon } from "../types.ts";
import { KINDS } from "./ground.ts";

export interface CarRoute {
  /** [boylam, enlem] */
  path: [number, number][];
  distance: number;
  seconds: number;
}
export type FetchTile = (z: number, x: number, y: number) => Promise<ArrayBuffer>;

/** Karodaki araba yolları; `scale` kaba karoda kısa tünel ölçüsünü tutar. */
export function carRoads(tile: VectorTile, z: number, x: number, y: number): Street[] {
  const layer = tile.layers.transportation;
  const out: Street[] = [];
  if (!layer) return out;
  const n = 2 ** z;
  const size = layer.extent;
  const metre = 40075016 * 0.7546 / n / size;
  const place = (px: number, py: number): [number, number] => {
    const my = Math.PI * (1 - (2 * (y + py / size)) / n);
    return toXY({ lon: ((x + px / size) / n) * 360 - 180, lat: (Math.atan(Math.sinh(my)) * 180) / Math.PI });
  };
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const p = f.properties;
    const kind = KINDS[String(p.class)];
    if (f.type !== 2 || !kind || kind.rank < 1 || p.class === "busway" || p.access === "no") continue;
    const tunnel = p.brunnel === "tunnel";
    // Otopark içi ve bahçe yolundan ancak varışta geçilir.
    const slow = p.class === "service" ? 2.6 : p.class === "minor" ? 1.25 : 1;
    const level = p.brunnel === "bridge" ? 1 + Number(p.layer ?? 0) : 0;
    for (const line of f.loadGeometry()) {
      if (tunnel) {
        let long = 0;
        for (let k = 1; k < line.length; k++) long += Math.hypot(line[k].x - line[k - 1].x, line[k].y - line[k - 1].y) * metre;
        if (long > 90) continue;
      }
      let points: number[] = [];
      const close = () => {
        if (points.length > 2) out.push({ points, cost: slow / kind.speed, level, steps: false, oneway: Number(p.oneway ?? 0) !== 0 });
        points = [];
      };
      for (let k = 1; k < line.length; k++) {
        const cut = clip(line[k - 1].x, line[k - 1].y, line[k].x, line[k].y, size);
        if (!cut) {
          close();
          continue;
        }
        const [ax, ay, bx, by, entered, left] = cut;
        if (entered) close();
        if (!points.length) points.push(...place(ax, ay));
        points.push(...place(bx, by));
        if (left) close();
      }
      close();
    }
  }
  return out;
}

const cell = (p: LatLon, z: number): [number, number] => {
  const n = 2 ** z;
  return [((p.lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan((p.lat * Math.PI) / 180)) / Math.PI) / 2) * n];
};

export class Roads {
  private tiles = new Map<string, Promise<Street[]>>();
  private fetchTile: FetchTile;
  constructor(fetchTile: FetchTile) {
    this.fetchTile = fetchTile;
  }

  private tile(z: number, x: number, y: number): Promise<Street[]> {
    const key = `${z}/${x}/${y}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const made = this.fetchTile(z, x, y).then((data) => carRoads(new VectorTile(new PbfReader(new Uint8Array(data))), z, x, y));
    made.catch(() => this.tiles.delete(key));
    this.tiles.set(key, made);
    if (this.tiles.size > 90) this.tiles.delete(this.tiles.keys().next().value!);
    return made;
  }

  private async box(points: LatLon[], margin: number, z: number): Promise<Street[]> {
    const [w, e] = [Math.min(...points.map((p) => p.lon)) - margin / 84000, Math.max(...points.map((p) => p.lon)) + margin / 84000];
    const [s, n] = [Math.min(...points.map((p) => p.lat)) - margin / 111000, Math.max(...points.map((p) => p.lat)) + margin / 111000];
    const [[x0, y0], [x1, y1]] = [cell({ lon: w, lat: n }, z), cell({ lon: e, lat: s }, z)];
    const wanted: Promise<Street[]>[] = [];
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.floor(y0); y <= Math.floor(y1); y++) wanted.push(this.tile(z, x, y));
    return (await Promise.all(wanted)).flat();
  }

  async route(from: LatLon, to: LatLon, heading: number | null): Promise<CarRoute | null> {
    const straight = Math.hypot((to.lon - from.lon) * 84000, (to.lat - from.lat) * 111000);
    if (straight < 2200) {
      const found = new StreetGraph(await this.box([from, to], 750, 14)).drive(from, to, heading);
      if (found && found.distance < straight * 4 + 1200) return found;
    }
    const coarse = new StreetGraph(await this.box([from, to], Math.min(9000, 2500 + straight * 0.35), 12)).drive(from, to, null, 900);
    if (!coarse) return null;
    // Kaba hattın geçtiği karolar; yanına da taşılır, uçlarda daha geniş bakılır.
    const line = coarse.path.map(([lon, lat]) => ({ lon, lat }));
    const spots = [from, ...line, to];
    const keys = new Map<string, [number, number]>();
    const near = new Set<number>();
    const mark = (p: LatLon, r: number) => {
      const [px, py] = toXY(p);
      const n = Math.ceil(r / 60);
      for (let dx = -n; dx <= n; dx++) for (let dy = -n; dy <= n; dy++) near.add((Math.floor(px / 60) + dx + 4000) * 10000 + Math.floor(py / 60) + dy + 4000);
      const d = r / 84000;
      for (const [ox, oy] of [[-d, -d], [d, -d], [-d, d], [d, d]]) {
        const [cx, cy] = cell({ lon: p.lon + ox, lat: p.lat + oy }, 14).map(Math.floor);
        keys.set(`${cx}/${cy}`, [cx, cy]);
      }
    };
    for (let i = 1; i < spots.length; i++) {
      const [a, b] = [spots[i - 1], spots[i]];
      const n = Math.ceil(Math.hypot((b.lon - a.lon) * 84000, (b.lat - a.lat) * 111000) / 60) || 1;
      for (let k = 0; k <= n; k++) mark({ lon: a.lon + ((b.lon - a.lon) * k) / n, lat: a.lat + ((b.lat - a.lat) * k) / n }, 180);
    }
    mark(from, 600);
    mark(to, 600);
    if (keys.size > 60) return coarse;
    const streets = (await Promise.all([...keys.values()].map(([x, y]) => this.tile(14, x, y)))).flat();
    const close = streets.filter((s) => {
      for (let i = 0; i < s.points.length; i += 2) if (near.has((Math.floor(s.points[i] / 60) + 4000) * 10000 + Math.floor(s.points[i + 1] / 60) + 4000)) return true;
      return false;
    });
    return new StreetGraph(close).drive(from, to, heading) ?? coarse;
  }
}

/** Raylı hattın nerede yer altında olduğu: karodaki yüzey raylarına bakılır. Her noktaya bir cevap. */
export async function surfaceAt(fetchTile: FetchTile, points: LatLon[]): Promise<("open" | "under" | "bridge")[]> {
  const tiles = new Map<string, Promise<{ line: number[]; bridge: boolean }[]>>();
  const rails = (x: number, y: number) => {
    const key = `${x}/${y}`;
    const known = tiles.get(key);
    if (known) return known;
    const made = fetchTile(14, x, y).then((data) => {
      const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.transportation;
      const out: { line: number[]; bridge: boolean }[] = [];
      for (let i = 0; i < (layer?.length ?? 0); i++) {
        const f = layer.feature(i);
        const p = f.properties;
        if (f.type !== 2 || (p.class !== "rail" && p.class !== "transit") || p.brunnel === "tunnel" || p.service) continue;
        for (const line of f.loadGeometry()) out.push({ line: line.flatMap((q) => [((x + q.x / layer.extent) / 16384) * 360 - 180, q.y / layer.extent + y]), bridge: p.brunnel === "bridge" });
      }
      return out;
    }, () => []);
    tiles.set(key, made);
    return made;
  };
  return Promise.all(
    points.map(async (p) => {
      const [cx, cy] = cell(p, 14);
      const list = await rails(Math.floor(cx), Math.floor(cy));
      let best: { d: number; bridge: boolean } | null = null;
      for (const { line, bridge } of list)
        for (let i = 2; i < line.length; i += 2) {
          const [ax, ay, bx, by] = [(line[i - 2] - p.lon) * 84000, (line[i - 1] - cy) * 1845, (line[i] - p.lon) * 84000, (line[i + 1] - cy) * 1845];
          const [dx, dy] = [bx - ax, by - ay];
          const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
          const d = Math.hypot(ax + dx * t, ay + dy * t);
          if (d < (best?.d ?? 32)) best = { d, bridge };
        }
      return best ? (best.bridge ? "bridge" : "open") : "under";
    }),
  );
}
