/**
 * Yolun kenarı: yükselen bordür, kaldırım, refüj ve otoyol bariyeri. Bütün araba yollarının birleşik dış çizgisi
 * çıkarılır; bordür yalnız bu çizgide durur, bu yüzden hiçbir yolun ya da kavşağın içinden geçemez.
 * Ayrı iş parçacığında çalışır, Three.js gerektirmez.
 */
import earcut from "earcut";
import { CELLS, type Grid, look } from "./grid.ts";

/** Kaldırımın yoldan yüksekliği, metre. */
export const KERB = 0.13;
/** Bordür taşının üstten görünen eni. */
export const STONE = 0.17;
/** Yaya geçidinde indirilmiş bordür. */
const LOW = 0.02;
/** Yol boyunca iki durak arası en çok bu kadardır: tepeye uyar. */
const PITCH = 8;

/** Yolun cinsine göre olağan kaldırım, metre. */
const WIDE = [0, 0, 1.6, 2.2, 2.5, 2.8, 1.4, 0];

/** Yüzeyin türü; 0-2 arası kaldırım döşemesi, `guide` eklenirse sarı kabartma şerit de vardır. */
export const EDGE = { interlock: 0, slab: 1, andesite: 2, guide: 4, median: 8, grass: 9, concrete: 10, steel: 11, pit: 12 } as const;

export interface EdgeWay {
  points: number[];
  half: number;
  walk: number;
  rank: number;
  oneway: boolean;
  /** Karo kenarında kesilen uç: komşu karoda sürer. */
  cut: [boolean, boolean];
  /** Uçtaki kavşağın yarıçapı; yoksa -1000. */
  room: [number, number];
  /** Uçlarında yaya geçidi çizilir. */
  crossing: boolean;
  /** Yerde mi; köprüdekinin kenarı burada kurulmaz. */
  low: boolean;
}
export interface EdgeInput {
  ways: EdgeWay[];
  /** Yolların parçaları; `owner` yolun `ways` sırası. */
  segments: ArrayLike<number>;
  owner: ArrayLike<number>;
  grid: Grid;
  walls: ArrayLike<number>;
  wallGrid: Grid;
  size: number;
  /** Yukarıdan geçen parça alttaki kaldırımı kesmez. */
  above?: (segment: number) => boolean;
}
/** Kaldırımın yeri; pürüz ve eşya yüksekliği buradan okunur. */
export interface Kerbs {
  /** Bordür çizgisi, kaldırım solda: x0, y0, x1, y1 */
  line: Float32Array;
  /** Bordürün iki uçtaki yüksekliği, kaldırımın iki uçtaki eni (duvara dayanıyorsa eksi), metre. */
  rise: Float32Array;
  grid: Grid;
}
export interface Edges {
  position: Float32Array;
  /** Bordür boyunca metre, bordürden içeri metre, tür (`EDGE`), en yakın köşeye metre. */
  edge: Float32Array;
  /** Yön ve dış kenara kalan metre / 8. */
  normal: Int8Array;
  index: Uint32Array;
  kerbs: Kerbs;
  /** Bariyerler: çarpınca durdurur. */
  rails: Float32Array;
  railGrid: Grid;
}

/** Köşeyle yolun arasında kalan asfalt: üçgenler, x ve y. */
export type Fill = number[];

/** Doğrunun (p + t·d) bir parçanın kalın hâliyle örtüştüğü aralık; `span` içine yazar. */
const span: [number, number] = [0, 0];
function within(px: number, py: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number, r: number): boolean {
  const ex = bx - ax;
  const ey = by - ay;
  const l = Math.sqrt(ex * ex + ey * ey) || 1e-6;
  const cx = ex / l;
  const cy = ey / l;
  const u = (px - ax) * cx + (py - ay) * cy;
  const v = (py - ay) * cx - (px - ax) * cy;
  const du = dx * cx + dy * cy;
  const dv = dy * cx - dx * cy;
  let lo = Infinity;
  let hi = -Infinity;
  // Gövde
  let t0 = -Infinity;
  let t1 = Infinity;
  if (dv > 1e-9 || dv < -1e-9) {
    const a = (-r - v) / dv;
    const b = (r - v) / dv;
    t0 = a < b ? a : b;
    t1 = a < b ? b : a;
  } else if (v > r || v < -r) t1 = -Infinity;
  if (du > 1e-9 || du < -1e-9) {
    const a = -u / du;
    const b = (l - u) / du;
    t0 = Math.max(t0, a < b ? a : b);
    t1 = Math.min(t1, a < b ? b : a);
  } else if (u < 0 || u > l) t1 = -Infinity;
  if (t1 > t0) {
    lo = t0;
    hi = t1;
  }
  // Yuvarlak uçlar
  const dd = dx * dx + dy * dy;
  for (let k = 0; k < 2; k++) {
    const w = u - k * l;
    const b = w * du + v * dv;
    const q = b * b - dd * (w * w + v * v - r * r);
    if (q <= 0) continue;
    const s = Math.sqrt(q);
    lo = Math.min(lo, (-b - s) / dd);
    hi = Math.max(hi, (-b + s) / dd);
  }
  span[0] = lo;
  span[1] = hi;
  return hi > lo;
}

/** Kenar çizgisinin kesintisiz bir bölümü; kaldırım gidişin solundadır. */
interface Run {
  way: number;
  x: number[];
  y: number[];
  /** Yolun başından metre. */
  s: number[];
  long: number;
  /** Ucun kesildiği yol; -1 yolun kendi ucu. */
  by: [number, number];
  next: Run | null;
  prev: Run | null;
  /** Yolun hangi yanı ve ucu: çıkmaz sokağın ucu yuvarlak kapanır. */
  side: 0 | 1;
}
interface Chain {
  x: number[];
  y: number[];
  way: number[];
  s: number[];
  /** Yolun solu 0, sağı 1. */
  side: number[];
  /** Boyunca metre. */
  at: number[];
  corners: number[];
  loop: boolean;
  /** Karo kenarında açık kalan uçlar. */
  open: [boolean, boolean];
}

/** Büyüyen sayı dizisi: yüz binlerce köşe tek tek nesneye dönüşmeden birikir. */
class Pile<T extends Float32Array | Uint32Array | Int8Array> {
  n = 0;
  data: T;
  private kind: new (size: number) => T;
  constructor(kind: new (size: number) => T, room: number) {
    this.kind = kind;
    this.data = new kind(room);
  }
  /** `more` sayılık yer açar ve ilkinin sırasını verir. */
  take(more: number): number {
    const at = this.n;
    this.n += more;
    if (this.n > this.data.length) {
      const bigger = new this.kind(Math.max(this.n, this.data.length * 2));
      bigger.set(this.data);
      this.data = bigger;
    }
    return at;
  }
  add(a: number, b: number, c: number, d: number) {
    const k = this.take(4);
    const { data } = this;
    data[k] = a;
    data[k + 1] = b;
    data[k + 2] = c;
    data[k + 3] = d;
  }
  done(): T {
    return this.data.slice(0, this.n) as T;
  }
}

