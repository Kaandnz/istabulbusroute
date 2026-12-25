/** Hangi araçlar açık: harita, sayaç ve "Nereden nereye" aynı seçimi kullanır. */
import { useSyncExternalStore } from "react";
import { GROUPS } from "./lines";
import type { Group } from "./types";

let active: ReadonlySet<Group> = new Set(GROUPS);
const listeners = new Set<() => void>();

export const modes = {
  get: () => active,
  toggle(group: Group) {
    const next = new Set(active);
    if (!next.delete(group)) next.add(group);
    // Son açık araç da kapatılınca harita boş kalmasın: hepsi yeniden açılır.
    active = next.size ? next : new Set(GROUPS);
    listeners.forEach((f) => f());
  },
  /** Gizlenenler de geri gelir. */
  all() {
    if (active.size === GROUPS.length) return;
    active = new Set(GROUPS);
    listeners.forEach((f) => f());
  },
  subscribe(f: () => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};
export const useModes = () => useSyncExternalStore(modes.subscribe, modes.get);
