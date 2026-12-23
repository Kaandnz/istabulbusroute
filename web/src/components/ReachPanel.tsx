import { useMemo } from "react";
import type { Index } from "../api";
import { clock } from "../clock";
import { hhmm, minutes, type SearchNames, serviceName, useClock } from "../format";
import { getLang, lower, t, useLang } from "../i18n";
import { BAND_COLORS, BANDS, type ReachField, secondsAt } from "../map/reach";
import { go, href } from "../route";
import type { LatLon } from "../types";
import { PlaceField } from "./PlaceField";
import { Icon, ModeToggles, Notice } from "./ui";

/** Bir noktadan 15, 30, 45 ve 60 dakikada varılan yerler. */
export function ReachPanel(props: {
  index: Index;
  names: SearchNames;
  at: LatLon | null;
  field: ReachField | null;
  failed: boolean;
  picking: boolean;
  onPicking: () => void;
}) {
  useLang();
  const { index, at, field } = props;
  const { service } = useClock();
  const now = clock.now();

  const found = useMemo(() => {
    if (!field) return null;
    const places = index.places.map((p) => ({ p, s: secondsAt(field, p) })).filter((x) => x.s <= 3600);
    return {
      counts: BANDS.map((b) => places.filter((x) => x.p.kind !== "ilçe" && x.s <= b * 60).length),
      districts: places.filter((x) => x.p.kind === "ilçe").sort((a, b) => a.s - b.s),
    };
  }, [field, index]);

  return (
    <>
      <div className="plan-head reach-head">
        <h1>{t("1 saatte nerelere gidebilirim?")}</h1>
        <PlaceField
          index={index}
          names={props.names}
          letter="A"
          label={t("Nereden")}
          placeholder={t("Nereden çıkıyorsun?")}
          at={at}
          picking={props.picking}
          onPicking={props.onPicking}
          onPick={(p) => go({ view: "reach", at: p }, true)}
        />
        <ModeToggles compact />
      </div>
      {!at ? (
        <p className="hint pad">
          {t("Bir yer yaz veya haritaya dokun. Oradan bir saat içinde nerelere varabileceğin renk renk yayılır.")}
        </p>
      ) : props.failed ? (
        <Notice>{t("Hesaplanamadı. Bağlantını kontrol edip tekrar dene.")}</Notice>
      ) : !found ? (
        <p className="hint pad">{t("Hesaplanıyor…")}</p>
      ) : (
        <div className="scroll">
          <h2>
            {t("{time} çıkışla, {day}", { time: hhmm(now), day: lower(serviceName(service)) })}
          </h2>
          <ul className="bands-key">
            {BANDS.map((b, i) => (
              <li key={b}>
                <i style={{ "--day": BAND_COLORS.day[i], "--night": BAND_COLORS.night[i] } as React.CSSProperties} className="themed" />
                <span>{t("{n} dakika içinde", { n: b })}</span>
                <b>{t("{n} mahalle", { n: found.counts[i].toLocaleString(getLang()) })}</b>
              </li>
            ))}
          </ul>
          <p className="hint">{t("Saati değiştir: aynı yerden gece ve gündüz ne kadar farklı, gör.")}</p>
          <h2>{t("Varılan ilçe merkezleri")}</h2>
          <ul className="rows">
            {found.districts.map(({ p, s }) => (
              <li key={p.id}>
                <a className="row" href={href({ view: "plan", from: at, to: p })}>
                  <span className="area-mark">
                    <Icon name="pin" />
                  </span>
                  <span className="row-main">{p.name}</span>
                  <span className="row-side">{t("{n} dk", { n: minutes(s) })}</span>
                </a>
              </li>
            ))}
          </ul>
          {!found.districts.length && <Notice>{t("Bu saatte bir saat içinde hiçbir ilçe merkezine varılamıyor.")}</Notice>}
        </div>
      )}
    </>
  );
}
