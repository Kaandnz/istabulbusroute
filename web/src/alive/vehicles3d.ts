/**
 * 3D araçlar. Her tür iki parçadan oluşur: `body` hattın rengine boyanır, `trim` (cam, teker,
 * tavan) kendi renginde kalır, `lamps` gece kendiliğinden parlar.
 */
import type { BufferGeometry } from "three";
import { Kit } from "./kit";

export type Model = "bus" | "metrobus" | "metrobusTail" | "mini" | "boat" | "tramHead" | "tramCar" | "trainHead" | "trainCar" | "gondola";

export interface Parts {
  body: BufferGeometry;
  trim: BufferGeometry;
  lamps: BufferGeometry;
  /** Gerçek boy, metre. */
  length: number;
}

const GLASS = "#3d5563";
const ROOF = "#f3f6f6";
const DARK = "#1b2226";
const WARM = "#ffe9b0";
const RED = "#ff4a3d";

const wheels = (kit: Kit, xs: number[], y: number, r: number) => {
  for (const x of xs) for (const side of [-1, 1]) {
    kit.rod(DARK, [x, side * (y - 0.35), r], [x, side * (y + 0.02), r], r, 10);
    kit.ball("#8a969b", [x, side * (y + 0.03), r], [r * 0.45, 0.04, r * 0.45], 0);
  }
};

/** Otobüs gövdesi: gerçeğinden kısa ve tombul, uzaktan da otobüs diye okunsun. */
function coach(length: number, options: { front: boolean; rear: boolean; ac: boolean }): Parts {
  const [w, h, z0] = [3.4, 3.5, 0.5];
  const half = length / 2;
  const nose = options.front ? 0.28 : 0;
  const body = new Kit()
    .extrude("#ffffff", [[-half, z0], [half, z0], [half, z0 + 1.35], [half - nose, z0 + h], [-half, z0 + h]], w)
    .done();
  const trim = new Kit();
  // Boydan boya cam bandı, aralarında direkler gövdeden görünür.
  const panes = Math.max(3, Math.round(length / 2));
  const step = (length - 0.9) / panes;
  for (let i = 0; i < panes; i++) {
    const x = -half + 0.45 + step * (i + 0.5);
    for (const side of [-1, 1]) trim.box(GLASS, [x, side * (w / 2 + 0.01), z0 + 1.35], [step - 0.3, 0.06, 1.25]);
  }
  trim.box(ROOF, [-nose / 2 - length * 0.05, 0, z0 + h], [length * 0.5, w * 0.42, 0.14]);
  if (options.ac) trim.box("#cfd8da", [-length * 0.18, 0, z0 + h + 0.12], [length * 0.26, 1.7, 0.42], 0.86);
  if (options.front) {
    trim.faces(GLASS, [[[half + 0.02, -w / 2 + 0.2, z0 + 1.35], [half + 0.02, w / 2 - 0.2, z0 + 1.35], [half - nose + 0.06, w / 2 - 0.2, z0 + 2.95], [half - nose + 0.06, -w / 2 + 0.2, z0 + 2.95]]]);
    for (const side of [-1, 1]) trim.box(DARK, [half + 0.1, side * (w / 2 + 0.22), z0 + 1.9], [0.14, 0.34, 0.8]);
  }
  wheels(trim, options.rear ? [half - 2.1, -half + 2.4] : [half - 2.1], w / 2, 0.62);
  const lamps = new Kit();
  if (options.front) {
    for (const side of [-1, 1]) lamps.box(WARM, [half + 0.03, side * 1.2, z0 + 0.5], [0.08, 0.62, 0.36]);
    // LED tabela
    lamps.box("#ffae00", [half - nose + 0.1, 0, z0 + 3.0], [0.08, 2.4, 0.36]);
  }
  if (options.rear) {
    trim.box(GLASS, [-half - 0.02, 0, z0 + 1.75], [0.08, w - 0.9, 1.15]);
    trim.box(DARK, [-half - 0.05, 0, z0 + 0.05], [0.14, w - 0.3, 0.34]);
    trim.box("#ffffff", [-half - 0.04, 0, z0 + 0.72], [0.08, 0.95, 0.3]);
    for (const side of [-1, 1]) lamps.box(RED, [-half - 0.03, side * 1.35, z0 + 0.6], [0.06, 0.32, 0.8]);
    for (const side of [-1, 1]) trim.box("#a3202a", [-half - 0.02, side * 1.35, z0 + 0.6], [0.06, 0.34, 0.82]);
  }
  for (let i = 0; i < panes; i++) {
    const x = -half + 0.45 + step * (i + 0.5);
    for (const side of [-1, 1]) lamps.box("#ffdc8f", [x, side * (w / 2 + 0.045), z0 + 1.55], [step - 0.5, 0.02, 1.05]);
  }
  return { body, trim: trim.done(), lamps: lamps.done(), length };
}

