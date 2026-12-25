/**
 * Gerçek yol: ham OpenStreetMap verisindeki şerit, yüzey, yaya geçidi ve ışıklar karodaki çizgilerle eşlenir.
 * Veri il için `pipeline/streets.py` ile hazırlanır; bilgisi eksik yolda ve semtte tahmin sürer.
 */
import { foot, type Grid, look, makeGrid } from "./grid.ts";

/** Parçanın basamağı ve kenarının birimi; `streets.py` ile aynı. */
export const REAL_ZOOM = 13;
const UNITS = 32768;
const KINDS = ["motorway", "trunk", "primary", "secondary", "tertiary", "minor", "service", "busway"];
const SURFACES = ["", "tar", "stone"] as const;

/** Dosyadaki hâli. */
export interface RealFile {
  /** Sınıf, şerit, yüzey, noktalar (ilki tam, sonrakiler fark), işaretler (köşe, boyalı, ışıklı, yön), köşe yükseklikleri (dm). */
  w: [kind: number, lanes: number, surface: number, points: number[], marks: number[], heights?: number[], tunnel?: number][];
  /** Çevredeki bütün geçit ve ışıkların yeri. */
  m: number[];
}
/** Işığın yönü: 1 çizgi boyunca, -1 tersine, 0 iki yöne. */
export interface Mark {
  x: number;
  y: number;
  painted: boolean;
  lit: boolean;
  way: number;
}
export interface RealWay {
  kind: string;
  lanes: number;
  surface: string;
  /** x0, y0, x1, y1... karo köşesine göre metre. */
  segments: number[];
  marks: Mark[];
  /** Parçaların iki ucunun yerden yüksekliği, metre; yerdeki yolda yoktur. */
  rise?: number[];
  tunnel?: boolean;
}
export interface Real {
  ways: RealWay[];
  segments: number[];
  owner: number[];
  grid: Grid;
  /** Kayıtlı geçit ve ışıkların yeri: x, y... */
  spots: number[];
}

export function realOf(ways: RealWay[], spots: number[], size: number): Real {
  const segments = ways.flatMap((w) => w.segments);
  const owner = ways.flatMap((w, k) => Array.from({ length: w.segments.length / 4 }, () => k));
  return { ways, segments, owner, grid: makeGrid(segments, size, () => 3), spots };
}

/** Dosyayı karonun metresine çevirir. `x`, `y`: 14. basamak karonun dosyadaki çeyreği (0 ya da 1). */
export function localize(file: RealFile, x: number, y: number, size: number): Real {
  const scale = (size * 2) / UNITS;
  const place = (u: number, v: number): [number, number] => [u * scale - x * size, y * size - v * scale];
  const near = (u: number, v: number, by: number) => u > -by && u < size + by && v < by && v > -size - by;
  const ways: RealWay[] = [];
  for (const [kind, lanes, surface, steps, marks, heights, tunnel] of file.w) {
    let [u, v] = [0, 0];
    const points: [number, number][] = [];
    for (let i = 0; i < steps.length; i += 2) points.push(place((u += steps[i]), (v += steps[i + 1])));
    const segments: number[] = [];
    const rise: number[] = [];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      // Uzun yolun yalnız bu karoya değen bölümü alınır.
      if (near(...a, 30) || near(...b, 30) || near((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 30)) {
        segments.push(...a, ...b);
        if (heights) rise.push(heights[i - 1] / 10, heights[i] / 10);
      }
    }
    if (!segments.length) continue;
    const on: Mark[] = [];
    for (let i = 0; i < marks.length; i += 4) {
      const [px, py] = points[marks[i]];
      if (near(px, py, 5)) on.push({ x: px, y: py, painted: !!marks[i + 1], lit: !!marks[i + 2], way: marks[i + 3] });
    }
    ways.push({ kind: KINDS[kind], lanes, surface: SURFACES[surface], segments, marks: on, ...(heights && { rise }), tunnel: !!tunnel });
  }
  const spots: number[] = [];
  for (let i = 0; i < file.m.length; i += 2) {
    const [px, py] = place(file.m[i], file.m[i + 1]);
    if (near(px, py, 250)) spots.push(px, py);
  }
  return realOf(ways, spots, size);
}

/** Bu semtin geçit ve ışıkları işlenmiş mi: yakında hiç kayıt yoksa yokluğu bilgi sayılmaz. */
export function charted(real: Real, points: number[]): boolean {
  const n = points.length;
  const mid = (n >> 2) * 2;
  for (const i of [0, mid, n - 2]) for (let k = 0; k < real.spots.length; k += 2) if (Math.hypot(real.spots[k] - points[i], real.spots[k + 1] - points[i + 1]) < 250) return true;
  return false;
}

const STEP = 4;
/** Çizginin `s` metre ötesindeki nokta ve yönü. */
export function walk(points: number[], s: number): [x: number, y: number, dx: number, dy: number] {
  for (let i = 2; ; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]];
    const l = Math.hypot(bx - ax, by - ay) || 1e-6;
    if (s <= l || i >= points.length - 2) {
      const [dx, dy] = [(bx - ax) / l, (by - ay) / l];
      return [ax + dx * Math.min(s, l), ay + dy * Math.min(s, l), dx, dy];
    }
    s -= l;
  }
}
export function lengthOf(points: number[]): number {
  let sum = 0;
  for (let i = 2; i < points.length; i += 2) sum += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return sum;
}
/** Çizgiyi verilen metrelerden böler. */
export function split(points: number[], cuts: number[]): number[][] {
  const out: number[][] = [];
  let now = points.slice(0, 2);
  let gone = 0;
  let c = 0;
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = points.slice(i - 2, i + 2);
    const l = Math.hypot(bx - ax, by - ay);
    for (; c < cuts.length && cuts[c] < gone + l; c++) {
      const t = (cuts[c] - gone) / l;
      const [x, y] = [ax + (bx - ax) * t, ay + (by - ay) * t];
      now.push(x, y);
      out.push(now);
      now = [x, y];
    }
    now.push(bx, by);
    gone += l;
  }
  out.push(now);
  return out;
}

