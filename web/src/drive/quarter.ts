/**
 * Semtin mimarisi: binanın türü, kat sayısı, boyası, balkonları ve mahalle camisi.
 * Türler `pipeline/buildings.py` ile hazırlanır; mimariyi semt belirler (`quarters.ts`).
 * Kat sayısı veride çoğu zaman yoktur; yazmayan yerde türünden, alanından ve sitesinden tahmin edilir.
 */
import { area, hash, type House, type Look, type Mesh, type P } from "../alive/city/build.ts";
import { foot, type Grid, look, makeGrid } from "./grid.ts";
import { type Style, styleAt } from "./quarters.ts";

const UNITS = 32768;
/** `buildings.py` ile aynı. */
export const TYPE = { none: 0, flats: 1, villa: 2, mosque: 3, school: 4, shop: 5, shed: 6, church: 7 } as const;
/** Cephenin türü; gölgelendirici bununla ayırır. */
export const FACADE = { flats: 4, shops: 5, mosque: 6, old: 7, oldShops: 8, glass: 9 } as const;

export interface QuarterFile {
  /** x, y, tür, kat */
  b: number[];
}
export interface Quarter {
  spots: { x: number; y: number; type: number; levels: number }[];
  grid: Grid;
  size: number;
  /** Karo köşesinin sahnedeki yeri, metre. */
  corner: P;
}
export function placeQuarter(file: QuarterFile, x: number, y: number, size: number, corner: P = [0, 0]): Quarter {
  const scale = (size * 2) / UNITS;
  const spots: Quarter["spots"] = [];
  for (let i = 0; i < file.b.length; i += 4) {
    const [u, v] = [file.b[i] * scale - x * size, y * size - file.b[i + 1] * scale];
    if (u > -60 && u < size + 60 && v < 60 && v > -size - 60) spots.push({ x: u, y: v, type: file.b[i + 2], levels: file.b[i + 3] });
  }
  return { spots, grid: makeGrid(spots.flatMap((s) => [s.x, s.y, s.x, s.y]), size, () => 12), size, corner };
}

/** Sıva renkleri: krem, bej, uçuk sarı, somon, kum, açık gri. */
const PAINTS = [
  [240, 233, 217], [233, 220, 196], [244, 232, 194], [236, 211, 184], [226, 219, 205], [231, 231, 226],
  [240, 222, 204], [219, 224, 214], [243, 240, 232], [228, 206, 172], [214, 218, 222], [238, 224, 180],
]; // prettier-ignore
const CLAY = [[176, 92, 66], [164, 84, 62], [188, 104, 76], [152, 80, 62], [170, 100, 78]];
/** Eski şehir: aşı boyası, hardal, kül pembesi, küfeki taşı, soluk yeşil ve mavi. */
const OLD = [
  [222, 196, 152], [206, 168, 140], [226, 214, 190], [196, 188, 172], [214, 176, 120], [190, 200, 188],
  [186, 198, 206], [232, 222, 202], [200, 152, 128], [212, 204, 188], [178, 170, 158], [226, 204, 170],
]; // prettier-ignore
/** Bitişik düzen: grileşmiş krem, mozaik beji, soluk pembe, betebe. */
const BLOCKS = [
  [226, 219, 204], [214, 206, 190], [222, 210, 194], [206, 204, 198], [232, 224, 208], [218, 200, 180],
  [200, 196, 186], [224, 212, 186], [212, 198, 190], [234, 230, 220], [204, 210, 208], [220, 206, 168],
]; // prettier-ignore
/** Ada evleri: beyaz, krem, uçuk pembe, mavi ve yeşil ahşap. */
const WOOD = [[240, 236, 226], [232, 222, 200], [226, 200, 188], [196, 210, 216], [204, 214, 196], [236, 222, 180], [214, 206, 194]];
const TINTS = [[92, 116, 132], [84, 104, 112], [104, 124, 128], [70, 88, 104], [120, 132, 136]];
const DECKS = [[178, 176, 170], [160, 160, 158], [192, 186, 174]];

export interface Skin extends Look {
  floors: number;
  balconies: boolean;
  style: Style;
  /** Bina iki karoya bölünmüşse balkon asılmaz: yarım kalır. */
  split: boolean;
}

