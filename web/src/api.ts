/**
 * Uygulamanın verisi. Sunucu yoktur: dosyalar bir kez iner, yol tarifi ve arama `engine/` içinde,
 * ziyaretçinin kendi tarayıcısında hesaplanır.
 */
import { landmarkPlaces } from "./alive/places";
import { ask, give } from "./engine/client";
import type { RawIndex } from "./engine/city";
import type { ErrandKind, ErrandWalk } from "./engine/errand";
import { readFile } from "./engine/files";
import { type Network, parseNetwork } from "./engine/network";
import { applyStreets } from "./engine/onfoot";
import type { Fares } from "./fare";
import { registerLines } from "./lines";
import type { Prefer } from "./settings";
import type { Around, Group, LatLon, LineDetail, LineInfo, Meta, Place, Plan, PlanStop, Service, StopDetail, StopInfo } from "./types";

export class NotFound extends Error {}

const found = <T>(value: T | null): T => {
  if (value === null) throw new NotFound();
  return value;
};

/** Sürümü söyleyen küçük dosya her açılışta sorulur, gerisi sürüm klasöründen bir kez iner. */
const root = new URL("veri/", document.baseURI).href;
const start = fetch(`${root}meta.json`, { cache: "no-cache" }).then(async (res) => {
  if (!res.ok) throw new Error(`meta.json ${res.status}`);
  const meta = (await res.json()) as Meta;
  const base = `${root}${meta.version}/`;
  give({ give: "base", value: base });
  return { meta, base };
});
start.catch(() => {}); // hatayı soran gösterir

export const loadMeta = () => start.then(({ meta }) => meta);

export interface Index {
  lines: LineInfo[];
  stops: StopInfo[];
  places: Place[];
  stopById: Map<number, StopInfo>;
  placeById: Map<string, Place>;
}

/** İnmesi hemen başlar; açılmasını, açılış çekimi yola çıkınca ana sayfa ister. */
const files = {
  index: start.then(({ base }) => readFile(base, "index")),
  network: start.then(({ base }) => readFile(base, "network")),
};
for (const file of Object.values(files)) file.catch(() => {});

export async function loadIndex(): Promise<Index> {
  const text = new TextDecoder().decode(await files.index);
  give({ give: "index", value: text });
  const raw = JSON.parse(text) as RawIndex;
  const lines = raw.lines.map(([id, code, name, mode, color, operator, source, note, weekdayTrips]) => ({ id, code, name, mode, color, operator, source, note, weekdayTrips }));
  registerLines(lines);
  const stops = raw.stops.map(([id, name, towards, lat, lon, lineCount, kind, lift]) => ({ id, name, towards, lat, lon, lineCount, kind: kind as StopInfo["kind"], lift }));
  const places = raw.places.map(([id, name, kind, district, lat, lon]) => ({ id, name, kind, district, lat, lon }));
  places.push(...landmarkPlaces());
  return {
    lines,
    stops,
    places,
    stopById: new Map(stops.map((s) => [s.id, s])),
    placeById: new Map(places.map((p) => [p.id, p])),
  };
}

export async function loadNetwork(): Promise<Network> {
  const file = await files.network;
  // İşçi kendi kopyasıyla çalışır; ikinci kez indirmek yerine bellekten kopyalanır.
  give({ give: "network", value: file.slice(0) });
  return parseNetwork(file);
}

/** Ağın çizgileri; hesabı işçi yapar. Önce dizin ve ağ verilmiş olmalı. */
export const loadDrawing = () => ask("drawing", []);

export async function loadTables(): Promise<{ fares: Fares; crowding: Record<string, Partial<Record<Service, number[]>>> }> {
  const { base } = await start;
  return JSON.parse(new TextDecoder().decode(await readFile(base, "tables")));
}

/** Soru gelmeden hazırlanır ki ilk cevap da çabuk çıksın. */
export const warm = (what: "routes" | "venues") => void ask("warm", [what]).catch(() => {});

export const loadLine = async (id: string, signal?: AbortSignal): Promise<LineDetail> => found(await ask("line", [id], signal));

export const loadStop = async (id: number, day: Service, signal?: AbortSignal): Promise<StopDetail> => found(await ask("stop", [id, day], signal));

export const loadAround = (at: LatLon, day: Service, signal?: AbortSignal): Promise<Around> => ask("around", [{ lat: at.lat, lon: at.lon }, day], signal);

/** Bir saat içinde varılan duraklar ve geçen saniye. */
export const loadReach = (at: LatLon, when: number, day: Service, groups: ReadonlySet<Group>, stepfree: boolean, signal?: AbortSignal) =>
  ask("reach", [at, Math.floor(when), day, [...groups], stepfree], signal);

type PlanArgs = [a: LatLon, b: LatLon, day: Service, groups: ReadonlySet<Group>, prefer: Prefer, stepfree: boolean, signal?: AbortSignal];

/** Yalnız tarifeyle, sokaklara bakmadan: süre karşılaştırmaları için. */
export async function loadTimes(...[a, b, day, groups, prefer, stepfree, signal]: PlanArgs): Promise<Plan> {
  const raw = await ask("plan", [a, b, day, [...groups], prefer, stepfree], signal);
  // Her güzergâhın çizgisi bir kez gelir; kullanan parçalara burada dağıtılır.
  return {
    options: raw.options.map((o) => ({ ...o, legs: o.legs.map((leg) => ({ ...leg, shape: raw.shapes[leg.pattern] })) })),
    journeys: raw.journeys,
    otherDays: raw.otherDays,
  };
}

/** Yürünen parçalardan birinde uğranacak yer; bulunamazsa null. */
export const loadErrand = (kind: ErrandKind, legs: ErrandWalk[], stepfree: boolean, signal?: AbortSignal) => ask("errand", [kind, legs, stepfree], signal);

/** Yakındaki duraklardan yetişilecek ilk araçlar. */
export const loadNearby = (at: LatLon, day: Service, now: number, signal?: AbortSignal) => ask("nearby", [{ lat: at.lat, lon: at.lon }, day, Math.floor(now)], signal);

export async function loadPlan(...args: PlanArgs): Promise<Plan> {
  const [a, b, , , , stepfree, signal] = args;
  const plan = await loadTimes(...args);
  // Yürüyüşler sokaktan ölçülür. Karolar gecikirse tahminle yetinilir; ekrandaki süre sonradan oynamaz.
  const spot = ({ id, lat, lon }: PlanStop) => ({ id, lat, lon });
  const ends = plan.options.map((o) => ({ legs: o.legs.map((leg) => ({ board: spot(leg.board), alight: spot(leg.alight) })) }));
  const walks = await Promise.race([ask("streets", [a, b, ends, stepfree], signal).catch(() => null), new Promise<null>((r) => setTimeout(r, 1500, null))]);
  return walks ? applyStreets(plan, walks) : plan;
}

export const searchVenues = (text: string, near: LatLon | null, all: boolean, signal?: AbortSignal): Promise<{ list: Place[]; whole: boolean }> =>
  ask("search", [text.slice(0, 80), near && { lat: near.lat, lon: near.lon }, 10, all], signal);

export const getVenue = async (id: string, signal?: AbortSignal): Promise<Place> => found(await ask("venue", [id], signal));
