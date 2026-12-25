/**
 * Sürücü koltuğundan görünen içerisi: göğüs, göstergeler, direksiyon, direkler, koltuklar ve dikiz aynası.
 * Ölçüler sürülen arabanın kendi gövdesinden gelir; eksenler gövdeninkidir (x ileri, y sol, z yukarı).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Group,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CABIN, CHROME, MATTE, PAINT, shapeOf, Shell, SIGN } from "./cars";
import type { CarId, CarSpec } from "./garage";
import { onHills } from "./hills";
import type { Motion } from "./physics";
import { CLOTH, GLOSS, LEATHER, LINING, PAD, Upholstery, WOOD } from "./upholstery";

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
  /** Koltuğun ve simidin kaplaması; dikişin rengi. */
  skin: typeof LEATHER | typeof CLOTH;
  thread: string;
  /** Eskide yuvarlak havalandırma, krom halka ve cam kolu; yenide köşeli ve parlak siyah. */
  era: "classic" | "eighties" | "modern";
}
const TRIMS: Partial<Record<CarId, Trim>> = {
  taksi: { pad: "#23272b", face: "#33393e", seat: "#4a4f54", roof: "#c4c1b8", door: "#3d4349", rim: "#17191b", spokes: "three", ink: "#eef4f7", needle: "#ff4a2e", top: 220, bead: true, skin: CLOTH, thread: "#6d757b", era: "modern" },
  charger: { pad: "#15171a", face: "#1d1f22", seat: "#201f20", roof: "#a9a59a", door: "#1b1d1f", strip: [CHROME, "#dfe4e7"], rim: "#1a1512", spokes: "metal", ink: "#e9f3df", needle: "#ff7a2e", top: 240, bare: true, skin: LEATHER, thread: "#6b6660", era: "classic" },
  mustang: { pad: "#17181a", face: "#202124", seat: "#7a2a20", roof: "#b1aca0", door: "#6e261d", strip: [WOOD, "#8a5426"], rim: "#8a4f24", spokes: "metal", ink: "#f0ead2", needle: "#ff8a35", top: 220, bare: true, skin: LEATHER, thread: "#d8b48c", era: "classic" },
  sahin: { pad: "#1c1e20", face: "#2a2c2e", seat: "#5a4a3a", roof: "#b9b3a4", door: "#4b3f33", strip: [WOOD, "#96683a"], rim: "#141516", spokes: "three", ink: "#eaf2ea", needle: "#ff3b2a", top: 200, bare: true, bead: true, skin: CLOTH, thread: "#7d6a52", era: "eighties" },
  accord: { pad: "#3a322a", face: "#4c4238", seat: "#7d6a55", roof: "#c6bca8", door: "#66594a", rim: "#2c2621", spokes: "two", ink: "#f3ead6", needle: "#ff8c3a", top: 220, skin: CLOTH, thread: "#b7a388", era: "eighties" },
  broadway: { pad: "#2c2a28", face: "#45403a", seat: "#6b6257", roof: "#c9c4b6", door: "#5a5249", rim: "#1c1b1a", spokes: "two", ink: "#eef0ea", needle: "#ff5a35", top: 180, bare: true, skin: CLOTH, thread: "#8d8375", era: "eighties" },
  tesla: { pad: "#1b1d1f", face: "#c9c6c0", seat: "#e4e2dd", roof: "#3a3f44", door: "#d3d0ca", strip: [WOOD, "#b48a5c"], rim: "#1a1b1d", spokes: "three", ink: "#dff1ff", needle: "#38b6ff", top: 260, skin: LEATHER, thread: "#a8a49c", era: "modern" },
  minibus: { pad: "#26292c", face: "#3b4045", seat: "#3f4f63", roof: "#c7c5bd", door: "#565c61", rim: "#1a1b1c", spokes: "two", ink: "#eef4ea", needle: "#ff6a35", top: 160, bead: true, skin: CLOTH, thread: "#76808a", era: "modern" },
  otobus: { pad: "#2a2e32", face: "#454b50", seat: "#2f4f7a", roof: "#cfd0cc", door: "#5b6166", rim: "#191a1b", spokes: "two", ink: "#eef4f7", needle: "#ff5a35", top: 125, skin: CLOTH, thread: "#76808a", era: "modern" },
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
      dial: wide ? { at: [dash.x - 0.07, 0.01, dash.z - 0.035], tilt: 0.14, wide: 0.36 } : { at: [dash.x - 0.012, ey, dash.z - 0.085], tilt: 0.3, wide: 0.33 },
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
    wheel: { at: [eye[0] + (big ? 0.38 : 0.44), eye[1], dash.z - (big ? 0.15 : 0.115)], r: big ? 0.235 : 0.21, tilt: big ? 0.85 : 0.68, ratio: 8 },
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

/** Yuvarlak köşeli kutu; ortası (x,y,z). */
const slab = ([x, y, z]: Vec, [l, w, h]: Vec, r: number, fine = 2) => new RoundedBoxGeometry(l, w, h, fine, Math.min(r, l / 2.01, w / 2.01, h / 2.01)).translate(x, y, z);
/** Bakana dönük silindir: düğme, göbek, bardaklık. */
const puck = ([x, y, z]: Vec, r0: number, r1: number, h: number, sides = 24) => new CylinderGeometry(r1, r0, h, sides).rotateX(Math.PI / 2).translate(x, y, z + h / 2);

/** Halka: direksiyon simidi, kadran çerçevesi. `grip`: saat üç ve dokuzda kalınlaşır. */
function hoop(shell: Shell, kind: number, color: string, r: number, thick: number, [x, y, z]: Vec = [0, 0, 0], grip = 0, steps = 56) {
  const rows: Vec[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 - Math.PI / 2;
    const fat = thick * (1 + grip * Math.max(0, Math.cos((Math.abs(Math.sin(t) - 0.18) / 0.32) * (Math.PI / 2))) * (Math.abs(Math.sin(t) - 0.18) < 0.32 ? 1 : 0));
    rows.push(Array.from({ length: 10 }, (_, j): Vec => {
      const q = (j / 10) * Math.PI * 2;
      const out = r + Math.cos(q) * fat;
      return [x + Math.cos(t) * out, y + Math.sin(t) * out, z + Math.sin(q) * fat];
    }));
  }
  shell.loft(kind, color, rows, true);
}
/** Döşeme dikişi: yol boyunca kısa, ince kesikler. `up` yüzeyin dışı. */
function stitch(shell: Shell, color: string, path: Vec[], up: Vec, step = 0.0085, wide = 0.0009) {
  shell.part(MATTE, (kit) => {
    let rest = 0;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [new Vector3(...path[i - 1]), new Vector3(...path[i])];
      const long = a.distanceTo(b);
      const along = b.clone().sub(a).divideScalar(long || 1);
      const side = new Vector3(...up).cross(along).normalize().multiplyScalar(wide);
      for (; rest + step * 0.62 < long; rest += step) {
        const [p, q] = [a.clone().addScaledVector(along, rest), a.clone().addScaledVector(along, rest + step * 0.62)];
        kit.faces(color, [[p.clone().add(side).toArray(), q.clone().add(side).toArray(), q.sub(side).toArray(), p.sub(side).toArray()] as Vec[]]);
      }
      rest = Math.max(0, rest - long);
    }
  });
}

