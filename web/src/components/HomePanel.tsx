import { useDeferredValue, useMemo, useState } from "react";
import type { Index } from "../api";
import { fold, kindRank, number, placeKind, score, searchAreas, type SearchNames, towardsText } from "../format";
import { GROUP_NAMES, GROUP_OF, GROUPS, MODE_NAMES } from "../lines";
import { useModes } from "../modes";
import { href } from "../route";
import type { Group, LineInfo, LineNotice, Meta } from "../types";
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
  const active = useModes();
  const [text, setText] = useState("");
  const query = useDeferredValue(fold(text));

  const found = useMemo(() => {
    if (!query) return null;
    const lines = index.lines
      .map((l) => ({
        l,
        s: Math.max(
          score(fold(l.code), query) * 2,
          score(fold(l.name), query),
          score(fold(MODE_NAMES[l.mode]), query),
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
  }, [query, index, names]);

  const groups = useMemo(() => {
    const out = Object.fromEntries(GROUPS.map((g) => [g, [] as LineInfo[]])) as Record<Group, LineInfo[]>;
    for (const l of index.lines) out[GROUP_OF[l.mode]].push(l);
    return out;
  }, [index]);

  // "500" hat aramasıdır, "beşiktaş" çoğunlukla durak.
  const stopsFirst = !/\d/.test(query);
  const lineList = found && found.lines.length > 0 && (
    <section>
      <h2>Hatlar</h2>
      <LineRows lines={found.lines} />
    </section>
  );
  const stopList = found && found.stops.length > 0 && (
    <section>
      <h2>Durak, istasyon ve iskeleler</h2>
      <ul className="rows">
        {found.stops.map((s) => (
          <li key={s.id}>
            <a className="row" href={href({ view: "stop", id: s.id })}>
              <StopMark kind={s.kind} />
              <span className="row-main">
                {s.name}
                {s.towards && <small>{towardsText(s.towards)}</small>}
              </span>
              <span className="row-side">{s.lineCount} hat</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <>
      <div className="search">
        <Icon name="search" />
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Mahalle, durak, iskele veya hat"
          aria-label="Mahalle, ilçe, durak, istasyon, iskele veya hat ara"
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div className="scroll">
        {found && found.areas.length > 0 && (
          <section>
            <h2>Mahalle ve ilçeler</h2>
            <ul className="rows">
              {found.areas.map((p) => (
                <li key={p.id}>
                  <a className="row" href={href({ view: "place", id: p.id })}>
                    <span className="area-mark">
                      <Icon name="pin" />
                    </span>
                    <span className="row-main">{p.name}</span>
                    <span className="row-side">{placeKind(p)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {stopsFirst ? stopList : lineList}
        {stopsFirst ? lineList : stopList}
        {found && !found.lines.length && !found.stops.length && !found.areas.length && (
          <Notice>“{text.trim()}” için mahalle, durak veya hat bulunamadı.</Notice>
        )}
        {!found && (
          <>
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
                    <h2>{g === "rail" ? "Metro, tramvay ve Marmaray" : "Metrobüs"}</h2>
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
      {meta && <DataNote meta={meta} />}
    </>
  );
}

const order = (g: Group) => ["rail", "metrobus", "ferry", "bus", "minibus"].indexOf(g);

function GroupList({ group, lines }: { group: Group; lines: LineInfo[] }) {
  const [count, setCount] = useState(FIRST_LINES[group]);
  return (
    <section>
      <h2>
        {group === "ferry" ? "En sık vapurlar" : group === "bus" ? "En sık otobüsler" : GROUP_NAMES[group]}
      </h2>
      <LineRows lines={lines.slice(0, count)} />
      {lines.length > count && (
        <button type="button" className="more" onClick={() => setCount(count + 20)}>
          {number.format(lines.length - count)} hat daha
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
          <span className="row-side" title="Hafta içi sefer sayısı, iki yön">
            {number.format(l.weekdayTrips)} sefer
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
const dateText = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });

function DataNote({ meta }: { meta: Meta }) {
  const to = day(meta.timetable_to);
  const expired = to.getTime() + 86400_000 < Date.now();
  const c = meta.changes;
  const changed = c && c.added.length + c.removed.length + c.rerouted.length > 0;
  return (
    <footer className="data-note">
      <details>
        <summary>
          {expired
            ? `Otobüs tarifesinin süresi ${dateText.format(to)} tarihinde doldu`
            : "Saatler tarifeden, trafik yok. Hangi tarife?"}
        </summary>
        <ul>
          <li>
            <b>Otobüs, metrobüs:</b> İETT, {dateText.format(day(meta.timetable_from))}. Ara duraklar
            yaklaşık.
          </li>
          <li>
            <b>Metro, tramvay:</b> Metro İstanbul, {dateText.format(day(meta.metro_from))}. Ara
            istasyonlar yaklaşık.
          </li>
          <li>
            <b>Vapur, Marmaray, minibüs, dolmuş:</b> İBB'nin 2024 tarifesi; daha yenisi yayımlanmadı.
          </li>
          <li>Yeni dosya yayımlanınca kendiliğinden güncellenir.</li>
        </ul>
      </details>
      {changed && (
        <details>
          <summary>
            Son güncellemede {c.added.length} hat eklendi, {c.removed.length} hat kalktı,{" "}
            {c.rerouted.length} güzergâh değişti
          </summary>
          <ul>
            {c.added.map((x) => (
              <li key={`+${x.line}`}>
                <a href={href({ view: "line", id: x.line, pattern: null })}>{x.code || "Vapur"}</a> eklendi:{" "}
                {x.name}
              </li>
            ))}
            {c.removed.map((x) => (
              <li key={`-${x.line}`}>
                {x.code || "Vapur"} kalktı: {x.name}
              </li>
            ))}
            {c.rerouted.map((x) => (
              <li key={`~${x.line}`}>
                <a href={href({ view: "line", id: x.line, pattern: null })}>{x.code || "Vapur"}</a>:{" "}
                {x.added_stops.length} yeni, {x.removed_stops.length} kalkan durak
              </li>
            ))}
          </ul>
        </details>
      )}
    </footer>
  );
}
