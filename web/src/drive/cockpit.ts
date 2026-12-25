/**
 * Sürücü koltuğundan görünen içerisi: göğüs, göstergeler, direksiyon, direkler, koltuklar ve dikiz aynası.
 * Ölçüler sürülen arabanın kendi gövdesinden gelir; eksenler gövdeninkidir (x ileri, y sol, z yukarı).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { Kit } from "../alive/kit";
import { CABIN, CHROME, GLASS, MATTE, PAINT, shapeOf, Shell, SIGN } from "./cars";
import type { CarId, CarSpec } from "./garage";
import { onHills } from "./hills";
import type { Motion } from "./physics";

type Vec = [number, number, number];

/** İçerinin rengi ve huyu. */
interface Trim {
  pad: string;
  face: string;
  seat: string;
  roof: string;
  door: string;
  /** Göğüsteki şerit: ahşap ya da krom. */
  strip?: [kind: number, color: string];
  rim: string;
  /** Direksiyon kolları: üçlü spor, ikili, tek parça göbek. */
  spokes: "three" | "two" | "metal";
  /** Göstergenin yazısı, ibresi ve son hızı. */
  ink: string;
  needle: string;
  top: number;
  /** Direkler gövde renginde saç. */
  bare?: boolean;
  bead?: boolean;
}
const TRIMS: Partial<Record<CarId, Trim>> = {
  taksi: { pad: "#23272b", face: "#33393e", seat: "#4a4f54", roof: "#c4c1b8", door: "#3d4349", rim: "#17191b", spokes: "three", ink: "#eef4f7", needle: "#ff4a2e", top: 220, bead: true },
  charger: { pad: "#15171a", face: "#1d1f22", seat: "#201f20", roof: "#a9a59a", door: "#1b1d1f", strip: [CHROME, "#dfe4e7"], rim: "#1a1512", spokes: "metal", ink: "#e9f3df", needle: "#ff7a2e", top: 240, bare: true },
  mustang: { pad: "#17181a", face: "#202124", seat: "#7a2a20", roof: "#b1aca0", door: "#6e261d", strip: [MATTE, "#6b4526"], rim: "#5b3418", spokes: "metal", ink: "#f0ead2", needle: "#ff8a35", top: 220, bare: true },
  sahin: { pad: "#1c1e20", face: "#2a2c2e", seat: "#5a4a3a", roof: "#b9b3a4", door: "#4b3f33", strip: [MATTE, "#7a5735"], rim: "#141516", spokes: "three", ink: "#eaf2ea", needle: "#ff3b2a", top: 200, bare: true, bead: true },
  accord: { pad: "#3a322a", face: "#4c4238", seat: "#7d6a55", roof: "#c6bca8", door: "#66594a", rim: "#2c2621", spokes: "two", ink: "#f3ead6", needle: "#ff8c3a", top: 220 },
  broadway: { pad: "#2c2a28", face: "#45403a", seat: "#6b6257", roof: "#c9c4b6", door: "#5a5249", rim: "#1c1b1a", spokes: "two", ink: "#eef0ea", needle: "#ff5a35", top: 180, bare: true },
  tesla: { pad: "#1b1d1f", face: "#c9c6c0", seat: "#e4e2dd", roof: "#3a3f44", door: "#d3d0ca", strip: [MATTE, "#8b6b4a"], rim: "#1a1b1d", spokes: "three", ink: "#dff1ff", needle: "#38b6ff", top: 260 },
  minibus: { pad: "#26292c", face: "#3b4045", seat: "#3f4f63", roof: "#c7c5bd", door: "#565c61", rim: "#1a1b1c", spokes: "two", ink: "#eef4ea", needle: "#ff6a35", top: 160, bead: true },
  otobus: { pad: "#2a2e32", face: "#454b50", seat: "#2f4f7a", roof: "#cfd0cc", door: "#5b6166", rim: "#191a1b", spokes: "two", ink: "#eef4f7", needle: "#ff5a35", top: 125 },
};
const trimOf = (id: CarId) => TRIMS[id === "metrobus" ? "otobus" : id === "dolmus" ? "minibus" : id] ?? TRIMS.taksi!;

/** Kabinin ölçüleri. */
interface Room {
  /** Ön cam dibi, tavan başı, tavan sonu, arka cam dibi (x). */
  a: number;
  b: number;
  c: number;
  d: number;
  waist: number;
  top: number;
  belt: number;
  ridge: number;
  eye: Vec;
  /** Direksiyon: göze göre yeri, yarıçapı, yatıklığı (radyan) ve teker açısına oranı. */
  wheel: { at: Vec; r: number; tilt: number; ratio: number };
  /** Göğsün üst kenarı ve sürücüye bakan yüzü. */
  dash: { x: number; z: number };
  dial: { at: Vec; tilt: number; wide: number };
  /** Yan camları ayıran direkler (x). */
  posts: number[];
  mirror: Vec;
  /** Kaputun başladığı yer; otobüste kaput yoktur. */
  hood: number | null;
  rows: number[];
}

