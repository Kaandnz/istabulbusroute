/**
 * Karodan sürülebilir zemin: yol, kaldırım, şerit çizgisi, park, ray; duvarların çarpışma ızgarası; yol
 * kenarındaki lamba, ağaç ve park etmiş araba. Ayrı iş parçacığında çalışır, Three.js gerektirmez.
 */
import type { VectorTile } from "@mapbox/vector-tile";
import earcut from "earcut";
import { area, buildWater, hash, type House, houses, inside, Mesh, type P, plantTrees, type Plot, polygons, raise, type WaterTile } from "../alive/city/build.ts";
import { clip } from "../engine/streets.ts";
import { DECKS, deckOf, lift } from "./decks.ts";
import { type Grid, look, makeGrid } from "./grid.ts";

export interface GroundJob {
  id: number;
  url: string;
  z: number;
  x: number;
  y: number;
  /** Sürüşün başladığı yer sıfır alınır; uzaklarda titreme olmaz. */
  origin: { x: number; y: number; unit: number };
  /** Sıfır noktasının sahnedeki yeri, metre. */
  base: P;
  cleared: [number, number, number][];
  /** Yalnız uzaktan görünecek karoda sokak ayrıntısı kurulmaz. */
  detail: boolean;
  trees: number;
}

export interface Block {
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  tint: Uint8Array;
  home: Int16Array;
  index: Uint32Array;
}
export interface Chunk extends Block {
  /** Parçanın ortası, karo köşesine göre; yarıçapı ve en yüksek çatısı. */
  at: [x: number, y: number, r: number, top: number];
  skirt: Float32Array;
  skirtIndex: Uint32Array;
}
export interface Strip {
  position: Float32Array;
  /** Eksenden uzaklık, yol boyunca metre, yolun yarı genişliği, yüzeyin türü (`FACE`). */
  road: Float32Array;
  /** Baştaki ve sondaki kavşağın kenarına kalan yol. */
  room: Float32Array;
}
export interface Line {
  /** `segments` içindeki ilk parça ve parça sayısı. */
  first: number;
  count: number;
  half: number;
  rank: number;
  oneway: boolean;
  lanes: number;
  /** Trafiğin hızı, m/s. */
  speed: number;
  deck: number;
  length: number;
}
export interface GroundTile {
  corner: P;
  size: number;
  chunks: Chunk[];
  far: Block | null;
  strip: Strip;
  green: Uint32Array;
  under: Uint32Array;
  over: Uint32Array;
  /** Yerden yükselen yol ve korkulukları. */
  raised: Strip & { index: Uint32Array };
  guard: { position: Float32Array; normal: Float32Array; index: Uint32Array };
  water: WaterTile;
  /** Suyun haritası: WET x WET göz, 1 su. */
  wet: Uint8Array;
  walls: Float32Array;
  wallGrid: Grid;
  segments: Float32Array;
  segmentLine: Uint16Array;
  roadGrid: Grid;
  lines: Line[];
  trees: Float32Array;
  /** x, y, z, yön */
  lamps: Float32Array;
  /** x, y, yön, tohum */
  parked: Float32Array;
  /** Yol kenarındaki eşya: x, y, yön, türü (`PROP`). Çarpınca devrilir. */
  props: Float32Array;
  /** Trafik ışığı olan yol uçları: çizgi numarası * 2 + uç, kavşağın yarıçapı. */
  signals: Float32Array;
  /** Ağaç gövdesi, lamba direği (boyu olmayan) ve park etmiş araba (boyunca çizgi). */
  posts: Float32Array;
  postGrid: Grid;
  names: string[];
  nameSegments: Float32Array;
  nameOf: Uint16Array;
  places: { name: string; x: number; y: number }[];
  /** Duvardaki dükkân tabelaları: yeri ve duvarın dışa bakan yönü. */
  signs: { name: string; x: number; y: number; nx: number; ny: number; tone: number }[];
}

/** Kaldırımdaki eşyalar. */
export const PROP = { light: 0, cross: 1, fifty: 2, thirty: 3, nopark: 4, bollard: 5, bin: 6, bench: 7, cat: 8, box: 9, cone: 10, yield: 11, seventy: 12, planter: 13 } as const;
export const WET = 512;
export const CHUNKS = 8;

/** Yüzey türleri; 1-6 arası şerit sayısıdır, iki yönlüyse 10 eklenir. */
export const FACE = { plain: 0, twoWay: 10, cobble: 21, walk: 30, path: 31, steps: 32, ballast: 33, tram: 34, busway: 35, runway: 36, dirt: 37, grass: 40, wood: 41, plaza: 42, graves: 43, pitch: 44 } as const;

interface Kind {
  rank: number;
  /** Tek yön ve iki yön genişliği, metre. */
  wide: [number, number];
  lanes: [number, number];
  walk: number;
  speed: number;
}
export const KINDS: Record<string, Kind> = {
  motorway: { rank: 7, wide: [11.8, 22], lanes: [3, 6], walk: 0, speed: 25 },
  trunk: { rank: 6, wide: [11.2, 20], lanes: [3, 6], walk: 1.4, speed: 21 },
  busway: { rank: 6, wide: [4.4, 8.4], lanes: [1, 2], walk: 0, speed: 16 },
  primary: { rank: 5, wide: [7.6, 13], lanes: [2, 4], walk: 2.8, speed: 15 },
  secondary: { rank: 4, wide: [7.2, 10], lanes: [2, 2], walk: 2.5, speed: 13 },
  tertiary: { rank: 3, wide: [6.4, 8], lanes: [2, 2], walk: 2.2, speed: 11 },
  minor: { rank: 2, wide: [4.8, 6], lanes: [1, 2], walk: 1.6, speed: 8 },
  service: { rank: 1, wide: [3.6, 4.4], lanes: [1, 1], walk: 0, speed: 5 },
  track: { rank: 0, wide: [3, 3], lanes: [1, 1], walk: 0, speed: 0 },
};
const NARROW = 5.4;

interface Way {
  points: number[];
  kind: string;
  rank: number;
  half: number;
  lanes: number;
  walk: number;
  oneway: boolean;
  speed: number;
  deck: number;
  face: number;
  /** Karo kenarında kesilmiş uçlar: komşu karoda sürer. */
  cut: [boolean, boolean];
  /** Uçtaki kavşağın yarıçapı; yoksa -1000. */
  room: [number, number];
}

