/** Direksiyona geçmeden önce: serbest sürüş için araba, görev için araç ve hat seçimi. */
import { useEffect, useMemo, useRef, useState } from "react";
import { type Index, loadAround } from "../api";
import { Badge, GroupIcon, Icon } from "../components/ui";
import { clock } from "../clock";
import { t, useLang } from "../i18n";
import { GROUP_OF, labelOf, lineOf, modeName } from "../lines";
import type { LatLon, LineInfo, Mode } from "../types";
import { type CarId, CARS } from "./garage";
import { rankOf, useRecord } from "./record";
import { CREDITS } from "./records";

const MODES: Mode[] = ["bus", "metro", "ferry", "metrobus", "tram", "dolmus", "minibus", "train", "funicular", "cable"];

export function Chooser(props: {
  index: Index | null;
  at: LatLon;
  touch: boolean;
  tab: "free" | "duty";
  onTab: (tab: "free" | "duty") => void;
  car: CarId;
  paint: number;
  onCar: (id: CarId, paint: number) => void;
  /** Gidilecek yer seçilmişse adı. */
  goal: string | null;
  onGo: () => void;
  onDuty: (line: LineInfo) => void;
  busy: string | null;
}) {
  useLang();
  const { tab, car, paint } = props;
  const row = useRef<HTMLDivElement>(null);
  const spec = CARS.find((c) => c.id === car) ?? CARS[0];
  useEffect(() => {
    row.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [car, tab]);
  return (
    <div className="drive-start" data-tab={tab}>
      <div className="drive-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "free"} onClick={() => props.onTab("free")}>
          {t("Araba sür")}
        </button>
        <button type="button" role="tab" aria-selected={tab === "duty"} onClick={() => props.onTab("duty")}>
          {t("Görev al")}
        </button>
      </div>
      {tab === "free" ? (
        <>
          <div className="drive-cars" ref={row} role="radiogroup" aria-label={t("Arabanı seç")}>
            {CARS.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={c.id === car} onClick={() => props.onCar(c.id, 0)}>
                <b>{t(c.name)}</b>
                <small>{t(c.note)}</small>
              </button>
            ))}
          </div>
          {spec.paints.length > 1 && (
            <div className="drive-paints" role="radiogroup" aria-label={t("Renk")}>
              {spec.paints.map((color, i) => (
                <button key={color} type="button" role="radio" aria-checked={i === paint} aria-label={t("Renk {n}", { n: i + 1 })} style={{ background: color }} onClick={() => props.onCar(car, i)} />
              ))}
            </div>
          )}
          <button type="button" className="drive-go" onClick={props.onGo} autoFocus>
            <Icon name="car" />
            <span>{props.goal ? t("Yola çık") : t("Arabaya bin")}</span>
          </button>
          <p className="drive-help">
            {props.touch ? t("Solda direksiyon, sağda gaz ve fren.") : t("Oklar ya da WASD: sür. Boşluk: el freni. B: arkana bak. C: kamera. H: korna. R: yola dön. U: ekranı temizle. K: kedi.")}
          </p>
          <details className="drive-credits">
            <summary>{t("Kaynaklar")}</summary>
            <ul>
              {CREDITS.map((c) => (
                <li key={c.page}>
                  <a href={c.page} target="_blank" rel="noreferrer">
                    {c.name}
                  </a>
                  <small>
                    {c.by}, {c.licence}
                  </small>
                </li>
              ))}
              <li className="note">{t("Kayıtlar kısaltıldı ve döngüye çevrildi. Klasik sporun motoru ElevenLabs ile üretildi.")}</li>
              <li className="note">{t("Yollar ve binalar: © OpenStreetMap katkıcıları. Yokuşlar: Terrain Tiles (Mapzen, AWS); SRTM ve GMTED2010 (USGS), ETOPO1 (NOAA), EU-DEM (Copernicus).")}</li>
            </ul>
          </details>
        </>
      ) : (
        <Duties index={props.index} at={props.at} onDuty={props.onDuty} busy={props.busy} />
      )}
    </div>
  );
}

function Duties({ index, at, onDuty, busy }: { index: Index | null; at: LatLon; onDuty: (line: LineInfo) => void; busy: string | null }) {
  const record = useRecord();
  const [mode, setMode] = useState<Mode>("bus");
  const [near, setNear] = useState<string[]>([]);
  useEffect(() => {
    if (!index) return;
    const abort = new AbortController();
    loadAround(at, clock.service, abort.signal).then((a) => setNear(a.lines.map(([id]) => id)), () => {});
    return () => abort.abort();
  }, [index]);
  const lines = useMemo(() => {
    if (!index) return [];
    const here = near.map(lineOf).filter((l) => l.mode === mode);
    const rest = index.lines.filter((l) => l.mode === mode && !near.includes(l.id)).sort((a, b) => b.weekdayTrips - a.weekdayTrips);
    return [...here, ...rest].filter((l) => l.weekdayTrips > 0 || mode === "cable").slice(0, 12);
  }, [index, mode, near]);
  const rank = rankOf(record.stars);
  return (
    <div className="drive-duties">
      <p className="drive-rank">
        <b>{t(rank.name)}</b>
        <span>{record.shifts ? t("{n} sefer, {m} yolcu taşıdın", { n: record.shifts, m: record.carried }) : t("Gerçek hatlarda durak durak yolcu taşı.")}</span>
      </p>
      <div className="drive-modes" role="radiogroup" aria-label={t("Araç")}>
        {MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={m === mode} data-group={GROUP_OF[m]} onClick={() => setMode(m)}>
            <GroupIcon group={GROUP_OF[m]} />
            {modeName(m)}
          </button>
        ))}
      </div>
      <ul className="drive-lines">
        {!index && <li className="hint">{t("Hatlar yükleniyor…")}</li>}
        {lines.map((l) => (
          <li key={l.id}>
            <button type="button" disabled={busy !== null} data-busy={busy === l.id || undefined} onClick={() => onDuty(l)}>
              <Badge id={l.id} />
              <span>{l.name || labelOf(l)}</span>
              <Icon name="next" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
