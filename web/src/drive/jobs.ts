/** Gerçek hattan vardiya: güzergâhın bir bölümü, durakları ve tarifedeki süresi. */
import { t as tr } from "../i18n";
import { colorOf, inkOn } from "../lines";
import type { LatLon, LineInfo, Mode, Pattern } from "../types";
import { DUTIES } from "./fleet";

export interface ShiftPlan {
  line: string;
  code: string;
  mode: Mode;
  pattern: number;
  color: string;
  ink: string;
  to: string;
  /** Hattın bütün çizgisi, [boylam, enlem]. */
  points: [number, number][];
  /** Vardiyadaki duraklar: çizgiye oturan yeri ve ilk durağa göre varış saniyesi. */
  stops: { name: string; lat: number; lon: number; due: number; waiting: number }[];
  /** Hattın kaçıncı durağından başladığı ve toplamı. */
  first: number;
  total: number;
}

/**
 * Hattın durakları. Dolmuşun ve birçok minibüsün yalnız iki ucu bellidir; arada yolcu yol kenarında el eder,
 * araç da orada durur.
 */
function haltsOf(info: LineInfo, { stops, shape, length }: Pattern): { name: string; lat: number; lon: number; frac: number }[] {
  if ((info.mode !== "dolmus" && info.mode !== "minibus") || length / stops.length < 1100) return stops;
  const along = [0];
  for (let i = 1; i < shape.length; i++) along.push(along[i - 1] + Math.hypot((shape[i][0] - shape[i - 1][0]) * 84000, (shape[i][1] - shape[i - 1][1]) * 111000));
  const whole = along[along.length - 1];
  const n = Math.max(2, Math.round(whole / 520));
  let i = 1;
  return Array.from({ length: n + 1 }, (_, k) => {
    if (k === 0) return stops[0];
    if (k === n) return stops[stops.length - 1];
    // Aralıklar birbirinin aynı olmasın.
    const at = ((k + Math.sin(k * 12.9) * 0.22) / n) * whole;
    while (i < along.length - 1 && along[i] < at) i++;
    const t = (at - along[i - 1]) / (along[i] - along[i - 1] || 1);
    const [a, b] = [shape[i - 1], shape[i]];
    return { name: tr("Yolcu el ediyor"), lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, frac: a[2] + (b[2] - a[2]) * t };
  });
}

/** `first` verilmezse bakılan yere en yakın duraktan başlar. */
export function planShift(info: LineInfo, pattern: Pattern, near: LatLon | null, first?: number): ShiftPlan {
  const duty = DUTIES[info.mode];
  const { shape } = pattern;
  const stops = haltsOf(info, pattern);
  const count = Math.min(duty.stops, stops.length);
  let from = first ?? 0;
  if (first === undefined && near) {
    const away = stops.map((s) => Math.hypot((s.lat - near.lat) * 111000, (s.lon - near.lon) * 84000));
    from = away.indexOf(Math.min(...away));
  }
  from = Math.max(0, Math.min(from, stops.length - count));
  const times = Object.values(pattern.trips).flat().map((t) => t[1]).sort((a, b) => a - b);
  // Tarifesi sıklıkla verilen hatta süre, saatte on sekiz kilometreden türetilir.
  const whole = times[times.length >> 1] || pattern.length / 5;
  /** Zaman oranının çizgideki yeri. */
  const spot = (frac: number) => {
    let i = 1;
    while (i < shape.length - 1 && shape[i][2] < frac) i++;
    const [a, b] = [shape[i - 1], shape[i]];
    const k = Math.min(1, Math.max(0, (frac - a[2]) / (b[2] - a[2] || 1)));
    return { lon: a[0] + (b[0] - a[0]) * k, lat: a[1] + (b[1] - a[1]) * k };
  };
  const [low, high] = info.mode === "metro" || info.mode === "train" || info.mode === "ferry" || info.mode === "metrobus" ? [8, 17] : info.mode === "cable" || info.mode === "dolmus" ? [2, 5] : [3, 10];
  const part = stops.slice(from, from + count);
  const color = colorOf(info.id, false);
  return {
    line: info.id,
    code: info.code,
    mode: info.mode,
    pattern: pattern.id,
    color,
    ink: inkOn(color),
    to: pattern.to,
    points: shape.map(([lon, lat]) => [lon, lat]),
    stops: part.map((s, i) => ({ name: s.name, ...spot(s.frac), due: whole * (s.frac - part[0].frac), waiting: i === part.length - 1 ? 0 : low + Math.floor(Math.random() * (high - low + 1)) })),
    first: from,
    total: stops.length,
  };
}