function waysOf(tile: VectorTile, job: GroundJob, corner: P, size: number): Way[] {
  const out: Way[] = [];
  const add = (layer: string, pick: (p: Record<string, unknown>, long: number) => Omit<Way, "points" | "cut" | "deck" | "room"> | null) => {
    const source = tile.layers[layer];
    if (!source) return;
    const scale = size / source.extent;
    for (let i = 0; i < source.length; i++) {
      const f = source.feature(i);
      if (f.type !== 2) continue;
      for (const line of f.loadGeometry()) {
        let long = 0;
        for (let k = 1; k < line.length; k++) long += Math.hypot(line[k].x - line[k - 1].x, line[k].y - line[k - 1].y) * scale;
        const made = pick(f.properties, long);
        if (!made) continue;
        let points: number[] = [];
        let entered = false;
        const close = (cut: boolean) => {
          if (points.length > 2) {
            const global = points.map((v, k) => v + corner[k % 2] + job.base[k % 2]);
            const deck = deckOf(made.kind, global);
            // Komşu karodaki devamıyla arada çizgi kalmasın diye uç biraz uzatılır.
            const n = points.length;
            const reach = (i: number, j: number) => {
              const l = Math.hypot(points[i] - points[j], points[i + 1] - points[j + 1]) || 1;
              const [dx, dy] = [(points[i] - points[j]) / l, (points[i + 1] - points[j + 1]) / l];
              points[i] += dx * 0.7;
              points[i + 1] += dy * 0.7;
            };
            if (entered) reach(0, 2);
            if (cut) reach(n - 2, n - 4);
            out.push({ ...made, points: deck < 0 ? points : dense(points), cut: [entered, cut], deck, room: [-1000, -1000] });
          }
          points = [];
        };
        for (let k = 1; k < line.length; k++) {
          const part = clip(line[k - 1].x, line[k - 1].y, line[k].x, line[k].y, source.extent);
          if (!part) {
            close(true);
            continue;
          }
          const [ax, ay, bx, by, from, to] = part;
          if (from) close(true);
          if (!points.length) {
            points.push(ax * scale, -ay * scale);
            entered = from;
          }
          if (Math.hypot(bx - ax, by - ay) * scale > 0.3) points.push(bx * scale, -by * scale);
          if (to) close(true);
        }
        close(false);
      }
    }
  };
  add("transportation", (p, long) => {
    const kind = String(p.class);
    if (p.access === "no") return null;
    const under = p.brunnel === "tunnel";
    // Bina ya da meydan altından geçen kısa sokak yüzeyden sürer; uzun tünel çizilmez.
    if (under && (long > 90 || !(KINDS[kind]?.rank > 1))) return null;
    if (kind === "path") return { kind, rank: 0, half: p.subclass === "steps" ? 1.4 : 1.25, lanes: 0, walk: 0, oneway: false, speed: 0, face: p.subclass === "steps" ? FACE.steps : FACE.path };
    if (kind === "rail" || kind === "transit") {
      const tram = p.subclass === "tram";
      // Haliç'teki metro köprüsünün kendi modeli var; tünelden çıkan öteki hatlar yerde gider.
      if (p.brunnel === "bridge" && !tram) return null;
      return { kind, rank: 0, half: tram ? 1.5 : 1.9, lanes: 0, walk: 0, oneway: false, speed: 0, face: tram ? FACE.tram : FACE.ballast };
    }
    const k = KINDS[kind];
    if (!k) return null;
    const oneway = Number(p.oneway ?? 0) !== 0;
    const ramp = !!p.ramp;
    // Metrobüs yolunda şerit sayısı sıfırdır: trafik oraya girmez.
    const lanes = kind === "busway" ? 0 : ramp ? 1 : k.lanes[oneway ? 0 : 1];
    const face = kind === "busway" ? FACE.busway : kind === "track" ? FACE.dirt : k.rank < 2 ? FACE.cobble : lanes + (oneway ? 0 : FACE.twoWay);
    return { kind, rank: k.rank, half: (ramp ? NARROW : k.wide[oneway ? 0 : 1]) / 2, lanes, walk: k.walk, oneway, speed: ramp ? Math.min(k.speed, 12) : k.speed, face };
  });
  add("aeroway", (p) =>
    p.class === "runway" || p.class === "taxiway"
      ? { kind: String(p.class), rank: 0, half: p.class === "runway" ? 24 : 9, lanes: 0, walk: 0, oneway: false, speed: 0, face: p.class === "runway" ? FACE.runway : FACE.plain }
      : null,
  );
  return out.sort((a, b) => a.rank - b.rank);
}

/** Yolun köşelerini yuvarlatır: çizgi kırılmaz, şerit akar. Uçlar yerinde kalır. */
export function rounded(points: number[]): number[] {
  if (points.length < 6) return points;
  const out = points.slice(0, 2);
  for (let i = 2; i < points.length - 2; i += 2) {
    const [ax, ay, x, y, bx, by] = points.slice(i - 2, i + 4);
    const [p, q] = [Math.hypot(ax - x, ay - y), Math.hypot(bx - x, by - y)];
    const turn = Math.abs(Math.atan2((x - ax) * (by - y) - (y - ay) * (bx - x), (x - ax) * (bx - x) + (y - ay) * (by - y)));
    if (p < 0.2 || q < 0.2) continue;
    if (turn < 0.07) {
      out.push(x, y);
      continue;
    }
    // Eğri köşeden en çok 0,9 metre ayrılır; kavşak ve bina hesabı bozulmaz.
    const cut = Math.min(p * 0.48, q * 0.48, 1.8 / Math.sin(turn / 2), 14);
    const [sx, sy, ex, ey] = [x + ((ax - x) / p) * cut, y + ((ay - y) / p) * cut, x + ((bx - x) / q) * cut, y + ((by - y) / q) * cut];
    const n = Math.max(2, Math.min(7, Math.ceil(turn / 0.16)));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      out.push((1 - t) ** 2 * sx + 2 * t * (1 - t) * x + t * t * ex, (1 - t) ** 2 * sy + 2 * t * (1 - t) * y + t * t * ey);
    }
  }
  out.push(...points.slice(-2));
  return out;
}

/** Köprüdeki yol on metrede bir köşe alır ki rampanın eğrisini izlesin. */
function dense(points: number[]): number[] {
  const out = points.slice(0, 2);
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = points.slice(i - 2, i + 2);
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 10);
    for (let k = 1; k <= n; k++) out.push(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  }
  return out;
}

class Strips {
  position: number[] = [];
  road: number[] = [];
  room: number[] = [];

  vertex(x: number, y: number, z: number, side: number, along: number, half: number, face: number, r0 = 1000, r1 = 1000) {
    this.position.push(x, y, z);
    this.road.push(side, along, half, face);
    this.room.push(r0, r1);
    return this.position.length / 3 - 1;
  }

