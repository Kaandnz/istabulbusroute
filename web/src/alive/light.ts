/** Güneşin yüksekliğine göre sahnenin bütün ışığı: gece, şafak, altın saat, öğle. */
import { Color, LinearSRGBColorSpace, Vector3 } from "three";
import { sunAt } from "../map/sun";
import { SKY_KEYS } from "./skytone";
import { clamp } from "./space";

export interface Light {
  /** Işığın geldiği yön (gece ay). */
  dir: Vector3;
  sun: Color;
  ambient: Color;
  zenith: Color;
  horizon: Color;
  /** Bütün haritanın üstüne ince bir tül gibi serilen ton. */
  grade: Color;
  gradeAlpha: number;
  /** 0..1: pencerelerin ve lambaların yanma oranı. */
  lit: number;
  /** Gölgenin koyuluğu ve yerdeki kayması (yükseklik başına metre). */
  shadow: number;
  shift: [number, number];
  altitude: number;
  azimuth: number;
  /** Ayın yönü, gökteki gücü (0..1) ve evresi (0 yeni ay, 0,5 dolunay). */
  moon: Vector3;
  moonlight: number;
  phase: number;
  /** Gündüz kapalı ve yağışlı havanın kasveti, 0..1. */
  gloom: number;
}

/** Gölgelendiriciler sRGB ile hesaplar; renk olduğu gibi kalsın diye dönüştürülmez. */
export const raw = (hex: string) => new Color().setHex(parseInt(hex.slice(1), 16), LinearSRGBColorSpace);
const parsed = SKY_KEYS.map(([a, ...rest]) => ({
  a,
  colors: rest.slice(0, 5).map((c) => raw(c as string)),
  gradeAlpha: rest[5] as number,
  shadow: rest[6] as number,
}));

export function makeLight(): Light {
  const c = () => new Color();
  return { dir: new Vector3(), sun: c(), ambient: c(), zenith: c(), horizon: c(), grade: c(), gradeAlpha: 0, lit: 0, shadow: 0, shift: [0, 0], altitude: 0, azimuth: 0, moon: new Vector3(0, 0, 1), moonlight: 0, phase: 0.5, gloom: 0 };
}

/** Penceredeki ışıklar akşam çok, gece yarısından sonra az. */
function windows(clock: number, altitude: number): number {
  const hour = clock / 3600;
  const awake = hour < 1 ? 0.32 - hour * 0.12 : hour < 5.5 ? 0.13 : hour < 8 ? 0.13 + (hour - 5.5) * 0.12 : hour > 22.5 ? 0.46 - (hour - 22.5) * 0.09 : 0.46;
  return awake * (1 - clamp((altitude + 6) / 9));
}

/** Ayın yeri süstür: akşamdan sabaha Marmara'nın üstünde ağır ağır kayar. Evresi gerçektir. */
export function moonAt(clock: number): { azimuth: number; altitude: number } {
  const hour = clock / 3600;
  const night = Math.min(15, Math.max(0, (hour < 12 ? hour + 24 : hour) - 17));
  return { azimuth: 229 + night * 1.5, altitude: 2.6 + 1.6 * Math.sin((Math.PI * night) / 15) };
}
const SYNODIC = 29.530588853;
export const moonPhase = (date = new Date()) => {
  const days = date.getTime() / 864e5 - 10962.76; // 6 Ocak 2000 yeni ayı
  return (((days / SYNODIC) % 1) + 1) % 1;
};

/** `cloud`: kapalı havada güneş solar, gölge silinir. */
export function lightAt(clock: number, cloud: number, out: Light): Light {
  const { altitude, azimuth } = sunAt(clock);
  let i = 1;
  while (i < parsed.length - 1 && altitude > parsed[i].a) i++;
  const [p, q] = [parsed[i - 1], parsed[i]];
  const k = clamp((altitude - p.a) / (q.a - p.a));
  [out.sun, out.ambient, out.zenith, out.horizon, out.grade].forEach((c, n) => c.copy(p.colors[n]).lerp(q.colors[n], k));
  out.gradeAlpha = p.gradeAlpha + (q.gradeAlpha - p.gradeAlpha) * k;
  out.shadow = (p.shadow + (q.shadow - p.shadow) * k) * (1 - cloud * 0.72);
  out.lit = windows(clock, altitude);
  out.altitude = altitude;
  out.azimuth = azimuth;

  const m = moonAt(clock);
  const [ma, me] = [(m.azimuth * Math.PI) / 180, (m.altitude * Math.PI) / 180];
  out.moon.set(Math.sin(ma) * Math.cos(me), Math.cos(ma) * Math.cos(me), Math.sin(me));
  out.phase = moonPhase();
  out.moonlight = clamp((-altitude - 4) / 5) * (1 - cloud * 0.85) * (0.35 + 0.65 * Math.sin(Math.PI * out.phase));

  const day = altitude > -4;
  const [az, al] = day ? [azimuth, Math.max(4, altitude)] : [215, 42];
  const [ra, re] = [(az * Math.PI) / 180, (al * Math.PI) / 180];
  out.dir.set(Math.sin(ra) * Math.cos(re), Math.cos(ra) * Math.cos(re), Math.sin(re));
  const reach = Math.min(2.6, 1 / Math.tan(re));
  out.shift = [-Math.sin(ra) * reach, -Math.cos(ra) * reach];
  out.gloom = clamp((cloud - 0.5) / 0.35) * clamp((altitude + 4) / 8);
  if (cloud > 0) {
    const gray = raw("#a9b4ba").multiplyScalar(day ? 0.38 + clamp(altitude / 20) * 0.62 : 0.2);
    out.sun.lerp(gray, cloud * 0.72);
    out.zenith.lerp(raw("#7d8b95").multiplyScalar(day ? 0.4 + clamp(altitude / 20) * 0.6 : 0.2), cloud * 0.82);
    out.horizon.lerp(gray, cloud * 0.7);
    out.ambient.lerp(raw("#aab4bb").multiplyScalar(day ? 1 : 0.24), cloud * (day ? 0.5 : 0.2));
    out.gradeAlpha *= 1 - cloud * 0.35;
    // Yağmurda evlerin ışığı gündüz de yanar.
    out.lit = Math.max(out.lit, out.gloom * 0.3);
  }
  return out;
}
