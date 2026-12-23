import { Fragment, useEffect, useMemo, useState } from "react";
import type { Index } from "../api";
import { clock, DAY_SECONDS } from "../clock";
import { type Card, type Fare, fareOf } from "../fare";
import { atStop, distance, hhmm, minutes, money, type SearchNames, serviceName, span, useClock, wait } from "../format";
import { lower, t, tx, useLang } from "../i18n";
import { groupOfLine, labelOf, lineOf } from "../lines";
import { crowdAt, CROWDED, useLive } from "../live";
import { useModes } from "../modes";
import { href } from "../route";
import { type Prefer, settings, useSettings } from "../settings";
import type { Journey, LatLon, Plan, PlanOption, PlanStop, StopInfo } from "../types";
import { type End, PlaceField } from "./PlaceField";
import { Badge, Icon, ModeToggles, Notice, Segmented, tone } from "./ui";

const PAGE = 25;

export function PlanPanel(props: {
  index: Index;
  names: SearchNames;
  from: LatLon | null;
  to: LatLon | null;
  plan: Plan | null;
  failed: boolean;
  picking: End | null;
  /** Haritada şu an izlenen yolculuk var mı. */
  watching: boolean;
  onPicking: (end: End | null) => void;
  onChange: (from: LatLon | null, to: LatLon | null) => void;
  onSelect: (option: number) => void;
  onWatch: (option: PlanOption, journey: Journey) => void;
}) {
  useLang();
  const { from, to, plan } = props;
  const [arriveBy, setArriveBy] = useState<number | null>(null);
  const field = (end: End) => ({
    index: props.index,
    names: props.names,
    letter: end === "from" ? "A" : "B",
    label: end === "from" ? t("Nereden") : t("Nereye"),
    at: end === "from" ? from : to,
    picking: props.picking === end,
    onPicking: () => props.onPicking(end),
    onPick: (p: LatLon | null) => (end === "from" ? props.onChange(p, to) : props.onChange(from, p)),
  });
  return (
    <>
      <div className="plan-head">
        <div className="fields">
          <PlaceField {...field("from")} />
          <PlaceField {...field("to")} />
          <button
            type="button"
            className="swap"
            aria-label={t("Kalkış ve varışı değiştir")}
            disabled={!from && !to}
            onClick={() => props.onChange(to, from)}
          >
            <Icon name="swap" />
          </button>
        </div>
        <Options arriveBy={arriveBy} onArriveBy={setArriveBy} />
      </div>
      {from && to ? (
        plan ? (
          <Results
            key={`${from.lat}${from.lon}${to.lat}${to.lon}`}
            plan={plan}
            stops={props.index.stopById}
            arriveBy={arriveBy}
            watching={props.watching}
            onSelect={props.onSelect}
            onWatch={props.onWatch}
          />
        ) : props.failed ? (
          <Notice>{t("Yolculuk aranamadı. Bağlantını kontrol edip noktayı yeniden seç.")}</Notice>
        ) : (
          <p className="hint pad">{t("Yolculuklar aranıyor…")}</p>
        )
      ) : (
        <p className="hint pad">
          {t(
            "Mahalleni, ilçeni veya durağını yaz; istersen haritaya dokun. İki noktayı da seçince yolculuklar saatleriyle burada çıkar.",
          )}
        </p>
      )}
    </>
  );
}

const PREFER: Record<Prefer, string> = { fast: "En hızlı", walk: "Az yürüme", few: "Az aktarma" };
const CARDS: Record<Card, string> = { full: "Tam", student: "Öğrenci", social: "Sosyal" };

