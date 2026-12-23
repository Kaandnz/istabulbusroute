import { useEffect, useMemo, useState } from "react";
import { clock } from "../clock";
import { fold, hhmm, minutes, serviceName, towardsText, useClock, wait } from "../format";
import { t, useLang } from "../i18n";
import { labelOf, lineOf } from "../lines";
import { useLive } from "../live";
import { headTo } from "../me";
import { go, href } from "../route";
import type { StopDetail, StopInfo } from "../types";
import { SaveBar } from "./extras";
import { Alert, Badge, Icon, Notice } from "./ui";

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
  useLang();
  const faults = useLive().lifts[stop.id];
  const others = useMemo(() => transfers(info, props.stops), [info, props.stops]);
  const { service } = useClock();
  const now = clock.now();
  const [line, setLine] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [more, setMore] = useState(false);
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
          {info?.kind === "bus" && ` · ${t("Durak no {code}", { code: stop.code })}`}
        </p>
        <div className="actions duo">
          <button type="button" onClick={() => go({ view: "plan", from: here, to: null })}>
            {t("Buradan git")}
          </button>
          <button type="button" onClick={() => headTo(here)}>
            {t("Buraya git")}
          </button>
          <button type="button" className="other" aria-label={t("Diğer")} title={t("Diğer")} aria-expanded={more} onClick={() => setMore(!more)}>
            <Icon name="more" />
          </button>
        </div>
        {more && (
          <>
            <div className="actions">
              <button type="button" onClick={() => go({ view: "reach", at: here })}>
                {t("1 saatte nereye?")}
              </button>
              <button type="button" onClick={() => go({ view: "board", id: stop.id })}>
                {t("Büyük ekranda göster")}
              </button>
            </div>
            <SaveBar id={`stop:${stop.id}`} place={{ ...here, name: stop.name }} />
          </>
        )}
        {faults && <Alert>{t("{n} asansör arızalı veya bakımda", { n: faults })}</Alert>}
        {others.length > 0 && (
          <p className="transfers">
            {t("Aktarma")}:{" "}
            {others.map((s, i) => (
              <span key={s.id}>
                {i > 0 && ", "}
                <a href={href({ view: "stop", id: s.id })}>{s.towards.replace(" istasyonu", "")}</a>
              </span>
            ))}
          </p>
        )}
      </div>
      <div className="scroll">
        {lines.length > 1 && (
          <div className="chips line-filter" role="group" aria-label={t("Hatta göre süz")}>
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
        {upcoming.length ? (
          <ul className="rows">
            {upcoming.slice(0, limit).map(({ d, w }, i) => (
              <li key={i}>
                <a className="row" href={href({ view: "line", id: d[1], pattern: null })}>
                  <Badge id={d[1]} />
                  <span className="row-main">{d[3]}</span>
                  <span className="row-time">
                    <time>{w < 60 ? t("şimdi") : w < 3600 ? t("{n} dk", { n: minutes(w) }) : `${d[4] ? "~" : ""}${hhmm(d[0])}`}</time>
                    <small>{w < 3600 ? `${d[4] ? "~" : ""}${hhmm(d[0])}` : ""}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <Notice>
            {t("{day} tarifesinde bu saatten sonra {line} sefer yok.", {
              day: serviceName(service),
              line: line ? labelOf(lineOf(line)) : "",
            })}
          </Notice>
        )}
        {upcoming.length > limit && (
          <button type="button" className="more" onClick={() => setLimit(limit + PAGE)}>
            {t("Daha sonraki saatler")} <Icon name="plus" />
          </button>
        )}
      </div>
    </>
  );
}
