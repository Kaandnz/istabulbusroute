/** Kullanıcının konumu. Yalnızca bir düğmeye basınca sorulur; saklanmaz, yolculuk aranırken kendi sunucumuza gider. */
import { useSyncExternalStore } from "react";
import { currentRoute, go } from "./route";
import type { LatLon } from "./types";

interface Me {
  state: "idle" | "asking" | "here" | "denied" | "outside";
  at: LatLon | null;
}
const FRESH = 120_000;

let current: Me = { state: "idle", at: null };
let since = 0;
const listeners = new Set<() => void>();
const set = (next: Me) => {
  current = next;
  since = Date.now();
  listeners.forEach((f) => f());
};

export const same = (a: LatLon | null, b: LatLon | null) =>
  !!a && !!b && Math.abs(a.lat - b.lat) < 2e-5 && Math.abs(a.lon - b.lon) < 2e-5;

const known = () => (current.at && Date.now() - since < FRESH ? current.at : null);

export const me = {
  get: () => current,
  ask(): Promise<LatLon | null> {
    const here = known();
    if (here) return Promise.resolve(here);
    return new Promise((resolve) => {
      const fail = (state: "denied" | "outside") => {
        set({ state, at: null });
        resolve(null);
      };
      if (!navigator.geolocation) return fail("denied");
      set({ state: "asking", at: null });
      navigator.geolocation.getCurrentPosition(
        ({ coords: { latitude: lat, longitude: lon } }) => {
          if (!(lat > 40.7 && lat < 41.7 && lon > 27.9 && lon < 30)) return fail("outside");
          set({ state: "here", at: { lat, lon } });
          resolve({ lat, lon });
        },
        () => fail("denied"),
        { timeout: 10_000, maximumAge: 60_000 },
      );
    });
  },
};

// İzin daha önce verildiyse sormadan öğrenilir: hat sayfası en yakın durakla açılır.
navigator.permissions?.query({ name: "geolocation" }).then(
  (permission) => {
    if (permission.state === "granted") me.ask();
  },
  () => {},
);

export const useMe = () =>
  useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, me.get);

/** "Buraya git": yola konumundan çıkılır. Konum alınamazsa nereden çıkıldığı sorulur. */
export async function headTo(to: LatLon) {
  const here = known();
  go({ view: "plan", from: here, to });
  if (here) return;
  const found = await me.ask();
  const now = currentRoute();
  // Beklerken başka yere bakmış veya başlangıcı elle yazmış olabilir.
  if (found && now.view === "plan" && !now.from && same(now.to, to)) go({ view: "plan", from: found, to: now.to }, true);
}
