import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import type { Index } from "../api";
import { clock, DAY_SECONDS } from "../clock";
import { type Card, type Fare, fareOf } from "../fare";
import { atStop, atTime, distance, hhmm, minutes, money, type SearchNames, serviceName, span, useClock, wait } from "../format";
import { lower, t, tx, useLang } from "../i18n";
import { useLayout } from "../layout";
import { groupOfLine, labelOf, lineOf } from "../lines";
import { crowdAt, CROWDED, useLive } from "../live";
import { headTo, me, useMe } from "../me";
import { useModes } from "../modes";
import { href } from "../route";
import { type Prefer, type SavedPlace, settings, useSettings } from "../settings";
import type { Journey, LatLon, Plan, PlanOption, PlanStop, StopInfo } from "../types";
import { SightShelf } from "./Explore";
import { describe, type End, type FieldProps, PlaceField, popular, Trouble } from "./PlaceField";
import { Drawer } from "./Sheet";
import { NearLines, useMinutesTo } from "./Near";
import { Badge, Icon, ModeToggles, Notice, Segmented, tone } from "./ui";
import { When } from "./When";

const PAGE = 8;

interface Filters {
  arriveBy: number | null;
  directOnly: boolean;
  line: string | null;
}
const NONE: Filters = { arriveBy: null, directOnly: false, line: null };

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
  /** Telefonda iki uç da seçiliyken alanlar tek satıra toplanır; dokununca açılır. */
  editing: boolean;
  /** Seçili yolculuğun adımları görünsün mü. */
  steps: boolean;
  onEditing: (on: boolean) => void;
  onBack: () => void;
  onSteps: (on: boolean) => void;
  onPicking: (end: End | null) => void;
  onChange: (from: LatLon | null, to: LatLon | null) => void;
  onSelect: (option: number) => void;
  onWatch: (option: PlanOption, journey: Journey, fare: string) => void;
  onGo: (option: PlanOption, journey: Journey) => void;
}) {
  useLang();
  const { index, names, from, to, plan } = props;
  const phone = useLayout() !== "wide";
  const { state } = useMe();
  const [filters, setFilters] = useState(NONE);
  const [tuning, setTuning] = useState(false);
  const ends = from && to ? `${from.lat}${from.lon}${to.lat}${to.lon}` : "";
  useEffect(() => setFilters((f) => ({ ...NONE, arriveBy: f.arriveBy })), [ends]);

  const field = (end: End): FieldProps => ({
    index,
    names,
    letter: end === "from" ? "A" : "B",
    label: end === "from" ? t("Nereden") : t("Nereye"),
    placeholder: end === "from" ? t("Nereden çıkıyorsun?") : t("Nereye gidiyorsun?"),
    at: end === "from" ? from : to,
    picking: props.picking === end,
    mine: end === "from",
    near: end === "from" ? to : from,
    nudge: end === "from" && !from && !!to && !props.picking && (state === "denied" || state === "outside"),
    onPicking: () => props.onPicking(end),
    onPick: (p) => (end === "from" ? props.onChange(p, to) : props.onChange(from, p)),
  });
  const options = <Options filters={filters} onChange={setFilters} plan={plan} />;

  const back = (
    <button type="button" className="back" aria-label={t("Geri")} onClick={props.onBack}>
      <Icon name="back" />
    </button>
  );
  const fields = (
    <div className="fields">
      <PlaceField {...field("from")} />
      <PlaceField {...field("to")} />
      <button type="button" className="swap" aria-label={t("Kalkış ve varışı değiştir")} disabled={!from && !to} onClick={() => props.onChange(to, from)}>
        <Icon name="swap" />
      </button>
    </div>
  );
  return (
    <>
      {phone && !from && !to && !props.picking ? (
        <div className="plan-head" data-peek>
          <PlaceField {...field("to")} hero onPick={(p) => p && headTo(p)} />
          <QuickPlaces index={index} />
        </div>
      ) : phone && from && to && !props.editing ? (
        <div className="plan-head trip-head">
          {back}
          <button type="button" className="trip-ends" aria-label={t("Kalkış ve varışı değiştir")} onClick={() => props.onEditing(true)}>
            <span>{describe(from, index)}</span>
            <Icon name="next" />
            <b>{describe(to, index)}</b>
          </button>
          <button type="button" className="round" aria-label={t("Seçenekler")} data-on={changed(filters) || undefined} onClick={() => setTuning(true)}>
            <Icon name="tune" />
          </button>
          {tuning && (
            <Drawer title={t("Seçenekler")} onClose={() => setTuning(false)}>
              {options}
            </Drawer>
          )}
        </div>
      ) : (
        <div className="plan-head ends-head" data-peek>
          {phone && back}
          {fields}
          {!from && to && state === "asking" && <p className="field-trouble calm">{t("Konumun alınıyor…")}</p>}
          {!from && <Trouble>{t("Nereden çıktığını yaz.")}</Trouble>}
          {!phone && (
            <details className="options">
              <summary>
                <Icon name="tune" />
                <span>{summaryOf(filters)}</span>
              </summary>
              {options}
            </details>
          )}
        </div>
      )}
      {from && to && (!phone || !props.editing) ? (
        plan ? (
          <Results
            key={ends}
            plan={plan}
            from={from}
            to={to}
            stops={index.stopById}
            filters={filters}
            watching={props.watching}
            steps={props.steps}
            onSteps={props.onSteps}
            onSelect={props.onSelect}
            onWatch={props.onWatch}
            onGo={props.onGo}
          />
        ) : props.failed ? (
          <Notice>{t("Yolculuk aranamadı. Bağlantını kontrol edip noktayı yeniden seç.")}</Notice>
        ) : (
          <Waiting />
        )
      ) : (
        (!phone || (!from && !to)) && (
          <div className="scroll">
            <NearLines />
            <ul className="rows idle-rows">
              <li>
                <a className="row" href={href({ view: "reach", at: me.get().at })}>
                  <span className="area-mark">
                    <Icon name="radius" />
                  </span>
                  <span className="row-main">
                    {t("1 saatte nerelere gidebilirim?")}
                    <small>{t("Bir nokta seç, varabildiğin yerler renklensin")}</small>
                  </span>
                  <Icon name="next" />
                </a>
              </li>
            </ul>
            <SightShelf />
          </div>
        )
      )}
    </>
  );
}

