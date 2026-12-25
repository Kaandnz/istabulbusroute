/**
 * Yol tarifi, erişim, hat, durak ve mekân sorularını arka planda cevaplar; harita bu sırada akmaya
 * devam eder. Dizini ve sefer dosyasını ana sayfa zaten indirdiği için kopyasını o verir, geri
 * kalanı işçi kendisi indirir.
 */
import type { Group, LatLon, Service } from "../types.ts";
import { City, type RawIndex } from "./city.ts";
import { lineDetail, stopDetail } from "./detail.ts";
import { type ErrandKind, type ErrandWalk, findErrand } from "./errand.ts";
import businesses from "./businesses.json";
import { readAt, readFile } from "./files.ts";
import { nearby } from "./nearby.ts";
import { parseNetwork } from "./network.ts";
import { Planner, type Prefer } from "./planner.ts";
import { Streets } from "./streets.ts";
import { searchBoth, Venues } from "./venues.ts";
import { buffersOf, drawNetwork } from "../map/drawing.ts";

/** Ana sayfanın verdiği parçalar gelene kadar beklenir. */
function later<T>() {
  let give!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (give = resolve));
  return { promise, give };
}
const base = later<string>();
const index = later<RawIndex>();
const network = later<ArrayBuffer>();

/** İlk sorulduğunda kurar, sonra saklar. İnternet yüzünden kurulamazsa bir dahaki soruda yeniden dener. */
function once<T>(make: () => Promise<T>): () => Promise<T> {
  let made: Promise<T> | null = null;
  return () =>
    (made ??= make().catch((err) => {
      made = null;
      throw err;
    }));
}
const planner = once(async () => {
  const [routes, raw, net] = await Promise.all([readFile(await base.promise, "routes"), index.promise, network.promise]);
  const city = new City(raw, parseNetwork(net), routes);
  return { city, planner: new Planner(city) };
});
const venues = once(async () => {
  const [file, raw] = await Promise.all([readFile(await base.promise, "pois"), index.promise]);
  return new Venues(file, raw.places);
});
/** Öteki işletmeler ayrı ve büyük dosyada; hazır olana kadar arama onlarsız cevap verir. */
let ready: Venues | null = null;
const more = once(async () => {
  const [file, raw] = await Promise.all([readAt(new URL(`../../yer/${businesses.file}`, await base.promise).href), index.promise]);
  return (ready = new Venues(file, raw.places));
});

/** Sokaklar haritanın karolarından okunur; tarayıcı aynı karoyu çoğu zaman zaten indirmiştir. */
const streets = once(async () => {
  const source = (await (await fetch("https://tiles.openfreemap.org/planet")).json()) as { tiles: string[] };
  return new Streets(async (z, x, y) => {
    const response = await fetch(source.tiles[0].replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`));
    if (!response.ok) throw new Error(`karo ${response.status}`);
    return response.arrayBuffer();
  });
});

const answers = {
  streets: async (...args: Parameters<Streets["plan"]>) => (await streets()).plan(...args),
  /** Soru gelmeden hazırlan. */
  warm: async (what: "routes" | "venues") => {
    if (what === "routes") return void (await planner());
    await venues();
    await more();
  },
  /** Haritada çizilecek ağ; bir kez sorulur. */
  drawing: async () => drawNetwork(parseNetwork(await network.promise), await index.promise),
  plan: async (from: LatLon, to: LatLon, service: Service, groups: Group[], prefer: Prefer, stepfree: boolean) =>
    (await planner()).planner.plan({ from, to, service, groups: new Set(groups), prefer, stepfree }),
  reach: async (at: LatLon, when: number, service: Service, groups: Group[], stepfree: boolean) =>
    (await planner()).planner.reach(at, when, service, new Set(groups), stepfree),
  errand: async (kind: ErrandKind, legs: ErrandWalk[], stepfree: boolean) => {
    const [v, s] = [await venues(), await streets()];
    // Kargo şubeleri de "postane" türünde; mektup atacak kişi PTT arar.
    const fits = (name: string) => kind !== "postane" || /ptt|posta/i.test(name);
    return findErrand(s, (near) => v.search(kind, near, 12).filter((p) => p.kind === kind && fits(p.name)), legs, stepfree);
  },
  nearby: async (at: LatLon, service: Service, now: number) => {
    const { planner: p, city } = await planner();
    return nearby(p, city, at, service, now);
  },
  around: async (at: LatLon, service: Service) => (await planner()).planner.around(at, service),
  line: async (id: string) => lineDetail((await planner()).city, id),
  stop: async (id: number, service: Service) => stopDetail((await planner()).city, id, service),
  /** `all`: işletmeler inene kadar beklenir. `whole` yanlışsa inince bir daha sorulmalı. */
  search: async (text: string, near: LatLon | null, limit: number, all: boolean) => {
    const main = await venues();
    const loading = more().catch(() => null);
    if (all) await loading;
    return { list: searchBoth(main, ready, text, near, limit), whole: all || !!ready };
  },
  venue: async (id: string) => (await venues()).get(id) ?? (await more().catch(() => null))?.get(id) ?? null,
};
export type Answers = typeof answers;

export type ToWorker =
  | { give: "base"; value: string }
  | { give: "index"; value: string }
  | { give: "network"; value: ArrayBuffer }
  | { id: number; ask: keyof Answers; args: unknown[] };
export type FromWorker = { id: number; value: unknown } | { id: number; error: string };

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if ("give" in data) {
    if (data.give === "base") base.give(data.value);
    else if (data.give === "index") index.give(JSON.parse(data.value) as RawIndex);
    else network.give(data.value);
    return;
  }
  const { id, ask, args } = data;
  (answers[ask] as (...args: unknown[]) => Promise<unknown>)(...args).then(
    (value) => self.postMessage({ id, value } satisfies FromWorker, { transfer: ask === "drawing" ? buffersOf(value as Awaited<ReturnType<Answers["drawing"]>>) : [] }),
    (err) => self.postMessage({ id, error: String(err?.message ?? err) } satisfies FromWorker),
  );
};
