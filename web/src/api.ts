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
import { registerLines } from "./lines";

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
  stops: [number, string, string, number, number, number, StopInfo["kind"]][];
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
  const stops = raw.stops.map(([id, name, towards, lat, lon, lineCount, kind]) => ({
    id,
    name,
    towards,
    lat,
    lon,
    lineCount,
    kind,
  }));
  const places = raw.places.map(([id, name, kind, district, lat, lon]) => ({
    id,
    name,
    kind,
    district,
    lat,
    lon,
  }));
  return {
    lines,
    stops,
    places,
    stopById: new Map(stops.map((s) => [s.id, s])),
    placeById: new Map(places.map((p) => [p.id, p])),
  };
}

export const loadMeta = () => get<Meta>("/api/meta");

export const loadNotices = () => get<LineNotice[]>("/api/notices");

export const loadLine = (id: string, signal?: AbortSignal) =>
  get<LineDetail>(`/api/lines/${encodeURIComponent(id)}`, signal);

export const loadStop = (id: number, day: Service, signal?: AbortSignal) =>
  get<StopDetail>(`/api/stops/${id}?day=${day}`, signal);

export const loadAround = (at: LatLon, day: Service, signal?: AbortSignal) =>
  get<Around>(`/api/around?lat=${at.lat}&lon=${at.lon}&day=${day}`, signal);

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
  signal?: AbortSignal,
): Promise<Plan> {
  const raw = await get<RawPlan>(
    `/api/plan?from_lat=${a.lat}&from_lon=${a.lon}&to_lat=${b.lat}&to_lon=${b.lon}&day=${day}` +
      `&modes=${[...groups].join(",")}`,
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