/** Körük, metrobüsün arka vagonunun önünde. */
function metrobusTail(): Parts {
  const parts = coach(7.6, { front: false, rear: true, ac: false });
  const joint = new Kit();
  for (let i = 0; i < 3; i++) joint.box(i % 2 ? "#3a464c" : DARK, [3.95 + i * 0.42, 0, 0.7], [0.4, i % 2 ? 2.7 : 3.05, 3.1]);
  return { ...parts, trim: join(parts.trim, joint.done()) };
}

function join(...parts: BufferGeometry[]): BufferGeometry {
  const kit = new Kit();
  const out = kit.done();
  for (const name of ["position", "normal", "color"]) {
    const arrays = parts.map((p) => p.getAttribute(name).array as Float32Array);
    const all = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
    let at = 0;
    for (const a of arrays) {
      all.set(a, at);
      at += a.length;
    }
    const attribute = parts[0].getAttribute(name).clone();
    out.setAttribute(name, Object.assign(attribute, { array: all, count: all.length / 3 }));
  }
  return out;
}

function minibus(): Parts {
  const [l, w] = [7, 3];
  const half = l / 2;
  const body = new Kit()
    .extrude("#ffffff", [[-half, 0.45], [half, 0.45], [half, 1.5], [half - 0.9, 1.75], [half - 1.7, 3.15], [-half + 0.15, 3.15], [-half, 2.9]], w)
    .done();
  const trim = new Kit();
  for (let i = 0; i < 4; i++) for (const side of [-1, 1]) trim.box(GLASS, [-half + 1 + i * 1.12, side * (w / 2 + 0.01), 1.75], [0.95, 0.05, 1.0]);
  trim.faces(GLASS, [[[half - 0.86, -1.3, 1.8], [half - 0.86, 1.3, 1.8], [half - 1.62, 1.2, 3.05], [half - 1.62, -1.2, 3.05]]]);
  trim.box(ROOF, [-1.2, 0, 3.15], [2.2, 1.5, 0.14]);
  trim.box("#ffffff", [0, 0, 1.15], [l + 0.04, w + 0.04, 0.22]);
  trim.box(GLASS, [-half + 0.03, 0, 1.8], [0.1, w - 0.8, 0.95]);
  trim.box("#ffffff", [-half - 0.03, 0, 0.72], [0.06, 0.9, 0.28]);
  wheels(trim, [half - 1.35, -half + 1.4], w / 2, 0.5);
  const lamps = new Kit();
  for (const side of [-1, 1]) {
    lamps.box(WARM, [half + 0.02, side * 1.05, 0.95], [0.06, 0.5, 0.34]);
    lamps.box(RED, [-half - 0.02, side * 1.2, 0.95], [0.06, 0.28, 0.5]);
  }
  lamps.box("#ffdc8f", [half - 1.75, 0, 3.17], [0.5, 1.4, 0.34]);
  return { body, trim: trim.done(), lamps: lamps.done(), length: l };
}

