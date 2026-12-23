/** Kendi gezini kur: seçilen yerleri sıraya dizer ve günü saat saat yerleştirir. */
import type { LatLon } from "../types.ts";

const metres = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 110_996, (a.lon - b.lon) * 83_950);

/** En kısa dolaşma sırası. `from` verilirse oraya en yakın uçtan başlar. Sekiz yere kadar kesin, sonrası yaklaşık. */
export function inOrder<T extends LatLon>(places: T[], from: LatLon | null = null): T[] {
  const n = places.length;
  if (n < 2) return [...places];
  const d = places.map((a) => places.map((b) => metres(a, b)));
  const start = places.map((p) => (from ? metres(from, p) : 0));
  const length = (order: number[]) => order.reduce((sum, p, i) => sum + (i ? d[order[i - 1]][p] : start[p]), 0);
  let best: number[] = [];
  if (n <= 8) {
    let shortest = Infinity;
    const walk = (order: number[], left: number[], gone: number) => {
      if (gone >= shortest) return;
      if (!left.length) {
        [shortest, best] = [gone, order];
        return;
      }
      for (const p of left) walk([...order, p], left.filter((x) => x !== p), gone + (order.length ? d[order[order.length - 1]][p] : start[p]));
    };
    walk([], places.map((_, i) => i), 0);
  } else {
    // En yakın komşudan başlanır, çaprazlar açılır.
    let shortest = Infinity;
    for (let first = 0; first < n; first++) {
      const order = [first];
      while (order.length < n) {
        const last = order[order.length - 1];
        order.push(places.map((_, i) => i).filter((i) => !order.includes(i)).reduce((a, b) => (d[last][a] <= d[last][b] ? a : b)));
      }
      for (let moved = true; moved; ) {
        moved = false;
        for (let i = 0; i < n - 1; i++)
          for (let k = i + 1; k < n; k++) {
            const next = [...order.slice(0, i), ...order.slice(i, k + 1).reverse(), ...order.slice(k + 1)];
            if (length(next) < length(order) - 1) {
              order.splice(0, n, ...next);
              moved = true;
            }
          }
      }
      if (length(order) < shortest) [shortest, best] = [length(order), order];
    }
  }
  return best.map((i) => places[i]);
}

export interface Visit<T> {
  place: T;
  /** Varış ve ayrılış, günün saniyesi. */
  in: number;
  out: number;
  /** Buradan sonra yemek molası verilir, saniye. */
  meal: number;
}
export interface Hop {
  /** Yürünecekse null. */
  lines: string[] | null;
  leave: number;
  arrive: number;
}

/** Yemek molası: öğleden sonra dörde kadar biten ilk ziyaretin ardından. */
const [NOON, LATE, MEAL] = [12 * 3600, 16 * 3600, 45 * 60];

/** Günü yerleştirir: her yerde kalınacak süre, aradaki yol sorulup bulunur. Yol bulunamazsa orada durur. */
export async function timetable<T extends LatLon & { minutes: number }>(places: T[], start: number, hop: (from: T, to: T, at: number) => Promise<Hop | null>): Promise<{ visits: Visit<T>[]; hops: Hop[]; complete: boolean }> {
  const visits: Visit<T>[] = [];
  const hops: Hop[] = [];
  let now = start;
  for (const [i, place] of places.entries()) {
    if (i) {
      const way = await hop(places[i - 1], place, now);
      if (!way) return { visits, hops, complete: false };
      hops.push(way);
      now = way.arrive;
    }
    const out = now + place.minutes * 60;
    const meal = i < places.length - 1 && start < NOON && out >= NOON && out < LATE && !visits.some((v) => v.meal) ? MEAL : 0;
    visits.push({ place, in: now, out, meal });
    now = out + meal;
  }
  return { visits, hops, complete: true };
}
