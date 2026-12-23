import type {
  Around,
  Group,
  LatLon,
  LineDetail,
  LineInfo,
  LineNotice,
  Meta,
  Place,
  Plan,
  PlanLeg,
  PlanOption,
  Service,
  ShapePoint,
  StopDetail,
  StopInfo,
} from "./types";
import { landmarkPlaces } from "./alive/places";
import { registerLines } from "./lines";
import type { Prefer } from "./settings";

export class NotFound extends Error {}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal });
  if (res.status === 404) throw new NotFound(path);
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

export interface Index {
  lines: LineInfo[];
  stops: StopInfo[];
  places: Place[];
  stopById: Map<number, StopInfo>;
  placeById: Map<string, Place>;
}

type RawIndex = {
  lines: [string, string, string, LineInfo["mode"], string, string, string, string, number][];
  stops: [number, string, string, number, number, number, StopInfo["kind"], 0 | 1 | null][];
  places: [string, string, string, string, number, number][];
};

export async function loadIndex(): Promise<Index> {
  const raw = await get<RawIndex>("/api/index");
  const lines = raw.lines.map(
    ([id, code, name, mode, color, operator, source, note, weekdayTrips]) => ({
      id,
      code,
      name,
      mode,
      color,
      operator,
      source,
      note,
      weekdayTrips,
    }),
  );
  registerLines(lines);
  const stops = raw.stops.map(([id, name, towards, lat, lon, lineCount, kind, lift]) => ({
    id,
    name,
    towards,
    lat,
    lon,
    lineCount,
    kind,
    lift,
  }));
  const places = raw.places.map(([id, name, kind, district, lat, lon]) => ({
    id,
    name,
    kind,
    district,
    lat,
    lon,
  }));
  places.push(...landmarkPlaces());
  return {
    lines,
    stops,
    places,
    stopById: new Map(stops.map((s) => [s.id, s])),
    placeById: new Map(places.map((p) => [p.id, p])),
  };
}

type RawVenue = [id: string, name: string, kind: string, area: string, lat: number, lon: number];
const venue = ([id, name, kind, district, lat, lon]: RawVenue): Place => ({ id: `mekan:${id}`, name, kind, district, lat, lon });

export const searchVenues = async (text: string, near: LatLon | null, signal?: AbortSignal) =>
  (await get<RawVenue[]>(`/api/search?q=${encodeURIComponent(text.slice(0, 80))}${near ? `&lat=${near.lat}&lon=${near.lon}` : ""}&limit=10`, signal)).map(venue);

export const getVenue = async (id: string, signal?: AbortSignal) =>
  venue(await get<RawVenue>(`/api/pois/${encodeURIComponent(id.replace("mekan:", ""))}`, signal));

export const loadMeta = () => get<Meta>("/api/meta");

export const loadNotices = () => get<LineNotice[]>("/api/notices");

export const loadLine = (id: string, signal?: AbortSignal) =>
  get<LineDetail>(`/api/lines/${encodeURIComponent(id)}`, signal);

export const loadStop = (id: number, day: Service, signal?: AbortSignal) =>
  get<StopDetail>(`/api/stops/${id}?day=${day}`, signal);

export const loadAround = (at: LatLon, day: Service, signal?: AbortSignal) =>
  get<Around>(`/api/around?lat=${at.lat}&lon=${at.lon}&day=${day}`, signal);

/** Bir saat içinde varılan duraklar ve geçen saniye. */
export const loadReach = (
  at: LatLon,
  when: number,
  day: Service,
  groups: ReadonlySet<Group>,
  stepfree: boolean,
  signal?: AbortSignal,
) =>
  get<{ stops: [number, number][] }>(
    `/api/reach?lat=${at.lat}&lon=${at.lon}&at=${Math.floor(when)}&day=${day}` +
      `&modes=${[...groups].join(",")}&stepfree=${stepfree}`,
    signal,
  );

/** Sunucu her güzergâhın çizgisini bir kez yollar; burada kullanan parçalara dağıtılır. */
interface RawPlan {
  options: (Omit<PlanOption, "legs"> & { legs: Omit<PlanLeg, "shape">[] })[];
  journeys: number[][];
  shapes: Record<number, ShapePoint[]>;
  otherDays: boolean;
}

export async function loadPlan(
  a: LatLon,
  b: LatLon,
  day: Service,
  groups: ReadonlySet<Group>,
  prefer: Prefer,
  stepfree: boolean,
  signal?: AbortSignal,
): Promise<Plan> {
  const raw = await get<RawPlan>(
    `/api/plan?from_lat=${a.lat}&from_lon=${a.lon}&to_lat=${b.lat}&to_lon=${b.lon}&day=${day}` +
      `&modes=${[...groups].join(",")}&prefer=${prefer}&stepfree=${stepfree}`,
    signal,
  );
  return {
    options: raw.options.map((o) => ({
      ...o,
      legs: o.legs.map((leg) => ({ ...leg, shape: raw.shapes[leg.pattern] })),
    })),
    journeys: raw.journeys.map(([option, ...times]) => ({ option, times })),
    otherDays: raw.otherDays,
  };
}