function steering(trim: Trim, r: number): BufferGeometry {
  const shell = new Shell();
  const wood = trim.rim === "#8a4f24";
  const slim = trim.spokes === "metal";
  hoop(shell, wood ? WOOD : trim.era === "eighties" ? PAD : LEATHER, trim.rim, r, slim ? 0.0125 : 0.0165, [0, 0, 0], slim ? 0 : 0.2, 72);
  const spoke = (kind: number, color: string, turn: number, wide: number, thick: number, from = 0.03) => {
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    beam(shell, kind, color, [x * from, y * from, -0.02], [x * r * 0.98, y * r * 0.98, 0], [-y, x, 0], thick, wide);
  };
  if (slim) {
    for (const t of [0.12, Math.PI - 0.12, -Math.PI / 2]) {
      spoke(CHROME, "#cfd5d8", t, 0.017, 0.0035);
      // Kollardaki delikler
      for (const k of [0.42, 0.58, 0.74]) shell.solid(GLOSS, "#0b0c0d", puck([Math.cos(t) * r * k, Math.sin(t) * r * k, -0.02 + 0.02 * k + 0.0026], 0.0088 - k * 0.003, 0.0088 - k * 0.003, 0.0018, 16));
    }
    shell.solid(PAD, "#141517", puck([0, 0, -0.03], 0.05, 0.04, 0.034, 32));
    hoop(shell, CHROME, "#dfe4e7", 0.0385, 0.0022, [0, 0, 0.004], 0, 32);
    shell.solid(CHROME, "#dfe4e7", new SphereGeometry(0.024, 24, 10).scale(1, 1, 0.34).translate(0, 0, 0.004));
  } else if (trim.spokes === "three") {
    for (const t of [0, Math.PI]) spoke(PAD, trim.pad, t, 0.021, 0.009);
    spoke(trim.era === "modern" ? GLOSS : PAD, trim.pad, -Math.PI / 2, 0.018, 0.008);
    shell.solid(LEATHER, trim.pad, slab([0, -0.004, -0.008], [0.132, 0.112, 0.042], 0.02, 4));
    hoop(shell, CHROME, "#b9c0c4", 0.0145, 0.0011, [0, 0.002, 0.0135], 0, 28);
    // Kollarda düğmeler: yanan işaretler parlak yuvanın içinde
    for (const e of [-1, 1]) {
      shell.solid(GLOSS, "#101214", slab([e * 0.1, 0.001, 0.0005], [0.046, 0.03, 0.012], 0.006, 3));
      shell.solid(CHROME, "#9aa1a5", new CylinderGeometry(0.0062, 0.0062, 0.011, 16).rotateZ(Math.PI / 2).translate(e * 0.1, 0.001, 0.0065));
      for (const x of [-0.015, 0.015]) shell.solid(SIGN, "#c9d1d5", slab([e * 0.1 + x, 0.001, 0.0068], [0.0045, 0.0016, 0.001], 0.0005));
    }
  } else {
    for (const t of [-0.22, Math.PI + 0.22]) spoke(PAD, trim.pad, t, 0.027, 0.01);
    shell.solid(PAD, trim.pad, slab([0, -0.022, -0.008], [0.178, 0.086, 0.044], 0.016, 4));
    shell.solid(PAD, trim.face, slab([0, -0.022, 0.0132], [0.092, 0.04, 0.005], 0.0024));
    hoop(shell, CHROME, "#b9c0c4", 0.011, 0.001, [0, -0.022, 0.0165], 0, 24);
  }
  if (!wood && trim.era !== "eighties") {
    const inner = r - (slim ? 0.0112 : 0.0148);
    const ring = Array.from({ length: 73 }, (_, i): Vec => [Math.cos((i / 72) * Math.PI * 2) * inner, Math.sin((i / 72) * Math.PI * 2) * inner, slim ? 0.0072 : 0.0092]);
    stitch(shell, trim.thread, ring, [0, 0, 1], 0.0095, 0.0008);
  }
  return shell.done();
}

const DASH = { sweep: Math.PI * 1.36, from: Math.PI * 1.18 };
/** Kadranın yazısı: hız solda, devir sağda, aralarında yakıt ve hararet; altta radyo ve taksimetre. */
function dials(spec: CarSpec, trim: Trim): CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [1024, 576];
  const pen = canvas.getContext("2d")!;
  pen.scale(2, 2);
  pen.fillStyle = "#08090a";
  pen.fillRect(0, 0, 512, 288);
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  const FONT = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';
  const dial = (cx: number, r: number, most: number, step: number, unit: string, red: number) => {
    const at = (v: number) => DASH.from - (v / most) * DASH.sweep;
    const ray = (v: number, from: number, to: number) => {
      const a = at(v);
      pen.beginPath();
      pen.moveTo(cx + Math.cos(a) * from, 112 - Math.sin(a) * from);
      pen.lineTo(cx + Math.cos(a) * to, 112 - Math.sin(a) * to);
      pen.stroke();
    };
    // Kadranın çukuru: ortası biraz açık, kenarı koyu
    const well = pen.createRadialGradient(cx, 96, 8, cx, 112, r);
    well.addColorStop(0, "#24282b");
    well.addColorStop(0.62, "#15181a");
    well.addColorStop(1, "#060708");
    pen.fillStyle = well;
    pen.beginPath();
    pen.arc(cx, 112, r, 0, Math.PI * 2);
    pen.fill();
    pen.lineWidth = 1;
    pen.strokeStyle = "#ffffff1c";
    pen.beginPath();
    pen.arc(cx, 112, r * 0.5, 0, Math.PI * 2);
    pen.stroke();
    if (red < most) {
      pen.lineWidth = 5;
      pen.strokeStyle = "#e2332a";
      pen.beginPath();
      pen.arc(cx, 112, r - 8, -at(red), -at(most));
      pen.stroke();
    }
    for (let v = 0; v <= most + 1e-6; v += step / 4) {
      const long = Math.abs(v / step - Math.round(v / step)) < 1e-3;
      const hot = v >= red;
      pen.strokeStyle = hot ? "#ff5a4c" : trim.ink;
      pen.lineWidth = long ? 3 : 1.3;
      ray(v, r - 6, r - (long ? 20 : 13));
      if (!long) continue;
      pen.fillStyle = hot ? "#ff5a4c" : trim.ink;
      pen.font = `600 ${most > 90 ? 16 : 20}px ${FONT}`;
      pen.fillText(String(Math.round(v)), cx + Math.cos(at(v)) * (r - 34), 112 - Math.sin(at(v)) * (r - 34));
    }
    pen.font = `500 12px ${FONT}`;
    pen.globalAlpha = 0.75;
    pen.fillStyle = trim.ink;
    pen.fillText(unit, cx, 112 + r * 0.36);
    pen.globalAlpha = 1;
  };
  const { red } = spec.engine;
  dial(132, 104, trim.top, trim.top > 200 ? 40 : 20, "km/sa", Infinity);
  dial(380, 104, Math.ceil(red / 1000 + 0.4), 1, "x1000", red / 1000);
  // Kilometre sayacı
  pen.fillStyle = "#020303";
  pen.fillRect(100, 176, 64, 17);
  pen.font = `500 13px ${FONT}`;
  for (const [i, n] of [..."142857"].entries()) {
    pen.fillStyle = i === 5 ? "#e8e2d2" : "#15181a";
    pen.fillRect(102 + i * 10.2, 178, 9, 13);
    pen.fillStyle = i === 5 ? "#15181a" : "#e9ecee";
    pen.fillText(n, 106.5 + i * 10.2, 185);
  }
  // Yakıt ve hararet: iki kadranın arasında yarım göstergeler
  for (const [y, low, high, share] of [[62, "B", "D", 0.72], [140, "S", "K", 0.46]] as const) {
    pen.strokeStyle = trim.ink;
    pen.lineWidth = 1.6;
    pen.beginPath();
    pen.arc(256, y + 14, 19, Math.PI * 1.15, Math.PI * 1.85);
    pen.stroke();
    pen.strokeStyle = "#e2332a";
    pen.lineWidth = 2.6;
    pen.beginPath();
    if (low === "B") pen.arc(256, y + 14, 19, Math.PI * 1.15, Math.PI * 1.27);
    else pen.arc(256, y + 14, 19, Math.PI * 1.73, Math.PI * 1.85);
    pen.stroke();
    const a = Math.PI * (1.15 + 0.7 * share);
    pen.strokeStyle = trim.needle;
    pen.lineWidth = 2;
    pen.beginPath();
    pen.moveTo(256, y + 14);
    pen.lineTo(256 + Math.cos(a) * 17, y + 14 + Math.sin(a) * 17);
    pen.stroke();
    pen.fillStyle = trim.ink;
    pen.font = `600 10px ${FONT}`;
    pen.fillText(low, 239, y + 19);
    pen.fillText(high, 273, y + 19);
  }
  // Sönük uyarı lambaları, yanan tek yeşil: far
  for (const [i, color] of ["#1c4a2a", "#4a1a16", "#4a3a12"].entries()) {
    pen.fillStyle = i ? color : "#38d672";
    pen.beginPath();
    pen.arc(244 + i * 12, 206, 3.2, 0, Math.PI * 2);
    pen.fill();
  }
  // Radyo ve taksimetre
  const radio = pen.createLinearGradient(0, 232, 0, 288);
  radio.addColorStop(0, "#0a1f1a");
  radio.addColorStop(1, "#04100d");
  pen.fillStyle = radio;
  pen.fillRect(0, 232, 256, 56);
  pen.fillStyle = "#170405";
  pen.fillRect(256, 232, 256, 56);
  pen.fillStyle = "#6ff0c0";
  pen.font = `600 27px "Doto Variable", ui-monospace, monospace`;
  pen.textAlign = "left";
  pen.fillText(trim.era === "modern" ? "FM 95.8" : "KASET", 14, 260);
  for (let i = 0; i < 11; i++) {
    const high = [10, 18, 26, 20, 30, 24, 14, 22, 28, 16, 9][i];
    pen.globalAlpha = 0.85;
    pen.fillRect(158 + i * 8, 275 - high, 5, high);
  }
  pen.globalAlpha = 1;
  pen.textAlign = "center";
  pen.font = `600 34px "Doto Variable", ui-monospace, monospace`;
  pen.fillStyle = "#ff3a2c";
  pen.fillText("0065.40", 384, 261);
  const map = new CanvasTexture(canvas);
  map.minFilter = LinearMipmapLinearFilter;
  map.anisotropy = 8;
  return map;
}