function roomOf(id: CarId, spec: CarSpec): Room {
  const s = shapeOf(id);
  if (s) {
    const [a, b, c, d] = s.cabin;
    const ex = Math.min((a + d) / 2 + 0.1, b - 0.4);
    const ez = s.roof - 0.225;
    const ey = s.waist * 0.46;
    const dash = { x: ex + 0.63, z: Math.min(s.belt + 0.035, ez - 0.19) };
    const wide = id === "tesla";
    return {
      a, b, c, d, waist: s.waist - 0.015, top: s.top - 0.01, belt: s.belt, ridge: s.roof - 0.05,
      eye: [ex, ey, ez],
      wheel: { at: [ex + 0.47, ey, dash.z - 0.125], r: id === "charger" || id === "mustang" ? 0.198 : 0.186, tilt: 0.42, ratio: 5.6 },
      dash,
      dial: wide ? { at: [dash.x - 0.05, 0.03, dash.z + 0.045], tilt: 0.16, wide: 0.35 } : { at: [dash.x - 0.012, ey, dash.z - 0.085], tilt: 0.3, wide: 0.33 },
      posts: s.sides.slice(1).map((_, i) => a + (d - a) * ((s.sides[i][1] + s.sides[i + 1][0]) / 2)),
      mirror: [b + 0.13, 0.05, s.roof - 0.155], hood: a - 0.02, rows: [(a + d) / 2 - 0.1, d + 0.62],
    }; // prettier-ignore
  }
  const big = spec.length > 9;
  const half = spec.length / 2;
  const w = spec.width / 2 - 0.05;
  const [a, b] = big ? [half - 0.05, half - 0.3] : [half - 0.74, half - 1.4];
  const eye: Vec = big ? [half - 1.12, w * 0.5, 2.16] : [half - 1.86, w * 0.5, 1.98];
  const dash = { x: eye[0] + (big ? 0.64 : 0.66), z: big ? 1.85 : 1.68 };
  const rows: number[] = [];
  for (let x = eye[0] - (big ? 1.7 : 1.1); x > -half + 0.7; x -= big ? 0.95 : 0.85) rows.push(x);
  return {
    a, b, c: -half + 0.25, d: -half + 0.08, waist: w, top: w - 0.03, belt: big ? 1.5 : 1.47, ridge: big ? 2.92 : 2.56, eye,
    wheel: { at: [eye[0] + 0.45, eye[1], dash.z - (big ? 0.12 : 0.11)], r: big ? 0.235 : 0.21, tilt: big ? 0.85 : 0.68, ratio: 8 },
    dash,
    dial: { at: [dash.x - 0.03, eye[1], dash.z - 0.075], tilt: 0.42, wide: 0.34 },
    posts: big ? [half - 1.9, half - 3.7, half - 5.5, half - 7.3, half - 9.1].filter((x) => x > -half + 0.5) : [half - 2.0, half - 3.0, half - 4.0, half - 5.0],
    mirror: big ? [b + 0.08, 0.16, eye[2] + 0.27] : [b + 0.14, 0.1, eye[2] + 0.21], hood: big ? null : half - 0.8, rows,
  }; // prettier-ignore
}

/** Düzlemi sürücüye çeviren dönme: x sürücünün sağı, y yukarı, z ona doğru. `tilt` yüzü yukarı yatırır, `yaw` sola çevirir. */
function facing([x, y, z]: Vec, tilt: number, yaw = 0): Matrix4 {
  const [ct, st, cy, sy] = [Math.cos(tilt), Math.sin(tilt), Math.cos(yaw), Math.sin(yaw)];
  const normal = new Vector3(-ct * cy, ct * sy, st);
  const right = new Vector3(-sy, -cy, 0);
  return new Matrix4().makeBasis(right, new Vector3().crossVectors(normal, right), normal).setPosition(x, y, z);
}
const placed = (m: Matrix4) => {
  const g = new Group();
  g.applyMatrix4(m);
  return g;
};

/** İki uç arasında köşeleri yuvarlak kalas: direkler ve cam çerçeveleri. */
function beam(shell: Shell, kind: number, color: string, from: Vec, to: Vec, across: Vec, thick: number, wide: number) {
  const along = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
  const side = new Vector3(...across).addScaledVector(along, -along.dot(new Vector3(...across))).normalize();
  const up = new Vector3().crossVectors(along, side);
  const ring = [[1, 0.45], [0.45, 1], [-0.45, 1], [-1, 0.45], [-1, -0.45], [-0.45, -1], [0.45, -1], [1, -0.45]]; // prettier-ignore
  shell.loft(kind, color, [from, to].map((p): Vec[] => ring.map(([u, v]): Vec => [
    p[0] + side.x * u * wide + up.x * v * thick, p[1] + side.y * u * wide + up.y * v * thick, p[2] + side.z * u * wide + up.z * v * thick,
  ])), true); // prettier-ignore
}

/** Halka: direksiyon simidi. `from`–`to` radyan. */
function hoop(shell: Shell, color: string, r: number, thick: number) {
  const rows: Vec[][] = [];
  for (let i = 0; i <= 36; i++) {
    const t = (i / 36) * Math.PI * 2 - Math.PI / 2;
    rows.push(Array.from({ length: 8 }, (_, j): Vec => {
      const q = (j / 8) * Math.PI * 2;
      const out = r + Math.cos(q) * thick;
      return [Math.cos(t) * out, Math.sin(t) * out, Math.sin(q) * thick];
    }));
  }
  shell.loft(MATTE, color, rows, true);
}

