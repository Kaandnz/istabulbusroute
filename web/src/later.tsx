/** Kodu ilk açılışta inen ekranlar. İnternet yokken ya da yeni sürüm yayınlanmışken inemezse uygulama boş kalmaz. */
import { type ComponentType, lazy } from "react";
import { Icon } from "./components/ui";
import { t } from "./i18n";

const Missing = ({ onClose }: { onClose?: () => void }) => (
  <section className="missing" role="alert">
    <p>{t("Bu ekran açılamadı. İnternetini kontrol edip yeniden dene.")}</p>
    <button type="button" className="primary" onClick={() => location.reload()}>
      <Icon name="swap" />
      {t("Yeniden dene")}
    </button>
    {onClose && (
      <button type="button" className="quiet" onClick={onClose}>
        {t("Kapat")}
      </button>
    )}
  </section>
);

export function later<P extends object>(load: () => Promise<ComponentType<P>>) {
  const Screen = lazy(() => load().then((made) => ({ default: made }), () => ({ default: Missing as unknown as ComponentType<P> })));
  /** Gerekeceği anlaşılınca önden indirir; çevrimdışı kalınsa da açılır. */
  return { Screen, warm: () => void load().catch(() => {}) };
}