function Options(props: { arriveBy: number | null; onArriveBy: (at: number | null) => void }) {
  const { prefer, stepfree, card } = useSettings();
  const allModes = useModes().size === 5;
  const summary = [
    props.arriveBy == null ? t("Şimdi çık") : t("{time} varış", { time: hhmm(props.arriveBy) }),
    t(PREFER[prefer]),
    stepfree && t("asansörlü"),
    !allModes && t("seçili araçlar"),
  ].filter(Boolean);
  return (
    <details className="options">
      <summary>
        <Icon name="tune" />
        <span>{summary.join(", ")}</span>
      </summary>
      <div className="options-body">
        <div className="option-row">
          <Segmented
            label={t("Zaman")}
            value={props.arriveBy == null ? 0 : 1}
            onChange={(v) => props.onArriveBy(v ? 9 * 3600 : null)}
            options={[
              { value: 0, label: t("Şimdi çık") },
              { value: 1, label: t("Varış saati") },
            ]}
          />
          {props.arriveBy != null && (
            <input
              type="time"
              aria-label={t("Varış saati")}
              value={hhmm(props.arriveBy)}
              onChange={(e) => {
                const [h, m] = e.target.value.split(":").map(Number);
                if (!Number.isNaN(h + m)) props.onArriveBy(h * 3600 + m * 60);
              }}
            />
          )}
        </div>
        <Segmented<Prefer>
          label={t("Tercih")}
          value={prefer}
          onChange={(v) => settings.set({ prefer: v })}
          options={(Object.keys(PREFER) as Prefer[]).map((v) => ({ value: v, label: t(PREFER[v]) }))}
        />
        <Segmented<Card>
          label={t("Kart")}
          value={card}
          onChange={(v) => settings.set({ card: v })}
          options={(Object.keys(CARDS) as Card[]).map((v) => ({ value: v, label: t(CARDS[v]) }))}
        />
        <label className="check">
          <input type="checkbox" checked={stepfree} onChange={(e) => settings.set({ stepfree: e.target.checked })} />
          {t("Yalnızca asansörü doğrulanmış metro istasyonları")}
        </label>
        <ModeToggles compact />
      </div>
    </details>
  );
}

const leave = (j: Journey) => j.times[0];
const arrive = (j: Journey) => j.times[j.times.length - 1];
/** D31'in üç ayrı güzergâhı veya beş vapur hattı süzgeçte tek rozettir. */
const badgeKey = (lineId: string) => {
  const line = lineOf(lineId);
  return `${line.mode}/${labelOf(line)}`;
};
const keyOf = (j: Journey) => `${j.option}-${j.times[0]}`;

