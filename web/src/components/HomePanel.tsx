import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { LANDMARK_KIND } from "../alive/places";
import type { Index } from "../api";
import { fold, kindRank, number, placeKind, score, searchAreas, type SearchNames, towardsText } from "../format";
import { locale, t, tx, useLang } from "../i18n";
import { useLayout } from "../layout";
import { GROUP_OF, GROUPS, groupName, labelOf, modeName } from "../lines";
import { useLive } from "../live";
import { useMe } from "../me";
import { useModes } from "../modes";
import { href } from "../route";
import { useSettings } from "../settings";
import type { Group, LineInfo, LineNotice, Meta } from "../types";
import { howFar, isVenue, loadVenue, seenVenue, useVenues, venueIcon } from "../venues";
import { SightShelf } from "./Explore";
import { SearchScreen } from "./Search";
import { SkyHead } from "./SkyHead";
import { Alert, Badge, Icon, Notice, StopMark } from "./ui";

const FIRST_LINES: Record<Group, number> = { bus: 6, metrobus: 0, rail: 0, ferry: 5, minibus: 4 };
const RAIL_ORDER = ["metro", "train", "tram", "funicular", "cable"];
const byCode = (a: LineInfo, b: LineInfo) =>
  RAIL_ORDER.indexOf(a.mode) - RAIL_ORDER.indexOf(b.mode) ||
  a.code.localeCompare(b.code, "tr", { numeric: true });

