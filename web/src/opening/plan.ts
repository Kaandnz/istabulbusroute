/** Açılışın ne olacağı: tam, kısa, hareketsiz ya da hiç. Sayfanın ilk satırında çalışır, başka hiçbir şeyi beklemez. */
import { sunAt } from "../map/sun";

export type OpeningKind = "full" | "short" | "still" | "none";
export interface OpeningPlan {
  kind: OpeningKind;
  /** Günün saniyesi: şu an ve canlandırmanın başladığı an. */
  now: number;
  from: number;
  /** İlk karenin zamanı, `performance.now()`. */
  begun: number;
}

const DAY = 86400;
const wrap = (t: number) => ((t % DAY) + DAY) % DAY;

/** Son gün batımının ya da gün doğumunun az öncesi. */
export function lastTurn(now: number, date = new Date()): number {
  const height = (t: number) => sunAt(wrap(t), date).altitude;
  let later = height(now);
  for (let back = 120; back < 17 * 3600; back += 120) {
    const here = height(now - back);
    if ((here >= 5 && later < 5) || (here <= -5 && later > -5)) return wrap(now - back);
    later = here;
  }
  return wrap(now - 3600);
}

/** Alacakaranlık ağır, sonrası hızlı akar: `k` 0..1, sonuç başlangıçtan bu yana geçen saniye. */
export function flow(k: number, span: number): number {
  const ease = (x: number) => x * x * (3 - 2 * x);
  const dusk = 3600;
  if (span <= dusk * 1.3) return span * ease(k);
  const turn = 0.56;
  if (k < turn) return dusk * (k / turn);
  const u = (k - turn) / (1 - turn);
  // İkinci bölüm birincinin hızıyla başlar, sonunda durulur.
  const start = ((dusk / turn) * (1 - turn)) / (span - dusk);
  return dusk + (span - dusk) * Math.min(1, start * u * (1 - u) ** 2 + ease(u));
}

/** Boş açılış ekranı mı; hat, durak ya da yolculuk bağlantısıyla gelen beklemez. */
export const isFront = (hash: string) => ["", "#", "#/", "#/yol/-/-"].includes(hash);