function Results(props: {
  plan: Plan;
  stops: Map<number, StopInfo>;
  arriveBy: number | null;
  watching: boolean;
  onSelect: (option: number) => void;
  onWatch: (option: PlanOption, journey: Journey) => void;
}) {
  const { plan, stops, arriveBy, onSelect } = props;
  const { service } = useClock();
  const allModes = useModes().size === 5;
  const now = clock.now();
  const minute = Math.floor(now / 60);
  const [line, setLine] = useState<string | null>(null);
  const [directOnly, setDirectOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [wholeDay, setWholeDay] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const isDirect = (j: Journey) => plan.options[j.option].legs.length === 1;
  const kinds = useMemo(() => {
    const direct = plan.journeys.filter(isDirect).length;
    return { direct, change: plan.journeys.length - direct };
  }, [plan]);

  const lines = useMemo(() => {
    const count = new Map<string, { id: string; n: number }>();
    for (const j of plan.journeys) {
      if (directOnly && !isDirect(j)) continue;
      for (const leg of plan.options[j.option].legs) {
        const seen = count.get(badgeKey(leg.line));
        if (seen) seen.n++;
        else count.set(badgeKey(leg.line), { id: leg.line, n: 1 });
      }
    }
    return [...count].sort((a, b) => b[1].n - a[1].n);
  }, [plan, directOnly]);

  /** Kapıdan çıkış ve varılacak yere giriş: yürümeler dahil. */
  const door = (j: Journey) => {
    const { walks } = plan.options[j.option];
    return [leave(j) - walks[0].seconds, arrive(j) + walks[walks.length - 1].seconds];
  };

  const upcoming = useMemo(() => {
    const list = plan.journeys.filter(
      (j) =>
        (!directOnly || isDirect(j)) &&
        (!line || plan.options[j.option].legs.some((leg) => badgeKey(leg.line) === line)),
    );
    if (arriveBy != null)
      // En geç çıkılabilen yolculuk en üstte. Üç saatten erken varanlar ilgisiz.
      return list
        .filter((j) => door(j)[1] <= arriveBy && door(j)[1] > arriveBy - 3 * 3600)
        .sort((a, b) => door(b)[0] - door(a)[0]);
    if (wholeDay) return list;
    return list
      .map((j) => ({ j, w: wait(leave(j), now) }))
      .filter((x) => x.w < Infinity)
      .sort((a, b) => a.w - b.w)
      .map((x) => x.j);
  }, [plan, line, directOnly, wholeDay, arriveBy, arriveBy == null ? minute : 0]);

  // Seçili sefer listeden düşünce (saat ilerledi, süzgeç değişti) sıradaki yolculuğa geç.
  // İzlenen yolculuk, aracı kalkınca "geçmiş" sayılıp listeden düşmesin.
  const pinned = props.watching ? plan.journeys.find((j) => keyOf(j) === picked) : undefined;
  const shown = pinned && !upcoming.includes(pinned) ? [pinned, ...upcoming] : upcoming;
  const current = shown.find((j) => keyOf(j) === picked) ?? shown[0];
  const option = current?.option ?? -1;
  useEffect(() => onSelect(option), [option]);

  if (!plan.journeys.length)
    return (
      <Notice>
        {plan.otherDays
          ? t("Bu yolda {day} sefer yok ama başka günlerde var. Günü aşağıdan değiştirebilirsin.", {
              day: lower(serviceName(service)),
            })
          : allModes
            ? t(
                "Bu iki nokta arasında en çok iki aktarmayla gidilemiyor. İstasyona veya ana caddeye daha yakın bir nokta seçmeyi deneyebilirsin.",
              )
            : t("Seçtiğin araçlarla gidilemiyor. Seçeneklerden kapalı araçları açmayı dene.")}
      </Notice>
    );

  const nextIn = upcoming.length && arriveBy == null ? wait(leave(upcoming[0]), now) : 0;
  return (
    <>
      <div className="plan-filters">
        {kinds.direct > 0 && kinds.change > 0 && (
          <Segmented
            label={t("Aktarma")}
            value={directOnly ? 1 : 0}
            onChange={(v) => {
              setDirectOnly(v === 1);
              setLine(null);
            }}
            options={[
              { value: 0, label: t("Hepsi") },
              { value: 1, label: t("Aktarmasız") },
            ]}
          />
        )}
        <div className="chips" role="group" aria-label={t("Hatta göre süz")}>
          {lines.map(([key, { id, n }]) => (
            <button
              key={key}
              type="button"
              aria-label={t("{line}, günde {n} yolculuk", { line: labelOf(lineOf(id)), n })}
              aria-pressed={line === key}
              onClick={() => {
                setLine(line === key ? null : key);
                setLimit(PAGE);
              }}
            >
              <Badge id={id} dim={line !== null && line !== key} />
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        <h2>
          {arriveBy != null
            ? t("{time} varış için, en geç çıkandan", { time: hhmm(arriveBy) })
            : wholeDay
              ? t("Bütün gün")
              : t("{time} sonrası", { time: hhmm(now) })}
          {!kinds.direct && `, ${t("aktarmalı (aktarmasız yok)")}`}
        </h2>
        {!shown.length && (
          <Notice>
            {arriveBy != null
              ? t("Bu saate yetişen yolculuk yok.")
              : t("Bugün bu saatten sonra sefer kalmadı.")}
          </Notice>
        )}
        {!wholeDay && nextIn >= 2 * 3600 && (
          <p className="hint">{t("Sıradaki sefere {n} saatten fazla var.", { n: Math.floor(nextIn / 3600) })}</p>
        )}
        <ul className="rows trips">
          {shown.slice(0, limit).map((j) => (
            <JourneyRow
              key={keyOf(j)}
              journey={j}
              option={plan.options[j.option]}
              stops={stops}
              open={j === current}
              watching={props.watching && j === current}
              onOpen={() => setPicked(keyOf(j))}
              onWatch={() => {
                setPicked(keyOf(j));
                props.onWatch(plan.options[j.option], j);
              }}
            />
          ))}
        </ul>
        {shown.length > limit && (
          <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>
            {arriveBy != null ? t("Daha erken çıkışlar") : t("Daha sonraki saatler")} <Icon name="plus" />
          </button>
        )}
        {arriveBy == null && (
          <button
            type="button"
            className="more"
            onClick={() => {
              setWholeDay(!wholeDay);
              setLimit(wholeDay ? PAGE : Infinity);
            }}
          >
            {wholeDay ? t("Şu andan sonrasını göster") : t("Bütün günü göster")}
          </button>
        )}
      </div>
    </>
  );
}

const fareText = (fare: Fare) =>
  fare.upTo ? t("en çok {price}", { price: money(fare.total) }) : fare.partial ? `${money(fare.total)}+` : money(fare.total);

function JourneyRow(props: {
  journey: Journey;
  option: PlanOption;
  stops: Map<number, StopInfo>;
  open: boolean;
  watching: boolean;
  onOpen: () => void;
  onWatch: () => void;
}) {
  const { journey: j, open } = props;
  const { legs, walks } = props.option;
  const last = legs.length - 1;
  const live = useLive();
  const { card } = useSettings();
  const fare = live.fares && fareOf(live.fares, props.option, j, card);
  const info = (stop: PlanStop) => props.stops.get(stop.id);
  const at = (stop: PlanStop, suffix: "to" | "at") => {
    const [name, rest] = atStop(stop.name, info(stop)?.kind ?? "bus", suffix);
    return (
      <>
        <b>{name}</b>
        {rest}
      </>
    );
  };
  /** Asansörle ilgili bilinmesi gereken bir şey varsa. */
  const lift = (stop: PlanStop) => {
    const faults = live.lifts[stop.id];
    if (faults) return <em className="warn">{t("{n} asansör arızalı veya bakımda", { n: faults })}</em>;
    return null;
  };
  const loose = legs.some((leg) => leg.loose);
  const crowd = legs.map((leg, i) => crowdAt(live, leg.line, j.times[i * 2]) ?? 0);
  const packed = crowd.some((c) => c >= CROWDED);
  const out = leave(j) - walks[0].seconds;
  return (
    <li data-open={open || undefined}>
      <button type="button" className="trip" onClick={props.onOpen} aria-expanded={open}>
        <span className="span-times">
          <time>
            {legs[0].loose && "~"}
            {hhmm(leave(j))}
          </time>
          <i />
          <time>
            {loose && "~"}
            {hhmm(arrive(j))}
          </time>
        </span>
        <span className="row-side">
          {t("{n} dk", { n: span(leave(j), arrive(j)) })}
          {fare && <b>{fareText(fare)}</b>}
        </span>
        <span className="trip-lines">
          {legs.map((leg, i) => (
            <Fragment key={leg.pattern}>
              {i > 0 && <Icon name="next" />}
              <Badge id={leg.line} />
            </Fragment>
          ))}
          <small>
            {legs[0].board.name}, {t("{n} dk yürüme", { n: minutes(walks[0].seconds) })}
          </small>
          {packed && (
            <span className="packed" title={t("Bu saatte kalabalık")}>
              <Icon name="people" />
              <span className="sr">{t("Bu saatte kalabalık")}</span>
            </span>
          )}
        </span>
      </button>
      {open && (
        <>
          <ol className="legs">
            <li data-leg="walk">
              <span>
                <time>{hhmm(((out % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS)}</time>{" "}
                {tx("Çık, {stop} yürü", { stop: at(legs[0].board, "to") })} {lift(legs[0].board)}
              </span>
              <small>{distance(walks[0].distance)}</small>
            </li>
            {legs.map((leg, i) => {
              const off = j.times[i * 2 + 1];
              const next = legs[i + 1];
              const group = groupOfLine(leg.line);
              const stopWord = group === "rail" ? "{n} istasyon" : group === "ferry" ? "{n} iskele" : "{n} durak";
              return (
                <Fragment key={leg.pattern}>
                  <li data-leg="ride" className="themed" style={tone(leg.line)}>
                    <span>
                      <time>{hhmm(j.times[i * 2])}</time>{" "}
                      {tx("{line} ile {place} yönüne", {
                        line: (
                          <a href={href({ view: "line", id: leg.line, pattern: leg.pattern })}>
                            {labelOf(lineOf(leg.line))}
                          </a>
                        ),
                        place: leg.headsign,
                      })}
                      , {t(stopWord, { n: leg.stopCount })}
                      {crowd[i] >= CROWDED && <em>{t("Bu saatte kalabalık")}</em>}
                    </span>
                    <small>{t("{n} dk", { n: span(j.times[i * 2], off) })}</small>
                  </li>
                  {next && (
                    <li data-leg="walk">
                      <span>
                        <time>{hhmm(off)}</time>{" "}
                        {next.board.id === leg.alight.id
                          ? tx("{stop} in", { stop: at(leg.alight, "at") })
                          : tx("{stop} in, {next} yürü ({distance})", {
                              stop: at(leg.alight, "at"),
                              next:
                                info(next.board)?.kind === "rail"
                                  ? tx("{line} peronuna", { line: <b>{labelOf(lineOf(next.line))}</b> })
                                  : next.board.name === leg.alight.name
                                    ? t("aynı adlı öbür durağa")
                                    : at(next.board, "to"),
                              distance: distance(walks[i + 1].distance),
                            })}{" "}
                        {lift(leg.alight) ?? lift(next.board)}
                      </span>
                      <small>{t("{n} dk aktarma", { n: span(off, j.times[i * 2 + 2]) })}</small>
                    </li>
                  )}
                </Fragment>
              );
            })}
            <li data-leg="walk">
              <span>
                <time>{hhmm(arrive(j))}</time> {tx("{stop} in, yürü", { stop: at(legs[last].alight, "at") })}{" "}
                {lift(legs[last].alight)}
              </span>
              <small>{distance(walks[last + 1].distance)}</small>
            </li>
          </ol>
          <button type="button" className="watch" onClick={props.onWatch} aria-pressed={props.watching}>
            <Icon name={props.watching ? "pause" : "play"} />
            {props.watching ? t("İzlemeyi bitir") : t("Yolculuğu haritada izle")}
          </button>
        </>
      )}
    </li>
  );
}
