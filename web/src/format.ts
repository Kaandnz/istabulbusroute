import { LANDMARK_KIND } from "./alive/places";
import { EN } from "./en";
import { useSyncExternalStore } from "react";
import { clock, DAY_SECONDS } from "./clock";
import { getLang, locale, t } from "./i18n";
import type { Place, Service, StopInfo, Trip } from "./types";

export const useClock = () => {
  useSyncExternalStore(clock.subscribe, clock.snapshot);
  return clock;
};

const two = (n: number) => String(n).padStart(2, "0");

export const hhmm = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  return `${two(Math.floor(m / 60) % 24)}:${two(m % 60)}`;
};

const UNIT = ["", "de", "de", "te", "te", "te", "da", "de", "de", "da"];
const TEN: Record<number, string> = { 0: "da", 10: "da", 20: "de", 30: "da", 40: "ta", 50: "de" };
/** "15:23'te", "16:02'de", "18:40'ta": ek, saatin okunuşuna uyar. */
export function atTime(seconds: number): string {
  const text = hhmm(seconds);
  if (getLang() === "en") return text;
  const [h, m] = text.split(":").map(Number);
  const n = m || h;
  return `${text}'${UNIT[n % 10] || TEN[n]}`;
}

export const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

/** Ekranda yazan iki saatin farkı; yuvarlama yüzünden bir dakika oynamasın. */
export const span = (from: number, to: number) => Math.floor(to / 60) - Math.floor(from / 60);

export const number = { format: (n: number) => n.toLocaleString(locale()) };
export const money = (n: number) =>
  `${n.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`;

export const distance = (m: number) =>
  m < 1000
    ? `${Math.round(m / 10) * 10} m`
    : `${(m / 1000).toLocaleString(locale(), { maximumFractionDigits: 1 })} km`;

const SERVICE_NAMES: Record<Service, string> = {
  0: "Hafta içi",
  6: "Cumartesi",
  7: "Pazar",
};
export const serviceName = (service: Service) => t(SERVICE_NAMES[service]);

/** "M2 istasyonu", "vapur iskelesi" gibi bizim yazdığımız tarifler çevrilir; ötekiler özel ad. */
const known = (towards: string) =>
  towards.endsWith(" istasyonu") ? t("{line} istasyonu", { line: towards.replace(" istasyonu", "") }) : t(towards);

