import { Fragment, useEffect, useId, useMemo, useState } from "react";
import type { Index } from "../api";
import { clock } from "../clock";
import {
  distance,
  hhmm,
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
import { href } from "../route";
import { isMetrobus, type Journey, type LatLon, type Plan, type PlanOption } from "../types";
import { Badge, Icon, Notice, Segmented } from "./ui";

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
      </div>
      {from && to ? (
        plan ? (
          <Results key={`${from.lat}${from.lon}${to.lat}${to.lon}`} plan={plan} onSelect={props.onSelect} />
        ) : props.failed ? (
          <Notice>Otobüsler aranamadı. Bağlantını kontrol edip noktayı yeniden seç.</Notice>
        ) : (
          <p className="hint pad">Otobüsler aranıyor…</p>
        )
      ) : (
        <p className="hint pad">
          Mahalleni, ilçeni veya durağını yaz; istersen haritaya dokun. İki noktayı da seçince
          otobüsler saatleriyle burada çıkar.
        </p>
      )}
    </>
  );
}

interface Suggestion extends LatLon {
  key: string;
  name: string;
  detail: string;
  area: boolean;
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
      ...areas.map((p) => ({ key: p.id, name: p.name, detail: placeKind(p), area: true, lat: p.lat, lon: p.lon })),
      ...stops.map((s) => ({
        key: `${s.name}${s.lat}`,
        name: s.name,
        detail: `durak, ${s.lineCount} hat`,
        area: false,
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
              {p.area ? (
                <span className="area-mark">
                  <Icon name="pin" />
                </span>
              ) : (
                <span className="stop-mark" />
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
const keyOf = (j: Journey) => `${j.option}-${j.times[0]}`;

function Results({ plan, onSelect }: { plan: Plan; onSelect: (option: number) => void }) {
  const { service } = useClock();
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
    const count = new Map<string, number>();
    for (const j of plan.journeys) {
      if (directOnly && !isDirect(j)) continue;
      for (const leg of plan.options[j.option].legs) count.set(leg.line, (count.get(leg.line) ?? 0) + 1);
    }
    return [...count].sort((a, b) => b[1] - a[1]);
  }, [plan, directOnly]);

  const shown = useMemo(() => {
    const list = plan.journeys.filter(
      (j) =>
        (!directOnly || isDirect(j)) &&
        (!line || plan.options[j.option].legs.some((leg) => leg.line === line)),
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
          ? `Bu yolda ${today} otobüs yok ama başka günlerde var. Günü aşağıdan değiştirebilirsin.`
          : "Bu iki nokta arasında en çok bir aktarmayla giden otobüs yok. Ana caddeye daha yakın bir nokta seçmeyi deneyebilirsin."}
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
          {lines.map(([code, n]) => (
            <button
              key={code}
              type="button"
              title={`Günde ${n} yolculuk`}
              aria-pressed={line === code}
              onClick={() => {
                setLine(line === code ? null : code);
                setLimit(PAGE);
              }}
            >
              <Badge code={code} dim={line !== null && line !== code} />
            </button>
          ))}
        </div>
      </div>
      <div className="scroll">
        <h2>
          {wholeDay ? "Bütün gün" : `${hhmm(now)} sonrası`}
          {!kinds.direct && ", tek aktarmayla (aktarmasız otobüs yok)"}
        </h2>
        {!shown.length && <Notice>Bugün bu saatten sonra otobüs kalmadı.</Notice>}
        {!wholeDay && nextIn >= 2 * 3600 && (
          <p className="hint">Sıradaki otobüse {Math.floor(nextIn / 3600)} saatten fazla var.</p>
        )}
        <ul className="rows trips">
          {shown.slice(0, limit).map((j) => (
            <JourneyRow
              key={keyOf(j)}
              journey={j}
              option={plan.options[j.option]}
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

function JourneyRow(props: { journey: Journey; option: PlanOption; open: boolean; onOpen: () => void }) {
  const { journey: j, open } = props;
  const { legs, walks } = props.option;
  const last = legs.length - 1;
  return (
    <li data-open={open || undefined}>
      <button type="button" className="trip" onClick={props.onOpen} aria-expanded={open}>
        <span className="span-times">
          <time>{hhmm(leave(j))}</time>
          <i />
          <time>{hhmm(arrive(j))}</time>
        </span>
        <span className="row-side">{span(leave(j), arrive(j))} dk</span>
        <span className="trip-lines">
          {legs.map((leg, i) => (
            <Fragment key={leg.pattern}>
              {i > 0 && <Icon name="next" />}
              <Badge code={leg.line} />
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
              <b>{legs[0].board.name}</b> durağına yürü
            </span>
            <small>{distance(walks[0].distance)}</small>
          </li>
          {legs.map((leg, i) => {
            const off = j.times[i * 2 + 1];
            const next = legs[i + 1];
            return (
              <Fragment key={leg.pattern}>
                <li data-leg="ride" data-metro={isMetrobus(leg.line) || undefined}>
                  <span>
                    <time>{hhmm(j.times[i * 2])}</time>{" "}
                    <a href={href({ view: "line", code: leg.line, pattern: leg.pattern })}>{leg.line}</a> ile{" "}
                    {leg.headsign} yönüne, {leg.stopCount} durak
                  </span>
                  <small>{span(j.times[i * 2], off)} dk</small>
                </li>
                {next && (
                  <li data-leg="walk">
                    <span>
                      <time>{hhmm(off)}</time> <b>{leg.alight.name}</b> durağında in
                      {next.board.id !== leg.alight.id && (
                        <>
                          , {next.board.name === leg.alight.name ? (
                            "aynı adlı öbür durağa"
                          ) : (
                            <>
                              <b>{next.board.name}</b> durağına
                            </>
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
              <time>{hhmm(arrive(j))}</time> <b>{legs[last].alight.name}</b> durağında in, yürü
            </span>
            <small>{distance(walks[last + 1].distance)}</small>
          </li>
        </ol>
      )}
    </li>
  );
}
