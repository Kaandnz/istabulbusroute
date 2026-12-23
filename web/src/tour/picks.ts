/** Gezi'de seçilen yerler. Yalnızca bu tarayıcıda durur. */
import { useSyncExternalStore } from "react";
import { sightOf } from "../alive/sights";

const KEY = "gezim";
export const MOST = 10;
const load = (): string[] => {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[]).filter((id) => sightOf(id)).slice(0, MOST);
  } catch {
    return [];
  }
};
let current = load();
const listeners = new Set<() => void>();
export const picks = {
  get: () => current,
  set(next: string[]) {
    current = next.slice(0, MOST);
    localStorage.setItem(KEY, JSON.stringify(current));
    listeners.forEach((f) => f());
  },
  toggle: (id: string) => picks.set(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]),
};
export const usePicks = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    return () => void listeners.delete(f);
  }, picks.get);
