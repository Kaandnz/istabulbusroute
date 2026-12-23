/** Hat kimliğinden kod, renk ve türe giden tek sözlük. Rozetler, tabela ve harita bunu kullanır. */
import { DAY, NIGHT, type Palette } from "./palette";
import { t } from "./i18n";
import type { Group, LineInfo, Mode } from "./types";

export const GROUP_OF: Record<Mode, Group> = {
  bus: "bus",
  metrobus: "metrobus",
  metro: "rail",
  tram: "rail",
  funicular: "rail",
  cable: "rail",
  train: "rail",
  ferry: "ferry",
  minibus: "minibus",
  dolmus: "minibus",
};

export const GROUPS: Group[] = ["bus", "metrobus", "rail", "ferry", "minibus"];

const GROUP_NAMES: Record<Group, string> = {
  bus: "Otobüs",
  metrobus: "Metrobüs",
  rail: "Raylı",
  ferry: "Vapur",
  minibus: "Minibüs, dolmuş",
};

const MODE_NAMES: Record<Mode, string> = {
  bus: "Otobüs",
  metrobus: "Metrobüs",
  metro: "Metro",
  tram: "Tramvay",
  funicular: "Füniküler",
  cable: "Teleferik",
  train: "Marmaray",
  ferry: "Vapur",
  minibus: "Minibüs",
  dolmus: "Dolmuş",
};

export const groupName = (group: Group) => t(GROUP_NAMES[group]);
export const modeName = (mode: Mode) => t(MODE_NAMES[mode]);

const unknown = (id: string): LineInfo => ({
  id,
  code: id.replace(/^\w+:/, ""),
  name: "",
  mode: "bus",
  color: "",
  operator: "",
  source: "",
  note: "",
  weekdayTrips: 0,
});

let known = new Map<string, LineInfo>();

export function registerLines(lines: LineInfo[]) {
  known = new Map(lines.map((l) => [l.id, l]));
}
export const lineOf = (id: string): LineInfo => known.get(id) ?? unknown(id);
export const groupOfLine = (id: string): Group => GROUP_OF[lineOf(id).mode];

/** Vapurların yolcunun bildiği bir kodu yok; rozette tür adı yazar. */
export const labelOf = (line: LineInfo) => line.code || modeName(line.mode);

type RGB = [number, number, number];
export const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const luminance = (c: RGB) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const mix = (c: RGB, to: number, k: number) => c.map((v) => v + (to - v) * k) as RGB;

/**
 * Resmî hat rengini zeminde okunur hale getirir: M9'un sarısı gündüz, M5'in koyu moru gece
 * haritada kaybolur. Ton korunur, yalnızca açıklığı değişir.
 */
function readable(hex: string, night: boolean): string {
  let c = rgb(hex);
  for (let i = 0; i < 30; i++) {
    const l = luminance(c);
    if (night ? l >= 0.2 : l <= 0.34) break;
    c = mix(c, night ? 255 : 0, 0.07);
  }
  return toHex(c);
}

const cache = new Map<string, string>();
/** Hattın haritada ve rozette kullanılan rengi. */
export function colorOf(id: string, night: boolean): string {
  const key = `${id}|${night}`;
  let color = cache.get(key);
  if (!color) {
    const line = lineOf(id);
    color = line.color ? readable(line.color, night) : groupColor(GROUP_OF[line.mode], night ? NIGHT : DAY);
    if (known.size) cache.set(key, color);
  }
  return color;
}
export const groupColor = (group: Group, p: Palette): string => p[group];

/** Bu renkteki zeminin üstünde okunan yazı. */
export const inkOn = (hex: string) => (luminance(rgb(hex)) > 0.24 ? "#10181d" : "#ffffff");