/** Binanın üstüne düşen kayıt. */
function recordOf(house: House, quarter: Quarter, center: P) {
  const reach = Math.max(5, Math.sqrt(house.area) * 0.35);
  let best: Quarter["spots"][number] | null = null;
  let near = reach;
  look(quarter.grid, ...center, (i) => {
    const s = quarter.spots[i];
    const d = Math.hypot(s.x - center[0], s.y - center[1]);
    if (d < near) [best, near] = [s, d];
  });
  return best as Quarter["spots"][number] | null;
}

/** `pools`: sitelerin havuzları; aynı havuzun çevresindeki bloklar aynı boyda ve renktedir. */
export function dressHouse(house: House, quarter: Quarter, pools: P[], onStreet: (p: P, q: P, least?: number) => boolean): Skin {
  const { area: a, properties } = house;
  // `key` iki hâlde gelir: karo sınırında ikiye bölünen binada ve yola göre kırpılanda. İkincisinde ilk merkezidir.
  const edge = (v: number) => v <= 0.01 || v >= quarter.size - 0.01;
  const split = !!house.key && house.rings[0].some(([x, y]) => edge(x) || edge(-y));
  const [cx, cy] = house.key ?? house.center;
  const seed = hash(cx, cy);
  const known = Number(properties.render_height ?? 5);
  const block = hash(Math.round(cx / 130), Math.round(cy / 130));
  const style = styleAt(cx + quarter.corner[0], cy + quarter.corner[1], hash(Math.round((cx + quarter.corner[0]) / 90), Math.round((cy + quarter.corner[1]) / 90)));
  const record = split ? null : recordOf(house, quarter, [cx, cy]);
  let type: number = record?.type ?? TYPE.none;
  let pool: P | null = null;
  if (!split) {
    let near = 75;
    for (const p of pools) {
      const d = Math.hypot(p[0] - cx, p[1] - cy);
      if (d < near) [pool, near] = [p, d];
    }
  }
  const site = pool ? hash(Math.round(pool[0] / 60), Math.round(pool[1] / 60)) : 0;
  if (!type) type = a < 45 ? TYPE.shed : pool && a < 190 ? TYPE.villa : a > 1500 ? TYPE.shop : TYPE.flats;

  let floors = 4;
  if (record?.levels) floors = record.levels;
  else if (known > 5.01) floors = Math.max(1, Math.round((known - 0.4) / 3.05));
  else if (split) floors = 4;
  else if (type === TYPE.villa) floors = seed > 0.72 ? 3 : 2;
  else if (type === TYPE.shed) floors = 1;
  else if (type === TYPE.shop) floors = 2 + Math.round(seed);
  else if (type === TYPE.school) floors = 3 + Math.round(seed);
  else if (pool && a >= 190) floors = 5 + Math.floor(site * 5);
  else if (style === "ada") floors = a < 60 ? 2 : 2 + Math.round(seed);
  else if (style === "tas") floors = a < 70 ? 3 : 3 + Math.floor(block * 1.6 + seed * 0.9);
  else if (style !== "yeni") floors = a < 80 ? 3 + Math.round(seed) : 5 + Math.floor(block * 2) + (seed > 0.85 ? 1 : seed < 0.2 ? -1 : 0);
  else floors = 4 + (block > 0.5 ? 1 : 0) + (seed > 0.88 ? 1 : seed < 0.12 ? -1 : 0);

  const mosque = type === TYPE.mosque && a > 60;
  const church = type === TYPE.church && a > 40;
  // Cam cephe: iş semtinin yüksekleri, her yerde bilinen büyük ofis kuleleri
  const glass = !mosque && !church && a > 260 && ((style === "is" && floors > 11 && seed < 0.8) || (type === TYPE.shop && floors > 9));
  const old = (style === "tas" || style === "ada") && floors < 8 && !glass;
  const lived = !glass && (type === TYPE.flats || type === TYPE.villa);
  const list = glass ? TINTS : style === "ada" ? WOOD : old ? OLD : style === "yeni" || pool ? PAINTS : BLOCKS;
  const paint = list[Math.floor((pool ? site : hash(cy, cx)) * list.length)];
  const pitched = church || (!mosque && !glass && (style === "yeni" || old || seed > 0.45) && type !== TYPE.shop && type !== TYPE.shed && floors < 8 && a > 28 && a < 900);
  return {
    floors,
    split,
    style,
    balconies: lived && !split && floors > 1 && a > 55,
    height: mosque ? 6.5 + seed * 2 : church ? 8.5 : floors * 3.05 + 0.4,
    wall: mosque ? [232, 228, 218] : church ? [206, 194, 172] : type === TYPE.shed ? [206, 200, 188] : paint,
    roof: pitched ? CLAY[Math.floor(hash(Math.round(cx / 90), Math.round(cy / 90) + seed * 0.4) * CLAY.length)] : DECKS[Math.floor(seed * DECKS.length)],
    pitched,
    face: (p, q) => {
      if (mosque || church) return FACADE.mosque;
      if (glass) return FACADE.glass;
      // Eski şehirde ve bitişik düzende ara sokakta da dükkân vardır.
      const lively = hash(Math.round(cx / 45) + 7, Math.round(cy / 45)) < (style === "tas" ? 0.6 : style === "yeni" || style === "ada" ? 0 : 0.3);
      const shops = type !== TYPE.villa && type !== TYPE.villa && type !== TYPE.shed && type !== TYPE.school && onStreet(p, q, lively ? 2 : 3);
      return old ? (shops ? FACADE.oldShops : FACADE.old) : shops ? FACADE.shops : FACADE.flats;
    },
    finish: mosque ? (mesh, ring, h) => mosqueTop(mesh, ring, h, seed) : undefined,
  };
}

