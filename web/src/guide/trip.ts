/** Süren yolculuğun kaydı: telefon sekmeyi kapatırsa aynı sayfa açılınca takip sürer. */
import type { Journey, PlanOption } from "../types";

const KEY = "yolda";
const LONGEST = 3 * 3600_000;

export const journeyKey = (option: PlanOption, journey: Journey) => `${option.legs.map((l) => l.line).join("+")}@${journey.times[0]}`;

/** Verilirse kaydeder; verilmezse bu sayfada süren yolculuğu döner. */
export function startedTrip(key?: string): string | null {
  if (key) {
    localStorage.setItem(KEY, JSON.stringify({ hash: location.hash, key, at: Date.now() }));
    return key;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { hash: string; key: string; at: number } | null;
    return saved && saved.hash === location.hash && Date.now() - saved.at < LONGEST ? saved.key : null;
  } catch {
    return null;
  }
}
export const stopTrip = () => localStorage.removeItem(KEY);
