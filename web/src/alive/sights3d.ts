/** Gezilecek yerlerin maketleri. Küçük yapılar gerçeğinden biraz iri: uzaktan da tanınsınlar. */
import type { Kit } from "./kit";
import { type Builder, minaret, mosque } from "./landmarks";

type Vec = [number, number, number];

const GLASS = "#2c4350";
const LEAD = "#7f99a6";
const LEAD_DARK = "#698390";
const GOLD = "#e6b23a";
const STONE = "#e3cfa6";
const STONE_DARK = "#c9b184";
const BRICK = "#c4614d";
const ROOF = "#cf7f5f";
const GRASS = "#a9cf98";
const PATH = "#e6dcc6";
const WATER = "#8cc4d8";

// --- Ortak parçalar -------------------------------------------------------------------

export function tree(kit: Kit, x: number, y: number, s = 1, color = "#86b372") {
  kit.tube("#8a6f55", [x, y, 0], 0.5 * s, 0.35 * s, 3 * s, 5);
  kit.ball(color, [x, y, 5 * s], [2.6 * s, 2.6 * s, 2.7 * s], 1);
  kit.ball("#9cc386", [x + 0.9 * s, y + 0.6 * s, 6.4 * s], 1.7 * s, 1);
}
export function cypress(kit: Kit, x: number, y: number, s = 1) {
  kit.tube("#8a6f55", [x, y, 0], 0.4 * s, 0.35 * s, 1.4 * s, 5);
  kit.cone("#5f9068", [x, y, 1 * s], 1.5 * s, 11 * s, 7);
}
/** Yelpaze gibi açılan çam. */
function pine(kit: Kit, x: number, y: number, s = 1) {
  kit.tube("#8a6048", [x, y, 0], 0.45 * s, 0.32 * s, 7 * s, 5);
  kit.ball("#5f9a66", [x, y, 8 * s], [3.4 * s, 3.4 * s, 1.5 * s], 1);
  kit.ball("#74ad74", [x + 0.6 * s, y, 9.1 * s], [2.2 * s, 2.2 * s, 1.1 * s], 1);
}
const lawn = (kit: Kit, r: number, color = GRASS) => kit.tube(color, [0, 0, -0.2], r, r, 0.6, 28);

/** Yüzeylere sıra sıra pencere. */
function windows(kit: Kit, [x, y, z]: Vec, [l, w, h]: Vec, floors: number, gap = 5, pane: [number, number] = [1.6, 0.55]) {
  const fh = h / floors;
  for (let f = 0; f < floors; f++) {
    const zz = z + f * fh + fh * 0.24;
    for (const s of [-1, 1]) {
      const nx = Math.max(1, Math.round(l / gap));
      for (let i = 0; i < nx; i++) kit.box(GLASS, [x - l / 2 + (l * (i + 0.5)) / nx, y + s * (w / 2 + 0.04), zz], [pane[0], 0.16, fh * pane[1]]);
      const ny = Math.max(1, Math.round(w / gap));
      for (let i = 0; i < ny; i++) kit.box(GLASS, [x + s * (l / 2 + 0.04), y - w / 2 + (w * (i + 0.5)) / ny, zz], [0.16, pane[0], fh * pane[1]]);
    }
  }
}
/** Dört yana eğimli çatı. */
const hipped = (kit: Kit, color: string, [x, y, z]: Vec, l: number, w: number, h: number) =>
  l >= w ? kit.box(color, [x, y, z], [l + 1, w + 1, h], [1 - w / l * 0.94, 0.02]) : kit.box(color, [x, y, z], [l + 1, w + 1, h], [0.02, 1 - (l / w) * 0.94]);

const columns = (kit: Kit, color: string, y: number, z: number, h: number, xs: number[], r = 0.5) => {
  for (const x of xs) {
    kit.tube(color, [x, y, z], r, r * 0.88, h, 9);
    kit.box(color, [x, y, z + h], [r * 2.6, r * 2.6, 0.45]);
    kit.box(color, [x, y, z - 0.05], [r * 2.6, r * 2.6, 0.4]);
  }
};
const range = (n: number, from: number, to: number) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / Math.max(1, n - 1));

/** Silmeli, orta bölümü yüksek kıyı sarayı. */
function palace(kit: Kit, o: { l: number; w: number; h: number; wall: string; floors: number; mid?: number; roof?: string }) {
  const { l, w, h, wall } = o;
  kit.box("#e2d8c2", [0, 0, 0], [l + 8, w + 8, 1]);
  kit.box(wall, [0, 0, 1], [l, w, h]);
  windows(kit, [0, 0, 1], [l, w, h], o.floors, 5.4);
  for (let f = 1; f <= o.floors; f++) kit.box("#ffffff", [0, 0, 1 + (h * f) / o.floors - 0.5], [l + 0.9, w + 0.9, 0.5]);
  hipped(kit, o.roof ?? LEAD, [0, 0, h + 1], l, w, 3.2);
  if (o.mid) {
    kit.box(wall, [0, 0, 1], [o.mid, w + 4, h + 3]);
    windows(kit, [0, 0, 1], [o.mid, w + 4, h + 3], o.floors, 5);
    kit.box("#ffffff", [0, 0, h + 3.6], [o.mid + 1, w + 5, 0.7]);
    hipped(kit, o.roof ?? LEAD, [0, 0, h + 4.3], o.mid, w + 4, 3);
  }
  columns(kit, "#ffffff", -w / 2 - (o.mid ? 3.6 : 1.6), 1, h * 0.56, range(6, -(o.mid ?? 14) / 2 + 2, (o.mid ?? 14) / 2 - 2), 0.55);
}

/** Deniz feneri: gövde, balkon, camlı ışık odası. */
function lighthouse(kit: Kit, h: number, r: number, body: (i: number) => string, cap: string) {
  const n = 7;
  for (let i = 0; i < n; i++) {
    const [a, b] = [r * (1 - (i / n) * 0.34), r * (1 - ((i + 1) / n) * 0.34)];
    kit.tube(body(i), [0, 0, (h * 0.74 * i) / n], a, b, (h * 0.74) / n + 0.02, 16);
  }
  const top = h * 0.74;
  kit.tube("#ffffff", [0, 0, top], r * 1.05, r * 1.05, 0.7, 16);
  for (let i = 0; i < 12; i++) kit.rod("#ffffff", [Math.cos(i * 0.524) * r, Math.sin(i * 0.524) * r, top + 0.7], [Math.cos(i * 0.524) * r, Math.sin(i * 0.524) * r, top + 2], 0.09, 4);
  kit.tube("#ffe9a8", [0, 0, top + 0.7], r * 0.56, r * 0.56, h * 0.12, 12);
  kit.dome(cap, [0, 0, top + 0.7 + h * 0.12], r * 0.72, 0.9, 14);
  kit.rod("#5d6a70", [0, 0, top + h * 0.14], [0, 0, h], 0.14, 5);
}

const HOUSES = ["#e8825f", "#6fb0c4", "#f0c25a", "#9fc58a", "#d98aa0", "#8f9ed0", "#f3e3c4", "#e2a86a", "#7dc0ae"];

