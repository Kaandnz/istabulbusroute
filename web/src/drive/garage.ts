/** Garajdaki arabalar: ölçüleri, motorları ve huyları. Three.js gerektirmez; ses ve testler de kullanır. */
import type { Handling } from "./physics.ts";

export type CarId = "taksi" | "charger" | "mustang" | "sahin" | "accord" | "broadway" | "tesla" | "minibus" | "otobus" | "metrobus" | "dolmus";
export interface CarSpec extends Handling {
  id: CarId;
  name: string;
  /** Seçerken adının altında yazan. */
  note: string;
  height: number;
  /** Gövdenin yatma payı. */
  sway: number;
  paints: string[];
}

export const CARS: CarSpec[] = [
  {
    id: "taksi", name: "Taksi", note: "Sarı, dizel", length: 4.48, width: 1.82, height: 1.5, base: 2.66, front: 0.6, mass: 1320, center: 0.52, wheel: 0.33, drive: "front",
    engine: { curve: "diesel", torque: 247, idle: 820, red: 4600, gears: [13.9, 7.7, 4.9, 3.5, 2.7], shift: 0.2 }, grip: [1.02, 1.08], brakes: 10.4, drag: 0.68, calm: 0.72, sway: 1,
    paints: ["#ffc20e"],
  },
  {
    id: "charger", name: "Eski Amerikan", note: "V8, ağır, arkadan itiş", length: 5.28, width: 1.95, height: 1.36, base: 2.97, front: 0.57, mass: 1760, center: 0.53, wheel: 0.355, drive: "rear",
    engine: { curve: "v8", torque: 444, idle: 720, red: 5400, gears: [9.4, 5.5, 3.55], shift: 0.27 }, grip: [0.98, 1], brakes: 9.4, drag: 0.95, calm: 0.26, sway: 1.7,
    paints: ["#16181b", "#c4431a", "#1e4b34", "#5b2a6e", "#b8bcc0"],
  },
  {
    id: "mustang", name: "Klasik spor", note: "V8, çevik", length: 4.76, width: 1.82, height: 1.29, base: 2.74, front: 0.56, mass: 1520, center: 0.49, wheel: 0.34, drive: "rear",
    engine: { curve: "v8", torque: 331, idle: 800, red: 6100, gears: [10.2, 6.9, 4.9, 3.6], shift: 0.21 }, grip: [1.02, 1.03], brakes: 9.8, drag: 0.82, calm: 0.32, sway: 1.35,
    paints: ["#a3161d", "#1b3f78", "#3d4247", "#e7e3d6", "#d9a21b"],
  },
  {
    id: "sahin", name: "Eski sedan", note: "Arkadan itiş, yan gider", length: 4.26, width: 1.65, height: 1.38, base: 2.49, front: 0.54, mass: 1010, center: 0.5, wheel: 0.3, drive: "rear",
    engine: { curve: "four", torque: 122, idle: 900, red: 6600, gears: [14.4, 8.5, 5.6, 4.1, 3.3], shift: 0.22 }, grip: [1.02, 0.98], brakes: 9.2, drag: 0.8, calm: 0.26, sway: 1.2,
    paints: ["#eef0f0", "#22262a", "#8d1f22", "#2c5a8c", "#c9b58c"],
  },
  {
    id: "accord", name: "Seksenler", note: "Açılır farlı, çevik", length: 4.57, width: 1.7, height: 1.36, base: 2.6, front: 0.62, mass: 1110, center: 0.47, wheel: 0.305, drive: "front",
    engine: { curve: "four", torque: 150, idle: 800, red: 6700, gears: [12.9, 7.5, 5.1, 3.9, 3.05], shift: 0.2 }, grip: [1.04, 1.1], brakes: 10, drag: 0.66, calm: 0.5, sway: 1,
    paints: ["#587089", "#b7a684", "#8f2a2c", "#2a2e33", "#e9eaea"],
  },
  {
    id: "broadway", name: "Aile arabası", note: "Hafif, yumuşak", length: 4.06, width: 1.63, height: 1.4, base: 2.48, front: 0.61, mass: 850, center: 0.52, wheel: 0.285, drive: "front",
    engine: { curve: "four", torque: 97, idle: 820, red: 5900, gears: [14.2, 7.8, 5.1, 3.7, 3.0], shift: 0.27 }, grip: [0.98, 1.05], brakes: 9, drag: 0.72, calm: 0.62, sway: 2.1,
    paints: ["#7b2531", "#d7d2c4", "#3b5a4a", "#31507c", "#9aa0a4"],
  },
  {
    id: "tesla", name: "Elektrikli", note: "Sessiz, çok hızlı", length: 4.7, width: 1.85, height: 1.44, base: 2.88, front: 0.49, mass: 1830, center: 0.43, wheel: 0.345, drive: "all",
    engine: { curve: "electric", torque: 557, power: 287, idle: 0, red: 18500, gears: [9.2], shift: 0 }, grip: [1.14, 1.18], brakes: 11.4, drag: 0.53, calm: 0.92, sway: 0.7,
    paints: ["#e9ebec", "#a01522", "#1f3b66", "#17191c", "#7b8187"],
  },
  {
    id: "minibus", name: "Minibüs", note: "Dizel, yüksek", length: 6.1, width: 2.16, height: 2.7, base: 3.7, front: 0.52, mass: 2900, center: 0.86, wheel: 0.4, drive: "rear",
    engine: { curve: "diesel", torque: 443, idle: 780, red: 3900, gears: [18, 10.4, 6.6, 4.6, 3.6], shift: 0.3 }, grip: [0.94, 1.08], brakes: 8.6, drag: 2, calm: 0.75, sway: 1.9,
    paints: ["#2f7fd0", "#f1f2f0", "#2f8f5b"],
  },
  {
    id: "otobus", name: "Otobüs", note: "12 metre, ağır", length: 11.4, width: 2.62, height: 3.35, base: 6.2, front: 0.42, mass: 11800, center: 1.08, wheel: 0.5, drive: "rear",
    engine: { curve: "diesel", torque: 2004, idle: 560, red: 2300, gears: [19, 11.4, 7.4, 5.2, 3.9], shift: 0.42 }, grip: [0.92, 1.1], brakes: 7.4, drag: 4.6, calm: 0.85, sway: 1.5,
    paints: ["#d3222f", "#f0a81c", "#2f8f5b", "#e8e9e6"],
  },
];
/** Yalnız görevde kullanılanlar. */
const bus = CARS.find((c) => c.id === "otobus")!;
const van = CARS.find((c) => c.id === "minibus")!;
export const WORKERS: CarSpec[] = [
  { ...bus, id: "metrobus", name: "Metrobüs", length: 10.2, mass: 16500, engine: { ...bus.engine, torque: Math.round(bus.engine.torque * 1.48) }, paints: ["#e8e9e6"] },
  { ...van, id: "dolmus", name: "Dolmuş", paints: ["#f2b705"] },
];
export const carOf = (id: CarId): CarSpec => [...CARS, ...WORKERS].find((c) => c.id === id) ?? CARS[0];