  /** Yol şeridi; köşelerde iki kenarın ortasından döner. `keep`: çizilecek parçalar. */
  ribbon(index: number[], { points, half, room }: Way, wide: number, face: number, z: (i: number) => number = () => 0, keep: (i: number) => boolean = () => true) {
    const n = points.length / 2;
    let long = 0;
    for (let i = 1; i < n; i++) long += Math.hypot(points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]);
    let along = 0;
    let last = -1;
    for (let i = 0; i < n; i++) {
      const [x, y] = [points[i * 2], points[i * 2 + 1]];
      const [px, py] = i ? [x - points[i * 2 - 2], y - points[i * 2 - 1]] : [0, 0];
      const [qx, qy] = i < n - 1 ? [points[i * 2 + 2] - x, points[i * 2 + 3] - y] : [0, 0];
      const [pl, ql] = [Math.hypot(px, py), Math.hypot(qx, qy)];
      along += pl;
      let [nx, ny] = [-(pl ? py / pl : 0) - (ql ? qy / ql : 0), (pl ? px / pl : 0) + (ql ? qx / ql : 0)];
      const l = Math.hypot(nx, ny);
      if (l < 0.3) [nx, ny] = pl ? [-py / pl, px / pl] : [-qy / ql, qx / ql];
      else {
        // Keskin dönüşte köşe uzayıp gitmesin.
        const k = pl && ql ? Math.min(1.6, 2 / l) / l : 1 / l;
        [nx, ny] = [nx * k, ny * k];
      }
      const [r0, r1] = [along - room[0], long - along - room[1]];
      const a = this.vertex(x + nx * wide, y + ny * wide, z(i), wide, along, half, face, r0, r1);
      this.vertex(x - nx * wide, y - ny * wide, z(i), -wide, along, half, face, r0, r1);
      if (last >= 0 && keep(i)) index.push(last, last + 1, a, last + 1, a + 1, a);
      last = a;
    }
  }

  disc(index: number[], x: number, y: number, r: number, half: number, face: number, sides: number) {
    const c = this.vertex(x, y, 0, 0, 0, half, face);
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      this.vertex(x + Math.cos(a) * r, y + Math.sin(a) * r, 0, r, 0, half, face);
      index.push(c, c + 1 + i, c + 1 + ((i + 1) % sides));
    }
  }

  /** Düz alan; doku yerin kendi metresinden gelir. */
  field(index: number[], rings: P[][], face: number) {
    const flat = rings.flat();
    const holes: number[] = [];
    let at = 0;
    for (const ring of rings.slice(0, -1)) holes.push((at += ring.length));
    const first = this.position.length / 3;
    for (const [x, y] of flat) this.vertex(x, y, 0, x, y, 0, face);
    for (const i of earcut(flat.flat(), holes)) index.push(first + i);
  }

  done(): Strip {
    return { position: new Float32Array(this.position), road: new Float32Array(this.road), room: new Float32Array(this.room) };
  }
}

/** Noktanın parçaya uzaklığı ve en yakın yerinin oranı. */
export function foot(s: ArrayLike<number>, i: number, x: number, y: number): [d: number, t: number] {
  const [ax, ay] = [s[i * 4], s[i * 4 + 1]];
  const [dx, dy] = [s[i * 4 + 2] - ax, s[i * 4 + 3] - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return [Math.hypot(x - ax - dx * t, y - ay - dy * t), t];
}

function blockOf(mesh: Mesh): Block {
  return {
    position: new Float32Array(mesh.position),
    normal: new Int8Array(mesh.normal),
    uv: new Float32Array(mesh.uv),
    tint: new Uint8Array(mesh.tint),
    home: new Int16Array(mesh.home),
    index: new Uint32Array(mesh.index),
  };
}

/** Uzaktaki bina: aynı renkte, tabanına oturan tek kutu. */
function distant(out: Mesh, ring: P[], from: Mesh, first: number, base: number, top: number) {
  let [best, long] = [0, 0];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l > long) [best, long] = [Math.atan2(q[1] - p[1], q[0] - p[0]), l];
  });
  const [c, s] = [Math.cos(best), Math.sin(best)];
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of ring) {
    const [u, v] = [x * c + y * s, -x * s + y * c];
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  // Kutu, girintili binadan geniş çıkar; biraz içeri çekilir.
  const [pu, pv] = [(u1 - u0) * 0.04, (v1 - v0) * 0.04];
  const at = (u: number, v: number): P => [u * c - v * s, u * s + v * c];
  const box = [at(u0 + pu, v0 + pv), at(u1 - pu, v0 + pv), at(u1 - pu, v1 - pv), at(u0 + pu, v1 - pv)];
  let roof = first;
  while (roof < from.position.length / 3 - 1 && (from.normal[roof * 4 + 3] < 1 || from.normal[roof * 4 + 3] > 2)) roof++;
  const tone = (i: number) => from.tint.slice(i * 4, i * 4 + 3);
  const seed = from.tint[first * 4 + 3] / 255;
  out.root = from.root;
  let along = 0;
  for (let i = 0; i < 4; i++) {
    const [p, q] = [box[i], box[(i + 1) % 4]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n: [number, number, number] = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l, 0];
    const bays = Math.max(1, Math.round(l / 3)) * 3;
    const wall = tone(first);
    const k = out.vertex(p[0], p[1], base, n, 0, along, base, wall, seed);
    out.vertex(q[0], q[1], base, n, 0, along + bays, base, wall, seed);
    out.vertex(q[0], q[1], top, n, 0, along + bays, top, wall, seed);
    out.vertex(p[0], p[1], top, n, 0, along, top, wall, seed);
    out.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    along += bays;
  }
  const k = out.position.length / 3;
  for (const [x, y] of box) out.vertex(x, y, top, [0, 0, 1], 2, x, y, tone(roof), seed);
  out.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
}

/** Su çokgenleri satır satır doldurulur: "burası deniz mi" tek bakışta bilinir. */
function flood(tile: VectorTile, size: number): Uint8Array {
  const out = new Uint8Array(WET * WET);
  const cell = size / WET;
  const layer = tile.layers.water;
  for (const { rings } of polygons(layer, size / (layer?.extent ?? 4096), (p) => p.class !== "swimming_pool" && p.brunnel !== "tunnel")) {
    const rows: number[][] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = ring[i][1] > ring[j][1] ? [ring[i], ring[j]] : [ring[j], ring[i]];
        for (let row = Math.max(0, Math.ceil(-a[1] / cell - 0.5)); row < WET && (row + 0.5) * cell < -b[1]; row++) {
          const y = -(row + 0.5) * cell;
          (rows[row] ??= []).push(a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]));
        }
      }
    }
    rows.forEach((xs, row) => {
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.max(0, Math.ceil(xs[i] / cell - 0.5));
        const to = Math.min(WET, Math.ceil(xs[i + 1] / cell - 0.5));
        if (to > from) out.fill(1, row * WET + from, row * WET + to);
      }
    });
  }
  return out;
}

/** Yolun her cinsinin inebileceği en dar yarı genişlik, metre. */
const LEAST = [0, 0, 1.7, 2.3, 2.7, 2.9, 3.6, 3.6];

/**
 * Haritada yolun genişliği yazmaz, cinsinden tahmin edilir. Eski mahallelerde sokak daha dardır: iki yandaki
 * binaların arasında gerçekten kalan yere indirilir, kaldırım da ona göre daralır.
 */
