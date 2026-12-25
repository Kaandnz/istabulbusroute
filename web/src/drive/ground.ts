/**
 * Karodan sürülebilir zemin: yol, kaldırım, şerit çizgisi, park, ray; duvarların çarpışma ızgarası; yol
 * kenarındaki lamba, ağaç ve park etmiş araba. Ayrı iş parçacığında çalışır, Three.js gerektirmez.
 */
import { balconies, dressHouse, type Quarter, type Skin, shopOf } from "./quarter.ts";
import type { VectorTile } from "@mapbox/vector-tile";
import earcut from "earcut";
import { area, buildWater, hash, type House, houses, inside, Mesh, type P, plantTrees, type Plot, polygons, raise, type WaterTile } from "../alive/city/build.ts";
import { clip } from "../engine/streets.ts";
import { DECKS, deckOf, lift } from "./decks.ts";
import { buildEdges, type Edges } from "./edges.ts";
import { foot, type Grid, look, makeGrid } from "./grid.ts";
import { charted, lengthOf, match, riseAt, type Real, type RealWay, split, stopsOn, walk } from "./real.ts";

export { foot };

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
  /** Ham veriden gerçek şerit, yüzey, geçit ve ışıklar; inemediyse hepsi tahmin edilir. */
  real?: Real;
  /** Semtin bina türleri; varsa binalar o mimariyle kurulur. */
  quarter?: Quarter;
  /** Sitenin kökü; veri parçaları oradan iner. */
  home?: string;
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
  /** Köşelerinin yerden yüksekliği (parça sayısı + 1); yerdeki yolda yoktur. */
  rise?: number[];
  /** Üstü kapalı: tünel. */
  roof?: boolean;
  /** Parke: araba titrer. */
  stone?: boolean;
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
  /** Alt geçit çukurunun ağzı: zemin burada çizilmez. */
  pit: { position: Float32Array; index: Uint32Array };
  /** Yükselen bordür, kaldırım, refüj ve bariyer. */
  edges: Edges | null;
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
  signs: { name: string; x: number; y: number; nx: number; ny: number; tone: number; home: P; /** `SHOP`; semtin mimarisi yoksa -1 */ shop: number; /** Önünde yola kadar kalan yer, metre. */ room: number }[];
  /** Balkon dizileri, dizide `STACK` sayı. */
  stacks: Float32Array;
  /** Semtin mimarisi işlenmiş; boş yerler bahçe ve topraktır. */
  dressed: boolean;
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
  /** Ham veride bulunduysa oradaki yollar. */
  real?: RealWay[];
  /** Çevrenin geçit ve ışıkları işlenmiş: tahmin edilmez, yalnız kayıtlı olan çizilir. */
  sure?: boolean;
  /** Yüzeyi veriden: daralınca değişmez. */
  paved?: boolean;
  /** Köşelerin yüksekliği ve üstünün kapalı olması; `deck` o zaman `RAISED`. */
  rise?: number[];
  roof?: boolean;
  under?: boolean;
  /** Uçta gelen sürücüye bakan gerçek ışık. */
  lit?: [boolean, boolean];
}

/** Bir şeridin eni, metre; şerit sayısı bilinen yolun genişliği buradan çıkar. */
const LANE: Record<string, number> = { motorway: 3.6, trunk: 3.45, primary: 3.25, secondary: 3.2, tertiary: 3.1, minor: 2.9 };
/** Çizginin ucundaki geçidin ortası ve yalın dur çizgisi, gölgelendiricinin kavşaktan saydığı metreyle. */
const ZEBRA = -2.8;
const HALT = -4.6;

/** Kendi modeli olmayan üst geçit, rampa ve alt geçit. */
const RAISED = 50;
/** Yerden ayrılan bölümü ayrı çizgi olur; gerisi olağan sokaktır. */
function liftWay(w: Way, all: RealWay[]): Way[] {
  if (!all.some((o) => o.rise)) return [{ ...w, deck: -1 }];
  const points = dense(w.points);
  const z = Array.from({ length: points.length / 2 }, (_, i) => riseAt(all, points[i * 2], points[i * 2 + 1]));
  const off = (i: number) => Math.abs(z[i]) > 0.06;
  if (!z.some((_, i) => off(i))) return [{ ...w, deck: -1 }];
  const out: Way[] = [];
  let from = 0;
  const n = z.length;
  for (let i = 1; i < n; i++) {
    const up = off(i - 1) || off(i);
    const next = i + 1 < n ? off(i) || off(i + 1) : !up;
    if (next === up) continue;
    out.push({
      ...w,
      points: points.slice(from * 2, i * 2 + 2),
      cut: [from ? true : w.cut[0], i < n - 1 ? true : w.cut[1]],
      deck: up ? RAISED : -1,
      ...(up && { rise: z.slice(from, i + 1), roof: !!w.under }),
    });
    from = i;
  }
  return out;
}

/** Yolları ham veriyle eşler: şerit sayısı ve yüzey değişince çizgi de bölünür. */
function applyReal(ways: Way[], real: Real): Way[] {
  return ways.flatMap((w) => {
    if (w.rank < 1) return [w];
    const parts = match(real, w.kind, w.points, w.under);
    return parts.flatMap(({ points, way, all }, i): Way[] => {
      const part: Way = { ...w, points, cut: [i ? true : w.cut[0], i < parts.length - 1 ? true : w.cut[1]], room: [-1000, -1000], sure: charted(real, points) };
      // Yeri bilinmeyen uzun tünel çizilmez.
      if (!way) return w.under && lengthOf(points) > 90 ? [] : [part];
      part.real = all;
      if (way.lanes && LANE[w.kind] && w.lanes) {
        // İki yönlü yolda şeritler iki yana eşit bölünür; tek şeritli iki yönlü sokak dar kalır.
        part.lanes = w.oneway ? Math.min(6, way.lanes) : Math.min(8, Math.max(2, way.lanes - (way.lanes % 2)));
        part.half = Math.max(w.oneway ? 1.9 : 2.3, (way.lanes * LANE[w.kind]) / 2 + 0.3);
        part.face = part.lanes + (w.oneway ? 0 : FACE.twoWay);
      }
      if (way.surface && w.kind !== "busway") {
        part.paved = true;
        if (way.surface === "stone") part.face = FACE.cobble;
        else if (w.rank < 2) part.face = FACE.plain;
      }
      return liftWay(part, all);
    });
  });
}

