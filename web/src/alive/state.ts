/** "Canlı şehir" tercihleri ve bulunan kediler. Yalnızca bu tarayıcıda durur. */
import { useSyncExternalStore } from "react";
import type { Sky } from "./weather";

export interface Alive {
  on: boolean;
  /** Gerçek hava ya da elle seçilen. */
  sky: Sky | "real";
  /** Bulunan sokak kedileri. */
  cats: string[];
  /** Gezi pasaportu: görülen yerler. */
  visited: string[];
  /** Hat tahmin oyununda en iyi sonuç. */
  best: number;
  /** Yolculukta ortam sesi, araçta durak anonsu. */
  sound: boolean;
}

const KEY = "canli";
const DEFAULTS: Alive = { on: true, sky: "real", cats: [], visited: [], best: 0, sound: true };

function load(): Alive {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

let current = load();
const listeners = new Set<() => void>();

export const alive = {
  get: () => current,
  set(change: Partial<Alive>) {
    current = { ...current, ...change };
    localStorage.setItem(KEY, JSON.stringify(current));
    listeners.forEach((f) => f());
  },
  subscribe(f: () => void) {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
};
export const useAlive = () => useSyncExternalStore(alive.subscribe, alive.get);

/** Yılbaşı haftası: kedi şapka takar, 31 Aralık gece yarısı havai fişek patlar. */
export function newYear(date = new Date()): { week: boolean; night: boolean } {
  const [m, d] = [date.getMonth(), date.getDate()];
  return { week: (m === 11 && d >= 20) || (m === 0 && d <= 2), night: (m === 11 && d === 31) || (m === 0 && d === 1) };
}