/** Şehir Hatları vapuru: beyaz gövde, hattın renginde kuşak, sarı siyah baca. */
function ferry(): Parts {
  const [l, w] = [34, 10];
  const half = l / 2;
  /** Üstten bakınca iki ucu sivrilen tekne kesiti. */
  const deck = (scale: number, z: number): [number, number, number][] =>
    [[1, 0], [0.8, 0.32], [0.5, 0.48], [-0.55, 0.48], [-0.85, 0.36], [-1, 0.14], [-1, -0.14], [-0.85, -0.36], [-0.55, -0.48], [0.5, -0.48], [0.8, -0.32]].map(
      ([x, y]): [number, number, number] => [x * half * scale, y * w * (0.75 + 0.25 * scale), z],
    );
  const hull = (kit: Kit, color: string, a: number, z0: number, b: number, z1: number) => {
    const [low, high] = [deck(a, z0), deck(b, z1)];
    const n = low.length;
    kit.faces(color, [high, ...low.map((_, i) => [low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]])]);
  };
  const body = new Kit();
  hull(body, "#ffffff", 0.92, -0.4, 0.98, 1.7);
  hull(body, "#ffffff", 0.995, 3.05, 1, 3.4);

  const trim = new Kit();
  hull(trim, "#fbfcfb", 0.98, 1.7, 1, 3.05);
  trim.box("#fbfcfb", [-1.2, 0, 3.4], [23, 8, 2.9]);
  trim.box("#e3e9ea", [-1.6, 0, 6.3], [25.5, 8.8, 0.3]);
  trim.box("#fbfcfb", [-1.2, 0, 6.6], [17, 6.4, 2.5]);
  trim.box("#e3e9ea", [-0.8, 0, 9.1], [20, 7.4, 0.28]);
  trim.box("#fbfcfb", [6.2, 0, 9.35], [3.6, 4.2, 2.2]);
  trim.box(GLASS, [8.02, 0, 10.1], [0.1, 3.7, 1.0]);
  for (const side of [-1, 1]) {
    trim.box(GLASS, [6.2, side * 2.12, 10.1], [3.1, 0.08, 1.0]);
    for (let i = 0; i < 9; i++) trim.box(GLASS, [-11 + i * 2.45, side * 4.03, 4.35], [1.7, 0.08, 1.15]);
    for (let i = 0; i < 6; i++) trim.box(GLASS, [-8 + i * 2.7, side * 3.23, 7.4], [1.9, 0.08, 1.05]);
  }
  // Baca: sarı, tepesi siyah
  trim.tube("#f6b81c", [-3.4, 0, 9.3], 1.5, 1.4, 2.6, 14);
  trim.tube("#1b2226", [-3.4, 0, 11.9], 1.4, 1.36, 1.3, 14);
  trim.rod("#e9edee", [9.4, 0, 9.2], [9.4, 0, 14.2], 0.14);
  trim.rod("#e9edee", [-13.8, 0, 6.4], [-13.8, 0, 10.4], 0.12);
  // Kıçta bayrak
  trim.box("#e30a17", [-14.8, 0, 8.9], [1.9, 0.08, 1.3]);
  const lamps = new Kit();
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) lamps.box("#ffdc8f", [-11 + i * 2.45, side * 4.08, 4.5], [1.45, 0.05, 0.85]);
    for (let i = 0; i < 6; i++) lamps.box("#ffdc8f", [-8 + i * 2.7, side * 3.28, 7.55], [1.6, 0.05, 0.75]);
    lamps.ball(side > 0 ? RED : "#3dff8a", [7.6, side * 2.4, 11.8], 0.35, 0);
  }
  lamps.ball("#fff7dd", [9.4, 0, 14.3], 0.34, 0);
  return { body: body.done(), trim: trim.done(), lamps: lamps.done(), length: l };
}

