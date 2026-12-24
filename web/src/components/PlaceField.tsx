import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { SIGHTS, spotOf } from "../alive/sights";
import { type Index, warm } from "../api";
import { fold, kindName, pierName, placeKind, placeTitle, score, type SearchNames, searchPlaces } from "../format";
import { t, useLang } from "../i18n";
import { useLayout } from "../layout";
import { lineOf } from "../lines";
import { me, same, useMe } from "../me";
import { go } from "../route";
import { type SavedPlace, settings, useSettings } from "../settings";
import type { LatLon, StopInfo } from "../types";
import { Miniature } from "./Explore";
import { howFar, isVenue, MIN_LETTERS, useVenues, venueAt, venueIcon } from "../venues";
import { SearchScreen } from "./Search";
import { Badge, Icon, StopMark } from "./ui";

export type End = "from" | "to";

/** Seçilen noktayı insanın tanıyacağı bir adla anlatır. */
export function describe(at: LatLon | null, index: Index): string {
  if (!at) return "";
  const { home, work, recent } = settings.get();
  if (same(at, me.get().at)) return t("Konumum");
  if (same(at, home)) return `${t("Ev")}, ${home!.name}`;
  if (same(at, work)) return `${t("İş")}, ${work!.name}`;
  const place = index.places.find((p) => same(p, at));
  if (place) return placeTitle(place);
  const venue = venueAt(at)?.name ?? recent.find((p) => same(p, at))?.name;
  if (venue) return venue;
  // Çevredeki durakların çoğunun taşıdığı ad, en dipteki tek durağın adından daha tanıdıktır.
  const names = new Map<string, { weight: number; near: number }>();
  let closest = { name: "", d: Infinity };
  for (const s of index.stops) {
    const d = Math.hypot((s.lat - at.lat) * 111000, (s.lon - at.lon) * 84000);
    if (d > 300 && d >= closest.d) continue;
    const name = pierName(s.name).replace(/ Peron(lar)?( \d+)?$/, "");
    if (d < closest.d) closest = { name, d };
    if (d > 300) continue;
    const seen = names.get(name) ?? { weight: 0, near: Infinity };
    names.set(name, { weight: seen.weight + 1 / (60 + d), near: Math.min(seen.near, d) });
  }
  const [known, spot] = [...names].sort((x, y) => y[1].weight - x[1].weight)[0] ?? [closest.name, { near: closest.d }];
  return spot.near < 200 ? known : t("{name} yakını", { name: known });
}

interface Suggestion {
  key: string;
  name: string;
  detail: string;
  mark: StopInfo["kind"] | "pin" | "locate" | "house" | "work" | "clock" | "map" | "line" | "sight" | ReturnType<typeof venueIcon>;
  /** Uzun adlı mekânın türü ve semti adının altına yazılır. */
  venue?: boolean;
  /** Seçilince ne olacağı bir yer değilse `act` çalışır. */
  at: SavedPlace | null;
  act?: () => void;
}

const isStop = (mark: Suggestion["mark"]): mark is StopInfo["kind"] => ["bus", "rail", "ferry", "minibus"].includes(mark);
export const Mark = ({ s }: { s: Suggestion }) =>
  s.mark === "line" ? (
    <Badge id={s.key} />
  ) : s.mark === "sight" ? (
    <Miniature id={s.key} />
  ) : isStop(s.mark) ? (
    <StopMark kind={s.mark} />
  ) : (
    <span className="area-mark">
      <Icon name={s.mark} />
    </span>
  );

export interface FieldProps {
  index: Index;
  names: SearchNames;
  letter: string;
  label: string;
  placeholder: string;
  at: LatLon | null;
  picking: boolean;
  /** Nokta haritadan seçilecek. */
  onPicking: () => void;
  onPick: (at: LatLon | null) => void;
  /** Tek alanlı açılış: harf yerine büyüteç, etiket yok. */
  hero?: boolean;
  /** Varış yazılırken konum önerilmez. */
  mine?: boolean;
  /** Öteki uç; konum bilinmiyorsa zincir mağazanın buna yakın şubesi öne gelir. */
  near?: LatLon | null;
  /** Aramanın ortası; verilirse kullanıcının konumundan önce gelir. */
  from?: LatLon;
  /** Doğru olunca arama kendiliğinden açılır: konum alınamadı, nereden çıkıldığı yazılmalı. */
  nudge?: boolean;
}

