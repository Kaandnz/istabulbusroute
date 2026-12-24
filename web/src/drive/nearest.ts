/** Aynı adlı yerlerden arabaya en yakını öne gelir; başka adların sırası bozulmaz. */
import type { LatLon } from "../types.ts";

/** Kuş uçuşu uzaklık, metre. */
export const away = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111_200, (a.lon - b.lon) * 111_200 * Math.cos((a.lat * Math.PI) / 180));

export function nearestFirst<T extends { name: string; at: LatLon }>(list: T[], from: LatLon): T[] {
  const twins = new Map<string, T[]>();
  const key = (x: T) => x.name.toLocaleLowerCase("tr").trim();
  for (const x of list) twins.set(key(x), [...(twins.get(key(x)) ?? []), x]);
  for (const same of twins.values()) same.sort((a, b) => away(a.at, from) - away(b.at, from));
  return list.map((x) => twins.get(key(x))!.shift()!);
}
