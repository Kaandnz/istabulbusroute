import { useState } from "react";
import { alive, useAlive } from "../alive/state";
import type { Alive } from "../alive/state";
import { clock } from "../clock";
import { hhmm, serviceName, useClock } from "../format";
import { getLang, setLang, t, useLang } from "../i18n";
import { href, type Route } from "../route";
import type { Meta } from "../types";
import { DataNote } from "./HomePanel";
import { Drawer } from "./Sheet";
import { Icon, ModeToggles, Segmented } from "./ui";

const TABS = [
  ["plan", "Yol tarifi", "journey", { view: "plan", from: null, to: null }],
  ["home", "Hatlar", "lines", { view: "home" }],
  ["explore", "Gezi", "explore", { view: "explore", trail: null }],
] as const;

/** Üç bölüm: geniş ekranda panelin tepesinde, telefonda ekranın altında. */
export function Tabs({ view }: { view: Route["view"] }) {
  useLang();
  return (
    <nav className="tabs" aria-label={t("Bölümler")}>
      {TABS.map(([id, name, icon, to]) => (
        <a key={id} href={href(to)} aria-current={view === id ? "page" : undefined}>
          <Icon name={icon} />
          {t(name)}
        </a>
      ))}
    </nav>
  );
}

/** Telefonda saat tek bir haptır; dokununca günün saati açılır. */
export function ClockPill({ onOpen }: { onOpen: () => void }) {
  useLang();
  const { live, service } = useClock();
  const today = clock.today();
  return (
    <div className="clock-pill" data-live={live}>
      <button type="button" aria-label={t("Saati ve günü değiştir")} onClick={onOpen}>
        <Icon name="clock" />
        <time>{hhmm(clock.now())}</time>
        {service !== today && <span>{serviceName(service)}</span>}
      </button>
      {!live && (
        <button type="button" onClick={() => clock.goLive()}>
          {t("Şimdiye dön")}
        </button>
      )}
    </div>
  );
}

/** Manzara ile bütün hatların tepeden görünüşü arasında geçer. */
export function Overview({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  useLang();
  return (
    <div className="clock-pill overview">
      <button type="button" aria-pressed={on} onClick={() => onChange(!on)}>
        <Icon name={on ? "explore" : "lines"} />
        {t(on ? "Manzaraya dön" : "Tüm ulaşımları gör")}
      </button>
    </div>
  );
}

const Switch = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <button type="button" className="switch" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
    <span>{label}</span>
    <i />
  </button>
);

/** Haritada ne görüneceği; dil ve veri kaynağı da burada durur. */
export function Layers(props: { meta: Meta | null; tilted: () => boolean; onTilt: () => void; onClose: () => void }) {
  useLang();
  const { on, sky } = useAlive();
  const [tilted, setTilted] = useState(props.tilted);
  return (
    <Drawer title={t("Haritada göster")} kind="layers" onClose={props.onClose}>
      <ModeToggles />
      <Switch
        label={t("Eğik bakış (3B)")}
        on={tilted}
        onChange={(next) => {
          setTilted(next);
          props.onTilt();
        }}
      />
      <Switch label={t("Canlı şehir")} on={on} onChange={(next) => alive.set({ on: next })} />
      {on && (
        <div className="layer-row">
          <span>{t("Hava")}</span>
          <Segmented<Alive["sky"]>
            label={t("Hava")}
            value={sky}
            onChange={(next) => alive.set({ sky: next })}
            options={[
              { value: "real", label: t("Gerçek") },
              { value: "clear", label: t("Açık") },
              { value: "rain", label: t("Yağmur") },
              { value: "snow", label: t("Kar") },
              { value: "fog", label: t("Sis") },
            ]}
          />
        </div>
      )}
      <div className="layer-row">
        <span>{t("Dil")}</span>
        <Segmented<"tr" | "en">
          label={t("Dil")}
          value={getLang()}
          onChange={setLang}
          options={[
            { value: "tr", label: "Türkçe" },
            { value: "en", label: "English" },
          ]}
        />
      </div>
      {props.meta && <DataNote meta={props.meta} />}
    </Drawer>
  );
}
