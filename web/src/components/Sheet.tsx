import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBack } from "../back";
import { t, useLang } from "../i18n";
import { useLayout } from "../layout";
import { Icon } from "./ui";

/** Alttan çekilen panelin durakları: kenarda, yarıda, tam açık. */
export type Snap = "peek" | "half" | "full";

/** Alt çubuğun ve haritada açık kalan üst şeridin boyu. */
const BAR = 56;
const TOP = 56;

interface View {
  open: Snap;
  /** "auto": içerikte `data-peek` ile işaretli parçanın altına kadar. */
  peek: number | "auto";
  half: ((tall: number) => number) | null;
  bar: number;
}
const share = (k: number, min = 0) => (tall: number) => Math.max(min, tall * k);
const VIEWS = {
  idle: { open: "peek", peek: "auto", half: share(0.6), bar: BAR },
  ends: { open: "peek", peek: "auto", half: null, bar: 0 },
  plan: { open: "half", peek: 146, half: share(0.45, 330), bar: 0 },
  home: { open: "half", peek: 82, half: share(0.5), bar: BAR },
  explore: { open: "half", peek: 82, half: share(0.55), bar: BAR },
  line: { open: "half", peek: 104, half: share(0.38, 316), bar: 0 },
  stop: { open: "half", peek: 88, half: share(0.45, 316), bar: 0 },
  place: { open: "half", peek: 78, half: share(0.45, 316), bar: 68 },
  trail: { open: "half", peek: 88, half: share(0.45, 316), bar: 0 },
  reach: { open: "half", peek: 92, half: share(0.38, 316), bar: 0 },
  game: { open: "half", peek: 92, half: share(0.5, 390), bar: 0 },
} satisfies Record<string, View>;
export type SheetView = keyof typeof VIEWS;

/** Geri dönünce liste bırakıldığı gibi durur. */
const kept = new Map<string, { snap: Snap; scroll: number }>();
const scroller = (panel: HTMLElement) => panel.querySelector<HTMLElement>(".scroll, .game");

export interface Sheet {
  panel: RefObject<HTMLElement | null>;
  riders: RefObject<HTMLDivElement | null>;
  on: boolean;
  snap: Snap;
  set: (snap: Snap) => void;
  /** Haritaya dokunulunca panel kenara çekilir. */
  collapse: () => void;
}

/**
 * Telefonda paneli parmakla sürüklenen bir yaprak yapar. Yalnızca `transform` değişir;
 * harita payı sürükleme bitince bildirilir ki 3D sahne takılmasın.
 */
