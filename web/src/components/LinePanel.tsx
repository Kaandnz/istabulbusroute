import { useEffect, useMemo, useRef, useState } from "react";
import { clock } from "../clock";
import { distance, hhmm, minutes, nextAt, SERVICE_NAMES, useClock, wait } from "../format";
import { groupOfLine, lineOf } from "../lines";
import { go, href } from "../route";
import type { Group, LineDetail, LineNotice, Pattern, Service, Trip } from "../types";
import { Alert, LineSign, Notice, Segmented, tone } from "./ui";

const STOP_WORD: Record<Group, string> = {
  bus: "durak",
  metrobus: "durak",
  rail: "istasyon",
  ferry: "iskele",
  minibus: "durak",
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

export function LinePanel(props: { line: LineDetail; pattern: Pattern; notice: LineNotice | undefined }) {
  const { line, pattern, notice } = props;
  const { service } = useClock();
  const info = lineOf(line.id);
  const group = groupOfLine(line.id);
  const iett = info.source === "iett";
  const [tab, setTab] = useState<"stops" | "times">("stops");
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
  const ride = typical[typical.length >> 1] ?? 0;

  return (
    <div className="line-view themed" style={tone(line.id)}>
      <div className="line-head">
        <LineSign id={line.id} to={signText(pattern)} />
        {notice && <Alert>{notice.text}</Alert>}
        {directions.length > 1 && (
          <div className="directions" role="group" aria-label="Yön">
            {directions.map((p) => (
              <button
                key={p.direction}
                type="button"
                aria-pressed={p.direction === pattern.direction}
                onClick={() => show(p)}
              >
                <small>{!iett ? "Yön" : p.direction === "G" ? "Gidiş" : "Dönüş"}</small>
                {signText(p)}
              </button>
            ))}
          </div>
        )}
        {variants.length > 1 && (
          <label className="variant">
            <span>Güzergâh</span>
            <select
              value={pattern.id}
              onChange={(e) => show(variants.find((v) => v.id === Number(e.target.value))!)}
            >
              {variants.map((v, i) => (
                <option key={v.id} value={v.id}>
                  {iett && i === 0 ? "Asıl güzergâh" : v.note || `${v.from} – ${v.to}, ${v.stops.length} ${STOP_WORD[group]}`}
                  {` (${v.trips[service].length} sefer)`}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="facts">
          <span>
            {pattern.stops.length} {STOP_WORD[group]}
          </span>
          <span>{distance(pattern.length)}</span>
          {ride > 0 && <span>yaklaşık {minutes(ride)} dk</span>}
        </p>
        {info.source === "ibb-2024" && <p className="source">{info.operator}, 2024 tarifesi. Değişmiş olabilir.</p>}
        {info.note && <p className="source">{info.note}</p>}
        <Segmented
          label="Görünüm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "stops", label: group === "rail" ? "İstasyonlar" : group === "ferry" ? "İskeleler" : "Duraklar" },
            { value: "times", label: "Kalkış saatleri" },
          ]}
        />
      </div>
      {tab === "stops" ? (
        <StopList pattern={pattern} closed={notice?.closed ?? false} />
      ) : (
        <Timetable variants={variants} pattern={pattern} onPick={show} />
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
      {!!pattern.bands[service].length && <p className="hint">Kesin kalkış saati yok; saatler yaklaşık.</p>}
      {!trips.length && !closed && (
        <Notice>
          Bu güzergâhta {SERVICE_NAMES[service].toLocaleLowerCase("tr")} sefer yok. Aşağıdaki gün
          seçiminden başka güne bakabilirsin.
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
                <time>{next == null ? "" : hhmm(next)}</time>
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
          {props.pattern.from} kalkışlı, {SERVICE_NAMES[service].toLocaleLowerCase("tr")}. Kesin saat
          yok, sıklık bilgisi var.
        </p>
        <table className="bands">
          <tbody>
            {bands.map(([first, last, every]) => (
              <tr key={first} data-now={(now >= first && now < last) || undefined}>
                <th scope="row">
                  {hhmm(first)} – {hhmm(last)}
                </th>
                <td>{minutes(every)} dakikada bir</td>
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
        <Notice>Bu yönde {SERVICE_NAMES[service].toLocaleLowerCase("tr")} sefer yok.</Notice>
      </div>
    );
  return (
    <div className="scroll">
      <p className="hint">
        {props.pattern.from} durağından kalkış, {SERVICE_NAMES[service].toLocaleLowerCase("tr")}.
        {mixed && " Soluk saatler başka güzergâhtan gider."}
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
                    aria-label={`${hhmm(t.start)} seferini haritada izle`}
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
    <p className="facts">Yükleniyor</p>
  </div>
);
