/** Yol tarifinin bütün verisi: duraklar, güzergâhlar ve günün seferleri. İşçide bir kez kurulur. */
import type { Network } from "./network.ts";
import type { Group, Mode, Service } from "../types.ts";

export const WALK_SPEED = 1.25; // m/sn
/** Kuş uçuşu mesafeyi yaklaşık yürüme mesafesine çevirir. */
export const WALK_DETOUR = 1.25;
export const FRAC = 65535;
/** Derece; durak arama ızgarası. */
const CELL = 0.005;

const GROUP: Record<Mode, Group> = {
  bus: "bus", metrobus: "metrobus", ferry: "ferry", minibus: "minibus", dolmus: "minibus",
  metro: "rail", tram: "rail", funicular: "rail", cable: "rail", train: "rail",
}; // prettier-ignore

export function meters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const x = (lon2 - lon1) * 111_320 * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(x, (lat2 - lat1) * 110_996);
}
export const walkSeconds = (distance: number) => (distance * WALK_DETOUR) / WALK_SPEED;

/** `list` içinde `value`'dan küçük olmayan ilk elemanın sırası. */
export function lowerBound(list: ArrayLike<number>, value: number, lo = 0, hi = list.length): number {
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface RawIndex {
  lines: [id: string, code: string, name: string, mode: Mode, color: string, operator: string, source: string, note: string, weekdayTrips: number][];
  stops: [id: number, name: string, towards: string, lat: number, lon: number, lineCount: number, kind: string, lift: 0 | 1 | null][];
  places: [id: string, name: string, kind: string, district: string, lat: number, lon: number][];
}

interface RoutesHeader {
  count: number;
  direction: string;
  name: string[];
  note: string[];
  sign: string[];
  turn: number[];
  ring: number[];
  length: number[];
  trips: number[];
  typical: number[];
  bands: Record<string, [service: Service, first: number, last: number, every: number][]>;
  approx: number[];
  codes: string[];
}

/** Bir güzergâh. Duraklar kimlikle değil, dizideki sırayla anılır. */
export interface Route {
  id: number;
  line: string;
  group: Group;
  direction: "G" | "D";
  name: string;
  note: string;
  /** Tabelada yazan yer. */
  headsign: string;
  turn: number;
  ring: boolean;
  length: number;
  tripCount: number;
  stops: Uint16Array;
  /** Durağın seferdeki süre oranı, 0..1. */
  frac: Float64Array;
  /** İlk duraktan uzaklık, metre. */
  dist: Uint32Array;
  /** İlk duraktan olağan süre, saniye. */
  time: Float64Array;
}

/** Bir güzergâhın bir gündeki seferleri; kalkışa göre sıralı. */
export interface Runs {
  start: Uint32Array;
  duration: Uint32Array;
  longest: number;
}
const NO_RUNS: Runs = { start: new Uint32Array(), duration: new Uint32Array(), longest: 0 };

/** Dosya başlığını ve ardından gelen dizileri okur (`pipeline/export.py`, `_binary`). */
export function readBinary<H>(buffer: ArrayBuffer): { header: H; take: <T>(Type: new (b: ArrayBuffer, at: number, n: number) => T, n: number, bytes: number) => T } {
  const length = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as H;
  let at = 4 + length;
  return {
    header,
    take: (Type, n, bytes) => {
      const array = new Type(buffer, at, n);
      at += Math.ceil((n * bytes) / 4) * 4;
      return array;
    },
  };
}

export class City {
  readonly ids: Int32Array;
  readonly names: string[];
  readonly towards: string[];
  readonly codes: string[];
  readonly lat: Float64Array;
  readonly lon: Float64Array;
  readonly place = new Map<number, number>();
  /** Asansörü doğrulanamayan metro istasyonları. */
  readonly noLift = new Set<number>();
  readonly routes: Route[];
  /** Durak -> oradan geçen (güzergâh, sıra) çiftleri, düz dizi. */
  readonly at: Int32Array[];
  readonly banded: ReadonlySet<number>;
  readonly bands: RoutesHeader["bands"];
  readonly approx: ReadonlySet<number>;
  readonly first: Uint32Array;
  readonly lineName = new Map<string, string>();
  readonly net: Network;

  private grid = new Map<number, number[]>();
  private runs = new Map<Service, Runs[]>();
  private around = new Map<number, [stop: number, distance: number][]>();

  constructor(index: RawIndex, net: Network, routes: ArrayBuffer) {
    this.net = net;
    const n = index.stops.length;
    this.ids = new Int32Array(n);
    this.lat = new Float64Array(n);
    this.lon = new Float64Array(n);
    this.names = [];
    this.towards = [];
    index.stops.forEach(([id, name, towards, lat, lon, , , lift], i) => {
      this.ids[i] = id;
      this.lat[i] = lat;
      this.lon[i] = lon;
      this.names.push(name);
      this.towards.push(towards);
      this.place.set(id, i);
      if (lift === 0) this.noLift.add(i);
      const cell = this.cell(Math.trunc(lat / CELL), Math.trunc(lon / CELL));
      const list = this.grid.get(cell);
      if (list) list.push(i);
      else this.grid.set(cell, [i]);
    });
    const groups = new Map(index.lines.map(([id, , , mode]) => [id, GROUP[mode]]));
    for (const [id, , name] of index.lines) this.lineName.set(id, name);

    const { header, take } = readBinary<RoutesHeader>(routes);
    const count = header.direction.length;
    this.first = take(Uint32Array, count + 1, 4);
    const stop = take(Uint16Array, header.count, 2);
    const frac = take(Uint16Array, header.count, 2);
    const step = take(Uint16Array, header.count, 2);
    const ring = new Set(header.ring);
    this.codes = header.codes;
    this.bands = header.bands;
    this.banded = new Set(Object.keys(header.bands).map(Number));
    this.approx = new Set(header.approx);
    const calls: number[][] = Array.from({ length: n }, () => []);
    this.routes = Array.from({ length: count }, (_, id) => {
      const [a, b] = [this.first[id], this.first[id + 1]];
      const line = net.codes[net.lineOf[id]];
      const route: Route = {
        id,
        line,
        group: groups.get(line)!,
        direction: header.direction[id] as "G" | "D",
        name: header.name[id],
        note: header.note[id],
        headsign: header.sign[id] || this.names[stop[b - 1]],
        turn: header.turn[id],
        ring: ring.has(id),
        length: header.length[id],
        tripCount: header.trips[id],
        stops: stop.subarray(a, b),
        frac: Float64Array.from(frac.subarray(a, b), (f) => f / FRAC),
        dist: new Uint32Array(b - a),
        time: new Float64Array(b - a),
      };
      let far = 0;
      for (let k = 0; k < b - a; k++) {
        far += step[a + k];
        route.dist[k] = far;
        route.time[k] = header.typical[id] * route.frac[k];
        calls[route.stops[k]].push(id, k);
      }
      return route;
    });
    this.at = calls.map((c) => Int32Array.from(c));
  }

  private cell(row: number, col: number) {
    return row * 100_000 + col;
  }

  /** Günün bütün seferlerini güzergâhlara dağıtır; gün başına bir kez. */
  private day(service: Service): Runs[] {
    let all = this.runs.get(service);
    if (all) return all;
    const table = this.net.trips[service];
    const n = this.routes.length;
    const sizes = new Uint32Array(n + 1);
    for (const p of table.pattern) sizes[p + 1]++;
    for (let i = 0; i < n; i++) sizes[i + 1] += sizes[i];
    const [start, duration] = [new Uint32Array(table.start.length), new Uint32Array(table.start.length)];
    const next = sizes.slice();
    const longest = new Uint32Array(n);
    // Tablo kalkışa göre sıralı olduğu için her güzergâhın kendi seferleri de sıralı düşer.
    for (let i = 0; i < table.start.length; i++) {
      const p = table.pattern[i];
      const k = next[p]++;
      start[k] = table.start[i];
      duration[k] = table.duration[i];
      if (duration[k] > longest[p]) longest[p] = duration[k];
    }
    all = Array.from({ length: n }, (_, p) =>
      sizes[p] === sizes[p + 1] ? NO_RUNS : { start: start.subarray(sizes[p], sizes[p + 1]), duration: duration.subarray(sizes[p], sizes[p + 1]), longest: longest[p] },
    );
    this.runs.set(service, all);
    return all;
  }

  trips(route: number, service: Service): Runs {
    return this.day(service)[route];
  }

  /** `radius` metre içindeki duraklar ve uzaklıkları. */
  near(lat: number, lon: number, radius: number): Map<number, number> {
    const reach = Math.ceil(radius / 83_000 / CELL);
    const [row, col] = [Math.trunc(lat / CELL), Math.trunc(lon / CELL)];
    const found = new Map<number, number>();
    for (let i = row - reach; i <= row + reach; i++)
      for (let j = col - reach; j <= col + reach; j++)
        for (const s of this.grid.get(this.cell(i, j)) ?? []) {
          const d = meters(lat, lon, this.lat[s], this.lon[s]);
          if (d <= radius) found.set(s, d);
        }
    return found;
  }

  /** Bir durağın çevresindeki duraklar; aynı soru bir aramada binlerce kez gelir. */
  beside(stop: number, radius: number): [stop: number, distance: number][] {
    const key = stop * 10_000 + radius;
    let list = this.around.get(key);
    if (!list) this.around.set(key, (list = [...this.near(this.lat[stop], this.lon[stop], radius)]));
    return list;
  }

  /** Birikmiş komşulukları bırakır: uzun kullanımda telefonun belleği dolmasın. */
  forget() {
    if (this.around.size > 6000) this.around.clear();
  }

  between(a: number, b: number): number {
    return meters(this.lat[a], this.lon[a], this.lat[b], this.lon[b]);
  }

  /** Güzergâhın çizgisi: [boylam, enlem, süre oranı]. */
  shape(route: number): [number, number, number][] {
    const { offsets, lonlat, vt } = this.net;
    const out: [number, number, number][] = [];
    for (let i = offsets[route]; i < offsets[route + 1]; i++) {
      out.push([Math.round(lonlat[i * 2] * 1e6) / 1e6, Math.round(lonlat[i * 2 + 1] * 1e6) / 1e6, Math.round((vt[i] / FRAC) * 1e5) / 1e5]);
    }
    return out;
  }
}
