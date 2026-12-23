/** Harita ile 3D sahne arasındaki ortak uzay: merkezden metre, x doğu, y kuzey, z yukarı. */
import type { Material } from "three";
import { SPANS, TURN } from "./spans";
import { LANDMARKS } from "./places";

export const mercator = (lon: number, lat: number): [number, number] => [
  (180 + lon) / 360,
  (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2,
];

const [OX, OY] = mercator(29, 41.04);
/** Merkezde bir metre, Mercator biriminde. */
const UNIT = 1 / (40075016.686 * Math.cos((41.04 * Math.PI) / 180));
export const ORIGIN = { x: OX, y: OY, unit: UNIT };

export function toWorld(lon: number, lat: number): [number, number] {
  const [x, y] = mercator(lon, lat);
  return [(x - OX) / UNIT, (OY - y) / UNIT];
}
export function toLngLat(x: number, y: number): [number, number] {
  const mx = OX + x * UNIT;
  const my = OY - y * UNIT;
  return [mx * 360 - 180, (Math.atan(Math.exp((1 - 2 * my) * Math.PI)) * 360) / Math.PI - 90];
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, v: number) => {
  const x = clamp((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};
/** [zum, değer] basamakları arasında doğrusal geçiş. */
export function steps(stops: [number, number][], zoom: number): number {
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z, v] = stops[i];
    const [z0, v0] = stops[i - 1];
    if (zoom <= z) return v0 + ((v - v0) * (zoom - z0)) / (z - z0);
  }
  return stops[stops.length - 1][1];
}

/** Her karede bütün parçalara verilen durum. */
export interface Frame {
  /** Gerçek saniye; canlandırmalar bununla ilerler. */
  time: number;
  /** Şehrin saati, günün saniyesi. */
  clock: number;
  zoom: number;
  pitch: number;
  bearing: number;
  /** Bir pikselin yerdeki karşılığı, metre. */
  mpp: number;
  /** 0 gündüz, 1 gece. */
  night: number;
  /** Haritanın baktığı yer. */
  center: [number, number];
  /** Kullanıcı "az hareket" istemiyorsa. */
  motion: boolean;
}

interface Deck {
  x: number;
  y: number;
  cos: number;
  sin: number;
  half: number;
  ramp: number;
  width: number;
  height: number;
}

const decks: Deck[] = [
  ...SPANS.map((s) => ({ id: s.id, half: s.half - 60, ramp: s.ramp, width: 60, height: s.deck })),
  { id: "halic-koprusu", half: 225, ramp: 130, width: 22, height: 13 },
  { id: "galata-koprusu", half: 225, ramp: 45, width: 32, height: 6.5 },
].map(({ id, ...d }) => {
  const l = LANDMARKS.find((x) => x.id === id)!;
  const [x, y] = toWorld(l.lon, l.lat);
  const a = (TURN[id] * Math.PI) / 180;
  return { ...d, x, y, cos: Math.cos(a), sin: Math.sin(a) };
});

/** Köprüler ancak bu zumdan sonra gerçek yüksekliğinde; uzakta yol yerde kalır, yalnızca kuleler yükselir. */
export const RAISED_ZOOM = 13.6;
export const raised = { on: false };

/** Köprülerin su üstünde kalan parçaları: altta kalan düz çizgiler burada suyla örtülür. */
export const WATER_SPANS: [[number, number], [number, number]][] = decks.map((d) => {
  const reach = d.half + d.ramp * 0.4; // karada kalan ucu zararsız: deniz yalnızca suya çizilir
  return [toLngLat(d.x - d.cos * reach, d.y - d.sin * reach), toLngLat(d.x + d.cos * reach, d.y + d.sin * reach)];
});

/** Köprü üstündeki aracın yüksekliği; başka yerde 0. */
export function deckHeight(x: number, y: number): number {
  if (!raised.on) return 0;
  for (const d of decks) {
    const [dx, dy] = [x - d.x, y - d.y];
    const along = Math.abs(dx * d.cos + dy * d.sin);
    if (along > d.half + d.ramp) continue;
    if (Math.abs(dy * d.cos - dx * d.sin) > d.width) continue;
    return d.height * (1 - smooth(d.half, d.half + d.ramp, along));
  }
  return 0;
}

/** Kar tutunca yukarı bakan yüzeyler ağarır. Bütün modellerin malzemesi bunu paylaşır. */
export const snowed = { value: 0 };
export function withSnow<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = snowed;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vUp;")
      .replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).z;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vUp;\nuniform float uSnow;")
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.96, 0.98), uSnow * smoothstep(0.35, 0.75, vUp));",
      );
  };
  return material;
}