function fitRoads(ways: Way[], all: House[], size: number) {
  const rough: number[] = [];
  for (const { rings, properties } of all) {
    if (Number(properties.render_min_height ?? 0) > 2.6) continue;
    rings[0].forEach((p, i) => {
      const q = rings[0][(i + 1) % rings[0].length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) rough.push(p[0], p[1], q[0], q[1]);
    });
  }
  const grid = makeGrid(rough, size, () => 10);
  apart(ways, size);
  for (const w of ways) {
    if (w.rank < 1 || w.deck >= 0) continue;
    const gaps: number[] = [];
    for (let i = 2; i < w.points.length; i += 2) {
      const [ax, ay, bx, by] = w.points.slice(i - 2, i + 2);
      const l = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(l / 5));
      for (let k = 0; k < n; k++) {
        const [x, y] = [ax + ((bx - ax) * (k + 0.5)) / n, ay + ((by - ay) * (k + 0.5)) / n];
        let near = 10;
        look(grid, x, y, (e) => (near = Math.min(near, foot(rough, e, x, y)[0])));
        gaps.push(near);
      }
    }
    gaps.sort((a, b) => a - b);
    // Tek bir çıkıntı bütün sokağı daraltmaz; o bina geri çekilir.
    const room = gaps[Math.floor(gaps.length * 0.22)] ?? 10;
    const half = Math.min(w.half, Math.max(Math.min(LEAST[w.rank], w.half), room - 0.25));
    w.walk = Math.min(w.walk, Math.max(w.walk && 0.3, room - half - 0.05));
    if (half < w.half - 0.05) {
      w.half = half;
      const lanes = Math.max(1, Math.min(w.lanes, Math.floor((half * 2) / 2.5)));
      if (w.lanes && w.face < FACE.walk) {
        w.lanes = w.oneway ? lanes : Math.max(2, lanes - (lanes % 2));
        w.face = w.rank < 2 ? FACE.plain : w.lanes + (w.oneway ? 0 : FACE.twoWay);
      }
    }
  }
}

/** Yan yana giden yollar (bölünmüş yol, yan yol, metrobüs) birbirinin üstüne çizilmez: aradaki yeri paylaşırlar. */
function apart(ways: Way[], size: number) {
  const segments: number[] = [];
  const owner: number[] = [];
  ways.forEach((w, k) => {
    if (w.rank < 2) return;
    for (let i = 2; i < w.points.length; i += 2) {
      segments.push(...w.points.slice(i - 2, i + 2));
      owner.push(k);
    }
  });
  const grid = makeGrid(segments, size, () => 24);
  const limit = ways.map((w, k) => {
    if (w.rank < 3) return w.half;
    const rooms: number[] = [];
    let count = 0;
    for (let i = 2; i < w.points.length; i += 2) {
      const [ax, ay, bx, by] = w.points.slice(i - 2, i + 2);
      const l = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(l / 14));
      for (let q = 0; q < n; q++) {
        const [x, y] = [ax + ((bx - ax) * (q + 0.5)) / n, ay + ((by - ay) * (q + 0.5)) / n];
        let room = w.half;
        count++;
        look(grid, x, y, (e) => {
          const o = owner[e];
          if (o === k) return;
          const [d] = foot(segments, e, x, y);
          const [ox, oy] = [segments[e * 4 + 2] - segments[e * 4], segments[e * 4 + 3] - segments[e * 4 + 1]];
          // Birleşen bağlantı yolu uca doğru yaklaşır; yalnız gerçekten koşut giden sayılır.
          if (d < 3 || Math.abs((ox * (bx - ax) + oy * (by - ay)) / (l * Math.hypot(ox, oy) || 1)) < 0.985) return;
          room = Math.min(room, ((d - 0.4) * w.half) / (w.half + ways[o].half));
        });
        if (room < w.half) rooms.push(room);
      }
    }
    if (rooms.length < count * 0.4) return w.half;
    rooms.sort((a, b) => a - b);
    return Math.max(Math.min(w.half, LEAST[w.rank] * 0.85), rooms[Math.floor(rooms.length * 0.3)]);
  });
  ways.forEach((w, k) => (w.half = limit[k]));
}

/** Halkanın bir doğrunun yalnız bir yanında kalan bölümü. */
function slice(ring: P[], nx: number, ny: number, c: number): P[] {
  const out: P[] = [];
  ring.forEach((q, i) => {
    const p = ring[(i + ring.length - 1) % ring.length];
    const [a, b] = [p[0] * nx + p[1] * ny - c, q[0] * nx + q[1] * ny - c];
    if (a >= 0 !== b >= 0) out.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
    if (b >= 0) out.push(q);
  });
  return out;
}
const middle = (ring: P[]): P => [ring.reduce((sum, p) => sum + p[0], 0) / ring.length, ring.reduce((sum, p) => sum + p[1], 0) / ring.length];

/**
 * Araba yolunda bina durmaz. İçinden yol geçen bina o yolun iki yanına ayrılır; köşesi taşan geri çekilir.
 * Rengi değişmesin diye parçalar binanın eski merkezini anahtar taşır.
 */
function makeWay(house: House, segments: number[], owner: number[], lines: Line[], grid: Grid): House[] {
  const near = new Set<number>();
  const ring = house.rings[0];
  const gather = (x: number, y: number) => look(grid, x, y, (i) => lines[owner[i]].rank > 1 && lines[owner[i]].deck < 0 && near.add(i));
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 12);
    for (let k = 0; k < n; k++) gather(p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n);
  });
  gather(...house.center);
  if (!near.size) return [house];
  const key = house.key ?? house.center;

  let pieces: P[][] = [ring];
  for (const i of near) {
    const [ax, ay, bx, by] = segments.slice(i * 4, i * 4 + 4);
    const l = Math.hypot(bx - ax, by - ay);
    if (l < 0.5) continue;
    pieces = pieces.flatMap((piece) => {
      let within = 0;
      const n = Math.ceil(l / 1.5);
      for (let k = 0; k <= n; k++) if (inside([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n], [piece])) within += 1.5;
      if (within < 3) return [piece];
      const [nx, ny] = [-(by - ay) / l, (bx - ax) / l];
      const [c, wide] = [ax * nx + ay * ny, lines[owner[i]].half + 0.3];
      return [slice(piece, nx, ny, c + wide), slice(piece, -nx, -ny, -c + wide)].filter((r) => r.length > 2 && area(r) > 14);
    });
  }
  const whole = pieces.length === 1 && pieces[0] === ring;
  const out: House[] = [];
  for (const piece of pieces) {
    let moved = false;
    const bent: P[] = [];
    const deep = (x: number, y: number): [number, number, number] | null => {
      let worst: [number, number, number] | null = null;
      for (const i of near) {
        const [d, t] = foot(segments, i, x, y);
        const over = lines[owner[i]].half + 0.18 - d;
        if (over > (worst?.[2] ?? 0.02)) worst = [segments[i * 4] + (segments[i * 4 + 2] - segments[i * 4]) * t, segments[i * 4 + 1] + (segments[i * 4 + 3] - segments[i * 4 + 1]) * t, over];
      }
      return worst;
    };
    const [mx, my] = middle(piece);
    const pushed = (p: P): P => {
      let [x, y] = p;
      for (let tries = 0; tries < 3; tries++) {
        const hit = deep(x, y);
        if (!hit) break;
        moved = true;
        let [dx, dy] = [x - hit[0], y - hit[1]];
        const d = Math.hypot(dx, dy);
        if (d < 0.05) [dx, dy] = [mx - x, my - y];
        // Binanın gövdesi hangi yandaysa köşe o yana çekilir.
        else if (dx * (mx - hit[0]) + dy * (my - hit[1]) < 0) [dx, dy] = [-dx, -dy];
        const l = Math.hypot(dx, dy) || 1;
        const k = hit[2] + (dx * (x - hit[0]) + dy * (y - hit[1]) < 0 ? 2 * d : 0);
        [x, y] = [x + (dx / l) * k, y + (dy / l) * k];
      }
      return [x, y];
    };
    piece.forEach((p, i) => {
      bent.push(pushed(p));
      // Uzun duvar yola ortasından taşıyorsa orada da kırılır.
      const q = piece[(i + 1) % piece.length];
      const n = Math.floor(Math.hypot(q[0] - p[0], q[1] - p[1]) / 3.5);
      for (let k = 1; k < n; k++) {
        const m: P = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n];
        if (deep(...m)) bent.push(pushed(m));
      }
    });
    if (!moved && whole) return [house];
    const size = area(bent);
    if (size < 12 || size < area(piece) * 0.3) continue;
    out.push({ rings: whole ? [bent, ...house.rings.slice(1)] : [bent], properties: house.properties, center: middle(bent), area: size, key });
  }
  return out;
}