/** Cumbalı eski İstanbul evi, sokağa (−y) bakar. */
function house(kit: Kit, x: number, y: number, color: string, floors: number, w = 5.4) {
  const [d, fh] = [8.5, 3.1];
  const h = floors * fh;
  kit.box(color, [x, y, 0], [w - 0.15, d, h]);
  kit.box("#8a5a44", [x - w * 0.2, y - d / 2 - 0.04, 0], [1.3, 0.2, 2.3]);
  kit.box("#fff8ea", [x + w * 0.2, y - d / 2 - 0.03, 0.8], [1.7, 0.16, 1.5]);
  kit.box(GLASS, [x + w * 0.2, y - d / 2 - 0.07, 0.95], [1.4, 0.16, 1.2]);
  // Cumba
  kit.box(color, [x, y - d / 2 - 0.65, fh], [w * 0.62, 1.4, h - fh - 0.5]);
  kit.box("#fff8ea", [x, y - d / 2 - 0.65, h - 0.6], [w * 0.7, 1.7, 0.28]);
  kit.box("#fff8ea", [x, y - d / 2 - 0.65, fh - 0.16], [w * 0.68, 1.6, 0.24]);
  for (let f = 1; f < floors; f++) for (const s of [-1, 1]) {
    kit.box("#fff8ea", [x + s * w * 0.15, y - d / 2 - 1.36, f * fh + 0.6], [1.25, 0.14, 1.95]);
    kit.box(GLASS, [x + s * w * 0.15, y - d / 2 - 1.42, f * fh + 0.75], [0.95, 0.14, 1.6]);
  }
  kit.box("#fff8ea", [x, y, h], [w + 0.2, d + 0.7, 0.3]);
  hipped(kit, ROOF, [x, y, h + 0.3], w - 0.7, d - 0.4, 1.9);
  kit.box("#e2d6c8", [x + w * 0.22, y + 1.6, h + 0.6], [0.8, 0.8, 2]);
}
function street(kit: Kit, n: number, colors: string[], heights: number[]) {
  kit.box("#cfc6b6", [0, -8.6, 0], [n * 5.4 + 4, 7.4, 0.25]);
  for (let i = 0; i < n; i++) house(kit, (i - (n - 1) / 2) * 5.4, 0, colors[i % colors.length], heights[i % heights.length]);
}
/** Burç: mazgallı yuvarlak kule. */
function tower(kit: Kit, x: number, y: number, r: number, h: number, cap = false) {
  kit.tube(STONE, [x, y, 0], r * 1.06, r, h, 14);
  kit.tube(STONE_DARK, [x, y, h], r * 1.1, r * 1.1, 0.9, 14);
  for (let i = 0; i < 9; i++) kit.box(STONE, [x + Math.cos(i * 0.698) * r * 0.95, y + Math.sin(i * 0.698) * r * 0.95, h + 0.9], [1.3, 1.3, 1.7]);
  for (const z of [0.35, 0.65]) kit.box(GLASS, [x, y - r - 0.02, h * z], [0.7, 0.4, 2]);
  if (cap) kit.cone(LEAD_DARK, [x, y, h + 0.9], r * 0.96, r * 1.4, 14);
}
function rampart(kit: Kit, a: [number, number], b: [number, number], h: number) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = Math.hypot(dx, dy);
  kit.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0, (Math.atan2(dy, dx) * 180) / Math.PI, () => {
    kit.box(STONE, [0, 0, 0], [l, 2.8, h]);
    for (let i = 0; i < l / 3.4; i++) kit.box(STONE, [-l / 2 + 1.4 + i * 3.4, 0, h], [1.7, 2.8, 1.5]);
  });
}
/** Lale tarhı. */
function tulips(kit: Kit, x: number, y: number, r: number, color: string, n = 26) {
  kit.tube("#7fae6c", [x, y, 0], r, r, 0.7, 18);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const d = Math.sqrt((i + 0.5) / n) * r * 0.86;
    const [px, py] = [x + Math.cos(a) * d, y + Math.sin(a) * d];
    kit.rod("#5f9a54", [px, py, 0.6], [px, py, 1.6], 0.09, 4);
    kit.ball(color, [px, py, 2], [0.42, 0.42, 0.62], 0);
  }
}
const bench = (kit: Kit, x: number, y: number, turn: number) =>
  kit.at(x, y, 0, turn, () => {
    kit.box("#b98a5a", [0, 0, 0.7], [3, 1, 0.2]);
    kit.box("#b98a5a", [0, 0.5, 1], [3, 0.2, 1]);
    for (const s of [-1, 1]) kit.box("#4c5a60", [s * 1.2, 0, 0], [0.2, 0.9, 0.7]);
  });
/** Şemsiyeli çay masası. */
function table(kit: Kit, x: number, y: number, color: string) {
  kit.tube("#ffffff", [x, y, 0], 0.14, 0.14, 1.4, 6);
  kit.tube("#ffffff", [x, y, 1.4], 1.1, 1.1, 0.16, 12);
  kit.rod("#e9e2d2", [x, y, 1.5], [x, y, 4.2], 0.08, 5);
  kit.cone(color, [x, y, 3.7], 2.3, 1.1, 8);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + x;
    kit.box("#c98a4b", [x + Math.cos(a) * 1.9, y + Math.sin(a) * 1.9, 0], [0.8, 0.8, 0.9]);
    kit.tube("#d3202e", [x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, 1.56], 0.13, 0.17, 0.32, 7); // ince belli çay
  }
}
/** Kırmızı nostaljik tramvay. */
export function oldTram(kit: Kit) {
  kit.box("#b81f2d", [0, 0, 0.9], [9, 3, 1.5]);
  kit.box("#f7f0e0", [0, 0, 2.4], [9, 3, 1.5]);
  kit.box("#b81f2d", [0, 0, 3.9], [9.8, 3.3, 0.3]);
  kit.box("#f7f0e0", [0, 0, 4.2], [6.5, 1.9, 0.5]);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) kit.box(GLASS, [-3.7 + i * 1.48, s * 1.52, 2.55], [1.1, 0.1, 1.15]);
  for (const s of [-1, 1]) {
    kit.box(GLASS, [s * 4.52, 0, 2.55], [0.1, 2.3, 1.15]);
    kit.ball("#ffe9b0", [s * 4.6, 0, 1.6], 0.32, 1);
    for (const x of [-2.6, 2.6]) kit.rod("#20282c", [x, s * 1.2, 0.5], [x, s * 1.45, 0.5], 0.5, 10);
  }
  kit.rod("#4c5a60", [0, 0, 4.6], [-2.6, 0, 7], 0.07, 4);
}

// --- Yapılar --------------------------------------------------------------------------

const boat = (kit: Kit, x: number, y: number, turn: number, s = 1) =>
  kit.at(x, y, 0, turn, () => {
    kit.extrude("#f7f7f3", [[-3 * s, 0.2], [2.4 * s, 0.2], [3.6 * s, 1.5 * s], [-3 * s, 1.5 * s]], 2 * s);
    kit.box("#2c6e9b", [-0.6 * s, 0, 1.5 * s], [2.4 * s, 1.5 * s, 1.1 * s]);
  });

