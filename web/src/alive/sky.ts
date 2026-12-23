/** O saatin havası: bugünün saatlik tahmini ya da kullanıcının seçtiği. */
import { getLive } from "../live";
import { alive } from "./state";
import type { Sky } from "./weather";

export interface SkyNow {
  sky: Sky;
  /** Yağışın veya sisin gücü, 0..1. */
  strength: number;
  /** Ekranda sağa savurma, 0..1. */
  wind: number;
  /** "9°"; elle seçilmiş havada yok. */
  temp: number | null;
  /** Bulutluluk, 0..1. */
  cloud: number;
  name: string;
}

/** Dünya Meteoroloji Örgütü hava kodları. */
function read(code: number): [Sky, number, string] {
  if (code === 0) return ["clear", 0, "açık"];
  if (code <= 2) return ["clear", 0, "parçalı bulutlu"];
  if (code === 3) return ["clear", 0, "kapalı"];
  if (code <= 48) return ["fog", 1, "sisli"];
  if (code <= 57) return ["rain", 0.3, "çisentili"];
  if (code <= 67) return ["rain", code % 10 >= 5 ? 1 : code % 10 >= 3 ? 0.75 : 0.5, "yağmurlu"];
  if (code <= 77) return ["snow", code >= 75 ? 1 : 0.65, "karlı"];
  if (code <= 82) return ["rain", code === 82 ? 1 : 0.7, "sağanak yağışlı"];
  if (code <= 86) return ["snow", 0.8, "karlı"];
  return ["rain", 1, "fırtınalı"];
}

const CHOSEN: Record<Sky, string> = { clear: "açık", rain: "yağmurlu", snow: "karlı", fog: "sisli" };

export function skyNow(t: number): SkyNow {
  const { sky } = alive.get();
  if (sky !== "real") return { sky, strength: 0.9, wind: 0.3, temp: null, name: CHOSEN[sky], cloud: sky === "clear" ? 0 : 0.85 };
  const { weather } = getLive();
  const h = Math.floor(t / 3600) % 24;
  if (!weather || weather.code[h] == null) return { sky: "clear", strength: 0, wind: 0, temp: null, name: "", cloud: 0 };
  const [kind, strength, name] = read(weather.code[h]);
  return { sky: kind, strength, wind: Math.min(1, weather.wind[h] / 45), temp: Math.round(weather.temp[h]), name, cloud: weather.code[h] < 1 ? 0 : weather.code[h] < 3 ? 0.3 : 0.75 };
}
