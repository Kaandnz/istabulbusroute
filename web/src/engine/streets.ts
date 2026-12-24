/**
 * Sokaktan yürüyüş. Haritanın zaten indirdiği karolardaki yollardan küçük bir sokak ağı kurar, en kısa
 * yolu bulur. Karolarda kavşak bilgisi yoktur: kesişen ve birbirine değen çizgiler burada bağlanır.
 */
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { LatLon } from "../types.ts";
import { WALK_SPEED } from "./city.ts";

export interface StreetWalk {
  distance: number;
  seconds: number;
  /** Kapıdan durağa bütün köşeler, [boylam, enlem]. */
  path: [number, number][];
}
/** Bir yol parçası; `points`: x, y, x, y... metre. */
export interface Street {
  points: number[];
  /** Yürürken ne kadar kaçınılır; 1 olağan sokak. */
  cost: number;
  /** Köprü ve alt geçit, üstünden geçtiği sokağa bağlanmaz. */
  level: number;
  steps: boolean;
  /** Yalnız çizildiği yönde gidilir; arabayla yol bulurken. */
  oneway?: boolean;
}

const ZOOM = 14;
const MX = 84_000;
const MY = 110_996;
export const toXY = (p: LatLon): [number, number] => [(p.lon - 29) * MX, (p.lat - 41) * MY];
export const toLonLat = (x: number, y: number): [number, number] => [29 + x / MX, 41 + y / MY];

/** Yaya için yolun bedeli; listede olmayan yola girilmez. */
const COST: Record<string, number> = { path: 1, minor: 1, service: 1.08, track: 1.15, tertiary: 1.05, secondary: 1.12, primary: 1.2, trunk: 1.9 };

