/** Kendi gezinin günü: her yere kaçta varılır, aralarda neyle gidilir, sığmayan ve kapalı olan ne. */
import { useEffect, useMemo, useState } from "react";
import { CHECKED, HOURS } from "../alive/hours";
import { placeIdOf } from "../alive/places";
import { sightOf, spotOf, stroll } from "../alive/sights";
import { loadTimes } from "../api";
import { clock, DAY_SECONDS } from "../clock";
import { hours, Miniature } from "../components/Explore";
import { Badge, Icon, Segmented } from "../components/ui";
import { type Hop, timetable, type Visit } from "../engine/tour";
import { doorTimes } from "../engine/when";
import { atTime, hhmm, minutes } from "../format";
import { locale, t, useLang } from "../i18n";
import { modes } from "../modes";
import { go, href } from "../route";
import { settings } from "../settings";
import { share } from "../share";
import type { LatLon, Service } from "../types";
import { picks } from "./picks";

/** Müzelerin çoğu bu saatte son ziyaretçiyi alır; gün burada biter. */
const EVENING = 18 * 3600;
const MORNING = 10 * 3600;

type Stop = LatLon & { id: string; name: string; minutes: number };
const stopOf = (id: string): Stop => {
  const { lat, lon, name } = spotOf(id);
  return { id, name, lat, lon, minutes: sightOf(id)!.minutes };
};

