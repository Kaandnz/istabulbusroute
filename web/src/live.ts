/** Anlık bilgiler ve az değişen tablolar: metro duyuruları, asansör arızaları, hava, ücret, doluluk. */
import { useSyncExternalStore } from "react";
import { loadTables } from "./api";
import { clock } from "./clock";
import type { Fares } from "./fare";
import { fetchFaults, fetchNotices, fetchWeather, type Weather } from "./services";
import type { LineNotice, Service } from "./types";

interface Live {
  notices: LineNotice[];
  /** Durak numarası -> arızalı asansör sayısı */
  lifts: Record<string, number>;
  /** Bugünün saatlik havası (24 değer). */
  weather: Weather | null;
  fares: Fares | null;
  /** Hat -> gün -> 24 saat; hattın en yoğun saatine göre yüzde */
  crowding: Record<string, Partial<Record<Service, number[]>>>;
}

let state: Live = { notices: [], weather: null, lifts: {}, fares: null, crowding: {} };
const listeners = new Set<() => void>();
const put = (change: Partial<Live>) => {
  state = { ...state, ...change };
  listeners.forEach((f) => f());
};

const MINUTE = 60_000;
/** Belli aralıkla tazeler; cevap gelmezse son bilinen kalır. Sekme arkadayken sormaz. */
function keepFresh(every: number, load: () => Promise<Partial<Live>>) {
  let asked = 0;
  const ask = () => {
    if (document.hidden || Date.now() - asked < every) return;
    asked = Date.now();
    load().then(put, () => (asked = Date.now() - every + MINUTE));
  };
  ask();
  setInterval(ask, MINUTE);
  document.addEventListener("visibilitychange", ask);
}

let started = false;
export function startLive() {
  if (started) return;
  started = true;
  keepFresh(10 * MINUTE, async () => ({ notices: await fetchNotices() }));
  keepFresh(10 * MINUTE, async () => ({ lifts: await fetchFaults() }));
  keepFresh(30 * MINUTE, async () => ({ weather: await fetchWeather() }));
  loadTables().then(put, () => {});
}

export const getLive = () => state;
export const useLive = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => state,
  );

/** Hattın o saatteki doluluğu, kendi en yoğun saatine göre yüzde; bilinmiyorsa null. */
export function crowdAt(live: Live, line: string, at: number, service: Service = clock.service): number | null {
  const hours = live.crowding[line]?.[service];
  return hours ? hours[Math.floor(at / 3600) % 24] : null;
}
export const CROWDED = 75;
