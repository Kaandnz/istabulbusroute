/** Hat ve durak sayfalarının verisi; ağ dosyasından anında kurulur. */
import type { LineDetail, Pattern, Service, StopDeparture, StopDetail } from "../types.ts";
import type { City, Route } from "./city.ts";

const SERVICES: Service[] = [0, 6, 7];

function pattern(city: City, r: Route): Pattern {
  const bands: Pattern["bands"] = { 0: [], 6: [], 7: [] };
  for (const [service, first, last, every] of city.bands[r.id] ?? []) bands[service].push([first, last, every]);
  const trips = {} as Pattern["trips"];
  for (const service of SERVICES) {
    const { start, duration } = city.trips(r.id, service);
    trips[service] = Array.from(start, (s, k) => [s, duration[k]]);
  }
  return {
    id: r.id,
    bands,
    trips,
    direction: r.direction,
    name: r.name,
    note: r.note,
    from: city.names[r.stops[0]],
    to: r.headsign,
    ring: r.ring,
    length: r.length,
    tripCount: r.tripCount,
    shape: city.shape(r.id),
    stops: Array.from(r.stops, (s, k) => ({
      id: city.ids[s],
      name: city.names[s],
      lat: city.lat[s],
      lon: city.lon[s],
      dist: r.dist[k],
      frac: r.frac[k],
      approx: city.approx.has(city.first[r.id] + k),
    })),
  };
}

export function lineDetail(city: City, id: string): LineDetail | null {
  const routes = city.routes.filter((r) => r.line === id);
  if (!routes.length) return null;
  routes.sort((a, b) => (a.direction === b.direction ? b.tripCount - a.tripCount : a.direction < b.direction ? 1 : -1));
  return { id, name: city.lineName.get(id) ?? "", patterns: routes.map((r) => pattern(city, r)) };
}

export function stopDetail(city: City, id: number, service: Service): StopDetail | null {
  const s = city.place.get(id);
  if (s === undefined) return null;
  const departures: StopDeparture[] = [];
  const at = city.at[s];
  for (let k = 0; k < at.length; k += 2) {
    const [r, seq] = [city.routes[at[k]], at[k + 1]];
    // Seferin bittiği durakta araca binilmez.
    if (seq === r.stops.length - 1) continue;
    const sign = seq < r.turn ? r.headsign : city.names[r.stops[r.stops.length - 1]];
    const loose = city.banded.has(r.id) ? 1 : 0;
    const { start, duration } = city.trips(r.id, service);
    for (let t = 0; t < start.length; t++) departures.push([Math.trunc(start[t] + duration[t] * r.frac[seq]), r.line, r.direction, sign, loose]);
  }
  departures.sort((a, b) => a[0] - b[0]);
  return { id, code: city.codes[s], name: city.names[s], towards: city.towards[s], lat: city.lat[s], lon: city.lon[s], departures };
}
