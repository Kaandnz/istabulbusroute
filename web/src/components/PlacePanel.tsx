import { useMemo, useState } from "react";
import type { Index } from "../api";
import { distance, number, placeKind, SERVICE_NAMES, towardsText, useClock } from "../format";
import { go, href } from "../route";
import type { Around, Place } from "../types";
import { Badge, Icon, Notice } from "./ui";

const LINES = 24;

/** Mahalle, semt veya ilçe: oradan geçen hatlar ve yürüme mesafesindeki duraklar. */
export function PlacePanel({ place, around, index }: { place: Place; around: Around; index: Index }) {
  const { service } = useClock();
  const [allLines, setAllLines] = useState(false);
  const inside = useMemo(
    () =>
      place.kind === "ilçe"
        ? index.places
            .filter((p) => p.district === place.name && p.kind !== "ilçe")
            .sort((a, b) => a.name.localeCompare(b.name, "tr"))
        : [],
    [place, index],
  );
  const here = { lat: place.lat, lon: place.lon };
  const lines = allLines ? around.lines : around.lines.slice(0, LINES);

  return (
    <>
      <div className="stop-head">
        <h1>{place.name}</h1>
        <p>{placeKind(place)}</p>
        <div className="actions">
          <button type="button" onClick={() => go({ view: "plan", from: here, to: null })}>
            Buradan git
          </button>
          <button type="button" onClick={() => go({ view: "plan", from: null, to: here })}>
            Buraya gel
          </button>
        </div>
      </div>
      <div className="scroll">
        <h2>
          {place.kind === "ilçe" ? "Merkezinden" : "Yakınından"} geçen hatlar,{" "}
          {SERVICE_NAMES[service].toLocaleLowerCase("tr")}
        </h2>
        {around.lines.length ? (
          <div className="chips open">
            {lines.map(([code, name, trips]) => (
              <a
                key={code}
                href={href({ view: "line", code, pattern: null })}
                title={`${name}, günde ${number.format(trips)} sefer`}
              >
                <Badge code={code} />
              </a>
            ))}
            {around.lines.length > LINES && (
              <button type="button" className="chip-more" onClick={() => setAllLines(!allLines)}>
                {allLines ? "Daha az" : `${around.lines.length - LINES} hat daha`}
              </button>
            )}
          </div>
        ) : (
          <Notice>Bu gün buradan geçen otobüs yok. Aşağıdan başka gün seçebilirsin.</Notice>
        )}
        <h2>Yakın duraklar</h2>
        <ul className="rows">
          {around.stops.slice(0, 14).map(({ id, walk }) => {
            const s = index.stopById.get(id);
            return (
              s && (
                <li key={id}>
                  <a className="row" href={href({ view: "stop", id })}>
                    <span className="stop-mark" />
                    <span className="row-main">
                      {s.name}
                      <small>
                        {s.towards && `${towardsText(s.towards)}, `}
                        {s.lineCount} hat
                      </small>
                    </span>
                    <span className="row-side">{distance(walk)}</span>
                  </a>
                </li>
              )
            );
          })}
        </ul>
        {inside.length > 0 && (
          <>
            <h2>{place.name} mahalleleri ve semtleri</h2>
            <ul className="rows">
              {inside.map((p) => (
                <li key={p.id}>
                  <a className="row" href={href({ view: "place", id: p.id })}>
                    <span className="area-mark">
                      <Icon name="pin" />
                    </span>
                    <span className="row-main">{p.name}</span>
                    <span className="row-side">{p.kind}</span>
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