function steering(trim: Trim, r: number): BufferGeometry {
  const shell = new Shell();
  hoop(shell, trim.rim, r, trim.spokes === "metal" ? 0.0125 : 0.0165);
  const spoke = (kind: number, color: string, turn: number, wide: number, thick: number) => {
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    beam(shell, kind, color, [x * 0.03, y * 0.03, -0.02], [x * r * 0.98, y * r * 0.98, 0], [-y, x, 0], thick, wide);
  };
  if (trim.spokes === "metal") {
    for (const t of [0.12, Math.PI - 0.12, -Math.PI / 2]) spoke(CHROME, "#cfd5d8", t, 0.017, 0.004);
    shell.part(MATTE, (kit) => kit.tube("#141517", [0, 0, -0.03], 0.05, 0.043, 0.035, 18));
    shell.part(CHROME, (kit) => kit.tube("#dfe4e7", [0, 0, 0.004], 0.022, 0.018, 0.006, 14));
  } else if (trim.spokes === "three") {
    for (const t of [0, Math.PI]) spoke(MATTE, trim.face, t, 0.026, 0.011);
    spoke(MATTE, trim.face, -Math.PI / 2, 0.022, 0.01);
    shell.part(MATTE, (kit) => kit.box(trim.pad, [0, -0.01, -0.03], [0.15, 0.115, 0.045], 0.82));
    shell.part(SIGN, (kit) => { for (const e of [-1, 1]) for (const y of [-0.008, 0.012]) kit.box("#8b949a", [e * 0.105, y, 0.008], [0.017, 0.008, 0.004]); });
  } else {
    for (const t of [-0.22, Math.PI + 0.22]) spoke(MATTE, trim.pad, t, 0.03, 0.012);
    shell.part(MATTE, (kit) => kit.box(trim.pad, [0, -0.025, -0.03], [0.2, 0.1, 0.045], 0.86));
    shell.part(MATTE, (kit) => kit.box(trim.face, [0, -0.025, 0.015], [0.1, 0.045, 0.004], 0.9));
  }
  return shell.done();
}

const DASH = { sweep: Math.PI * 1.36, from: Math.PI * 1.18 };
/** Kadranın yazısı: hız solda, devir sağda; altta radyo ve taksimetre. */
function dials(id: CarId, spec: CarSpec, trim: Trim): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [512, 288];
  const pen = canvas.getContext("2d")!;
  const flat = id === "tesla";
  pen.fillStyle = flat ? "#0c1218" : "#0b0c0d";
  pen.fillRect(0, 0, 512, 288);
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  const dial = (cx: number, r: number, most: number, step: number, unit: string, red: number) => {
    const at = (v: number) => DASH.from - (v / most) * DASH.sweep;
    const ray = (v: number, from: number, to: number) => {
      const a = at(v);
      pen.beginPath();
      pen.moveTo(cx + Math.cos(a) * from, 112 - Math.sin(a) * from);
      pen.lineTo(cx + Math.cos(a) * to, 112 - Math.sin(a) * to);
      pen.stroke();
    };
    pen.lineWidth = 3;
    pen.strokeStyle = flat ? "#24333f" : "#50585d";
    pen.beginPath();
    pen.arc(cx, 112, r, 0, Math.PI * 2);
    pen.stroke();
    if (red < most) {
      pen.lineWidth = 7;
      pen.strokeStyle = "#e2332a";
      pen.beginPath();
      pen.arc(cx, 112, r - 9, -at(red), -at(most));
      pen.stroke();
    }
    for (let v = 0; v <= most + 1e-6; v += step / 4) {
      const long = Math.abs(v / step - Math.round(v / step)) < 1e-3;
      pen.strokeStyle = trim.ink;
      pen.lineWidth = long ? 4 : 1.8;
      ray(v, r - 6, r - (long ? 22 : 13));
      if (!long) continue;
      pen.fillStyle = trim.ink;
      pen.font = `600 ${most > 90 ? 17 : 21}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
      pen.fillText(String(Math.round(v)), cx + Math.cos(at(v)) * (r - 37), 112 - Math.sin(at(v)) * (r - 37));
    }
    pen.font = `500 14px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
    pen.fillStyle = trim.ink;
    pen.fillText(unit, cx, 112 + r * 0.42);
  };
  const { red } = spec.engine;
  dial(132, 104, trim.top, trim.top > 200 ? 40 : 20, "km/sa", Infinity);
  if (flat) dial(380, 104, 100, 20, "kW %", Infinity);
  else dial(380, 104, Math.ceil(red / 1000 + 0.4), 1, "x1000", red / 1000);
  // Ortada yakıt ve hararet: iki küçük çubuk
  pen.fillStyle = "#2c3337";
  for (const y of [70, 128]) pen.fillRect(244, y, 24, 40);
  pen.fillStyle = trim.ink;
  pen.fillRect(244, 82, 24, 28);
  pen.fillRect(244, 148, 24, 20);
  // Radyo ve taksimetre
  pen.fillStyle = "#06120f";
  pen.fillRect(0, 232, 256, 56);
  pen.fillStyle = "#170405";
  pen.fillRect(256, 232, 256, 56);
  pen.font = `600 34px "Doto Variable", ui-monospace, monospace`;
  pen.fillStyle = "#6ff0c0";
  pen.fillText(trim.bare ? "KASET" : "RADYO", 128, 261);
  pen.fillStyle = "#ff3a2c";
  pen.fillText("0065.40", 384, 261);
  const map = new CanvasTexture(canvas);
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 4;
  return map;
}

