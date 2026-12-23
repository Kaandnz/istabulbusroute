import { Fragment, useEffect, useId, useMemo, useState } from "react";
import type { Index } from "../api";
import { clock } from "../clock";
import {
  atStop,
  distance,
  hhmm,
  kindName,
  minutes,
  placeKind,
  placeTitle,
  SERVICE_NAMES,
  searchAreas,
  type SearchNames,
  searchStopGroups,
  span,
  useClock,
  wait,
} from "../format";
import { groupOfLine, labelOf, lineOf } from "../lines";
import { useModes } from "../modes";
import { href } from "../route";
import type { Journey, LatLon, Plan, PlanOption, PlanStop, StopInfo } from "../types";
import { Badge, Icon, ModeToggles, Notice, Segmented, StopMark, tone } from "./ui";

export type End = "from" | "to";
const PAGE = 25;

/** Seçilen noktayı insanın tanıyacağı bir adla anlatır. */
function describe(at: LatLon | null, index: Index): string {
  if (!at) return "";
  const place = index.places.find(
    (p) => Math.abs(p.lat - at.lat) < 2e-5 && Math.abs(p.lon - at.lon) < 2e-5,
  );
  if (place) return placeTitle(place);
  let best = Infinity;
  let name = "";
  for (const s of index.stops) {
    const d = Math.hypot((s.lat - at.lat) * 111000, (s.lon - at.lon) * 84000);
    if (d < best) [best, name] = [d, s.name];
  }
  return best < 120 ? name : `${name} yakını`;
}

export function PlanPanel(props: {
  index: Index;
  names: SearchNames;
  from: LatLon | null;
  to: LatLon | null;
  plan: Plan | null;
  failed: boolean;
  picking: End | null;
  onPicking: (end: End | null) => void;
  onChange: (from: LatLon | null, to: LatLon | null) => void;
  onSelect: (option: number) => void;
}) {
  const { from, to, plan } = props;
  return (
    <>
      <div className="plan-head">
        <div className="fields">
          <PlaceField {...props} end="from" label="Nereden" at={from} onPick={(p) => props.onChange(p, to)} />
          <PlaceField {...props} end="to" label="Nereye" at={to} onPick={(p) => props.onChange(from, p)} />
          <button
            type="button"
            className="swap"
            aria-label="Kalkış ve varışı değiştir"
            disabled={!from && !to}
            onClick={() => props.onChange(to, from)}
          >
            <Icon name="swap" />
          </button>
        </div>
        <ModeToggles compact />
      </div>
      {from && to ? (
        plan ? (
          <Results
            key={`${from.lat}${from.lon}${to.lat}${to.lon}`}
            plan={plan}
            stops={props.index.stopById}
            onSelect={props.onSelect}
          />
        ) : props.failed ? (
          <Notice>Yolculuk aranamadı. Bağlantını kontrol edip noktayı yeniden seç.</Notice>
        ) : (
          <p className="hint pad">Yolculuklar aranıyor…</p>
        )
      ) : (
        <p className="hint pad">
          Mahalleni, ilçeni veya durağını yaz; istersen haritaya dokun. İki noktayı da seçince
          yolculuklar saatleriyle burada çıkar.
        </p>
      )}
    </>
  );
}

interface Suggestion extends LatLon {
  key: string;
  name: string;
  detail: string;
  /** Yer ise null, durak ise türü. */
  kind: StopInfo["kind"] | null;
}

