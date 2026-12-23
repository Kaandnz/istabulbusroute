/** Gökyüzünün saate göre rengi. Three.js gerektirmez: hem 3D sahne hem panelin tepesi kullanır. */
import { sunAt } from "../map/sun";

/** [güneş yüksekliği, güneş, ortam, tepe, ufuk, tül, tül oranı, gölge] */
export const SKY_KEYS: [number, string, string, string, string, string, number, number][] = [
  [-12, "#475674", "#2f374b", "#050c1e", "#1c375c", "#14213c", 0, 0],
  [-7, "#575d84", "#3d4660", "#0c1938", "#4a4874", "#2c2c5c", 0.1, 0],
  [-3, "#bd8088", "#8f88a4", "#2b3a68", "#d98a72", "#a2587a", 0.2, 0.1],
  [0.5, "#ffa76c", "#c3b2bc", "#5272a8", "#ffb070", "#ff8a5a", 0.2, 0.26],
  [5, "#ffc893", "#d6cbc8", "#6c9fd0", "#ffd9a4", "#ffb070", 0.17, 0.3],
  [13, "#ffe6c4", "#d2d2d2", "#68a5da", "#dbe6ea", "#ffe0b0", 0.07, 0.28],
  [28, "#fff3e0", "#d8dce0", "#5c9fdc", "#c9dfec", "#ffffff", 0, 0.25],
];

const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export interface SkyTone {
  zenith: string;
  horizon: string;
  /** Gök üstündeki yazı. */
  ink: string;
  night: boolean;
  /** Güneşin veya ayın yeri, 0..1. */
  disc: { x: number; y: number };
}

/** Haritanın uzak ufku ve sisi. */
export const horizonAt = (clock: number) => blend(clock, 4);

function blend(clock: number, n: 3 | 4): string {
  const { altitude } = sunAt(clock);
  let i = 1;
  while (i < SKY_KEYS.length - 1 && altitude > SKY_KEYS[i][0]) i++;
  const [p, q] = [SKY_KEYS[i - 1], SKY_KEYS[i]];
  const k = Math.min(1, Math.max(0, (altitude - p[0]) / (q[0] - p[0])));
  const [a, b] = [parse(p[n]), parse(q[n])];
  return `rgb(${a.map((v, c) => Math.round(v + (b[c] - v) * k)).join(",")})`;
}

export function skyTone(clock: number): SkyTone {
  const { altitude, azimuth } = sunAt(clock);
  const night = altitude < -4;
  // Güneş doğudan batıya, solda doğup sağda batar; gece ayın kendi yayı var.
  const hour = clock / 3600;
  const moon = ((hour + 6) % 24) / 12;
  return {
    zenith: blend(clock, 3),
    // Gece siluet seçilsin diye ufuk, haritadakinden bir ton açık.
    horizon: altitude < -9 ? "#34507a" : blend(clock, 4),
    ink: altitude > 9 ? "#0f2f4a" : "#ffffff",
    night,
    disc: night
      ? { x: 0.6 + 0.3 * Math.min(1, Math.max(0, moon)), y: 0.62 - 0.4 * Math.sin(Math.PI * Math.min(1, Math.max(0, moon))) }
      : { x: 0.56 + 0.38 * Math.min(1, Math.max(0, (azimuth - 80) / 200)), y: 0.86 - Math.min(0.66, Math.max(-0.1, altitude / 48)) },
  };
}