/** Karodaki çizginin ham verideki karşılığı; iki ham yol arasında değişiyorsa çizgi orada bölünür. */
export function match(real: Real, kind: string, points: number[], tunnel = false): { points: number[]; way: RealWay | null; all: RealWay[] }[] {
  const long = lengthOf(points);
  const n = Math.max(1, Math.round(long / STEP));
  const found = Array.from({ length: n }, (_, k): RealWay | null => {
    const [x, y, dx, dy] = walk(points, ((k + 0.5) * long) / n);
    let [best, least] = [null as RealWay | null, 2.6];
    look(real.grid, x, y, (i) => {
      const w = real.ways[real.owner[i]];
      if (w.kind !== kind || !!w.tunnel !== tunnel) return;
      const [sx, sy] = [real.segments[i * 4 + 2] - real.segments[i * 4], real.segments[i * 4 + 3] - real.segments[i * 4 + 1]];
      if (Math.abs(sx * dx + sy * dy) < 0.88 * Math.hypot(sx, sy)) return;
      const [d] = foot(real.segments, i, x, y);
      if (d < least) [best, least] = [w, d];
    });
    return best;
  });
  const same = (a: RealWay | null, b: RealWay | null) => (a && b ? a.lanes === b.lanes && a.surface === b.surface : a === b);
  const runs: { from: number; to: number; way: RealWay | null; all: Set<RealWay> }[] = [];
  found.forEach((way, k) => {
    const last = runs[runs.length - 1];
    if (last && same(last.way, way)) {
      last.to = k + 1;
      if (way) last.all.add(way);
    } else runs.push({ from: k, to: k + 1, way, all: new Set(way ? [way] : []) });
  });
  // Birkaç metrelik eşleşme kayması yolu parçalamaz: uzun komşusuna katılır.
  for (let i = 0; i < runs.length && runs.length > 1; ) {
    const r = runs[i];
    if (((r.to - r.from) * long) / n >= 14) {
      i++;
      continue;
    }
    const [a, b] = [runs[i - 1], runs[i + 1]];
    const into = !a || (b && b.to - b.from > a.to - a.from) ? b : a;
    into.from = Math.min(into.from, r.from);
    into.to = Math.max(into.to, r.to);
    if (into.way) r.all.forEach((w) => into.all.add(w));
    runs.splice(i, 1);
    i = Math.max(0, i - 1);
  }
  const parts = split(points, runs.slice(1).map((r) => (r.from * long) / n));
  return runs.map((r, i) => ({ points: parts[i], way: r.way, all: [...r.all] }));
}

/** Eşleşen yolların bu noktadaki yüksekliği. */
export function riseAt(ways: RealWay[], x: number, y: number): number {
  let [least, z] = [6, 0];
  for (const w of ways)
    for (let i = 0; i < w.segments.length / 4; i++) {
      const [d, t] = foot(w.segments, i, x, y);
      if (d < least) [least, z] = [d, w.rise ? w.rise[i * 2] + (w.rise[i * 2 + 1] - w.rise[i * 2]) * t : 0];
    }
  return z;
}

export interface Stop {
  /** Çizginin başından uzaklığı, metre. */
  s: number;
  painted: boolean;
  /** Çizgi boyunca ve tersine gelen için ışık. */
  ahead: boolean;
  back: boolean;
}
/** Yolun üstündeki geçit ve ışıklar, sırayla. Geçidin yanındaki ayrı ışık geçidinkiyle birleşir. */
export function stopsOn(points: number[], ways: RealWay[]): Stop[] {
  const out: Stop[] = [];
  const seen = new Set<string>();
  for (const w of ways)
    for (const m of w.marks) {
      const key = `${m.x.toFixed(1)}/${m.y.toFixed(1)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let [gone, best, s, turn] = [0, 3, -1, 1];
      for (let i = 2; i < points.length; i += 2) {
        const part = points.slice(i - 2, i + 2);
        const l = Math.hypot(part[2] - part[0], part[3] - part[1]);
        const [d, t] = foot(part, 0, m.x, m.y);
        if (d < best) {
          [best, s] = [d, gone + t * l];
          // Ham yol ters yönde çizilmiş olabilir; ışık onun yönüne göre yazılıdır.
          let close = Infinity;
          for (let j = 0; j < w.segments.length / 4; j++) {
            const [e] = foot(w.segments, j, m.x, m.y);
            if (e < close) [close, turn] = [e, Math.sign((w.segments[j * 4 + 2] - w.segments[j * 4]) * (part[2] - part[0]) + (w.segments[j * 4 + 3] - w.segments[j * 4 + 1]) * (part[3] - part[1])) || 1];
          }
        }
        gone += l;
      }
      if (s >= 0) out.push({ s, painted: m.painted, ahead: m.lit && m.way * turn >= 0, back: m.lit && m.way * turn <= 0 });
    }
  out.sort((a, b) => a.s - b.s);
  const merged: Stop[] = [];
  for (const o of out) {
    const last = merged[merged.length - 1];
    if (!last || o.s - last.s > (o.painted && last.painted ? 5 : 16)) merged.push({ ...o });
    else {
      if (o.painted && !last.painted) last.s = o.s;
      last.painted ||= o.painted;
      last.ahead ||= o.ahead;
      last.back ||= o.back;
    }
  }
  return merged;
}
