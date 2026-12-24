import { useEffect, useMemo, useRef, useState } from "react";
import { clock } from "../clock";
import { distance, hhmm, minutes, money, nextAt, serviceName, useClock, wait } from "../format";
import { lower, t, t as translate, useLang } from "../i18n";
import { groupOfLine, lineOf } from "../lines";
import { useLive } from "../live";
import { useMe } from "../me";
import { go, href } from "../route";
import { settings, useSettings } from "../settings";
import type { Group, LatLon, LineDetail, LineNotice, Pattern, Service, Trip } from "../types";
import { CrowdChart, SaveBar } from "./extras";
import { Alert, Icon, LineSign, Notice, Segmented, tone } from "./ui";

const STOP_WORD: Record<Group, string> = {
  bus: "{n} durak",
  metrobus: "{n} durak",
  rail: "{n} istasyon",
  ferry: "{n} iskele",
  minibus: "{n} durak",
};

const ROW = 44; // .stops li yüksekliği ile aynı

/** O gün en çok sefer yapan güzergâh, hattın "asıl" güzergâhıdır. */
export function mainPattern(line: LineDetail, direction: "G" | "D" | null, day: Service): Pattern {
  const pool = line.patterns.filter((p) => !direction || p.direction === direction);
  return pool.reduce((a, b) => {
    const diff = b.trips[day].length - a.trips[day].length;
    return diff > 0 || (diff === 0 && b.tripCount > a.tripCount) ? b : a;
  });
}

const signText = (p: Pattern) => (p.ring && !/ring$/i.test(p.to) ? `${p.to} ring` : p.to);

export function LinePanel(props: {
  line: LineDetail;
  pattern: Pattern;
  notice: LineNotice | undefined;
  /** O an yolda araç varsa haritada binilir. */
  onRide: (() => void) | null;
  /** Hattı kendin sür. */
  onDrive: () => void;
}) {
  const { line, pattern, notice } = props;
  useLang();
  const { service } = useClock();
  const live = useLive();
  const info = lineOf(line.id);
  const group = groupOfLine(line.id);
  const iett = info.source === "iett";
  const [tab, setTab] = useState<"stops" | "times" | "crowd">("stops");
  const show = (p: Pattern) => go({ view: "line", id: line.id, pattern: p.id }, true);

  const directions = (["G", "D"] as const)
    .filter((d) => line.patterns.some((p) => p.direction === d))
    .map((d) => (d === pattern.direction ? pattern : mainPattern(line, d, service)));
  const variants = line.patterns
    .filter((p) => p.direction === pattern.direction)
    .sort((a, b) => b.trips[service].length - a.trips[service].length || b.tripCount - a.tripCount);

  const trips = pattern.trips[service];
  const typical = (trips.length ? trips : Object.values(pattern.trips).flat())
    .map((t) => t[1])
    .sort((a, b) => a - b);
  const [quick, slow] = [typical[0] ?? 0, typical[typical.length - 1] ?? 0];
  const price = live.fares?.special[info.code]?.[0] ?? live.fares?.dolmus[info.code] ?? null;
  const fare = info.mode === "bus" || info.mode === "dolmus" ? price : null;

  return (
    <div className="line-view themed" style={tone(line.id)}>
      <div className="line-head">
        <LineSign id={line.id} to={signText(pattern)} />
        {notice && <Alert>{notice.text}</Alert>}
        <NextUp key={pattern.id} line={line.id} pattern={pattern} />
        <SaveBar id={`line:${line.id}`}>
          {props.onRide && (
            <button type="button" className="ride" onClick={props.onRide}>
              <Icon name="ride" />
              {t(group === "ferry" ? "Vapura bin" : group === "rail" ? "Trene bin" : "Araca bin")}
            </button>
          )}
          <button type="button" className="ride-self" onClick={props.onDrive}>
            <Icon name="wheel" />
            {t(group === "ferry" ? "Kaptan ol" : group === "rail" ? "Makinist ol" : "Şoför ol")}
          </button>
        </SaveBar>
        {directions.length > 1 && (
          <div className="directions" role="group" aria-label={t("Yön")}>
            {directions.map((p) => (
              <button
                key={p.direction}
                type="button"
                aria-pressed={p.direction === pattern.direction}
                onClick={() => show(p)}
              >
                {t("{place} yönü", { place: signText(p) })}
              </button>
            ))}
          </div>
        )}
        {variants.length > 1 && (
          <label className="variant">
            <span>{t("Güzergâh")}</span>
            <select
              value={pattern.id}
              onChange={(e) => show(variants.find((v) => v.id === Number(e.target.value))!)}
            >
              {variants.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {iett && i === 0
                    ? t("Asıl güzergâh")
                    : v.note || `${v.from} – ${v.to}, ${t(STOP_WORD[group], { n: v.stops.length })}`}
                  {` (${t("{n} sefer", { n: v.trips[service].length })})`}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="facts">
          <span>{t(STOP_WORD[group], { n: pattern.stops.length })}</span>
          <span>{distance(pattern.length)}</span>
          {slow > 0 && (
            <span title={slow - quick > 180 ? t("Trafiğe göre değişir") : undefined}>
              {slow - quick > 180
                ? t("{from}–{to} dk", { from: minutes(quick), to: minutes(slow) })
                : t("yaklaşık {n} dk", { n: minutes(slow) })}
            </span>
          )}
          {fare && <span>{money(fare)}</span>}
        </p>
        {info.source === "ibb-2024" && <p className="source">{t("{operator}, 2024 tarifesi. Değişmiş olabilir.", { operator: info.operator })}</p>}
        {info.note && <p className="source">{t(info.note)}</p>}
        <Segmented
          label={t("Görünüm")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "stops", label: t(group === "rail" ? "İstasyonlar" : group === "ferry" ? "İskeleler" : "Duraklar") },
            { value: "times", label: t("Saatler") },
            { value: "crowd", label: t("Kalabalık mı?") },
          ]}
        />
      </div>
      {tab === "stops" ? (
        <StopList pattern={pattern} closed={notice?.closed ?? false} />
      ) : tab === "times" ? (
        <Timetable variants={variants} pattern={pattern} onPick={show} />
      ) : (
        <div className="scroll">
          <CrowdChart line={line.id} />
        </div>
      )}
    </div>
  );
}

/** Bir saatten yakınsa "3 dk", değilse saat. */
const soon = (at: number, now: number) => (at - now < 60 ? t("şimdi") : at - now < 3600 ? t("{n} dk", { n: minutes(at - now) }) : hhmm(at));

const meters = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 84000);