/** Durak tarifi çoğunlukla yön, bazen peron veya son durak bilgisidir. */
export const towardsText = (towards: string) =>
  /peron|son ?durak|istasyon|iskele|durağı|\(/i.test(towards) ? known(towards) : t("{place} yönü", { place: towards });

/** Vapur hattının adını taşıyan iskele, inerken yalnızca kendi semtiyle anılır: "Beşiktaş-Kadıköy İskelesi" → "Beşiktaş İskelesi". */
export const pierName = (name: string) => name.replace(/^([^-]+)-.+ (İskelesi)$/, "$1 $2");
/** Yön olarak yazılırken iskele sözü de düşer. */
export const bound = (headsign: string) => pierName(headsign).replace(/ (İskelesi|Son ?durak)$/i, "");

export const upper = (text: string) => text.toLocaleUpperCase("tr");

/** Tarife gece yarısını 24:30 gibi yazar; "şu an"dan sonraki geçişe kalan süreyi verir. */
export function until(time: number, now: number): number {
  if (time >= now) return time - now;
  return time - DAY_SECONDS >= now ? time - DAY_SECONDS - now : Infinity;
}
/** 24:30'da kalkan sefer, 00:30'da "bugünün" listesinde de görünsün. */
export function wait(time: number, now: number): number {
  const late = time >= DAY_SECONDS ? time - DAY_SECONDS : Infinity;
  return late >= now ? Math.min(late - now, until(time, now)) : until(time, now);
}

export function nextAt(trips: Trip[], frac: number, now: number): number | null {
  let best = Infinity;
  for (const [start, duration] of trips) best = Math.min(best, wait(start + duration * frac, now));
  return best === Infinity ? null : now + best;
}

const FOLD: Record<string, string> = { ı: "i", ş: "s", ç: "c", ğ: "g", ö: "o", ü: "u", â: "a", î: "i" };
export const fold = (s: string) =>
  s.toLocaleLowerCase("tr").replace(/[ışçğöüâî]/g, (c) => FOLD[c]).trim();

export function score(name: string, query: string): number {
  if (name === query) return 4;
  if (name.startsWith(query)) return 3;
  if (name.includes(` ${query}`)) return 2;
  return name.includes(query) ? 1 : 0;
}

/** Arama kutularının ortak dizini; adlar bir kez sadeleştirilir. */
export interface SearchNames {
  stops: string[];
  places: { name: string; district: string }[];
}

export const searchNames = (index: { stops: StopInfo[]; places: Place[] }): SearchNames => ({
  stops: index.stops.map((s) => fold(s.name)),
  // Simge yapılar İngilizce adıyla da bulunur: "Blue Mosque".
  places: index.places.map((p) => ({
    name: fold(p.kind === LANDMARK_KIND ? `${p.name} ${EN[p.name] ?? ""}` : p.name),
    district: fold(p.district),
  })),
});

/** "Caferağa Mah." ile "caferaga" aynı aramadır. */
const areaQuery = (text: string) =>
  fold(text)
    .replace(/[.,/]+/g, " ")
    .replace(/(^|\s)(mahallesi|mahalle|mah|mh|ilcesi|ilce|semti|koyu)(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const KIND_ORDER = ["ilçe", "simge yapı", "semt", "mahalle", "köy"];

/** İlçe, mahalle ve semtler. "moda kadıköy" gibi ilçeyle birlikte yazımı da anlar. */
export function searchAreas(places: Place[], names: SearchNames, text: string, limit = 6): Place[] {
  const q = areaQuery(text);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const found: { place: Place; rank: number }[] = [];
  places.forEach((place, i) => {
    const { name, district } = names.places[i];
    let rank = score(name, q) * 2;
    if (!rank && words.length > 1) {
      const all = `${name} ${district}`;
      const fits = words.every((w) => all.startsWith(w) || all.includes(` ${w}`));
      if (fits && words.some((w) => score(name, w))) rank = 5;
    }
    if (rank > 2) found.push({ place, rank });
  });
  return found
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        KIND_ORDER.indexOf(a.place.kind) - KIND_ORDER.indexOf(b.place.kind) ||
        a.place.name.localeCompare(b.place.name, "tr"),
    )
    .slice(0, limit)
    .map((x) => x.place);
}

export const placeTitle = (p: Place) =>
  p.kind === "ilçe" || p.id.startsWith("mekan:") ? p.name : p.kind === LANDMARK_KIND ? t(p.name) : `${p.name}, ${p.district}`;
export const placeKind = (p: Place) =>
  p.kind === "ilçe" ? t("ilçe") : p.id.startsWith("mekan:") ? [p.kind && t(p.kind), p.district].filter(Boolean).join(", ") : `${p.district}, ${t(p.kind)}`;

type Kind = StopInfo["kind"];
const KIND_NAMES: Record<Kind, string> = { bus: "durak", rail: "istasyon", ferry: "iskele", minibus: "minibüs durağı" };
export const kindName = (kind: Kind) => t(KIND_NAMES[kind]);

/** "Taksim istasyonuna", "Üsküdar İskelesi'ne", "Moda durağında": durağın türüne göre ek. */
export function atStop(name: string, kind: Kind, suffix: "to" | "at"): [name: string, rest: string] {
  if (getLang() === "en") return [name, kind === "rail" ? " station" : kind === "ferry" ? "" : " stop"];
  if (kind === "ferry") return [name, /iskelesi$/i.test(name) ? (suffix === "to" ? "'ne" : "'nde") : suffix === "to" ? "'ye" : "'de"];
  if (kind === "rail") return [name, suffix === "to" ? " istasyonuna" : " istasyonunda"];
  return [name, suffix === "to" ? " durağına" : " durağında"];
}

const WEIGHT: Record<string, number> = { "ilçe": 9, "simge yapı": 8, "semt": 7, "rail": 6.5, "ferry": 6, "mahalle": 5, "bus": 3, "minibus": 1, "köy": -14 };

/** Yolculuk aramasının tek listesi: aynı adlı yakın yerler bir kez görünür, büyük yer önce gelir. */
export function searchPlaces(index: { stops: StopInfo[]; places: Place[] }, names: SearchNames, text: string, limit = 7, venues: Place[] = []): (Place | StopGroup)[] {
  const q = fold(text);
  const all = [...searchAreas(index.places, names, text, 10), ...searchStopGroups(index.stops, names, text, 16)]
    .map((x) => ({ x, rank: (score(fold(x.name), q) || 2) * 10 + WEIGHT[x.kind] }))
    .sort((a, b) => b.rank - a.rank);
  // Aynı adın uzaktaki eşi (Şile'deki Kadıköy) asıl yerin çevresindeki istasyon ve iskelelerden sonra gelir.
  const taken = new Set<string>();
  for (const one of all) {
    const name = fold(one.x.name);
    if (taken.has(name)) one.rank -= 14;
    taken.add(name);
  }
  all.sort((a, b) => b.rank - a.rank);
  // Adın ortasında geçen harfler ("tak" → Ataköy) yalnızca daha iyisi yoksa gösterilir.
  const good = all.filter((x) => x.rank >= 20);
  const kept: (Place | StopGroup)[] = [];
  const add = (list: (Place | StopGroup)[], within: number) => {
    for (const x of list) {
      const twin = kept.some((k) => fold(k.name) === fold(x.name) && Math.hypot((k.lat - x.lat) * 111, (k.lon - x.lon) * 84) < within);
      if (!twin) kept.push(x);
    }
  };
  const own = (good.length >= 3 || venues.length ? good : all).map((one) => one.x);
  if (!venues.length) {
    add(own, 0.9);
    return kept.slice(0, limit);
  }
  // "cevahir" yazan AVM'yi arıyordur, "Cevahir Caddesi" durağını değil: semt ve istasyonlar, sonra
  // mekânlar, en sonda otobüs durakları. Çok hatlı bir durağın tam adı yazıldıysa o da üstte kalır.
  const minor = (x: Place | StopGroup) =>
    "lineCount" in x && (x.kind === "bus" || x.kind === "minibus") && !(fold(x.name) === q && x.lineCount >= 10);
  const major = own.filter((x) => !minor(x));
  // "flo" yazan FLO'yu arıyordur, Florya'yı değil; ama "beşik" yazılırken Beşiktaş yerinden oynamaz.
  const exact = (x: { name: string }) => fold(x.name) === q;
  const first = (x: Place | StopGroup) => exact(x) || x.kind === "ilçe" || x.kind === LANDMARK_KIND;
  if (venues.some(exact)) {
    add(major.filter(first), 0.9);
    add(venues.filter(exact), 0.4);
  }
  add(major, 0.9);
  kept.length = Math.min(kept.length, limit);
  add(venues, 0.4);
  add(own.filter(minor).slice(0, 3), 0.9);
  return kept;
}

/** Aynı addaki yakın durakları (yolun iki yakası) tek yer sayar. */
export interface StopGroup {
  name: string;
  lat: number;
  lon: number;
  stops: number;
  lineCount: number;
  kind: Kind;
}

/** Aynı adda önce istasyon ve iskele, en son minibüs durağı. */
export const kindRank = (kind: Kind) => ["rail", "ferry", "bus", "minibus"].indexOf(kind);

export function searchStopGroups(stops: StopInfo[], names: SearchNames, query: string, limit = 7): StopGroup[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const groups: (StopGroup & { rank: number })[] = [];
  stops.forEach((s, i) => {
    const rank = score(names.stops[i], q);
    if (!rank) return;
    const near = groups.find(
      (g) => g.name === s.name && g.kind === s.kind && Math.abs(g.lat - s.lat) < 0.006 && Math.abs(g.lon - s.lon) < 0.008,
    );
    if (near) {
      near.lat += (s.lat - near.lat) / (near.stops + 1);
      near.lon += (s.lon - near.lon) / (near.stops + 1);
      near.stops++;
      near.lineCount = Math.max(near.lineCount, s.lineCount);
    } else
      groups.push({
        name: s.name,
        lat: s.lat,
        lon: s.lon,
        stops: 1,
        lineCount: s.lineCount,
        kind: s.kind,
        rank,
      });
  });
  return groups
    .sort((a, b) => b.rank - a.rank || kindRank(a.kind) - kindRank(b.kind) || b.lineCount - a.lineCount)
    .slice(0, limit);
}