/** Karodaki yürünebilir yollar. Çizgiler karo kenarında kesilir ki komşu karoyla aynı noktada buluşsun. */
export function streetsOf(tile: VectorTile, x: number, y: number): Street[] {
  const layer = tile.layers.transportation;
  const out: Street[] = [];
  if (!layer) return out;
  const n = 2 ** ZOOM;
  const size = layer.extent;
  const place = (px: number, py: number): [number, number] => {
    const my = Math.PI * (1 - (2 * (y + py / size)) / n);
    return toXY({ lon: ((x + px / size) / n) * 360 - 180, lat: (Math.atan(Math.sinh(my)) * 180) / Math.PI });
  };
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const cost = COST[String(f.properties.class)];
    if (f.type !== 2 || !cost || f.properties.foot === "no" || f.properties.access === "no") continue;
    const tunnel = f.properties.brunnel === "tunnel";
    if (tunnel && f.properties.class !== "path") continue;
    const steps = f.properties.subclass === "steps";
    const level = f.properties.brunnel === "bridge" ? 1 + Number(f.properties.layer ?? 0) : tunnel ? -1 : 0;
    for (const line of f.loadGeometry()) {
      let points: number[] = [];
      const close = () => {
        if (points.length > 2) out.push({ points, cost: steps ? 1.35 : cost, level, steps });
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

/** Parçanın kare içinde kalan bölümü; girişte ve çıkışta kesildiyse işaretli. */
export function clip(ax: number, ay: number, bx: number, by: number, size: number): [number, number, number, number, boolean, boolean] | null {
  let [t0, t1] = [0, 1];
  const [dx, dy] = [bx - ax, by - ay];
  for (const [p, q] of [[-dx, ax], [dx, size - ax], [-dy, ay], [dy, size - ay]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  if (t0 > t1) return null;
  return [ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1, t0 > 0, t1 < 1];
}

const TOUCH = 1.1; // metre; karo çözünürlüğü yaklaşık yarım metre
const NEAR_MISS = 2.2; // ucu yola bu kadar yaklaşan sokak ona bağlıdır
const CELL = 30;

/** Kesişimleri bağlanmış sokak ağı. */
export class StreetGraph {
  private x: number[] = [];
  private y: number[] = [];
  private a: number[] = [];
  private b: number[] = [];
  private long: number[] = [];
  private cost: number[] = [];
  private stepped: boolean[] = [];
  private single: boolean[] = [];
  private first!: Uint32Array;
  private links!: Uint32Array;
  private cells = new Map<number, number[]>();
  /** Düğümün bağlı olduğu parça; yalnızca en büyüğüne yaslanılır. */
  private island!: Int32Array;
  private mainland = -1;

  constructor(streets: Street[]) {
    this.weave(streets);
  }

  private key = (cx: number, cy: number) => (cx + 50_000) * 131_072 + (cy + 50_000);

  private weave(streets: Street[]) {
    const { x, y } = this;
    // 1. Aynı yere düşen köşeler tek düğüm
    const spots = new Map<number, number[]>();
    const node = (px: number, py: number): number => {
      const [cx, cy] = [Math.floor(px / 2), Math.floor(py / 2)];
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const n of spots.get(this.key(cx + dx, cy + dy)) ?? []) if (Math.hypot(x[n] - px, y[n] - py) < TOUCH) return n;
      x.push(px);
      y.push(py);
      const k = this.key(cx, cy);
      const here = spots.get(k);
      if (here) here.push(x.length - 1);
      else spots.set(k, [x.length - 1]);
      return x.length - 1;
    };
    const parts: { a: number; b: number; street: number }[] = [];
    streets.forEach(({ points }, street) => {
      let last = node(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) {
        const next = node(points[i], points[i + 1]);
        if (next !== last) parts.push({ a: last, b: next, street });
        last = next;
      }
    });

    // 2. Kesişen ve değen parçalar bölünür
    const grid = new Map<number, number[]>();
    const over = (p: { a: number; b: number }, visit: (k: number) => void) => {
      const [x0, x1] = [Math.min(x[p.a], x[p.b]) - NEAR_MISS, Math.max(x[p.a], x[p.b]) + NEAR_MISS];
      const [y0, y1] = [Math.min(y[p.a], y[p.b]) - NEAR_MISS, Math.max(y[p.a], y[p.b]) + NEAR_MISS];
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) visit(this.key(cx, cy));
    };
    parts.forEach((p, i) => over(p, (k) => {
      const list = grid.get(k);
      if (list) list.push(i);
      else grid.set(k, [i]);
    }));
    const splits = new Map<number, { at: number; n: number }[]>();
    const split = (i: number, at: number, n: number) => {
      const list = splits.get(i) ?? [];
      if (!list.some((s) => s.n === n)) list.push({ at, n });
      splits.set(i, list);
    };
    const degree = new Uint16Array(x.length);
    for (const p of parts) {
      degree[p.a]++;
      degree[p.b]++;
    }
    const tried = new Set<number>();
    for (const list of grid.values()) {
      for (let u = 0; u < list.length; u++) {
        for (let v = u + 1; v < list.length; v++) {
          const [i, j] = [list[u], list[v]];
          const [p, q] = [parts[i], parts[j]];
          if (p.street === q.street || p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) continue;
          const pair = Math.min(i, j) * parts.length + Math.max(i, j);
          if (tried.has(pair)) continue;
          tried.add(pair);
          // Ucu yola değen sokak: köprü başı da sokağa bağlansın diye kata bakılmaz.
          for (const [end, on, at] of [[p.a, q, j], [p.b, q, j], [q.a, p, i], [q.b, p, i]] as const) {
            if (degree[end] !== 1) continue;
            const [t, d] = this.foot(x[end], y[end], on.a, on.b);
            if (d < NEAR_MISS && t > 0 && t < 1) split(at, t, end);
          }
          if (streets[p.street].level !== streets[q.street].level) continue;
          const [ax, ay, cx, cy] = [x[p.a], y[p.a], x[q.a], y[q.a]];
          const [rx, ry, sx, sy] = [x[p.b] - ax, y[p.b] - ay, x[q.b] - cx, y[q.b] - cy];
          const cross = rx * sy - ry * sx;
          if (Math.abs(cross) < 1e-6) continue;
          const t = ((cx - ax) * sy - (cy - ay) * sx) / cross;
          const w = ((cx - ax) * ry - (cy - ay) * rx) / cross;
          if (t <= 0 || t >= 1 || w <= 0 || w >= 1) continue;
          const n = node(ax + rx * t, ay + ry * t);
          if (n !== p.a && n !== p.b) split(i, t, n);
          if (n !== q.a && n !== q.b) split(j, w, n);
        }
      }
    }

    // 3. Kenarlar
    parts.forEach((p, i) => {
      const { cost, steps, oneway } = streets[p.street];
      const chain = [p.a, ...(splits.get(i) ?? []).sort((s, t) => s.at - t.at).map((s) => s.n), p.b];
      for (let k = 1; k < chain.length; k++) {
        if (chain[k] === chain[k - 1]) continue;
        this.a.push(chain[k - 1]);
        this.b.push(chain[k]);
        this.long.push(Math.hypot(x[chain[k]] - x[chain[k - 1]], y[chain[k]] - y[chain[k - 1]]));
        this.cost.push(cost);
        this.stepped.push(steps);
        this.single.push(!!oneway);
      }
    });
    const count = new Uint32Array(x.length + 1);
    this.a.forEach((n, e) => {
      count[n + 1]++;
      count[this.b[e] + 1]++;
    });
    for (let i = 1; i < count.length; i++) count[i] += count[i - 1];
    this.first = count.slice();
    this.links = new Uint32Array(this.a.length * 2);
    this.a.forEach((n, e) => {
      this.links[count[n]++] = e;
      this.links[count[this.b[e]]++] = e;
      over({ a: n, b: this.b[e] }, (k) => {
        const list = this.cells.get(k);
        if (list) list.push(e);
        else this.cells.set(k, [e]);
      });
    });
    this.explore();
  }

  /** Birbirine bağlı parçalar; avlu yolu gibi kopuk olanlara yaslanılmaz. */
  private explore() {
    this.island = new Int32Array(this.x.length).fill(-1);
    let [best, id] = [0, 0];
    for (let s = 0; s < this.x.length; s++) {
      if (this.island[s] >= 0) continue;
      let sum = 0;
      const stack = [s];
      this.island[s] = id;
      while (stack.length) {
        const n = stack.pop()!;
        for (let k = this.first[n]; k < this.first[n + 1]; k++) {
          const e = this.links[k];
          sum += this.long[e] / 2;
          const m = this.a[e] === n ? this.b[e] : this.a[e];
          if (this.island[m] < 0) {
            this.island[m] = id;
            stack.push(m);
          }
        }
      }
      if (sum > best) [best, this.mainland] = [sum, id];
      id++;
    }
  }

  /** Noktanın parçaya en yakın yeri: oran ve uzaklık. */
  private foot(px: number, py: number, a: number, b: number): [number, number] {
    const { x, y } = this;
    const [dx, dy] = [x[b] - x[a], y[b] - y[a]];
    const t = Math.min(1, Math.max(0, ((px - x[a]) * dx + (py - y[a]) * dy) / (dx * dx + dy * dy || 1)));
    return [t, Math.hypot(px - x[a] - dx * t, py - y[a] - dy * t)];
  }

  private snap(px: number, py: number, stepfree: boolean): { e: number; t: number; d: number } | null {
    let best: { e: number; t: number; d: number } | null = null;
    const [cx, cy] = [Math.floor(px / CELL), Math.floor(py / CELL)];
    for (let r = 0; r <= 12; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          for (const e of this.cells.get(this.key(cx + dx, cy + dy)) ?? []) {
            if (this.island[this.a[e]] !== this.mainland || (stepfree && this.stepped[e])) continue;
            const [t, d] = this.foot(px, py, this.a[e], this.b[e]);
            if (d < (best?.d ?? Infinity)) best = { e, t, d };
          }
        }
      }
      if (((best as { d: number } | null)?.d ?? Infinity) < r * CELL) break;
    }
    return best;
  }

  /**
   * Arabayla en çabuk yol; tek yönler tutulur, `cost` metre başına saniyedir. `heading`: arabanın baktığı
   * yön (doğudan, radyan); verilirse geri dönüp ters yöne çıkmak pahalı sayılır.
   */
  drive(from: LatLon, to: LatLon, heading: number | null, reach = 160): { path: [number, number][]; distance: number; seconds: number } | null {
    const { a, b, x, y, long, cost, single } = this;
    const near = (p: LatLon, most: number) => {
      const [px, py] = toXY(p);
      const found: { e: number; t: number; d: number }[] = [];
      const n = Math.ceil(most / CELL);
      const seen = new Set<number>();
      const [cx, cy] = [Math.floor(px / CELL), Math.floor(py / CELL)];
      for (let dx = -n; dx <= n; dx++)
        for (let dy = -n; dy <= n; dy++)
          for (const e of this.cells.get(this.key(cx + dx, cy + dy)) ?? []) {
            if (seen.has(e) || this.island[a[e]] !== this.mainland) continue;
            seen.add(e);
            const [t, d] = this.foot(px, py, a[e], b[e]);
            if (d < most) found.push({ e, t, d });
          }
      return found.sort((p1, p2) => p1.d - p2.d).slice(0, 12);
    };
    const starts = near(from, reach);
    const ends = near(to, Math.max(reach, 260));
    if (!starts.length || !ends.length) return null;
    const best = new Float64Array(x.length).fill(Infinity);
    const via = new Int32Array(x.length).fill(-1);
    /** Yola hangi parçadan ve nereden girildi. */
    const entry = new Map<number, { e: number; t: number }>();
    const heap: [number, number][] = [];
    const [gx, gy] = toXY(to);
    const quickest = 1 / 27;
    const push = (d: number, n: number) => {
      const key = d + Math.hypot(x[n] - gx, y[n] - gy) * quickest;
      let i = heap.push([key, n]) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (!heap.length) return top;
      heap[0] = last;
      for (let i = 0; ; ) {
        const [l, r] = [i * 2 + 1, i * 2 + 2];
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) return top;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    };
    for (const s of starts) {
      const way = Math.atan2(y[b[s.e]] - y[a[s.e]], x[b[s.e]] - x[a[s.e]]);
      for (const [node, part, turn] of [[b[s.e], 1 - s.t, way], [a[s.e], s.t, way + Math.PI]] as const) {
        if (node === a[s.e] && single[s.e]) continue;
        const against = heading === null ? 0 : (1 - Math.cos(turn - heading)) * 14;
        const d = s.d / 4 + part * long[s.e] * cost[s.e] + against;
        if (d < best[node]) {
          best[node] = d;
          entry.set(node, s);
          push(d, node);
        }
      }
    }
    const goals = new Map<number, { e: number; t: number; extra: number }[]>();
    for (const g of ends)
      for (const [node, part] of [[a[g.e], g.t], [b[g.e], 1 - g.t]] as const) {
        if (node === b[g.e] && single[g.e]) continue;
        goals.set(node, [...(goals.get(node) ?? []), { e: g.e, t: g.t, extra: part * long[g.e] * cost[g.e] + g.d / 1.4 }]);
      }
    let done: { node: number; e: number; t: number; total: number } | null = null;
    while (heap.length) {
      const [key, n] = pop();
      if (done && key >= done.total) break;
      if (key > best[n] + Math.hypot(x[n] - gx, y[n] - gy) * quickest + 1e-6) continue;
      for (const g of goals.get(n) ?? []) if (best[n] + g.extra < (done?.total ?? Infinity)) done = { node: n, e: g.e, t: g.t, total: best[n] + g.extra };
      for (let k = this.first[n]; k < this.first[n + 1]; k++) {
        const e = this.links[k];
        if (single[e] && b[e] === n) continue;
        const m = a[e] === n ? b[e] : a[e];
        const next = best[n] + long[e] * cost[e] + 0.6;
        if (next < best[m]) {
          best[m] = next;
          via[m] = n;
          entry.delete(m);
          push(next, m);
        }
      }
    }
    if (!done) return null;
    const spot = (e: number, t: number): [number, number] => [x[a[e]] + (x[b[e]] - x[a[e]]) * t, y[a[e]] + (y[b[e]] - y[a[e]]) * t];
    const points: [number, number][] = [spot(done.e, done.t)];
    let n = done.node;
    for (; n >= 0; n = via[n]) {
      points.push([x[n], y[n]]);
      if (entry.has(n) && via[n] < 0) break;
    }
    const first = entry.get(n);
    if (first) points.push(spot(first.e, first.t));
    points.reverse();
    const clean = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.5);
    const distance = clean.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - clean[i - 1][0], p[1] - clean[i - 1][1]) : 0), 0);
    return { path: clean.map(([px, py]) => toLonLat(px, py)), distance: Math.round(distance), seconds: Math.round(best[done.node]) };
  }

  /** Bir yerden birçok yere en kısa yürüyüş. Bulunamayan için null. */
  walks(from: LatLon, targets: LatLon[], stepfree = false): (StreetWalk | null)[] {
    const [fx, fy] = toXY(from);
    const start = this.snap(fx, fy, stepfree);
    if (!start) return targets.map(() => null);
    const { a, b, x, y } = this;
    const best = new Float64Array(x.length).fill(Infinity);
    const via = new Int32Array(x.length).fill(-1);
    const heap: [number, number][] = [];
    const push = (d: number, n: number) => {
      if (d >= best[n]) return;
      best[n] = d;
      let i = heap.push([d, n]) - 1;
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heap[up][0] <= heap[i][0]) break;
        [heap[up], heap[i]] = [heap[i], heap[up]];
        i = up;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        for (let i = 0; ; ) {
          const [l, r] = [i * 2 + 1, i * 2 + 2];
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const weight = (e: number) => this.long[e] * this.cost[e] * (stepfree && this.stepped[e] ? 40 : 1);
    push(weight(start.e) * start.t, a[start.e]);
    push(weight(start.e) * (1 - start.t), b[start.e]);
    const ends = targets.map((p) => {
      const [px, py] = toXY(p);
      const at = this.snap(px, py, stepfree);
      return at && { ...at, px, py };
    });
    const waiting = new Set(ends.flatMap((s) => (s ? [a[s.e], b[s.e]] : [])));
    while (heap.length && waiting.size) {
      const [d, n] = pop();
      if (d > best[n]) continue;
      waiting.delete(n);
      for (let k = this.first[n]; k < this.first[n + 1]; k++) {
        const e = this.links[k];
        const m = a[e] === n ? b[e] : a[e];
        const next = d + weight(e);
        if (next < best[m]) {
          via[m] = n;
          push(next, m);
        }
      }
    }
    const foot = (s: { e: number; t: number }): [number, number] => [x[a[s.e]] + (x[b[s.e]] - x[a[s.e]]) * s.t, y[a[s.e]] + (y[b[s.e]] - y[a[s.e]]) * s.t];
    return ends.map((s) => {
      if (!s) return null;
      const points: [number, number][] = [];
      if (s.e === start.e) points.push([s.px, s.py], foot(s), foot(start));
      else {
        const [da, db] = [best[a[s.e]] + weight(s.e) * s.t, best[b[s.e]] + weight(s.e) * (1 - s.t)];
        if (Math.min(da, db) === Infinity) return null;
        points.push([s.px, s.py], foot(s));
        for (let n = da <= db ? a[s.e] : b[s.e]; n >= 0; n = via[n]) points.push([x[n], y[n]]);
        points.push(foot(start));
      }
      points.push([fx, fy]);
      points.reverse();
      const clean = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.3);
      const distance = clean.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - clean[i - 1][0], p[1] - clean[i - 1][1]) : 0), 0);
      return { distance: Math.round(distance), seconds: Math.round(distance / WALK_SPEED), path: clean.map(([px, py]) => toLonLat(px, py)) };
    });
  }
}

