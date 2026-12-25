/** Mekânlar (AVM, hastane, okul, kafe...). On binlerce olduğu için dizinle inmez, yazdıkça sunucuya sorulur. */
import { useEffect, useState } from "react";
import { getVenue, searchVenues } from "./api";
import { distance } from "./format";
import { same } from "./me";
import type { LatLon, Place } from "./types";

/** İki harfte yalnız adın tamamı aranır: "HM", "P&G". */
export const MIN_LETTERS = 2;
export const isVenue = (id: string) => id.startsWith("mekan:");

/** Bu oturumda görülenler; seçilen noktanın adı buradan bulunur. */
const seen = new Map<string, Place>();
const keep = (p: Place) => {
  seen.set(p.id, p);
  return p;
};
export const venueAt = (at: LatLon): Place | undefined => [...seen.values()].find((p) => same(p, at));
export const seenVenue = (id: string) => seen.get(id);
export const loadVenue = async (id: string, signal?: AbortSignal) => seen.get(id) ?? keep(await getVenue(id, signal));

/** Konum biliniyorsa kuş uçuşu uzaklık; aynı adlı şubeleri ayırt ettirir. */
export const howFar = (at: LatLon, here: LatLon | null) =>
  here ? distance(Math.max(10, Math.hypot((at.lat - here.lat) * 111050, (at.lon - here.lon) * 84010))) : "";

/** Yazı durulunca arar. Yeni cevap gelene kadar eskisi durur ki liste titremesin. */
export function useVenues(text: string, near: LatLon | null): { list: Place[]; busy: boolean } {
  const query = text.trim();
  const long = query.length >= MIN_LETTERS;
  const [state, setState] = useState<{ query: string; list: Place[] }>({ query: "", list: [] });
  useEffect(() => {
    if (!long) {
      setState({ query: "", list: [] });
      return;
    }
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const quick = await searchVenues(query, near, false, abort.signal);
        const list = quick.list.map(keep);
        if (quick.whole) return setState({ query, list });
        // İşletme dosyası daha iniyor: eldekiler hemen görünür, "yok" demek için onu bekleriz.
        if (list.length) setState({ query, list });
        const full = await searchVenues(query, near, true, abort.signal);
        setState({ query, list: full.list.map(keep) });
      } catch {
        // İnternet yoksa mahalle ve durak araması yine çalışır.
        if (!abort.signal.aborted) setState({ query, list: [] });
      }
    }, 160);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query, long, near?.lat, near?.lon]);
  return { list: long ? state.list : [], busy: long && state.query !== query };
}

const ICONS = {
  bag: ["AVM", "mağaza", "market", "bakkal", "dükkân", "giyim", "ayakkabı", "mobilya", "elektronik", "kitapçı", "kuyumcu", "manav", "kasap", "çarşı, pazar", "yapı market", "gözlükçü"],
  health: ["hastane", "poliklinik", "muayenehane", "diş kliniği", "eczane", "veteriner"],
  school: ["okul", "üniversite", "yüksekokul", "anaokulu", "kurs", "kütüphane"],
  cup: ["kafe", "restoran", "büfe", "bar", "fırın", "pastane", "tatlıcı", "dondurmacı", "gece kulübü"],
  bed: ["otel"],
  tree: ["park", "bahçe", "doğa parkı", "çocuk parkı", "kamp yeri"],
  tower: ["iş merkezi", "iş yeri", "site", "sanayi sitesi", "banka", "belediye", "resmî kurum", "adliye"],
} as const;
type Icons = keyof typeof ICONS;
const iconOf = new Map((Object.keys(ICONS) as Icons[]).flatMap((icon) => ICONS[icon].map((kind) => [kind as string, icon] as const)));
export const venueIcon = (kind: string): Icons | "pin" => iconOf.get(kind) ?? "pin";