const POPULAR = ["Taksim", "Kadıköy", "Beşiktaş", "Eminönü"];
/** Herkesin gittiği merkezler; ilk açılışta tek dokunuşluk düğmeler ve boş aramanın önerileri. */
export const popular = (index: Index) => POPULAR.flatMap((name) => index.places.find((p) => p.name === name && p.kind !== "köy" && p.kind !== "mahalle") ?? []);

export function useSuggestions(props: FieldProps, text: string, phone: boolean): { options: Suggestion[]; busy: boolean } {
  const { index, names, mine = true, hero, onPicking } = props;
  const { home, work, recent } = useSettings();
  const { at: mineAt } = useMe();
  const here = props.from ?? mineAt;
  const { list: venues, busy } = useVenues(text, here ?? props.near ?? null);
  const options = useMemo(() => {
    const q = fold(text);
    if (q.length < 2) {
      const quick: Suggestion[] = [];
      if (mine) quick.push({ key: "me", name: t("Konumum"), detail: "", mark: "locate", at: null });
      if (home) quick.push({ key: "home", name: t("Ev"), detail: home.name, mark: "house", at: home });
      if (work) quick.push({ key: "work", name: t("İş"), detail: work.name, mark: "work", at: work });
      for (const p of recent) quick.push({ key: `son${p.name}`, name: p.name, detail: "", mark: "clock", at: p });
      if (phone) {
        quick.push({ key: "map", name: t("Haritadan seç"), detail: "", mark: "map", at: null, act: onPicking });
        const seen = new Set(quick.map((s) => s.at?.name));
        for (const p of popular(index)) if (!seen.has(placeTitle(p))) quick.push({ key: p.id, name: t(p.name), detail: placeKind(p), mark: "pin", at: { name: placeTitle(p), lat: p.lat, lon: p.lon } });
        // Nereye gideceğini bilmeyene fikir: en çok gezilen yerler, maketleriyle.
        if (!mine)
          for (const { id } of SIGHTS.slice(0, 6)) {
            const spot = spotOf(id);
            quick.push({ key: id, name: t(spot.name), detail: t(spot.district), mark: "sight", at: { name: t(spot.name), lat: spot.lat, lon: spot.lon } });
          }
      }
      return quick;
    }
    // "500T" yazan hattı arıyordur; sayfası açılır.
    const lines: Suggestion[] = hero
      ? index.lines
          .filter((l) => score(fold(l.code), q) > (q.length > 2 ? 2 : 3))
          .slice(0, 3)
          .map((l) => ({ key: l.id, name: l.name || lineOf(l.id).name, detail: t("hat"), mark: "line", at: null, act: () => go({ view: "line", id: l.id, pattern: null }) }))
      : [];
    return [
      ...lines,
      ...searchPlaces(index, names, text, venues.length ? (phone ? 6 : 4) : phone ? 12 : 7, venues.slice(0, phone ? 9 : 6)).map((x): Suggestion =>
        "id" in x && isVenue(x.id)
          ? { key: x.id, name: x.name, detail: [howFar(x, here), placeKind(x)].filter(Boolean).join(", "), mark: venueIcon(x.kind), venue: true, at: { name: x.name, lat: x.lat, lon: x.lon } }
          : "id" in x
          ? { key: x.id, name: x.name, detail: placeKind(x), mark: "pin", at: { name: placeTitle(x), lat: x.lat, lon: x.lon } }
          : { key: `${x.name}${x.lat}`, name: x.name, detail: `${kindName(x.kind)}, ${t("{n} hat", { n: x.lineCount })}`, mark: x.kind, at: { name: x.name, lat: x.lat, lon: x.lon } },
      ),
    ];
  }, [text, index, names, home, work, recent, phone, mine, hero, onPicking, venues, here]);
  return { options, busy };
}

const none = (text: string, busy: boolean) =>
  busy || text.trim().length < MIN_LETTERS ? t("Aranıyor…") : t("Bu adda bir yer yok. Yakındaki bir durağı veya mahalleyi yaz.");