/** Geçit ve ışık olan yerde yol ikiye ayrılır: çizgisi, direği ve duran trafiği o uca bağlanır. */
function applyStops(ways: Way[]): Way[] {
  return ways.flatMap((w) => {
    if (!w.real || w.rank < 2 || w.deck >= 0) return [w];
    const long = lengthOf(w.points);
    const stops = stopsOn(w.points, w.real);
    // Kavşağın tam ortasındaki ışık bölmez; sürücü kavşağın ağzında durur. Hemen önündeki ışıklı geçit yeter.
    const edge = (s: number) => s < 5 || s > long - 5;
    const cuts = stops.filter((o) => !edge(o.s));
    const lit: [boolean, boolean] = [
      stops.some((o) => o.s < 5 && o.back) && !cuts.some((o) => o.s < 24 && o.back),
      stops.some((o) => o.s > long - 5 && o.ahead) && !cuts.some((o) => o.s > long - 24 && o.ahead),
    ];
    const parts = split(w.points, cuts.map((o) => o.s));
    return parts.map((points, i): Way => {
      const [from, to] = [cuts[i - 1], cuts[i]];
      const mark = (o: (typeof cuts)[number] | undefined, end: 0 | 1) => (o ? (o.painted ? ZEBRA : HALT) : w.room[end]);
      return { ...w, points, cut: [from ? true : w.cut[0], to ? true : w.cut[1]], room: [mark(from, 0), mark(to, 1)], lit: [from ? from.back : lit[0], to ? to.ahead : lit[1]] };
    });
  });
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
    if (under && ((long > 90 && !job.real) || !(KINDS[kind]?.rank > 1))) return null;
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
    return { kind, rank: k.rank, half: (ramp ? NARROW : k.wide[oneway ? 0 : 1]) / 2, lanes, walk: k.walk, oneway, speed: ramp ? Math.min(k.speed, 12) : k.speed, face, under };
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
function dense(points: number[], gap = 10): number[] {
  const out = points.slice(0, 2);
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = points.slice(i - 2, i + 2);
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / gap);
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
  ribbon(index: number[], { points, half, room, sure }: Way, wide: number, face: number, z: (i: number) => number = () => 0, keep: (i: number) => boolean = () => true) {
    const n = points.length / 2;
    // Kesir, gölgelendiriciye geçidin tahmin değil gerçek olduğunu söyler: çok şeritli yolda da çizilir.
    if (sure && face < FACE.walk) face += 0.25;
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

  /** Büyük üçgen bölünür: yamaçta yere yapışsın. */
  private tile(index: number[], a: number, b: number, c: number, deep: number) {
    const p = this.position;
    const long = (i: number, j: number) => Math.hypot(p[i * 3] - p[j * 3], p[i * 3 + 1] - p[j * 3 + 1]);
    const [ab, bc, ca] = [long(a, b), long(b, c), long(c, a)];
    if (deep > 7 || Math.max(ab, bc, ca) < 26) return void index.push(a, b, c);
    const middle = (i: number, j: number) => this.vertex((p[i * 3] + p[j * 3]) / 2, (p[i * 3 + 1] + p[j * 3 + 1]) / 2, 0, (p[i * 3] + p[j * 3]) / 2, (p[i * 3 + 1] + p[j * 3 + 1]) / 2, 0, this.road[a * 4 + 3]);
    const [x, y, z] = ab >= bc && ab >= ca ? [a, b, c] : bc >= ca ? [b, c, a] : [c, a, b];
    const m = middle(x, y);
    this.tile(index, x, m, z, deep + 1);
    this.tile(index, m, y, z, deep + 1);
  }

  /** Düz alan; doku yerin kendi metresinden gelir. */
  field(index: number[], rings: P[][], face: number) {
    const flat = rings.flat();
    const holes: number[] = [];
    let at = 0;
    for (const ring of rings.slice(0, -1)) holes.push((at += ring.length));
    const first = this.position.length / 3;
    for (const [x, y] of flat) this.vertex(x, y, 0, x, y, 0, face);
    const tris = earcut(flat.flat(), holes);
    for (let i = 0; i < tris.length; i += 3) this.tile(index, first + tris[i], first + tris[i + 1], first + tris[i + 2], 0);
  }

  done(): Strip {
    return { position: new Float32Array(this.position), road: new Float32Array(this.road), room: new Float32Array(this.room) };
  }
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

function wallsOf(all: House[]): number[] {
  const rough: number[] = [];
  for (const { rings, properties } of all) {
    if (Number(properties.render_min_height ?? 0) > 2.6) continue;
    rings[0].forEach((p, i) => {
      const q = rings[0][(i + 1) % rings[0].length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) rough.push(p[0], p[1], q[0], q[1]);
    });
  }
  return rough;
}

/**
 * Şerit sayısı bilinen yol, haritadaki ekseni bir yandaki binalara yaslanmışsa daralmaz: boş yana kayar.
 * Yanındaki metrobüs yolu da onunla birlikte çekilir. Kavşaktaki uç yerinde kalır; aynı yolun devamı olan iki
 * uç aynı yerde buluşur.
 */
function center(ways: Way[], all: House[], size: number) {
  const walls = wallsOf(all);
  const grid = makeGrid(walls, size, () => 3);
  const REACH = 16;
  /** Noktadan (nx, ny) yönünde ilk duvara kadar olan yer. */
  const gap = (x: number, y: number, nx: number, ny: number): number => {
    let least = REACH;
    const seen = new Set<number>();
    for (let t = 0; t <= REACH; t += 5) look(grid, x + nx * t, y + ny * t, (i) => seen.add(i));
    for (const i of seen) {
      const [ax, ay, bx, by] = walls.slice(i * 4, i * 4 + 4);
      const [ex, ey] = [bx - ax, by - ay];
      const k = nx * ey - ny * ex;
      if (Math.abs(k) < 1e-6) continue;
      const t = ((ax - x) * ey - (ay - y) * ex) / k;
      const u = ((ax - x) * ny - (ay - y) * nx) / k;
      if (t > 0 && t < least && u >= 0 && u <= 1) least = t;
    }
    return least;
  };
  type Shift = { at: ReturnType<typeof walk>[]; by: number[]; ends: [number, number] };
  /** Çizgi altı metrede bir ne kadar sola (+) ya da sağa (-) kaymalı. */
  const plan = (w: Way, want: (x: number, y: number, nx: number, ny: number) => number): Shift | null => {
    const long = lengthOf(w.points);
    if (long < 8) return null;
    const n = Math.ceil(long / 6);
    const at = Array.from({ length: n + 1 }, (_, i) => walk(w.points, (i * long) / n));
    const raw = at.map(([x, y, dx, dy]) => want(x, y, -dy, dx));
    // Tek bir çıkıntı yolu zikzak yaptırmaz.
    const calm = raw.map((_, i) => {
      const part = raw.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b);
      return part[Math.floor(part.length / 2)];
    });
    const by = calm.map((_, i) => {
      const part = calm.slice(Math.max(0, i - 4), i + 5);
      return part.reduce((sum, v) => sum + v, 0) / part.length;
    });
    return { at, by, ends: [0, 0] };
  };
  const slide = (plans: Map<Way, Shift>) => {
    const list = [...plans];
    for (const [w, p] of list)
      for (const [o, q] of list) {
        const [n, [ux, uy], [vx, vy]] = [w.points.length, w.points.slice(-2), o.points];
        const [, , ax, ay] = p.at[p.at.length - 1];
        const [, , bx, by] = q.at[0];
        if (o === w || o.kind !== w.kind || n < 4 || Math.hypot(ux - vx, uy - vy) > 1.6 || ax * bx + ay * by < 0.8) continue;
        p.ends[1] = q.ends[0] = (p.by[p.by.length - 1] + q.by[0]) / 2;
      }
    for (const [w, { at, by, ends }] of list) {
      if (!by.some((v) => Math.abs(v) > 0.3) && !ends.some((v) => Math.abs(v) > 0.05)) continue;
      const long = lengthOf(w.points);
      const reach = Math.min(28, long / 2);
      const ease = (v: number) => {
        const k = Math.min(1, Math.max(0, v / reach));
        return k * k * (3 - 2 * k);
      };
      w.points = at.flatMap(([x, y, dx, dy], i) => {
        const [a, b] = [ease((i / (at.length - 1)) * long), ease((1 - i / (at.length - 1)) * long)];
        const move = by[i] * a * b + ends[0] * (1 - a) + ends[1] * (1 - b);
        return [x - dy * move, y + dx * move];
      });
    }
  };
  const known = ways.filter((w) => w.real && w.deck < 0 && w.rank >= 3 && w.lanes > 0 && w.kind !== "busway" && w.real.some((o) => o.lanes > 0));
  const before = new Map(known.map((w) => [w, w.points]));
  const first = new Map<Way, Shift>();
  for (const w of known) {
    const need = w.half + Math.min(1.4, w.walk);
    const made = plan(w, (x, y, nx, ny) => {
      const [left, right] = [gap(x, y, nx, ny), gap(x, y, -nx, -ny)];
      if (left >= need && right >= need) return 0;
      const shift = left + right < need * 2 ? (left - right) / 2 : right < need ? need - right : left - need;
      return Math.max(-4, Math.min(4, shift));
    });
    if (made) first.set(w, made);
  }
  slide(first);
  const pairs = (p: number[]) => Array.from({ length: p.length / 2 - 1 }, (_, i) => p.slice(i * 2, i * 2 + 4)).flat();
  const near = (segments: number[], x: number, y: number) => {
    let best: [d: number, i: number, t: number] = [Infinity, 0, 0];
    for (let i = 0; i < segments.length / 4; i++) {
      const [d, t] = foot(segments, i, x, y);
      if (d < best[0]) best = [d, i, t];
    }
    const [d, i, t] = best;
    return { d, x: segments[i * 4] + (segments[i * 4 + 2] - segments[i * 4]) * t, y: segments[i * 4 + 1] + (segments[i * 4 + 3] - segments[i * 4 + 1]) * t };
  };
  const lines = known.map((w) => ({ w, now: pairs(w.points), then: pairs(before.get(w)!) }));
  const second = new Map<Way, Shift>();
  for (const o of ways) {
    if (!o.real || o.deck >= 0 || o.kind !== "busway") continue;
    const made = plan(o, (x, y, nx, ny) => {
      let push = 0;
      for (const { w, now, then } of lines) {
        const old = near(then, x, y);
        // Tam üstünden geçiyorsa kesişiyordur, yan yana değildir.
        if (old.d > 12 || old.d < 2) continue;
        // Eskiden hangi yanındaysa orada kalır.
        const side = Math.sign((x - old.x) * nx + (y - old.y) * ny) || 1;
        const line = near(now, x, y);
        const away = ((x - line.x) * nx + (y - line.y) * ny) * side;
        const more = Math.min(6, Math.max(0, w.half + o.half + 0.5 - away));
        if (more > Math.abs(push)) push = side * more;
      }
      return push;
    });
    if (made) second.set(o, made);
  }
  slide(second);
}

/** Bir yolun ucunda aynı doğrultuda süren öteki yollar. */
function onward(ways: Way[], w: Way, end: 0 | 1): Way[] {
  const tip = (p: number[], e: 0 | 1) => {
    const i = e ? p.length - 2 : 0;
    const j = e ? i - 2 : 2;
    const l = Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1]) || 1;
    return [p[i], p[i + 1], (p[i] - p[j]) / l, (p[i + 1] - p[j + 1]) / l];
  };
  const [x, y, dx, dy] = tip(w.points, end);
  return ways.filter((o) => o !== w && o.rank > 0 && ([0, 1] as const).some((e) => {
    const [ox, oy, ux, uy] = tip(o.points, e);
    return Math.hypot(ox - x, oy - y) < 2 && ux * dx + uy * dy < -0.7;
  }));
}

