/** Ekran düzeni: geniş ekranda yan panel, telefonda alttan çekilen panel, yatık telefonda dar yan panel. */
import { useSyncExternalStore } from "react";

export type Layout = "wide" | "sheet" | "side";

const side = matchMedia("(max-height: 500px) and (min-width: 560px) and (max-width: 960px)");
const sheet = matchMedia("(max-width: 820px)");
const read = (): Layout => (side.matches ? "side" : sheet.matches ? "sheet" : "wide");

let current = read();
const listeners = new Set<() => void>();
document.documentElement.dataset.layout = current;
for (const query of [side, sheet])
  query.addEventListener("change", () => {
    current = read();
    document.documentElement.dataset.layout = current;
    listeners.forEach((f) => f());
  });

export const layout = () => current;
export const useLayout = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, layout);
