/** Ortada buluşma: herkesin süresi hem kısa hem birbirine yakın olan yerler. */
import type { LatLon, Place } from "../types.ts";

export interface Meeting {
  place: Place;
  /** Kişi sırasıyla saniye. */
  times: number[];
}

/** Bilinen yer adı önce gelir: "Sirkeci"de buluşulur, "Hoca Paşa Mahallesi"nde değil. */
const KNOWN: Record<string, number> = { "simge yapı": 0, semt: 0, "ilçe": 60 };
const APART = 1500;
/** En iyiden bu kadar geç varılan yer listeye girmez. */
const WORSE = 12 * 60;
const metres = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 110_996, (a.lon - b.lon) * 83_950);

/** `timesAt`: kişi sırasıyla o yere varış süresi, saniye; varılamıyorsa Infinity. */
export function meetings(places: Place[], timesAt: (p: Place) => number[], limit = 5, most = 3600, apart = APART): Meeting[] {
  const scored = places
    .map((place) => {
      const times = timesAt(place);
      const [late, early] = [Math.max(...times), Math.min(...times)];
      // En geç varanın süresi esas; aradaki fark adaletsizliktir.
      return { place, times, late, score: late + (late - early) * 0.6 + (KNOWN[place.kind] ?? 240) };
    })
    .filter((m) => m.late <= most)
    .sort((a, b) => a.score - b.score);
  const out: Meeting[] = [];
  for (const { place, times, late } of scored) {
    if (out.length === limit) break;
    if (late <= scored[0].late + WORSE && out.every((o) => metres(o.place, place) > apart)) out.push({ place, times });
  }
  return out;
}
