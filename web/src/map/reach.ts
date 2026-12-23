/** "Nereye ulaşırım": durak varış sürelerinden haritaya serilen süre alanı. */
import type { LatLon, StopInfo } from "../types";
import { rgb } from "../lines";

/** Bantların üst sınırı, dakika. */
export const BANDS = [15, 30, 45, 60] as const;

/** Tek renk, yakından uzağa. Gündüz koyudan açığa, gece parlaktan sönüğe. */
export const BAND_COLORS = {
  day: ["#4B2E9E", "#7C5FD0", "#AD97E6", "#D9CFF5"],
  night: ["#EADFFF", "#B59BF0", "#7A5FC4", "#433579"],
};

const CELL = 80; // m
const LONGEST_WALK = 1000; // m; duraktan sonra en çok bu kadar yürünür
const LIMIT = 3600;
const M_LAT = 110_996;
const M_LON = 83_950;

export interface ReachField {
  /** Hücre başına saniye; ulaşılamayan yer Infinity. Birkaç kişi varsa en geç varanınki. */
  seconds: Float32Array;
  /** Birkaç kişi varsa: en az birinin vardığı yerler. */
  any?: Float32Array;
  width: number;
  height: number;
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Yürüme hızı 1 m/sn kabul edilir: 1,25 m/sn hız, kuş uçuşuna göre 1,25 kat yol. */
export function reachField(at: LatLon, stops: [StopInfo, number][]): ReachField {
  let [west, east, south, north] = [at.lon, at.lon, at.lat, at.lat];
  for (const [s] of stops) {
    west = Math.min(west, s.lon);
    east = Math.max(east, s.lon);
    south = Math.min(south, s.lat);
    north = Math.max(north, s.lat);
  }
  const [padX, padY] = [(LONGEST_WALK + 200) / M_LON, (LONGEST_WALK + 200) / M_LAT];
  [west, east, south, north] = [west - padX, east + padX, south - padY, north + padY];
  const width = Math.ceil(((east - west) * M_LON) / CELL);
  const height = Math.ceil(((north - south) * M_LAT) / CELL);
  const seconds = new Float32Array(width * height).fill(Infinity);

  const stamp = (lat: number, lon: number, start: number, longest: number) => {
    const x = ((lon - west) * M_LON) / CELL;
    const y = ((north - lat) * M_LAT) / CELL;
    const reach = Math.min(longest, LIMIT - start) / CELL;
    if (reach <= 0) return;
    const [x0, x1] = [Math.max(0, Math.floor(x - reach)), Math.min(width - 1, Math.ceil(x + reach))];
    const [y0, y1] = [Math.max(0, Math.floor(y - reach)), Math.min(height - 1, Math.ceil(y + reach))];
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const away = Math.hypot(i + 0.5 - x, j + 0.5 - y);
        if (away > reach) continue;
        const t = start + away * CELL;
        const k = j * width + i;
        if (t < seconds[k]) seconds[k] = t;
      }
    }
  };
  stamp(at.lat, at.lon, 0, 1800);
  for (const [s, t] of stops) stamp(s.lat, s.lon, t, LONGEST_WALK);
  return { seconds, width, height, west, south, east, north };
}

/** Kişilerin alanlarını tek haritada birleştirir: herkesin vardığı yer parlar, gerisi soluk kalır. */
export function meetField(fields: ReachField[]): ReachField {
  if (fields.length === 1) return fields[0];
  const west = Math.min(...fields.map((f) => f.west));
  const east = Math.max(...fields.map((f) => f.east));
  const south = Math.min(...fields.map((f) => f.south));
  const north = Math.max(...fields.map((f) => f.north));
  const width = Math.ceil(((east - west) * M_LON) / CELL);
  const height = Math.ceil(((north - south) * M_LAT) / CELL);
  const seconds = new Float32Array(width * height);
  const any = new Float32Array(width * height);
  for (let j = 0; j < height; j++) {
    const lat = north - ((j + 0.5) * CELL) / M_LAT;
    for (let i = 0; i < width; i++) {
      const at = { lat, lon: west + ((i + 0.5) * CELL) / M_LON };
      let [late, early] = [0, Infinity];
      for (const f of fields) {
        const t = secondsAt(f, at);
        late = Math.max(late, t);
        early = Math.min(early, t);
      }
      seconds[j * width + i] = late;
      any[j * width + i] = early;
    }
  }
  return { seconds, any, width, height, west, south, east, north };
}

export function secondsAt(field: ReachField, at: LatLon): number {
  const i = Math.floor(((at.lon - field.west) * M_LON) / CELL);
  const j = Math.floor(((field.north - at.lat) * M_LAT) / CELL);
  if (i < 0 || j < 0 || i >= field.width || j >= field.height) return Infinity;
  return field.seconds[j * field.width + i];
}

/** Süre alanını renk bantlarına boyar; bant sınırları ince çizgiyle belirir. */
export function paintReach(field: ReachField, night: boolean): string {
  const canvas = document.createElement("canvas");
  canvas.width = field.width;
  canvas.height = field.height;
  const g = canvas.getContext("2d")!;
  const image = g.createImageData(field.width, field.height);
  const colors = (night ? BAND_COLORS.night : BAND_COLORS.day).map(rgb);
  const band = (t: number) => (t <= LIMIT ? Math.min(3, Math.floor((t - 0.001) / 900)) : -1);
  for (let k = 0; k < field.seconds.length; k++) {
    const b = band(Math.max(1, field.seconds[k]));
    if (b < 0) {
      // Yalnız birinin vardığı yer, kesişimin yanında gölge gibi.
      if (field.any && field.any[k] <= LIMIT) image.data.set([...colors[night ? 3 : 2], night ? 92 : 78], k * 4);
      continue;
    }
    const right = (k + 1) % field.width ? band(field.seconds[k + 1]) : b;
    const below = k + field.width < field.seconds.length ? band(field.seconds[k + field.width]) : b;
    const edge = right !== b || below !== b;
    image.data.set([...colors[b], edge ? 250 : 222], k * 4);
  }
  g.putImageData(image, 0, 0);
  return canvas.toDataURL();
}
