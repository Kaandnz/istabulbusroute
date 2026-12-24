/**
 * Gerçek araç kayıtlarından kesilen sesler (`ses/*.m4a`). Motorlar birkaç devirde perdesi sabitlenmiş, başı
 * sonuna uyan döngülerdir; çalarken devre göre aralarında geçilir. Web Audio gerektirmez, sınanabilir.
 */
import type { CarId } from "./garage.ts";

export type VoiceId = CarId | "tren" | "tramvay" | "vapur" | "teleferik";
/** Ateşleme frekansı (Hz), dosyadaki başı ve uzunluğu (sn), çalma hızı. */
export type Loop = [f: number, at: number, long: number, tune: number];

const LOOPS = {
  charger: [[78, 0.1, 4.41231, 1], [139.97, 4.71231, 3.07216, 0.84], [199.95, 7.98447, 3.22409, 0.84], [225.97, 11.40856, 3.14984, 0.84], [264.68, 14.75841, 3.09678, 0.84]],
  mustang: [[84.1, 0.1, 3.04353, 1], [166.63, 3.34353, 3.02281, 1], [238.04, 6.56634, 2.99397, 1], [269.01, 9.76031, 3.03362, 1], [315.09, 12.99394, 2.99837, 1]],
  sahin: [[46.46, 0.1, 2.58619, 1], [60.61, 2.88619, 3.16834, 1], [79.3, 6.25453, 3.03091, 1], [109.24, 9.48544, 3.15256, 1], [137.45, 12.838, 3.22881, 1]],
  accord: [[63.77, 0.1, 2.88641, 1], [74.96, 3.18641, 2.93456, 1], [94.83, 6.32097, 2.99403, 1], [114.88, 9.515, 3.09716, 1], [129.33, 12.81216, 3.02775, 1]],
  broadway: [[39.97, 0.1, 3.09578, 1], [62.7, 3.39578, 3.00256, 1], [92.99, 6.59834, 3.05041, 1], [112.42, 9.84875, 2.98694, 1], [153.47, 13.03569, 3.10019, 1]],
  taksi: [[27.74, 0.1, 2.88437, 1], [48.56, 3.18438, 3.04044, 1], [60.83, 6.42481, 2.83544, 1], [78.68, 9.46025, 3.14853, 1], [101.94, 12.80878, 3.18241, 1]],
  minibus: [[27.5, 0.1, 3.91375, 1], [65.43, 4.21375, 2.75634, 1], [78.93, 7.17009, 3.24094, 1], [94.74, 10.61103, 3.12672, 1], [126.4, 13.93775, 3.19525, 1]],
  otobus: [[26.12, 0.1, 4.34209, 1], [42.69, 4.64209, 2.675, 1], [64.4, 7.51709, 3.07441, 1], [82.24, 10.7915, 2.99203, 1]],
} satisfies Record<string, Loop[]>;
export type EngineFile = keyof typeof LOOPS;
export interface EngineVoice {
  file: EngineFile;
  loops: Loop[];
  /** Bütün motorun perdesi; aynı kayıttan başka gövde. */
  tune: number;
  /** Kırmızı çizgide, en tiz döngünün kaç katına çıkılacağı. */
  top: number;
  loud: number;
  /** Alt seslerin payı, dB. */
  low: number;
  /** Gaz kesikken duyulan üst sınır, Hz. */
  dull: number;
  /** Gaz kesilince egzozun patlama olasılığı, saniyede. */
  pops: number;
  /** Marşın çalma hızı. */
  crank: number;
}
const voice = (file: EngineFile, own: Partial<EngineVoice> = {}): EngineVoice => ({ file, loops: LOOPS[file], tune: 1, top: 1.14, loud: 1, low: 0, dull: 2300, pops: 0, crank: 1, ...own });

/** Elektrikliler ve raylılar burada yoktur; onların motoru yoktur ya da yürüyüş sesinin içindedir. */
export const ENGINES: Partial<Record<VoiceId, EngineVoice>> = {
  charger: voice("charger", { loud: 1.12, low: 6, dull: 2100, pops: 0.4, crank: 0.8 }),
  mustang: voice("mustang", { loud: 1.06, low: 3, dull: 2600, pops: 0.6, crank: 0.86 }),
  sahin: voice("sahin", { low: 2, dull: 2900, pops: 1.2, crank: 0.95 }),
  accord: voice("accord", { loud: 0.92, dull: 2200, crank: 1.06 }),
  broadway: voice("broadway", { loud: 0.86, dull: 2600 }),
  taksi: voice("taksi", { loud: 0.92, low: 2, dull: 2300, crank: 0.9 }),
  minibus: voice("minibus", { low: 3, top: 1.08, crank: 0.82 }),
  dolmus: voice("minibus", { tune: 1.07, low: 1, top: 1.08, dull: 3100, crank: 0.86 }),
  otobus: voice("otobus", { loud: 1.1, low: 5, dull: 1800, crank: 0.62 }),
  metrobus: voice("otobus", { tune: 0.93, loud: 1.05, low: 4, dull: 2100, crank: 0.62 }),
  vapur: voice("otobus", { tune: 0.6, loud: 1.1, low: 8, dull: 400, top: 0.9 }),
};

