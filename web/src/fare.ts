/** Yolculuk ücreti: İBB'nin yayımladığı elektronik bilet tarifesine göre. */
import { fold } from "./format";
import { lineOf } from "./lines";
import type { Journey, PlanLeg, PlanOption } from "./types";

export type Card = "full" | "student" | "social";
const COLUMN: Record<Card, number> = { full: 0, student: 1, social: 2 };

type Prices = [full: number, student: number, social: number];
/** [en çok durak sayısı, tam, öğrenci, sosyal] */
type Band = [limit: number, ...Prices];

export interface Fares {
  source: string;
  validFrom: string;
  /** İlk biniş ve sırayla aktarmalar. */
  base: Prices[];
  ferryTransfer: Prices[];
  metrobus: Band[];
  marmaray: Band[];
  m11: Band[];
  ferry: [name: string, ...Prices][];
  islands: Prices;
  sirkeciHarem: Prices;
  dolmus: Record<string, number>;
  minibus: [km: number, price: number][];
  minibusPerKm: number;
  minibusStudent: number;
  special: Record<string, Prices>;
  regionalMax: Record<string, Prices>;
}

export interface Fare {
  total: number;
  /** Tarifede bulunamayan vapur gibi eksik kalan parça var; tutar en az budur. */
  partial: boolean;
  /** Bölgesel hatta binilen yere göre değişir; tutar en çok budur. */
  upTo: boolean;
}

const ISLANDS = ["buyukada", "heybeliada", "burgazada", "kinaliada"];
const TRANSFER_WINDOW = 120 * 60;

const banded = (bands: Band[], stops: number, column: number) =>
  (bands.find(([limit]) => stops <= limit) ?? bands[bands.length - 1])[column + 1] as number;

function ferryPrice(fares: Fares, leg: PlanLeg, column: number): number | null {
  const [a, b] = [fold(leg.board.name), fold(leg.alight.name)];
  if (ISLANDS.some((x) => a.includes(x) || b.includes(x))) return fares.islands[column];
  if ([a, b].some((x) => x.includes("harem"))) return fares.sirkeciHarem[column];
  // "Eminönü-Kadıköy İskelesi" gibi adlarda iskelenin yeri baştaki addır.
  const at = (name: string) => name.replace(/^yeni /, "").split(/[\s-]/)[0];
  for (const [name, ...prices] of fares.ferry) {
    const calls = fold(name).split(/\s*[-–]\s*/);
    const has = (x: string) => calls.some((c) => c.startsWith(x.slice(0, 7)) || x.startsWith(c.split(/[ .]/)[0]));
    if (has(at(a)) && has(at(b))) return (prices as Prices)[column];
  }
  return null;
}

export function fareOf(fares: Fares, option: PlanOption, journey: Journey, card: Card): Fare {
  const column = COLUMN[card];
  let total = 0;
  let partial = false;
  let upTo = false;
  let boardings = 0; // aktarma sayılan kart basışları
  let first = 0;
  option.legs.forEach((leg, i) => {
    const line = lineOf(leg.line);
    const at = journey.times[i * 2];
    if (boardings === 0) first = at;
    const transfer = boardings > 0 && at - first <= TRANSFER_WINDOW ? boardings : 0;
    const step = (rows: Prices[], n: number) => rows[Math.min(n, rows.length - 1)][column];

    if (line.mode === "dolmus") {
      // Dolmuşta kart ve öğrenci indirimi yok.
      const price = fares.dolmus[line.code];
      if (price) total += price;
      else partial = true;
      return;
    }
    if (line.mode === "minibus") {
      const km = leg.distance / 1000;
      const [lastKm, lastPrice] = fares.minibus[fares.minibus.length - 1];
      const row = fares.minibus.find(([limit]) => km <= limit);
      if (card === "student") total += fares.minibusStudent;
      else total += row ? row[1] : lastPrice + Math.ceil(km - lastKm) * fares.minibusPerKm;
      return;
    }
    boardings++;
    if (line.mode === "metrobus") total += banded(fares.metrobus, leg.stopCount, column);
    else if (line.mode === "train") total += banded(fares.marmaray, leg.stopCount, column);
    else if (line.id === "metro:M11") total += banded(fares.m11, leg.stopCount, column);
    else if (line.mode === "ferry") {
      const price = ferryPrice(fares, leg, column);
      if (price == null) partial = true;
      else total += transfer && price < 150 ? step(fares.ferryTransfer, transfer - 1) : price;
    } else if (fares.special[line.code] && line.mode === "bus") total += fares.special[line.code][column];
    else if (fares.regionalMax[line.code] && line.mode === "bus") {
      total += fares.regionalMax[line.code][column];
      upTo = true;
    } else total += step(fares.base, transfer);
  });
  return { total, partial, upTo };
}