/** Elektriklinin orta ekranı: solda hız ve araba, sağda gerçek harita. Yalnız değişince yeniden çizilir. */
class Tablet {
  readonly map: CanvasTexture;
  private canvas = document.createElement("canvas");
  private chart = document.createElement("canvas");
  private wait = 0;
  constructor() {
    [this.canvas.width, this.canvas.height] = [1024, 612];
    this.chart.width = this.chart.height = 684;
    this.map = new CanvasTexture(this.canvas);
    this.map.minFilter = LinearMipmapLinearFilter;
    this.map.anisotropy = 8;
  }
  draw(dt: number, car: Motion, night: boolean, chart: (paper: CanvasRenderingContext2D, size: number) => void) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.2;
    const pen = this.canvas.getContext("2d")!;
    const [ground, ink, soft] = night ? ["#11161a", "#f1f5f7", "#6d7a83"] : ["#dfe2e4", "#15191c", "#7d878d"];
    const FONT = '"Barlow", "Helvetica Neue", sans-serif';
    pen.fillStyle = ground;
    pen.fillRect(0, 0, 1024, 612);
    chart(this.chart.getContext("2d")!, 684);
    pen.drawImage(this.chart, 0, 72, 684, 612, 340, 0, 684, 612);
    // Haritada araba
    pen.fillStyle = "#e5322d";
    pen.strokeStyle = "#ffffff";
    pen.lineWidth = 5;
    pen.lineJoin = "round";
    pen.beginPath();
    const [x, y] = [682, 684 * 0.62 - 72];
    pen.moveTo(x, y - 24);
    pen.lineTo(x + 18, y + 18);
    pen.lineTo(x, y + 8);
    pen.lineTo(x - 18, y + 18);
    pen.closePath();
    pen.stroke();
    pen.fill();
    // Vites, hız, batarya
    pen.textBaseline = "alphabetic";
    pen.textAlign = "left";
    const gear = car.ahead < -0.4 ? "R" : "D";
    for (const [i, name] of ["P", "R", "N", "D"].entries()) {
      pen.fillStyle = name === gear ? ink : soft;
      pen.font = `${name === gear ? 700 : 500} 26px ${FONT}`;
      pen.fillText(name, 30 + i * 30, 48);
    }
    pen.strokeStyle = soft;
    pen.lineWidth = 3;
    pen.strokeRect(256, 28, 46, 22);
    pen.fillStyle = "#35b65a";
    pen.fillRect(259, 31, 31, 16);
    pen.fillStyle = soft;
    pen.fillRect(304, 34, 4, 10);
    pen.textAlign = "center";
    pen.fillStyle = ink;
    pen.font = `500 132px ${FONT}`;
    pen.fillText(String(Math.round(Math.abs(car.ahead) * 3.6)), 170, 182);
    pen.fillStyle = soft;
    pen.font = `500 24px ${FONT}`;
    pen.fillText("km/sa", 170, 218);
    // Şeritler ve arabanın arkası
    pen.save();
    pen.beginPath();
    pen.rect(0, 236, 340, 300);
    pen.clip();
    pen.lineWidth = 6;
    for (const e of [-1, 1]) {
      const line = pen.createLinearGradient(0, 250, 0, 530);
      line.addColorStop(0, `${ground}00`);
      line.addColorStop(0.4, "#3b8cff");
      pen.strokeStyle = line;
      pen.beginPath();
      pen.moveTo(170 + e * 26, 250);
      pen.lineTo(170 + e * 138, 540);
      pen.stroke();
    }
    pen.fillStyle = "#00000026";
    pen.beginPath();
    pen.ellipse(170, 500, 84, 14, 0, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = night ? "#c9d0d4" : "#ffffff";
    pen.strokeStyle = night ? "#59646b" : "#b4bcc1";
    pen.lineWidth = 2.5;
    pen.beginPath();
    pen.moveTo(98, 494);
    pen.bezierCurveTo(92, 440, 100, 426, 118, 418);
    pen.bezierCurveTo(128, 376, 140, 366, 170, 366);
    pen.bezierCurveTo(200, 366, 212, 376, 222, 418);
    pen.bezierCurveTo(240, 426, 248, 440, 242, 494);
    pen.closePath();
    pen.fill();
    pen.stroke();
    pen.fillStyle = "#1b2329";
    pen.beginPath();
    pen.moveTo(126, 418);
    pen.bezierCurveTo(134, 384, 144, 376, 170, 376);
    pen.bezierCurveTo(196, 376, 206, 384, 214, 418);
    pen.closePath();
    pen.fill();
    pen.fillStyle = car.ahead > 0.5 && car.push < -1.2 ? "#ff2b20" : "#a5241d";
    for (const e of [-1, 1]) pen.fillRect(170 + e * 58 - 13, 436, 26, 8);
    pen.restore();
    // Alt çubuk
    pen.fillStyle = night ? "#080b0d" : "#15191c";
    pen.fillRect(0, 548, 1024, 64);
    pen.fillStyle = "#f1f5f7";
    pen.font = `500 30px ${FONT}`;
    pen.fillText("21°", 170, 591);
    for (const [i, color] of ["#e5322d", "#35b65a", "#3b8cff", "#f0a92e", "#8a94f5"].entries()) {
      pen.fillStyle = color;
      pen.beginPath();
      pen.roundRect(470 + i * 84, 560, 40, 40, 11);
      pen.fill();
    }
    this.map.needsUpdate = true;
  }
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

/** Havalandırma: eskide krom halkalı yuvarlak, yenide ince çerçeveli köşeli; kanatlar çerçevenin içinde durur. */
function vent(shell: Shell, trim: Trim, x: number, y: number, w: number, h: number) {
  if (trim.era === "classic") {
    const r = h * 0.62;
    shell.solid(MATTE, "#030404", puck([x, y, -0.004], r, r, 0.005, 32));
    hoop(shell, CHROME, "#d5dade", r, 0.0032, [x, y, 0.002], 0, 36);
    for (let i = -2; i <= 2; i++) shell.solid(PAD, "#1a1c1e", slab([x, y + i * r * 0.34, 0.0025], [Math.sqrt(1 - (i * 0.34) ** 2) * r * 1.9, 0.0026, 0.007], 0.0012));
    shell.solid(CHROME, "#c6ccd0", puck([x, y, 0.004], 0.0045, 0.004, 0.005, 14));
    return;
  }
  shell.solid(trim.era === "modern" ? GLOSS : PAD, "#121416", slab([x, y, -0.002], [w + 0.014, h + 0.014, 0.01], 0.0048, 3));
  shell.solid(MATTE, "#030404", slab([x, y, 0.0012], [w, h, 0.0052], 0.002));
  const n = Math.max(3, Math.round(h / 0.012));
  for (let i = 0; i < n; i++) shell.solid(PAD, "#22262a", slab([0, 0, 0], [w * 0.985, 0.0022, 0.009], 0.001).rotateX(0.42).translate(x, y + ((i + 0.5) / n - 0.5) * h * 0.94, 0.004));
  shell.solid(trim.era === "modern" ? CHROME : PAD, trim.era === "modern" ? "#aeb6ba" : "#33383c", slab([x, y, 0.009], [0.006, 0.017, 0.005], 0.002));
}

/** Orta konsol: havalandırma, düğmeler, radyo ve klima; ortası sıfır, yüzü sürücüye bakar. */
function stack(trim: Trim): Shell {
  const shell = new Shell();
  const modern = trim.era === "modern";
  shell.solid(PAD, trim.face, slab([0, -0.055, -0.03], [0.29, 0.39, 0.06], 0.016, 3));
  shell.solid(modern ? GLOSS : PAD, modern ? "#0c0e10" : trim.pad, slab([0, -0.052, 0.0005], [0.262, 0.364, 0.006], 0.0028));
  for (const e of [-1, 1]) vent(shell, trim, e * 0.066, 0.096, 0.106, 0.046);
  // Düğme sırası, ortada dörtlü
  for (const [i, x] of [-0.088, -0.05, 0, 0.05, 0.088].entries()) {
    const hazard = i === 2;
    shell.solid(PAD, hazard ? "#8f1b16" : "#1d2124", slab([x, 0.047, 0.005], [hazard ? 0.042 : 0.031, 0.015, 0.008], 0.003, 3));
    if (hazard) hoopless(shell, [x, 0.0465, 0.0096]);
    else shell.solid(SIGN, "#d5dcdf", slab([x, 0.047, 0.0092], [0.009, 0.0014, 0.0008], 0.0004));
  }
  // Radyo çerçevesi ve iki ayar düğmesi
  shell.solid(GLOSS, "#0a0b0c", slab([0, 0.011, 0.004], [0.25, 0.05, 0.008], 0.003, 3));
  for (const e of [-1, 1]) {
    shell.solid(PAD, "#1a1d1f", puck([e * 0.107, 0.011, 0.007], 0.0145, 0.013, 0.013));
    hoop(shell, CHROME, "#c4cbcf", 0.0134, 0.0009, [e * 0.107, 0.011, 0.0196], 0, 28);
  }
  for (let i = 0; i < 6; i++) shell.solid(PAD, "#24282b", slab([(i - 2.5) * 0.027, -0.0265, 0.005], [0.024, 0.0085, 0.007], 0.002));
  // Klima: üç çevirmeli
  for (const [i, x] of [-0.08, 0, 0.08].entries()) {
    shell.solid(PAD, "#141719", puck([x, -0.078, 0.002], 0.0275, 0.027, 0.004, 32));
    shell.solid(PAD, "#22262a", puck([x, -0.078, 0.006], 0.02, 0.0178, 0.016, 28));
    hoop(shell, modern ? CHROME : PAD, modern ? "#b6bec2" : "#3a3f43", 0.0184, 0.001, [x, -0.078, 0.0216], 0, 30);
    const turn = [2.3, 1.2, 1.9][i];
    shell.solid(SIGN, "#f1f4f5", slab([0, 0.0118, 0], [0.0019, 0.0085, 0.001], 0.0004).rotateZ(turn - Math.PI / 2).translate(x, -0.078, 0.0224));
    for (let k = 0; k < 9; k++) {
      const a = Math.PI * (1.2 - (k / 8) * 1.4);
      const color = i === 0 ? (k < 4 ? "#4aa3ff" : "#ff5a45") : "#aab3b8";
      shell.solid(SIGN, color, slab([x + Math.cos(a) * 0.0315, -0.078 + Math.sin(a) * 0.0315, 0.0037], [0.0022, 0.0022, 0.0008], 0.0004));
    }
  }
  // Altta göz
  shell.solid(MATTE, "#050606", slab([0, -0.165, 0.002], [0.2, 0.07, 0.006], 0.0028));
  shell.solid(PAD, trim.pad, slab([0, -0.205, 0.008], [0.21, 0.014, 0.03], 0.006, 3));
  return shell;
}
/** Dörtlünün kırmızı üçgeni. */
const hoopless = (shell: Shell, [x, y, z]: Vec) => {
  const tip = (k: number, r: number): Vec => [x + Math.sin((k * Math.PI * 2) / 3) * r, y + Math.cos((k * Math.PI * 2) / 3) * r - 0.0006, z];
  shell.part(SIGN, (kit) => kit.faces("#ffe2dc", [0, 1, 2].map((k) => [tip(k, 0.0062), tip(k, 0.0044), tip(k + 1, 0.0044), tip(k + 1, 0.0062)])));
};

function interior(id: CarId, room: Room, trim: Trim): BufferGeometry {
  const { a, b, c, d, waist, top, belt, ridge, eye, dash } = room;
  const shell = new Shell();
  const bus = !shapeOf(id);
  const flat = id === "tesla";
  const both = (visit: (e: 1 | -1) => void) => { visit(1); visit(-1); }; // prettier-ignore
  const flank = (x: number) => waist - 0.004 * Math.abs(x);

  // Göğüs: cam dibinden sürücüye gelen dolgu; gösterge önünde kaşı kalkar, kenarı yuvarlanıp döner
  const cols = 57;
  const rows = Array.from({ length: cols }, (_, i): Vec[] => {
    const y = (i / (cols - 1) - 0.5) * 2 * waist;
    const near = Math.abs(y - eye[1]);
    const brow = flat || near > 0.25 ? 0 : 0.034 * (0.5 + 0.5 * Math.cos(Math.min(1, Math.max(0, (near - 0.13) / 0.12)) * Math.PI));
    const x = dash.x - brow * 1.5;
    const z = dash.z + brow;
    return [
      [a + 0.02, y, belt - 0.035], [dash.x + (a - dash.x) * 0.72, y, belt - 0.024 + (dash.z - belt) * 0.4 + brow * 0.1], [dash.x + (a - dash.x) * 0.42, y, dash.z - 0.012 + brow * 0.45], [dash.x + 0.07, y, dash.z - 0.001 + brow * 0.9],
      [x + 0.02, y, z], [x + 0.002, y, z - 0.002], [x - 0.0105, y, z - 0.0075], [x - 0.0165, y, z - 0.0165], [x - 0.0155, y, z - 0.026], [x - 0.007, y, z - 0.033], [dash.x + 0.012, y, dash.z - 0.036 + brow * 0.4],
    ];
  });
  shell.loft(PAD, trim.pad, rows);
  for (const k of [3, 4]) stitch(shell, trim.thread, rows.map((row): Vec => [row[k][0] - (k === 4 ? 0.004 : 0.034), row[k][1], row[k][2] + 0.0012]), [0, 0, 1]);
  const body = shapeOf(id)?.body;
  if (body) {
    // Göğüs ile kaputun arası: altından motor boşluğu görünmesin
    const i = Math.max(1, body.findIndex((row) => row[0] <= a));
    const k = (body[i - 1][0] - a) / (body[i - 1][0] - body[i][0]);
    const [, , side, mid, half] = body[i].map((v, n) => body[i - 1][n] + (v - body[i - 1][n]) * k);
    const [skin, shade] = shapeOf(id)!.boxy ? [PAD, "#141618"] : [PAINT, "#ffffff"];
    shell.loft(skin, shade, [-0.9, -0.5, 0, 0.5, 0.9].map((y): Vec[] => [[a - 0.05, y * half, belt - 0.12], [a - 0.018, y * half, (Math.abs(y) > 0.6 ? side : mid) - 0.004]]));
  } else if (room.hood !== null) shell.part(MATTE, (kit) => kit.box("#0c0d0e", [a - 0.02, 0, belt - 0.3], [0.03, waist * 2, 0.33]));
  const low = dash.z - (bus ? 1 : 0.45);
  shell.loft(PAD, trim.face, rows.map((row): Vec[] => {
    const [x, y] = [dash.x, row[10][1]];
    return [row[10], [x + 0.012, y, dash.z - 0.1], [x + 0.013, y, dash.z - 0.155], [x + 0.022, y, dash.z - 0.19], [x + 0.06, y, dash.z - 0.25], [x + 0.2, y, low]];
  }));
  // Göğüs boyunca süs şeridi: ince krom çizgiler arasında ahşap ya da krom
  const face = facing([dash.x + 0.012, 0, dash.z - 0.105], 0);
  const trimming = new Shell();
  if (trim.strip) {
    const [from, to] = flat ? [-waist * 0.985, waist * 0.985] : [0.15, waist * 0.985];
    const high = flat ? 0.052 : 0.046;
    const mid = (from + to) / 2;
    trimming.solid(trim.strip[0], trim.strip[1], slab([mid, 0, 0.003], [to - from, high, 0.01], 0.004, 3));
    for (const e of [-1, 1]) trimming.solid(CHROME, "#cdd3d7", slab([mid, e * (high / 2 + 0.0022), 0.003], [to - from, 0.0028, 0.011], 0.0013));
  }
  if (flat) {
    // Boydan boya ince hava yarığı
    trimming.solid(MATTE, "#050606", slab([0, 0.042, 0.002], [waist * 1.96, 0.017, 0.006], 0.0028));
    for (const e of [-1, 1]) trimming.solid(PAD, "#2a2e31", slab([0, 0.042 + e * 0.004, 0.004], [waist * 1.94, 0.0016, 0.005], 0.0007));
  } else {
    for (const x of [waist - 0.1, -waist + 0.085]) vent(trimming, trim, x, trim.strip ? 0.044 : 0.02, 0.1, 0.044);
    // Torpido: çevresinde derz, ortada mandal
    const [w, h, x, y] = [waist * 0.62, 0.105, waist * 0.64, -0.095];
    for (const [cx, cy, cw, ch] of [[x, y + h / 2, w, 0.0022], [x, y - h / 2, w, 0.0022], [x - w / 2, y, 0.0022, h], [x + w / 2, y, 0.0022, h]] as const) trimming.solid(MATTE, "#050606", slab([cx, cy, -0.014], [cw, ch, 0.03], 0.0008));
    trimming.solid(trim.era === "modern" ? PAD : CHROME, trim.era === "modern" ? "#14171a" : "#c4cbcf", slab([x, y + h * 0.28, 0.002], [0.06, 0.013, 0.008], 0.0035, 3));
  }
  shell.join(trimming, face);
  if (!flat) shell.join(stack(trim), facing([dash.x - 0.022, -0.01, dash.z - 0.17], 0.1, bus ? 0.25 : 0.1));

  // Sinyal ve silecek kolları, direksiyon mili
  const column = facing([room.wheel.at[0] + 0.075, room.wheel.at[1], room.wheel.at[2] - 0.012], room.wheel.tilt);
  const levers = new Shell();
  levers.solid(PAD, trim.pad, puck([0, 0, -0.12], 0.046, 0.04, 0.15, 24));
  for (const e of [-1, 1]) {
    levers.solid(PAD, "#15181a", new CylinderGeometry(0.0058, 0.0072, 0.125, 14).rotateZ(-e * (Math.PI / 2 - 0.2)).translate(e * 0.098, 0.022, 0.006));
    levers.solid(PAD, "#1d2023", new CylinderGeometry(0.0088, 0.0076, 0.034, 16).rotateZ(-e * (Math.PI / 2 - 0.2)).translate(e * 0.168, 0.0362, 0.006));
    levers.solid(SIGN, "#dfe5e8", slab([e * 0.17, 0.0366, 0.0148], [0.012, 0.0013, 0.0008], 0.0004));
  }
  shell.join(levers, column);

  shell.part(MATTE, (kit) => {
    kit.faces("#17191b", [[[a, -waist, bus ? 0.75 : 0.28], [a, waist, bus ? 0.75 : 0.28], [d, waist, bus ? 0.75 : 0.28], [d, -waist, bus ? 0.75 : 0.28]]]);
  });
  if (!bus) {
    // Orta kolçak, vites körüğü ve topuzu, el freni, bardaklık
    const z = belt - 0.33;
    shell.solid(PAD, trim.face, slab([dash.x - 0.36, 0, z - 0.1], [0.92, 0.2, 0.2], 0.03, 3));
    if (flat) {
      shell.solid(GLOSS, "#0e1012", slab([dash.x - 0.2, 0, z + 0.002], [0.5, 0.165, 0.008], 0.0038, 3));
      for (const x of [-0.3, -0.4]) hoop(shell, CHROME, "#aab2b7", 0.038, 0.0018, [dash.x + x, 0, z + 0.0065], 0, 36);
    } else {
      const root: Vec = [dash.x - 0.2, 0, z];
      shell.solid(trim.era === "modern" ? GLOSS : PAD, "#121416", slab([root[0], 0, z + 0.001], [0.17, 0.13, 0.008], 0.0038, 3));
      shell.loft(LEATHER, "#1a1b1d", [0, 0.25, 0.5, 0.75, 1].map((t): Vec[] => Array.from({ length: 16 }, (_, j): Vec => {
        const q = (j / 16) * Math.PI * 2;
        const out = (0.056 * (1 - t) ** 1.5 + 0.011) * (1 + (t > 0.1 && t < 0.9 ? 0.08 * Math.cos(q * 4) : 0));
        return [root[0] - t * 0.012 + Math.cos(q) * out, Math.sin(q) * out, z + 0.004 + t * 0.075];
      })), true);
      shell.solid(CHROME, "#c3cace", new CylinderGeometry(0.0052, 0.0062, 0.075, 14).rotateX(Math.PI / 2).rotateY(-0.1).translate(root[0] - 0.016, 0, z + 0.112));
      shell.solid(trim.strip?.[0] === WOOD ? WOOD : LEATHER, trim.strip?.[0] === WOOD ? trim.strip[1] : "#17191b", new SphereGeometry(0.0245, 28, 18).scale(1, 1, 1.14).translate(root[0] - 0.021, 0, z + 0.166));
      shell.solid(CHROME, "#d5dade", puck([root[0] - 0.021, 0, z + 0.1925], 0.0115, 0.0105, 0.0025, 24));
      shell.solid(LEATHER, "#1b1e20", slab([dash.x - 0.6, 0.035, z + 0.055], [0.23, 0.032, 0.032], 0.0155, 4));
      for (const y of [-0.03]) hoop(shell, PAD, "#0c0e0f", 0.037, 0.004, [dash.x - 0.39, y, z + 0.002], 0, 32);
    }
    shell.solid(trim.skin, trim.seat, slab([dash.x - 0.68, 0, z + 0.03], [0.3, 0.15, 0.07], 0.028, 4));
  }

  // Ön direkler, tavan kenarı, yan ve arka çerçeve
  const [post, shade] = trim.bare ? [PAINT, "#d9d9d9"] : [LINING, trim.roof];
  const thick = bus ? 0.05 : 0.026;
  const wide = bus ? 0.06 : trim.bare ? 0.026 : 0.03;
  both((e) => {
    beam(shell, post, shade, [a + 0.02, e * (waist - 0.01), belt - 0.05], [b, e * (top - 0.015), ridge], [0.55, -e, 0], thick, wide);
    // Cam fitili
    beam(shell, MATTE, "#0c0d0e", [a + 0.028, e * (waist - 0.028), belt - 0.05], [b + 0.012, e * (top - 0.036), ridge - 0.012], [0.55, -e, 0], 0.009, 0.006);
    beam(shell, LINING, trim.roof, [b + 0.02, e * (top - 0.01), ridge], [c - 0.02, e * (top - 0.01), ridge], [0, 1, 0], 0.024, 0.045);
    beam(shell, LINING, trim.roof, [d + 0.06, e * (waist - 0.03), belt - 0.02], [c, e * (top - 0.03), ridge], [1, 0, 0], 0.035, bus ? 0.12 : 0.1);
    for (const x of room.posts) beam(shell, bus ? LINING : PAD, bus ? trim.roof : trim.door, [x, e * (waist - 0.02), belt], [x - (bus ? 0 : 0.06), e * (top - 0.02), ridge], [1, 0, 0], 0.022, bus ? 0.05 : 0.045);
    // Kapı: üstte saç ya da dolgu ve cam fitili, altta döşeme, kolçak, kol
    const span = [a, eye[0] + 0.4, eye[0], c, d];
    shell.loft(trim.bare ? PAINT : PAD, trim.bare ? "#cfcfcf" : trim.pad, span.map((x): Vec[] => [[x, e * (flank(x) + 0.03), belt - 0.03], [x, e * (flank(x) + 0.006), belt + 0.008], [x, e * (flank(x) - 0.012), belt + 0.013], [x, e * (flank(x) - 0.03), belt + 0.009], [x, e * (flank(x) - 0.045), belt - 0.008], [x, e * (flank(x) - 0.05), belt - 0.035]]));
    beam(shell, MATTE, "#0b0c0d", [a, e * (flank(a) - 0.002), belt + 0.012], [d, e * (flank(d) - 0.002), belt + 0.012], [0, 1, 0], 0.005, 0.007);
    shell.loft(trim.skin === LEATHER ? LEATHER : PAD, trim.door, span.map((x): Vec[] => [[x, e * (flank(x) - 0.05), belt - 0.035], [x, e * (flank(x) - 0.056), belt - 0.1], [x, e * (flank(x) - 0.064), belt - 0.2], [x, e * (flank(x) - 0.05), belt - 0.34], [x, e * (flank(x) - 0.03), 0.3]]));
    if (bus) return;
    const inner = waist - 0.056;
    const at = eye[0] + 0.12;
    if (trim.strip) shell.solid(trim.strip[0], trim.strip[1], slab([at + 0.1, e * (inner - 0.002), belt - 0.075], [0.72, 0.008, 0.026], 0.0035, 3));
    shell.solid(LEATHER, trim.pad, slab([at, e * (inner - 0.03), belt - 0.185], [0.5, 0.085, 0.045], 0.02, 4));
    shell.solid(CHROME, "#c9d0d4", slab([at + 0.24, e * (inner - 0.008), belt - 0.115], [0.095, 0.012, 0.018], 0.0055, 3));
    if (trim.era === "modern") for (const x of [0.1, 0.15]) shell.solid(GLOSS, "#0e1012", slab([at + x, e * (inner - 0.032), belt - 0.161], [0.036, 0.024, 0.008], 0.003, 3));
    else {
      shell.solid(CHROME, "#c9d0d4", slab([at + 0.14, e * (inner - 0.024), belt - 0.27], [0.1, 0.008, 0.014], 0.0035, 3));
      shell.solid(PAD, "#141618", new CylinderGeometry(0.011, 0.012, 0.03, 18).translate(at + 0.1, e * (inner - 0.042), belt - 0.27));
    }
    stitch(shell, trim.thread, [[at - 0.24, e * (inner - 0.0715), belt - 0.171], [at + 0.24, e * (inner - 0.0715), belt - 0.171]], [0, -e, 0.4]);
  });
  beam(shell, LINING, trim.roof, [b, -top, ridge], [b, top, ridge], [1, 0, -0.25], 0.02, 0.05);
  beam(shell, LINING, trim.roof, [c, -top, ridge], [c, top, ridge], [1, 0, 0], 0.026, 0.06);
  const crown = bus ? 0.05 : 0.03;
  const arch = [1, 0.8, 0.6, 0.3, 0, -0.3, -0.6, -0.8, -1];
  shell.loft(flat ? GLOSS : LINING, flat ? "#1a2228" : trim.roof, [0, 0.12, 0.35, 0.65, 0.88, 1].map((t): Vec[] => arch.map((y): Vec => [b + 0.01 + (c - b - 0.02) * t, top * y, ridge + crown * (1 - y * y * 0.96) * (0.75 + 0.5 * Math.sin(t * Math.PI))])));
  // Güneşlikler tavana yapışık durur; menteşesi köşede, tavan lambası ortada
  both((e) => {
    const visor = slab([0, 0, 0], [bus ? 0.16 : 0.125, top * 0.6, 0.013], 0.0062, 4).rotateY(-0.1).translate(b - 0.085, e * Math.min(top * 0.5, eye[1]), ridge + 0.001);
    shell.solid(LINING, trim.roof, visor);
    shell.solid(PAD, "#8d8a83", new CylinderGeometry(0.0045, 0.0045, 0.05, 12).translate(b - 0.03, e * (Math.min(top * 0.5, eye[1]) + top * 0.29), ridge - 0.003));
  });
  if (!flat && !bus) {
    shell.solid(PAD, "#d9d6cd", slab([b - 0.2, 0, ridge + crown * 0.98], [0.075, 0.12, 0.018], 0.008, 3));
    shell.solid(CABIN, "#fff0d2", slab([b - 0.2, 0, ridge + crown * 0.98 - 0.0085], [0.05, 0.085, 0.004], 0.002));
  }
  // Arka tabla ya da otobüsün arka duvarı
  if (bus) shell.part(MATTE, (kit) => kit.box(trim.face, [d + 0.02, 0, 0.75], [0.06, waist * 2, belt - 0.4]));
  else shell.solid(CLOTH, trim.pad, slab([d + 0.24, 0, belt - 0.045], [0.46, waist * 1.86, 0.03], 0.012));

  // Koltuklar: yanları kabarık, ortası ayrı döşeme
  const seat = (x: number, y: number, w: number, z: number, high: number, head: boolean) => {
    const wing = Math.min(0.09, w * 0.2);
    const core = w - wing * 1.5;
    shell.solid(trim.skin, trim.seat, slab([x + 0.26, y, z + 0.08], [0.5, core, 0.14], 0.05, 3));
    shell.solid(trim.skin, trim.seat, slab([0, 0, 0], [0.13, core, high], 0.05, 3).rotateY(-0.2).translate(x, y, z + 0.1 + high / 2));
    for (const e of [-1, 1]) {
      shell.solid(trim.skin, trim.seat, slab([x + 0.26, y + e * (w - wing) * 0.5, z + 0.095], [0.5, wing, 0.17], 0.042, 3));
      shell.solid(trim.skin, trim.seat, slab([0.03, e * (w - wing) * 0.5, -0.03], [0.17, wing, high * 0.88], 0.042, 3).rotateY(-0.2).translate(x, y, z + 0.1 + high / 2));
    }
    if (!head) return;
    const up = z + 0.1 + high;
    for (const e of [-1, 1]) shell.solid(CHROME, "#b9c0c4", new CylinderGeometry(0.005, 0.005, 0.07, 10).rotateX(Math.PI / 2).translate(x - high * 0.1, y + e * 0.05, up + 0.01));
    shell.solid(trim.skin, trim.seat, slab([x - high * 0.1 - 0.005, y, up + 0.085], [0.085, w * 0.52, 0.13], 0.038, 4));
  };
  if (bus) for (const x of room.rows) both((e) => seat(x, e * waist * 0.62, waist * 0.62, 1.02, 0.62, false));
  else {
    const z = 0.36;
    const high = ridge - z - 0.42;
    seat(room.rows[0], -eye[1], 0.48, z, high, true);
    seat(room.rows[0] - 0.02, eye[1], 0.48, z, high - 0.02, false);
    for (const e of [-1, 0, 1]) seat(room.rows[1], e * waist * 0.6, waist * 0.62, z, high - 0.04, false);
  }
  // Otobüste camın üstündeki tabela kutusu, sarı tutamaklar, tavanda ışık
  if (bus) {
    if (room.hood === null) shell.part(MATTE, (kit) => kit.box(trim.face, [b + 0.02, 0, 2.52], [0.12, waist * 1.96, ridge - 2.5]));
    shell.part(MATTE, (kit) => both((e) => {
      kit.rod("#e0a01c", [eye[0] - 0.7, e * 0.5, ridge - 0.16], [c + 0.4, e * 0.5, ridge - 0.16], 0.016, 10);
      for (let i = 0; i < room.rows.length; i += 2) kit.rod("#e0a01c", [room.rows[i], e * 0.5, 1.1], [room.rows[i], e * 0.5, ridge], 0.016, 10);
    }));
    shell.part(CABIN, (kit) => kit.box("#ffe9c2", [(eye[0] - 1.4 + c) / 2, 0, ridge + 0.02], [eye[0] - 1.8 - c, 0.16, 0.02]));
  }
  return shell.done();
}

const PANEL_VERTEX = onHills(`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`);
/** Göstergeler gece kendi ışığıyla parlar; `uLive` her zaman. */
const PANEL_FRAGMENT = `
varying vec2 vUv; uniform sampler2D uMap; uniform float uNight, uLive, uDim; uniform vec3 uAmbient, uSunColor;
void main() {
  vec3 ink = texture2D(uMap, vUv).rgb * uDim;
  vec3 day = ink * (uAmbient * 0.95 + uSunColor * 0.12);
  gl_FragColor = vec4(mix(day, ink * 1.1 + ink * ink * 0.25, max(uNight, uLive)), 1.0);
}`;
/** Ayna: canlıysa arkanın görüntüsü, değilse göğün ve yolun rengi. */
const MIRROR_FRAGMENT = `
varying vec2 vUv; uniform sampler2D uMap; uniform float uLive, uNight; uniform vec3 uHorizon, uZenith, uAmbient; uniform vec2 uShape;
void main() {
  // Köşeler yuvarlak
  vec2 corner = max(abs(vUv - 0.5) * uShape - uShape * 0.5 + 0.017, 0.0);
  if (length(corner) > 0.017) discard;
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
  private tablet: Tablet | null = null;
  private skin: Upholstery;
  private wipers: Group[] = [];
  private share: Uniforms;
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
    this.share = share;
    const { at, tilt, wide } = room.dial;
    this.skin = new Upholstery(room, share, material.uniforms.uPaint, new Vector3(at[0] - 0.06, at[1], at[2]), new Vector3(...(id === "tesla" ? [0.55, 0.72, 0.9] : [0.95, 0.62, 0.36])), live, id === "tesla");
    const inside = this.skin.cloth;
    this.group.add(new Mesh(outside(body, room.hood ?? Infinity, s ? Infinity : spec.width / 2, room.a - 0.35), material));
    this.group.add(new Mesh(interior(id, room, trim), inside));

    if (id === "tesla") this.tablet = new Tablet();
    this.map = this.tablet?.map ?? dials(spec, trim);
    const { uNight, uAmbient, uSunColor, uHorizon, uZenith, uHills, uHillBox } = share;
    this.panel = new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: PANEL_FRAGMENT, uniforms: { uMap: { value: this.map }, uLive: { value: id === "tesla" ? 1 : 0 }, uDim: { value: id === "tesla" ? 0.74 : 1 }, uNight, uAmbient, uSunColor, uHills, uHillBox } });
    const lit = this.panel.clone();
    lit.uniforms = { ...this.panel.uniforms, uLive: { value: 1 } };
    /** Dokunun bir parçasını gösteren levha. */
    const plate = (w: number, h: number, u0: number, u1: number, v0: number, v1: number, m: ShaderMaterial) => {
      const g = new PlaneGeometry(w, h);
      const uv = g.getAttribute("uv");
      for (let i = 0; i < 4; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
      return new Mesh(g, m);
    };
    const cluster = placed(facing(at, tilt, id === "tesla" ? 0.16 : 0));
    const back = new Shell();
    if (this.tablet) {
      const high = (wide * 612) / 1024;
      back.solid(GLOSS, "#08090a", slab([0, 0, -0.009], [wide + 0.018, high + 0.018, 0.014], 0.0068, 4));
      cluster.add(plate(wide, high, 0, 1, 0, 1, this.panel));
    } else {
      const high = (wide * 224) / 512;
      back.solid(PAD, trim.pad, slab([0, -0.004, -0.032], [wide + 0.05, high + 0.045, 0.05], 0.02, 3)).solid(GLOSS, "#08090a", slab([0, 0, -0.008], [wide + 0.012, high + 0.01, 0.012], 0.005, 3));
      cluster.add(plate(wide, high, 0, 1, 64 / 288, 1, this.panel));
      const point = new Shell()
        .part(SIGN, (kit) => kit.faces(trim.needle, [[[-0.014, -0.0019, 0], [wide * 0.172, -0.0006, 0], [wide * 0.172, 0.0006, 0], [-0.014, 0.0019, 0]]]))
        .solid(GLOSS, "#17191b", puck([0, 0, 0], 0.0095, 0.008, 0.005, 24))
        .done();
      for (const x of [132, 380]) {
        const spot = (x / 512 - 0.5) * wide;
        hoop(back, trim.era === "classic" ? CHROME : GLOSS, trim.era === "classic" ? "#d5dade" : "#15181a", (107 / 512) * wide, trim.era === "classic" ? 0.0026 : 0.0032, [spot, 0, 0.002], 0, 48);
        const node = new Group();
        node.position.set(spot, 0, 0.004);
        node.add(new Mesh(point, inside));
        cluster.add(node);
        this.needles.push(node);
      }
    }
    cluster.add(new Mesh(back.done(), inside));
    this.group.add(cluster);
    // Radyonun ekranı orta konsolda, taksimetre camın dibinde
    if (!this.tablet) {
      const radio = placed(facing([room.dash.x - 0.022, -0.01, room.dash.z - 0.17], 0.1, s ? 0.1 : 0.25));
      const screen = plate(0.168, 0.036, 0, 0.5, 0, 56 / 288, lit);
      screen.position.set(0, 0.011, 0.0086);
      radio.add(screen);
      this.group.add(radio);
    }
    if (id === "taksi" || id === "dolmus") {
      const meter = placed(facing([room.dash.x + 0.03, -0.02, room.dash.z + 0.035], 0.15, 0.3));
      meter.add(new Mesh(new Shell().solid(PAD, "#121416", slab([0, 0, -0.024], [0.176, 0.058, 0.046], 0.01, 3)).solid(GLOSS, "#070809", slab([0, 0, -0.002], [0.162, 0.044, 0.003], 0.0014)).done(), inside), plate(0.15, 0.034, 0.5, 1, 0, 56 / 288, lit));
      this.group.add(meter);
    }

    const helm = placed(facing(room.wheel.at, room.wheel.tilt));
    this.wheel.add(new Mesh(steering(trim, room.wheel.r), inside));
    helm.add(this.wheel);
    this.group.add(helm);

    const bus = !s;
    const still = { uMap: { value: null as unknown }, uLive: { value: 0 }, uNight, uHorizon, uZenith, uAmbient, uHills, uHillBox };
    const glassy = (w: number, h: number, map: unknown = null) => new ShaderMaterial({ vertexShader: PANEL_VERTEX, fragmentShader: MIRROR_FRAGMENT, uniforms: { ...still, uMap: { value: map }, uLive: { value: 0 }, uShape: { value: new Vector2(w, h) } } });
    // Yan aynalar: yuvarlak gövde, içinde cam, kapıya bağlayan kol
    if (s) {
      const [kind, color] = s.mirrors === "chrome" ? [CHROME, "#dfe4e7"] : s.mirrors === "paint" ? [PAINT, "#ffffff"] : [PAD, "#1b1e20"];
      const m = glassy(0.15, 0.094);
      const arm = new Shell();
      for (const e of [1, -1]) {
        const out = e * (s.body[5][4] + 0.09);
        const place = facing([room.a - 0.263, out, s.belt + 0.066], -0.06, e > 0 ? -0.12 : 0.12);
        const side = placed(place);
        side.add(new Mesh(new PlaneGeometry(0.15, 0.094), m));
        this.group.add(side);
        arm.join(new Shell().solid(kind, color, slab([0, 0, -0.034], [0.178, 0.118, 0.062], 0.03, 5)).solid(MATTE, "#0a0b0c", slab([0, 0, -0.0042], [0.164, 0.106, 0.006], 0.0028)), place);
        beam(arm, kind === CHROME ? CHROME : PAD, kind === CHROME ? color : "#1b1e20", [room.a - 0.17, e * (room.waist - 0.012), s.belt - 0.005], [room.a - 0.215, out - e * 0.05, s.belt + 0.03], [1, 0, 0], 0.012, 0.024);
      }
      this.group.add(new Mesh(arm.done(), inside));
    } else if (spec.length > 9)
      for (const e of [1, -1]) {
        const side = placed(facing([spec.length / 2 + 0.02, e * 1.478, 2.32], 0, e > 0 ? -0.2 : 0.2));
        side.add(new Mesh(new PlaneGeometry(0.23, 0.58), glassy(0.23, 0.58)));
        this.group.add(side);
      }
    // Dikiz aynası
    const size: [number, number] = bus ? [0.34, 0.12] : [0.225, 0.062];
    const spot = room.mirror;
    const [dx, dy] = [spot[0] - room.eye[0], room.eye[1] - spot[1]];
    const glass = placed(facing(spot, -0.14, Math.atan2(dy, dx) * 0.55));
    this.target = live ? new WebGLRenderTarget(296, 80, { stencilBuffer: true }) : null;
    this.mirror = new Mesh(new PlaneGeometry(...size), glassy(...size, this.target?.texture ?? null));
    const shell = new Shell().solid(PAD, "#131516", slab([0, 0, -0.0125], [size[0] + 0.013, size[1] + 0.013, 0.024], 0.0115, 4)).solid(PAD, "#1b1e20", new CylinderGeometry(0.006, 0.0085, 0.085, 14).rotateX(-0.42).translate(0, 0.045, -0.038)).solid(PAD, "#1b1e20", new SphereGeometry(0.0125, 16, 12).translate(0, 0.006, -0.022));
    glass.add(new Mesh(shell.done(), inside), this.mirror);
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
      }).done(), inside));
      this.group.add(this.bead);
    }

    // Ön cam ve silecekleri. Düzlemi sürücüye göre: x sağ, y camın yukarısı, z içeri.
    const rise = new Vector3(room.b - room.a, 0, room.ridge - room.belt);
    const tall = rise.length();
    rise.normalize();
    const right = new Vector3(0, -1, 0);
    const pane = new Matrix4().makeBasis(right, rise, new Vector3().crossVectors(right, rise)).setPosition(room.a, 0, room.belt);
    const glassAt = placed(pane);
    const sheet = new BufferGeometry();
    const [w0, w1] = [room.waist, room.top];
    sheet.setAttribute("position", new BufferAttribute(new Float32Array([-w0, 0, 0, w0, 0, 0, w1, tall, 0, -w0, 0, 0, w1, tall, 0, -w1, tall, 0]), 3));
    sheet.setAttribute("uv", new BufferAttribute(new Float32Array([-w0, 0, w0, 0, w1, tall, -w0, 0, w1, tall, -w1, tall]), 2));
    const screen = new Mesh(sheet, this.skin.glass);
    screen.renderOrder = 22;
    glassAt.add(screen);
    const { uPivots, uArm, uTall } = this.skin.glass.uniforms;
    const long = Math.min(tall * 0.94, w0 * 0.78);
    const pivots = [-w0 * 0.72, w0 * 0.04];
    uTall.value = tall;
    uPivots.value.set(pivots[0], -0.05, pivots[1], -0.05);
    uArm.value.x = long;
    const blade = new Shell().solid(PAD, "#0d0e0f", slab([long * 0.62, 0.004, -0.012], [long * 0.74, 0.006, 0.01], 0.0025)).solid(PAD, "#141617", slab([long * 0.31, 0, -0.018], [long * 0.62, 0.011, 0.006], 0.0025)).solid(PAD, "#141617", puck([0, 0, -0.024], 0.013, 0.011, 0.014, 16)).done();
    for (const x of pivots) {
      const arm = new Group();
      arm.position.set(x, -0.05, 0);
      arm.add(new Mesh(blade, inside));
      glassAt.add(arm);
      this.wipers.push(arm);
    }
    this.group.add(glassAt);
    // Arazi yüksekliği çizerken eklenir; ekrana girip girmediği buradan bilinmez.
    this.group.traverse((o) => {
      o.frustumCulled = false;
      const { material: m } = o as Mesh;
      if (!m || m === material || o === screen) return;
      // Yağmur ekranın üstüne çizilir (sıra 20); içerisi ondan sonra gelir ki koltuğa yağmasın.
      (m as ShaderMaterial).transparent = true;
      o.renderOrder = 21;
    });
  }

  /** İbreler, direksiyon, sallanan boncuk ve sürücünün başı. `calm`: hareket azaltılmış. */
  update(dt: number, car: Motion, calm: boolean, chart: (paper: CanvasRenderingContext2D, size: number) => void) {
    const { room, lunge, hang, head, spec } = this;
    const sweep = (share: number) => DASH.from - Math.min(1.03, Math.max(0, share)) * DASH.sweep;
    const flick = 1 - Math.exp(-dt * 16);
    const { engine } = spec;
    const revs = engine.curve === "electric" ? Math.abs(car.load) : car.rpm / 1000 / Math.ceil(engine.red / 1000 + 0.4);
    if (this.tablet) this.tablet.draw(dt, car, (this.share.uNight.value as number) > 0.5, chart);
    else for (const [i, share] of [(Math.abs(car.ahead) * 3.6) / this.top, revs].entries()) this.needles[i].rotation.z += (sweep(share) - this.needles[i].rotation.z) * flick;
    this.wheel.rotation.z = car.steer * room.wheel.ratio;
    this.group.updateWorldMatrix(true, false);
    this.skin.follow(this.group.matrixWorld);
    // Yağmurda silecekler; damlaları silen gölgelendirici aynı saate bakar
    const [, sweepTo, period] = (this.skin.glass.uniforms.uArm.value as Vector3).toArray();
    const rain = (this.share.uWet.value as number) > 0.15;
    for (const arm of this.wipers) arm.rotation.z = rain ? (0.5 - 0.5 * Math.cos((((this.share.uTime.value as number) % period) / period) * Math.PI * 2)) * sweepTo : 0;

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
    this.skin.dispose();
    this.map.dispose();
    this.target?.dispose();
  }
}
const PROBE = new Vector3();
const AHEAD = new Vector3();
