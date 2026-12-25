import { t, useLang } from "../i18n";
import { Icon } from "./ui";

/** Açılışın sonunda ekranda kalanlar: soru ve bütün hatları tepeden gösteren düğme. */
export function Where({ onOpen, onAll }: { onOpen: () => void; onAll: () => void }) {
  useLang();
  return (
    <>
      <button type="button" className="where" onClick={onOpen}>
        <Icon name="search" />
        {t("Nereye gidiyorsun?")}
      </button>
      <button type="button" className="where where-all" onClick={onAll}>
        <Icon name="lines" />
        {t("Tüm ulaşımları gör")}
      </button>
    </>
  );
}
