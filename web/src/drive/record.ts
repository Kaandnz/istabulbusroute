/** Biriken şoförlük: sefer, yolcu, yıldız. Yalnız bu tarayıcıda durur. */
import { useSyncExternalStore } from "react";
import type { Card } from "./shift";

interface Record {
  shifts: number;
  carried: number;
  stars: number;
}
const KEY = "vardiya";
const NONE: Record = { shifts: 0, carried: 0, stars: 0 };
const load = (): Record => {
  try {
    return { ...NONE, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return NONE;
  }
};
let current = load();
const listeners = new Set<() => void>();

export function log(card: Card) {
  current = { shifts: current.shifts + 1, carried: current.carried + card.carried, stars: current.stars + card.stars };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Gizli pencerede yalnız bu oturumda sayılır.
  }
  listeners.forEach((f) => f());
}
export const useRecord = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
  );

const RANKS = [
  { from: 0, name: "Çırak" },
  { from: 6, name: "Kalfa" },
  { from: 18, name: "Usta" },
  { from: 40, name: "Baş şoför" },
  { from: 80, name: "Hat efsanesi" },
];
export const rankOf = (stars: number) => [...RANKS].reverse().find((r) => stars >= r.from)!;