/** Kaput ve yan aynalar arabanın kendi gövdesinden kesilir: boyası, şeridi, hava girişi olduğu gibi kalır. */
function outside(body: BufferGeometry, from: number, half: number, seen: number): BufferGeometry {
  const parts = ([["position", 3], ["normal", 3], ["color", 3], ["aKind", 1]] as const).map(([name, size]) => ({ name, size, all: body.getAttribute(name).array, out: [] as number[] }));
  const at = parts[0].all;
  // Kesim düzlemine giren üçgen kırpılır; köşe `i`den `j`ye `k` kadar gidilir.
  const put = (i: number, j: number, k: number) => {
    for (const { size, all, out } of parts) for (let n = 0; n < size; n++) out.push(all[i * size + n] + (all[j * size + n] - all[i * size + n]) * k);
  };
  for (let t = 0; t < at.length / 3; t += 3) {
    const xs = [at[t * 3], at[t * 3 + 3], at[t * 3 + 6]];
    const mirror = Math.abs(at[t * 3 + 1] + at[t * 3 + 4] + at[t * 3 + 7]) / 3 > half + 0.03 && Math.min(...xs) > seen;
    const ring: [number, number, number][] = [];
    for (let n = 0; n < 3; n++) {
      const [x, y, m] = [xs[n], xs[(n + 1) % 3], (n + 1) % 3];
      if (mirror || x >= from) ring.push([t + n, t + n, 0]);
      if (!mirror && x >= from !== y >= from) ring.push([t + n, t + m, (from - x) / (y - x)]);
    }
    for (let n = 1; n < ring.length - 1; n++) for (const v of [ring[0], ring[n], ring[n + 1]]) put(...v);
  }
  const g = new BufferGeometry();
  for (const { name, size, out } of parts) g.setAttribute(name, new BufferAttribute(new Float32Array(out), size));
  return g;
}

