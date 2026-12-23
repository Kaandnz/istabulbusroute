import type { ReachField } from "./map/reach";

/** API cevapları ile harita ve panellerin paylaştığı tipler. */

export type Service = 0 | 6 | 7; // hafta içi, cumartesi, pazar

export type Mode =
  | "bus"
  | "metrobus"
  | "metro"
  | "tram"
  | "funicular"
  | "cable"
  | "train"
  | "ferry"
  | "minibus"
  | "dolmus";

/** Kullanıcının açıp kapattığı araç grupları. */
export type Group = "bus" | "metrobus" | "rail" | "ferry" | "minibus";

export interface StopInfo {
  id: number;
  name: string;
  towards: string;
  lat: number;
  lon: number;
  lineCount: number;
  /** Otobüs durağı, istasyon, iskele veya minibüs durağı. */
  kind: "bus" | "rail" | "ferry" | "minibus";
  /** Metro istasyonunda 1: asansörlü, 0: bilgi yok; öteki duraklarda null. */
  lift: 0 | 1 | null;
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
  /** Bütün türlerde tek: İETT'nin M5 otobüsü "M5", metro "metro:M5". */
  id: string;
  /** Yolcunun gördüğü kod; vapurda boş. */
  code: string;
  name: string;
  mode: Mode;
  /** Resmî hat rengi; yoksa boş. */
  color: string;
  operator: string;
  source: string;
  note: string;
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
  /** Kesin saati olmayan hatlarda [ilk, son, kaç saniyede bir]. */
  bands: Record<Service, [first: number, last: number, every: number][]>;
}

export interface LineDetail {
  id: string;
  name: string;
  patterns: Pattern[];
}

export type StopDeparture = [time: number, line: string, direction: "G" | "D", headsign: string, loose: 0 | 1];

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
  /** Saatleri kesin değil, sıklıktan türetildi. */
  loose: boolean;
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
  /** İlk durağa, aktarmada ve son duraktan sonra yürünen yollar; `legs`ten bir fazla. `path`: sokaktan giden yol. */
  walks: { distance: number; seconds: number; path?: [lon: number, lat: number][] }[];
  /** Yolda uğranacak yer ve hangi yürüyüşte olduğu. */
  errand?: { walk: number; place: Place; added: number };
  /** Vapurda, kıyıda ve köprüde geçen saniye. */
  scenic?: number;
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
  lines: [id: string, trips: number][];
  stops: { id: number; walk: number }[];
}

export interface Meta {
  version: string;
  built_at: string;
  timetable_from: string;
  timetable_to: string;
  metro_from: string;
  lines: number;
  stops: number;
  trips: number;
  places: number;
  pois: number;
  changes: null | {
    added: { line: string; code: string; name: string }[];
    removed: { line: string; code: string; name: string }[];
    rerouted: { line: string; code: string; added_stops: string[]; removed_stops: string[] }[];
    retimed: { line: string; before: number; after: number }[];
  };
}

/** Metro İstanbul'un anlık duyurusu. */
export interface LineNotice {
  line: string;
  text: string;
  updated: string;
  closed: boolean;
}

export interface LatLon {
  lat: number;
  lon: number;
}

/** Haritanın o an neyi anlattığı. Paneller bunu üretir, harita sadece çizer. */
export type Scene =
  | { kind: "city" }
  /** `secret`: oyunda hattın adı, rengi ve araçları gizli. */
  | { kind: "line"; line: LineDetail; pattern: Pattern; secret?: boolean }
  | { kind: "stop"; stop: StopInfo; lines: string[] }
  | { kind: "place"; place: Place; stops: StopInfo[] }
  | { kind: "reach"; at: LatLon; friends: LatLon[]; field: ReachField | null; meet: { name: string; lat: number; lon: number }[] }
  /** Gezilecek yerler; `trail` rotanın durakları ve rengi. */
  | { kind: "explore"; trail: { id: string; stops: string[]; color: string } | null }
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
  onLine(lineId: string, patternId: number): void;
  /** Boş yere tıklama; "haritadan seç" modunda nokta seçimi için. */
  onPoint(at: LatLon): void;
  /** Simge yapıya veya saklı kediye tıklama. */
  onLandmark(id: string): void;
  onCat(id: string): void;
  /** Kullanıcı haritayı parmağıyla veya fareyle kaydırmaya başladı. */
  onGrab: () => void;
}
