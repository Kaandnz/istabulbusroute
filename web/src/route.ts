/** Adres çubuğu = ekranın durumu. Bağlantı paylaşılınca aynı hat veya yolculuk açılır. */
import { useSyncExternalStore } from "react";
import { layout } from "./layout";
import type { LatLon } from "./types";

export type Route =
  | { view: "home" }
  | { view: "line"; id: string; pattern: number | null }
  | { view: "stop"; id: number }
  | { view: "place"; id: string }
  /** `friends`: ortada buluşulacak öteki kişiler. */
  /** `meet`: arkadaş satırı baştan açık. */
  | { view: "reach"; at: LatLon | null; friends?: LatLon[]; meet?: boolean }
  | { view: "board"; id: number }
  | { view: "game" }
  /** Sürüş; `at` boşsa bilinen bir yerden başlar. `to`: kendin sürerek gidilecek yer, `duty`: görev alınan hat. */
  | { view: "drive"; at: LatLon | null; to?: LatLon | null; duty?: { line: string; pattern: number | null } }
  /** `trail` boşsa bütün yerler. */
  | { view: "explore"; trail: string | null }
  /** `shared`: bağlantıyla gönderilen yolculuk. */
  | { view: "plan"; from: LatLon | null; to: LatLon | null; shared?: string };

const point = (text: string | undefined): LatLon | null => {
  const [lat, lon] = (text ?? "").split(",").map(Number);
  return lat && lon ? { lat, lon } : null;
};
const text = (p: LatLon | null) => (p ? `${p.lat.toFixed(5)},${p.lon.toFixed(5)}` : "-");

function parse(hash: string): Route {
  const [view, a, b, ...more] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  if (view === "hat" && a) return { view: "line", id: a, pattern: b ? Number(b) : null };
  if (view === "durak" && Number(a)) return { view: "stop", id: Number(a) };
  if (view === "yer" && a) return { view: "place", id: a };
  if (view === "erisim") return { view: "reach", at: point(a), friends: [b, ...more].flatMap((x) => point(x) ?? []).slice(0, 3), ...(b === "bulus" ? { meet: true } : {}) };
  if (view === "ekran" && Number(a)) return { view: "board", id: Number(a) };
  if (view === "oyun") return { view: "game" };
  if (view === "sur" && a === "hat" && b) return { view: "drive", at: null, duty: { line: b, pattern: more[0] ? Number(more[0]) : null } };
  if (view === "sur") return { view: "drive", at: point(a), to: point(b) };
  if (view === "gezi") return { view: "explore", trail: a || null };
  // Uygulama simgesine basılı tutunca: "Eve git", "İşe git".
  if (view === "git") return { view: "plan", from: null, to: null };
  if (view === "yol") return { view: "plan", from: point(a), to: point(b), ...(more[0] ? { shared: more[0] } : {}) };
  // Telefonda uygulama doğrudan "nereye?" diye açılır.
  if (!hash && layout() !== "wide") return { view: "plan", from: null, to: null };
  return { view: "home" };
}

export function href(route: Route): string {
  switch (route.view) {
    case "line":
      return `#/hat/${encodeURIComponent(route.id)}${route.pattern != null ? `/${route.pattern}` : ""}`;
    case "stop":
      return `#/durak/${route.id}`;
    case "place":
      return `#/yer/${encodeURIComponent(route.id)}`;
    case "reach":
      return `#/erisim/${[route.at, ...(route.friends ?? [])].map(text).join("/")}${route.meet && !route.friends?.length ? "/bulus" : ""}`;
    case "board":
      return `#/ekran/${route.id}`;
    case "game":
      return "#/oyun";
    case "drive":
      if (route.duty) return `#/sur/hat/${encodeURIComponent(route.duty.line)}${route.duty.pattern != null ? `/${route.duty.pattern}` : ""}`;
      return route.at || route.to ? `#/sur/${text(route.at)}${route.to ? `/${text(route.to)}` : ""}` : "#/sur";
    case "explore":
      return route.trail ? `#/gezi/${encodeURIComponent(route.trail)}` : "#/gezi";
    case "plan":
      return `#/yol/${text(route.from)}/${text(route.to)}${route.shared ? `/${encodeURIComponent(route.shared)}` : ""}`;
    default:
      return "#/";
  }
}

export function go(route: Route, replace = false) {
  if (replace) {
    history.replaceState(null, "", href(route));
    dispatchEvent(new HashChangeEvent("hashchange"));
  } else location.hash = href(route);
}

// Doğrudan bağlantıyla gelen birini "Geri" ile siteden çıkarma.
let moves = 0;
addEventListener("hashchange", (e) => {
  if (e.isTrusted) moves++;
});
export function goBack() {
  if (moves > 0) history.back();
  else go({ view: "home" });
}

let cached = { hash: "\0", route: { view: "home" } as Route };
const snapshot = () => {
  if (cached.hash !== location.hash) cached = { hash: location.hash, route: parse(location.hash) };
  return cached.route;
};
const subscribe = (f: () => void) => {
  addEventListener("hashchange", f);
  return () => removeEventListener("hashchange", f);
};
export const currentRoute = snapshot;
export const useRoute = () => useSyncExternalStore(subscribe, snapshot);