/** Aynı yolun köprü, rampa ve tünel parçaları aynı genişliktedir; bağlantıda basamak kalmaz. */
function even(ways: Way[]) {
  const high = ways.filter((w) => w.rise && w.rank > 1);
  const next = new Map(high.map((w) => [w, [...onward(ways, w, 0), ...onward(ways, w, 1)].filter((o) => o.kind === w.kind && o.oneway === w.oneway)]));
  for (let pass = 0; pass < 6; pass++)
    for (const [w, near] of next)
      for (const o of near) {
        // Şeridi bilinmeyen parça komşusununkini alır; ikisi de aynıysa geniş olan geçerlidir.
        const known = (q: Way) => !!q.real?.some((x) => x.lanes > 0);
        if (w.lanes !== o.lanes && !known(w) && known(o)) [w.lanes, w.face, w.half] = [o.lanes, o.face, o.half];
        else if (w.lanes === o.lanes && w.half < o.half) w.half = o.half;
        else if (w.lanes === o.lanes && o.rise && o.half < w.half) o.half = w.half;
      }
}

/**
 * Haritada yolun genişliği yazmaz, cinsinden tahmin edilir. Eski mahallelerde sokak daha dardır: iki yandaki
 * binaların arasında gerçekten kalan yere indirilir, kaldırım da ona göre daralır.
 */
