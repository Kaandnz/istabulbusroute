/** API cevapları ile harita ve panellerin paylaştığı tipler. */

export type Service = 0 | 6 | 7; // hafta içi, cumartesi, pazar

export interface StopInfo {
  id: number;
  name: string;
  towards: string;
  lat: number;
  lon: number;
  lineCount: number;
}

/** İlçe, mahalle, semt veya köy. */
export interface Place {
  id: string;
  name: string;
  kind: string;
  district: string;
  lat: number;
  lon: number;
}

export interface LineInfo {
  code: string;
  name: string;
  weekdayTrips: number;
}

/** [boylam, enlem, seferin o noktadaki süre oranı 0..1] */
export type ShapePoint = [number, number, number];

export interface PatternStop {
  id: number;
  name: string;
  lat: number;
  lon: number;
  dist: number;
  frac: number;
  /** Bu durağa gelen yol bilinmiyor; çizgi kuş uçuşu. */
  approx: boolean;
}

/** Kalkış ve süre, gün başından itibaren saniye. Gece yarısından sonrası 86400'ü aşar. */
export type Trip = [start: number, duration: number];

export interface Pattern {
  id: number;
  direction: "G" | "D";
  name: string;
  note: string;
  from: string;
  /** Tabelada yazan yer. Ring seferde son durak değil, gidilen en uzak yer. */
  to: string;
  ring: boolean;
  length: number;
  tripCount: number;
  shape: ShapePoint[];
  stops: PatternStop[];
  trips: Record<Service, Trip[]>;
}

export interface LineDetail {
  code: string;
  name: string;
  patterns: Pattern[];
}

export type StopDeparture = [time: number, line: string, direction: "G" | "D", headsign: string];

export interface StopDetail {
  id: number;
  code: string;
  name: string;
  towards: string;
  lat: number;
  lon: number;
  departures: StopDeparture[];
}

/** Bir otobüsle gidilen parça. */
export interface PlanLeg {
  pattern: number;
  line: string;
  direction: "G" | "D";
  headsign: string;
  note: string;
  board: PlanStop;
  alight: PlanStop;
  frac: [number, number];
  distance: number;
  stopCount: number;
  shape: ShapePoint[];
}

export interface PlanStop {
  id: number;
  name: string;
  lat: number;
  lon: number;
}

export interface PlanOption {
  /** Bir (aktarmasız) veya iki otobüs. */
  legs: PlanLeg[];
  /** İlk durağa, aktarmada ve son duraktan sonra yürünen yollar; `legs`ten bir fazla. */
  walks: { distance: number; seconds: number }[];
}

export interface Journey {
  /** `options` içindeki sıra. */
  option: number;
  /** Her otobüs için sırayla biniş ve iniş saati. */
  times: number[];
}

export interface Plan {
  options: PlanOption[];
  journeys: Journey[];
  /** Seçili gün aktarmasız otobüs yok ama başka gün var. */
  otherDays: boolean;
}

/** Bir yerin çevresindeki hatlar ve duraklar. */
export interface Around {
  lines: [code: string, name: string, trips: number][];
  stops: { id: number; walk: number }[];
}

export interface Meta {
  version: string;
  built_at: string;
  checked_at: number | null;
  timetable_from: string;
  timetable_to: string;
  lines: number;
  stops: number;
  trips: number;
  changes: null | {
    added: { line: string; name: string }[];
    removed: { line: string; name: string }[];
    rerouted: { line: string; added_stops: string[]; removed_stops: string[] }[];
    retimed: { line: string; before: number; after: number }[];
  };
}

export interface LatLon {
  lat: number;
  lon: number;
}

/** Haritanın o an neyi anlattığı. Paneller bunu üretir, harita sadece çizer. */
export type Scene =
  | { kind: "city" }
  | { kind: "line"; line: LineDetail; pattern: Pattern }
  | { kind: "stop"; stop: StopInfo; lines: string[] }
  | { kind: "place"; place: Place; stops: StopInfo[] }
  | {
      kind: "plan";
      from: LatLon | null;
      to: LatLon | null;
      options: PlanOption[];
      /** `options` içindeki seçili sıra; yoksa -1. */
      selected: number;
    };

export interface MapEvents {
  onStop(id: number): void;
  onLine(code: string, patternId: number): void;
  /** Boş yere tıklama; "haritadan seç" modunda nokta seçimi için. */
  onPoint(at: LatLon): void;
}

/** Bir hattın metrobüs olup olmadığı; harita ve rozetler aynı rengi kullanır. */
export const METROBUS = new Set(["34", "34A", "34AS", "34B", "34BZ", "34C", "34G", "34T", "34U", "34Z"]);
export const isMetrobus = (code: string) => METROBUS.has(code);
