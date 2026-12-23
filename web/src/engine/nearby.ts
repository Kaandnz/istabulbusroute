/** Yakındaki duraklardan yürüyüp yetişilebilecek ilk araçlar. */
import type { LatLon, Service } from "../types.ts";
import { type City, WALK_SPEED } from "./city.ts";
import { stopDetail } from "./detail.ts";
import type { Planner } from "./planner.ts";

export interface Nearby {
  line: string;
  headsign: string;
  stop: { id: number; name: string; lat: number; lon: number };
  /** Durağa yürüyüş, metre. */
  walk: number;
  /** Yetişilebilen ilk iki kalkış, günün saniyesi. */
  times: number[];
  loose: boolean;
}

const FAR = 650;
const DAY = 86_400;

export function nearby(planner: Planner, city: City, at: LatLon, service: Service, now: number, limit = 8): Nearby[] {
  const found = new Map<string, Nearby>();
  for (const { id, walk } of planner.around(at, service).stops.filter((s) => s.walk <= FAR).slice(0, 16)) {
    const stop = stopDetail(city, id, service);
    if (!stop) continue;
    // Koşturmadan yetişilsin: yürüyüşün üstüne yarım dakika.
    const ready = now + walk / WALK_SPEED + 30;
    for (const [time, line, , headsign, loose] of stop.departures) {
      // Gece yarısından sonraki seferler tarifede 24:00 sonrasıdır.
      const when = time >= ready ? time : time - DAY >= ready ? time - DAY : -1;
      if (when < 0 || when > now + 5400) continue;
      const key = `${line}|${headsign}`;
      const known = found.get(key);
      if (!known) found.set(key, { line, headsign, stop: { id, name: stop.name, lat: stop.lat, lon: stop.lon }, walk, times: [when], loose: loose === 1 });
      else if (known.stop.id === id) known.times = [...known.times, when].sort((a, b) => a - b).slice(0, 2);
      // Aynı hatta daha erken yetişilen uzak durak, ancak belirgin kazandırıyorsa.
      else if (when < known.times[0] - 180) found.set(key, { ...known, stop: { id, name: stop.name, lat: stop.lat, lon: stop.lon }, walk, times: [when] });
    }
  }
  const lines = new Map<string, number>();
  return [...found.values()]
    .sort((a, b) => a.times[0] - b.times[0])
    .filter((n) => {
      const seen = lines.get(n.line) ?? 0;
      lines.set(n.line, seen + 1);
      return seen < 2;
    })
    .slice(0, limit);
}
