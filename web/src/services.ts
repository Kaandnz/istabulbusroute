/** Anlık bilgiler: Metro İstanbul'un duyuruları ve asansörleri, Open-Meteo'dan hava. Tarayıcı doğrudan sorar. */
import type { LineNotice } from "./types";

const METRO = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2";
const WEATHER =
  "https://api.open-meteo.com/v1/forecast?latitude=41.03&longitude=28.98" +
  "&hourly=temperature_2m,weather_code,wind_speed_10m&timezone=Europe%2FIstanbul&forecast_days=1";
/** Metro istasyonunun kendi numarası → durak numarası (`pipeline/rail.py` ile aynı). */
const STATION = 20_000_000;

async function json<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12_000),
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

interface Status {
  LineName: string;
  Description: string | null;
  UpdateDate: string;
  IsActive: boolean;
}
export function readNotices(rows: Status[], text: (html: string) => string): LineNotice[] {
  return rows
    .filter((r) => r.IsActive && r.Description)
    .map((r) => ({
      line: `metro:${r.LineName.replaceAll("\u200b", "").trim()}`,
      text: text(r.Description!.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim(),
      updated: r.UpdateDate.slice(0, 10),
      closed: r.Description!.includes("işletmeye kapalı"),
    }));
}

interface Faults {
  Equipments: { StationId: number | string }[];
}
/** Durak numarası -> arızalı veya bakımdaki asansör sayısı. */
export function countFaults(rows: Faults[]): Record<string, number> {
  const found: Record<string, number> = {};
  for (const { Equipments } of rows)
    for (const { StationId } of Equipments) {
      const stop = STATION + Number(StationId);
      found[stop] = (found[stop] ?? 0) + 1;
    }
  return found;
}

export interface Weather {
  temp: number[];
  code: number[];
  wind: number[];
}
interface Forecast {
  hourly: { temperature_2m: number[]; weather_code: number[]; wind_speed_10m: number[] };
}
/** Bugünün 24 saati: sıcaklık, hava kodu (WMO) ve rüzgâr (km/sa). */
export const readWeather = ({ hourly }: Forecast): Weather => ({
  temp: hourly.temperature_2m.slice(0, 24),
  code: hourly.weather_code.slice(0, 24),
  wind: hourly.wind_speed_10m.slice(0, 24),
});

/** Duyurudaki `&nbsp;` gibi işaretleri çözer; belge ekrana konmaz, içindeki kod çalışmaz. */
const decode = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";

export const fetchNotices = async () => readNotices((await json<{ Data: Status[] | null }>(`${METRO}/GetServiceStatuses`)).Data ?? [], decode);
export const fetchFaults = async () =>
  countFaults((await json<{ Data: Faults[] | null }>(`${METRO}/GetFaultyEquipmentDetails`, { EquipmentGroupName: "Asansör" })).Data ?? []);
export const fetchWeather = async () => readWeather(await json<Forecast>(WEATHER));