/** Tabelası olmayan yerler. */
const MUTE = /^(bus|railway|entrance|gate|parking|motorcycle_parking|bicycle.*|bollard|toilets|waste_basket|recycling|drinking_water|atm|telephone|aerialway|ferry_terminal|cycle_barrier|lift_gate|stile|toll_booth|swimming.*|playground|park|garden|cemetery|place_of_worship|monument|castle|harbor|office|artwork|picnic_site|shelter|dog_park|pitch|stadium|basin)$/;

/** Karodaki gerçek mekân adları en yakın duvara asılır; aynı duvarda üst üste binmez. */
function shopSigns(tile: VectorTile, size: number, walls: number[], wallGrid: Grid, roadGrid: Grid): GroundTile["signs"] {
  const out: GroundTile["signs"] = [];
  const layer = tile.layers.poi;
  const taken = new Map<number, number[]>();
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer!.feature(i);
    const name = String(f.properties["name:tr"] ?? f.properties.name ?? "").trim();
    if (f.type !== 1 || name.length < 3 || name.length > 26 || MUTE.test(String(f.properties.class))) continue;
    const [[p]] = f.loadGeometry();
    const [x, y] = [(p.x * size) / layer!.extent, (-p.y * size) / layer!.extent];
    if (x < 0 || x > size || y > 0 || y < -size) continue;
    // Mekân noktası çoğu zaman binanın içindedir: sokağa bakan en yakın duvar aranır.
    const found: [d: number, wall: number, t: number][] = [];
    const seen = new Set<number>();
    for (const [ox, oy] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]])
      look(wallGrid, x + ox, y + oy, (w) => {
        if (seen.has(w)) return;
        seen.add(w);
        const [d, t] = foot(walls, w, x, y);
        if (d < 14) found.push([d, w, t]);
      });
    found.sort((a, b) => a[0] - b[0]);
    for (const [, w, t] of found.slice(0, 5)) {
      const [ax, ay, bx, by] = walls.slice(w * 4, w * 4 + 4);
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 4.6) continue;
      const at = Math.min(l - 2.3, Math.max(2.3, t * l));
      const [nx, ny] = [(by - ay) / l, -(bx - ax) / l];
      const [sx, sy] = [ax + ((bx - ax) * at) / l, ay + ((by - ay) * at) / l];
      const others = taken.get(w) ?? [];
      if (others.some((o) => Math.abs(o - at) < 4.9)) continue;
      let street = false;
      look(roadGrid, sx + nx * 6, sy + ny * 6, () => (street = true));
      if (!street) continue;
      // Bitişik binanın duvarına bakan yüz sokağa bakmıyordur.
      let blocked = false;
      look(wallGrid, sx + nx * 2.4, sy + ny * 2.4, (o) => (blocked ||= o !== w && foot(walls, o, sx + nx * 2.4, sy + ny * 2.4)[0] < 1.6));
      if (blocked) continue;
      taken.set(w, [...others, at]);
      out.push({ name, x: sx, y: sy, nx, ny, tone: hash(sx, sy) });
      break;
    }
  }
  return out;
}