/** Öneriyi uygular. Konum burada, kullanıcı seçince istenir. */
async function choose(s: Suggestion | undefined, onPick: (at: LatLon | null) => void) {
  if (!s) return;
  if (s.act) return s.act();
  if (s.at) {
    if (s.mark !== "house" && s.mark !== "work") settings.visit(s.at);
    return onPick({ lat: s.at.lat, lon: s.at.lon });
  }
  const here = await me.ask();
  if (here) onPick(here);
}

const TROUBLE = { denied: "Konum alınamadı. Tarayıcının konum iznini kontrol et.", outside: "Konumun İstanbul dışında görünüyor." };
export const Trouble = ({ children }: { children?: ReactNode }) => {
  const { state } = useMe();
  return state === "denied" || state === "outside" ? <p className="field-trouble">{t(TROUBLE[state])} {children}</p> : null;
};

export function PlaceField(props: FieldProps) {
  return useLayout() === "wide" ? <ComboField {...props} /> : <TapField {...props} />;
}

/** Telefonda alan bir düğmedir; dokununca arama bütün ekrana açılır. */
function TapField(props: FieldProps) {
  useLang();
  const { index, at, hero } = props;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const name = useMemo(() => describe(at, index), [at, index]);
  const { options, busy } = useSuggestions(props, text, true);
  useEffect(() => {
    if (props.nudge) setOpen(true);
  }, [props.nudge]);
  const pick = (s: Suggestion | undefined) => {
    if (!s) return;
    choose(s, props.onPick);
    setOpen(false);
  };
  return (
    <div className="field" data-picking={props.picking || undefined} data-hero={hero || undefined}>
      <button
        type="button"
        className="field-tap"
        onClick={() => {
          setText("");
          // Klavye yalnızca dokunuşla aynı anda odaklanan alanda açılır.
          flushSync(() => setOpen(true));
        }}
      >
        <span className="field-mark">{hero ? <Icon name="search" /> : props.letter}</span>
        {!hero && <small>{props.label}</small>}
        <span className="field-value" data-empty={!at || undefined}>
          {props.picking ? t("Haritada bir yere dokun") : name || props.placeholder}
        </span>
      </button>
      {at && (
        <button type="button" className="clear" aria-label={t("{label} alanını temizle", { label: props.label })} onClick={() => props.onPick(null)}>
          <Icon name="close" />
        </button>
      )}
      {open && (
        <SearchScreen
          placeholder={props.placeholder}
          text={text}
          onText={setText}
          onClose={() => setOpen(false)}
          onKeyDown={(e) => e.key === "Enter" && pick(options[0])}
        >
          {props.nudge && <Trouble>{t("Nereden çıktığını yaz.")}</Trouble>}
          <ul className="suggestions">
            {options.map((s) => (
              <li key={s.key}>
                <button type="button" onClick={() => pick(s)}>
                  <Mark s={s} />
                  <span>
                    {s.name}
                    {s.detail && <small>{s.detail}</small>}
                  </span>
                </button>
              </li>
            ))}
            {!options.length && <li className="none">{none(text, busy)}</li>}
          </ul>
        </SearchScreen>
      )}
    </div>
  );
}

function ComboField(props: FieldProps) {
  useLang();
  const id = useId();
  const { index, at } = props;
  const [text, setText] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const { state } = useMe();
  const { home, work } = useSettings();
  const chosen = useMemo(() => describe(at, index), [at, index, home, work, state]);
  const typed = text != null && text.trim().length > 1;
  const { options, busy } = useSuggestions(props, text ?? "", false);
  useEffect(() => setText(null), [at]);

  const close = () => {
    setText(null);
    setFocused(false);
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const pick = (i: number) => {
    if (!options[i]) return;
    choose(options[i], props.onPick);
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
        placeholder={props.placeholder}
        value={text ?? chosen}
        onFocus={(e) => {
          setFocused(true);
          warm("venues");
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
      {open && (options.length > 0 || typed) && (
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
              <Mark s={s} />
              <span>
                {s.name}
                {s.venue && <small>{s.detail}</small>}
              </span>
              {!s.venue && <small>{s.detail}</small>}
            </li>
          ))}
          {!options.length && <li className="none">{none(text ?? "", busy)}</li>}
        </ul>
      )}
    </div>
  );
}
