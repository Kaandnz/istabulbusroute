import { useEffect, useMemo, useState } from "react";
import { clock } from "../clock";
import { fold, hhmm, minutes, SERVICE_NAMES, towardsText, useClock, wait } from "../format";
import { labelOf, lineOf } from "../lines";
import { go, href } from "../route";
import type { StopDetail, StopInfo } from "../types";
import { Badge, Icon, Notice } from "./ui";

const PAGE = 30;

/** Aynı istasyonun öteki hatlardaki kayıtları: Yenikapı'da M1A, M1B, M2 ve Marmaray ayrı durur. */
function transfers(info: StopInfo | undefined, stops: StopInfo[]): StopInfo[] {
  if (info?.kind !== "rail") return [];
  const name = fold(info.name);
  return stops.filter((s) => {
    if (s.kind !== "rail" || s.id === info.id) return false;
    const away = Math.hypot((s.lat - info.lat) * 111000, (s.lon - info.lon) * 84000);
    const other = fold(s.name);
    return away < 120 || (away < 600 && (other.startsWith(name) || name.startsWith(other)));
  });
}

export function StopPanel(props: { stop: StopDetail; info: StopInfo | undefined; stops: StopInfo[] }) {
  const { stop, info } = props;
  const others = useMemo(() => transfers(info, props.stops), [info, props.stops]);
  const { service } = useClock();
  const now = clock.now();
  const [line, setLine] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => {
    setLine(null);
    setLimit(PAGE);
  }, [stop.id]);

  const lines = useMemo(() => {
    const count = new Map<string, number>();
    for (const d of stop.departures) count.set(d[1], (count.get(d[1]) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([code]) => code);
  }, [stop]);

  const upcoming = stop.departures
    .filter((d) => !line || d[1] === line)
    .map((d) => ({ d, w: wait(d[0], now) }))
    .filter((x) => x.w < Infinity)
    .sort((a, b) => a.w - b.w);

  const here = { lat: stop.lat, lon: stop.lon };
  return (
    <>
      <div className="stop-head">
        <h1>{stop.name}</h1>
        <p>
          {stop.towards && towardsText(stop.towards)}
          {info?.kind === "bus" && ` · Durak no ${stop.code}`}
        </p>
        <div className="actions">
          <button type="button" onClick={() => go({ view: "plan", from: here, to: null })}>
            Buradan git
          </button>
          <button type="button" onClick={() => go({ view: "plan", from: null, to: here })}>
            Buraya gel
          </button>
        </div>
        {others.length > 0 && (
          <p className="transfers">
            Aktarma:{" "}
            {others.map((s, i) => (
              <span key={s.id}>
                {i > 0 && ", "}
                <a href={href({ view: "stop", id: s.id })}>{s.towards.replace(" istasyonu", "")}</a>
              </span>
            ))}
          </p>
        )}
        {lines.length > 0 && (
          <div className="chips" role="group" aria-label="Hatta göre süz">
            {lines.map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={line === code}
                onClick={() => setLine(line === code ? null : code)}
              >
                <Badge id={code} dim={line !== null && line !== code} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="scroll">
        <h2>
          {hhmm(now)} sonrası
        </h2>
        {upcoming.length ? (
          <ul className="rows">
            {upcoming.slice(0, limit).map(({ d, w }, i) => (
              <li key={i}>
                <a className="row" href={href({ view: "line", id: d[1], pattern: null })}>
                  <Badge id={d[1]} />
                  <span className="row-main">{d[3]}</span>
                  <span className="row-time">
                    <time>
                      {d[4] ? "~" : ""}
                      {hhmm(d[0])}
                    </time>
                    <small>{w < 60 ? "şimdi" : w < 3600 ? `${minutes(w)} dk` : ""}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <Notice>
            {SERVICE_NAMES[service]} tarifesinde bu saatten sonra {line ? `${labelOf(lineOf(line))} ` : ""}sefer yok.
          </Notice>
        )}
        {upcoming.length > limit && (
          <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>
            Daha sonraki saatler <Icon name="plus" />
          </button>
        )}
      </div>
    </>
  );
}
