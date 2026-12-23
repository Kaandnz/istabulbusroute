/** Kaçta çıksam, kaçta dönsem? Yolculuk kartının altındaki küçük grafik. */
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { loadTimes } from "../api";
import { clock, DAY_SECONDS } from "../clock";
import { bestSlot, lastCall, type LastCall, slotsOf } from "../engine/when";
import { atTime, hhmm, minutes } from "../format";
import { t, tx } from "../i18n";
import { crowdAt, CROWDED, useLive } from "../live";
import { modes, useModes } from "../modes";
import { settings } from "../settings";
import type { Journey, LatLon, Plan, Service } from "../types";

/** Bütün çubukların ortak boyu ve üstüne eklenen en çok fark. */
const [BASE, EXTRA] = [16, 46];

export function When({ plan, from, to, now, current, onPick }: { plan: Plan; from: LatLon; to: LatLon; now: number; current: Journey | undefined; onPick: (j: Journey) => void }) {
  const live = useLive();
  const tick = Math.floor(now / 300);
  const slots = useMemo(
    () => slotsOf(plan, now, (j) => plan.options[j.option].legs.reduce<number | null>((top, leg, i) => {
      const c = crowdAt(live, leg.line, j.times[i * 2] % DAY_SECONDS);
      return c === null ? top : Math.max(top ?? 0, c);
    }, null)),
    [plan, tick, live.crowding],
  );
  const back = useLastCall(from, to, now);
  if (slots.length < 4) return back ? <Return call={back} /> : null;
  const best = bestSlot(slots, CROWDED);
  const took = slots.map((s) => minutes(s.home - s.out));
  const least = Math.min(...took);
  // Fark on dakikadan azsa abartılmaz.
  const range = Math.max(10, Math.max(...took) - least);
  const chosen = slots.find((s) => s.journey === current);
  const span = 18;
  const first = Math.floor(now / 600) * 600;
  const packed = slots.some((s) => (s.crowd ?? 0) >= CROWDED);
  return (
    <section className="when">
      <header>
        <h3>{t("Kaçta çıksam?")}</h3>
        <p>{tx(took[best] > least ? "En rahatı {time}, {n} dk" : "En kısası {time}, {n} dk", { time: <b>{hhmm(slots[best].out)}</b>, n: String(took[best]) })}</p>
      </header>
      <div className="when-bars" style={{ "--n": span } as CSSProperties}>
        {slots.map((s, i) => (
          <button
            key={s.at}
            type="button"
            data-best={i === best || undefined}
            data-packed={(s.crowd ?? 0) >= CROWDED || undefined}
            aria-pressed={current === s.journey}
            style={{ gridColumn: Math.round((s.at - first) / 600) + 1 }}
            aria-label={t("{time} çıkış, {n} dakika", { time: hhmm(s.out), n: took[i] }) + ((s.crowd ?? 0) >= CROWDED ? `, ${t("kalabalık saat")}` : "")}
            onClick={() => onPick(s.journey)}
          >
            {(i === best || current === s.journey) && <span>{took[i]}</span>}
            <i style={{ height: BASE + ((took[i] - least) / range) * EXTRA }} />
          </button>
        ))}
        {[0, 6, 12].map((k) => (
          <time key={k} style={{ gridColumn: `${k + 1} / span 6` }}>
            {hhmm(first + k * 600)}
          </time>
        ))}
      </div>
      <p className="when-key">
        {t("Yüksek çubuk daha uzun sürer")}
        {packed && <em>{t("kalabalık saat")}</em>}
      </p>
      {chosen && (
        <p className="when-chosen" role="status">
          {tx("{out} çık, {home} var, {n} dk", { out: <b>{atTime(chosen.out)}</b>, home: <b>{atTime(chosen.home)}</b>, n: String(minutes(chosen.home - chosen.out)) })} <small>{t("tarifeye göre")}</small>
        </p>
      )}
      {back && <Return call={back} />}
    </section>
  );
}

const Return = ({ call }: { call: LastCall }) => (
  <p className="when-back">
    {tx("Dönüşte en geç {last} çık", { last: <b>{atTime(call.last)}</b> })}
    {call.next !== null && <small>{t("sonraki rahat yol {time}", { time: atTime(call.next) })}</small>}
  </p>
);

const nextDay = (s: Service): Service => {
  const day = new Date(Date.now() + DAY_SECONDS * 1000).getDay();
  return s === clock.today() ? (day === 6 ? 6 : day === 0 ? 7 : 0) : s;
};

/** Ters yöndeki yolculuk kart göründükten sonra, sessizce hesaplanır. Ertesi sabah başka günün tarifesiyse o da sorulur. */
function useLastCall(from: LatLon, to: LatLon, now: number): LastCall | null {
  const [call, setCall] = useState<LastCall | null>(null);
  useModes();
  const { service } = clock;
  const { prefer, stepfree } = settings.get();
  const hour = Math.floor(now / 3600);
  useEffect(() => {
    setCall(null);
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const load = (day: Service) => loadTimes(to, from, day, modes.get(), prefer, stepfree, abort.signal);
        const found = lastCall(await load(service), clock.now());
        const tomorrow = nextDay(service);
        if (found && found.next !== null && found.next >= DAY_SECONDS && tomorrow !== service) {
          const morning = await load(tomorrow);
          const first = Math.min(...morning.journeys.map((j) => j.times[0] - morning.options[j.option].walks[0].seconds).filter((x) => x > 4 * 3600));
          if (Number.isFinite(first)) found.next = first + DAY_SECONDS;
        }
        setCall(found);
      } catch {
        // Dönüş bilgisi olmadan da kart tamdır.
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [from.lat, from.lon, to.lat, to.lon, service, prefer, stepfree, hour]);
  return call;
}