/** Yolculuklar gelene kadar kartın gölgesi durur, liste zıplamaz. */
const Waiting = () => (
  <div className="waiting" role="status" aria-label={t("Yolculuklar aranıyor…")}>
    <i />
    <i />
    <i />
  </div>
);

/** Tek dokunuşla yola çıkılan yerler: kayıtlılar, son gidilenler, yoksa herkesin gittiği yerler. */
function QuickPlaces({ index }: { index: Index }) {
  const { home, work, recent } = useSettings();
  const chips: { name: string; icon?: "house" | "work" | "clock"; at: SavedPlace; took?: number | null }[] = [];
  const [toHome, toWork] = [useMinutesTo(home), useMinutesTo(work)];
  useClock();
  if (home) chips.push({ name: t("Ev"), icon: "house", at: home, took: toHome });
  if (work) chips.push({ name: t("İş"), icon: "work", at: work, took: toWork });
  // Hafta içi sabah iş, günün geri kalanında ev öndedir.
  if (clock.now() < 12 * 3600 && clock.service === 0) chips.reverse();
  for (const p of recent.slice(0, 3)) chips.push({ name: p.name, icon: "clock", at: p });
  for (const p of popular(index)) if (chips.length < 5 && !chips.some((c) => c.at.name.startsWith(p.name))) chips.push({ name: p.name, at: p });
  return (
    <div className="quick" role="group" aria-label={t("Hızlı seç")}>
      {chips.map((c) => (
        <button key={c.name} type="button" onClick={() => headTo({ lat: c.at.lat, lon: c.at.lon })}>
          {c.icon && <Icon name={c.icon} />}
          {c.name}
          {c.took != null && <small>{t("{n} dk", { n: c.took })}</small>}
        </button>
      ))}
    </div>
  );
}

const PREFER: Record<Prefer, string> = { fast: "En hızlı", walk: "Az yürüme", few: "Az aktarma" };
const CARDS: Record<Card, string> = { full: "Tam", student: "Öğrenci", social: "Sosyal" };

const changed = (f: Filters) => f.arriveBy != null || f.directOnly || f.line != null || settings.get().prefer !== "fast" || settings.get().stepfree;
const summaryOf = (f: Filters) => {
  const { prefer, stepfree } = settings.get();
  return [
    f.arriveBy == null ? t("Şimdi çık") : t("{time} varış", { time: hhmm(f.arriveBy) }),
    t(PREFER[prefer]),
    f.directOnly && t("aktarmasız"),
    f.line && labelOf(lineOf(f.line.slice(f.line.indexOf("/") + 1))),
    stepfree && t("asansörlü"),
  ]
    .filter(Boolean)
    .join(", ");
};