/** Kısa parçaların ızgarası: `makeGrid` ile aynı biçim, kutusunun değdiği her göze yazılır. */
function gridOf(line: Float32Array, size: number, reach: (i: number) => number): Grid {
  const cell = size / CELLS;
  const n = line.length / 4;
  const box = new Uint8Array(n * 4);
  const count = new Uint32Array(CELLS * CELLS + 1);
  const at = (v: number) => (v <= 0 ? 0 : v >= size ? CELLS - 1 : Math.min(CELLS - 1, Math.floor(v / cell)));
  for (let i = 0; i < n; i++) {
    const [k, r] = [i * 4, reach(i)];
    box[k] = at(Math.min(line[k], line[k + 2]) - r);
    box[k + 1] = at(Math.max(line[k], line[k + 2]) + r);
    box[k + 2] = at(Math.min(-line[k + 1], -line[k + 3]) - r);
    box[k + 3] = at(Math.max(-line[k + 1], -line[k + 3]) + r);
    for (let v = box[k + 2]; v <= box[k + 3]; v++) for (let u = box[k]; u <= box[k + 1]; u++) count[v * CELLS + u + 1]++;
  }
  for (let k = 1; k < count.length; k++) count[k] += count[k - 1];
  const start = count.slice();
  const items = new Uint32Array(start[CELLS * CELLS]);
  for (let i = 0; i < n; i++) for (let v = box[i * 4 + 2]; v <= box[i * 4 + 3]; v++) for (let u = box[i * 4]; u <= box[i * 4 + 1]; u++) items[count[v * CELLS + u]++] = i;
  return { cell, start, items };
}