/** Tek dosyadaki kısa sesler ve iki yürüyüş döngüsü: başı ve uzunluğu, sn. */
export const SHOTS = {
  mars: [0.06, 1.47],
  korna: [1.65, 1.03],
  otokorna: [2.8, 1.61],
  duduk: [4.53, 3.18],
  ac: [7.83, 1.85],
  kapa: [9.8, 2.35],
  metro: [12.31, 6.9],
  tramvay: [19.41, 8.6],
} as const;

/** Kayıtların sahipleri; hepsi kısaltıldı ve döngüye çevrildi. */
export const CREDITS: { name: string; by: string; licence: string; page: string }[] = [
  { name: "Dodge Super Bee", by: "DREAMGOATINC", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Dodge_Super_Bee_-_engine_and_exhaust_sound_(YouTube_a-ZakNJM4SQ).opus" },
  { name: "Pontiac GTO", by: "Luciano's Classics", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Pontiac_GTO_-_engine_and_exhaust_sound_(YouTube_Ub3c7nxJC5w).opus" },
  { name: "Lada 2101", by: "Adrian _ (Adrijen)", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Lada_2101_-_engine_and_exhaust_sound_(YouTube_yh69aBgYD30).opus" },
  { name: "Honda Accord", by: "djindoe", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Honda_Accord_-_engine_and_exhaust_sound_(YouTube_rO67a1hqacY).opus" },
  { name: "Renault Twingo", by: "Sound Effects HD Indie Studios", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Renault_Twingo_(2002)_-_engine_and_exhaust_sound_(YouTube_1iwuiuqE2QY).opus" },
  { name: "Volkswagen Passat B5 1.9 TDI", by: "tomeko0o3769", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Volkswagen_Passat_B5_1.9_TDI_(remapped,_185_hp)_-_engine_and_exhaust_sound_(YouTube_12P7SQ_48k4).opus" },
  { name: "Peugeot 306 TD", by: "Symba205", licence: "CC BY 3.0", page: "https://commons.wikimedia.org/wiki/File:Peugeot_306_TD_-_engine_and_exhaust_sound_(YouTube_m_Yb2OAQCJE).opus" },
  { name: "City Bus MAN SG 220, engine", by: "Work With Sounds, Technical Museum of Slovenia", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_CityBusMANSG220engine.ogg" },
  { name: "City Bus MAN SG 220, door", by: "Work With Sounds, Technical Museum of Slovenia", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_CityBusMANSG220dooropeningclosing.ogg" },
  { name: "City Bus MAN SG 220, horn", by: "Work With Sounds, Technical Museum of Slovenia", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_CityBusMANSG220horn.ogg" },
  { name: "Metro", by: "Work With Sounds, La Fonderie", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_Metro.ogg" },
  { name: "102N tram, motorman's cabin", by: "Work With Sounds, Museum of Municipal Engineering", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_102Ntrammotormanscabin.ogg" },
  { name: "Cruise ship Albatros ship horn", by: "Tvabutzku1234", licence: "CC0", page: "https://commons.wikimedia.org/wiki/File:Cruise_ship_Albatros_ship_horn.ogg" },
  { name: "Volkswagen Beetle, horn", by: "Work With Sounds, Technical Museum of Slovenia", licence: "CC BY 4.0", page: "https://commons.wikimedia.org/wiki/File:WWS_VolkswagenBeetle8211horn.ogg" },
];

/** Kontak açılınca motorun tutuştuğu an, marş kaydının içinde (sn). */
export const CATCH = 0.72;

/** Devrin karşılığı olan ateşleme frekansı: rölanti en pes, kırmızı çizgi en tiz döngüdedir. */
export function pitchOf({ loops, top }: EngineVoice, u: number): number {
  const [low, high] = [loops[0][0], loops[loops.length - 1][0] * top];
  return low + (high - low) * Math.min(1.05, Math.max(0, u));
}
/** Frekansa komşu iki döngünün payı ve çalma hızı. */
export function blend({ loops, tune }: EngineVoice, f: number): { gain: number; speed: number }[] {
  const at = Math.log2(Math.max(f, 1));
  return loops.map(([ref, , , own], i) => {
    const here = Math.log2(ref);
    const [below, above] = [i ? Math.log2(loops[i - 1][0]) : -Infinity, i < loops.length - 1 ? Math.log2(loops[i + 1][0]) : Infinity];
    const k = at < here ? (below === -Infinity ? 1 : (at - below) / (here - below)) : above === Infinity ? 1 : (above - at) / (above - here);
    return { gain: Math.sin((Math.min(1, Math.max(0, k)) * Math.PI) / 2), speed: Math.min(2.2, Math.max(0.4, f / ref)) * own * tune };
  });
}
