/**
 * Geri tuşu önce üstteki katmanı (menü, arama, yolculuk) kapatır, sayfa değişmez.
 * Her açık katmanın geçmişte aynı adresli bir kaydı vardır.
 */
import { useEffect, useRef } from "react";

const open: (() => void)[] = [];
const depth = () => (history.state as { layer?: number } | null)?.layer ?? 0;

let due = 0;
/** Kayıtları açık katmanlarla eşitler. Bir katman kapanıp öbürü açılırsa geçmiş hiç oynamaz. */
function settle(wait = 0) {
  clearTimeout(due);
  due = window.setTimeout(() => {
    const have = depth();
    for (let i = have; i < open.length; i++) history.pushState({ layer: i + 1 }, "");
    if (have > open.length) history.go(open.length - have);
  }, wait);
}

addEventListener("popstate", () => {
  const have = depth();
  if (have < open.length) open.pop()!();
  // Katman açıkken başka sayfaya geçilmişse kaydı geride kalmıştır. Dönülen sayfa katmanı yine açıyorsa
  // (tam açık bırakılan liste) kayıt işe yarar, açmıyorsa atlanır.
  else if (have > open.length) settle(120);
});

export function useBack(active: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return;
    const entry = () => latest.current();
    open.push(entry);
    settle();
    return () => {
      const i = open.indexOf(entry);
      if (i >= 0) open.splice(i, 1);
      settle();
    };
  }, [active]);
}