export function HomePanel(props: {
  index: Index;
  names: SearchNames;
  meta: Meta | null;
  notices: LineNotice[];
}) {
  const { index, names, meta } = props;
  const lang = useLang();
  const active = useModes();
  const phone = useLayout() !== "wide";
  const [text, setText] = useState("");
  /** Telefonda arama ayrı ekranda. */
  const [open, setOpen] = useState(false);
  const query = useDeferredValue(fold(text));
  const { at: here } = useMe();
  const { list: venues, busy } = useVenues(text, here);

  const found = useMemo(() => {
    if (!query) return null;
    const lines = index.lines
      .map((l) => ({
        l,
        s: Math.max(
          score(fold(l.code), query) * 2,
          score(fold(l.name), query),
          score(fold(modeName(l.mode)), query),
        ),
      }))
      .filter((x) => x.s > 0)
      .sort(
        (a, b) =>
          b.s - a.s ||
          order(GROUP_OF[a.l.mode]) - order(GROUP_OF[b.l.mode]) ||
          b.l.weekdayTrips - a.l.weekdayTrips,
      )
      .slice(0, 14)
      .map((x) => x.l);
    const stops =
      query.length < 2
        ? []
        : index.stops
            .map((stop, i) => ({ stop, s: score(names.stops[i], query) }))
            .filter((x) => x.s > 0)
            .sort(
              (a, b) =>
                b.s - a.s ||
                kindRank(a.stop.kind) - kindRank(b.stop.kind) ||
                b.stop.lineCount - a.stop.lineCount,
            )
            .slice(0, 8)
            .map((x) => x.stop);
    return { lines, stops, areas: searchAreas(index.places, names, query) };
  }, [query, index, names, lang]);

  const groups = useMemo(() => {
    const out = Object.fromEntries(GROUPS.map((g) => [g, [] as LineInfo[]])) as Record<Group, LineInfo[]>;
    for (const l of index.lines) out[GROUP_OF[l.mode]].push(l);
    return out;
  }, [index]);

  // "500" hat aramasıdır, "beşiktaş" çoğunlukla durak.
  const stopsFirst = !/\d/.test(query);
  const lineList = found && found.lines.length > 0 && (
    <section>
      <h2>{t("Hatlar")}</h2>
      <LineRows lines={found.lines} />
    </section>
  );
  const stopList = found && found.stops.length > 0 && (
    <section>
      <h2>{t("Durak, istasyon ve iskeleler")}</h2>
      <ul className="rows">
        {found.stops.map((s) => (
          <li key={s.id}>
            <a className="row" href={href({ view: "stop", id: s.id })}>
              <StopMark kind={s.kind} />
              <span className="row-main">
                {s.name}
                {s.towards && <small>{towardsText(s.towards)}</small>}
              </span>
              <span className="row-side">{t("{n} hat", { n: s.lineCount })}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );

  const venueList = venues.length > 0 && (
    <section>
      <h2>{t("Mekânlar")}</h2>
      <ul className="rows">
        {venues.map((p) => (
          <li key={p.id}>
            <a className="row" href={href({ view: "place", id: p.id })}>
              <span className="area-mark">
                <Icon name={venueIcon(p.kind)} />
              </span>
              <span className="row-main">
                {p.name}
                <small>{placeKind(p)}</small>
              </span>
              <span className="row-side">{howFar(p, here)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );

  const results = (
    <>
      {found && found.areas.length > 0 && (
        <section>
          <h2>{t("Mahalle ve ilçeler")}</h2>
          <ul className="rows">
            {found.areas.map((p) => (
              <li key={p.id}>
                <a className="row" href={href({ view: "place", id: p.id })}>
                  <span className="area-mark">
                    <Icon name="pin" />
                  </span>
                  <span className="row-main">{p.kind === LANDMARK_KIND ? t(p.name) : p.name}</span>
                  <span className="row-side">{placeKind(p)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      {stopsFirst ? stopList : lineList}
      {stopsFirst ? venueList : stopList}
      {stopsFirst ? lineList : venueList}
      {found && !busy && !found.lines.length && !found.stops.length && !found.areas.length && !venues.length && (
        <Notice>{t("“{text}” bulunamadı. Yakınındaki bir durağın veya mahallenin adını dene.", { text: text.trim() })}</Notice>
      )}
    </>
  );
  return (
    <>
      {!phone && <SkyHead title="İstanbul" />}
      {phone ? (
        <button
          type="button"
          className="search-tap"
          data-peek
          onClick={() => {
            setText("");
            flushSync(() => setOpen(true));
          }}
        >
          <Icon name="search" />
          {t("Hat, durak veya yer ara")}
        </button>
      ) : (
        <div className="search">
          <Icon name="search" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("Hat, durak veya yer ara")}
            aria-label={t("Hat, durak, mahalle veya mekân ara")}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      )}
      {open && (
        <SearchScreen
          placeholder={t("Hat, durak veya yer ara")}
          text={text}
          onText={setText}
          onClose={() => {
            setOpen(false);
            setText("");
          }}
        >
          <div className="search-found" onClick={(e) => (e.target as Element).closest("a") && setOpen(false)}>
            {found ? results : <p className="hint">{t("Hat numarası, durak veya mahalle adı yaz: 500T, Zincirlikuyu, Moda.")}</p>}
          </div>
        </SearchScreen>
      )}
      <div className="scroll">
        {!phone && results}
        {(phone || !found) && (
          <>
            <Favorites index={index} />
            {!phone && <SightShelf />}
            {props.notices.map((n) => (
              <a key={n.line} className="brief" href={href({ view: "line", id: n.line, pattern: null })}>
                <Alert>
                  <b>{n.line.replace("metro:", "")}:</b> {n.text}
                </Alert>
              </a>
            ))}
            {(["rail", "metrobus"] as const).map(
              (g) =>
                active.has(g) && (
                  <section key={g}>
                    <h2>{g === "rail" ? t("Metro, tramvay ve Marmaray") : t("Metrobüs")}</h2>
                    <div className="chips open">
                      {[...groups[g]].sort(byCode).map((l) => (
                        <a key={l.id} href={href({ view: "line", id: l.id, pattern: null })}>
                          <Badge id={l.id} />
                        </a>
                      ))}
                    </div>
                  </section>
                ),
            )}
            {(["ferry", "bus", "minibus"] as const).map(
              (g) => active.has(g) && <GroupList key={g} group={g} lines={groups[g]} />,
            )}
          </>
        )}
      </div>
      {meta && !phone && <DataNote meta={meta} />}
    </>
  );
}

/** Yıldızlanan hat, durak ve mahalleler. */
function Favorites({ index }: { index: Index }) {
  const { favorites } = useSettings();
  // Mekânlar dizinde yok; yıldızlananlar tek tek sorulur.
  const [, arrived] = useState(0);
  useEffect(() => {
    for (const key of favorites) {
      const id = key.slice(key.indexOf(":") + 1);
      if (isVenue(id) && !seenVenue(id)) loadVenue(id).then(() => arrived((n) => n + 1), () => {});
    }
  }, [favorites]);
  const rows = favorites.flatMap((key) => {
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    if (kind === "line") {
      const line = index.lines.find((l) => l.id === id);
      return line
        ? [{ key, to: href({ view: "line", id, pattern: null }), mark: <Badge id={id} />, name: line.name || labelOf(line) }]
        : [];
    }
    if (kind === "stop") {
      const stop = index.stopById.get(Number(id));
      return stop ? [{ key, to: href({ view: "stop", id: stop.id }), mark: <StopMark kind={stop.kind} />, name: stop.name }] : [];
    }
    const place = isVenue(id) ? seenVenue(id) : index.placeById.get(id);
    return place
      ? [{ key, to: href({ view: "place", id }), mark: <span className="area-mark"><Icon name="pin" /></span>, name: place.name }]
      : [];
  });
  if (!rows.length) return null;
  return (
    <section>
      <h2>{t("Favoriler")}</h2>
      <ul className="rows">
        {rows.map((r) => (
          <li key={r.key}>
            <a className="row" href={r.to}>
              {r.mark}
              <span className="row-main">{r.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

const order = (g: Group) => ["rail", "metrobus", "ferry", "bus", "minibus"].indexOf(g);

function GroupList({ group, lines }: { group: Group; lines: LineInfo[] }) {
  const [count, setCount] = useState(FIRST_LINES[group]);
  return (
    <section>
      <h2>
        {group === "ferry" ? t("En sık vapurlar") : group === "bus" ? t("En sık otobüsler") : groupName(group)}
      </h2>
      <LineRows lines={lines.slice(0, count)} />
      {lines.length > count && (
        <button type="button" className="more" onClick={() => setCount(count + 20)}>
          {t("{n} hat daha", { n: number.format(lines.length - count) })}
        </button>
      )}
    </section>
  );
}

const LineRows = ({ lines }: { lines: LineInfo[] }) => (
  <ul className="rows">
    {lines.map((l) => (
      <li key={l.id}>
        <a className="row" href={href({ view: "line", id: l.id, pattern: null })}>
          <Badge id={l.id} />
          <span className="row-main">{l.name}</span>
          <span className="row-side" title={t("Hafta içi sefer sayısı, iki yön")}>
            {t("{n} sefer", { n: number.format(l.weekdayTrips) })}
          </span>
        </a>
      </li>
    ))}
  </ul>
);

const day = (yyyymmdd: string) => {
  const s = yyyymmdd.replaceAll("-", "");
  return new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
};
const dateText = {
  format: (d: Date) => d.toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" }),
};

export function DataNote({ meta }: { meta: Meta }) {
  useLang();
  const { traffic } = useLive();
  const to = day(meta.timetable_to);
  const expired = to.getTime() + 86400_000 < Date.now();
  const c = meta.changes;
  const changed = c && c.added.length + c.removed.length + c.rerouted.length > 0;
  return (
    <footer className="data-note">
      {traffic && <p>{t(traffic.value < 25 ? "Trafik: rahat" : traffic.value < 60 ? "Trafik: orta" : "Trafik: yoğun")}</p>}
      <details>
        <summary>
          {expired
            ? t("Otobüs tarifesinin süresi {date} tarihinde doldu", { date: dateText.format(to) })
            : t("Saatler tarifeden, canlı değil. Hangi tarife?")}
        </summary>
        <ul>
          <li>
            <b>{t("Otobüs, metrobüs")}:</b>{" "}
            {t("İETT, {date}. Süreler saatin olağan trafiğine göre düzeltildi.", {
              date: dateText.format(day(meta.timetable_from)),
            })}
          </li>
          <li>
            <b>{t("Metro, tramvay")}:</b>{" "}
            {t("Metro İstanbul, {date}. Ara istasyonlar yaklaşık.", { date: dateText.format(day(meta.metro_from)) })}
          </li>
          <li>
            <b>{t("Vapur, Marmaray, minibüs, dolmuş")}:</b>{" "}
            {t("İBB'nin 2024 tarifesi; daha yenisi yayımlanmadı.")}
          </li>
          <li>{t("Yeni dosya yayımlanınca kendiliğinden güncellenir.")}</li>
          <li>{t("Hava Open-Meteo'dan. Martı, yunus, uçak ve durakta bekleyenler süstür.")}</li>
        </ul>
      </details>
      {changed && (
        <details>
          <summary>
            {t("Son güncellemede {added} hat eklendi, {removed} hat kalktı, {changed} güzergâh değişti", {
              added: c.added.length,
              removed: c.removed.length,
              changed: c.rerouted.length,
            })}
          </summary>
          <ul>
            {c.added.map((x) => (
              <li key={`+${x.line}`}>
                {tx("{line} eklendi", {
                  line: <a href={href({ view: "line", id: x.line, pattern: null })}>{x.code || t("Vapur")}</a>,
                })}
                : {x.name}
              </li>
            ))}
            {c.removed.map((x) => (
              <li key={`-${x.line}`}>
                {t("{line} kalktı", { line: x.code || t("Vapur") })}: {x.name}
              </li>
            ))}
            {c.rerouted.map((x) => (
              <li key={`~${x.line}`}>
                <a href={href({ view: "line", id: x.line, pattern: null })}>{x.code || t("Vapur")}</a>:{" "}
                {t("{added} yeni, {removed} kalkan durak", {
                  added: x.added_stops.length,
                  removed: x.removed_stops.length,
                })}
              </li>
            ))}
          </ul>
        </details>
      )}
    </footer>
  );
}