function interior(id: CarId, room: Room, trim: Trim): BufferGeometry {
  const { a, b, c, d, waist, top, belt, ridge, eye, dash } = room;
  const shell = new Shell();
  const bus = !shapeOf(id);
  const both = (visit: (e: 1 | -1) => void) => { visit(1); visit(-1); }; // prettier-ignore
  const flank = (x: number) => waist - 0.004 * Math.abs(x);

  // Göğüs: cam dibinden sürücüye gelen dolgu; gösterge önünde kaşı kalkar
  const cols = 15;
  const rows = Array.from({ length: cols }, (_, i): Vec[] => {
    const y = (i / (cols - 1) - 0.5) * 2 * waist;
    const near = Math.abs(y - eye[1]);
    const brow = id === "tesla" ? 0 : near < 0.24 ? 0.03 * Math.cos((near / 0.24) * (Math.PI / 2)) ** 0.6 : 0;
    const x = dash.x;
    return [
      [a + 0.02, y, belt - 0.035], [x + (a - x) * 0.45, y, dash.z - 0.012 + brow * 0.4], [x + 0.05, y, dash.z + brow], [x - 0.015 - brow * 1.6, y, dash.z - 0.008 + brow],
      [x - 0.02 - brow * 1.6, y, dash.z - 0.024 + brow], [x + 0.012, y, dash.z - 0.034 + brow * 0.4],
    ];
  });
  shell.loft(MATTE, trim.pad, rows);
  const body = shapeOf(id)?.body;
  if (body) {
    // Göğüs ile kaputun arası: altından motor boşluğu görünmesin
    const i = Math.max(1, body.findIndex((row) => row[0] <= a));
    const k = (body[i - 1][0] - a) / (body[i - 1][0] - body[i][0]);
    const [, , side, mid, half] = body[i].map((v, n) => body[i - 1][n] + (v - body[i - 1][n]) * k);
    shell.loft(PAINT, "#ffffff", [-0.9, -0.5, 0, 0.5, 0.9].map((y): Vec[] => [[a - 0.05, y * half, belt - 0.12], [a - 0.018, y * half, (Math.abs(y) > 0.6 ? side : mid) - 0.004]]));
  } else if (room.hood !== null) shell.part(MATTE, (kit) => kit.box("#0c0d0e", [a - 0.02, 0, belt - 0.3], [0.03, waist * 2, 0.33]));
  const low = dash.z - (bus ? 1 : 0.45);
  shell.loft(MATTE, trim.face, rows.map((r): Vec[] => [r[5], [dash.x + 0.012, r[5][1], dash.z - 0.16], [dash.x + 0.06, r[5][1], dash.z - 0.24], [dash.x + 0.2, r[5][1], low]]));
  if (trim.strip) shell.part(trim.strip[0], (kit) => kit.box(trim.strip![1], [dash.x + 0.006, id === "tesla" ? 0 : -waist * 0.3, dash.z - 0.12], [0.012, id === "tesla" ? waist * 1.96 : waist * 1.2, id === "tesla" ? 0.05 : 0.035]));
  shell.part(MATTE, (kit) => {
    // Havalandırma ızgaraları, orta konsol, torpido
    const vent = (y: number) => {
      kit.box("#0d0f10", [dash.x + 0.004, y, dash.z - 0.1], [0.012, 0.13, 0.052]);
      for (let i = 0; i < 3; i++) kit.box(trim.pad, [dash.x - 0.004, y, dash.z - 0.092 + i * 0.016], [0.008, 0.12, 0.005]);
    };
    if (id !== "tesla") for (const y of [0.065, -0.085, -waist + 0.12]) vent(y);
    if (id !== "tesla") {
      kit.box(trim.pad, [dash.x + 0.02, -0.01, dash.z - 0.42], [0.06, 0.27, 0.3]);
      for (const [i, y] of [-0.07, -0.01, 0.05].entries()) kit.rod(i === 1 ? "#5b6268" : "#14171a", [dash.x - 0.012, y, dash.z - 0.235], [dash.x - 0.034, y, dash.z - 0.235], 0.017, 12);
      kit.box("#0e1011", [dash.x + 0.03, -waist * 0.62, dash.z - 0.2], [0.02, waist * 0.5, 0.006]);
    }
    if (!bus) {
      // Vites ve el freni iki koltuğun arasında
      kit.box(trim.face, [dash.x - 0.38, 0, 0.3], [0.9, 0.2, belt - 0.62], [0.96, 0.8]);
      kit.rod("#2a2d30", [dash.x - 0.24, 0, belt - 0.35], [dash.x - 0.27, 0, belt - 0.17], 0.008, 6);
      kit.ball("#17191b", [dash.x - 0.272, 0, belt - 0.155], [0.026, 0.026, 0.03], 1);
      kit.box("#1b1e20", [dash.x - 0.62, 0.02, belt - 0.32], [0.24, 0.035, 0.035]);
    }
    kit.faces("#17191b", [[[a, -waist, bus ? 0.75 : 0.28], [a, waist, bus ? 0.75 : 0.28], [d, waist, bus ? 0.75 : 0.28], [d, -waist, bus ? 0.75 : 0.28]]]);
    // Direksiyon mili
    kit.rod(trim.pad, [room.wheel.at[0] + 0.02, eye[1], room.wheel.at[2] - 0.03], [dash.x + 0.14, eye[1], room.wheel.at[2] - 0.03 - Math.tan(room.wheel.tilt) * 0.16], 0.036, 10);
  });

  // Ön direkler, tavan kenarı, yan ve arka çerçeve
  const [post, shade] = trim.bare ? [PAINT, "#d9d9d9"] : [MATTE, trim.roof];
  const thick = bus ? 0.05 : 0.026;
  const wide = bus ? 0.06 : trim.bare ? 0.026 : 0.03;
  both((e) => {
    beam(shell, post, shade, [a + 0.02, e * (waist - 0.01), belt - 0.05], [b, e * (top - 0.015), ridge], [0.55, -e, 0], thick, wide);
    beam(shell, MATTE, trim.roof, [b + 0.02, e * (top - 0.01), ridge], [c - 0.02, e * (top - 0.01), ridge], [0, 1, 0], 0.024, 0.045);
    beam(shell, MATTE, trim.roof, [d + 0.06, e * (waist - 0.03), belt - 0.02], [c, e * (top - 0.03), ridge], [1, 0, 0], 0.035, bus ? 0.12 : 0.1);
    for (const x of room.posts) beam(shell, MATTE, bus ? trim.roof : trim.door, [x, e * (waist - 0.02), belt], [x - (bus ? 0 : 0.06), e * (top - 0.02), ridge], [1, 0, 0], 0.022, bus ? 0.05 : 0.045);
    // Kapı: üstte saç ya da dolgu, altta döşeme
    shell.loft(trim.bare ? PAINT : MATTE, trim.bare ? "#ffffff" : trim.door, [a, d].map((x): Vec[] => [[x, e * (flank(x) + 0.03), belt - 0.03], [x, e * flank(x), belt + 0.012], [x, e * (flank(x) - 0.035), belt + 0.008], [x, e * (flank(x) - 0.05), belt - 0.03]]));
    shell.loft(MATTE, trim.door, [a, d].map((x): Vec[] => [[x, e * (flank(x) - 0.05), belt - 0.03], [x, e * (flank(x) - 0.062), belt - 0.2], [x, e * (flank(x) - 0.03), 0.3]]));
  });
  beam(shell, MATTE, trim.roof, [b, -top, ridge], [b, top, ridge], [1, 0, -0.25], 0.024, 0.05);
  beam(shell, MATTE, trim.roof, [c, -top, ridge], [c, top, ridge], [1, 0, 0], 0.026, 0.06);
  const crown = bus ? 0.05 : 0.03;
  shell.loft(id === "tesla" ? GLASS : MATTE, trim.roof, [b + 0.01, (b + c) / 2, c - 0.01].map((x, i): Vec[] => [[x, top, ridge], [x, top * 0.6, ridge + crown * (i === 1 ? 1.1 : 0.8)], [x, 0, ridge + crown * (i === 1 ? 1.3 : 1)], [x, -top * 0.6, ridge + crown * (i === 1 ? 1.1 : 0.8)], [x, -top, ridge]]));
  shell.part(MATTE, (kit) => {
    // Güneşlikler
    for (const y of [eye[1], -eye[1]]) kit.box(trim.roof, [b - 0.09, y, ridge - 0.022], [0.13, top * 0.62, 0.014], 0.94);
    // Arka tabla ya da otobüsün arka duvarı
    if (bus) kit.box(trim.face, [d + 0.02, 0, 0.75], [0.06, waist * 2, belt - 0.4]);
    else kit.box(trim.pad, [d + 0.24, 0, belt - 0.06], [0.46, waist * 1.86, 0.03]);
  });

  // Koltuklar
  shell.part(MATTE, (kit) => {
    const seat = (x: number, y: number, w: number, z: number, high: number, head: boolean) => {
      kit.box(trim.seat, [x + 0.24, y, z], [0.5, w, 0.16], 0.94);
      kit.at(x, y, z + 0.1, 0, () => {
        kit.box(trim.seat, [0, 0, 0], [0.14, w, high], [0.75, 0.86]);
        if (head) kit.box(trim.seat, [-0.01, 0, high + 0.03], [0.09, w * 0.5, 0.15], 0.86);
      });
    };
    if (bus) for (const x of room.rows) both((e) => seat(x, e * waist * 0.62, waist * 0.62, 1.02, 0.62, false));
    else {
      const z = 0.36;
      const high = ridge - z - 0.42;
      seat(room.rows[0], -eye[1], 0.46, z, high, true);
      seat(room.rows[0] - 0.02, eye[1], 0.46, z, high - 0.02, false);
      seat(room.rows[1], 0, waist * 1.88, z, high - 0.04, false);
    }
  });
  // Otobüste camın üstündeki tabela kutusu, sarı tutamaklar, tavanda ışık
  if (bus) {
    if (room.hood === null) shell.part(MATTE, (kit) => kit.box(trim.face, [b + 0.02, 0, 2.52], [0.12, waist * 1.96, ridge - 2.5]));
    shell.part(MATTE, (kit) => both((e) => {
      kit.rod("#e0a01c", [eye[0] - 0.7, e * 0.5, ridge - 0.16], [c + 0.4, e * 0.5, ridge - 0.16], 0.016, 6);
      for (let i = 0; i < room.rows.length; i += 2) kit.rod("#e0a01c", [room.rows[i], e * 0.5, 1.1], [room.rows[i], e * 0.5, ridge], 0.016, 6);
    }));
    shell.part(CABIN, (kit) => kit.box("#ffe9c2", [(eye[0] - 1.4 + c) / 2, 0, ridge + 0.02], [eye[0] - 1.8 - c, 0.16, 0.02]));
  }
  // Gece göğsün altından vuran ince ışık
  shell.part(CABIN, (kit) => kit.box(trim.needle, [dash.x + 0.002, -0.01, dash.z - 0.178], [0.006, 0.2, 0.004]));
  return shell.done();
}