/** Mahalle camisinin kurşun kubbesi ve köşesindeki minaresi. */
function mosqueTop(mesh: Mesh, ring: P[], h: number, seed: number) {
  const LEAD = [126, 138, 146];
  const STONE = [236, 232, 222];
  const round = (x: number, y: number, rows: [r: number, z: number][], sides: number, color: number[]) => {
    for (let k = 1; k < rows.length; k++)
      for (let i = 0; i < sides; i++) {
        const at = (j: number, [r, z]: [number, number]): [number, number, number] => [x + Math.cos((j / sides) * Math.PI * 2) * r, y + Math.sin((j / sides) * Math.PI * 2) * r, z];
        const [a, b, c, d] = [at(i, rows[k - 1]), at(i + 1, rows[k - 1]), at(i + 1, rows[k]), at(i, rows[k])];
        mesh.face(rows[k][0] < 0.02 ? [a, b, c] : [a, b, c, d], 3, color, seed);
      }
  };
  let [cx, cy] = [0, 0];
  for (const [x, y] of ring) [cx, cy] = [cx + x / ring.length, cy + y / ring.length];
  const r = Math.min(13, Math.sqrt(area(ring)) * 0.36);
  const drum = h + 1.5;
  round(cx, cy, [[r * 1.04, h - 0.1], [r * 1.04, drum]], 14, STONE);
  round(cx, cy, Array.from({ length: 6 }, (_, i): [number, number] => [r * Math.cos((i / 5) * Math.PI * 0.5), drum + r * 0.78 * Math.sin((i / 5) * Math.PI * 0.5)]), 14, LEAD);
  round(cx, cy, [[0.09, drum + r * 0.78 - 0.1], [0.05, drum + r * 0.78 + 1.5]], 4, [212, 172, 70]);
  // Minare gövdenin köşesine yaslanır: sokağa taşmaz.
  const [px, py] = ring.reduce((best, p) => (Math.hypot(p[0] - cx, p[1] - cy) > Math.hypot(best[0] - cx, best[1] - cy) ? p : best));
  const l = Math.hypot(px - cx, py - cy) || 1;
  const [mx, my] = [px - ((px - cx) / l) * 1.7, py - ((py - cy) / l) * 1.7];
  const top = h + 13 + seed * 6;
  round(mx, my, [[1.35, 0], [1.35, h + 1], [0.92, h + 2.2], [0.86, top], [1.5, top + 0.7], [1.5, top + 1.7], [1.42, top + 1.7], [1.42, top + 0.8], [0.72, top + 0.8], [0.7, top + 3.6]], 10, STONE);
  round(mx, my, [[0.86, top + 3.6], [0.02, top + 8]], 10, LEAD);
  round(mx, my, [[0.07, top + 7.6], [0.04, top + 9]], 4, [212, 172, 70]);
}