/** Noktanın parçaya uzaklığı. */
function away(a: ArrayLike<number>, i: number, x: number, y: number): number {
  const k = i * 4;
  const px = x - a[k];
  const py = y - a[k + 1];
  const dx = a[k + 2] - a[k];
  const dy = a[k + 3] - a[k + 1];
  let t = (px * dx + py * dy) / (dx * dx + dy * dy || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - dx * t;
  const ey = py - dy * t;
  return Math.sqrt(ex * ex + ey * ey);
}

const dist = (x: number, y: number) => Math.sqrt(x * x + y * y);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const tidy = (v: number) => Math.min(127, Math.max(-127, Math.round(v * 127)));
const mix = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

export function buildEdges(input: EdgeInput, trees: ArrayLike<number> = []): { edges: Edges; fill: Fill } {
  const { ways, segments, owner, grid, walls, wallGrid, size } = input;
  const total = segments.length / 4;
  const off = new Uint8Array(total);
  /** Parçanın ortası yolun başından kaç metre. */
  const middle = new Float64Array(total);
  const spread = new Float64Array(total);
  const long = new Float64Array(ways.length);
  for (let i = 0; i < total; i++) {
    const l = dist(segments[i * 4 + 2] - segments[i * 4], segments[i * 4 + 3] - segments[i * 4 + 1]);
    middle[i] = long[owner[i]] + l / 2;
    long[owner[i]] += l;
    spread[i] = l / 2;
    if (input.above?.(i)) off[i] = 1;
  }
  const halves = Float64Array.from(ways, (w) => w.half);
  /** Yolun kendi yakın parçası onu kesmez; dönüp kendine değen keser. */
  const own = (i: number, way: number, s: number) => owner[i] === way && Math.abs(middle[i] - s) < halves[way] * 3 + 14 + spread[i];

  const runs = traceRuns();
  const { fill, chains } = join(runs);
  const room = Math.max(1024, total * 40);
  const out = {
    position: new Pile(Float32Array, room * 3), edge: new Pile(Float32Array, room * 4), normal: new Pile(Int8Array, room * 4), index: new Pile(Uint32Array, room * 4),
    line: new Pile(Float32Array, room), rise: new Pile(Float32Array, room), rails: new Pile(Float32Array, 256),
  }; // prettier-ignore
  for (const chain of chains) lay(thin(chain));

  const line = out.line.done();
  const rise = out.rise.done();
  const kerbs: Kerbs = { line, rise, grid: gridOf(line, size, (i) => Math.max(Math.abs(rise[i * 4 + 2]), Math.abs(rise[i * 4 + 3])) + 0.6) };
  for (let i = 0; i < trees.length; i += 4) pit(trees[i], trees[i + 1]);
  const rails = out.rails.done();
  return {
    fill,
    edges: { position: out.position.done(), edge: out.edge.done(), normal: out.normal.done(), index: out.index.done(), kerbs, rails, railGrid: gridOf(rails, size, () => 3) },
  };

  /** Her yolun iki kenarı; başka yolun içinde kalan yeri kesilir. */
  function traceRuns(): Run[] {
    const runs: Run[] = [];
    ways.forEach((w, way) => {
      if (!w.low || w.points.length < 4) return;
      const stops: number[] = [];
      if (w.crossing) {
        const [a, b] = [w.room[0] + 2.8, long[way] - w.room[1] - 2.8];
        for (const [on, c] of [[w.room[0] > -100, a], [w.room[1] > -100, b]] as const) if (on) stops.push(c - 2.4, c - 1.6, c + 1.6, c + 2.4);
      }
      for (const side of [0, 1] as const) {
        const [x, y, s] = offset(w, way, side, stops);
        let run = null as Run | null;
        /** Son kesen yol; -1 daha kesilmedi. */
        let last = -1;
        const close = (by: number) => {
          if (run) {
            run.by[1] = by;
            if (run.long > 0.35) runs.push(run);
          }
          run = null;
        };
        for (let i = 1; i < x.length; i++) {
          const [px, py, dx, dy] = [x[i - 1], y[i - 1], x[i] - x[i - 1], y[i] - y[i - 1]];
          const l = Math.sqrt(dx * dx + dy * dy);
          if (l < 1e-4) continue;
          const [mx, my, ms] = [px + dx / 2, py + dy / 2, (s[i] + s[i - 1]) / 2];
          // Örtülen aralıklar; çoğu parçada hiç yoktur.
          let covers: [number, number, number][] | null = null;
          look(grid, mx, my, (j) => {
            if (off[j]) return;
            // Keskin dönüşte yol kendi iç kenarını da örter; yumuşak dönüşte örtmesin diye pay daha geniştir.
            const r = halves[owner[j]] - (own(j, way, ms) ? 0.3 : 0.06);
            if (away(segments, j, mx, my) > r + l / 2) return;
            const ax = segments[j * 4];
            const ay = segments[j * 4 + 1];
            const bx = segments[j * 4 + 2];
            const by = segments[j * 4 + 3];
            if (!within(px, py, dx, dy, ax, ay, bx, by, r)) return;
            const [t0, t1] = [Math.max(0, span[0]), Math.min(1, span[1])];
            if (t1 > t0) (covers ??= []).push([t0, t1, owner[j]]);
          });
          const point = (t: number) => {
            run!.x.push(px + dx * t);
            run!.y.push(py + dy * t);
            run!.s.push(lerp(s[i - 1], s[i], t));
          };
          const keep = (t0: number, t1: number, by: number) => {
            if (!run) {
              run = { way, x: [], y: [], s: [], long: 0, by: [by, -1], next: null, prev: null, side };
              point(t0);
            }
            if ((t1 - t0) * l > 1e-3) point(t1);
            run.long += (t1 - t0) * l;
          };
          if (!covers) {
            keep(0, 1, last);
            continue;
          }
          (covers as [number, number, number][]).sort((a, b) => a[0] - b[0]);
          let t = 0;
          for (const [t0, t1, by] of covers as [number, number, number][]) {
            if (t0 > t + 1e-6) keep(t, t0, last);
            if (t1 > t) {
              close(by);
              last = by;
              t = t1;
            }
          }
          if (t < 1) keep(t, 1, last);
        }
        close(-1);
      }
    });
    return runs;
  }

  /** Yolun kenar çizgisi: çizilen asfaltın kenarıyla aynı köşelerden geçer. */
  function offset(w: EdgeWay, way: number, side: 0 | 1, stops: number[]): [number[], number[], number[]] {
    const { half } = w;
    const points = sparse(w.points);
    const [x, y, s] = [[], [], []] as number[][];
    const n = points.length / 2;
    let along = 0;
    let [lx, ly] = [0, 0];
    const e = side ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const [cx, cy] = [points[i * 2], points[i * 2 + 1]];
      const [px, py] = i ? [cx - points[i * 2 - 2], cy - points[i * 2 - 1]] : [0, 0];
      const [qx, qy] = i < n - 1 ? [points[i * 2 + 2] - cx, points[i * 2 + 3] - cy] : [0, 0];
      const [pl, ql] = [dist(px, py), dist(qx, qy)];
      let [nx, ny] = [-(pl ? py / pl : 0) - (ql ? qy / ql : 0), (pl ? px / pl : 0) + (ql ? qx / ql : 0)];
      const l = dist(nx, ny);
      if (l < 0.3) [nx, ny] = pl ? [-py / pl, px / pl] : [-qy / (ql || 1), qx / (ql || 1)];
      else {
        const k = pl && ql ? Math.min(1.6, 2 / l) / l : 1 / l;
        [nx, ny] = [nx * k, ny * k];
      }
      const [ex, ey] = [cx + nx * half * e, cy + ny * half * e];
      if (i) {
        const marks: number[] = [];
        const pieces = Math.ceil(pl / PITCH);
        for (let k = 1; k < pieces; k++) marks.push(along + (pl * k) / pieces);
        for (const v of stops) if (v > along + 0.05 && v < along + pl - 0.05) marks.push(v);
        marks.sort((a, b) => a - b);
        for (const v of marks) {
          const t = (v - along) / pl;
          x.push(lerp(lx, ex, t));
          y.push(lerp(ly, ey, t));
          s.push(v);
        }
        along += pl;
      }
      x.push(ex);
      y.push(ey);
      s.push(along);
      [lx, ly] = [ex, ey];
    }
    if (side) for (const list of [x, y, s]) list.reverse();
    long[way] = along;
    return [x, y, s];
  }

  /** Gözle seçilmeyen köşeler atılır: düz giden yolda kesit azalır. */
  function sparse(p: number[]): number[] {
    const out = [p[0], p[1]];
    let from = 0;
    for (let i = 2; i < p.length - 2; i += 2) {
      const [dx, dy] = [p[i + 2] - p[from], p[i + 3] - p[from + 1]];
      const l = Math.sqrt(dx * dx + dy * dy) || 1;
      let far = 0;
      for (let k = from + 2; k <= i; k += 2) far = Math.max(far, Math.abs((p[k] - p[from]) * dy - (p[k + 1] - p[from + 1]) * dx) / l);
      if (far < 0.05 && l < 60) continue;
      out.push(p[i], p[i + 1]);
      from = i;
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    return out;
  }

  function covered(x: number, y: number, inset: number): boolean {
    let hit = false;
    look(grid, x, y, (j) => {
      if (!hit && !off[j] && away(segments, j, x, y) < halves[owner[j]] - inset) hit = true;
    });
    return hit;
  }

  /** Bölümler köşelerde birbirine bağlanır: biri ötekinin yolunda kesildiyse aynı köşede buluşurlar. */
  function join(runs: Run[]): { chains: Chain[]; fill: Fill } {
    const fill: Fill = [];
    // Çıkmaz sokağın ucu: aynı yolun iki kenarı
    const tips = new Map<number, Run>();
    for (const r of runs) if (r.by[r.side ? 0 : 1] === -1 && !ways[r.way].cut[1]) tips.set(r.way * 4 + r.side, r);
    for (const r of runs) if (r.by[r.side ? 1 : 0] === -1 && !ways[r.way].cut[0]) tips.set(r.way * 4 + 2 + r.side, r);
    const dead = new Set<Run>();
    const atTip = (r: Run, end: 0 | 1) => {
      const w = ways[r.way];
      const tail = (r.side === 0) === (end === 1);
      const [tx, ty] = tail ? [w.points[w.points.length - 2], w.points[w.points.length - 1]] : w.points;
      const k = end ? r.x.length - 1 : 0;
      return dist(r.x[k] - tx, r.y[k] - ty) < w.half * 1.7;
    };
    ways.forEach((w, k) => {
      for (const tail of [0, 1]) {
        const from = tips.get(k * 4 + (tail ? 0 : 3));
        const to = tips.get(k * 4 + (tail ? 1 : 2));
        if (!from || !to || from.next || to.prev || !atTip(from, 1) || !atTip(to, 0)) continue;
        const n = w.points.length;
        const [x, y, bx, by] = tail ? [w.points[n - 2], w.points[n - 1], w.points[n - 4], w.points[n - 3]] : [w.points[0], w.points[1], w.points[2], w.points[3]];
        const l = dist(x - bx, y - by) || 1;
        // Ucun hemen ötesinde başka yol varsa çıkmaz değildir.
        if (covered(x + ((x - bx) / l) * (w.half + 0.3), y + ((y - by) / l) * (w.half + 0.3), 0)) continue;
        from.next = to;
        to.prev = from;
        dead.add(from);
      }
    });
    const cells = new Map<number, Run[]>();
    const cell = 6;
    const key = (x: number, y: number) => Math.floor(x / cell) * 4096 + Math.floor(-y / cell);
    for (const r of runs) {
      if (r.prev) continue;
      const k = key(r.x[0], r.y[0]);
      const list = cells.get(k);
      if (list) list.push(r);
      else cells.set(k, [r]);
    }
    const pairs: [number, Run, Run, boolean][] = [];
    for (const a of runs) {
      if (a.next) continue;
      const n = a.x.length - 1;
      for (let u = -1; u <= 1; u++)
        for (let v = -1; v <= 1; v++)
          for (const b of cells.get(key(a.x[n] + u * cell, a.y[n] + v * cell)) ?? []) {
            const d = dist(b.x[0] - a.x[n], b.y[0] - a.y[n]);
            if (d > 6 || (a === b && a.long < 4)) continue;
            const kin = a.by[1] === b.way || b.by[0] === a.way || (a.by[1] >= 0 && a.by[1] === b.by[0]);
            if (d < 1.2 || kin) pairs.push([d + (kin ? 0 : 0.6), a, b, kin]);
          }
    }
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [d, a, b, kin] of pairs) {
      if (a.next || b.prev) continue;
      const n = a.x.length - 1;
      // Genişleyen yolun yuvarlak ucunu kiriş keser; o kadarı sayılmaz.
      const slack = kin ? 0.35 + (d * d) / 20 : 0.35;
      if (d > 1 && [0.3, 0.5, 0.7].some((t) => covered(lerp(a.x[n], b.x[0], t), lerp(a.y[n], b.y[0], t), slack))) continue;
      a.next = b;
      b.prev = a;
    }

    const chains: Chain[] = [];
    const seen = new Set<Run>();
    const follow = (first: Run, loop: boolean) => {
      const c: Chain = { x: [], y: [], way: [], s: [], side: [], at: [], corners: [], loop, open: [false, false] };
      const put = (x: number, y: number, way: number, s: number, side: number) => {
        const n = c.x.length - 1;
        const step = n < 0 ? 0 : dist(x - c.x[n], y - c.y[n]);
        if (n >= 0 && step < 0.12) return;
        c.x.push(x);
        c.y.push(y);
        c.way.push(way);
        c.s.push(s);
        c.side.push(side);
        c.at.push(n < 0 ? 0 : c.at[n] + step);
      };
      const edge = (r: Run, end: 0 | 1) => {
        const w = ways[r.way];
        return r.by[end] < 0 && w.cut[(r.side === 0) === (end === 1) ? 1 : 0];
      };
      c.open[0] = !loop && edge(first, 0);
      let trim = 0;
      if (loop) {
        // Döngünün ilk köşesi de yuvarlanır: son bölümden başa dönüş önceden bilinir.
        let last = first;
        while (last.next !== first) last = last.next!;
        trim = corner(last, first)?.t ?? 0;
      }
      for (let r: Run | null = first; r; r = r.next) {
        seen.add(r);
        const turn: Corner | null = r.next && !dead.has(r) ? corner(r, r.next) : null;
        const stop = r.long - (turn?.t ?? 0);
        let run = 0;
        for (let i = 0; i < r.x.length; i++) {
          const step = i ? dist(r.x[i] - r.x[i - 1], r.y[i] - r.y[i - 1]) : 0;
          for (const v of [trim, stop]) if (i && v > run && v < run + step) put(lerp(r.x[i - 1], r.x[i], (v - run) / step), lerp(r.y[i - 1], r.y[i], (v - run) / step), r.way, lerp(r.s[i - 1], r.s[i], (v - run) / step), r.side);
          run += step;
          if (run >= trim && run <= stop) put(r.x[i], r.y[i], r.way, r.s[i], r.side);
        }
        trim = 0;
        if (r.next && dead.has(r)) {
          // Çıkmazın yuvarlak ucu, gidişe göre sağa döner.
          const w = ways[r.way];
          const n = w.points.length;
          const tail = r.side === 0;
          const [x, y] = tail ? [w.points[n - 2], w.points[n - 1]] : w.points;
          const from = Math.atan2(r.y[r.y.length - 1] - y, r.x[r.x.length - 1] - x);
          for (let k = 1; k < 8; k++) put(x + Math.cos(from - (k * Math.PI) / 8) * w.half, y + Math.sin(from - (k * Math.PI) / 8) * w.half, r.way, tail ? long[r.way] : 0, r.side);
        } else if (r.next && turn) {
          const [bx, by, bs] = head(r.next, turn.t);
          const n = c.x.length - 1;
          const [ax, ay] = [c.x[n], c.y[n]];
          const bends = Math.max(2, Math.min(6, Math.ceil(turn.turn / (turn.t > 2 ? 0.34 : 0.7))));
          let [ox, oy] = [ax, ay];
          for (let k = 1; k <= bends; k++) {
            const t = k / bends;
            const x = (1 - t) ** 2 * ax + 2 * t * (1 - t) * turn.x + t * t * bx;
            const y = (1 - t) ** 2 * ay + 2 * t * (1 - t) * turn.y + t * t * by;
            fill.push(turn.x, turn.y, ox, oy, x, y);
            [ox, oy] = [x, y];
            const mine = t < 0.5;
            if (k === Math.ceil(bends / 2)) c.corners.push(c.x.length);
            put(x, y, mine ? r.way : r.next.way, mine ? r.s[r.s.length - 1] : k === bends ? bs : r.next.s[0], mine ? r.side : r.next.side);
          }
          trim = turn.t;
        } else if (r.next && sharp(r, r.next)) c.corners.push(c.x.length);
        if (!r.next) c.open[1] = edge(r, 1);
        if (r.next === first) break;
      }
      if (loop && c.x.length > 2) put(c.x[0], c.y[0], c.way[0], c.s[0], c.side[0]);
      if (c.x.length > 1 && c.at[c.at.length - 1] > (loop ? 5 : c.open[0] || c.open[1] ? 0 : 2.5)) chains.push(c);
    };
    for (const r of runs) if (!r.prev) follow(r, false);
    for (const r of runs) if (!seen.has(r)) follow(r, true);
    return { chains, fill };
  }

  /** Bölümün başından `t` metre ötesi. */
  function head(r: Run, t: number): [number, number, number] {
    let left = t;
    for (let i = 1; i < r.x.length; i++) {
      const l = dist(r.x[i] - r.x[i - 1], r.y[i] - r.y[i - 1]);
      if (left <= l) return [lerp(r.x[i - 1], r.x[i], left / l), lerp(r.y[i - 1], r.y[i], left / l), lerp(r.s[i - 1], r.s[i], left / l)];
      left -= l;
    }
    return [r.x[r.x.length - 1], r.y[r.y.length - 1], r.s[r.s.length - 1]];
  }
  /** Ucun yönü; birkaç santimlik kırıntıdan değil bir metreden okunur. */
  function heading(r: Run, end: 0 | 1): [number, number] {
    const n = r.x.length - 1;
    const [ox, oy] = end ? [r.x[n], r.y[n]] : [r.x[0], r.y[0]];
    let i = end ? n - 1 : 1;
    while (i > 0 && i < n && dist(r.x[i] - ox, r.y[i] - oy) < 1) i += end ? -1 : 1;
    const [dx, dy] = end ? [ox - r.x[i], oy - r.y[i]] : [r.x[i] - ox, r.y[i] - oy];
    const l = dist(dx, dy) || 1;
    return [dx / l, dy / l];
  }
  function sharp(a: Run, b: Run): boolean {
    const [[ax, ay], [bx, by]] = [heading(a, 1), heading(b, 0)];
    return ax * bx + ay * by < 0.8;
  }

  type Corner = { x: number; y: number; t: number; turn: number };
  /** Sokak köşesi: bordür burada yuvarlanır. Yarıçap yolun büyüklüğünden, köşedeki binaya kalan yerden küçük. */
  function corner(a: Run, b: Run): Corner | null {
    const [[ax, ay], [bx, by]] = [heading(a, 1), heading(b, 0)];
    const turn = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    if (turn < 0.42 || turn > 2.9) return null;
    const n = a.x.length - 1;
    const [ex, ey, sx, sy] = [a.x[n], a.y[n], b.x[0], b.y[0]];
    let [x, y] = [(ex + sx) / 2, (ey + sy) / 2];
    if (dist(ex - sx, ey - sy) > 0.4) {
      const k = ax * by - ay * bx;
      const t = ((sx - ex) * by - (sy - ey) * bx) / k;
      if (t > -4 && t < 5) [x, y] = [ex + ax * t, ey + ay * t];
    }
    let room = 4;
    look(wallGrid, x, y, (i) => (room = Math.min(room, away(walls, i, x, y))));
    const rank = Math.max(ways[a.way].rank, ways[b.way].rank);
    const least = Math.min(ways[a.way].rank, ways[b.way].rank);
    const wish = least < 2 ? 1.6 : rank > 3 && least > 2 ? 6 : rank > 2 ? 4.5 : 3.2;
    // Yayın ortası köşeden t·cos(dönüş/2)/2 kadar uzaklaşır; bina ile arasında en az bir bordür kalır.
    const t = Math.min(wish, (2 * Math.max(0, room - 0.3)) / Math.cos(turn / 2), a.long * 0.45, b.long * 0.45);
    return t > 0.25 ? { x, y, t, turn } : null;
  }

  /** (x, y) noktasından (nx, ny) yönünde ilk araba yoluna kadar olan yer; `other` o yol. */
  function gap(x: number, y: number, nx: number, ny: number, way: number, s: number, from = 0): [number, number] {
    let [best, other] = [from + 7, -1];
    const [mx, my] = [x + nx * (from + 3.5), y + ny * (from + 3.5)];
    look(grid, mx, my, (j) => {
      if (off[j]) return;
      const r = halves[owner[j]];
      if (away(segments, j, mx, my) > r + 3.6 || own(j, way, s)) return;
      if (!within(x, y, nx, ny, segments[j * 4], segments[j * 4 + 1], segments[j * 4 + 2], segments[j * 4 + 3], r)) return;
      // Kenarın kendisi komşu yolun yuvarlak ucuna sürtüyorsa engel sayılmaz.
      if (span[1] < 0.35 || (span[0] < 0.05 && span[1] < 2.5) || span[0] >= best) return;
      best = Math.max(0, span[0]);
      other = owner[j];
    });
    return [best, other];
  }
  function wall(x: number, y: number, nx: number, ny: number, reach: number): number {
    let best = reach;
    look(wallGrid, x + nx * 2.4, y + ny * 2.4, (i) => {
      const ax = walls[i * 4] - x;
      const ay = walls[i * 4 + 1] - y;
      const ex = walls[i * 4 + 2] - walls[i * 4];
      const ey = walls[i * 4 + 3] - walls[i * 4 + 1];
      const k = nx * ey - ny * ex;
      if (k > -1e-6 && k < 1e-6) return;
      const t = (ax * ey - ay * ex) / k;
      if (t < 0 || t >= best) return;
      const u = (ax * ny - ay * nx) / k;
      if (u >= -0.02 && u <= 1.02) best = t;
    });
    return best;
  }

  /** Yedi metreden geniş refüj: karşıdaki yola kadar olan yer; arada bina varsa ya da yol uzaksa 0. */
  function lawn(x: number, y: number, nx: number, ny: number, way: number, s: number): number {
    for (const from of [7, 14]) {
      if (wall(x + nx * (from - 2), y + ny * (from - 2), nx, ny, 6) < 6) return 0;
      const [g, other] = gap(x, y, nx, ny, way, s, from);
      if (other >= 0) return ways[other].rank > 2 && wall(x + nx * (g - 4), y + ny * (g - 4), nx, ny, 6) > 4 ? g : 0;
    }
    return 0;
  }

  /** Yaya geçidinde bordür iner. */
  function height(way: number, s: number): number {
    const w = ways[way];
    if (!w.crossing) return KERB;
    let low = 9;
    if (w.room[0] > -100) low = Math.abs(s - w.room[0] - 2.8);
    if (w.room[1] > -100) low = Math.min(low, Math.abs(long[way] - s - w.room[1] - 2.8));
    return lerp(LOW, KERB, Math.min(1, Math.max(0, (low - 1.6) / 0.8)));
  }

  function vertex(x: number, y: number, z: number, along: number, d: number, kind: number, mouth: number, nx: number, ny: number, nz: number, rest: number): number {
    const p = out.position.take(3);
    const { position, edge, normal } = out;
    position.data[p] = x;
    position.data[p + 1] = y;
    position.data[p + 2] = z;
    edge.add(along, d, kind, mouth);
    normal.add(tidy(nx), tidy(ny), tidy(nz), tidy(rest / 8));
    return p / 3;
  }
  function quad(a: number, b: number, c: number, d: number) {
    const k = out.index.take(6);
    const { data } = out.index;
    data[k] = data[k + 3] = a;
    data[k + 1] = b;
    data[k + 2] = data[k + 4] = c;
    data[k + 5] = d;
  }

  /** Düz giden yerdeki gereksiz köşeler atılır. */
  function thin(c: Chain): Chain {
    const n = c.x.length;
    const corners = new Set(c.corners);
    const keep: number[] = [0];
    const moved = new Map<number, number>();
    for (let i = 1; i < n; i++) {
      const p = keep[keep.length - 1];
      // İki yolun ucu birkaç santim üst üste biner: geri dönen köşe kaldırımı ters çevirir.
      const [ex, ey] = [c.x[i] - c.x[p], c.y[i] - c.y[p]];
      let drop = i < n - 1 && ex * ex + ey * ey < 1.5 && ex * (c.x[i + 1] - c.x[i]) + ey * (c.y[i + 1] - c.y[i]) < 0;
      if (!drop && i < n - 1 && !corners.has(i) && c.way[i] === c.way[p] && c.way[i] === c.way[i + 1] && c.side[p] === c.side[i + 1]) {
        const [dx, dy] = [c.x[i + 1] - c.x[p], c.y[i + 1] - c.y[p]];
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        drop = l < PITCH + 0.5 && Math.abs((c.x[i] - c.x[p]) * dy - (c.y[i] - c.y[p]) * dx) / l < 0.035 && Math.abs(height(c.way[i], c.s[i]) - lerp(height(c.way[p], c.s[p]), height(c.way[i], c.s[i + 1]), (c.at[i] - c.at[p]) / (c.at[i + 1] - c.at[p]))) < 0.012;
      }
      if (drop) continue;
      if (corners.has(i)) moved.set(i, keep.length);
      keep.push(i);
    }
    if (keep.length === n) return c;
    const pick = (list: number[]) => keep.map((i) => list[i]);
    return { ...c, x: pick(c.x), y: pick(c.y), way: pick(c.way), s: pick(c.s), side: pick(c.side), at: pick(c.at), corners: c.corners.map((i) => moved.get(i) ?? keep.length - 1) };
  }

  /** Zincir boyunca kesitleri dizer. */
  function lay(c: Chain) {
    interface Station {
      x: number;
      y: number;
      nx: number;
      ny: number;
      way: number;
      side: number;
      at: number;
      s: number;
      mouth: number;
      bend: number;
      /** Kaldırımın eni; 0: burada kaldırım yok. */
      w: number;
      h: number;
      /** Dış kenarı duvara ya da karşı bordüre dayanır. */
      shut: boolean;
      middle: boolean;
      gap: number;
      other: number;
      /** 0 yok, 1 beton, 2 çelik */
      rail: number;
      wall: number;
      /** Kaldırımın ardındaki çimin bittiği yer; yoksa 0. */
      lawn: number;
    }
    const n = c.x.length;
    const end = c.at[n - 1];
    if (!c.way.some((k) => ways[k].walk > 0 || ways[k].rank > 5)) return;
    /** Her köşenin, seçilen sokak köşelerinin en yakınına uzaklığı; iki geçişte bulunur. */
    const reachTo = (list: number[]) => {
      const d = new Float64Array(n).fill(30);
      for (const i of list) d[Math.min(n - 1, i)] = 0;
      for (let turn = c.loop ? 2 : 1; turn; turn--) {
        for (let i = 1; i < n; i++) d[i] = Math.min(d[i], d[i - 1] + c.at[i] - c.at[i - 1]);
        for (let i = n - 2; i >= 0; i--) d[i] = Math.min(d[i], d[i + 1] + c.at[i + 1] - c.at[i]);
        if (c.loop) d[0] = d[n - 1] = Math.min(d[0], d[n - 1]);
      }
      return d;
    };
    // Boya yalnız ana yolun köşesindedir; bariyer her köşede durur.
    const mouths = reachTo(c.corners.filter((i) => ways[c.way[Math.max(0, i - 1)]].rank > 2 && ways[c.way[Math.min(n - 1, i + 1)]].rank > 1));
    const bends = reachTo(c.corners);
    const walked = c.way.map((k) => ways[k].walk > 0);
    // Yolların arasında kalan ada: içi de yükselir. Yapı adası olamayacak kadar ince ya da küçüktür.
    let area = 0;
    if (c.loop) for (let i = 1; i < n; i++) area += (c.x[i - 1] * c.y[i] - c.x[i] * c.y[i - 1]) / 2;
    let island = c.loop && area > 0 && (2 * area) / end < 24 && area < 6000 && !c.way.some((k) => ways[k].walk === 0);
    if (island) {
      let free = true;
      for (let i = 1; i < n && free; i++) {
        const l = c.at[i] - c.at[i - 1] || 1;
        for (const deep of [0, 5, 10]) {
          if (deep > area / end) break;
          const [x, y] = [c.x[i] - ((c.y[i] - c.y[i - 1]) / l) * deep, c.y[i] + ((c.x[i] - c.x[i - 1]) / l) * deep];
          look(wallGrid, x, y, (j) => (free &&= away(walls, j, x, y) > 3.5));
        }
      }
      island = free;
    }

    /** Kaldırımsız yola sapan bordür, komşu kaldırımın eni kadar döner ve biter. */
    const back = (i: number): number => {
      if (ways[c.way[i]].rank > 1) return 0;
      for (const step of [-1, 1]) {
        for (let k = i; k >= 0 && k < n && Math.abs(c.at[k] - c.at[i]) < 4; k += step) if (walked[k]) return Math.abs(c.at[k] - c.at[i]) <= ways[c.way[k]].walk + 0.25 ? 1.8 : 0;
      }
      return 0;
    };

    const measure = (x: number, y: number, nx: number, ny: number, way: number, s: number, at: number, extra: number, side: number, mouth: number, bend: number): Station => {
      const w = ways[way];
      const [g, other] = gap(x, y, nx, ny, way, s);
      // Yolun `walk` değeri dar yanına göredir; öteki yanda yer varsa kaldırım kendi genişliğindedir.
      const wish = w.walk ? Math.max(w.walk, WIDE[w.rank]) : extra;
      const st: Station = { x, y, nx, ny, way, side, at, s, mouth, bend, lawn: 0, w: 0, h: height(way, s), shut: false, middle: false, gap: g, other, rail: 0, wall: 99 };
      if (wish || w.rank > 5) st.wall = wall(x, y, nx, ny, 6.2);
      if (wish) {
        if (st.wall < Math.min(wish + 3.2, g)) [st.w, st.shut] = [st.wall + 0.12, true];
        else if (g < Math.min(7, wish * 2 + 2.6)) {
          const both = ways[other].walk > 0 && ways[other].low;
          [st.w, st.shut] = [both ? g / 2 + 0.03 : g - 0.1, both];
          st.middle = both && w.rank > 2 && ways[other].rank > 2;
          if (g < 0.3) st.w = 0;
        } else {
          st.w = wish;
          const far = !island && w.rank > 3 && st.wall > 6 && other < 0 ? lawn(x, y, nx, ny, way, s) : 0;
          // Gidiş yolunun solu refüjdür: kaldırım değil çim vardır.
          if (w.oneway && w.rank > 3 && side === 0) [st.w, st.middle, st.gap, st.shut] = [far ? far / 2 + 0.03 : 2.2, true, 9, far > 0];
          else if (far) st.lawn = far / 2 + 0.03;
        }
        if (island && st.w) [st.middle, st.shut] = [true, true];
      }
      if (w.rank > 5 && bend > 5 && at > 1 && at < end - 1 && !(w.crossing && st.h < KERB)) {
        const facing = other >= 0 && ways[other].rank > 5 && g < 5;
        if (facing) st.rail = g > 0.75 ? 1 : 0;
        else if (st.wall > 6 && g > 2) st.rail = 2;
      }
      return st;
    };

    const stations: Station[] = [];
    for (let i = 0; i < n; i++) {
      const p = i ? i - 1 : c.loop ? n - 2 : 0;
      const q = i < n - 1 ? i + 1 : c.loop ? 1 : n - 1;
      const [px, py, qx, qy] = [c.x[i] - c.x[p], c.y[i] - c.y[p], c.x[q] - c.x[i], c.y[q] - c.y[i]];
      const [pl, ql] = [dist(px, py), dist(qx, qy)];
      let [nx, ny] = [-(pl ? py / pl : 0) - (ql ? qy / ql : 0), (pl ? px / pl : 0) + (ql ? qx / ql : 0)];
      const l = dist(nx, ny) || 1;
      [nx, ny] = [nx / l, ny / l];
      const st = measure(c.x[i], c.y[i], nx, ny, c.way[i], c.s[i], c.at[i], walked[i] ? 0 : back(i), c.side[i], mouths[i], bends[i]);
      // Köşede eğik ölçülen en, düz kesitteki enden uzundur.
      const before = stations[stations.length - 1];
      if (before && before.w && st.w) split(before, st, 0);
      stations.push(st);
    }
    /** İki durak arasında kaldırım başka yola taşıyor ya da duvardan kopuyorsa araya durak girer. */
    function split(a: Station, b: Station, depth: number) {
      const l = b.at - a.at;
      if (depth > 1 || l < 3) return;
      const [ox, oy] = [(a.x + a.nx * a.w + b.x + b.nx * b.w) / 2, (a.y + a.ny * a.w + b.y + b.ny * b.w) / 2];
      const uneven = l > 5 && (a.middle !== b.middle || a.shut !== b.shut);
      if (!uneven && !covered(ox, oy, 0.08)) return;
      let [nx, ny] = [-(b.y - a.y) / l, (b.x - a.x) / l];
      const k = dist(nx, ny) || 1;
      [nx, ny] = [nx / k, ny / k];
      const m = measure((a.x + b.x) / 2, (a.y + b.y) / 2, nx, ny, a.way, (a.way === b.way ? a.s + b.s : a.s * 2) / 2, (a.at + b.at) / 2, a.w, a.side, Math.min(30, a.mouth + l / 2, b.mouth + l / 2), Math.min(30, a.bend + l / 2, b.bend + l / 2));
      split(a, m, depth + 1);
      stations.push(m);
      if (m.w) split(m, b, depth + 1);
    }

    const rank = Math.max(...c.way.map((k) => ways[k].rank));
    const taste = mix(Math.round(c.x[0] / 7), Math.round(c.y[0] / 7));
    const style = rank > 3 ? (taste < 0.6 ? EDGE.andesite : EDGE.slab) : taste < 0.62 ? EDGE.interlock : taste < 0.86 ? EDGE.slab : EDGE.andesite;
    /** Bir kesit: yüzün dibi, tepesi, üstün kenarı ve kaldırımın dış ucu. */
    const section = (st: Station, kind: number): number => {
      const [ox, oy] = [st.x + st.nx * st.w, st.y + st.ny * st.w];
      const first = vertex(st.x, st.y, -0.03, st.at, 0, kind, st.mouth, -st.nx, -st.ny, 0.1, st.w);
      vertex(st.x + st.nx * 0.015, st.y + st.ny * 0.015, st.h, st.at, 0, kind, st.mouth, -st.nx, -st.ny, 0.1, st.w);
      vertex(st.x + st.nx * 0.015, st.y + st.ny * 0.015, st.h, st.at, 0, kind, st.mouth, 0, 0, 1, st.w);
      vertex(ox, oy, KERB, st.at, st.w, kind, st.mouth, 0, 0, 1, 0);
      return first;
    };
    /** Kaldırımın dışa ya da uca bakan alçak yüzü. */
    const lip = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, at0: number, at1: number, kind: number) => {
      const l = dist(bx - ax, by - ay) || 1;
      const [nx, ny] = [(by - ay) / l, -(bx - ax) / l];
      const k = vertex(ax, ay, -0.03, at0, 0, kind, 30, nx, ny, 0.1, 1);
      vertex(bx, by, -0.03, at1, 0, kind, 30, nx, ny, 0.1, 1);
      vertex(bx, by, bz, at1, 0, kind, 30, nx, ny, 0.1, 1);
      vertex(ax, ay, az, at0, 0, kind, 30, nx, ny, 0.1, 1);
      quad(k, k + 1, k + 2, k + 3);
    };
    const breadth = (st: Station) => (island ? -14 : st.lawn ? -st.lawn : st.shut ? -st.w : st.w);
    /** Açık kenarın alçak yüzü: iki köşe, komşu kesitle paylaşılır. */
    const hem = (st: Station, kind: number) => {
      const [x, y] = [st.x + st.nx * st.w, st.y + st.ny * st.w];
      const k = vertex(x, y, -0.03, st.at, 0, kind, 30, st.nx, st.ny, 0.1, 1);
      vertex(x, y, KERB, st.at, 0, kind, 30, st.nx, st.ny, 0.1, 1);
      return k;
    };
    let [held, heldKind, hemmed] = [-1, -1, -1];
    for (let i = 1; i < stations.length; i++) {
      const [a, b] = [stations[i - 1], stations[i]];
      const on = a.w > 0 && b.w > 0;
      if (!on || b.at - a.at < 1e-3) {
        held = hemmed = -1;
        if (!on) continue;
      }
      const middle = a.middle && b.middle;
      const kind = middle ? (Math.min(a.gap, b.gap) > 2.2 ? EDGE.grass : EDGE.median) : style + (rank > 2 && !a.middle && !b.middle && Math.min(a.w, b.w) > 2.1 ? EDGE.guide : 0);
      const first = held >= 0 && heldKind === kind ? held : section(a, kind);
      const next = section(b, kind);
      quad(first, first + 1, next + 1, next);
      quad(first + 2, first + 3, next + 3, next + 2);
      [held, heldKind] = [next, kind];
      out.line.add(a.x, a.y, b.x, b.y);
      out.rise.add(a.h, b.h, breadth(a), breadth(b));
      if (!a.shut && !b.shut && !(a.lawn && b.lawn)) {
        const from = hemmed >= 0 ? hemmed : hem(a, kind);
        hemmed = hem(b, kind);
        quad(from, hemmed, hemmed + 1, from + 1);
      } else hemmed = -1;
      if (a.lawn && b.lawn && !middle) {
        const q = [a, b].flatMap((st) => [st.w, st.lawn].map((d) => vertex(st.x + st.nx * d, st.y + st.ny * d, KERB, st.at, d === st.w ? 0.4 : 3, EDGE.grass, 30, 0, 0, 1, 8)));
        quad(q[0], q[1], q[3], q[2]);
      }
      // Biten kaldırımın ucu kapanır.
      const opens = i === 1 ? !c.loop && !c.open[0] : !(stations[i - 2].w > 0);
      const closes = i === stations.length - 1 ? !c.loop && !c.open[1] : !(stations[i + 1].w > 0);
      if (opens) lip(a.x + a.nx * a.w, a.y + a.ny * a.w, KERB, a.x, a.y, a.h, 0, a.w, kind);
      if (closes) lip(b.x, b.y, b.h, b.x + b.nx * b.w, b.y + b.ny * b.w, KERB, 0, b.w, kind);
    }
    if (island) {
      const ring: number[] = [];
      for (const st of stations.slice(0, -1)) ring.push(st.x + st.nx * STONE, st.y + st.ny * STONE);
      const first = out.position.n / 3;
      const kind = (2 * area) / end > 2.4 ? EDGE.grass : EDGE.median;
      for (let i = 0; i < ring.length; i += 2) vertex(ring[i], ring[i + 1], KERB - 0.006, 0, 2, kind, 30, 0, 0, 1, 8);
      const faces = earcut(ring);
      const at = out.index.take(faces.length);
      faces.forEach((v, i) => (out.index.data[at + i] = first + v));
    }
    // Birkaç metrelik ray parçası tek başına durmaz.
    for (let i = 0; i < stations.length; i++) {
      const { rail } = stations[i];
      let k = i;
      while (k + 1 < stations.length && stations[k + 1].rail === rail) k++;
      if (rail && stations[k].at - stations[i].at < 20) for (let j = i; j <= k; j++) stations[j].rail = 0;
      i = k;
    }
    for (let i = 1; i < stations.length; i++) barrier(stations[i - 1], stations[i], stations[i - 2], stations[i + 1]);

    function barrier(a: Station, b: Station, before?: Station, after?: Station) {
      if (!a.rail || a.rail !== b.rail || b.at - a.at < 0.02) return;
      const foot = (st: Station) => (st.w > 0 ? KERB : 0);
      const spot = (st: Station, d: number, across: number): [number, number] => [st.x + st.nx * (d + across), st.y + st.ny * (d + across)];
      if (a.rail === 1) {
        // Orta bariyer tektir: iki yolun küçük numaralısı kurar.
        if (a.way > a.other || b.way > b.other) return;
        const [da, db] = [a.gap / 2, b.gap / 2];
        const shape = [[-0.3, 0], [-0.12, 0.33], [-0.08, 0.84], [0.08, 0.84], [0.12, 0.33], [0.3, 0]];
        for (let k = 1; k < shape.length; k++) {
          const [[u0, z0], [u1, z1]] = [shape[k - 1], shape[k]];
          const l = dist(u1 - u0, z1 - z0);
          const [up, side] = [(u1 - u0) / l, -(z1 - z0) / l];
          const v = (st: Station, d: number, u: number, z: number) => vertex(...spot(st, d, u), z + foot(st), st.at, u, EDGE.concrete, 30, st.nx * side, st.ny * side, up, 1);
          const q = v(a, da, u0, z0);
          v(b, db, u0, z0);
          v(b, db, u1, z1);
          v(a, da, u1, z1);
          quad(q, q + 1, q + 2, q + 3);
        }
        out.rails.add(...spot(a, da, 0), ...spot(b, db, 0));
        return;
      }
      const d = 0.42;
      const [[ax, ay], [bx, by]] = [spot(a, d, 0), spot(b, d, 0)];
      // Ucu yere iner: arabaya mızrak gibi bakmaz.
      const [za, zb] = [before?.rail === 2 ? 0 : -0.5, after?.rail === 2 ? 0 : -0.5];
      const k = vertex(ax, ay, 0.44 + za + foot(a), a.at, 0, EDGE.steel, 30, -a.nx, -a.ny, 0, 1);
      vertex(bx, by, 0.44 + zb + foot(b), b.at, 0, EDGE.steel, 30, -b.nx, -b.ny, 0, 1);
      vertex(bx, by, 0.76 + zb + foot(b), b.at, 1, EDGE.steel, 30, -b.nx, -b.ny, 0, 1);
      vertex(ax, ay, 0.76 + za + foot(a), a.at, 1, EDGE.steel, 30, -a.nx, -a.ny, 0, 1);
      quad(k, k + 1, k + 2, k + 3);
      const l = b.at - a.at;
      const posts = Math.max(1, Math.round(l / 4));
      const [tx, ty] = [(bx - ax) / l, (by - ay) / l];
      if (!za && !zb)
        for (let p = 0; p < posts; p++) {
          const t = (p + 0.5) / posts;
          const [x, y] = [lerp(ax, bx, t) + a.nx * 0.09, lerp(ay, by, t) + a.ny * 0.09];
          for (const [ux, uy, nx, ny] of [[tx * 0.06, ty * 0.06, -a.nx, -a.ny], [a.nx * 0.07, a.ny * 0.07, tx, ty]]) {
            const q = vertex(x - ux, y - uy, -0.05, 0, 0.5, EDGE.steel, 30, nx, ny, 0, 1);
            vertex(x + ux, y + uy, -0.05, 0, 0.5, EDGE.steel, 30, nx, ny, 0, 1);
            vertex(x + ux, y + uy, 0.72 + foot(a), 0, 0.5, EDGE.steel, 30, nx, ny, 0, 1);
            vertex(x - ux, y - uy, 0.72 + foot(a), 0, 0.5, EDGE.steel, 30, nx, ny, 0, 1);
            quad(q, q + 1, q + 2, q + 3);
          }
        }
      out.rails.add(ax, ay, bx, by);
    }
  }

  /** Ağacın dibindeki toprak kare; yalnız düz ve geniş kaldırımda. */
  function pit(x: number, y: number) {
    const at = nearest(kerbs, x, y);
    if (!at) return;
    const [i, d] = at;
    const wide = Math.min(Math.abs(rise[i * 4 + 2]), Math.abs(rise[i * 4 + 3]));
    if (d < 0.75 || wide > 6 || d > wide - 0.55 || Math.min(rise[i * 4], rise[i * 4 + 1]) < KERB * 0.95) return;
    const [dx, dy] = [line[i * 4 + 2] - line[i * 4], line[i * 4 + 3] - line[i * 4 + 1]];
    const l = dist(dx, dy) || 1;
    const [ux, uy] = [(dx / l) * 0.55, (dy / l) * 0.55];
    const k = out.position.n / 3;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) vertex(x + ux * u - uy * v, y + uy * u + ux * v, KERB + 0.012, u, v, EDGE.pit, 30, 0, 0, 1, 1);
    quad(k, k + 1, k + 2, k + 3);
  }
}

