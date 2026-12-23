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
    // Akşam güneş batmadan az önce, sabah doğar doğmaz: iki açılışta da güneş görünür, gece görünmez.
    if ((here >= 5 && later < 5) || (here <= -0.6 && later > -0.6)) return wrap(now - back + (here < 0 ? 120 : 0));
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

/** Çekimin başındaki görüş açısı ve ufkun ekrandaki yeri; ilk karedeki siluet de buna göre durur. */
export const WIDE = 60;
export const START_PITCH = 84.5;
export const HORIZON = 0.5 - (Math.tan(((90 - START_PITCH) * Math.PI) / 180) / Math.tan((WIDE * Math.PI) / 360)) / 2;

/** Güneşin çekimin ilk karesindeki yeri, ekranın oranı olarak. */
export function sunSpot(t: number, wide: number, tall: number, date = new Date()): { x: number; y: number } {
  const { altitude, azimuth } = sunAt(t, date);
  const lens = (tall / 2) / Math.tan((WIDE * Math.PI) / 360);
  const turn = ((azimuth - facing(t, date)) * Math.PI) / 180;
  return { x: 0.5 + (Math.tan(turn) * lens) / wide, y: HORIZON - (Math.tan((altitude * 0.62 * Math.PI) / 180) * lens) / tall };
}
/** Çekim güneşe karşı başlar; güneş kadrajın az solunda kalır. */
export const facing = (t: number, date = new Date()): number => sunAt(t, date).azimuth + (sunAt(t, date).azimuth > 180 ? 3 : 4);
