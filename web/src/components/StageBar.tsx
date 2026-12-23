import { useEffect, useRef } from "react";
import { LANDMARKS } from "../alive/places";
import { upper } from "../format";
import { t, useLang } from "../i18n";
import { headTo } from "../me";

function useEscape(leave: () => void) {
  const act = useRef(leave);
  act.current = leave;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && act.current();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
}

/** Şehir turunda bakılan yapının adı. */
export function TourBar({ id, onStop }: { id: string; onStop: () => void }) {
  useLang();
  useEscape(onStop);
  const place = LANDMARKS.find((l) => l.id === id)!;
  return (
    <section className="stage-bar led" aria-label={t("Şehir turu")} aria-live="polite">
      <span className="led-code">{place.year || "★"}</span>
      <p className="stage-text">
        <small>{t(place.district)}</small>
        <span key={id}>{upper(t(place.name))}</span>
      </p>
      <div className="stage-buttons">
        <button
          type="button"
          onClick={() => {
            onStop();
            headTo({ lat: place.lat, lon: place.lon });
          }}
        >
          {t("Buraya git")}
        </button>
        <button type="button" className="stage-leave" onClick={onStop}>
          {t("Kapat")}
        </button>
      </div>
    </section>
  );
}
