import { useEffect, useRef, useState } from "react";
import type { Mascot as Life } from "../alive/mascot";
import { STREET_CATS } from "../alive/places";
import { useAlive } from "../alive/state";
import { t, useLang } from "../i18n";
import { useLayout } from "../layout";
import { go } from "../route";
import { Drawer } from "./Sheet";
import { Icon } from "./ui";

/** Saat çubuğunun üstünde yaşayan kedi. Araba sürmenin, oyunların ve şehir turunun tek kapısı odur. */
export function Mascot(props: { onDrive: () => void; onTour: () => void; onHint: () => void }) {
  useLang();
  const { cats, best } = useAlive();
  const phone = useLayout() !== "wide";
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const life = useRef<Life | null>(null);
  const [open, setOpen] = useState(false);
  const place = useRef(0);
  const held = useRef(false);
  held.current = open;

  useEffect(() => {
    let gone = false;
    let limits: [number, number] = [0, 0];
    const measure = () => {
      if (phone) {
        // Panelin sol köşesinde oturur; düğmelere ve yazılara uzanmaz.
        limits = [-14, 34];
        return;
      }
      const dock = document.querySelector(".dock")?.getBoundingClientRect();
      if (!dock) return;
      const credit = document.querySelector(".maplibregl-ctrl-attrib")?.getBoundingClientRect();
      // Kaynak yazısının üstüne basmasın.
      const right = credit && credit.width > 60 ? credit.left - 136 : dock.right - 150;
      limits = [dock.left, Math.max(dock.left + 4, right)];
      box.current?.style.setProperty("bottom", `${innerHeight - dock.top - 5}px`);
    };
    measure();
    const again = setInterval(measure, 700);
    addEventListener("resize", measure);
    import("../alive/mascot").then(({ startMascot }) => {
      if (gone || !canvas.current) return;
      life.current = startMascot(canvas.current, {
        range: () => limits,
        onMove: (x) => {
          place.current = x;
          if (box.current) box.current.style.transform = `translateX(${x.toFixed(1)}px)`;
        },
        onMood: (mood) => box.current && (box.current.dataset.mood = mood),
        held: () => held.current,
      });
      box.current!.dataset.ready = "true";
    }, () => {});
    return () => {
      gone = true;
      clearInterval(again);
      removeEventListener("resize", measure);
      life.current?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!open || phone) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", away);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("pointerdown", away);
      removeEventListener("keydown", key);
    };
  }, [open, phone]);

  const pick = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const all = cats.length >= STREET_CATS.length;
  const items = (
    <>
      <button type="button" role="menuitem" onClick={pick(props.onDrive)}>
        <Icon name="car" />
        <span>
          {t("Direksiyona geç")}
          <small>{t("Araba, otobüs, metro, vapur: hepsini sen sür")}</small>
        </span>
      </button>
      <button type="button" role="menuitem" onClick={pick(() => go({ view: "game" }))}>
        <Icon name="quiz" />
        <span>
          {t("Hangi hat bu?")}
          <small>{best ? t("Rotaya bak, hattı bil. Rekorun {n}/8", { n: best }) : t("Rotaya bak, hattı bil")}</small>
        </span>
      </button>
      <button type="button" role="menuitem" onClick={pick(props.onTour)}>
        <Icon name="tour" />
        <span>
          {t("Şehir turu")}
          <small>{t("Simge yapıların üstünden uç")}</small>
        </span>
      </button>
      <button type="button" role="menuitem" onClick={pick(props.onHint)}>
        <Icon name="paw" />
        <span>
          {t("Kedi avı")}
          <small>
            {all ? t("12 kedinin hepsini buldun!") : t("{n}/12 bulundu. İpucu için dokun", { n: cats.length })}
          </small>
        </span>
      </button>
    </>
  );
  return (
    <div ref={box} className="mascot" data-open={open || undefined}>
      {open && phone && (
        <Drawer title={t("Kediyle oyna")} kind="cat" onClose={() => setOpen(false)}>
          <div className="mascot-items">{items}</div>
        </Drawer>
      )}
      {open && !phone && (
        <div
          className="mascot-menu"
          role="menu"
          aria-label={t("Eğlence")}
          // Dar ekranda menü kenardan taşmasın.
          style={{ left: Math.max(12 - place.current, Math.min(12, innerWidth - 328 - place.current)) }}
        >
          {items}
        </div>
      )}
      <button
        type="button"
        className="mascot-cat"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Kedi: araba sür, oyunlar ve şehir turu")}
        onClick={() => {
          life.current?.stroke();
          setOpen(!open);
        }}
      >
        <canvas ref={canvas} width={132} height={112} />
      </button>
      <i className="mascot-zzz" aria-hidden="true">
        <b>z</b>
        <b>z</b>
        <b>z</b>
      </i>
    </div>
  );
}
