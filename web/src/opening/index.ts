/** Açılışın hâli. Harita kamerayı oynatır, arayüz buna bakıp çekilir ya da geri gelir. */
import { useSyncExternalStore } from "react";
import type { OpeningPlan } from "./plan";

/** `bekliyor`: ilk kare duruyor. `oynuyor`: kamera ve zaman akıyor. `duruldu`: yalnız arama kaldı. `bitti`: olağan ekran. */
export type OpeningPhase = "bekliyor" | "oynuyor" | "duruldu" | "bitti";

export const plan: OpeningPlan = (window as unknown as { __acilis?: OpeningPlan }).__acilis ?? { kind: "none", now: 0, from: 0, begun: 0 };
let phase: OpeningPhase = plan.kind === "none" ? "bitti" : "bekliyor";
const listeners = new Set<() => void>();

const show = () => {
  if (phase === "bitti") delete document.documentElement.dataset.acilis;
  else document.documentElement.dataset.acilis = phase;
};
show();

const clockBox = () => document.getElementById("acilis-saat");
/** Çekim boyunca göğün üstünde akan saat. */
export function showClock(t: number) {
  const box = clockBox();
  if (!box) return;
  box.dataset.akiyor = "1";
  const m = Math.floor(t / 60);
  const text = `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  if (box.textContent !== text) box.textContent = text;
}
export function hideClock() {
  const box = clockBox();
  if (!box || box.dataset.git) return;
  box.dataset.git = "1";
  setTimeout(() => box.remove(), 800);
}

/** İlk kareyi yumuşakça kaldırır. */
export function lift(ms = 1100) {
  const box = document.getElementById("acilis");
  if (!box || box.dataset.git) return;
  box.style.transitionDuration = `${ms}ms`;
  box.dataset.git = "1";
  setTimeout(() => box.remove(), ms + 200);
}

export const opening = {
  plan,
  get: () => phase,
  set(next: OpeningPhase) {
    if (phase === next || phase === "bitti") return;
    phase = next;
    if (next === "duruldu" || next === "bitti") {
      hideClock();
      try {
        localStorage.setItem("acilis", "1");
      } catch {
        // Gizli pencerede saklanmaz; açılış her seferinde tam oynar.
      }
    }
    show();
    listeners.forEach((f) => f());
  },
  subscribe(f: () => void) {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  /** Verilen evre geçilince gerçekleşir. */
  after(which: "bekliyor" | "oynuyor"): Promise<void> {
    const passed = () => phase !== "bekliyor" && phase !== which;
    if (passed()) return Promise.resolve();
    return new Promise((resolve) => {
      const off = opening.subscribe(() => {
        if (!passed()) return;
        off();
        resolve();
      });
    });
  },
};
export const useOpening = () => useSyncExternalStore(opening.subscribe, opening.get);
