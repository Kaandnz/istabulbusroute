/** Kullanıcının tercihleri ve kayıtlı yerleri. Yalnızca bu tarayıcıda durur, sunucuya gitmez. */
import { useSyncExternalStore } from "react";
import type { Card } from "./fare";
import type { LatLon } from "./types";

export type Prefer = "fast" | "walk" | "few" | "scenic";
export interface SavedPlace extends LatLon {
  name: string;
}
/** `line:14B`, `stop:123`, `place:moda-kadikoy` */
export type FavoriteKey = string;

export interface Settings {
  home: SavedPlace | null;
  work: SavedPlace | null;
  favorites: FavoriteKey[];
  /** Son gidilen yerler, yeniden eskiye. */
  recent: SavedPlace[];
  /** Her hattın her yönünde kullanıcının bindiği durak. */
  mine: Record<string, number>;
  prefer: Prefer;
  stepfree: boolean;
  card: Card;
  /** Sürerken ekranda yalnız şehir kalsın: göstergeler ve düğmeler gizlenir. */
  bareDrive: boolean;
  /** Sürerken arabanın üstünde kedi otursun. */
  driveCat: boolean;
}

const KEY = "tercihler";
const DEFAULTS: Settings = {
  home: null,
  work: null,
  favorites: [],
  recent: [],
  mine: {},
  prefer: "fast",
  stepfree: false,
  card: "full",
  bareDrive: false,
  driveCat: true,
};

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}

let current = load();
const listeners = new Set<() => void>();

export const settings = {
  get: () => current,
  set(change: Partial<Settings>) {
    current = { ...current, ...change };
    localStorage.setItem(KEY, JSON.stringify(current));
    listeners.forEach((f) => f());
  },
  visit(place: SavedPlace) {
    settings.set({ recent: [place, ...current.recent.filter((p) => p.name !== place.name)].slice(0, 5) });
  },
  toggleFavorite(key: FavoriteKey) {
    const { favorites } = current;
    settings.set({
      favorites: favorites.includes(key) ? favorites.filter((k) => k !== key) : [...favorites, key],
    });
  },
};

export const useSettings = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    settings.get,
  );