const KEEP = 30;
const MARGIN = 260;

/** Karoları indirip saklar, istenen yerin çevresine ağ kurar. */
export class Streets {
  private tiles = new Map<string, Promise<Street[]>>();
  private graphs = new Map<string, StreetGraph>();
  private fetchTile: (z: number, x: number, y: number) => Promise<ArrayBuffer>;
  constructor(fetchTile: (z: number, x: number, y: number) => Promise<ArrayBuffer>) {
    this.fetchTile = fetchTile;
  }

  private tile(x: number, y: number): Promise<Street[]> {
    const key = `${x}/${y}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const made = this.fetchTile(ZOOM, x, y).then((data) => streetsOf(new VectorTile(new PbfReader(new Uint8Array(data))), x, y));
    made.catch(() => this.tiles.delete(key));
    this.tiles.set(key, made);
    if (this.tiles.size > KEEP) this.tiles.delete(this.tiles.keys().next().value!);
    return made;
  }

  private async graph(points: LatLon[]): Promise<StreetGraph> {
    const [lats, lons] = [points.map((p) => p.lat), points.map((p) => p.lon)];
    const [south, north] = [Math.min(...lats) - MARGIN / MY, Math.max(...lats) + MARGIN / MY];
    const [west, east] = [Math.min(...lons) - MARGIN / MX, Math.max(...lons) + MARGIN / MX];
    const key = [south, north, west, east].map((v) => v.toFixed(4)).join();
    const known = this.graphs.get(key);
    if (known) return known;
    const n = 2 ** ZOOM;
    const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
    const ty = (lat: number) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    const wanted: Promise<Street[]>[] = [];
    for (let x = tx(west); x <= tx(east); x++) for (let y = ty(north); y <= ty(south); y++) wanted.push(this.tile(x, y));
    if (wanted.length > 16) throw new Error("alan çok geniş");
    const [x0, y0] = toXY({ lon: west, lat: south });
    const [x1, y1] = toXY({ lon: east, lat: north });
    const inside = (s: Street) => {
      for (let i = 0; i < s.points.length; i += 2) if (s.points[i] > x0 && s.points[i] < x1 && s.points[i + 1] > y0 && s.points[i + 1] < y1) return true;
      return false;
    };
    const graph = new StreetGraph((await Promise.all(wanted)).flat().filter(inside));
    this.graphs.set(key, graph);
    if (this.graphs.size > 6) this.graphs.delete(this.graphs.keys().next().value!);
    return graph;
  }

  /** `from`dan her hedefe. Yol kopuksa (karoda eksik geçit) uydurmak yerine null döner. */
  async walks(from: LatLon, targets: LatLon[], stepfree = false): Promise<(StreetWalk | null)[]> {
    if (!targets.length) return [];
    const graph = await this.graph([from, ...targets]);
    return graph.walks(from, targets, stepfree).map((w, i) => {
      const straight = Math.hypot((targets[i].lon - from.lon) * MX, (targets[i].lat - from.lat) * MY);
      return w && w.distance < straight * 3.5 + 350 ? w : null;
    });
  }

  /** Bir planın bütün yürüyüşleri: ilk durağa, aktarmada, kapıya. Aynı durakta inip binilen aktarma null kalır. */
  async plan(from: LatLon, to: LatLon, options: { legs: { board: Stop; alight: Stop }[] }[], stepfree: boolean): Promise<(StreetWalk | null)[][]> {
    const distinct = (stops: Stop[]) => [...new Map(stops.map((s) => [s.id, s])).values()];
    const boards = distinct(options.map((o) => o.legs[0].board));
    const alights = distinct(options.map((o) => o.legs[o.legs.length - 1].alight));
    const safe = <T>(work: Promise<T>, none: T) => work.catch(() => none);
    const none = () => [] as (StreetWalk | null)[];
    const changes = new Map<string, Promise<StreetWalk | null>>();
    for (const { legs } of options)
      for (let i = 1; i < legs.length; i++) {
        const [off, on] = [legs[i - 1].alight, legs[i].board];
        const key = `${off.id}-${on.id}`;
        if (off.id !== on.id && !changes.has(key)) changes.set(key, safe(this.walks(off, [on], stepfree).then(([w]) => w), null));
      }
    const [out, home] = await Promise.all([safe(this.walks(from, boards, stepfree), none()), safe(this.walks(to, alights, stepfree), none())]);
    const start = new Map(boards.map((s, i) => [s.id, out[i] ?? null]));
    const end = new Map(alights.map((s, i) => [s.id, home[i] ? { ...home[i], path: [...home[i].path].reverse() } : null]));
    return Promise.all(
      options.map(async ({ legs }) => [
        start.get(legs[0].board.id) ?? null,
        ...(await Promise.all(legs.slice(1).map((leg, i) => changes.get(`${legs[i].alight.id}-${leg.board.id}`) ?? null))),
        end.get(legs[legs.length - 1].alight.id) ?? null,
      ]),
    );
  }
}
type Stop = LatLon & { id: number };
