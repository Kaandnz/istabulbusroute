import { useEffect, useMemo, useState } from "react";
import { clock } from "../clock";
import { hhmm, minutes, SERVICE_NAMES, towardsText, useClock, wait } from "../format";
import { go, href } from "../route";
import type { StopDetail } from "../types";
import { Badge, Icon, Notice } from "./ui";

const PAGE = 30;

export function StopPanel({ stop }: { stop: StopDetail }) {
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
          {stop.towards && <>{towardsText(stop.towards)} · </>}Durak no {stop.code}
        </p>
        <div className="actions">
          <button type="button" onClick={() => go({ view: "plan", from: here, to: null })}>
            Buradan git
          </button>
          <button type="button" onClick={() => go({ view: "plan", from: null, to: here })}>
            Buraya gel
          </button>
        </div>
        {lines.length > 0 && (
          <div className="chips" role="group" aria-label="Hatta göre süz">
            {lines.map((code) => (
              <button
                key={code}
                type="button"
                aria-pressed={line === code}
                onClick={() => setLine(line === code ? null : code)}
              >
                <Badge code={code} dim={line !== null && line !== code} />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="scroll">
        <h2>
          {hhmm(now)} sonrası geçecek otobüsler
        </h2>
        {upcoming.length ? (
          <ul className="rows">
            {upcoming.slice(0, limit).map(({ d, w }, i) => (
              <li key={i}>
                <a className="row" href={href({ view: "line", code: d[1], pattern: null })}>
                  <Badge code={d[1]} />
                  <span className="row-main">{d[3]}</span>
                  <span className="row-time">
                    <time>{hhmm(d[0])}</time>
                    <small>{w < 60 ? "şimdi" : w < 3600 ? `${minutes(w)} dk` : ""}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <Notice>
            {SERVICE_NAMES[service]} tarifesinde bu saatten sonra {line ? `${line} ` : ""}otobüs yok.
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
