/** Gidilecek çizgi: araba rotası, hattın güzergâhı, ray ya da vapur yolu. Sahne metresi. */
export type Point = [x: number, y: number];

export interface Spot {
  x: number;
  y: number;
  angle: number;
}
export type Way = "left" | "right" | "keep-left" | "keep-right" | "back";
export interface Turn {
  /** Çizgi boyunca metre. */
  at: number;
  way: Way;
}

const bend = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Track {
  readonly points: Point[];
  /** Her köşeye kadar geçen yol. */
  readonly along: number[] = [0];
  constructor(points: Point[]) {
    this.points = points.filter((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.05);
    if (this.points.length < 2) this.points = [points[0], [points[0][0] + 1, points[0][1]]];
    for (let i = 1; i < this.points.length; i++) this.along.push(this.along[i - 1] + Math.hypot(this.points[i][0] - this.points[i - 1][0], this.points[i][1] - this.points[i - 1][1]));
  }
  get length() {
    return this.along[this.along.length - 1];
  }

  private part(s: number): number {
    let [low, high] = [1, this.along.length - 1];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.along[mid] < s) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  /** Çizgi üstündeki yer; uçların dışında son parça düz uzar. */
  spot(s: number): Spot {
    const i = this.part(s);
    const [a, b] = [this.points[i - 1], this.points[i]];
    const l = this.along[i] - this.along[i - 1];
    const k = (s - this.along[i - 1]) / l;
    return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  }
  /** Köşelerde yumuşak dönen yön. */
  heading(s: number, soft = 7): number {
    const [p, q] = [this.spot(s - soft), this.spot(s + soft)];
    return Math.atan2(q.y - p.y, q.x - p.x);
  }

  /** Noktanın çizgideki yeri; `from` verilirse yalnız onun çevresinde aranır ki kendini kesen yolda atlamasın. */
  find(x: number, y: number, from?: number, reach = 160): { s: number; d: number } {
    let best = { s: from ?? 0, d: Infinity };
    for (let i = 1; i < this.points.length; i++) {
      if (from !== undefined && (this.along[i] < from - reach * 0.4 || this.along[i - 1] > from + reach)) continue;
      const [a, b] = [this.points[i - 1], this.points[i]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = this.along[i] - this.along[i - 1];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (l * l)));
      const d = Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
      if (d < best.d - 0.01) best = { s: this.along[i - 1] + l * t, d };
    }
    return best;
  }

  /** Tabelada söylenecek dönüşler: kısa mesafede belirgin yön değişimi. Uzun kavis dönüş sayılmaz. */
  turns(): Turn[] {
    const out: (Turn & { sharp: number })[] = [];
    for (let s = 24; s < this.length - 18; s += 4) {
      const [before, after] = [this.heading(s - 15, 7), this.heading(s + 15, 7)];
      const swing = bend(after - before);
      const sharp = Math.abs(swing);
      if (sharp < 0.55) continue;
      const way: Way = sharp > 2.5 ? "back" : swing > 0 ? (sharp > 0.95 ? "left" : "keep-left") : sharp > 0.95 ? "right" : "keep-right";
      const last = out[out.length - 1];
      if (last && s - last.at < 34) {
        if (sharp > last.sharp) Object.assign(last, { at: s, way, sharp });
      } else out.push({ at: s, way, sharp });
    }
    return out.map(({ at, way }) => ({ at, way }));
  }
}