/** Balkon dizisi: x, y, ilk döşemenin yüksekliği, kat, yön, en (3 m = 1), göz, korkuluk, tohum, binanın ortası, boyası */
export const STACK = 14;
export function balconies(walls: number[], skins: (Skin | null)[], homes: P[], grid: Grid): Float32Array {
  const out: number[] = [];
  skins.forEach((skin, w) => {
    if (!skin?.balconies) return;
    const [ax, ay, bx, by] = walls.slice(w * 4, w * 4 + 4);
    const l = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.round(l / 3));
    if (l < (skin.style === "tas" || skin.style === "ada" ? 4 : 5)) return;
    const cell = l / n;
    const [dx, dy] = [(bx - ax) / l, (by - ay) / l];
    const [nx, ny] = [dy, -dx];
    const [hx, hy] = homes[w];
    const seed = hash(hx + 0.5, hy - 0.5);
    // Eski şehirde balkon yerine cumba ya da demir korkuluklu boy pencere; bitişik düzende çoğu dolu korkuluk.
    const old = skin.style === "tas" || skin.style === "ada";
    const rail = old ? (seed < 0.42 ? 3 : 4) : skin.style === "yeni" ? Math.floor(seed * 2.999) : seed < 0.35 ? 0 : seed < 0.45 ? 1 : 2;
    // Gözler simetrik dizilir: iki uçta ya da ortada, uzun cephede dört gözde bir.
    const spots: [at: number, wide: 1 | 2][] = [];
    if (rail === 4) for (let i = 0; i < n; i += n > 3 ? 2 : 1) spots.push([i + 0.5, 1]);
    else if (rail === 3) spots.push([n / 2, n > 2 ? 2 : 1]);
    else if (n === 2) seed > 0.4 && spots.push([seed > 0.7 ? 0.5 : 1.5, 1]);
    else if (n === 3) spots.push(seed > 0.5 ? [1.5, 1] : [1, 2]);
    else if (n === 4) spots.push(...(seed > 0.45 ? ([[2, 2]] as [number, 1 | 2][]) : ([[0.5, 1], [3.5, 1]] as [number, 1 | 2][])));
    else {
      const wide = seed > 0.35 ? 2 : 1;
      for (let i = 0; i + 1 < n / 2; i += 4) spots.push([i + wide / 2, wide], [n - i - wide / 2, wide]);
    }
    for (const [at, wide] of spots) {
      const s = at * cell;
      const [x, y] = [ax + dx * s, ay + dy * s];
      let free = true;
      for (const [along, away] of [[0, 1.9], [wide * 1.4, 1.2], [-wide * 1.4, 1.2]]) {
        const [px, py] = [x + nx * away + dx * along, y + ny * away + dy * along];
        look(grid, px, py, (o) => (free &&= o === w || foot(walls, o, px, py)[0] > 0.9));
      }
      if (!free) continue;
      out.push(x, y, 0.4 + 3.05, skin.floors - 1, Math.atan2(ny, nx), cell / 3, wide, rail, hash(x, y), hx, hy, skin.wall[0], skin.wall[1], skin.wall[2]);
    }
  });
  return new Float32Array(out);
}

/** Mekânın türü: vitrini, tentesi ve önündeki eşya buna göre seçilir. Sıra `SHOP_FRAGMENT` ile aynı. */
export const SHOP = { plain: 0, pharmacy: 1, market: 2, cafe: 3, bakery: 4, bank: 5, hair: 6, clothes: 7, office: 8, butcher: 9 } as const;
export function shopOf(p: Record<string, unknown>): number {
  const [c, s] = [String(p.class), String(p.subclass)];
  if (c === "pharmacy") return SHOP.pharmacy;
  if (s === "bakery" || s === "confectionery" || s === "pastry") return SHOP.bakery;
  if (c === "grocery" || /^(convenience|greengrocer|deli|mall|department_store)$/.test(s)) return SHOP.market;
  if (/^(cafe|restaurant|fast_food|bar|ice_cream|beer)$/.test(c)) return SHOP.cafe;
  if (c === "bank" || c === "atm" || s === "post_office" || s === "financial") return SHOP.bank;
  if (/^(hairdresser|beauty|cosmetics)$/.test(s)) return SHOP.hair;
  if (c === "clothing_store" || /^(shoes|jewelry|gift|toys|tailor|boutique|fabric|bag)$/.test(s)) return SHOP.clothes;
  if (s === "butcher") return SHOP.butcher;
  if (/^(office|hospital|dentist|veterinary|school|college|town_hall|police|yoga|library)$/.test(c)) return SHOP.office;
  return SHOP.plain;
}
