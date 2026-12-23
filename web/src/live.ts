/** Anlık bilgiler ve az değişen tablolar: trafik indeksi, asansör arızaları, ücret, doluluk. */
import { useSyncExternalStore } from "react";
import { clock } from "./clock";
import type { Fares } from "./fare";
import type { Service } from "./types";

interface Live {
  traffic: { value: number; at: string } | null;
  /** Durak numarası -> arızalı asansör sayısı */
  lifts: Record<string, number>;
  /** Bugünün saatlik havası (24 değer). */
  weather: { temp: number[]; code: number[]; wind: number[] } | null;
  fares: Fares | null;
  /** Hat -> gün -> 24 saat; hattın en yoğun saatine göre yüzde */
  crowding: Record<string, Partial<Record<Service, number[]>>>;
}

let state: Live = { traffic: null, weather: null, lifts: {}, fares: null, crowding: {} };
const listeners = new Set<() => void>();
const put = (change: Partial<Live>) => {
  state = { ...state, ...change };
  listeners.forEach((f) => f());
};

const get = async (path: string) => {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
};
const refresh = () => get("/api/now").then(put, () => {});

let started = false;
export function startLive() {
  if (started) return;
  started = true;
  refresh();
  setInterval(refresh, 5 * 60_000);
  get("/api/fares").then((fares) => put({ fares }), () => {});
  get("/api/crowding").then((crowding) => put({ crowding }), () => {});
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