export const SIGHT_BUILDERS: Record<string, Builder> = {
  yerebatan(kit) {
    // Kesit: yer altındaki sütunlu havuz bir cam kutu gibi açılır.
    kit.box("#d9cdb4", [0, 0, 0], [34, 26, 0.8]);
    kit.box(WATER, [0, 0, 0.8], [31, 23, 0.5]);
    for (const x of range(6, -12.5, 12.5)) for (const y of range(4, -8.5, 8.5)) {
      kit.tube("#e9d6a8", [x, y, 1.2], 0.72, 0.62, 6.6, 9);
      kit.box("#d9c08a", [x, y, 7.8], [2, 2, 0.8], [1.25, 1.25]);
      kit.box("#c9b184", [x, y, 1.1], [1.7, 1.7, 0.5]);
    }
    for (const y of range(4, -8.5, 8.5)) for (const x of range(5, -10, 10)) kit.dome("#c98a5f", [x, y, 8.6], 2.5, 0.75, 10);
    // Ters duran Medusa başı
    kit.box("#cfd3c8", [-12.5, -8.5, 1.1], [2.7, 2.7, 2.2]);
    kit.ball("#e2e4da", [-12.5, -10, 2.3], [0.9, 0.5, 1], 1);
  },

  kapalicarsi(kit) {
    const roof = "#c98264";
    kit.box("#ead9ba", [0, 0, 0], [150, 128, 6]);
    for (let i = -6; i <= 6; i++) kit.extrude(roof, [[-5, 0], [5, 0], [0, 3.4]], 126, [i * 11.2, 0, 6]);
    for (const y of [-42, 0, 42]) kit.extrude("#b9735a", [[-64, 0], [64, 0], [64, 4.4], [-64, 4.4]], 6, [0, y, 6]);
    for (const [x, y, r] of [[0, 0, 7], [-32, 26, 5], [32, 26, 5], [-32, -26, 5], [32, -26, 5]]) {
      kit.tube("#ead9ba", [x, y, 6], r, r, 6, 16);
      kit.dome(LEAD, [x, y, 12], r, 0.7, 16);
    }
    for (let i = -5; i <= 5; i++) for (const y of [-21, 21]) kit.dome(LEAD, [i * 11.2, y, 7.6], 3.4, 0.7, 10);
    // Kemerli kapı
    for (const s of [-1, 1]) {
      kit.box("#f5e8cc", [0, s * 65, 0], [22, 5, 13]);
      kit.box(GLASS, [0, s * 67.6, 0], [7, 0.4, 7.4]);
      kit.rod("#d8b765", [0, s * 67.7, 7.4], [0, s * 67.9, 7.4], 3.5, 16);
      kit.box("#d3202e", [0, s * 67.8, 10.4], [12, 0.3, 1.5]);
    }
  },

  "misir-carsisi"(kit) {
    const wing = (l: number) => {
      kit.box("#e9d5ae", [0, 0, 0], [l, 24, 9]);
      kit.box("#d9c398", [0, 0, 9], [l + 1, 25, 0.8]);
      kit.box("#e9d5ae", [0, 0, 9.8], [l - 4, 10, 4]);
      kit.extrude(LEAD, [[-l / 2 + 2, 0], [l / 2 - 2, 0], [l / 2 - 2, 2.8], [-l / 2 + 2, 2.8]], 7, [0, 0, 13.8]);
      const n = Math.round(l / 9);
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const x = -l / 2 + (l * (i + 0.5)) / n;
        kit.dome(LEAD, [x, s * 8.6, 9.8], 3.4, 0.75, 10);
        kit.box(GLASS, [x, s * 12.05, 1], [4, 0.2, 4.6]);
      }
    };
    // L biçimi: iki kol köşede birleşir, kapı kubbeli köşede.
    kit.at(8, 30, 0, 0, () => wing(112));
    kit.at(-36, -18, 0, 90, () => wing(72));
    kit.box("#efdcb8", [-36, 30, 0], [28, 28, 17]);
    kit.box(GLASS, [-50.1, 30, 0], [0.3, 8, 9]);
    kit.dome(LEAD, [-36, 30, 17], 10, 0.72, 18);
    kit.cone(GOLD, [-36, 30, 24], 0.5, 2.6, 6);
    // Baharat tezgâhları
    ["#d9572b", "#e8b23a", "#8fa83c", "#a83b2a", "#c98a3b"].forEach((c, i) => {
      kit.cone(c, [-8 + (i % 3) * 9, 2 - Math.floor(i / 3) * 9, 0], 3.6, 4.6, 14);
    });
  },

  gulhane(kit) {
    lawn(kit, 24);
    kit.box(PATH, [0, 0, 0.2], [44, 5, 0.3]);
    // Saray kapısı
    for (const s of [-1, 1]) tower(kit, 0, s * 6.4, 2.8, 11, true);
    kit.box(STONE, [0, 0, 0], [3, 10, 10]);
    kit.box("#5b4632", [0, 0, 0.3], [3.3, 4.6, 6.6]);
    [["#d3202e", -13, 9], ["#f0c23a", -13, -9], ["#e98ab0", 13, 9], ["#f7f3ea", 13, -9]].forEach(([c, x, y]) => tulips(kit, Number(x), Number(y), 4, String(c)));
    for (const [x, y] of [[-19, 3.5], [19, -4], [6, 17], [-6, -17], [18, 14], [-18, -14]]) tree(kit, x, y, 1.1);
  },

  arkeoloji(kit) {
    kit.box("#e2d8c2", [0, 0, 0], [66, 24, 1.4]);
    kit.box("#efe3c8", [0, 0, 1.4], [62, 18, 12]);
    windows(kit, [0, 0, 1.4], [62, 18, 12], 2, 5);
    for (const x of [-21, 21]) {
      kit.box("#efe3c8", [x, -2, 1.4], [13, 20, 13]);
      columns(kit, "#fbf6ea", -13.4, 1.4, 9, range(4, x - 4.8, x + 4.8), 0.7);
      kit.box("#fbf6ea", [x, -12.6, 10.8], [13.4, 4.6, 1.2]);
      kit.at(x, -12.6, 12, 0, () => kit.extrude("#fbf6ea", [[-6.8, 0], [6.8, 0], [0, 3.2]], 4.4));
      kit.box("#e2d8c2", [x, -16.4, 0], [14, 3.6, 0.7]);
    }
    hipped(kit, ROOF, [0, 0, 13.4], 62, 18, 3);
    // Bahçedeki heykeller
    for (const x of [-9, -3, 3, 9]) {
      kit.box("#d9d2c2", [x, -16, 0], [1.6, 1.6, 2]);
      kit.tube("#f3efe6", [x, -16, 2], 0.6, 0.45, 2.1, 8);
      kit.ball("#f3efe6", [x, -16, 4.6], 0.5, 1);
    }
  },

  dikilitas(kit) {
    kit.tube("#d9cdb4", [0, 0, 0], 9, 9, 0.5, 24);
    kit.box("#e9e4da", [0, 0, 0.5], [5.4, 5.4, 1]);
    kit.box("#dcd4c2", [0, 0, 1.5], [4, 4, 3.6]);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) kit.box("#b08d4a", [x * 1.1, y * 1.1, 5.1], [0.6, 0.6, 0.6]);
    kit.box("#d99a86", [0, 0, 5.7], [2.9, 2.9, 18], 0.72);
    kit.box("#c9826e", [0, 0, 23.7], [2.1, 2.1, 2.4], 0.02);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
      const r = 1.47 - i * 0.055;
      kit.box("#a9604e", [0, s * r, 7 + i * 2.3], [0.9, 0.08, 1.3]);
      kit.box("#a9604e", [s * r, 0, 7 + i * 2.3], [0.08, 0.9, 1.3]);
    }
  },

  kariye(kit) {
    const wall = "#dba98c";
    kit.box(wall, [0, 0, 0], [27, 20, 9]);
    for (let i = 0; i < 4; i++) kit.box("#f0dcc4", [0, 0, 1.6 + i * 2], [27.1, 20.1, 0.4]);
    kit.box(wall, [-15, 0, 0], [6, 24, 7.4]);
    const drum = (x: number, y: number, r: number, h: number) => {
      kit.tube(wall, [x, y, 9], r, r, h, 14);
      for (let i = 0; i < 10; i++) kit.box(GLASS, [x + Math.cos(i * 0.628) * r, y + Math.sin(i * 0.628) * r, 9 + h * 0.3], [0.7, 0.7, h * 0.5]);
      kit.dome(ROOF, [x, y, 9 + h], r * 1.1, 0.72, 16);
    };
    drum(2, 0, 5.2, 4.4);
    drum(-9, 6.5, 2.7, 2.6);
    drum(-9, -6.5, 2.7, 2.6);
    drum(6, -9.4, 2.6, 2.2);
    kit.tube(wall, [14, 0, 0], 4, 4, 8, 12);
    kit.dome(ROOF, [14, 0, 8], 4.2, 0.6, 12);
    minaret(kit, -15, -13, 27, 0.95, 1, "#efe0c8");
    for (const [x, y] of [[12, 13], [18, -9], [-6, 15]]) tree(kit, x, y, 0.9);
  },

  yedikule(kit) {
    const p: [number, number][] = [[-66, -34], [-66, 34], [-8, 66], [58, 44], [70, -6], [36, -56], [-16, -60]];
    p.forEach(([x, y], i) => tower(kit, x, y, i < 2 ? 8 : 9.5, i < 2 ? 22 : 24));
    p.forEach((a, i) => rampart(kit, a, p[(i + 1) % p.length], 11));
    kit.tube(GRASS, [-2, 0, 0], 48, 48, 0.4, 24);
    // Altın Kapı
    kit.box("#f1ebdd", [-68, 0, 0], [7, 30, 17]);
    for (const [y, w] of [[-9, 4.4], [0, 6.4], [9, 4.4]]) kit.box("#6b5a3a", [-68, y, 0], [7.4, w, w * 1.9]);
    kit.tube(STONE, [0, 0, 0], 3, 2.7, 9, 10);
    for (const [x, y] of [[20, 14], [-24, 20], [14, -24], [-20, -18]]) cypress(kit, x, y, 1.1);
  },

  "yeni-cami"(kit) {
    mosque(kit, { r: 10.5, wall: "#d9d8cf", walls: 17, dome: 40, court: 34, minarets: [[-20, 21, 52], [-20, -21, 52]], mr: 1.6, balconies: 3 });
    kit.box("#cfc7b4", [22, 0, 0], [6, 30, 2]);
    kit.box("#cfc7b4", [25, 0, 0], [6, 34, 1]);
  },

  "rustem-pasa"(kit) {
    kit.box("#dcd0b8", [0, 0, 0], [34, 28, 6]);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) kit.box("#7a5a3a", [-13 + i * 6.5, s * 14.05, 0.6], [4, 0.2, 4]);
    kit.at(0, 0, 6, 0, () => {
      kit.box("#efe6d2", [3, 0, 0], [19, 19, 10]);
      windows(kit, [3, 0, 1], [19, 19, 8], 2, 4);
      kit.tube("#efe6d2", [3, 0, 10], 8, 7.6, 3, 20);
      kit.dome(LEAD, [3, 0, 13], 7.8, 0.72, 20);
      kit.cone(GOLD, [3, 0, 18.4], 0.4, 2.4, 6);
      for (let i = 0; i < 5; i++) kit.dome(LEAD, [-10.5, -9 + i * 4.5, 7], 2.2, 0.7, 10);
      kit.box("#efe6d2", [-10.5, 0, 0], [6, 22, 7]);
      // İznik çinisi mavisi
      kit.box("#2f7fb5", [-13.6, 0, 2.4], [0.2, 18, 2.6]);
      minaret(kit, -5, 12, 31, 1.1, 1, "#efe6d2");
    });
  },

  "kucuk-ayasofya"(kit) {
    const wall = "#d7a284";
    kit.box(wall, [0, 0, 0], [31, 28, 11]);
    for (let i = 0; i < 4; i++) kit.box("#ead2b8", [0, 0, 1.8 + i * 2.4], [31.1, 28.1, 0.45]);
    windows(kit, [0, 0, 1], [31, 28, 9], 2, 6);
    kit.tube(wall, [0, 0, 11], 10.4, 10, 4, 8);
    for (let i = 0; i < 8; i++) kit.box(GLASS, [Math.cos(i * 0.785 + 0.39) * 9.4, Math.sin(i * 0.785 + 0.39) * 9.4, 12], [1.6, 1.6, 2]);
    kit.dome(LEAD, [0, 0, 15], 10, 0.62, 16);
    kit.cone(GOLD, [0, 0, 21], 0.4, 2.2, 6);
    minaret(kit, -16, -15, 30, 1.1, 1, "#efe0c8");
    for (const [x, y] of [[-23, 8], [-23, -2], [20, 16]]) tree(kit, x, y);
  },

  sirkeci(kit) {
    const wall = "#dd9a80";
    kit.box("#d9cdb4", [0, 0, 0], [78, 26, 1]);
    kit.box(wall, [0, 0, 1], [74, 15, 9]);
    for (const x of range(15, -34, 34)) {
      kit.box("#fbf3e2", [x, -7.6, 2], [2.8, 0.2, 5.6]);
      kit.box(GLASS, [x, -7.72, 2.3], [2, 0.2, 4]);
      kit.rod("#7fb4c8", [x, -7.7, 7.4], [x, -7.85, 7.4], 1, 12);
    }
    for (const z of [4, 7.6]) kit.box("#f3e2c8", [0, 0, z], [74.2, 15.2, 0.4]);
    hipped(kit, "#8a5a4a", [0, 0, 10], 74, 15, 3);
    kit.box(wall, [0, 0, 1], [18, 19, 14]);
    kit.rod("#fbf3e2", [0, -9.55, 9.4], [0, -9.8, 9.4], 4, 20);
    kit.rod("#4f93b5", [0, -9.7, 9.4], [0, -9.95, 9.4], 3.2, 20);
    for (let i = 0; i < 8; i++) kit.rod("#f0c25a", [0, -10, 9.4], [Math.cos(i * 0.785) * 3.1, -10, 9.4 + Math.sin(i * 0.785) * 3.1], 0.14, 4);
    hipped(kit, "#8a5a4a", [0, 0, 15], 18, 19, 4);
    for (const s of [-1, 1]) {
      kit.tube(wall, [s * 11.5, -8, 1], 2, 1.9, 17, 10);
      kit.dome(LEAD_DARK, [s * 11.5, -8, 18], 2.2, 1.1, 12);
    }
  },

  balat: (kit) => street(kit, 7, HOUSES, [3, 4, 3, 4, 3, 3, 4]),
  kuzguncuk(kit) {
    street(kit, 6, ["#f7f1e3", "#7dc0ae", "#f0c25a", "#d98aa0", "#a9c7dc", "#e8a37d"], [3, 2, 3, 3, 2, 3]);
    for (const x of [-18, -6, 6, 18]) tree(kit, x, -11.5, 0.75);
  },

  "fener-lisesi"(kit) {
    kit.box(BRICK, [0, 0, 0], [46, 16, 18]);
    windows(kit, [0, 0, 0], [46, 16, 18], 4, 4.4, [1.5, 0.62]);
    for (const z of [4.4, 8.9, 13.4]) kit.box("#e6b9a0", [0, 0, z], [46.2, 16.2, 0.35]);
    for (const x of [-20, 20]) {
      kit.box(BRICK, [x, 0, 0], [9, 19, 21]);
      windows(kit, [x, 0, 0], [9, 19, 21], 4, 4.4, [1.5, 0.62]);
      hipped(kit, "#6b4a44", [x, 0, 21], 9, 19, 4);
    }
    kit.box(BRICK, [0, 0, 18], [12, 14, 9]);
    windows(kit, [0, 0, 18], [12, 14, 8], 2, 4, [1.5, 0.62]);
    kit.tube(BRICK, [0, 0, 27], 5.4, 5.4, 4, 16);
    kit.dome("#7a4a40", [0, 0, 31], 5.8, 0.95, 16);
    kit.cone(GOLD, [0, 0, 36.4], 0.3, 2, 5);
    for (const s of [-1, 1]) for (const y of [-7, 7]) kit.cone("#6b4a44", [s * 5.4, y, 27], 1.2, 5, 8);
  },

  "demir-kilise"(kit) {
    const w = "#f4f6f4";
    kit.box("#cdd6d6", [0, 0, 0], [31, 17, 1]);
    kit.box(w, [2, 0, 1], [24, 12, 12]);
    kit.box(w, [4, 0, 1], [9, 16, 12]);
    windows(kit, [2, 0, 2], [24, 12, 10], 2, 3.6, [1.1, 0.7]);
    kit.extrude(LEAD, [[-12, 0], [12, 0], [12, 0.4], [-12, 0.4]], 12.6, [2, 0, 13]);
    kit.at(2, 0, 13.3, 90, () => kit.extrude("#aebfc6", [[-6.2, 0], [6.2, 0], [0, 4]], 24));
    kit.box(w, [-11, 0, 1], [6, 6, 20]);
    for (const z of [9, 14, 18]) kit.box("#dfe6e6", [-11, 0, z], [6.6, 6.6, 0.4]);
    kit.box(GLASS, [-14.05, 0, 15], [0.2, 1.7, 2.6]);
    kit.box(w, [-11, 0, 21], [4.4, 4.4, 7]);
    kit.box(GLASS, [-13.25, 0, 22.6], [0.2, 1.5, 3.4]);
    kit.cone(LEAD_DARK, [-11, 0, 28], 3.4, 9, 8);
    kit.rod(GOLD, [-11, 0, 36.6], [-11, 0, 40], 0.18, 5);
    kit.rod(GOLD, [-11, -0.9, 38.8], [-11, 0.9, 38.8], 0.18, 5);
    kit.rod("#e2574a", [-14.2, 0, 9.2], [-14.35, 0, 9.2], 1.7, 16);
    kit.rod("#f0c25a", [-14.3, 0, 9.2], [-14.45, 0, 9.2], 0.8, 12);
  },

  "pierre-loti"(kit) {
    lawn(kit, 20);
    kit.tube(PATH, [0, -4, 0.3], 12, 12, 0.3, 22);
    kit.box("#f7f1e3", [0, 9, 0], [15, 7.5, 5]);
    windows(kit, [0, 9, 0], [15, 7.5, 5], 1, 3);
    hipped(kit, ROOF, [0, 9, 5], 15.5, 8, 2.6);
    kit.box("#8a5a44", [0, 5.2, 0], [1.6, 0.2, 2.9]);
    [[-7, -2], [0, -4], [7, -2], [-4, -10], [5, -10]].forEach(([x, y], i) => table(kit, x, y, i % 2 ? "#d3202e" : "#f7f1e3"));
    for (const [x, y] of [[-15, 6], [15, 8], [-14, -10], [16, -6]]) cypress(kit, x, y, 1.15);
    tree(kit, 11, 14, 1.1);
    tree(kit, -11, 14, 1.1);
  },

  eyupsultan(kit) {
    mosque(kit, { r: 9.5, wall: "#e9e3d3", walls: 15, dome: 34, court: 28, minarets: [[-15, 18, 46], [-15, -18, 46]], mr: 1.35, balconies: 2 });
    kit.at(26, 0, 0, 0, () => {
      kit.tube("#efe9da", [0, 0, 0], 6, 6, 9, 8);
      kit.dome(LEAD, [0, 0, 9], 6.2, 0.75, 14);
      kit.cone(GOLD, [0, 0, 13.4], 0.3, 1.8, 5);
    });
    for (const [x, y] of [[24, 15], [26, -15], [-46, 16], [-46, -16]]) tree(kit, x, y, 1.3);
  },

  miniaturk(kit) {
    lawn(kit, 40);
    kit.box(PATH, [0, 0, 0.35], [74, 4, 0.2]);
    kit.box(PATH, [0, 0, 0.35], [4, 70, 0.2]);
    kit.tube(WATER, [18, -16, 0.4], 11, 11, 0.2, 22);
    // Küçük Boğaz köprüsü
    for (const s of [-1, 1]) kit.box("#dfe6e8", [18 + s * 7, -16, 0.4], [0.8, 1.8, 6]);
    kit.box("#aab6ba", [18, -16, 2.2], [24, 1.6, 0.4]);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const at = (k: number): Vec => [11 + 14 * k, -16 + s * 0.8, 2.8 + 3.4 * (2 * k - 1) ** 2];
      kit.rod("#dfe6e8", at(i / 6), at((i + 1) / 6), 0.1, 4);
    }
    // Küçük Galata, küçük cami, küçük Anıtkabir
    kit.tube(STONE, [-18, 14, 0], 2.4, 2.2, 8, 12);
    kit.cone(LEAD_DARK, [-18, 14, 8], 2.6, 3.6, 12);
    kit.box("#e9e3d3", [16, 16, 0], [9, 9, 4]);
    kit.dome(LEAD, [16, 16, 4], 3.9, 0.8, 14);
    for (const x of [-1, 1]) for (const y of [-1, 1]) minaret(kit, 16 + x * 5.4, 16 + y * 5.4, 12, 0.35, 1);
    kit.box("#efe3c8", [-18, -16, 0], [15, 11, 4.6]);
    columns(kit, "#e2d2ae", -22.4, 0, 4.4, range(7, -24.6, -11.4), 0.4);
    for (let i = 0; i < 12; i++) tree(kit, Math.cos(i * 0.524) * 36, Math.sin(i * 0.524) * 36, 0.8);
  },

  "koc-muzesi"(kit) {
    kit.box("#d9cdb4", [0, 0, 0], [66, 48, 0.6]);
    for (const y of [4, 15]) {
      kit.box(BRICK, [-8, y, 0], [40, 10, 8]);
      windows(kit, [-8, y, 0], [40, 10, 8], 1, 4.6, [2, 0.62]);
      kit.at(-8, y, 8, 90, () => kit.extrude("#8f5b4e", [[-5.4, 0], [5.4, 0], [0, 3.6]], 41));
    }
    kit.tube(BRICK, [19, 13, 0], 2.4, 1.6, 27, 12);
    kit.tube("#8f4a3c", [19, 13, 27], 1.9, 1.9, 1, 12);
    // Denizaltı
    kit.box(WATER, [0, -16, 0.6], [62, 14, 0.2]);
    kit.at(-6, -16, 2.6, 0, () => {
      kit.rod("#3d4b54", [-15, 0, 0], [13, 0, 0], 2.3, 12);
      kit.ball("#3d4b54", [13, 0, 0], [4, 2.3, 2.3], 1);
      kit.ball("#3d4b54", [-15, 0, 0], [6, 2, 2], 1);
      kit.box("#33414a", [1, 0, 1.6], [7, 2, 3.6], 0.86);
      kit.rod("#8f9da4", [1.6, 0, 5], [1.6, 0, 8.2], 0.14, 5);
    });
    // Kırmızı uçak
    kit.at(21, -4, 4.6, 40, () => {
      kit.ball("#d3202e", [0, 0, 0], [5, 0.9, 0.9], 1);
      kit.box("#f7f1e3", [0.8, 0, 0.7], [1.9, 11, 0.2]);
      kit.box("#d3202e", [-4.2, 0, 0.2], [1.2, 3.6, 0.16]);
      kit.box("#d3202e", [-4.4, 0, 0.2], [1.2, 0.16, 1.8]);
      kit.rod("#5d6a70", [0, 0, -4], [0, 0, 0], 0.16, 5);
    });
  },

  istiklal(kit) {
    kit.box("#cfc6b6", [0, 0, 0], [22, 9, 0.25]);
    for (const s of [-1, 1]) kit.box("#7d8b91", [0, s * 0.75, 0.25], [22, 0.16, 0.08]);
    oldTram(kit);
    for (const x of [-8.5, 8.5]) for (const s of [-1, 1]) {
      kit.rod("#33414a", [x, s * 3.8, 0], [x, s * 3.8, 5.4], 0.13, 6);
      kit.ball("#ffe9b0", [x, s * 3.8, 5.7], 0.45, 1);
    }
  },

  pera(kit) {
    kit.box("#efe3cd", [0, 0, 0], [20, 17, 21]);
    windows(kit, [0, 0, 1], [20, 17, 19], 5, 3.4, [1.5, 0.62]);
    for (const z of [5, 13, 20.4]) kit.box("#fbf6ea", [0, 0, z], [21, 18, 0.5]);
    kit.box("#fbf6ea", [0, 0, 20.9], [19, 16, 1.6], 0.94);
    for (const x of [-8.6, -3, 3, 8.6]) kit.box("#fbf6ea", [x, -8.7, 5.5], [1, 0.5, 14]);
    kit.box(GLASS, [0, -8.7, 0], [4, 0.3, 4]);
    kit.box("#d3202e", [-6.2, -9.1, 8], [2.6, 0.2, 9]);
    kit.box("#e9b23a", [6.2, -9.1, 8], [2.6, 0.2, 9]);
  },

  "st-antuan"(kit) {
    const w = "#cf6d58";
    const trim = "#f3e2cf";
    kit.box(w, [4, 0, 0], [36, 14, 15]);
    kit.at(4, 0, 15, 90, () => kit.extrude("#8a4c42", [[-7.6, 0], [7.6, 0], [0, 6.4]], 36));
    kit.box(w, [9, 0, 0], [9, 22, 14]);
    windows(kit, [4, 0, 2], [36, 14, 11], 1, 4, [1.3, 0.75]);
    kit.box(w, [-15, 0, 0], [4, 17, 17]);
    kit.at(-15, 0, 17, 90, () => kit.extrude(w, [[-8.5, 0], [8.5, 0], [0, 8]], 4));
    for (const y of [-6.6, 6.6]) {
      kit.box(w, [-16, y, 0], [4.6, 3.8, 24]);
      kit.box(trim, [-16, y, 24], [5, 4.2, 0.5]);
      kit.cone("#8a4c42", [-16, y, 24.5], 2.8, 9, 8);
      kit.box(GLASS, [-18.36, y, 17], [0.2, 1.1, 4]);
    }
    for (const z of [6, 12]) kit.box(trim, [-15, 0, z], [4.3, 17.3, 0.4]);
    kit.rod(trim, [-17, 0, 15.6], [-17.3, 0, 15.6], 3, 20);
    kit.rod("#4f7fb5", [-17.2, 0, 15.6], [-17.45, 0, 15.6], 2.3, 18);
    kit.box("#6b3b30", [-17.1, 0, 0], [0.3, 3.4, 5.4]);
    kit.rod(GOLD, [-15, 0, 25], [-15, 0, 28.6], 0.16, 5);
    kit.rod(GOLD, [-15, -0.9, 27.4], [-15, 0.9, 27.4], 0.16, 5);
  },

  "istanbul-modern"(kit) {
    kit.box("#d9dee0", [0, 0, 0], [72, 34, 0.6]);
    columns(kit, "#c3cbce", -13, 0.6, 5, range(9, -30, 30), 0.5);
    columns(kit, "#c3cbce", 13, 0.6, 5, range(9, -30, 30), 0.5);
    kit.box("#5f7f8f", [0, 0, 0.6], [56, 20, 5]);
    kit.box("#b9c6cc", [0, 0, 5.8], [66, 30, 11]);
    for (let i = 0; i < 22; i++) for (const s of [-1, 1]) kit.box(i % 2 ? "#cfd9dd" : "#a6b6be", [-31.5 + i * 3, s * 15.1, 6], [2.6, 0.3, 10.6]);
    kit.box(GLASS, [33.1, 0, 8], [0.3, 22, 6]);
    kit.box("#8cc4d8", [0, 0, 16.8], [54, 20, 0.4]); // terastaki havuz
    kit.box("#dfe6e8", [-18, 0, 16.8], [10, 8, 3]);
  },

  ciragan(kit) {
    palace(kit, { l: 104, w: 26, h: 17, wall: "#f6ecd9", floors: 2, mid: 30, roof: "#9fb0b6" });
    for (const x of range(8, -58, 58)) cypress(kit, x, 20, 0.9);
  },

  yildiz(kit) {
    lawn(kit, 26);
    kit.box("#f5e6cc", [0, 4, 0], [26, 11, 8]);
    windows(kit, [0, 4, 0], [26, 11, 8], 2, 3.6);
    hipped(kit, "#a9604e", [0, 4, 8], 27, 12, 4.4);
    kit.box("#f5e6cc", [-11, 2, 0], [7, 13, 10]);
    windows(kit, [-11, 2, 0], [7, 13, 10], 2, 3.4);
    kit.box("#a9604e", [-11, 2, 10], [8, 14, 6], 0.1);
    kit.box("#8a5a44", [3, -2.4, 3.8], [17, 2, 0.3]);
    columns(kit, "#fbf6ea", -3, 0, 3.8, range(6, -4, 11), 0.22);
    kit.tube(WATER, [10, -14, 0.4], 7, 7, 0.2, 20);
    for (const [x, y] of [[-20, 10], [-21, -4], [-13, -16], [20, 10], [21, -4], [0, 19], [12, 18], [-9, 18]]) tree(kit, x, y, 1.15);
  },

  "deniz-muzesi"(kit) {
    kit.box("#d9dee0", [0, 0, 0], [64, 40, 0.5]);
    kit.extrude("#dfe7ea", [[-30, 0], [30, 0], [27, 14], [-22, 11]], 34, [0, 0, 0.5]);
    for (let i = 0; i < 12; i++) kit.box(i % 2 ? "#5f7f8f" : "#7d9aa8", [-24 + i * 4.3, -17.1, 1.5], [3.6, 0.3, 8]);
    // Saltanat kayığı
    kit.at(0, -25, 0.4, 0, () => {
      kit.extrude("#f7f1e3", [[-15, 0.6], [11, 0.6], [17, 3.4], [-17, 3]], 3.2);
      kit.box(GOLD, [0, 0, 2.6], [31, 3.4, 0.5]);
      kit.box("#b81f2d", [-9, 0, 3], [5, 2.8, 0.4]);
      columns(kit, GOLD, 0, 3, 3.2, [-11, -7], 0.16);
      kit.dome("#b81f2d", [-9, 0, 6.4], 2.7, 0.7, 12);
      for (let i = 0; i < 7; i++) for (const s of [-1, 1]) kit.rod("#e9d5ae", [-3 + i * 2, s * 1.6, 2.8], [-4.4 + i * 2, s * 6.4, 0.6], 0.08, 4);
    });
  },

  emirgan(kit) {
    lawn(kit, 30);
    kit.box("#f0c63f", [0, 6, 0], [15, 11, 9]);
    windows(kit, [0, 6, 0], [15, 11, 9], 2, 3.4);
    for (const z of [4.2, 8.7]) kit.box("#fbf6ea", [0, 6, z], [15.8, 11.8, 0.4]);
    hipped(kit, "#a9604e", [0, 6, 9.1], 15.6, 11.6, 4);
    kit.box("#fbf6ea", [0, -0.6, 4], [7, 3, 0.4]);
    columns(kit, "#fbf6ea", -1.6, 0, 4, [-3, 3], 0.3);
    const beds: [string, number, number, number][] = [["#d3202e", -9, -8, 4.6], ["#f0c23a", 0, -12, 4.4], ["#e98ab0", 9, -8, 4.6], ["#8b5fb0", -15, 1, 3.6], ["#f7f3ea", 15, 1, 3.6], ["#e8743a", 0, -21, 4]];
    for (const [c, x, y, r] of beds) tulips(kit, x, y, r, c, 34);
    for (const [x, y] of [[-23, 9], [23, 9], [-15, 18], [15, 19], [0, 23], [-24, -9], [24, -9]]) tree(kit, x, y, 1.2);
  },

  sabanci(kit) {
    lawn(kit, 24);
    kit.box("#f7f1e3", [0, 6, 0], [20, 12, 10]);
    windows(kit, [0, 6, 0], [20, 12, 10], 2, 3.8);
    kit.box("#ffffff", [0, 6, 10], [21, 13, 0.7]);
    hipped(kit, "#b9735a", [0, 6, 10.7], 19, 11, 2.8);
    // Atlı Köşk'ün atı
    kit.box("#d9d2c2", [0, -9, 0], [6, 3, 2.6]);
    const h = "#5f6f5c";
    kit.ball(h, [0, -9, 6.2], [2.5, 1, 1.15], 1);
    for (const [x, y] of [[-1.6, -0.6], [-1.6, 0.6], [1.5, -0.6], [1.5, 0.6]]) kit.rod(h, [x, -9 + y, 5.8], [x + 0.1, -9 + y, 2.6], 0.26, 6);
    kit.rod(h, [1.9, -9, 6.8], [3.3, -9, 9], 0.62, 7);
    kit.ball(h, [3.9, -9, 9.1], [1.05, 0.42, 0.5], 1);
    kit.rod(h, [-2.4, -9, 6.6], [-3.4, -9, 4.6], 0.24, 5);
    for (const [x, y] of [[-17, 9], [17, 9], [-14, -9], [14, -9]]) pine(kit, x, y, 1);
  },

  "rumeli-feneri"(kit) {
    kit.tube("#bfae92", [0, 0, -0.4], 13, 11, 2, 16);
    kit.at(0, 0, 1.6, 0, () => lighthouse(kit, 30, 3.8, () => "#f8f8f4", "#5d7f8f"));
    kit.box("#f7f1e3", [8, 3, 1.6], [7, 5, 3.4]);
    hipped(kit, ROOF, [8, 3, 5], 7, 5, 1.8);
  },

  arboretum(kit) {
    lawn(kit, 30);
    kit.tube(WATER, [2, -4, 0.4], 14, 14, 0.2, 26);
    const fall = ["#d9793a", "#e2a23a", "#b8533a", "#86b372", "#c9b13f", "#9cc386", "#cf5f3f"];
    for (let i = 0; i < 15; i++) tree(kit, 2 + Math.cos(i * 0.42) * (20 + (i % 3) * 3), -4 + Math.sin(i * 0.42) * (20 + (i % 3) * 3), 1 + (i % 4) * 0.14, fall[i % fall.length]);
    // Ahşap iskele
    kit.box("#b98a5a", [2, -14, 0.6], [2.6, 12, 0.3]);
    kit.box("#b98a5a", [2, -8, 0.6], [6, 4, 0.3]);
    boat(kit, 8, 1, 30, 0.7);
  },

  yoros(kit) {
    kit.tube("#b8c79a", [0, 0, -0.3], 42, 38, 2, 20);
    kit.at(0, 0, 1.7, 0, () => {
      const p: [number, number][] = [[-26, -14], [-22, 16], [8, 24], [28, 8], [18, -18]];
      p.forEach(([x, y], i) => tower(kit, x, y, i === 2 || i === 3 ? 6 : 4.2, [13, 10, 21, 19, 9][i]));
      rampart(kit, p[0], p[1], 7);
      rampart(kit, p[1], p[2], 8);
      rampart(kit, p[2], p[3], 11);
      rampart(kit, p[3], p[4], 6);
      for (const [x, y] of [[-4, 0], [6, -6], [-12, 6]]) tree(kit, x, y, 0.9);
    });
  },

  beylerbeyi(kit) {
    palace(kit, { l: 62, w: 32, h: 15, wall: "#f3e6cf", floors: 2, mid: 22 });
    for (const s of [-1, 1]) {
      // Deniz köşkleri
      kit.at(s * 42, -20, 0, 0, () => {
        kit.tube("#fbf6ea", [0, 0, 0], 4.4, 4.2, 6, 8);
        kit.cone(LEAD_DARK, [0, 0, 6], 5.6, 5, 8);
        kit.cone(GOLD, [0, 0, 10.8], 0.3, 1.6, 5);
      });
      for (const y of [4, 14]) cypress(kit, s * 40, y, 1.1);
    }
  },

  kucuksu(kit) {
    kit.box("#e2d8c2", [0, 0, 0], [34, 28, 1]);
    kit.box("#f8f1e2", [0, 0, 1], [24, 18, 13]);
    windows(kit, [0, 0, 1], [24, 18, 13], 2, 3.6, [1.5, 0.66]);
    for (const z of [7.2, 13.8]) kit.box("#ffffff", [0, 0, z], [25.2, 19.2, 0.6]);
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) kit.box("#ffffff", [-11 + i * 2, s * 9.3, 14.4], [0.5, 0.5, 1.5]);
    // Denize inen kıvrık merdiven
    for (let i = 0; i < 5; i++) kit.tube("#ffffff", [0, -9, 0], 9 - i * 1.3, 9 - i * 1.3, 0.8 + i * 0.7, 20);
    columns(kit, "#ffffff", -10, 4.2, 5, [-3.4, 3.4], 0.4);
    kit.box("#ffffff", [0, -9.8, 9.2], [9, 2.4, 0.6]);
    for (const [x, y] of [[-20, 6], [20, 6], [-19, -6], [19, -6]]) tree(kit, x, y, 1.1);
  },

  "anadolu-hisari"(kit) {
    kit.box(STONE, [0, 0, 0], [11, 11, 20]);
    kit.box(STONE_DARK, [0, 0, 20], [12, 12, 0.8]);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      kit.box(STONE, [-4.6 + i * 3.1, s * 5.4, 20.8], [1.5, 1.1, 1.6]);
      kit.box(STONE, [s * 5.4, -4.6 + i * 3.1, 20.8], [1.1, 1.5, 1.6]);
    }
    const p: [number, number][] = [[-15, -13], [15, -13], [17, 12], [-14, 14]];
    p.forEach(([x, y]) => tower(kit, x, y, 3.6, 11));
    p.forEach((a, i) => i !== 1 && rampart(kit, a, p[(i + 1) % 4], 7));
    for (let i = 0; i < 3; i++) house(kit, 24 + i * 5.4, -10, ["#e8a37d", "#a9c7dc", "#f0c25a"][i], 2);
    boat(kit, 2, -21, 8);
    boat(kit, 14, -22, -6, 0.8);
  },

  "camlica-tepesi"(kit) {
    lawn(kit, 24);
    kit.tube(PATH, [0, 0, 0.3], 11, 11, 0.25, 22);
    kit.box("#f7f1e3", [0, 0, 0.4], [13, 8, 5]);
    windows(kit, [0, 0, 0.4], [13, 8, 5], 1, 3);
    hipped(kit, "#a9604e", [0, 0, 5.4], 15.5, 10.5, 3.6);
    [[-8, -9], [0, -10], [8, -9]].forEach(([x, y], i) => table(kit, x, y, ["#d3202e", "#f7f1e3", "#2f7fb5"][i]));
    for (const [x, y] of [[-16, 6], [-12, 14], [0, 17], [12, 14], [16, 5], [-17, -5], [18, -5]]) pine(kit, x, y, 1.25);
    bench(kit, -13, -13, 40);
    bench(kit, 13, -13, -40);
  },

  "moda-iskelesi"(kit) {
    kit.box("#cfc6b6", [0, 14, 0], [5, 22, 1.2]);
    kit.box("#d9d2c2", [0, 0, 0], [21, 17, 1.4]);
    kit.box("#f5ead2", [0, 0, 1.4], [15, 11, 6.4]);
    for (const s of [-1, 1]) for (const x of range(4, -5.4, 5.4)) {
      kit.box("#2f8f9b", [x, s * 5.55, 2.2], [2.5, 0.16, 4]);
      kit.box(GLASS, [x, s * 5.62, 2.2], [1.8, 0.16, 3.4]);
    }
    kit.box("#2f8f9b", [0, 0, 7.4], [15.2, 11.2, 0.9]);
    hipped(kit, ROOF, [0, 0, 8.3], 17, 13, 3.4);
    for (const s of [-1, 1]) for (const x of range(6, -9.4, 9.4)) kit.rod("#ffffff", [x, s * 7.9, 1.4], [x, s * 7.9, 2.7], 0.1, 4);
    boat(kit, 14, -8, 60);
  },

  sureyya(kit) {
    kit.box("#f3e4cb", [0, 0, 0], [28, 36, 16]);
    windows(kit, [0, 2, 1], [28, 32, 14], 3, 4.4);
    kit.box("#fbf6ea", [0, -18.4, 0], [28.6, 1.2, 17]);
    columns(kit, "#ffffff", -19.6, 1, 10, range(6, -9, 9), 0.7);
    kit.box("#fbf6ea", [0, -19, 11.6], [22, 3, 1.4]);
    kit.at(0, -19, 13, 0, () => kit.extrude("#fbf6ea", [[-11, 0], [11, 0], [0, 4]], 2.8));
    kit.ball("#d8b765", [0, -20.6, 14.6], [1.6, 0.3, 1.1], 1);
    for (const x of [-7.2, 0, 7.2]) kit.box("#8a4c42", [x, -19.05, 1], [2.6, 0.3, 5]);
    for (let i = 0; i < 3; i++) kit.box("#e2d8c2", [0, -21.4 - i, 0], [24, 1, 1 - i * 0.3]);
    hipped(kit, "#a9746a", [0, 1, 16], 28, 34, 3.6);
  },

  boga(kit) {
    kit.tube("#d9cdb4", [0, 0, 0], 5, 5, 0.3, 24);
    kit.box("#e6e0d4", [0, 0, 0.3], [5.4, 2.6, 1.5]);
    const b = "#93a07c";
    kit.ball(b, [-0.2, 0, 3.7], [2.1, 0.9, 1], 2);
    kit.ball(b, [1.3, 0, 4], [1.15, 0.95, 1.15], 2);
    kit.ball(b, [2.7, 0, 3.7], [0.72, 0.46, 0.56], 1);
    for (const s of [-1, 1]) {
      kit.rod("#d8cfa8", [2.5, s * 0.36, 4.1], [2.9, s * 0.95, 4.5], 0.11, 6);
      kit.rod("#d8cfa8", [2.9, s * 0.95, 4.5], [3.3, s * 0.9, 4.9], 0.07, 6);
      kit.rod(b, [1.4, s * 0.5, 3.4], [1.75, s * 0.55, 1.8], 0.24, 7);
      kit.rod(b, [-1.5, s * 0.5, 3.4], [-1.75, s * 0.55, 1.8], 0.25, 7);
    }
    kit.rod(b, [-2.2, 0, 4], [-2.9, 0.2, 4.7], 0.1, 5);
    kit.rod(b, [-2.9, 0.2, 4.7], [-3.2, 0.3, 3.7], 0.08, 5);
  },

  "fenerbahce-feneri"(kit) {
    lawn(kit, 17);
    kit.at(-4, -6, 0.3, 0, () => lighthouse(kit, 26, 2.9, () => "#fbfbf6", "#b8433a"));
    kit.box("#f7f1e3", [4, -5, 0], [7, 5, 3.4]);
    hipped(kit, ROOF, [4, -5, 3.4], 7, 5, 1.8);
    for (const [x, y] of [[-11, 6], [-3, 10], [6, 9], [12, 3], [-12, -3]]) pine(kit, x, y, 1.15);
    bench(kit, 9, -11, -30);
  },

  hidiv(kit) {
    lawn(kit, 36);
    const wall = "#f1e3c6";
    kit.box(wall, [4, 0, 0], [40, 22, 13]);
    windows(kit, [4, 0, 0], [40, 22, 13], 2, 4.4, [2, 0.64]);
    kit.tube(wall, [24, 0, 0], 11, 11, 13, 20);
    for (let i = 0; i < 12; i++) for (const z of [2, 8]) kit.box(GLASS, [24 + Math.cos(i * 0.524) * 10.9, Math.sin(i * 0.524) * 10.9, z], [1.3, 1.3, 3.4]);
    for (const z of [6.3, 12.8]) {
      kit.box("#fbf6ea", [4, 0, z], [40.8, 22.8, 0.5]);
      kit.tube("#fbf6ea", [24, 0, z], 11.4, 11.4, 0.5, 20);
    }
    hipped(kit, "#a9604e", [2, 0, 13.3], 38, 21, 4);
    kit.cone("#a9604e", [24, 0, 13.3], 11.6, 4.4, 20);
    kit.box(wall, [-14, -6, 0], [7, 7, 28]);
    windows(kit, [-14, -6, 14], [7, 7, 13], 2, 3, [1.4, 0.6]);
    kit.box("#fbf6ea", [-14, -6, 28], [8.4, 8.4, 0.7]);
    kit.box("#a9604e", [-14, -6, 28.7], [8, 8, 5], 0.05);
    for (const [c, x, y] of [["#d3202e", -4, -19], ["#e98ab0", 8, -20], ["#f7f3ea", 20, -19]] as const) tulips(kit, x, y, 3.6, c, 20);
    for (const [x, y] of [[-27, 8], [-24, 18], [-8, 24], [10, 24], [30, 17], [-29, -10]]) tree(kit, x, y, 1.35);
  },

  buyukada(kit) {
    // Sekizgen iskele binası, ahşap köşk ve bisikletler
    kit.box("#d9d2c2", [0, 0, 0], [56, 20, 0.8]);
    kit.box("#f0dcc0", [-8, 0, 0.8], [26, 13, 7]);
    for (const x of range(6, -19, 3)) for (const s of [-1, 1]) kit.box(GLASS, [x, s * 6.55, 2], [2.3, 0.2, 4.2]);
    kit.box("#c4614d", [-8, 0, 7.4], [26.4, 13.4, 0.7]);
    kit.tube("#f0dcc0", [-8, 0, 7.8], 6, 6, 5, 8);
    kit.cone("#c4614d", [-8, 0, 12.8], 7.2, 5, 8);
    kit.at(18, 2, 0.8, 0, () => {
      kit.box("#fbfaf4", [0, 0, 0], [12, 10, 10]);
      windows(kit, [0, 0, 0], [12, 10, 10], 3, 3);
      kit.box("#fbfaf4", [0, -6, 3.4], [7, 3, 0.4]);
      columns(kit, "#fbfaf4", -7.2, 0, 3.4, [-3, 3], 0.2);
      hipped(kit, "#7d8b91", [0, 0, 10], 13, 11, 4);
    });
    for (const [x, y] of [[8, -7], [11, -7.4], [14, -6.8]]) {
      for (const s of [-1, 1]) kit.rod("#20282c", [x + s * 0.8, y - 0.05, 1.5], [x + s * 0.8, y + 0.05, 1.5], 0.6, 12);
      kit.rod("#2f7fb5", [x - 0.8, y, 1.5], [x + 0.7, y, 2.5], 0.09, 5);
      kit.rod("#2f7fb5", [x + 0.8, y, 1.5], [x + 0.6, y, 2.7], 0.09, 5);
    }
    for (const [x, y] of [[-25, 6], [27, -6], [9, 7]]) pine(kit, x, y, 0.95);
  },

  "aya-yorgi"(kit) {
    kit.tube("#b8c79a", [0, 0, -0.3], 21, 17, 3, 18);
    kit.at(0, 0, 2.7, 0, () => {
      kit.box("#e9dcc2", [0, 0, 0], [15, 9.5, 6.4]);
      windows(kit, [0, 0, 0], [15, 9.5, 6.4], 1, 3.6);
      hipped(kit, ROOF, [0, 0, 6.4], 15, 9.5, 2.8);
      kit.box("#e9dcc2", [-9, 0, 0], [4, 4, 11]);
      kit.box(GLASS, [-11.05, 0, 7.4], [0.2, 1.5, 2.4]);
      kit.cone(LEAD_DARK, [-9, 0, 11], 3, 3.6, 8);
      kit.rod(GOLD, [-9, 0, 14.4], [-9, 0, 17], 0.14, 5);
      kit.rod(GOLD, [-9, -0.7, 16.1], [-9, 0.7, 16.1], 0.14, 5);
      for (const [x, y] of [[11, 7], [12, -6], [-3, 11], [-12, -8]]) pine(kit, x, y, 0.95);
    });
  },

  heybeliada(kit) {
    kit.tube("#9cbf88", [0, 0, -0.3], 44, 38, 4, 22);
    kit.at(0, 0, 3.7, 0, () => {
      kit.box("#f3e4cb", [0, 0, 0], [48, 16, 14]);
      windows(kit, [0, 0, 0], [48, 16, 14], 3, 4);
      kit.box("#f3e4cb", [0, -4, 0], [14, 18, 17]);
      windows(kit, [0, -4, 0], [14, 18, 17], 3, 3.8);
      kit.at(0, -13, 17, 0, () => kit.extrude("#fbf6ea", [[-7.4, 0], [7.4, 0], [0, 4]], 1.2));
      hipped(kit, "#b9735a", [0, 0, 14], 48, 16, 3.4);
      for (let i = 0; i < 15; i++) pine(kit, Math.cos(i * 0.42 + 0.3) * 33, Math.sin(i * 0.42 + 0.3) * (24 + (i % 2) * 3), 1.1);
    });
  },

  panorama(kit) {
    kit.box("#d9dee0", [0, 0, 0], [54, 50, 0.6]);
    kit.tube("#dfe6e8", [0, 0, 0.6], 19, 19, 12, 32);
    for (let i = 0; i < 24; i++) kit.box("#b9c5c9", [Math.cos(i * 0.262) * 19, Math.sin(i * 0.262) * 19, 0.6], [0.7, 0.7, 12]);
    kit.dome("#8fb1bf", [0, 0, 12.6], 19, 0.56, 32);
    kit.box("#c4614d", [0, -20, 0.6], [16, 6, 6]);
    kit.box(GLASS, [0, -23.1, 0.8], [8, 0.3, 4]);
    // Şahi topu
    kit.rod("#8a6f3a", [-18, -22, 2.4], [-11, -22, 3.6], 1.1, 12);
    kit.box("#6b4a2a", [-16, -22, 0.6], [5, 2.6, 1.2]);
  },

  akvaryum(kit) {
    kit.box("#d9dee0", [0, 0, 0], [92, 66, 0.6]);
    kit.box("#4f93b5", [0, 4, 0.6], [78, 46, 13]);
    for (let i = 0; i < 13; i++) kit.box(i % 2 ? "#6fb0cc" : "#3f7f9f", [-36 + i * 6, -19.2, 1], [5.4, 0.4, 12]);
    // Çatıda kocaman köpekbalığı
    kit.at(0, 2, 18, 18, () => {
      const c = (_x: number, _y: number, z: number) => (z < -0.9 ? "#f3f6f6" : "#5f7f92");
      kit.ball(c, [0, 0, 0], [17, 4.4, 4.2], 2);
      kit.faces("#5f7f92", [[[3, 0, 3.4], [-4, 0, 3.4], [-4.6, 0, 9]], [[-15, 0, 0.6], [-20, 0, 7.4], [-18, 0, 0]], [[-15, 0, 0], [-18, 0, 0], [-20, 0, -4.4]]]);
      for (const s of [-1, 1]) {
        kit.faces("#5f7f92", [[[4, s * 3.6, -1.6], [-2, s * 3.6, -1.6], [-5, s * 11, -3.4]]]);
        kit.ball("#10181d", [12, s * 2.6, 1], 0.6, 1);
      }
    });
  },

  "sile-feneri"(kit) {
    kit.tube("#bfae92", [0, 0, -0.4], 11, 9, 2, 14);
    kit.at(0, 0, 1.6, 0, () => {
      lighthouse(kit, 22, 3.6, (i) => (i % 2 ? "#23292d" : "#fbfbf6"), "#23292d");
      kit.box("#f7f1e3", [6.4, 0, 0], [6, 5, 3.2]);
      hipped(kit, ROOF, [6.4, 0, 3.2], 6, 5, 1.6);
    });
  },
};
