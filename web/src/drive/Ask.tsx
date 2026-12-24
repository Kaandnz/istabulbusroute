/** Direksiyondaki kedi sorar: "Nereye gidiyorsun?" Yer söylenince yol çizilir, işaret iner, yola çıkılır. */
import { useEffect, useRef, useState } from "react";
import type { Index } from "../api";
import { Mark, useSuggestions } from "../components/PlaceField";
import { Icon } from "../components/ui";
import { distance, type SearchNames } from "../format";
import { t, useLang } from "../i18n";
import { settings } from "../settings";
import type { LatLon } from "../types";
import { away, nearestFirst } from "./nearest";
import type { Goal } from "./world";

/** Yolun küçük resmi: `d` 100 birimlik kareye sığar. */
export interface Sketch {
  d: string;
  from: [number, number];
  to: [number, number];
  metres: number;
  seconds: number;
}

export function Ask(props: {
  index: Index;
  names: SearchNames;
  /** Arabanın yeri: aynı adlı yerlerden yakındaki öne gelir. */
  from: LatLon;
  goal: Goal | null;
  /** Rota: aranıyorsa `undefined`, yoldan gidilemiyorsa `null`. */
  sketch: Sketch | null | undefined;
  onPick: (goal: Goal | null) => void;
  onGo: () => void;
}) {
  useLang();
  const { goal, sketch } = props;
  const [text, setText] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const { options, busy } = useSuggestions({ index: props.index, names: props.names, letter: "", label: "", placeholder: "", at: null, picking: false, onPicking: () => {}, onPick: () => {}, mine: false, from: props.from }, text, true);
  const typed = text.trim().length > 1;
  const known = options.flatMap((o) => (o.at ? [{ ...o, at: o.at }] : []));
  const places = (typed ? nearestFirst(known, props.from) : known).slice(0, typed ? 7 : 6);
  // Bilgisayarda hemen yazılabilsin; telefonda klavye ancak istenince açılır.
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) box.current?.focus();
  }, [goal]);
  const pick = (o: (typeof places)[number] | undefined) => {
    if (!o) return;
    if (o.mark !== "house" && o.mark !== "work") settings.visit(o.at);
    box.current?.blur();
    props.onPick({ name: o.at.name, lat: o.at.lat, lon: o.at.lon, r: 35 });
  };

  if (goal)
    return (
      <div className="drive-ask" role="dialog" aria-label={goal.name} data-set>
        <div className="drive-sketch" data-wait={sketch === undefined || undefined}>
          {sketch && (
            <svg viewBox="-9 -13 118 122" aria-hidden="true" key={sketch.d}>
              <path d={sketch.d} pathLength={1} />
              <path d={sketch.d} pathLength={1} data-top />
              <circle cx={sketch.from[0]} cy={sketch.from[1]} r="4" />
              <g transform={`translate(${sketch.to[0]} ${sketch.to[1]})`}>
                <path data-pin d="M0 0C-3-6-7-9-7-14a7 7 0 0114 0C7-9 3-6 0 0z" />
              </g>
            </svg>
          )}
        </div>
        <p>
          <b>{goal.name}</b>
          <span role="status">
            {sketch === undefined ? t("Yol bakılıyor…") : sketch ? `${distance(sketch.metres)}, ${t("{n} dk", { n: Math.max(1, Math.round(sketch.seconds / 60)) })}` : t("Oraya yol bulamadım, oku izle.")}
          </span>
        </p>
        <button type="button" className="drive-go" onClick={props.onGo} autoFocus>
          {t("Yola çık")}
        </button>
        <button type="button" className="drive-ask-other" onClick={() => props.onPick(null)}>
          {t("Başka yere gidelim")}
        </button>
      </div>
    );
  return (
    <div className="drive-ask" role="dialog" aria-label={t("Nereye gidiyorsun?")}>
      <h2>{t("Nereye gidiyorsun?")}</h2>
      <label>
        <Icon name="search" />
        <input
          ref={box}
          type="search"
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          placeholder={t("Semt, durak, kafe, müze…")}
          aria-label={t("Nereye gidiyorsun?")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" ? pick(places[0]) : e.key === "Escape" && props.onGo())}
        />
      </label>
      <ul>
        {places.map((o) => (
          <li key={o.key}>
            <button type="button" onClick={() => pick(o)}>
              <Mark s={o} />
              <span>
                {o.name}
                {/* Uzaklık sağda yazar, mekânın ayrıntısında yinelenmez. */}
                {o.detail && <small>{o.venue ? o.detail.replace(/^[\d.,]+ k?m, /, "") : o.detail}</small>}
              </span>
              <em>{distance(Math.round(away(o.at, props.from) / 100) * 100)}</em>
            </button>
          </li>
        ))}
        {!places.length && <li className="none">{busy ? t("Aranıyor…") : t("Bu adda bir yer yok. Yakındaki bir durağı veya mahalleyi yaz.")}</li>}
      </ul>
      <button type="button" className="drive-ask-other" onClick={props.onGo}>
        {t("Bir yere değil, geziyorum")}
      </button>
    </div>
  );
}
