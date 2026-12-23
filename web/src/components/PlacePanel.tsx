import { useMemo, useState } from "react";
import type { Index } from "../api";
import { distance, number, placeKind, SERVICE_NAMES, towardsText, useClock } from "../format";
import { GROUP_NAMES, GROUPS, groupOfLine, lineOf } from "../lines";
import { go, href } from "../route";
import type { Around, Place } from "../types";
import { Badge, GroupIcon, Icon, Notice, StopMark } from "./ui";

const LINES = 12;

/** Mahalle, semt veya ilçe: oradan geçen hatlar ve yürüme mesafesindeki duraklar. */
export function PlacePanel({ place, around, index }: { place: Place; around: Around; index: Index }) {
  const { service } = useClock();
  const [opened, setOpened] = useState<string | null>(null);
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
  const groups = GROUPS.map((g) => ({ g, lines: around.lines.filter(([id]) => groupOfLine(id) === g) }))
    .filter((x) => x.lines.length)
    .sort((a, b) => Number(b.g === "rail") - Number(a.g === "rail"));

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
          groups.map(({ g, lines }) => (
            <div key={g} className="group-row" data-group={g}>
              <span title={GROUP_NAMES[g]}>
                <GroupIcon group={g} />
                <span className="sr">{GROUP_NAMES[g]}</span>
              </span>
              {g === "ferry" ? (
                <ul>
                  {lines.map(([id, trips]) => (
                    <li key={id}>
                      <a href={href({ view: "line", id, pattern: null })}>{lineOf(id).name}</a>
                      <small>{number.format(trips)} sefer</small>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="chips open">
                  {(opened === g ? lines : lines.slice(0, LINES)).map(([id, trips]) => (
                    <a
                      key={id}
                      href={href({ view: "line", id, pattern: null })}
                      title={`${lineOf(id).name}, günde ${number.format(trips)} sefer`}
                    >
                      <Badge id={id} />
                    </a>
                  ))}
                  {lines.length > LINES && (
                    <button type="button" className="chip-more" onClick={() => setOpened(opened === g ? null : g)}>
                      {opened === g ? "Daha az" : `${lines.length - LINES} hat daha`}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        ) : (
          <Notice>Bu gün buradan geçen araç yok. Aşağıdan başka gün seçebilirsin.</Notice>
        )}
        <h2>Yakın durak, istasyon ve iskeleler</h2>
        <ul className="rows">
          {around.stops.slice(0, 14).map(({ id, walk }) => {
            const s = index.stopById.get(id);
            return (
              s && (
                <li key={id}>
                  <a className="row" href={href({ view: "stop", id })}>
                    <StopMark kind={s.kind} />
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
