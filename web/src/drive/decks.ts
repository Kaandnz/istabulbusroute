/**
 * Yerden yükselen köprüler. Şehir düz olduğu için köprü iki uçta rampayla yere iner; yol, araba ve trafik
 * aynı eğriyi kullanır. Yerler sahne metresidir (`toWorld`), yönler OpenStreetMap'teki yolun kendisinden ölçüldü.
 */
export interface Deck {
  id: string;
  x: number;
  y: number;
  /** Doğudan başlayan yön, derece. */
  turn: number;
  /** Düz bölümün yarı boyu ve rampanın boyu. */
  flat: number;
  ramp: number;
  height: number;
  /** Eksenden bu kadar uzaklaşan bağlantı yolu yere iner: başladığı ve bittiği yer. */
  near: number;
  far: number;
  roads: RegExp;
}

/** Yolun ekseni köprü modelininkinden `aside` metre soldaysa ikisi de oraya kayar. */
const deck = (id: string, x: number, y: number, turn: number, aside: number, rest: Omit<Deck, "id" | "x" | "y" | "turn">): Deck => {
  const a = (turn * Math.PI) / 180;
  return { id, x: x - Math.sin(a) * aside, y: y + Math.cos(a) * aside, turn, ...rest };
};
const highway = /^(motorway|trunk|busway)$/;

export const DECKS: Deck[] = [
  deck("bogazici-koprusu", 2875, 611, -52, 11, { flat: 680, ramp: 640, height: 64, near: 34, far: 100, roads: highway }),
  deck("fsm-koprusu", 5155, 5713, 3.5, 1, { flat: 580, ramp: 560, height: 64, near: 34, far: 100, roads: highway }),
  deck("yss-koprusu", 9382, 18178, 149.1, 2, { flat: 1020, ramp: 600, height: 64, near: 40, far: 110, roads: highway }),
  deck("galata-koprusu", -2252, -2220, 61.4, 0, { flat: 226, ramp: 58, height: 6.5, near: 24, far: 34, roads: /^(primary|transit)$/ }),
];

const ease = (a: number, b: number, v: number) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

/** Köprünün bu noktadaki yüksekliği, metre. */
export function lift(d: Deck, x: number, y: number): number {
  const a = (d.turn * Math.PI) / 180;
  const [dx, dy] = [x - d.x, y - d.y];
  const along = Math.abs(dx * Math.cos(a) + dy * Math.sin(a));
  if (along >= d.flat + d.ramp) return 0;
  const aside = Math.abs(dy * Math.cos(a) - dx * Math.sin(a));
  return d.height * (1 - ease(d.flat, d.flat + d.ramp, along)) * (1 - ease(d.near, d.far, aside));
}

/** Yolun üstünden geçtiği köprü, yoksa -1. `points`: x, y, x, y... metre. */
export function deckOf(kind: string, points: number[]): number {
  return DECKS.findIndex((d) => {
    if (!d.roads.test(kind)) return false;
    const a = (d.turn * Math.PI) / 180;
    const last = points.length - 2;
    const [dx, dy] = [points[last] - points[0], points[last + 1] - points[1]];
    // Köprünün ayağından enine geçen sahil yolu köprüye çıkmaz.
    if (Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < Math.hypot(dx, dy) * 0.6) return false;
    for (let i = 0; i <= last; i += 2) if (lift(d, points[i], points[i + 1]) > 0) return true;
    // Uzun düz köprünün köşesi olmayabilir: ortası da sorulur.
    return last >= 2 && lift(d, (points[0] + points[last]) / 2, (points[1] + points[last + 1]) / 2) > 0;
  });
}
