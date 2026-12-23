/** Yolda uğra: yürünen parçalardan birine eczane, market, fırın ya da postane ekler; yolu en az uzatanı seçer. */
import type { LatLon, Place } from "../types.ts";
import { meters, WALK_DETOUR, WALK_SPEED } from "./city.ts";
import type { Streets, StreetWalk } from "./streets.ts";

export type ErrandKind = "eczane" | "market" | "fırın" | "postane";
export interface ErrandWalk {
  /** `walks` içindeki sıra. */
  walk: number;
  from: LatLon;
  to: LatLon;
  seconds: number;
  /** Aktarmada beklenen boş süre; uğramak buna sığarsa yolculuk uzamaz. İlk ve son yürüyüşte null. */
  spare: number | null;
}
export interface Errand {
  walk: number;
  place: Place;
  /** Uğranınca bu yürüyüşün yeni hâli. */
  way: StreetWalk;
  /** Yolculuğa eklenen saniye; mağazada geçen süre hariç. */
  added: number;
}

/** Aktarmada kaçırma payı. */
const SAFE = 90;
const rough = (a: LatLon, b: LatLon) => (meters(a.lat, a.lon, b.lat, b.lon) * WALK_DETOUR) / WALK_SPEED;

export async function findErrand(streets: Pick<Streets, "walks">, search: (near: LatLon) => Place[], legs: ErrandWalk[], stepfree: boolean): Promise<Errand | null> {
  const guesses = legs.flatMap((leg) => {
    const middle = { lat: (leg.from.lat + leg.to.lat) / 2, lon: (leg.from.lon + leg.to.lon) / 2 };
    const near = new Map([leg.from, middle, leg.to].flatMap(search).map((p) => [p.id, p]));
    return [...near.values()].map((place) => ({ leg, place, extra: rough(leg.from, place) + rough(place, leg.to) - rough(leg.from, leg.to) }));
  });
  // Kuş uçuşu tahminle en umutlu birkaçı; gerisi sokaktan ölçülür.
  const best = guesses
    .filter((g) => g.leg.spare === null || g.extra < g.leg.spare - SAFE)
    .sort((a, b) => a.extra - b.extra)
    .slice(0, 8);
  const measured = await Promise.all(
    best.map(async ({ leg, place }): Promise<Errand | null> => {
      const [[there], [back]] = await Promise.all([streets.walks(leg.from, [place], stepfree), streets.walks(place, [leg.to], stepfree)]);
      if (!there || !back) return null;
      const way = { distance: there.distance + back.distance, seconds: there.seconds + back.seconds, path: [...there.path, ...back.path.slice(1)] };
      const extra = Math.max(0, way.seconds - leg.seconds);
      if (leg.spare !== null && extra > leg.spare - SAFE) return null;
      return { walk: leg.walk, place, way, added: leg.spare === null ? extra : 0 };
    }),
  );
  return measured.filter((m): m is Errand => m !== null).sort((a, b) => a.added - b.added || a.way.seconds - b.way.seconds)[0] ?? null;
}