export function buildGround(tile: VectorTile, job: GroundJob, corner: P, size: number): GroundTile {
  // --- Yollar önce: binalar yola göre yerini bilir
  const ways = job.detail ? waysOf(tile, job, corner, size) : [];
  for (const w of ways) if (w.deck < 0 && w.rank > 0) w.points = rounded(w.points);
  const all = [...houses(tile, job, corner, size, true)];
  if (job.detail) fitRoads(ways, all, size);
  const roads = ways.filter((w) => w.rank > 0);
  const segments: number[] = [];
  const segmentLine: number[] = [];
  const lines: Line[] = roads.map((w, k) => {
    const first = segments.length / 4;
    let length = 0;
    for (let i = 2; i < w.points.length; i += 2) {
      segments.push(w.points[i - 2], w.points[i - 1], w.points[i], w.points[i + 1]);
      segmentLine.push(k);
      length += Math.hypot(w.points[i] - w.points[i - 2], w.points[i + 1] - w.points[i - 1]);
    }
    return { first, count: segments.length / 4 - first, half: w.half, rank: w.rank, oneway: w.oneway, lanes: w.lanes, speed: w.speed, deck: w.deck, length };
  });
  const roadGrid = makeGrid(segments, size, (i) => lines[segmentLine[i]].half + 4);

  // --- Binalar: karo sekize sekiz parçaya bölünür, görünmeyen parça çizilmez
  const plots = new Map<number, Plot & { top: number }>();
  const distance = new Mesh();
  const scratch: Plot = { mesh: new Mesh(), skirt: [], skirtIndex: [] };
  const walls: number[] = [];
  const step = size / CHUNKS;
  const settled = job.detail ? all.flatMap((h) => makeWay(h, segments, segmentLine, lines, roadGrid)) : all;
  for (const house of settled) {
    const [cx, cy] = house.center;
    let plot: Plot & { top?: number } = scratch;
    if (job.detail) {
      const key = Math.min(CHUNKS - 1, Math.max(0, Math.floor(-cy / step))) * CHUNKS + Math.min(CHUNKS - 1, Math.max(0, Math.floor(cx / step)));
      plot = plots.get(key) ?? { mesh: new Mesh(), skirt: [], skirtIndex: [], top: 0 };
      plots.set(key, plot as Plot & { top: number });
    } else for (const list of Object.values(scratch.mesh)) if (list !== scratch.mesh.root) list.length = 0;
    const first = plot.mesh.position.length / 3;
    const [base, top] = raise(plot, house, corner, size);
    if (plot.top !== undefined) plot.top = Math.max(plot.top, top + 5);
    if (house.area > 80 && top > 6) distant(distance, house.rings[0], plot.mesh, first, base, top);
    if (!job.detail || base > 2.6 || top < 0.8) continue;
    const ring = house.rings[0];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) walls.push(p[0], p[1], q[0], q[1]);
    });
  }
  const wallGrid = makeGrid(walls, size, () => 4);

  const strips = new Strips();
  const [green, under, over] = [[], [], []] as number[][];
  const fields: [layer: string, wanted: (p: Record<string, unknown>) => boolean, face: number, into: number[]][] = [
    ["landcover", (p) => p.class === "grass" || p.class === "farmland", FACE.grass, green],
    ["landcover", (p) => p.class === "wood", FACE.wood, green],
    ["landuse", (p) => p.class === "cemetery", FACE.graves, green],
    ["landuse", (p) => p.class === "pitch" || p.class === "stadium", FACE.pitch, green],
    ["transportation", (p) => p.class === "path" || p.class === "pier", FACE.plaza, under],
  ];
  if (job.detail)
    for (const [name, wanted, face, into] of fields) {
      const layer = tile.layers[name];
      for (const { rings } of polygons(layer, size / (layer?.extent ?? 4096), wanted)) strips.field(into, rings, face);
    }

  // Kavşaklar: çizgiler orada biter, geçitler oradan başlar.
  const discs: [number, number, number][] = [];
  roads.forEach((w, k) => {
    for (const end of [0, 1] as const) {
      if (w.cut[end] || w.rank < 3) continue;
      const [x, y] = end ? w.points.slice(-2) : w.points;
      let [arms, wide] = [1, 0];
      const seen = new Set<number>();
      look(roadGrid, x, y, (i) => {
        const j = segmentLine[i];
        if (j === k || seen.has(j) || lines[j].rank < Math.min(4, w.rank)) return;
        const [d, t] = foot(segments, i, x, y);
        if (d > 1.4) return;
        seen.add(j);
        const last = lines[j].first + lines[j].count - 1;
        const [l] = [Math.hypot(segments[i * 4 + 2] - segments[i * 4], segments[i * 4 + 3] - segments[i * 4 + 1])];
        const tip = (i === lines[j].first && t * l < 2) || (i === last && (1 - t) * l < 2);
        arms += tip ? 1 : 2;
        wide = Math.max(wide, lines[j].half);
      });
      if (arms < 3) continue;
      w.room[end] = wide;
      const r = Math.max(wide, w.half) + 0.4;
      if (w.deck < 0 && !discs.some((c) => Math.hypot(c[0] - x, c[1] - y) < 4 && c[2] >= r)) discs.push([x, y, r]);
    }
  });

  const heights = (w: Way): number[] | null => {
    if (w.deck < 0) return null;
    const out: number[] = [];
    for (let i = 0; i < w.points.length; i += 2) out.push(lift(DECKS[w.deck], w.points[i] + corner[0] + job.base[0], w.points[i + 1] + corner[1] + job.base[1]));
    return out;
  };
  const tall = ways.map(heights);
  const onGround = (k: number) => (i: number) => !tall[k] || Math.max(tall[k]![i], tall[k]![i - 1]) < 0.03;
  const caps = (w: Way, into: number[], r: number, face: number) => {
    for (const end of [0, 1]) if (!w.cut[end]) strips.disc(into, w.points[end ? w.points.length - 2 : 0], w.points[end ? w.points.length - 1 : 1], r, w.half, face, w.rank > 2 ? 14 : 8);
  };
  ways.forEach((w) => {
    if (!w.walk || w.deck >= 0) return;
    strips.ribbon(under, w, w.half + w.walk, FACE.walk);
    caps(w, under, w.half + w.walk, FACE.walk);
  });
  ways.forEach((w, k) => {
    if (w.rank > 1 && w.deck < 0) caps(w, over, w.half, w.face === FACE.cobble ? FACE.cobble : FACE.plain);
    strips.ribbon(over, w, w.half, w.face, () => 0, onGround(k));
  });
  for (const [x, y, r] of discs) strips.disc(over, x, y, r, r, FACE.plain, 18);

  // --- Köprü üstü: yol, tabliyenin yanı ve korkuluk
  const high = new Strips();
  const highIndex: number[] = [];
  const guard = { position: [] as number[], normal: [] as number[], index: [] as number[] };
  const lifted = ways.map((w, k) => ({ w, z: tall[k]! })).filter(({ z }) => z);
  const onOther = (x: number, y: number, self: Way) =>
    lifted.some(({ w }) => {
      if (w === self) return false;
      for (let i = 2; i < w.points.length; i += 2) if (foot([w.points[i - 2], w.points[i - 1], w.points[i], w.points[i + 1]], 0, x, y)[0] < w.half - 0.2) return true;
      return false;
    });
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]) => {
    const k = guard.position.length / 3;
    guard.position.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) guard.normal.push(...n);
    guard.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  lifted.forEach(({ w, z }, order) => {
    const up = 0.32 + order * 0.012;
    high.ribbon(highIndex, w, w.half, w.face, (i) => z[i] + (z[i] > 0.03 ? up : 0.02), (i) => Math.max(z[i], z[i - 1]) >= 0.03);
    if (w.rank === 0) return;
    let travelled = 0;
    for (let i = 1; i < z.length; i++) {
      const [ax, ay, bx, by] = w.points.slice(i * 2 - 2, i * 2 + 2);
      const l = Math.hypot(bx - ax, by - ay);
      travelled += l;
      if (Math.max(z[i], z[i - 1]) < 0.4 || l < 0.05) continue;
      const [nx, ny] = [-(by - ay) / l, (bx - ax) / l];
      // Alçakta toprak dolgu, yüksekte ince tabliye ve ayaklar.
      const under = (h: number) => (h < 7 ? -0.1 : h - 2.6);
      for (const s of [1, -1]) {
        const out = (w.half + 0.35) * s;
        const [mx, my] = [(ax + bx) / 2 + nx * out, (ay + by) / 2 + ny * out];
        if (onOther(mx, my, w)) continue;
        const at = (x: number, y: number, side: number, h: number) => [x + nx * side, y + ny * side, h];
        const [n, back] = [[nx * s, ny * s, 0], [-nx * s, -ny * s, 0]];
        quad(at(ax, ay, out, under(z[i - 1])), at(bx, by, out, under(z[i])), at(bx, by, out, z[i] + 1.15), at(ax, ay, out, z[i - 1] + 1.15), n);
        quad(at(ax, ay, out - 0.3 * s, z[i - 1]), at(bx, by, out - 0.3 * s, z[i]), at(bx, by, out - 0.3 * s, z[i] + 1.15), at(ax, ay, out - 0.3 * s, z[i - 1] + 1.15), back);
        quad(at(ax, ay, out - 0.3 * s, z[i - 1] + 1.15), at(bx, by, out - 0.3 * s, z[i] + 1.15), at(bx, by, out, z[i] + 1.15), at(ax, ay, out, z[i - 1] + 1.15), [0, 0, 1]);
      }
      if (z[i] >= 7) quad([ax - nx * w.half, ay - ny * w.half, z[i - 1] - 2.6], [bx - nx * w.half, by - ny * w.half, z[i] - 2.6], [bx + nx * w.half, by + ny * w.half, z[i] - 2.6], [ax + nx * w.half, ay + ny * w.half, z[i - 1] - 2.6], [0, 0, -1]);
      // Orta açıklığı köprünün kuleleri taşır; ayaklar yalnız rampada.
      const { flat, ramp, x, y, turn } = DECKS[w.deck];
      const a = (turn * Math.PI) / 180;
      const along = Math.abs((bx + corner[0] + job.base[0] - x) * Math.cos(a) + (by + corner[1] + job.base[1] - y) * Math.sin(a));
      if (z[i] >= 7 && ramp > 100 && along > flat && Math.floor(travelled / 50) !== Math.floor((travelled - l) / 50)) {
        const [tx, ty] = [(bx - ax) / l, (by - ay) / l];
        const box = [[-1.1, -w.half * 0.7], [1.1, -w.half * 0.7], [1.1, w.half * 0.7], [-1.1, w.half * 0.7]].map(([u, v]) => [bx + tx * u + nx * v, by + ty * u + ny * v]);
        box.forEach((p, e) => {
          const q = box[(e + 1) % 4];
          const e1 = Math.hypot(q[0] - p[0], q[1] - p[1]);
          quad([...p, 0], [...q, 0], [...q, z[i] - 2.6], [...p, z[i] - 2.6], [(q[1] - p[1]) / e1, -(q[0] - p[0]) / e1, 0]);
        });
      }
    }
  });

  // --- Yol kenarı
  const wet = flood(tile, size);
  const soaked = (x: number, y: number) => wet[Math.min(WET - 1, Math.max(0, Math.floor((-y / size) * WET))) * WET + Math.min(WET - 1, Math.max(0, Math.floor((x / size) * WET)))] === 1;
  const clear = (x: number, y: number, self: number, wall: number, road: number) => {
    if (x < 0 || y > 0 || x > size || y < -size || soaked(x, y)) return false;
    let free = true;
    look(wallGrid, x, y, (i) => (free &&= foot(walls, i, x, y)[0] > wall));
    if (free) look(roadGrid, x, y, (i) => (free &&= segmentLine[i] === self || foot(segments, i, x, y)[0] > lines[segmentLine[i]].half + road));
    return free;
  };
  const [lamps, parked, planted, props, signals] = [[], [], [], [], []] as number[][];
  roads.forEach((w, k) => {
    const place = (gap: number, from: number, visit: (x: number, y: number, a: number, n: number, z: number) => void) => {
      let left = from;
      let n = 0;
      for (let i = 2; i < w.points.length; i += 2) {
        const [ax, ay, bx, by] = w.points.slice(i - 2, i + 2);
        const l = Math.hypot(bx - ax, by - ay);
        for (; left < l; left += gap) {
          const z = tall[ways.indexOf(w)];
          visit(ax + ((bx - ax) * left) / l, ay + ((by - ay) * left) / l, Math.atan2(by - ay, bx - ax), n++, z ? z[i / 2] : 0);
        }
        left -= l;
      }
    };
    const beside = (x: number, y: number, a: number, side: number): P => [x - Math.sin(a) * side, y + Math.cos(a) * side];
    if (w.rank >= 3 && w.kind !== "busway")
      place(w.rank > 5 ? 42 : 34, 14, (x, y, a, n, z) => {
        const s = n % 2 || w.oneway ? -1 : 1;
        const p = beside(x, y, a, s * (w.half + (z > 0.4 ? 0.2 : 0.7)));
        if (z > 0.4 || clear(...p, k, 0.8, 0.5)) lamps.push(...p, z, a + (s < 0 ? Math.PI / 2 : -Math.PI / 2));
      });
    if (w.deck >= 0) return;
    if (w.rank < 7 && w.kind !== "busway") {
      const long = lines[k].length;
      const put = (p: P, a: number, kind: number, wall = 0.5) => clear(...p, k, wall, 0.45) && props.push(...p, a, kind);
      /** Yolun başından `s` metre ötesi. */
      const spot = (s: number): [number, number, number] => {
        let left = s;
        for (let i = 2; i < w.points.length; i += 2) {
          const [ax, ay, bx, by] = w.points.slice(i - 2, i + 2);
          const l = Math.hypot(bx - ax, by - ay);
          if (left <= l || i === w.points.length - 2) return [ax + ((bx - ax) * left) / l, ay + ((by - ay) * left) / l, Math.atan2(by - ay, bx - ax)];
          left -= l;
        }
        return [w.points[0], w.points[1], 0];
      };
      // Kavşak ağzı: geniş yolda ışık, ara caddede yaya geçidi levhası. Levha gelen sürücüye bakar.
      for (const end of [0, 1] as const) {
        if (w.room[end] < 0 || (w.oneway && !end) || long < Math.max(0, w.room[0]) + Math.max(0, w.room[1]) + 26) continue;
        const [x, y, a] = spot(end ? long - w.room[1] - 5.2 : w.room[0] + 5.2);
        const s = end ? -1 : 1;
        const face = end ? a + Math.PI : a;
        const p = beside(x, y, a, s * (w.half + 0.55));
        if (w.rank >= 4) {
          if (put(p, face, PROP.light)) signals.push(k * 2 + end, w.room[end]);
        } else if (w.half > 3) put(p, face, PROP.cross);
      }
      if (w.rank === 2 && w.walk && long > 40) {
        // Dar sokağın başında dubalar: araba kaldırıma çıkmasın.
        for (const end of [0, 1]) for (const s of [1, -1]) if (!w.cut[end] && hash(w.points[0] + end, w.points[1] + s) < 0.6)
          for (let n = 0; n < 5; n++) {
            const [x, y, a] = spot(end ? long - 9 - n * 1.7 : 9 + n * 1.7);
            put(beside(x, y, a, s * (w.half + 0.32)), a, PROP.bollard, 0.35);
          }
      }
      if (w.rank >= 3 && long > 90) {
        for (const s of w.oneway ? [-1] : [-1, 1]) {
          const [x, y, a] = spot(s < 0 ? 34 : long - 34);
          put(beside(x, y, a, s * (w.half + 0.55)), s < 0 ? a + Math.PI : a, w.rank === 3 ? PROP.thirty : w.rank > 5 ? PROP.seventy : PROP.fifty);
        }
      }
      if (w.walk)
        place(13, 21, (x, y, a) => {
          for (const s of [-1, 1]) {
            const roll = hash(x * 0.77 + s * 3.1, y * 1.31);
            const kind = roll < 0.09 ? PROP.bin : roll < 0.15 ? PROP.nopark : roll < 0.185 ? PROP.box : roll < 0.225 ? PROP.cat : roll < 0.27 && w.walk > 2.4 ? PROP.bench : roll < 0.31 && w.walk > 2 ? PROP.planter : -1;
            if (kind < 0) continue;
            // Levha yol kenarında, bank ve pano duvar dibinde durur.
            const out = kind === PROP.nopark || kind === PROP.bin ? 0.5 : Math.max(0.7, w.walk - 0.55);
            put(beside(x, y, a, s * (w.half + out)), kind === PROP.nopark ? (s < 0 ? a + Math.PI : a) : a + (s < 0 ? Math.PI / 2 : -Math.PI / 2), kind, kind === PROP.box || kind === PROP.bench ? 0.3 : 0.45);
          }
        });
    }
    if (w.rank >= 3 && w.rank < 7 && w.walk)
      place(17, 9, (x, y, a) => {
        for (const s of w.oneway ? [-1] : [-1, 1]) {
          const p = beside(x, y, a, s * (w.half + w.walk * 0.62));
          const roll = hash(p[0], p[1]);
          if (roll < 0.62 && clear(...p, k, 2.4, 1.2)) planted.push(...p, 0.62 + roll * 0.55, 0);
        }
      });
    if (w.rank >= 2 && w.rank <= 4 && lines[k].length > 30) {
      const busy = [0, 0, 0.52, 0.42, 0.2][w.rank];
      place(5.7, 11, (x, y, a, n) => {
        if ((n + 2) * 5.7 + 11 > lines[k].length) return;
        for (const s of [-1, 1]) {
          // Dar sokakta park eden araba tamamen kaldırıma çıkar; geniş yolda yarısı yoldadır.
          const p = beside(x, y, a, s * (w.half + (w.half < 2.9 ? 1 : 0.6)));
          const roll = hash(p[0] * 1.3, p[1] * 0.7);
          // Boş yerler de öbek öbek olur: garaj ağzı, dükkân önü.
          if (roll > busy * (hash(Math.floor(p[0] / 40), Math.floor(p[1] / 40)) < 0.3 ? 0.35 : 1.25)) continue;
          const [c, d] = [Math.cos(a) * 1.5, Math.sin(a) * 1.5];
          if (clear(p[0] + c, p[1] + d, k, 1.15, 0.9) && clear(p[0] - c, p[1] - d, k, 1.15, 0.9)) parked.push(...p, a + (s > 0 && !w.oneway ? Math.PI : 0) + (roll - 0.25) * 0.09, hash(p[1], p[0]));
        }
      });
    }
  });
  const trees = job.detail ? plantTrees(tile, size, job.trees) : new Float32Array(0);
  const wild: number[] = [];
  for (let i = 0; i < trees.length; i += 4) if (clear(trees[i], trees[i + 1], -1, 1.2, 1)) wild.push(...trees.subarray(i, i + 4));

  const upright = [...wild, ...planted];
  const posts: number[] = [];
  for (let i = 0; i < upright.length; i += 4) posts.push(upright[i], upright[i + 1], upright[i], upright[i + 1]);
  for (let i = 0; i < lamps.length; i += 4) if (lamps[i + 2] < 0.3) posts.push(lamps[i], lamps[i + 1], lamps[i], lamps[i + 1]);
  for (let i = 0; i < parked.length; i += 4) {
    const [x, y, dx, dy] = [parked[i], parked[i + 1], Math.cos(parked[i + 2]) * 1.35, Math.sin(parked[i + 2]) * 1.35];
    posts.push(x - dx, y - dy, x + dx, y + dy);
  }

  // --- Adlar
  const names: string[] = [];
  const known = new Map<string, number>();
  const [nameSegments, nameOf] = [[], []] as number[][];
  const signs = job.detail ? tile.layers.transportation_name : undefined;
  for (let i = 0; i < (signs?.length ?? 0); i++) {
    const f = signs!.feature(i);
    const name = String(f.properties.name ?? "");
    if (f.type !== 2 || !name || !(String(f.properties.class) in KINDS)) continue;
    if (!known.has(name)) known.set(name, names.push(name) - 1);
    const s = size / signs!.extent;
    for (const line of f.loadGeometry()) for (let k = 1; k < line.length; k++) {
      nameSegments.push(line[k - 1].x * s, -line[k - 1].y * s, line[k].x * s, -line[k].y * s);
      nameOf.push(known.get(name)!);
    }
  }
  const places: GroundTile["places"] = [];
  const spots = tile.layers.place;
  for (let i = 0; i < (spots?.length ?? 0); i++) {
    const f = spots!.feature(i);
    if (f.type !== 1 || !/^(neighbourhood|quarter|suburb)$/.test(String(f.properties.class)) || !f.properties.name) continue;
    const [[p]] = f.loadGeometry();
    places.push({ name: String(f.properties.name), x: (p.x * size) / spots!.extent, y: (-p.y * size) / spots!.extent });
  }

  return {
    signs: job.detail ? shopSigns(tile, size, walls, wallGrid, roadGrid) : [],
    corner,
    size,
    chunks: [...plots].map(([key, { mesh, skirt, skirtIndex, top }]) => ({
      ...blockOf(mesh),
      at: [((key % CHUNKS) + 0.5) * step, -(Math.floor(key / CHUNKS) + 0.5) * step, step * 0.85, top],
      skirt: new Float32Array(skirt),
      skirtIndex: new Uint32Array(skirtIndex),
    })),
    far: distance.index.length ? blockOf(distance) : null,
    strip: strips.done(),
    green: new Uint32Array(green),
    under: new Uint32Array(under),
    over: new Uint32Array(over),
    raised: { ...high.done(), index: new Uint32Array(highIndex) },
    guard: { position: new Float32Array(guard.position), normal: new Float32Array(guard.normal), index: new Uint32Array(guard.index) },
    water: buildWater(tile, corner, size),
    wet,
    walls: new Float32Array(walls),
    wallGrid,
    segments: new Float32Array(segments),
    segmentLine: new Uint16Array(segmentLine),
    roadGrid,
    lines,
    trees: new Float32Array(upright),
    lamps: new Float32Array(lamps),
    props: new Float32Array(props),
    signals: new Float32Array(signals),
    parked: new Float32Array(parked),
    posts: new Float32Array(posts),
    postGrid: makeGrid(posts, size, () => 3),
    names,
    nameSegments: new Float32Array(nameSegments),
    nameOf: new Uint16Array(nameOf),
    places,
  };
}
