import { t, useLang } from "../i18n";
import { Icon } from "./ui";

/** Açılışın sonunda ekranda kalan tek soru. */
export function Where({ onOpen }: { onOpen: () => void }) {
  useLang();
  return (
    <button type="button" className="where" onClick={onOpen}>
      <Icon name="search" />
      {t("Nereye gidiyorsun?")}
    </button>
  );
}
