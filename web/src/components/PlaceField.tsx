import { useEffect, useId, useMemo, useState } from "react";
import type { Index } from "../api";
import { kindName, placeKind, placeTitle, searchAreas, type SearchNames, searchStopGroups } from "../format";
import { t, useLang } from "../i18n";
import { useSettings } from "../settings";
import type { LatLon, StopInfo } from "../types";
import { Icon, StopMark } from "./ui";

export type End = "from" | "to";

/** Seçilen noktayı insanın tanıyacağı bir adla anlatır. */
export function describe(at: LatLon | null, index: Index): string {
  if (!at) return "";
  const same = (p: LatLon) => Math.abs(p.lat - at.lat) < 2e-5 && Math.abs(p.lon - at.lon) < 2e-5;
  const place = index.places.find(same);
  if (place) return placeTitle(place);
  let best = Infinity;
  let name = "";
  for (const s of index.stops) {
    const d = Math.hypot((s.lat - at.lat) * 111000, (s.lon - at.lon) * 84000);
    if (d < best) [best, name] = [d, s.name];
  }
  return best < 120 ? name : t("{name} yakını", { name });
}

interface Suggestion {
  key: string;
  name: string;
  detail: string;
  mark: StopInfo["kind"] | "pin" | "locate" | "home" | "work";
  /** Konum istenecekse null; seçilince sorulur. */
  at: LatLon | null;
}

export function PlaceField(props: {
  index: Index;
  names: SearchNames;
  letter: string;
  label: string;
  at: LatLon | null;
  picking: boolean;
  onPicking: () => void;
  onPick: (at: LatLon | null) => void;
}) {
  useLang();
  const id = useId();
  const { index, names, at } = props;
  const { home, work } = useSettings();
  const [text, setText] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [trouble, setTrouble] = useState("");

  const chosen = useMemo(() => {
    const is = (p: LatLon | null) => p && at && Math.abs(p.lat - at.lat) < 2e-5 && Math.abs(p.lon - at.lon) < 2e-5;
    if (is(home)) return `${t("Ev")}, ${home!.name}`;
    if (is(work)) return `${t("İş")}, ${work!.name}`;
    return describe(at, index);
  }, [at, index, home, work]);

  const typed = text != null && text.trim().length > 1;
  const options = useMemo<Suggestion[]>(() => {
    if (!typed) {
      const quick: Suggestion[] = [
        { key: "me", name: t("Konumum"), detail: "", mark: "locate", at: null },
      ];
      if (home) quick.push({ key: "home", name: t("Ev"), detail: home.name, mark: "home", at: home });
      if (work) quick.push({ key: "work", name: t("İş"), detail: work.name, mark: "work", at: work });
      return quick;
    }
    const areas = searchAreas(index.places, names, text!, 5);
    const stops = searchStopGroups(index.stops, names, text!, areas.length ? 5 : 8);
    return [
      ...areas.map((p) => ({ key: p.id, name: p.name, detail: placeKind(p), mark: "pin" as const, at: p })),
      ...stops.map((s) => ({
        key: `${s.name}${s.lat}`,
        name: s.name,
        detail: `${kindName(s.kind)}, ${t("{n} hat", { n: s.lineCount })}`,
        mark: s.kind,
        at: s,
      })),
    ];
  }, [typed, text, index, names, home, work]);
  useEffect(() => setText(null), [at]);

  const close = () => {
    setText(null);
    setFocused(false);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const pick = (i: number) => {
    const s = options[i];
    if (!s) return;
    if (s.at) {
      props.onPick({ lat: s.at.lat, lon: s.at.lon });
      close();
      return;
    }
    setTrouble("");
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        const inside = coords.latitude > 40.7 && coords.latitude < 41.7 && coords.longitude > 27.9 && coords.longitude < 30;
        if (inside) props.onPick({ lat: coords.latitude, lon: coords.longitude });
        else setTrouble(t("Konumun İstanbul dışında görünüyor."));
      },
      () => setTrouble(t("Konum alınamadı. Tarayıcının konum iznini kontrol et.")),
      { timeout: 10_000, maximumAge: 60_000 },
    );
    close();
  };
  const open = focused && (typed || text === "" || text == null);

  return (
    <div className="field" data-picking={props.picking || undefined}>
      <span className="field-mark">{props.letter}</span>
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={t("Mahalle, ilçe veya durak")}
        value={text ?? chosen}
        onFocus={(e) => {
          setFocused(true);
          setActive(typed ? 0 : -1);
          props.onPicking();
          e.target.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setActive(0);
        }}
        onBlur={() =>
          setTimeout(() => {
            setText(null);
            setFocused(false);
          }, 150)
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, options.length - 1));
          else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
          else if (e.key === "Enter") pick(active);
          else if (e.key === "Escape") close();
          else return;
          e.preventDefault();
        }}
      />
      {at && text == null && (
        <button
          type="button"
          className="clear"
          aria-label={t("{label} alanını temizle", { label: props.label })}
          onClick={() => props.onPick(null)}
        >
          <Icon name="close" />
        </button>
      )}
      {open && (
        <ul className="suggestions" role="listbox" id={`${id}-list`}>
          {options.map((s, i) => (
            <li
              key={s.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
            >
              {s.mark === "pin" || s.mark === "locate" || s.mark === "home" || s.mark === "work" ? (
                <span className="area-mark">
                  <Icon name={s.mark === "locate" ? "locate" : s.mark === "home" ? "house" : s.mark === "work" ? "work" : "pin"} />
                </span>
              ) : (
                <StopMark kind={s.mark} />
              )}
              <span>{s.name}</span>
              <small>{s.detail}</small>
            </li>
          ))}
          {!options.length && <li className="none">{t("Bu adda mahalle veya durak yok")}</li>}
          {!typed && !home && !work && (
            <li className="none tip">{t("Bir mahalle veya durağın sayfasından Ev ve İş kaydedebilirsin")}</li>
          )}
        </ul>
      )}
      {trouble && !open && <p className="field-trouble">{trouble}</p>}
    </div>
  );
}