const today = () => {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const serviceOf = (weekday: number): Service => (weekday === 6 ? 6 : weekday === 0 ? 7 : 0);

export function Day({ ids }: { ids: string[] }) {
  useLang();
  const now = clock.real();
  // Öğleden sonra başlanan gezi yarına bakar.
  const [ahead, setAhead] = useState(now > 15 * 3600 ? 1 : 0);
  const date = useMemo(() => new Date(today().getTime() + ahead * DAY_SECONDS * 1000), [ahead]);
  const weekday = date.getUTCDay();
  const start = ahead === 0 && now > MORNING ? Math.ceil(now / 900) * 900 : MORNING;
  const [plan, setPlan] = useState<{ visits: Visit<Stop>[]; hops: Hop[]; complete: boolean } | null>(null);
  const [sent, setSent] = useState(false);
  const key = `${ids.join()}|${ahead}|${start}`;

  useEffect(() => {
    let gone = false;
    setPlan(null);
    const service = serviceOf(weekday);
    const { prefer, stepfree } = settings.get();
    const hop = async (a: Stop, b: Stop, at: number): Promise<Hop | null> => {
      const walk = stroll(a.id, b.id);
      if (walk !== null) return { lines: null, leave: at, arrive: at + walk * 60 };
      const found = await loadTimes(a, b, service, modes.get(), prefer, stepfree);
      const next = found.journeys
        .map((j) => ({ lines: found.options[j.option].legs.map((l) => l.line), door: doorTimes(found, j) }))
        .filter((x) => x.door[0] >= at)
        .sort((x, y) => x.door[1] - y.door[1])[0];
      return next ? { lines: next.lines, leave: next.door[0], arrive: next.door[1] } : null;
    };
    timetable(ids.map(stopOf), start, hop).then((made) => !gone && setPlan(made), () => !gone && setPlan({ visits: [], hops: [], complete: false }));
    return () => void (gone = true);
  }, [key]);

  const shut = (id: string) => HOURS[id]?.closed.includes(weekday) ?? false;
  const dayName = date.toLocaleDateString(locale(), { weekday: "long", timeZone: "UTC" });
  const closed = ids.filter(shut);
  const late = plan?.visits.filter((v) => v.out > EVENING) ?? [];
  const drop = (id: string) => {
    const left = ids.filter((x) => x !== id);
    picks.set(left);
    go({ view: "explore", trail: left.length ? `kendi:${left.join("+")}` : null }, true);
  };
  const checked = new Date(CHECKED).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });

  return (
    <div className="day">
      <Segmented
        label={t("Gün")}
        value={ahead}
        onChange={setAhead}
        options={[0, 1, 2].map((n) => ({ value: n, label: n === 0 ? t("Bugün") : n === 1 ? t("Yarın") : new Date(today().getTime() + n * DAY_SECONDS * 1000).toLocaleDateString(locale(), { weekday: "long", timeZone: "UTC" }) }))}
      />
      {closed.length > 0 && (
        <p className="day-warn" role="alert">
          <Icon name="alert" />
          <span>{t("{places} {day} günü kapalı. Başka gün seç ya da listeden çıkar.", { places: closed.map((id) => t(spotOf(id).name)).join(", "), day: dayName })}</span>
        </p>
      )}
      {plan && late.length > 0 && (
        <p className="day-warn" role="alert">
          <Icon name="clock" />
          <span>
            {late.length === plan.visits.length
              ? t("Bu saatte başlayınca güne sığmıyor. Yarını dene.")
              : t("Güne sığmıyor: {list} bitiyor.", { list: late.map((v) => `${t(v.place.name)} ${atTime(v.out)}`).join(", ") })}
            {late.length < plan.visits.length && (
              <button type="button" onClick={() => drop(late[late.length - 1].place.id)}>
                {t("Çıkar: {place}", { place: t(late[late.length - 1].place.name) })}
              </button>
            )}
          </span>
        </p>
      )}
      {!plan ? (
        <p className="hint pad" role="status">
          {t("Gün hesaplanıyor…")}
        </p>
      ) : (
        <ol className="day-list">
          {plan.visits.map((v, i) => {
            const hop = plan.hops[i];
            const next = plan.visits[i + 1];
            return (
              <li key={v.place.id} data-shut={shut(v.place.id) || undefined} data-late={v.out > EVENING || undefined}>
                <div className="day-stop">
                  <time>{hhmm(v.in)}</time>
                  <Miniature id={v.place.id} />
                  <a href={href({ view: "place", id: placeIdOf(spotOf(v.place.id)) })}>
                    <b>{t(v.place.name)}</b>
                    <small>
                      {hours(v.place.minutes)}
                      {shut(v.place.id) && <em>{t("{day} kapalı", { day: dayName })}</em>}
                    </small>
                  </a>
                  <button type="button" aria-label={t("{name} listeden çıkar", { name: t(v.place.name) })} onClick={() => drop(v.place.id)}>
                    <Icon name="close" />
                  </button>
                </div>
                {v.meal > 0 && (
                  <p className="day-hop">
                    <span>{t("{time} yemek molası, {n} dk", { time: hhmm(v.out), n: v.meal / 60 })}</span>
                  </p>
                )}
                {next && hop && (
                  <a className="day-hop" href={href({ view: "plan", from: v.place, to: next.place })}>
                    {hop.lines ? hop.lines.map((id, k) => <Badge key={k} id={id} />) : <span>{t("yürü")}</span>}
                    <span>{t("{n} dk", { n: minutes(hop.arrive - v.out - v.meal) })}</span>
                  </a>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {plan && !plan.complete && <p className="day-warn">{t("Buradan sonrasına toplu taşımayla gidilemedi. Sırayı ya da günü değiştir.")}</p>}
      {plan && plan.complete && !late.length && !closed.length && plan.visits.length > 0 && <p className="day-ok">{t("Güne sığıyor: {time} biter.", { time: hhmm(plan.visits[plan.visits.length - 1].out) })}</p>}
      <button type="button" className="primary wide" onClick={async () => setSent((await share(t("Gezimiz: {places}", { places: ids.map((id) => t(spotOf(id).name)).join(", ") }), location.href)) === "copied")}>
        <Icon name="share" />
        {sent ? t("Bağlantı kopyalandı") : t("Geziyi paylaş")}
      </button>
      <details className="day-sources">
        <summary>{t("Kapalı günler nereden?")}</summary>
        <p>{t("Yerlerin resmî sayfalarından, {date} tarihinde bakıldı. Listede olmayan yerin kapalı günü resmî sayfasında bulunamadı. Bayramlarda ve özel günlerde değişebilir.", { date: checked })}</p>
        <ul>
          {ids.map((id) => (
            <li key={id}>
              {t(spotOf(id).name)}:{" "}
              {HOURS[id] ? (
                <a href={HOURS[id].from} target="_blank" rel="noreferrer">
                  {HOURS[id].closed.length ? t("{day} kapalı", { day: new Date(Date.UTC(2026, 1, 1 + HOURS[id].closed[0])).toLocaleDateString(locale(), { weekday: "long", timeZone: "UTC" }) }) : t("her gün açık")}
                </a>
              ) : (
                t("bilgi bulunamadı")
              )}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
