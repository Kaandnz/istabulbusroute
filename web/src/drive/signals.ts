/** Trafik ışıkları: levhadaki lamba da trafik de aynı saate bakar. Three.js gerektirmez. */
import type { GroundTile } from "./ground.ts";

/** Işıklar yönlerine göre sırayla yanar; gece yarısından sonra hepsi sarı yanıp söner. */
export function signal(angle: number, time: number, night: boolean): "red" | "amber" | "green" | "off" {
  if (night) return time % 1.2 < 0.6 ? "amber" : "off";
  const t = (time + (Math.abs(Math.cos(angle)) > 0.707 ? 0 : 17)) % 34;
  return t < 13 ? "green" : t < 15.5 ? "amber" : "red";
}

/** Karodaki ışıklı yol uçları: `çizgi * 2 + uç` → kavşağın yarıçapı. */
const books = new WeakMap<GroundTile, Map<number, number>>();
export function lightAt(tile: GroundTile, key: number): number | undefined {
  let book = books.get(tile);
  if (!book) {
    book = new Map();
    for (let i = 0; i < tile.signals.length; i += 2) book.set(tile.signals[i], tile.signals[i + 1]);
    books.set(tile, book);
  }
  return book.get(key);
}
