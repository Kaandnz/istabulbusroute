import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { warm } from "../api";
import { useBack } from "../back";
import { t, useLang } from "../i18n";
import { Icon } from "./ui";

/** Telefonda arama: alan en üstte, sonuçlar klavyeye kadar bütün ekranı kullanır. */
export function SearchScreen(props: {
  placeholder: string;
  text: string;
  onText: (text: string) => void;
  onClose: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
  children: ReactNode;
}) {
  useLang();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useBack(true, props.onClose);
  // Mekân listesi yalnız arama açılınca iner; ilk harfler yazılırken hazır olur.
  useEffect(() => warm("venues"), []);
  useEffect(() => {
    // iOS'ta klavye sayfayı küçültmez; görünen boy buradan okunur.
    const view = window.visualViewport;
    if (!view) return;
    const fit = () => {
      if (!box.current) return;
      box.current.style.height = `${view.height}px`;
      box.current.style.top = `${view.offsetTop}px`;
    };
    fit();
    view.addEventListener("resize", fit);
    view.addEventListener("scroll", fit);
    return () => {
      view.removeEventListener("resize", fit);
      view.removeEventListener("scroll", fit);
    };
  }, []);
  return createPortal(
    <div ref={box} className="search-screen" role="dialog" aria-modal="true" aria-label={props.placeholder}>
      <div className="search-top">
        <button type="button" aria-label={t("Geri")} onClick={props.onClose}>
          <Icon name="back" />
        </button>
        <input
          ref={input}
          // Dokunuşun içinde açıldığı için telefon klavyesi de birlikte gelir.
          autoFocus
          type="text"
          enterKeyHint="search"
          value={props.text}
          onChange={(e) => props.onText(e.target.value)}
          onKeyDown={(e) => (e.key === "Escape" ? props.onClose() : props.onKeyDown?.(e))}
          placeholder={props.placeholder}
          aria-label={props.placeholder}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {props.text && (
          <button
            type="button"
            aria-label={t("Temizle")}
            onClick={() => {
              props.onText("");
              input.current?.focus();
            }}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      <div className="search-list">{props.children}</div>
    </div>,
    document.body,
  );
}
