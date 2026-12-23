/** Konumun çevresi: Ev ve İş kaç dakika, yakındaki duraklardan ilk hangi araca yetişilir. */
import { useEffect, useState } from "react";
import { loadNearby, loadTimes } from "../api";
import { clock } from "../clock";
import type { Nearby } from "../engine/nearby";
import { doorTimes } from "../engine/when";
import { distance, minutes, useClock } from "../format";
import { t } from "../i18n";
import { me, useMe } from "../me";
import { modes, useModes } from "../modes";
import { href } from "../route";
import { type SavedPlace, settings } from "../settings";
import type { LatLon } from "../types";
import { Badge, Icon } from "./ui";

const metres = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111_000, (a.lon - b.lon) * 84_000);

/** Şimdi çıkılırsa kaç dakika sonra varılacağı; konum bilinmiyorsa ya da zaten oradaysa null. */
export function useMinutesTo(place: SavedPlace | null): number | null {
  const { at } = useMe();
  useClock();
  const [took, setTook] = useState<{ key: string; n: number | null }>({ key: "", n: null });
  const slot = Math.floor(clock.now() / 300);
  const key = at && place && metres(at, place) > 250 ? `${at.lat.toFixed(3)},${at.lon.toFixed(3)}/${place.lat},${place.lon}/${slot}/${clock.service}` : "";
  useEffect(() => {
    if (!key || !at || !place) return;
    const abort = new AbortController();
    const { prefer, stepfree } = settings.get();
    loadTimes(at, place, clock.service, modes.get(), prefer, stepfree, abort.signal).then(
      (plan) => {
        const now = clock.now();
        const homes = plan.journeys.map((j) => doorTimes(plan, j)).filter(([out]) => out >= now - 30).map(([, home]) => home);
        const n = homes.length ? minutes(Math.min(...homes) - now) : null;
        setTook({ key, n: n !== null && n <= 240 ? n : null });
      },
      () => {},
    );
    return () => abort.abort();
  }, [key]);
  // Yeni süre hesaplanırken eskisi durur; başka yere geçildiyse durmaz.
  return key && took.key.split("/")[1] === key.split("/")[1] ? took.n : null;
}

/** Panel yukarı çekilince: yetişilebilecek ilk araçlar. */
export function NearLines() {
  const { at, state } = useMe();
  useClock();
  useModes();
  const [list, setList] = useState<Nearby[] | null>(null);
  const now = clock.now();
  const minute = Math.floor(now / 60);
  const on = modes.get();
  useEffect(() => {
    if (!at) return;
    const abort = new AbortController();
    loadNearby(at, clock.service, clock.now(), abort.signal).then(setList, () => {});
    return () => abort.abort();
  }, [at?.lat, at?.lon, minute, clock.service]);
  if (!at)
    return (
      <button type="button" className="row near-ask" disabled={state === "asking"} onClick={() => void me.ask()}>
        <span className="area-mark">
          <Icon name="locate" />
        </span>
        <span className="row-main">
          {state === "asking" ? t("Konumun alınıyor…") : t("Yakınımdan ne geçiyor?")}
          <small>{state === "denied" ? t("Konum alınamadı. Tarayıcının konum iznini kontrol et.") : state === "outside" ? t("Konumun İstanbul dışında görünüyor.") : t("Yürüyüp yetişebileceğin ilk araçlar")}</small>
        </span>
      </button>
    );
  const shown = list?.filter((n) => on.size > 0 && n.times[0] >= now).slice(0, 6) ?? [];
  if (!shown.length) return null;
  return (
    <section className="near">
      <h2>{t("Yakınında, yetişirsin")}</h2>
      <ul className="rows">
        {shown.map((n) => (
          <li key={`${n.line}${n.headsign}`}>
            <a className="row" href={href({ view: "stop", id: n.stop.id })}>
              <Badge id={n.line} />
              <span className="row-main">
                {n.headsign}
                <small>
                  {n.stop.name}, {distance(n.walk)}
                </small>
              </span>
              <span className="row-side near-when">
                <b>{t("{n} dk", { n: Math.max(1, Math.round((n.times[0] - now) / 60)) })}</b>
                {n.times[1] && <small>{t("sonra {n}", { n: Math.round((n.times[1] - now) / 60) })}</small>}
              </span>
            </a>
          </li>
        ))}
      </ul>
      <p className="hint">{t("Saatler tarifeden, canlı değil.")}</p>
    </section>
  );
}