const PANEL_VERTEX = onHills(`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`);
/** Göstergeler gece kendi ışığıyla parlar; `uLive` her zaman. */
const PANEL_FRAGMENT = `
varying vec2 vUv; uniform sampler2D uMap; uniform float uNight, uLive; uniform vec3 uAmbient, uSunColor;
void main() {
  vec3 ink = texture2D(uMap, vUv).rgb;
  vec3 day = ink * (uAmbient * 0.95 + uSunColor * 0.12);
  gl_FragColor = vec4(mix(day, ink * 1.1 + ink * ink * 0.25, max(uNight, uLive)), 1.0);
}`;
/** Ayna: canlıysa arkanın görüntüsü, değilse göğün ve yolun rengi. */
const MIRROR_FRAGMENT = `
varying vec2 vUv; uniform sampler2D uMap; uniform float uLive, uNight; uniform vec3 uHorizon, uZenith, uAmbient;
void main() {
  vec2 at = vec2(1.0 - vUv.x, vUv.y);
  vec3 sky = mix(uHorizon, uZenith, clamp((at.y - 0.5) * 1.1, 0.0, 1.0));
  float town = 0.5 + 0.16 * smoothstep(0.1, 0.5, abs(at.x - 0.5)) + 0.09 * fract(sin(floor(at.x * 9.0) * 12.9898) * 43.7585);
  vec3 calm = at.y > town ? sky : at.y > 0.5 ? uHorizon * 0.62 : mix(uAmbient * 0.42, uHorizon * 0.7, smoothstep(0.2, 0.5, at.y));
  vec3 color = mix(calm, texture2D(uMap, at).rgb, uLive);
  float edge = smoothstep(0.0, 0.05, vUv.y) * smoothstep(0.0, 0.05, 1.0 - vUv.y);
  gl_FragColor = vec4(color * vec3(0.9, 0.93, 0.95) * (0.75 + 0.25 * edge), 1.0);
}`;

type Uniforms = Record<string, { value: unknown }>;
/** Gözün gövdeye göre yeri ve bakışın eklediği dönüş. */
export interface Head {
  at: Vector3;
  /** Viraja bakış, radyan. */
  turn: number;
}

export class Cockpit {
  readonly group = new Group();
  readonly head: Head = { at: new Vector3(), turn: 0 };
  /** Yan koltuk: kedi orada oturur. */
  readonly seat: Vec;
  private room: Room;
  private wheel = new Group();
  private needles: Group[] = [];
  private bead: Group | null = null;
  private mirror: Mesh<PlaneGeometry, ShaderMaterial>;
  private panel: ShaderMaterial;
  private map: CanvasTexture;
  private target: WebGLRenderTarget | null;
  private back = new PerspectiveCamera(13, 3.7, 2.2, 2400);
  private beat = 0;
  private lunge = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private hang = { x: 0, y: 0, vx: 0, vy: 0 };
  private spec: CarSpec;
  private top: number;