export function useSheet(view: SheetView, id: string, ready: boolean, onSettle: (visible: number, snap: Snap) => void): Sheet {
  const on = useLayout() === "sheet";
  const panel = useRef<HTMLElement>(null);
  const riders = useRef<HTMLDivElement>(null);
  const at = `${view}|${id}`;
  const [state, setState] = useState<{ at: string; snap: Snap }>({ at: "", snap: "peek" });
  const snap = state.at === at ? state.snap : (kept.get(at)?.snap ?? VIEWS[view].open);
  const live = useRef({ at, view, snap, y: 0, onSettle });
  Object.assign(live.current, { at, view, snap, onSettle });

  const set = (next: Snap) => {
    const { at } = live.current;
    kept.set(at, { snap: next, scroll: kept.get(at)?.scroll ?? 0 });
    setState({ at, snap: next });
  };

  /** Her durakta ekranda görünen yükseklik. */
  const heights = () => {
    const css = getComputedStyle(document.documentElement);
    const safe = (side: string) => parseFloat(css.getPropertyValue(`--safe-${side}`)) || 0;
    const screen = document.documentElement.clientHeight;
    const tall = screen - safe("t") - TOP;
    const { peek, half, bar } = VIEWS[live.current.view] as View;
    const foot = bar + safe("b");
    const mark = panel.current?.querySelector("[data-peek]");
    const auto = mark ? mark.getBoundingClientRect().bottom - panel.current!.getBoundingClientRect().top : 120;
    const low = Math.min(tall, (peek === "auto" ? auto : peek) + foot);
    return { tall, peek: low, half: half ? Math.min(tall, Math.max(low, half(screen) + safe("b"))) : null, full: tall };
  };
  const shift = (y: number) => {
    live.current.y = y;
    for (const box of [panel.current, riders.current]) if (box) box.style.transform = `translate3d(0, ${y}px, 0)`;
  };
  const rest = () => {
    const h = heights();
    const visible = h[live.current.snap] ?? h.peek;
    shift(h.tall - visible);
    live.current.onSettle(visible, live.current.snap);
  };

  useLayoutEffect(() => {
    if (!on) {
      for (const box of [panel.current, riders.current]) if (box) box.style.transform = "";
      return;
    }
    rest();
    const mark = panel.current!.querySelector("[data-peek]");
    const watch = new ResizeObserver(rest);
    if (mark) watch.observe(mark);
    addEventListener("resize", rest);
    return () => {
      watch.disconnect();
      removeEventListener("resize", rest);
    };
  }, [on, at, snap, ready]);

  // Liste bırakıldığı yerden sürer; sayfadan çıkarken yeri saklanır.
  useEffect(() => {
    const box = panel.current && scroller(panel.current);
    if (!box) return;
    const before = kept.get(at)?.scroll ?? 0;
    if (before) box.scrollTop = before;
    const save = () => kept.set(at, { snap: live.current.at === at ? live.current.snap : VIEWS[view].open, scroll: box.scrollTop });
    box.addEventListener("scroll", save, { passive: true });
    return () => box.removeEventListener("scroll", save);
  }, [at, ready]);

  useEffect(() => {
    if (!on) return;
    const box = panel.current!;
    let grab: { x: number; y: number; from: number; list: HTMLElement | null; moving: boolean; trail: [number, number][] } | null = null;

    const begin = (x: number, y: number, target: Element) => {
      grab = target.closest("input, select, .showcase canvas")
        ? null
        : { x, y, from: live.current.y, list: target.closest<HTMLElement>(".scroll, .game"), moving: false, trail: [] };
    };
    /** Paneli sürüklüyorsa doğru döner; dokunuş listeye aitse karışmaz. */
    const drag = (x: number, y: number): boolean => {
      if (!grab) return false;
      if (!grab.moving) {
        const [dx, dy] = [x - grab.x, y - grab.y];
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return false;
        const scrolls = live.current.snap === "full" && grab.list && (dy < 0 || grab.list.scrollTop > 0);
        if (Math.abs(dx) > Math.abs(dy) || scrolls) {
          grab = null;
          return false;
        }
        grab.moving = true;
        grab.y = y;
        document.documentElement.dataset.dragging = "true";
      }
      const h = heights();
      const [top, low] = [h.tall - (h.half ? h.full : h.peek), h.tall - h.peek];
      const raw = grab.from + y - grab.y;
      // Uçlarda lastik gibi direnir.
      shift(raw < top ? top - (top - raw) * 0.2 : raw > low ? low + (raw - low) * 0.35 : raw);
      grab.trail.push([performance.now(), y]);
      if (grab.trail.length > 5) grab.trail.shift();
      return true;
    };
    const drop = () => {
      delete document.documentElement.dataset.dragging;
      if (!grab?.moving) return (grab = null);
      const [first, last] = [grab.trail[0], grab.trail[grab.trail.length - 1]];
      const speed = performance.now() - last[0] > 90 || last[0] === first[0] ? 0 : (last[1] - first[1]) / (last[0] - first[0]);
      grab = null;
      const h = heights();
      const goal = live.current.y + speed * 190;
      const stops: [Snap, number][] = [["peek", h.tall - h.peek]];
      if (h.half) stops.push(["half", h.tall - h.half], ["full", 0]);
      const [next] = stops.reduce((a, b) => (Math.abs(b[1] - goal) < Math.abs(a[1] - goal) ? b : a));
      if (next === live.current.snap) rest();
      else set(next);
      return null;
    };

    const touchstart = (e: TouchEvent) => (e.touches.length === 1 ? begin(e.touches[0].clientX, e.touches[0].clientY, e.target as Element) : drop());
    const touchmove = (e: TouchEvent) => drag(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable && e.preventDefault();
    // Dar masaüstü penceresinde fare de sürükler; bırakınca altındaki bağlantı açılmasın.
    let held = false;
    let moved = false;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button) return;
      held = true;
      moved = false;
      begin(e.clientX, e.clientY, e.target as Element);
    };
    const move = (e: PointerEvent) => held && drag(e.clientX, e.clientY) && (moved = true);
    const up = () => {
      if (held) drop();
      held = false;
    };
    const click = (e: MouseEvent) => {
      if (!moved) return;
      moved = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const { snap } = live.current;
      if (snap !== "full" && e.deltaY > 0) set(snap === "peek" && heights().half ? "half" : "full");
    };
    // Klavyeyle gezerken ekranın altında kalan öğeye panel açılır.
    const focus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (target.matches(":focus-visible") && target.getBoundingClientRect().bottom > innerHeight - BAR && heights().half) set("full");
    };
    box.addEventListener("touchstart", touchstart, { passive: true });
    box.addEventListener("touchmove", touchmove, { passive: false });
    box.addEventListener("touchend", drop);
    box.addEventListener("touchcancel", drop);
    box.addEventListener("pointerdown", down);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    box.addEventListener("click", click, true);
    box.addEventListener("wheel", wheel, { passive: true });
    box.addEventListener("focusin", focus);
    return () => {
      drop();
      box.removeEventListener("touchstart", touchstart);
      box.removeEventListener("touchmove", touchmove);
      box.removeEventListener("touchend", drop);
      box.removeEventListener("touchcancel", drop);
      box.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      box.removeEventListener("click", click, true);
      box.removeEventListener("wheel", wheel);
      box.removeEventListener("focusin", focus);
    };
  }, [on]);

  // Tam açıkken "geri" önce yarıya indirir. Bağlantıya dokunulduysa zaten başka sayfaya geçiliyordur.
  const hash = useRef("");
  hash.current = snap === "full" ? hash.current || location.hash : "";
  useBack(on && snap === "full", () => location.hash === hash.current && set("half"));

  return { panel, riders, on, snap, set, collapse: () => live.current.view !== "ends" && live.current.snap !== "peek" && set("peek") };
}