/** En yakın bordür parçası ve ondan içeri (kaldırıma, +) ya da dışarı (yola, -) uzaklık. */
function nearest({ line, grid }: Pick<Kerbs, "line" | "grid">, x: number, y: number): [i: number, d: number, t: number] | null {
  let [best, d, t, square] = [-1, Infinity, 0, 0];
  look(grid, x, y, (i) => {
    const k = i * 4;
    const ax = line[k];
    const ay = line[k + 1];
    const dx = line[k + 2] - ax;
    const dy = line[k + 3] - ay;
    const l = Math.sqrt(dx * dx + dy * dy) || 1e-6;
    let u = ((x - ax) * dx + (y - ay) * dy) / (l * l);
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = x - ax - dx * u;
    const ey = y - ay - dy * u;
    const away = Math.sqrt(ex * ex + ey * ey);
    if (away > d + 1e-3) return;
    const cross = (dx * (y - ay) - dy * (x - ax)) / l;
    // Köşede iki parça eşit uzaktır: karşıdan bakan karar verir.
    if (away > d - 1e-3 && Math.abs(cross) <= Math.abs(square)) return;
    [best, d, t, square] = [i, away, u, cross];
  });
  return best < 0 ? null : [best, square < 0 ? -d : d, t];
}

/**
 * Karodaki (x, y) noktasında kaldırımın yüksekliği, metre; yolda ve boş arsada 0. Bordür 25 santimde tırmanılır.
 * Çizilen kaldırımın kendisinden okunur: köşe yuvarlağı, refüj ve indirilmiş geçit de sayılır.
 */
export function kerbAt(kerbs: Kerbs, x: number, y: number): number {
  const at = nearest(kerbs, x, y);
  if (!at) return 0;
  const [i, d, t] = at;
  if (d <= 0) return 0;
  const { rise } = kerbs;
  const [w0, w1] = [rise[i * 4 + 2], rise[i * 4 + 3]];
  const wide = lerp(Math.abs(w0), Math.abs(w1), t);
  const edge = lerp(rise[i * 4], rise[i * 4 + 1], t);
  const top = lerp(edge, KERB, Math.min(1, d / Math.max(0.3, wide)));
  const k = Math.min(1, d / 0.25);
  // Duvara dayanan kaldırımın dışı da kaldırımdır; açık olan 25 santimde yere iner.
  const over = w0 < 0 && w1 < 0 ? d - wide - 0.5 : d - wide;
  return top * k * k * (3 - 2 * k) * Math.min(1, Math.max(0, 1 - over / 0.25));
}