function railcar(length: number, w: number, h: number, head: boolean, wire: boolean): Parts {
  const half = length / 2;
  const nose = head ? Math.min(2.2, length * 0.2) : 0;
  const side: [number, number][] = head
    ? [[-half, 0.4], [half - 0.3, 0.4], [half, 1.2], [half - nose * 0.45, h - 0.5], [half - nose, h], [-half, h]]
    : [[-half, 0.4], [half, 0.4], [half, h], [-half, h]];
  const body = new Kit().extrude("#ffffff", side, w).done();
  const trim = new Kit();
  const span = length - 1 - nose;
  const panes = Math.max(2, Math.round(span / 2.1));
  const step = span / panes;
  const lamps = new Kit();
  for (let i = 0; i < panes; i++) {
    const x = -half + 0.5 + step * (i + 0.5);
    for (const s of [-1, 1]) {
      trim.box(GLASS, [x, s * (w / 2 + 0.01), h * 0.44], [step - 0.36, 0.06, h * 0.3]);
      lamps.box("#ffe6ad", [x, s * (w / 2 + 0.045), h * 0.48], [step - 0.5, 0.02, h * 0.27]);
    }
  }
  trim.box(ROOF, [-nose / 2 + length * 0.18, 0, h], [length * 0.3, w * 0.4, 0.16]);
  trim.box("#c3cdd0", [-length * 0.1, 0, h + 0.14], [length * 0.34, w * 0.45, 0.34], 0.88);
  trim.box(DARK, [0, 0, 0.05], [length - 1.2, w - 0.5, 0.5]);
  if (!head) trim.box(DARK, [half + 0.3, 0, 0.7], [0.8, w - 0.7, h - 0.9]);
  if (head) {
    const slope = (z: number) => half - nose * 0.45 * ((z - 1.2) / (h - 1.7));
    trim.faces(GLASS, [[[slope(h * 0.42) + 0.04, -w / 2 + 0.25, h * 0.42], [slope(h * 0.42) + 0.04, w / 2 - 0.25, h * 0.42], [slope(h - 0.55) + 0.04, w / 2 - 0.3, h - 0.55], [slope(h - 0.55) + 0.04, -w / 2 + 0.3, h - 0.55]]]);
    for (const s of [-1, 1]) lamps.box(WARM, [half - 0.06, s * (w / 2 - 0.55), 1.0], [0.12, 0.5, 0.3]);
  }
  if (wire) {
    trim.rod("#5d6a70", [-0.8, 0, h + 0.2], [0.2, 0, h + 1.2], 0.07, 4);
    trim.rod("#5d6a70", [0.2, 0, h + 1.2], [-0.5, 0, h + 1.9], 0.07, 4);
    trim.rod("#5d6a70", [-0.5, -0.8, h + 1.9], [-0.5, 0.8, h + 1.9], 0.07, 4);
  }
  return { body, trim: trim.done(), lamps: lamps.done(), length };
}

/** Teleferik kabini: havada asılı durur, taşıyıcı kolu üstünde. */
function gondola(): Parts {
  const body = new Kit().box("#ffffff", [0, 0, 0], [4.4, 3.2, 1.3], [1.06, 1.06]).box("#ffffff", [0, 0, 2.9], [4.4, 3.2, 0.4], 0.8).done();
  const trim = new Kit()
    .box(GLASS, [0, 0, 1.3], [4.5, 3.3, 1.6])
    .rod("#5d6a70", [0, 0, 3.2], [0, 0, 6.6], 0.16)
    .box("#5d6a70", [0, 0, 6.5], [2.2, 0.4, 0.4]);
  const lamps = new Kit().box("#ffe6ad", [0, 0, 1.5], [4.6, 3.4, 0.9]);
  return { body, trim: trim.done(), lamps: lamps.done(), length: 4.4 };
}

export function buildModels(): Record<Model, Parts> {
  return {
    bus: coach(10.5, { front: true, rear: true, ac: true }),
    metrobus: coach(9.4, { front: true, rear: false, ac: true }),
    metrobusTail: metrobusTail(),
    mini: minibus(),
    boat: ferry(),
    tramHead: railcar(9.5, 3.2, 3.9, true, false),
    tramCar: railcar(8.5, 3.2, 3.9, false, true),
    trainHead: railcar(15, 3.6, 4.2, true, false),
    trainCar: railcar(14, 3.6, 4.2, false, false),
    gondola: gondola(),
  };
}