function Options({ filters, onChange, plan }: { filters: Filters; onChange: (f: Filters) => void; plan: Plan | null }) {
  const { prefer, stepfree, card } = useSettings();
  const { arriveBy, directOnly, line } = filters;
  const direct = plan?.journeys.filter((j) => plan.options[j.option].legs.length === 1).length ?? 0;
  const lines = useMemo(() => {
    const count = new Map<string, { id: string; n: number }>();
    for (const j of plan?.journeys ?? []) {
      const { legs } = plan!.options[j.option];
      if (directOnly && legs.length > 1) continue;
      for (const leg of legs) {
        const seen = count.get(badgeKey(leg.line));
        if (seen) seen.n++;
        else count.set(badgeKey(leg.line), { id: leg.line, n: 1 });
      }
    }
    return [...count].sort((a, b) => b[1].n - a[1].n);
  }, [plan, directOnly]);
  return (
    <div className="options-body">
      <h3>{t("Ne zaman")}</h3>
      <div className="option-row">
        <Segmented
          label={t("Zaman")}
          value={arriveBy == null ? 0 : 1}
          onChange={(v) => onChange({ ...filters, arriveBy: v ? 9 * 3600 : null })}
          options={[
            { value: 0, label: t("Şimdi çık") },
            { value: 1, label: t("Varış saati") },
          ]}
        />
        {arriveBy != null && (
          <input
            type="time"
            aria-label={t("Varış saati")}
            value={hhmm(arriveBy)}
            onChange={(e) => {
              const [h, m] = e.target.value.split(":").map(Number);
              if (!Number.isNaN(h + m)) onChange({ ...filters, arriveBy: h * 3600 + m * 60 });
            }}
          />
        )}
      </div>
      <h3>{t("Nasıl")}</h3>
      <Segmented<Prefer>
        label={t("Tercih")}
        value={prefer}
        onChange={(v) => settings.set({ prefer: v })}
        options={(Object.keys(PREFER) as Prefer[]).map((v) => ({ value: v, label: t(PREFER[v]) }))}
      />
      {direct > 0 && direct < plan!.journeys.length && (
        <Segmented
          label={t("Aktarma")}
          value={directOnly ? 1 : 0}
          onChange={(v) => onChange({ ...filters, directOnly: v === 1, line: null })}
          options={[
            { value: 0, label: t("Hepsi") },
            { value: 1, label: t("Aktarmasız") },
          ]}
        />
      )}
      {lines.length > 1 && <h3>{t("Yalnız şu hatla")}</h3>}
      {lines.length > 1 && (
        <div className="chips" role="group" aria-label={t("Hatta göre süz")}>
          {lines.map(([key, { id, n }]) => (
            <button
              key={key}
              type="button"
              aria-label={t("{line}, günde {n} yolculuk", { line: labelOf(lineOf(id)), n })}
              aria-pressed={line === key}
              onClick={() => onChange({ ...filters, line: line === key ? null : key })}
            >
              <Badge id={id} dim={line !== null && line !== key} />
            </button>
          ))}
        </div>
      )}
      <h3>{t("Kartın")}</h3>
      <Segmented<Card>
        label={t("Kart")}
        value={card}
        onChange={(v) => settings.set({ card: v })}
        options={(Object.keys(CARDS) as Card[]).map((v) => ({ value: v, label: t(CARDS[v]) }))}
      />
      <label className="check">
        <input type="checkbox" checked={stepfree} onChange={(e) => settings.set({ stepfree: e.target.checked })} />
        {t("Merdivensiz git (yalnız asansörlü istasyonlar)")}
      </label>
      <h3>{t("Araçlar")}</h3>
      <ModeToggles />
    </div>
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
const day = (time: number) => ((time % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;

/** Kapıdan çıkış ve varılacak yere giriş: yürümeler dahil. */
const doorOf = (plan: Plan, j: Journey): [number, number] => {
  const { walks } = plan.options[j.option];
  return [leave(j) - walks[0].seconds, arrive(j) + walks[walks.length - 1].seconds];
};

function Results(props: {
  plan: Plan;
  from: LatLon;
  to: LatLon;
  stops: Map<number, StopInfo>;
  filters: Filters;
  watching: boolean;
  steps: boolean;
  onSteps: (on: boolean) => void;
  onSelect: (option: number) => void;
  onWatch: (option: PlanOption, journey: Journey, fare: string) => void;
  onGo: (option: PlanOption, journey: Journey) => void;
}) {
  const { plan, stops, onSelect } = props;
  const { arriveBy, directOnly, line } = props.filters;
  const { service } = useClock();
  const allModes = useModes().size === 5;
  const now = clock.now();
  const minute = Math.floor(now / 60);
  const [limit, setLimit] = useState(PAGE);
  const [wholeDay, setWholeDay] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);

  const upcoming = useMemo(() => {
    const list = plan.journeys.filter((j) => {
      const { legs } = plan.options[j.option];
      return (!directOnly || legs.length === 1) && (!line || legs.some((leg) => badgeKey(leg.line) === line));
    });
    const door = (j: Journey) => doorOf(plan, j);
    if (arriveBy != null)
      // En geç çıkılabilen yolculuk en üstte. Üç saatten erken varanlar ilgisiz.
      return list
        .filter((j) => door(j)[1] <= arriveBy && door(j)[1] > arriveBy - 3 * 3600)
        .sort((a, b) => door(b)[0] - door(a)[0]);
    if (wholeDay) return list;
    // Durağa yürüyüp yetişilebilenler; önce varan üstte.
    return list
      .map((j) => {
        const [out, home] = door(j);
        const w = wait(leave(j), now) - (leave(j) - out);
        return { j, w, end: w + home - out };
      })
      .filter((x) => x.w >= 0 && x.w < Infinity)
      .sort((a, b) => a.end - b.end || b.w - a.w)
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
          ? t("Bu yolda {day} sefer yok ama başka günlerde var. Günü saatin yanından değiştirebilirsin.", {
              day: lower(serviceName(service)),
            })
          : allModes
            ? t(
                "Bu iki nokta arasında en çok iki aktarmayla gidilemiyor. İstasyona veya ana caddeye daha yakın bir nokta seçmeyi deneyebilirsin.",
              )
            : t("Seçtiğin araçlarla gidilemiyor. Seçeneklerden kapalı araçları açmayı dene.")}
      </Notice>
    );

  // Grafikten seçilen geç saatli yolculuk listenin altında kalmasın.
  const visible = shown.slice(0, limit);
  if (current && !visible.includes(current)) visible.unshift(current);
  const nextIn = upcoming.length && arriveBy == null ? wait(leave(upcoming[0]), now) : 0;
  return (
    <div className="scroll">
      {(arriveBy != null || wholeDay) && (
        <h2>{arriveBy != null ? t("{time} varış için, en geç çıkandan", { time: hhmm(arriveBy) }) : t("Bütün gün")}</h2>
      )}
      {!shown.length && (
        <Notice>
          {arriveBy != null ? t("Bu saate yetişen yolculuk yok.") : t("Bugün bu saatten sonra sefer kalmadı.")}
        </Notice>
      )}
      {!wholeDay && nextIn >= 2 * 3600 && (
        <p className="hint">{t("Sıradaki sefere {n} saatten fazla var.", { n: Math.floor(nextIn / 3600) })}</p>
      )}
      <ul className="trips">
        {visible.map((j) => (
          <JourneyCard
            key={keyOf(j)}
            journey={j}
            option={plan.options[j.option]}
            door={doorOf(plan, j)}
            now={arriveBy == null && !wholeDay ? now : null}
            stops={stops}
            open={j === current}
            steps={props.steps}
            watching={props.watching && j === current}
            onSteps={props.onSteps}
            onOpen={() => setPicked(keyOf(j))}
            onGo={() => props.onGo(plan.options[j.option], j)}
            when={arriveBy == null && !wholeDay && !line && !directOnly ? <When plan={plan} from={props.from} to={props.to} now={now} current={current} onPick={(x) => setPicked(keyOf(x))} /> : null}
            onWatch={(fare) => {
              setPicked(keyOf(j));
              props.onWatch(plan.options[j.option], j, fare);
            }}
          />
        ))}
      </ul>
      {shown.length > limit && (
        <button type="button" className="more" onClick={() => setLimit(limit + PAGE * 3)}>
          {arriveBy != null ? t("Daha erken çıkışlar") : t("Daha sonraki saatler")} <Icon name="plus" />
        </button>
      )}
      {arriveBy == null && (
        <button
          type="button"
          className="more quiet"
          onClick={() => {
            setWholeDay(!wholeDay);
            setLimit(wholeDay ? PAGE : Infinity);
          }}
        >
          {wholeDay ? t("Şu andan sonrasını göster") : t("Bütün günü göster")}
        </button>
      )}
    </div>
  );
}

const fareText = (fare: Fare) =>
  fare.upTo ? t("en çok {price}", { price: money(fare.total) }) : fare.partial ? `${money(fare.total)}+` : money(fare.total);

/** Seçili yolculuk büyük kart, ötekiler iki satır. Süre ve saatler kapıdan kapıyadır. */
function JourneyCard(props: {
  journey: Journey;
  option: PlanOption;
  door: [number, number];
  /** "3 dk içinde çık" yalnızca şimdi çıkılacaksa yazar. */
  now: number | null;
  stops: Map<number, StopInfo>;
  open: boolean;
  steps: boolean;
  watching: boolean;
  onOpen: () => void;
  onSteps: (on: boolean) => void;
  onWatch: (fare: string) => void;
  onGo: () => void;
  /** Kaçta çıksam grafiği. */
  when: ReactNode;
}) {
  const { journey: j, open, now } = props;
  const [out, home] = props.door;
  const { legs, walks } = props.option;
  const phone = useLayout() !== "wide";
  const live = useLive();
  const { card } = useSettings();
  const fare = live.fares && fareOf(live.fares, props.option, j, card);
  const packed = legs.some((leg, i) => (crowdAt(live, leg.line, j.times[i * 2]) ?? 0) >= CROWDED);
  const loose = legs.some((leg) => leg.loose);
  const walk = walks.reduce((sum, w) => sum + w.seconds, 0);
  const left = now == null ? Infinity : wait(leave(j), now) - (leave(j) - out);
  const lines = (
    <span className="trip-lines">
      {legs.map((leg, i) => (
        <Fragment key={leg.pattern}>
          {i > 0 && <Icon name="next" />}
          <Badge id={leg.line} />
        </Fragment>
      ))}
    </span>
  );
  if (!open)
    return (
      <li>
        <button type="button" className="trip" onClick={props.onOpen}>
          <b className="trip-took">{t("{n} dk", { n: span(out, home) })}</b>
          <span className="trip-span">
            {loose && "~"}
            <time>{hhmm(day(out))}</time> – <time>{hhmm(day(home))}</time>
          </span>
          {fare && <span className="trip-fare">{fareText(fare)}</span>}
          {lines}
        </button>
      </li>
    );
  return (
    <li className="best" data-open>
      <div className="best-top">
        <p className="best-took">
          <b>{span(out, home)}</b> {t("dk")}
        </p>
        <p className="best-when">
          <span>
            {t("{time} oradasın", { time: `${loose ? "~" : ""}${atTime(day(home))}` })}
          </span>
          <b data-soon={left < 180 || undefined}>
            {left < 60 ? t("Hemen çık") : left < 180 ? t("{n} dk içinde çık", { n: Math.floor(left / 60) }) : t("{time} çık", { time: atTime(day(out)) })}
          </b>
        </p>
      </div>
      {lines}
      <p className="best-facts">
        <span>{t("{n} dk yürüme", { n: minutes(walk) })}</span>
        <span>{legs.length > 1 ? t("{n} aktarma", { n: legs.length - 1 }) : t("aktarmasız")}</span>
        {fare && <span>{fareText(fare)}</span>}
        {packed && <span className="packed">{t("kalabalık saat")}</span>}
      </p>
      <div className="best-buttons">
        {phone && (
          <button type="button" className="primary" aria-expanded={props.steps} onClick={() => props.onSteps(!props.steps)}>
            {props.steps ? t("Adımları gizle") : t("Adımları göster")}
          </button>
        )}
        <button type="button" className="watch" disabled={props.watching} onClick={() => props.onWatch(fare ? fareText(fare) : "")}>
          <Icon name="play" />
          {t("Haritada izle")}
        </button>
      </div>
      {props.steps && <Steps journey={j} option={props.option} out={out} home={home} stops={props.stops} />}
      {props.steps && now != null && left < 45 * 60 && (
        <button type="button" className="go-now" onClick={props.onGo}>
          <Icon name="locate" />
          <span>
            {t("Yola çıktım")}
            <small>{t("Konumunu izler, inmeden bir durak önce haber verir")}</small>
          </span>
        </button>
      )}
      {props.when}
    </li>
  );
}

function Steps({ journey: j, option, out, home, stops }: { journey: Journey; option: PlanOption; out: number; home: number; stops: Map<number, StopInfo> }) {
  const { legs, walks } = option;
  const last = legs.length - 1;
  const live = useLive();
  const info = (stop: PlanStop) => stops.get(stop.id);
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
    return faults ? <em className="warn">{t("{n} asansör arızalı veya bakımda", { n: faults })}</em> : null;
  };
  const crowd = legs.map((leg, i) => crowdAt(live, leg.line, j.times[i * 2]) ?? 0);
  return (
    <ol className="legs">
      <li data-leg="walk">
        <span>
          <time>{hhmm(day(out))}</time>{" "}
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
      <li data-leg="end">
        <span>
          <time>{hhmm(day(home))}</time> {t("Vardın")}
        </span>
      </li>
    </ol>
  );
}