function PlaceField(props: {
  index: Index;
  names: SearchNames;
  end: End;
  label: string;
  at: LatLon | null;
  picking: End | null;
  onPicking: (end: End | null) => void;
  onPick: (at: LatLon | null) => void;
}) {
  const id = useId();
  const { index, names } = props;
  const chosen = useMemo(() => describe(props.at, index), [props.at, index]);
  const [text, setText] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const options = useMemo<Suggestion[]>(() => {
    if (text == null) return [];
    const areas = searchAreas(index.places, names, text, 5);
    const stops = searchStopGroups(index.stops, names, text, areas.length ? 5 : 8);
    return [
      ...areas.map((p) => ({ key: p.id, name: p.name, detail: placeKind(p), kind: null, lat: p.lat, lon: p.lon })),
      ...stops.map((s) => ({
        key: `${s.name}${s.lat}`,
        name: s.name,
        detail: `${kindName(s.kind)}, ${s.lineCount} hat`,
        kind: s.kind,
        lat: s.lat,
        lon: s.lon,
      })),
    ];
  }, [text, index, names]);
  useEffect(() => setText(null), [props.at]);

  const pick = (i: number) => {
    const p = options[i];
    if (!p) return;
    setText(null);
    props.onPick({ lat: p.lat, lon: p.lon });
  };
  const open = text != null && text.trim().length > 1;
  return (
    <div className="field" data-end={props.end} data-picking={props.picking === props.end || undefined}>
      <span className="field-mark">{props.end === "from" ? "A" : "B"}</span>
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Mahalle, ilçe veya durak"
        value={text ?? chosen}
        onFocus={(e) => {
          props.onPicking(props.end);
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onBlur={() => setTimeout(() => setText(null), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, options.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter") pick(active);
          else if (e.key === "Escape") setText(null);
          else return;
          e.preventDefault();
        }}
      />
      {props.at && text == null && (
        <button type="button" className="clear" aria-label={`${props.label} alanını temizle`} onClick={() => props.onPick(null)}>
          <Icon name="close" />
        </button>
      )}
      {open && (
        <ul className="suggestions" role="listbox" id={`${id}-list`}>
          {options.map((p, i) => (
            <li
              key={p.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
            >
              {p.kind ? (
                <StopMark kind={p.kind} />
              ) : (
                <span className="area-mark">
                  <Icon name="pin" />
                </span>
              )}
              <span>{p.name}</span>
              <small>{p.detail}</small>
            </li>
          ))}
          {!options.length && <li className="none">Bu adda mahalle veya durak yok</li>}
        </ul>
      )}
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

function Results(props: { plan: Plan; stops: Map<number, StopInfo>; onSelect: (option: number) => void }) {
  const { plan, stops, onSelect } = props;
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

  const shown = useMemo(() => {
    const list = plan.journeys.filter(
      (j) =>
        (!directOnly || isDirect(j)) &&
        (!line || plan.options[j.option].legs.some((leg) => badgeKey(leg.line) === line)),
    );
    if (wholeDay) return list;
    return list
      .map((j) => ({ j, w: wait(leave(j), now) }))
      .filter((x) => x.w < Infinity)
      .sort((a, b) => a.w - b.w)
      .map((x) => x.j);
  }, [plan, line, directOnly, wholeDay, minute]);

  // Seçili sefer listeden düşünce (saat ilerledi, süzgeç değişti) sıradaki yolculuğa geç.
  const current = shown.find((j) => keyOf(j) === picked) ?? shown[0];
  const option = current?.option ?? -1;
  useEffect(() => onSelect(option), [option]);

  const today = SERVICE_NAMES[service].toLocaleLowerCase("tr");
  if (!plan.journeys.length)
    return (
      <Notice>
        {plan.otherDays
          ? `Bu yolda ${today} sefer yok ama başka günlerde var. Günü aşağıdan değiştirebilirsin.`
          : allModes
            ? "Bu iki nokta arasında en çok bir aktarmayla gidilemiyor. İstasyona veya ana caddeye daha yakın bir nokta seçmeyi deneyebilirsin."
            : "Seçtiğin araçlarla, en çok bir aktarmayla gidilemiyor. Yukarıdan kapalı araçları açmayı dene."}
      </Notice>
    );

  const nextIn = shown.length ? wait(leave(shown[0]), now) : 0;
  return (
    <>
      <div className="plan-filters">
        {kinds.direct > 0 && kinds.change > 0 && (
          <Segmented
            label="Aktarma"
            value={directOnly ? 1 : 0}
            onChange={(v) => {
              setDirectOnly(v === 1);
              setLine(null);
            }}
            options={[
              { value: 0, label: "Hepsi" },
              { value: 1, label: "Aktarmasız" },
            ]}
          />
        )}
        <div className="chips" role="group" aria-label="Hatta göre süz">
          {lines.map(([key, { id, n }]) => (
            <button
              key={key}
              type="button"
              aria-label={`${labelOf(lineOf(id))}, günde ${n} yolculuk`}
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
          {wholeDay ? "Bütün gün" : `${hhmm(now)} sonrası`}
          {!kinds.direct && ", tek aktarmayla (aktarmasız yok)"}
        </h2>
        {!shown.length && <Notice>Bugün bu saatten sonra sefer kalmadı.</Notice>}
        {!wholeDay && nextIn >= 2 * 3600 && (
          <p className="hint">Sıradaki sefere {Math.floor(nextIn / 3600)} saatten fazla var.</p>
        )}
        <ul className="rows trips">
          {shown.slice(0, limit).map((j) => (
            <JourneyRow
              key={keyOf(j)}
              journey={j}
              option={plan.options[j.option]}
              stops={stops}
              open={j === current}
              onOpen={() => setPicked(keyOf(j))}
            />
          ))}
        </ul>
        {shown.length > limit && (
          <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>
            Daha sonraki saatler <Icon name="plus" />
          </button>
        )}
        <button
          type="button"
          className="more"
          onClick={() => {
            setWholeDay(!wholeDay);
            setLimit(wholeDay ? PAGE : Infinity);
          }}
        >
          {wholeDay ? "Şu andan sonrasını göster" : "Bütün günü göster"}
        </button>
      </div>
    </>
  );
}

function JourneyRow(props: {
  journey: Journey;
  option: PlanOption;
  stops: Map<number, StopInfo>;
  open: boolean;
  onOpen: () => void;
}) {
  const { journey: j, open } = props;
  const { legs, walks } = props.option;
  const last = legs.length - 1;
  const at = (stop: PlanStop, suffix: "to" | "at") => {
    const [name, rest] = atStop(stop.name, props.stops.get(stop.id)?.kind ?? "bus", suffix);
    return (
      <>
        <b>{name}</b>
        {rest}
      </>
    );
  };
  const loose = legs.some((leg) => leg.loose);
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
        <span className="row-side">{span(leave(j), arrive(j))} dk</span>
        <span className="trip-lines">
          {legs.map((leg, i) => (
            <Fragment key={leg.pattern}>
              {i > 0 && <Icon name="next" />}
              <Badge id={leg.line} />
            </Fragment>
          ))}
          <small>
            {legs[0].board.name}, {minutes(walks[0].seconds)} dk yürüme
          </small>
        </span>
      </button>
      {open && (
        <ol className="legs">
          <li data-leg="walk">
            <span>
              {at(legs[0].board, "to")} yürü
            </span>
            <small>{distance(walks[0].distance)}</small>
          </li>
          {legs.map((leg, i) => {
            const off = j.times[i * 2 + 1];
            const next = legs[i + 1];
            return (
              <Fragment key={leg.pattern}>
                <li data-leg="ride" className="themed" style={tone(leg.line)}>
                  <span>
                    <time>{hhmm(j.times[i * 2])}</time>{" "}
                    <a href={href({ view: "line", id: leg.line, pattern: leg.pattern })}>{labelOf(lineOf(leg.line))}</a>{" "}
                    ile {leg.headsign} yönüne, {leg.stopCount}{" "}
                    {{ rail: "istasyon", ferry: "iskele" }[groupOfLine(leg.line) as string] ?? "durak"}
                  </span>
                  <small>{span(j.times[i * 2], off)} dk</small>
                </li>
                {next && (
                  <li data-leg="walk">
                    <span>
                      <time>{hhmm(off)}</time> {at(leg.alight, "at")} in
                      {next.board.id !== leg.alight.id && (
                        <>
                          , {props.stops.get(next.board.id)?.kind === "rail" ? (
                            <>
                              <b>{labelOf(lineOf(next.line))}</b> peronuna
                            </>
                          ) : next.board.name === leg.alight.name ? (
                            "aynı adlı öbür durağa"
                          ) : (
                            at(next.board, "to")
                          )}{" "}
                          yürü ({distance(walks[i + 1].distance)})
                        </>
                      )}
                    </span>
                    <small>{span(off, j.times[i * 2 + 2])} dk aktarma</small>
                  </li>
                )}
              </Fragment>
            );
          })}
          <li data-leg="walk">
            <span>
              <time>{hhmm(arrive(j))}</time> {at(legs[last].alight, "at")} in, yürü
            </span>
            <small>{distance(walks[last + 1].distance)}</small>
          </li>
        </ol>
      )}
    </li>
  );
}