function fitRoads(ways: Way[], all: House[], size: number) {
  const rough = wallsOf(all);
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
    if (half < w.half - 0.05 || (w.real && (w.half * 2) / w.lanes < 2.3)) {
      w.half = half;
      const lanes = Math.max(1, Math.min(w.lanes, Math.floor((half * 2) / (w.real ? 2.3 : 2.5))));
      if (w.lanes && w.face < FACE.walk && !(w.paved && (w.rank < 2 || w.face === FACE.cobble))) {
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
  const gather = (x: number, y: number) => look(grid, x, y, (i) => lines[owner[i]].rank > 1 && (lines[owner[i]].deck < 0 || (lines[owner[i]].rise && !lines[owner[i]].roof)) && near.add(i));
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
function shopSigns(tile: VectorTile, size: number, walls: number[], homes: P[], wallGrid: Grid, roadGrid: Grid, roomAt?: (x: number, y: number, nx: number, ny: number) => number): GroundTile["signs"] {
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
      out.push({ name, x: sx, y: sy, nx, ny, tone: hash(sx, sy), home: homes[w], shop: roomAt ? shopOf(f.properties) : -1, room: roomAt?.(sx, sy, nx, ny) ?? 0 });
      break;
    }
  }
  return out;
}

export function buildGround(tile: VectorTile, job: GroundJob, corner: P, size: number): GroundTile {
  // --- Yollar önce: binalar yola göre yerini bilir
  let ways = job.detail ? waysOf(tile, job, corner, size) : [];
  if (job.real) ways = applyReal(ways, job.real);
  for (const w of ways) if (w.deck < 0 && w.rank > 0) w.points = rounded(w.points);
  // Boğaz köprülerinin kuleleri haritada bina yazılıdır; kendi modelleri var.
  const pylon = ([x, y]: P) =>
    DECKS.some((d) => {
      if (d.height < 20) return false;
      const a = (d.turn * Math.PI) / 180;
      const [dx, dy] = [x + corner[0] + job.base[0] - d.x, y + corner[1] + job.base[1] - d.y];
      return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < d.flat + 60 && Math.abs(dy * Math.cos(a) - dx * Math.sin(a)) < 45;
    });
  const all = [...houses(tile, job, corner, size, true)].filter((h) => !(Number(h.properties.render_height ?? 0) > 45 && pylon(h.center)));
  if (job.real) center(ways, all, size);
  if (job.detail) fitRoads(ways, all, size);
  if (job.real) {
    even(ways);
    ways = applyStops(ways);
  }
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
    return { first, count: segments.length / 4 - first, half: w.half, rank: w.rank, oneway: w.oneway, lanes: w.lanes, speed: w.speed, deck: w.deck, length, ...(w.face === FACE.cobble && { stone: true }), ...(w.rise && { rise: w.rise, roof: w.roof }) };
  });
  const roadGrid = makeGrid(segments, size, (i) => lines[segmentLine[i]].half + 4);

  // --- Binalar: karo sekize sekiz parçaya bölünür, görünmeyen parça çizilmez
  const plots = new Map<number, Plot & { top: number }>();
  const distance = new Mesh();
  const scratch: Plot = { mesh: new Mesh(), skirt: [], skirtIndex: [] };
  const walls: number[] = [];
  /** Duvarın ait olduğu binanın ortası; bina oranın yüksekliğinde durur. */
  const homes: P[] = [];
  /** Duvarın giyimi; `walls` ile aynı sırada. */
  const skins: (Skin | null)[] = [];
  const pools: P[] = [];
  const poi = job.quarter && tile.layers.poi;
  for (let i = 0; i < (poi?.length ?? 0); i++) {
    const f = poi!.feature(i);
    if (f.type !== 1 || f.properties.class !== "swimming_pool") continue;
    const [[p]] = f.loadGeometry();
    pools.push([(p.x * size) / poi!.extent, (-p.y * size) / poi!.extent]);
  }
  /** Noktadan dışarı doğru en yakın yolun kenarına kalan yer. */
  const roomAt = (x: number, y: number, nx: number, ny: number, least = 1) => {
    let room = 12;
    look(roadGrid, x + nx * 5, y + ny * 5, (i) => {
      const line = lines[segmentLine[i]];
      if (line.rank < least) return;
      const [d, t] = foot(segments, i, x, y);
      const [px, py] = [segments[i * 4] + (segments[i * 4 + 2] - segments[i * 4]) * t - x, segments[i * 4 + 1] + (segments[i * 4 + 3] - segments[i * 4 + 1]) * t - y];
      if (px * nx + py * ny > 0) room = Math.min(room, d - line.half);
    });
    return room;
  };
  const onStreet = (p: P, q: P, least = 3) => {
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return l > 5 && roomAt((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (q[1] - p[1]) / l, -(q[0] - p[0]) / l, least) < (least < 3 ? 6 : 11);
  };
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
    const skin = job.quarter ? dressHouse(house, job.quarter, pools, onStreet) : null;
    const [base, top] = raise(plot, house, corner, size, skin ?? undefined);
    if (plot.top !== undefined) plot.top = Math.max(plot.top, top + 5);
    if (house.area > 80 && top > 6) distant(distance, house.rings[0], plot.mesh, first, base, top);
    if (!job.detail || base > 2.6 || top < 0.8) continue;
    const ring = house.rings[0];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.05) homes.push([Math.round(house.center[0]), Math.round(house.center[1])]), skins.push(skin), walls.push(p[0], p[1], q[0], q[1]);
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
      // Gerçek ışık kavşağın ortasındaysa dur çizgisi ağzına çizilir; geçit yalnız veride varsa vardır.
      if (!w.sure) w.room[end] = wide;
      else if (w.lit?.[end]) w.room[end] = Math.max(wide, w.half) - 4;
      const r = Math.max(wide, w.half) + 0.4;
      if (w.deck < 0 && !discs.some((c) => Math.hypot(c[0] - x, c[1] - y) < 4 && c[2] >= r)) discs.push([x, y, r]);
    }
  });

  const heights = (w: Way): number[] | null => {
    if (w.rise) return w.rise;
    if (w.deck < 0) return null;
    const out: number[] = [];
    for (let i = 0; i < w.points.length; i += 2) out.push(lift(DECKS[w.deck], w.points[i] + corner[0] + job.base[0], w.points[i + 1] + corner[1] + job.base[1]));
    return out;
  };
  const tall = ways.map(heights);
  // Rampanın ilk metrelerinde yerdeki asfalt da sürer; yükselen yolla arasında dikiş görünmez.
  const onGround = (k: number) => (i: number) => !tall[k] || (ways[k].rise ? Math.min(Math.abs(tall[k]![i]), Math.abs(tall[k]![i - 1])) < 0.3 : Math.max(tall[k]![i], tall[k]![i - 1]) < 0.03);
  const caps = (w: Way, into: number[], r: number, face: number) => {
    for (const end of [0, 1]) if (!w.cut[end]) strips.disc(into, w.points[end ? w.points.length - 2 : 0], w.points[end ? w.points.length - 1 : 1], r, w.half, face, w.rank > 2 ? 14 : 8);
  };
  ways.forEach((w) => {
    if (!w.walk || w.deck >= 0) return;
    // Bordürle asfaltın arası açık kalmasın; kaldırımın kendisini `edges.ts` yükseltir.
    strips.ribbon(under, { ...w, points: dense(w.points, 14) }, w.half + 0.5, FACE.plain);
    caps(w, under, w.half + 0.5, FACE.plain);
  });
  ways.forEach((w, k) => {
    if (w.rank > 1 && w.deck < 0) caps(w, over, w.half, w.face === FACE.cobble ? FACE.cobble : FACE.plain);
    if (tall[k]) strips.ribbon(over, w, w.half, w.face, () => 0, onGround(k));
    else strips.ribbon(over, { ...w, points: dense(w.points, 14) }, w.half, w.face);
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
  const pit = { position: [] as number[], index: [] as number[] };
  /** Yükselen ya da alçalan bir yolun ucunda, ardında yol olmayan aralıklar. */
  const shut = (w: Way, z: number[], end: 0 | 1) => {
    const i = end ? w.points.length - 2 : 0;
    const j = end ? i - 2 : 2;
    const [x, y, h] = [w.points[i], w.points[i + 1], z[end ? z.length - 1 : 0]];
    // Parçanın kenarında yol komşu parçada sürer.
    if (Math.abs(h) < 0.3 || Math.min(x, -y, size - x, size + y) < 2) return null;
    const l = Math.hypot(x - w.points[j], y - w.points[j + 1]) || 1;
    const [dx, dy] = [(x - w.points[j]) / l, (y - w.points[j + 1]) / l];
    const at = (side: number, up: number) => [x - dy * side, y + dx * side, up];
    const past = (side: number) => {
      const [px, py] = [x - dy * side + dx * 0.6, y + dx * side + dy * 0.6];
      return lifted.some(({ w: o, z: oz }) => {
        if (o === w) return false;
        const n = o.points.length;
        for (const e of [0, 1]) {
          const [a, b] = e ? [n - 2, n - 4] : [0, 2];
          if (Math.hypot(o.points[a] - x, o.points[a + 1] - y) > 2) continue;
          const m = Math.hypot(o.points[a] - o.points[b], o.points[a + 1] - o.points[b + 1]) || 1;
          const along = ((o.points[a] - o.points[b]) * dx + (o.points[a + 1] - o.points[b + 1]) * dy) / m;
          if (along < 0.2 && Math.abs(side) < o.half + 0.25) return true;
        }
        for (let k = 1; k < oz.length; k++) {
          const [ax, ay, bx, by] = o.points.slice(k * 2 - 2, k * 2 + 2);
          const m = Math.hypot(bx - ax, by - ay) || 1;
          const t = ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / m / m;
          if (t < 0 || t > 1 || Math.abs(oz[k - 1] + (oz[k] - oz[k - 1]) * t - h) > 1.4) continue;
          if (Math.abs((px - ax) * (by - ay) - (py - ay) * (bx - ax)) / m < o.half + 0.25) return true;
        }
        return false;
      });
    };
    const edge = w.half + 0.35;
    const steps = Math.ceil((edge * 2) / 0.35);
    const open: [number, number][] = [];
    for (let k = 0; k < steps; k++) {
      const [from, to] = [-edge + (k * 2 * edge) / steps, -edge + ((k + 1) * 2 * edge) / steps];
      if (past((from + to) / 2)) continue;
      const last = open.at(-1);
      if (last && from - last[1] < 0.01) last[1] = to;
      else open.push([from, to]);
    }
    const [low, top] = h < 0 ? [h - 0.3, w.roof ? h + 5.1 : wallAt(h)] : [h < 2.8 ? -0.1 : h - 1.25, h + wallAt(h)];
    return { at, dx, dy, low, top, h, open: open.filter(([from, to]) => to - from > 0.3) };
  };
  /** Aynı köprünün yan yana giden yollarında aradaki boşluk, metre; beş metreden genişse ya da yükseklik tutmuyorsa -1. */
  const between = (w: Way, x: number, y: number, h: number, most = 5): number => {
    let gap = Infinity;
    for (const { w: o, z: oz } of lifted) {
      if (o === w) continue;
      for (let i = 1; i < oz.length; i++) {
        const [d, t] = foot(o.points.slice(i * 2 - 2, i * 2 + 2), 0, x, y);
        if (d < o.half + most && Math.abs(oz[i - 1] + (oz[i] - oz[i - 1]) * t - h) < 0.9) gap = Math.min(gap, d - o.half);
      }
    }
    return gap < most ? Math.max(0, gap) : -1;
  };
  /** Korkuluk ve istinat duvarı yerden çıkar gibi başlar: yol yükseldikçe ya da indikçe boyunu alır. */
  const wallAt = (h: number) => 0.95 * Math.min(1, Math.max(0, (Math.abs(h) - 0.05) / 1.1));
  /** Üst üste binen yükseltilmiş yollar ayrı kattadır; aynı düzlemde kalan iki yüzey yanıp söner. */
  const stories = new Map<Way, number>();
  lifted.forEach(({ w }, k) => {
    const taken = new Set<number>();
    for (const { w: o } of lifted.slice(0, k)) {
      let touch = false;
      for (let i = 2; i < w.points.length && !touch; i += 2)
        for (let e = 0; e <= 4 && !touch; e++) {
          const [x, y] = [w.points[i - 2] + ((w.points[i] - w.points[i - 2]) * e) / 4, w.points[i - 1] + ((w.points[i + 1] - w.points[i - 1]) * e) / 4];
          for (let m = 2; m < o.points.length && !touch; m += 2) touch = foot(o.points.slice(m - 2, m + 2), 0, x, y)[0] < o.half + w.half;
        }
      if (touch) taken.add(stories.get(o)!);
    }
    let story = 0;
    while (taken.has(story)) story++;
    stories.set(w, story);
  });
  /** Üst geçidin yanları ve ayakları, alt geçidin istinat duvarları ve tavanı. */
  const flank = (w: Way, z: number[]) => {
    // Yanındaki yükselen yolun içinden duvar geçmez: ayrılan ve katılan kollar birbirine açılır.
    const joined = (x: number, y: number, h: number) =>
      lifted.some(({ w: o, z: oz }) => {
        if (o === w) return false;
        for (let i = 1; i < oz.length; i++) {
          const [d, t] = foot(o.points.slice(i * 2 - 2, i * 2 + 2), 0, x, y);
          if (d < o.half + 0.25 && Math.abs(oz[i - 1] + (oz[i] - oz[i - 1]) * t - h) < 1.4) return true;
        }
        return false;
      }) || (Math.abs(h) < 1 && ways.some((o) => {
        if (o.deck >= 0 || o.rank < 1) return false;
        for (let i = 2; i < o.points.length; i += 2) if (foot(o.points.slice(i - 2, i + 2), 0, x, y)[0] < o.half + 0.2) return true;
        return false;
      }));
    // Yol burada daralıyor ya da bitiyorsa açıkta kalan her karış duvarla kapanır; çukurun içinden boşluk görünmez.
    for (const end of [0, 1] as const) {
      const e = shut(w, z, end);
      if (!e) continue;
      for (const [from, to] of e.open) {
        // Yüksekte yalnız bütünüyle biten yolun ucuna korkuluk gelir; daralan kenarda duran kısa duvar yolu böler gibi görünür.
        const top = e.h > 0 && to - from < w.half * 1.5 ? e.h : e.top;
        quad(e.at(from, e.low), e.at(to, e.low), e.at(to, top), e.at(from, top), [-e.dx, -e.dy, 0]);
      }
    }
    let travelled = 0;
    for (let i = 1; i < z.length; i++) {
      const [ax, ay, bx, by] = w.points.slice(i * 2 - 2, i * 2 + 2);
      const [za, zb] = [z[i - 1], z[i]];
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 0.05) continue;
      const before = travelled;
      travelled += l;
      const [tx, ty] = [(bx - ax) / l, (by - ay) / l];
      const [nx, ny] = [-ty, tx];
      const at = (x: number, y: number, side: number, h: number) => [x + nx * side, y + ny * side, h];
      const deep = Math.min(za, zb) < -0.05;
      for (const s of [1, -1]) {
        const out = (w.half + 0.3) * s;
        const [n, back] = [[nx * s, ny * s, 0], [-nx * s, -ny * s, 0]];
        if (joined((ax + bx) / 2 + nx * out, (ay + by) / 2 + ny * out, (za + zb) / 2)) continue;
        if (deep) {
          const top = w.roof ? [za + 5.1, zb + 5.1] : [wallAt(za), wallAt(zb)];
          quad(at(ax, ay, out - 0.25 * s, za - 0.2), at(bx, by, out - 0.25 * s, zb - 0.2), at(bx, by, out - 0.25 * s, top[1]), at(ax, ay, out - 0.25 * s, top[0]), back);
          if (!w.roof) {
            quad(at(ax, ay, out - 0.25 * s, top[0]), at(bx, by, out - 0.25 * s, top[1]), at(bx, by, out + 0.1 * s, top[1]), at(ax, ay, out + 0.1 * s, top[0]), [0, 0, 1]);
            quad(at(ax, ay, out + 0.1 * s, -0.05), at(bx, by, out + 0.1 * s, -0.05), at(bx, by, out + 0.1 * s, top[1]), at(ax, ay, out + 0.1 * s, top[0]), n);
          }
          continue;
        }
        // Yan yana iki yolun arası boş kalmaz: beton refüjle dolar, duvar yerine alçak bordür durur.
        const [ga, gb] = [between(w, ax + nx * out, ay + ny * out, za), between(w, bx + nx * out, by + ny * out, zb)];
        if (Math.max(za, zb) > 0.3 && ga >= 0 && gb >= 0) {
          const [ea, eb] = [out + (ga + 0.35) * s, out + (gb + 0.35) * s];
          const rim = out - 0.28 * s;
          quad(at(ax, ay, rim, za + 0.22), at(bx, by, rim, zb + 0.22), at(bx, by, eb, zb + 0.2), at(ax, ay, ea, za + 0.2), [0, 0, 0.5]);
          quad(at(ax, ay, rim, za - 0.1), at(bx, by, rim, zb - 0.1), at(bx, by, rim, zb + 0.22), at(ax, ay, rim, za + 0.22), back);
          continue;
        }
        // Alçakta toprak dolgu; altından geçilebilecek yükseklikte ince tabliye.
        const low = (h: number) => (Math.max(za, zb) < 2.8 ? -0.1 : h - 1.25);
        quad(at(ax, ay, out, low(za)), at(bx, by, out, low(zb)), at(bx, by, out, zb + wallAt(zb)), at(ax, ay, out, za + wallAt(za)), n);
        quad(at(ax, ay, out - 0.25 * s, za), at(bx, by, out - 0.25 * s, zb), at(bx, by, out - 0.25 * s, zb + wallAt(zb)), at(ax, ay, out - 0.25 * s, za + wallAt(za)), back);
        quad(at(ax, ay, out - 0.25 * s, za + wallAt(za)), at(bx, by, out - 0.25 * s, zb + wallAt(zb)), at(bx, by, out, zb + wallAt(zb)), at(ax, ay, out, za + wallAt(za)), [0, 0, 1]);
      }
      const across = (h: number, x: number, y: number, wide: number) => [at(x, y, wide, h), at(x, y, -wide, h)];
      if (deep) {
        if (w.roof) {
          const [[p, q], [r, o]] = [across(za + 5, ax, ay, w.half + 0.3), across(zb + 5, bx, by, w.half + 0.3)];
          quad(p, q, o, r, [0, 0, -1]);
          // Tavan lambaları; uzun normal gölgelendiriciye "bu ışık" der.
          for (let g = Math.ceil(before / 9) * 9; g < travelled; g += 9) {
            const k = (g - before) / l;
            const [x, y, h] = [ax + (bx - ax) * k, ay + (by - ay) * k, za + (zb - za) * k + 4.94];
            for (const side of w.half > 4.5 ? [-w.half * 0.5, w.half * 0.5] : [0]) {
              const lamp = (u: number, v: number) => [x + tx * u + nx * (side + v), y + ty * u + ny * (side + v), h];
              quad(lamp(-0.9, -0.16), lamp(0.9, -0.16), lamp(0.9, 0.16), lamp(-0.9, 0.16), [0, 0, -3]);
            }
          }
          // Tünelin ağzı: tavandan yere kadar alın duvarı
          for (const [end, x, y, h, d] of [[i === 1, ax, ay, za, -1], [i === z.length - 1, bx, by, zb, 1]] as const) if (end) quad(at(x, y, w.half + 0.4, h + 4.9), at(x, y, -w.half - 0.4, h + 4.9), at(x, y, -w.half - 0.4, 0.95), at(x, y, w.half + 0.4, 0.95), [tx * d, ty * d, 0]);
        } else {
          const k = pit.position.length / 3;
          // Çukur, yol zeminden birkaç santim indikten sonra açılır; ağzında boşluk kalmaz.
          if (Math.min(za, zb) > -0.12) continue;
          pit.position.push(...at(ax, ay, w.half + 0.1, 0), ...at(ax, ay, -w.half - 0.1, 0), ...at(bx, by, w.half + 0.1, 0), ...at(bx, by, -w.half - 0.1, 0));
          pit.index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
        continue;
      }
      if (Math.max(za, zb) < 2.8) {
        // Dolgunun başladığı yerde altı kapanır; ince tabliyeyle arada boşluk kalmaz.
        if (i < z.length - 1 && z[i + 1] >= 2.8) quad([...at(bx, by, w.half + 0.3, -0.1)], at(bx, by, -w.half - 0.3, -0.1), at(bx, by, -w.half - 0.3, zb), at(bx, by, w.half + 0.3, zb), [tx, ty, 0]);
        if (i > 1 && z[i - 2] >= 2.8) quad(at(ax, ay, w.half + 0.3, -0.1), at(ax, ay, -w.half - 0.3, -0.1), at(ax, ay, -w.half - 0.3, za), at(ax, ay, w.half + 0.3, za), [-tx, -ty, 0]);
        continue;
      }
      const [[p, q], [r, o]] = [across(za - 1.25, ax, ay, w.half + 0.3), across(zb - 1.25, bx, by, w.half + 0.3)];
      quad(p, q, o, r, [0, 0, -1]);
      // Ayaklar altındaki yolun ortasına basmaz.
      if (zb < 3.4 || zb > 50 || Math.floor(travelled / 26) === Math.floor(before / 26)) continue;
      if (ways.some((g) => {
        if (g.rank < 1 || (g.deck >= 0 && !g.rise)) return false;
        for (let k = 2; k < g.points.length; k += 2) if (g !== w && foot(g.points.slice(k - 2, k + 2), 0, bx, by)[0] < g.half + w.half * 0.5 + 1 && (!g.rise || Math.abs(g.rise[k / 2] - zb) > 1.5)) return true;
        return false;
      })) continue;
      const box = [[-0.6, -w.half * 0.55], [0.6, -w.half * 0.55], [0.6, w.half * 0.55], [-0.6, w.half * 0.55]].map(([u, v]) => [bx + tx * u + nx * v, by + ty * u + ny * v]);
      box.forEach((a, e) => {
        const b = box[(e + 1) % 4];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        quad([...a, 0], [...b, 0], [...b, zb - 1.25], [...a, zb - 1.25], [(b[1] - a[1]) / long, -(b[0] - a[0]) / long, 0]);
      });
    }
  };
  lifted.forEach(({ w, z }, order) => {
    const up = 0.32 + order * 0.012;
    if (w.rise) {
      high.ribbon(highIndex, w, w.half, w.face, (i) => z[i] + 0.02 + stories.get(w)! * 0.018);
      flank(w, z);
      return;
    }
    high.ribbon(highIndex, w, w.half, w.face, (i) => z[i] + (z[i] > 0.03 ? up : 0.02), (i) => Math.max(z[i], z[i - 1]) >= 0.03);
    // Köprünün orta refüjü: tramvayla yolun arası boş ya da çıplak kalmaz.
    for (let i = 1; i < z.length; i++) {
      const [ax, ay, bx, by] = w.points.slice(i * 2 - 2, i * 2 + 2);
      const l = Math.hypot(bx - ax, by - ay);
      if (l < 0.05 || Math.min(z[i], z[i - 1]) < 0.3) continue;
      const [nx, ny] = [-(by - ay) / l, (bx - ax) / l];
      for (const s of [1, -1]) {
        const out = (w.half + 0.05) * s;
        const [ga, gb] = [between(w, ax + nx * out, ay + ny * out, z[i - 1], 11), between(w, bx + nx * out, by + ny * out, z[i], 11)];
        if (ga < 0.1 || gb < 0.1) continue;
        const put = (x: number, y: number, side: number, h: number) => [x + nx * side, y + ny * side, h + up - 0.02];
        quad(put(ax, ay, out - 0.1 * s, z[i - 1]), put(bx, by, out - 0.1 * s, z[i]), put(bx, by, out + (gb + 0.1) * s, z[i]), put(ax, ay, out + (ga + 0.1) * s, z[i - 1]), [0, 0, 0.5]);
      }
    }
    if (w.rank === 0) return;
    let travelled = 0;
    for (let i = 1; i < z.length; i++) {
      const [ax, ay, bx, by] = w.points.slice(i * 2 - 2, i * 2 + 2);
      const l = Math.hypot(bx - ax, by - ay);
      travelled += l;
      if (Math.max(z[i], z[i - 1]) < 0.08 || l < 0.05) continue;
      const [nx, ny] = [-(by - ay) / l, (bx - ax) / l];
      // Alçakta toprak dolgu, yüksekte ince tabliye ve ayaklar.
      const under = (h: number) => (h < 7 ? -0.1 : h - 2.6);
      for (const s of [1, -1]) {
        const out = (w.half + 0.35) * s;
        const [mx, my] = [(ax + bx) / 2 + nx * out, (ay + by) / 2 + ny * out];
        if (onOther(mx, my, w) || between(w, mx, my, (z[i] + z[i - 1]) / 2) >= 0) continue;
        const at = (x: number, y: number, side: number, h: number) => [x + nx * side, y + ny * side, h];
        const rim = (h: number) => 1.15 * Math.min(1, Math.max(0, h) / 1.4);
        const [n, back] = [[nx * s, ny * s, 0], [-nx * s, -ny * s, 0]];
        quad(at(ax, ay, out, under(z[i - 1])), at(bx, by, out, under(z[i])), at(bx, by, out, z[i] + rim(z[i])), at(ax, ay, out, z[i - 1] + rim(z[i - 1])), n);
        quad(at(ax, ay, out - 0.3 * s, z[i - 1]), at(bx, by, out - 0.3 * s, z[i]), at(bx, by, out - 0.3 * s, z[i] + rim(z[i])), at(ax, ay, out - 0.3 * s, z[i - 1] + rim(z[i - 1])), back);
        quad(at(ax, ay, out - 0.3 * s, z[i - 1] + rim(z[i - 1])), at(bx, by, out - 0.3 * s, z[i] + rim(z[i])), at(bx, by, out, z[i] + rim(z[i])), at(ax, ay, out, z[i - 1] + rim(z[i - 1])), [0, 0, 1]);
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
  /** Köprüdeki nokta aynı yükseklikteki başka bir yolun üstüne mi düşüyor; oraya direk dikilmez. */
  const paved = (x: number, y: number, self: Way, h: number) =>
    lifted.some(({ w, z }) => {
      if (w === self) return false;
      for (let i = 1; i < z.length; i++) {
        const [d, t] = foot(w.points.slice(i * 2 - 2, i * 2 + 2), 0, x, y);
        if (d < w.half + 0.3 && Math.abs(z[i - 1] + (z[i] - z[i - 1]) * t - h) < 1.5) return true;
      }
      return false;
    });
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
        if (z < -0.05) return;
        const p = beside(x, y, a, s * (w.half + (z > 0.4 ? 0.2 : 0.7)));
        if (z > 0.4 ? !paved(...p, w, z) : clear(...p, k, 0.8, 0.5)) lamps.push(...p, z, a + (s < 0 ? Math.PI / 2 : -Math.PI / 2));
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
        if (!w.lit?.[end] || w.room[end] < -100 || (w.oneway && !end)) continue;
        const back = Math.min(long * 0.6, Math.max(0.5, w.room[end] + 6));
        const [x, y, a] = spot(end ? long - back : back);
        const s = end ? -1 : 1;
        for (const side of [s, -s]) {
          const at = props.length;
          put(beside(x, y, a, side * (w.half + 0.5)), end ? a + Math.PI : a, PROP.light, 0.25);
          if (props.length === at) continue;
          signals.push(k * 2 + end, w.room[end]);
          break;
        }
      }
      for (const end of [0, 1] as const) {
        if (w.sure || w.room[end] < 0 || (w.oneway && !end) || long < Math.max(0, w.room[0]) + Math.max(0, w.room[1]) + 26) continue;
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
          const p = beside(x, y, a, s * (w.half + (w.half < 3.4 ? 1 : 0.7)));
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
  const edges = job.detail ? kerbsOf(upright) : null;
  function kerbsOf(planted: number[]): Edges {
    // Tramvay ve tren yolu da kaldırımı ve refüjü keser, ama kendi bordürü yoktur.
    const tracks = ways.filter((w) => w.face === FACE.tram || w.face === FACE.ballast);
    const first = lines.map((l) => l.first);
    let [all, owner, near] = [segments, segmentLine, roadGrid];
    if (tracks.length) {
      [all, owner] = [segments.slice(), segmentLine.slice()];
      tracks.forEach((w, k) => {
        first.push(owner.length);
        for (let i = 2; i < w.points.length; i += 2) {
          all.push(w.points[i - 2], w.points[i - 1], w.points[i], w.points[i + 1]);
          owner.push(roads.length + k);
        }
      });
      near = makeGrid(all, size, (i) => (owner[i] < roads.length ? lines[owner[i]].half : 2) + 4);
    }
    const level = [...roads, ...tracks].map((w) => ({ z: tall[ways.indexOf(w)], roof: !!w.roof }));
    const { edges, fill } = buildEdges(
      {
        ways: [...roads, ...tracks].map((w) => ({ points: w.points, half: w.half, walk: w.walk, rank: w.rank || 1, oneway: w.oneway, cut: w.cut, room: w.room, crossing: !!w.sure || (w.half > 3 && (!w.oneway || w.lanes < 3)), low: w.deck < 0 && w.rank > 0 })),
        segments: all, owner, grid: near, walls, wallGrid, size,
        above: (i) => {
          const { z, roof } = level[owner[i]];
          const k = i - first[owner[i]];
          return !!z && (Math.min(z[k], z[k + 1]) > 0.6 || (roof && Math.max(z[k], z[k + 1]) < -1.5));
        },
      },
      planted,
    ); // prettier-ignore
    for (let i = 0; i < fill.length; i += 2) over.push(strips.vertex(fill[i], fill[i + 1], 0, 0, 0, 1, FACE.plain));
    return edges;
  }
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
    if (f.type !== 2 || !name || !(String(f.properties.class) in KINDS) || f.properties.class === "busway") continue;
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
    dressed: !!job.quarter,
    signs: job.detail ? shopSigns(tile, size, walls, homes, wallGrid, roadGrid, job.quarter && roomAt) : [],
    stacks: job.quarter && job.detail ? balconies(walls, skins, homes, wallGrid) : new Float32Array(0),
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
    pit: { position: new Float32Array(pit.position), index: new Uint32Array(pit.index) },
    edges,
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