  /** `live`: aynada arkası gerçekten görünür (bilgisayarda). */
  constructor(id: CarId, spec: CarSpec, body: BufferGeometry, material: ShaderMaterial, share: Uniforms, live: boolean) {
    const room = (this.room = roomOf(id, spec));
    const trim = trimOf(id);
    this.spec = spec;
    this.top = trim.top;
    this.head.at.set(...room.eye);
    this.seat = [room.rows[0] + 0.2, -room.eye[1], shapeOf(id) ? 0.52 : 1.2];
    const s = shapeOf(id);
    this.group.add(new Mesh(outside(body, room.hood ?? Infinity, s ? s.body[5][4] : spec.width / 2, room.a - 0.35), material));
    this.group.add(new Mesh(interior(id, room, trim), material));

    this.map = dials(id, spec, trim);
    const { uNight, uAmbient, uSunColor, uHorizon, uZenith, uHills, uHillBox } = share;
    this.panel = new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: PANEL_FRAGMENT, uniforms: { uMap: { value: this.map }, uLive: { value: id === "tesla" ? 1 : 0 }, uNight, uAmbient, uSunColor, uHills, uHillBox } });
    const lit = this.panel.clone();
    lit.uniforms = { ...this.panel.uniforms, uLive: { value: 1 } };
    /** Dokunun bir parçasını gösteren levha. */
    const plate = (w: number, h: number, u0: number, u1: number, v0: number, v1: number, m: ShaderMaterial) => {
      const g = new PlaneGeometry(w, h);
      const uv = g.getAttribute("uv");
      for (let i = 0; i < 4; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
      return new Mesh(g, m);
    };
    const { at, tilt, wide } = room.dial;
    const cluster = placed(facing(at, tilt, id === "tesla" ? 0.16 : 0));
    const high = (wide * 224) / 512;
    const frame = new Shell().part(MATTE, (kit: Kit) => kit.box("#0e1011", [0, 0, -0.02], [wide + 0.02, high + 0.02, 0.018])).done();
    cluster.add(new Mesh(frame, material), plate(wide, high, 0, 1, 64 / 288, 1, this.panel));
    const point = new Shell().part(SIGN, (kit) => kit.faces(trim.needle, [[[-0.012, -0.0016, 0], [wide * 0.165, -0.0007, 0], [wide * 0.165, 0.0007, 0], [-0.012, 0.0016, 0]]])).part(MATTE, (kit) => kit.tube("#17191b", [0, 0, 0], 0.008, 0.007, 0.004, 12)).done();
    for (const x of [132, 380]) {
      const node = new Group();
      node.position.set((x / 512 - 0.5) * wide, 0, 0.004);
      node.add(new Mesh(point, material));
      cluster.add(node);
      this.needles.push(node);
    }
    this.group.add(cluster);
    // Radyo göğsün ortasında, taksimetre camın dibinde
    if (id !== "tesla") {
      const radio = placed(facing([room.dash.x - 0.014, -0.01, room.dash.z - 0.155], 0));
      radio.add(plate(0.15, 0.033, 0, 0.5, 0, 56 / 288, lit));
      this.group.add(radio);
    }
    if (id === "taksi" || id === "dolmus") {
      const meter = placed(facing([room.dash.x + 0.03, -0.02, room.dash.z + 0.035], 0.15, 0.3));
      meter.add(new Mesh(new Shell().part(MATTE, (kit) => kit.box("#121416", [0, 0, -0.045], [0.17, 0.056, 0.044])).done(), material), plate(0.15, 0.034, 0.5, 1, 0, 56 / 288, lit));
      this.group.add(meter);
    }

    const helm = placed(facing(room.wheel.at, room.wheel.tilt));
    this.wheel.add(new Mesh(steering(trim, room.wheel.r), material));
    helm.add(this.wheel);
    this.group.add(helm);

    const bus = !s;
    const still = { uMap: { value: null as unknown }, uLive: { value: 0 }, uNight, uHorizon, uZenith, uAmbient, uHills, uHillBox };
    // Yan aynaların camı ve kapıya bağlayan kolu
    if (s) {
      const m = new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: MIRROR_FRAGMENT, uniforms: still });
      const arm = new Shell();
      for (const e of [1, -1]) {
        const out = e * (s.body[5][4] + 0.09);
        const side = placed(facing([room.a - 0.263, out, s.belt + 0.066], -0.06, e > 0 ? -0.12 : 0.12));
        side.add(new Mesh(new PlaneGeometry(0.142, 0.092), m));
        this.group.add(side);
        arm.part(MATTE, (kit) => kit.rod("#1b1e20", [room.a - 0.19, e * (room.waist - 0.01), s.belt], [room.a - 0.2, out, s.belt + 0.03], 0.018, 6));
      }
      this.group.add(new Mesh(arm.done(), material));
    } else if (spec.length > 9)
      for (const e of [1, -1]) {
        const side = placed(facing([spec.length / 2 + 0.02, e * 1.478, 2.32], 0, e > 0 ? -0.2 : 0.2));
        side.add(new Mesh(new PlaneGeometry(0.23, 0.58), new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: MIRROR_FRAGMENT, uniforms: still })));
        this.group.add(side);
      }
    // Dikiz aynası
    const size: [number, number] = bus ? [0.34, 0.12] : [0.225, 0.062];
    const spot = room.mirror;
    const [dx, dy] = [spot[0] - room.eye[0], room.eye[1] - spot[1]];
    const glass = placed(facing(spot, -0.14, Math.atan2(dy, dx) * 0.55));
    this.target = live ? new WebGLRenderTarget(296, 80, { stencilBuffer: true }) : null;
    this.mirror = new Mesh(new PlaneGeometry(...size), new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: MIRROR_FRAGMENT, uniforms: { ...still, uMap: { value: this.target?.texture ?? null }, uLive: { value: 0 } } }));
    const shell = new Shell().part(MATTE, (kit) => kit.box("#131516", [0, 0, -0.024], [size[0] + 0.014, size[1] + 0.014, 0.022], [0.97, 0.9])).part(MATTE, (kit) => kit.rod("#1b1e20", [0, 0.01, -0.02], [0, 0.1, -0.05], 0.007, 6));
    glass.add(new Mesh(shell.done(), material), this.mirror);
    this.group.add(glass);

    if (trim.bead) {
      // Aynaya asılı nazar boncuğu
      this.bead = new Group();
      this.bead.position.set(spot[0] - 0.01, spot[1], spot[2] - 0.03);
      const long = 0.1;
      this.bead.add(new Mesh(new Shell().part(MATTE, (kit) => {
        kit.rod("#d8d2c4", [0, 0, 0], [0, 0, -long], 0.0012, 4);
        for (const [color, r, x] of [["#1546a8", 0.017, 0], ["#f4f7f8", 0.0115, -0.003], ["#58b6e8", 0.0078, -0.005], ["#0d1220", 0.0042, -0.0065]] as const) kit.rod(color, [x, 0, -long - 0.016], [x - 0.004, 0, -long - 0.016], r, 16).faces(color, [Array.from({ length: 16 }, (_, i): Vec => [x - 0.004, Math.cos((i / 16) * Math.PI * -2) * r, -long - 0.016 + Math.sin((i / 16) * Math.PI * -2) * r])]);
        kit.rod("#c9a64a", [0, 0, -long - 0.033], [0, 0, -long - 0.06], 0.003, 5);
      }).done(), material));
      this.group.add(this.bead);
    }
    // Arazi yüksekliği çizerken eklenir; ekrana girip girmediği buradan bilinmez.
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** İbreler, direksiyon, sallanan boncuk ve sürücünün başı. `calm`: hareket azaltılmış. */
  update(dt: number, car: Motion, calm: boolean) {
    const { room, lunge, hang, head, spec } = this;
    const sweep = (share: number) => DASH.from - Math.min(1.03, Math.max(0, share)) * DASH.sweep;
    const flick = 1 - Math.exp(-dt * 16);
    const { engine } = spec;
    const revs = engine.curve === "electric" ? Math.abs(car.load) : car.rpm / 1000 / Math.ceil(engine.red / 1000 + 0.4);
    for (const [i, share] of [(Math.abs(car.ahead) * 3.6) / this.top, revs].entries()) this.needles[i].rotation.z += (sweep(share) - this.needles[i].rotation.z) * flick;
    this.wheel.rotation.z = car.steer * room.wheel.ratio;

    if (this.bead) {
      // Sarkaç: ivme neredeyse ters yana, yavaşça söner
      const [wx, wy] = [Math.max(-0.5, Math.min(0.5, car.push / 16)), Math.max(-0.5, Math.min(0.5, -car.swing / 16))];
      hang.vx += ((wx - hang.x) * 98 - hang.vx * 1.6 + car.bump * 0.4) * dt;
      hang.vy += ((wy - hang.y) * 98 - hang.vy * 1.6) * dt;
      hang.x += hang.vx * dt;
      hang.y += hang.vy * dt;
      this.bead.rotation.set(hang.y, hang.x, 0);
    }

    // Baş boyunda yaylanır: frende öne, virajda dışa, kasiste aşağı
    const give = calm ? 0 : 1;
    const want = [Math.max(-0.05, Math.min(0.085, -car.push * 0.0075)) * give, Math.max(-0.05, Math.min(0.05, -car.swing * 0.0042)) * give, Math.max(-0.03, Math.min(0.03, car.heave * -0.35)) * give];
    for (const [i, axis] of (["x", "y", "z"] as const).entries()) {
      const v = `v${axis}` as "vx";
      lunge[v] += ((want[i] - lunge[axis]) * 90 - lunge[v] * 13) * dt;
      lunge[axis] += lunge[v] * dt;
    }
    head.at.set(room.eye[0] + Math.min(0.13, lunge.x), room.eye[1] + lunge.y, room.eye[2] + lunge.z);
    const into = Math.abs(car.ahead) > 1 ? Math.max(-0.24, Math.min(0.24, car.steer * 0.55 + car.spin * 0.14)) : 0;
    head.turn += ((calm ? into * 0.4 : into) - head.turn) * (1 - Math.exp(-dt * 4));
  }
  /** Çarpmada baş darbenin geldiği yana savrulur; `at` burna göre açı. */
  jolt(hard: number, at: number) {
    const k = Math.min(1, hard / 12) * 1.5;
    this.lunge.vx += Math.cos(at) * k;
    this.lunge.vy += Math.sin(at) * k * 0.7;
    this.lunge.vz -= k * 0.25;
  }

  /** Ayna görüş içindeyse arkayı üç karede bir çizer. `rise` arazinin yüksekliği; `sky` ufku ve bulutları ayna kamerasına ayarlar. */
  reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, hidden: { visible: boolean }[], rise: (x: number, y: number) => number, sky: (yaw: number, horizon: number, aspect: number) => void) {
    const { target, mirror, back } = this;
    if (!target || this.beat++ % 3) return;
    mirror.updateWorldMatrix(true, false);
    back.position.setFromMatrixPosition(mirror.matrixWorld);
    back.position.z += rise(back.position.x, back.position.y);
    const at = PROBE.copy(back.position).project(camera);
    if (at.z > 1 || Math.abs(at.x) > 1.25 || Math.abs(at.y) > 1.2) return;
    // Arabanın gerisi, hafif aşağı; yokuşta yolun eğimine uyar
    AHEAD.set(-1, 0, -0.035).transformDirection(this.group.matrixWorld);
    AHEAD.z += (rise(back.position.x + AHEAD.x * 12, back.position.y + AHEAD.y * 12) - rise(back.position.x, back.position.y)) / 12;
    AHEAD.normalize();
    back.up.set(0, 0, 1);
    back.lookAt(PROBE.copy(back.position).add(AHEAD));
    back.updateMatrixWorld();
    const yaw = Math.atan2(AHEAD.y, AHEAD.x);
    sky(yaw, Math.tan(-Math.asin(AHEAD.z)) / Math.tan((back.fov * Math.PI) / 360), back.aspect);
    const shown = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    renderer.setRenderTarget(target);
    renderer.render(scene, back);
    renderer.setRenderTarget(null);
    hidden.forEach((o, i) => (o.visible = shown[i]));
    mirror.material.uniforms.uLive.value = 1;
  }

  dispose() {
    this.group.removeFromParent();
    const seen = new Set<{ dispose(): void }>();
    this.group.traverse((o) => {
      const { geometry, material } = o as Mesh;
      if (geometry) seen.add(geometry);
      // Arabanın malzemesi sahnenindir; yalnız buradakiler atılır.
      if (material instanceof ShaderMaterial && (material.fragmentShader === PANEL_FRAGMENT || material.fragmentShader === MIRROR_FRAGMENT)) seen.add(material);
    });
    for (const thing of seen) thing.dispose();
    this.map.dispose();
    this.target?.dispose();
  }
}
const PROBE = new Vector3();
const AHEAD = new Vector3();
