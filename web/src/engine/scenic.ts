/** Manzaralı yol: vapur, kıyı ve köprü. Bu parçalarda geçen süre yolcuya kısa gelir. */
import type { City, Route } from "./city.ts";

type Line = [lat: number, lon: number][];
/** Denize bakan yollar; hat bu çizgilere yakınsa kıyıdan gidiyordur. */
const COASTS: Line[] = [
  // Avrupa yakası, Karaköy'den Sarıyer'e
  [[41.0225, 28.9765], [41.0275, 28.9835], [41.0345, 28.9925], [41.0415, 29.0065], [41.0445, 29.018], [41.0475, 29.027], [41.0555, 29.0345], [41.0675, 29.0435], [41.077, 29.044], [41.085, 29.056], [41.0945, 29.0565], [41.104, 29.0565], [41.113, 29.058], [41.1215, 29.069], [41.1305, 29.0635], [41.1375, 29.056], [41.144, 29.048], [41.1555, 29.049], [41.1665, 29.057]],
  // Anadolu yakası, Harem'den Beykoz'a
  [[41.012, 29.0105], [41.02, 29.008], [41.0265, 29.0135], [41.0365, 29.0295], [41.0435, 29.0425], [41.0505, 29.0525], [41.0625, 29.0535], [41.074, 29.059], [41.082, 29.067], [41.0905, 29.0665], [41.1, 29.066], [41.1085, 29.079], [41.1175, 29.092], [41.1345, 29.093]],
  // Kadıköy'den Bostancı'ya sahil
  [[40.9785, 29.0265], [40.97, 29.042], [40.962, 29.061], [40.956, 29.079], [40.952, 29.095], [40.942, 29.115]],
  // Sarayburnu'ndan Yeşilköy'e
  [[41.017, 28.979], [41.015, 28.987], [41.006, 28.985], [41.003, 28.964], [41.002, 28.953], [40.996, 28.933], [40.989, 28.92], [40.981, 28.9], [40.974, 28.877], [40.963, 28.838]],
  // Haliç
  [[41.0225, 28.9745], [41.017, 28.974], [41.018, 28.968], [41.025, 28.96], [41.03, 28.951], [41.039, 28.944], [41.048, 28.936], [41.058, 28.942]],
];
/** Boğaz'ın ortası; iki yakayı ayırır. */
const STRAIT: Line = [[40.98, 28.995], [41.01, 29.0], [41.03, 29.01], [41.045, 29.033], [41.065, 29.05], [41.09, 29.061], [41.115, 29.073], [41.15, 29.068], [41.2, 29.1]];
const NEAR = 170;

function away([lat, lon]: [number, number], line: Line): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [(b[1] - a[1]) * 84_000, (b[0] - a[0]) * 111_000];
    const [px, py] = [(lon - a[1]) * 84_000, (lat - a[0]) * 111_000];
    const k = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(px - dx * k, py - dy * k));
  }
  return best;
}
const asian = (lat: number, lon: number): boolean => {
  const i = Math.max(1, STRAIT.findIndex((p) => p[0] >= lat));
  const [a, b] = [STRAIT[i - 1], STRAIT[i] ?? STRAIT[STRAIT.length - 1]];
  return lon > a[1] + ((b[1] - a[1]) * (lat - a[0])) / (b[0] - a[0] || 1);
};

/** Manzarada geçen saniye, yolcuya bu kadarı gibi gelir. */
const FEELS = 0.4;

export class Scenery {
  private city: City;
  private coast: Map<number, boolean> = new Map();
  private seen = new Map<number, Float64Array>();
  private felt = new Map<number, Float64Array>();
  constructor(city: City) {
    this.city = city;
  }

  private onCoast(stop: number): boolean {
    let known = this.coast.get(stop);
    if (known === undefined) {
      const at: [number, number] = [this.city.lat[stop], this.city.lon[stop]];
      this.coast.set(stop, (known = COASTS.some((c) => away(at, c) < NEAR)));
    }
    return known;
  }

  /** Baştan her durağa kadar manzarada geçen süre, saniye. */
  private views(r: Route): Float64Array {
    let out = this.seen.get(r.id);
    if (out) return out;
    out = new Float64Array(r.stops.length);
    const { lat, lon } = this.city;
    for (let k = 1; k < r.stops.length; k++) {
      const [a, b] = [r.stops[k - 1], r.stops[k]];
      const took = r.time[k] - r.time[k - 1];
      // Raylı hat Boğaz'ı tünelden geçer; karayolu köprüden.
      const bridge = r.group !== "rail" && r.group !== "ferry" && asian(lat[a], lon[a]) !== asian(lat[b], lon[b]);
      const tram = r.group !== "rail" || /^tramvay:|:T\d/.test(r.line);
      const share = r.group === "ferry" ? 1 : bridge ? 0.8 : tram ? (Number(this.onCoast(a)) + Number(this.onCoast(b))) / 2 : 0;
      out[k] = out[k - 1] + took * share;
    }
    this.seen.set(r.id, out);
    return out;
  }

  seconds(r: Route, i: number, j: number): number {
    const v = this.views(r);
    return v[j] - v[i];
  }

  /** Aramanın kullandığı süre: manzarada geçen saniyeler kısalmış. */
  time(r: Route): Float64Array {
    let out = this.felt.get(r.id);
    if (!out) {
      const v = this.views(r);
      this.felt.set(r.id, (out = r.time.map((t, k) => t - v[k] * (1 - FEELS))));
    }
    return out;
  }
}
/** Varışta manzaranın sağladığı indirim, saniye başına. */
export const DELIGHT = 1 - FEELS;
