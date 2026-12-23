import { useDeferredValue, useMemo, useState } from "react";
import type { Index } from "../api";
import { fold, number, placeKind, score, searchAreas, type SearchNames, towardsText } from "../format";
import { href } from "../route";
import type { Meta } from "../types";
import { Badge, Icon, Notice } from "./ui";

export function HomePanel(props: { index: Index; names: SearchNames; meta: Meta | null }) {
  const { index, names, meta } = props;
  const [text, setText] = useState("");
  const query = useDeferredValue(fold(text));

  const found = useMemo(() => {
    if (!query) return null;
    const lines = index.lines
      .map((l) => ({ l, s: Math.max(score(fold(l.code), query) * 2, score(fold(l.name), query)) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || b.l.weekdayTrips - a.l.weekdayTrips)
      .slice(0, 12)
      .map((x) => x.l);
    const stops =
      query.length < 2
        ? []
        : index.stops
            .map((stop, i) => ({ stop, s: score(names.stops[i], query) }))
            .filter((x) => x.s > 0)
            .sort((a, b) => b.s - a.s || b.stop.lineCount - a.stop.lineCount)
            .slice(0, 8)
            .map((x) => x.stop);
    return { lines, stops, areas: searchAreas(index.places, names, query) };
  }, [query, index, names]);

  const lines = found ? found.lines : index.lines.slice(0, 9);
  // "500" hat aramasıdır, "beşiktaş" çoğunlukla durak.
  const stopsFirst = !/\d/.test(query);

  const lineList = lines.length > 0 && (
      <section>
        <h2>{found ? "Hatlar" : "En sık sefer yapan hatlar"}</h2>
        <ul className="rows">
          {lines.map((l) => (
            <li key={l.code}>
              <a className="row" href={href({ view: "line", code: l.code, pattern: null })}>
                <Badge code={l.code} />
                <span className="row-main">{l.name}</span>
                <span className="row-side" title="Hafta içi sefer sayısı">
                  {number.format(l.weekdayTrips)} sefer
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    );
  const stopList = found && found.stops.length > 0 && (
      <section>
        <h2>Duraklar</h2>
        <ul className="rows">
          {found.stops.map((s) => (
            <li key={s.id}>
              <a className="row" href={href({ view: "stop", id: s.id })}>
                <span className="stop-mark" />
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
          placeholder="Mahalle, durak veya hat no"
          aria-label="Mahalle, ilçe, durak veya hat ara"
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
      </div>
      {meta && <DataNote meta={meta} />}
    </>
  );
}

const longDate = (yyyymmdd: string) =>
  new Date(
    Number(yyyymmdd.slice(0, 4)),
    Number(yyyymmdd.slice(4, 6)) - 1,
    Number(yyyymmdd.slice(6, 8)),
  );
const dateText = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });

function DataNote({ meta }: { meta: Meta }) {
  const from = longDate(meta.timetable_from);
  const to = longDate(meta.timetable_to);
  const expired = to.getTime() + 86400_000 < Date.now();
  const c = meta.changes;
  const changed = c && c.added.length + c.removed.length + c.rerouted.length > 0;
  return (
    <footer className="data-note">
      {expired ? (
        <p>
          <strong>Bu tarifenin süresi {dateText.format(to)} tarihinde doldu.</strong> İBB yenisini
          yayımlayınca kendiliğinden güncellenir.
        </p>
      ) : (
        <p>
          {dateText.format(from)} tarihli İETT tarifesi. Ara durak saatleri yaklaşıktır, trafiği
          içermez.
        </p>
      )}
      {changed && (
        <details>
          <summary>
            Son güncellemede {c.added.length} hat eklendi, {c.removed.length} hat kalktı,{" "}
            {c.rerouted.length} güzergâh değişti
          </summary>
          <ul>
            {c.added.map((x) => (
              <li key={`+${x.line}`}>
                <a href={href({ view: "line", code: x.line, pattern: null })}>{x.line}</a> eklendi: {x.name}
              </li>
            ))}
            {c.removed.map((x) => (
              <li key={`-${x.line}`}>
                {x.line} kalktı: {x.name}
              </li>
            ))}
            {c.rerouted.map((x) => (
              <li key={`~${x.line}`}>
                <a href={href({ view: "line", code: x.line, pattern: null })}>{x.line}</a>:{" "}
                {x.added_stops.length} yeni, {x.removed_stops.length} kalkan durak
              </li>
            ))}
          </ul>
        </details>
      )}
    </footer>
  );
}