export function Grip({ sheet }: { sheet: Sheet }) {
  useLang();
  if (!sheet.on) return null;
  return (
    <button
      type="button"
      className="grip"
      aria-label={sheet.snap === "full" ? t("Paneli küçült") : t("Paneli büyüt")}
      onClick={() => sheet.set(sheet.snap === "half" ? "full" : "half")}
    />
  );
}

/** Kısa işler için küçük pencere: telefonda alttan çıkar, geniş ekranda harita düğmelerinin yanında durur. */
export function Drawer(props: { title: string; kind?: string; onClose: () => void; children: ReactNode }) {
  useLang();
  const { onClose } = props;
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<number | null>(null);
  useBack(true, onClose);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  const pull = (y: number) => box.current && (box.current.style.translate = y > 0 ? `0 ${y}px` : "");
  return createPortal(
    <div className="drawer-back" data-kind={props.kind} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="drawer" role="dialog" aria-modal="true" aria-label={props.title} tabIndex={-1}>
        <header
          onTouchStart={(e) => (start.current = e.touches[0].clientY)}
          onTouchMove={(e) => start.current != null && pull(e.touches[0].clientY - start.current)}
          onTouchEnd={(e) => {
            const far = start.current != null && e.changedTouches[0].clientY - start.current > 60;
            start.current = null;
            if (far) onClose();
            else pull(0);
          }}
        >
          <h2>{props.title}</h2>
          <button type="button" aria-label={t("Kapat")} onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="drawer-body">{props.children}</div>
      </div>
    </div>,
    document.body,
  );
}