/** Sayfanın ilk cevabı: benim durağımdan sıradaki araç kaçta? Durak seçimi yön başına hatırlanır. */
function NextUp({ line, pattern }: { line: string; pattern: Pattern }) {
  useLang();
  const { service } = useClock();
  const { mine } = useSettings();
  const { at } = useMe();
  const now = clock.now();
  const key = `${line}/${pattern.direction}`;
  // Son durakta inilir; binilecek duraklar ondan öncekiler.
  const stops = pattern.stops.slice(0, -1);
  const saved = stops.findIndex((s) => s.id === mine[key]);
  const near = at ? stops.reduce((best, s, i) => (meters(s, at) < meters(stops[best], at) ? i : best), 0) : 0;
  const close = !!at && meters(stops[near], at) < 2500;
  const index = saved >= 0 ? saved : close ? near : 0;
  const stop = stops[index];
  const times = pattern.trips[service]
    .map(([start, duration]) => wait(start + duration * stop.frac, now))
    .filter((w) => w < Infinity)
    .sort((a, b) => a - b)
    .slice(0, 3)
    .map((w) => now + w);
  const loose = pattern.bands[service].length > 0 || stop.approx ? "~" : "";
  return (
    <div className="next-up">
      <label>
        <Icon name="pin" />
        <small>{t(saved >= 0 ? "Benim durağım" : close ? "Sana en yakın durak" : "Kalkış durağı")}</small>
        <select value={index} onChange={(e) => settings.set({ mine: { ...mine, [key]: stops[Number(e.target.value)].id } })}>
          {stops.map((s, i) => (
            <option key={`${s.id}-${i}`} value={i}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {times.length ? (
        <p>
          <b>
            {loose}
            {soon(times[0], now)}
          </b>
          <span>
            {times[0] - now < 3600 && <time>{hhmm(times[0])}</time>}
            {times.length > 1 && <small>{t("sonra {times}", { times: times.slice(1).map(hhmm).join(", ") })}</small>}
          </span>
        </p>
      ) : (
        <p>
          <small>{t("Bugün bu saatten sonra sefer yok")}</small>
        </p>
      )}
    </div>
  );
}

function StopList({ pattern, closed }: { pattern: Pattern; closed: boolean }) {
  const { service } = useClock();
  const now = clock.now();
  const trips = pattern.trips[service];
  const buses = useMemo(() => running(pattern, trips, now), [pattern, trips, Math.floor(now / 60)]);
  return (
    <div className="scroll">
      {!!pattern.bands[service].length && <p className="hint">{t("Kesin kalkış saati yok; saatler yaklaşık.")}</p>}
      {!trips.length && !closed && (
        <Notice>
          {t("Bu güzergâhta {day} sefer yok. Aşağıdaki gün seçiminden başka güne bakabilirsin.", {
            day: lower(serviceName(service)),
          })}
        </Notice>
      )}
      <ol className="stops">
        {pattern.stops.map((s, i) => {
          const next = nextAt(trips, s.frac, now);
          const last = i === pattern.stops.length - 1;
          return (
            <li key={`${s.id}-${i}`} data-end={i === 0 || last || undefined} data-approx={s.approx || undefined}>
              <a href={href({ view: "stop", id: s.id })}>
                <span className="row-main">{s.name}</span>
                <time title={next == null ? undefined : hhmm(next)}>{next == null ? "" : soon(next, now)}</time>
              </a>
            </li>
          );
        })}
        {buses.map((b) => (
          <i key={b.key} className="list-bus" style={{ transform: `translateY(${b.at * ROW}px)` }} />
        ))}
      </ol>
    </div>
  );
}

/** Şu an yolda olan seferlerin listede iki durak arasındaki yeri. */
function running(pattern: Pattern, trips: Trip[], now: number) {
  const out: { key: string; at: number }[] = [];
  for (const [start, duration] of trips) {
    for (const t of [now, now + 86400]) {
      const f = (t - start) / duration;
      if (!(f >= 0 && f <= 1)) continue;
      const i = pattern.stops.findIndex((s) => s.frac > f);
      if (i < 1) continue;
      const a = pattern.stops[i - 1].frac;
      out.push({ key: `${start}-${out.length}`, at: i - 1 + (f - a) / (pattern.stops[i].frac - a || 1) });
    }
  }
  return out;
}

function Timetable(props: { variants: Pattern[]; pattern: Pattern; onPick: (p: Pattern) => void }) {
  const { service } = useClock();
  const now = clock.now();
  const nextRef = useRef<HTMLButtonElement>(null);
  const hours = useMemo(() => {
    const all = props.variants
      .flatMap((p) => p.trips[service].map(([start]) => ({ start, p })))
      .sort((a, b) => a.start - b.start);
    const map = new Map<number, typeof all>();
    for (const t of all) {
      const h = Math.floor(t.start / 3600);
      map.set(h, [...(map.get(h) ?? []), t]);
    }
    return [...map];
  }, [props.variants, service]);

  let next: { start: number; p: Pattern } | null = null;
  let best = Infinity;
  for (const [, list] of hours)
    for (const t of list) {
      const w = wait(t.start, now);
      if (t.p === props.pattern && w < best) [best, next] = [w, t];
    }

  useEffect(() => {
    nextRef.current?.scrollIntoView({ block: "center" });
  }, [props.pattern, service]);

  const bands = props.pattern.bands[service];
  if (bands.length)
    return (
      <div className="scroll">
        <p className="hint">
          {t("{stop} kalkışlı, {day}. Kesin saat yok, sıklık bilgisi var.", {
            stop: props.pattern.from,
            day: lower(serviceName(service)),
          })}
        </p>
        <table className="bands">
          <tbody>
            {bands.map(([first, last, every]) => (
              <tr key={first} data-now={(now >= first && now < last) || undefined}>
                <th scope="row">
                  {hhmm(first)} – {hhmm(last)}
                </th>
                <td>{t("{n} dakikada bir", { n: minutes(every) })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  const mixed = props.variants.some((v) => v !== props.pattern && v.trips[service].length);
  if (!hours.length)
    return (
      <div className="scroll">
        <Notice>{t("Bu yönde {day} sefer yok.", { day: lower(serviceName(service)) })}</Notice>
      </div>
    );
  return (
    <div className="scroll">
      <p className="hint">
        {t("{stop} kalkışlı, {day}.", { stop: props.pattern.from, day: lower(serviceName(service)) })}
        {mixed && ` ${t("Soluk saatler başka güzergâhtan gider.")}`}
      </p>
      <table className="timetable">
        <tbody>
          {hours.map(([h, list]) => (
            <tr key={h}>
              <th scope="row">{String(h % 24).padStart(2, "0")}</th>
              <td>
                {list.map((t, i) => (
                  <button
                    key={i}
                    ref={t === next ? nextRef : undefined}
                    type="button"
                    data-next={t === next || undefined}
                    data-other={t.p !== props.pattern || undefined}
                    title={t.p.note || undefined}
                    aria-label={translate("{time} seferini haritada izle", { time: hhmm(t.start) })}
                    onClick={() => {
                      if (t.p !== props.pattern) props.onPick(t.p);
                      clock.seek(t.start);
                    }}
                  >
                    {String(Math.floor(t.start / 60) % 60).padStart(2, "0")}
                  </button>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const LineSkeleton = ({ id }: { id: string }) => (
  <div className="line-head">
    <LineSign id={id} to="…" />
    <p className="facts">{t("Yükleniyor")}</p>
  </div>
);
