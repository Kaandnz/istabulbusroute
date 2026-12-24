/** Sürülen ve trafikteki arabaların modelleri. x ileri, y sol, z yukarı; birim metre. */
import { BufferAttribute, BufferGeometry, Color, Matrix4 } from "three";
import { Kit } from "../alive/kit";
import { buildModels } from "../alive/vehicles3d";

/** `shaders.ts`teki `aKind` ile aynı sıra. */
const MATTE = 0, PAINT = 1, GLASS = 2, HEAD = 3, TAIL = 4, CABIN = 5, SIGN = 6; // prettier-ignore

type Vec = [number, number, number];

export type CarId = "taksi" | "klasik" | "minibus" | "otobus";
export interface CarSpec {
  id: CarId;
  name: string;
  /** Boy, en, yükseklik ve dingil aralığı, metre. */
  length: number;
  width: number;
  height: number;
  base: number;
  /** En yüksek hız m/s, kalkış ivmesi, yol tutuşu, gövdenin yatma payı. */
  top: number;
  pull: number;
  grip: number;
  sway: number;
  wheel: number;
  /** Motorun rölanti ve en yüksek devirdeki sesi, Hz. */
  tone: [number, number];
  paint: string;
}

export const CARS: CarSpec[] = [
  { id: "taksi", name: "Taksi", length: 4.5, width: 1.82, height: 1.5, base: 2.66, top: 50, pull: 7.4, grip: 9.4, sway: 1, wheel: 0.33, tone: [46, 190], paint: "#ffc20e" },
  { id: "klasik", name: "Klasik", length: 4.25, width: 1.66, height: 1.44, base: 2.42, top: 41, pull: 5.8, grip: 7, sway: 1.5, wheel: 0.31, tone: [38, 160], paint: "#a8352c" },
  { id: "minibus", name: "Minibüs", length: 6.1, width: 2.16, height: 2.7, base: 3.7, top: 35, pull: 4.8, grip: 8, sway: 1.9, wheel: 0.42, tone: [34, 120], paint: "#2f7fd0" },
  { id: "otobus", name: "Otobüs", length: 11.4, width: 2.62, height: 3.35, base: 6.2, top: 28, pull: 3.5, grip: 8.6, sway: 1.5, wheel: 0.5, tone: [27, 82], paint: "#d3222f" },
];

class Shell {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private kind: number[] = [];
  private paint = new Color();

  /** Kit'le kurulan köşeli parçalar. */
  part(kind: number, build: (kit: Kit) => void): this {
    const kit = new Kit();
    build(kit);
    return this.take(kit.done(), () => kind);
  }

  take(g: BufferGeometry, kindOf: (color: [number, number, number]) => number, place?: Matrix4): this {
    if (place) g.applyMatrix4(place);
    const [p, n, c] = ["position", "normal", "color"].map((name) => g.getAttribute(name).array);
    for (let i = 0; i < p.length; i += 3) {
      this.position.push(p[i], p[i + 1], p[i + 2]);
      this.normal.push(n[i], n[i + 1], n[i + 2]);
      // Kit renkleri doğrusal saklar; buradaki gölgelendirici sRGB ile hesaplar.
      this.paint.setRGB(c[i], c[i + 1], c[i + 2]).convertLinearToSRGB();
      this.color.push(this.paint.r, this.paint.g, this.paint.b);
      this.kind.push(kindOf([this.paint.r, this.paint.g, this.paint.b]));
    }
    return this;
  }

  /** Kesitler arasına gerilen yumuşak yüzey. Her kesit aynı sayıda nokta taşır; soldan sağa, üstten. */
  loft(kind: number, color: string, rows: Vec[][], closed = false): this {
    const g = new BufferGeometry();
    const wide = rows[0].length;
    g.setAttribute("position", new BufferAttribute(new Float32Array(rows.flat(2)), 3));
    const index: number[] = [];
    for (let i = 1; i < rows.length; i++)
      for (let j = 0; j < (closed ? wide : wide - 1); j++) {
        const [a, b] = [(i - 1) * wide + j, (i - 1) * wide + ((j + 1) % wide)];
        index.push(a, a + wide, b, b, a + wide, b + wide);
      }
    g.setIndex(index);
    g.computeVertexNormals();
    const flat = g.toNonIndexed();
    const [p, n] = [flat.getAttribute("position").array, flat.getAttribute("normal").array];
    this.paint.set(color).convertLinearToSRGB();
    for (let i = 0; i < p.length; i += 3) {
      this.position.push(p[i], p[i + 1], p[i + 2]);
      this.normal.push(n[i], n[i + 1], n[i + 2]);
      this.color.push(this.paint.r, this.paint.g, this.paint.b);
      this.kind.push(kind);
    }
    return this;
  }

  done(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, list] of [["position", this.position], ["normal", this.normal], ["color", this.color]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
    g.setAttribute("aKind", new BufferAttribute(new Float32Array(this.kind), 1));
    g.computeBoundingSphere();
    return g;
  }
}

interface Shape {
  /** Gövdenin yandan görünüşü: x, alt kenar, omuz çizgisi, orta kaput yüksekliği, yarı en. */
  body: [x: number, low: number, belt: number, crown: number, half: number][];
  /** Kabin: ön cam dibi, tavan başı, tavan sonu, arka cam dibi (x). */
  cabin: [number, number, number, number];
  belt: number;
  roof: number;
  waist: number;
  top: number;
  wheel: number;
  axles: [number, number];
  dark: string;
}

const MODERN: Shape = {
  body: [
    [2.24, 0.34, 0.56, 0.58, 0.62], [2.17, 0.26, 0.68, 0.72, 0.76], [1.98, 0.2, 0.74, 0.8, 0.86], [1.4, 0.18, 0.84, 0.92, 0.905], [0.92, 0.18, 0.9, 0.99, 0.91],
    [0, 0.18, 0.92, 0.96, 0.91], [-1.0, 0.18, 0.94, 0.98, 0.91], [-1.5, 0.19, 0.95, 1.01, 0.9], [-1.98, 0.22, 0.93, 0.98, 0.85], [-2.18, 0.3, 0.84, 0.88, 0.77], [-2.24, 0.4, 0.7, 0.72, 0.68],
  ],
  cabin: [1.02, 0.2, -0.92, -1.66], belt: 0.92, roof: 1.45, waist: 0.84, top: 0.62, wheel: 0.33, axles: [1.37, -1.29], dark: "#20262b",
}; // prettier-ignore
/** Köşeli, uzun kaputlu eski usul sedan. */
const CLASSIC: Shape = {
  body: [
    [2.12, 0.36, 0.7, 0.72, 0.72], [2.08, 0.28, 0.79, 0.81, 0.79], [1.95, 0.24, 0.82, 0.85, 0.81], [1.2, 0.22, 0.86, 0.9, 0.825], [0.78, 0.22, 0.88, 0.92, 0.83],
    [0, 0.22, 0.88, 0.9, 0.83], [-1.05, 0.22, 0.88, 0.9, 0.83], [-1.4, 0.22, 0.88, 0.92, 0.825], [-1.96, 0.25, 0.86, 0.89, 0.81], [-2.09, 0.3, 0.83, 0.85, 0.79], [-2.12, 0.38, 0.74, 0.76, 0.74],
  ],
  cabin: [0.76, 0.3, -0.86, -1.36], belt: 0.88, roof: 1.42, waist: 0.76, top: 0.62, wheel: 0.31, axles: [1.25, -1.17], dark: "#23211f",
}; // prettier-ignore

/** `fine` yalnız sürülen arabada: tekerlekleri ayrı döner, aynası ve kapı kolu vardır. */
function sedan(s: Shape, fine: boolean, taxi: boolean): BufferGeometry {
  const shell = new Shell();
  const rows = fine ? s.body : s.body.filter((_, i) => i % 2 === 0);
  // Yan yüz ile kaput ayrı gerilir ki omuz çizgisi keskin kalsın.
  for (const e of [1, -1])
    shell.loft(PAINT, "#ffffff", rows.map(([x, low, belt, , w]): Vec[] => {
      const side: Vec[] = [[x, w * 0.86, low], [x, w * 0.985, low + 0.13], [x, w, (low + belt) / 2], [x, w * 0.975, belt - 0.07], [x, w * 0.9, belt]];
      return (e > 0 ? side : [...side].reverse()).map(([a, b, c]): Vec => [a, b * e, c]);
    }));
  shell.loft(PAINT, "#ffffff", rows.map(([x, , belt, crown, w]): Vec[] => [[x, w * 0.9, belt], [x, w * 0.45, crown - 0.01], [x, 0, crown], [x, -w * 0.45, crown - 0.01], [x, -w * 0.9, belt]]));
  const [nose, tail] = [s.body[0], s.body[s.body.length - 1]];
  const [front, back] = [nose[0], tail[0]];
  shell.part(PAINT, (kit) => {
    // Burun ve kuyruk kapanır.
    for (const [[x, low, belt, crown, w], e] of [[nose, 1], [tail, -1]] as const) {
      const ring: Vec[] = [[x, w * 0.86, low], [x, w * 0.985, low + 0.13], [x, w, (low + belt) / 2], [x, w * 0.975, belt - 0.07], [x, w * 0.9, belt], [x, 0, crown], [x, -w * 0.9, belt], [x, -w * 0.975, belt - 0.07], [x, -w, (low + belt) / 2], [x, -w * 0.985, low + 0.13], [x, -w * 0.86, low]];
      kit.faces("#ffffff", [e > 0 ? [...ring].reverse() : ring]);
    }
  });

  // Kabin: boyalı kabuk; camlar her yüzde çerçeveden biraz içeride
  const [a, b, c, d] = s.cabin;
  const { waist, top, belt, roof } = s;
  const ridge = roof - 0.045;
  shell.loft(PAINT, "#ffffff", [[b + 0.03, -0.01], [b - 0.14, 0.028], [(b + c) / 2, 0.05], [c + 0.16, 0.032], [c - 0.03, -0.01]].map(([x, z]): Vec[] => [[x, top, ridge], [x, top * 0.8, roof + z], [x, 0, roof + 0.018 + z], [x, -top * 0.8, roof + z], [x, -top, ridge]]));
  const faces: Vec[][] = [
    [[a, -waist, belt - 0.02], [a, waist, belt - 0.02], [b, top, ridge], [b, -top, ridge]],
    [[d, waist, belt - 0.02], [d, -waist, belt - 0.02], [c, -top, ridge], [c, top, ridge]],
    [[a, waist, belt - 0.02], [d, waist, belt - 0.02], [c, top, ridge], [b, top, ridge]],
    [[d, -waist, belt - 0.02], [a, -waist, belt - 0.02], [b, -top, ridge], [c, -top, ridge]],
  ];
  shell.part(PAINT, (kit) => {
    kit.faces("#ffffff", faces);
    // Tavanın ön ve arka kenarı ile cam arasında boşluk kalmaz.
    kit.faces("#ffffff", [[[b, -top, ridge], [b, top, ridge], [b + 0.03, top * 0.8, roof - 0.01], [b + 0.03, -top * 0.8, roof - 0.01]], [[c, top, ridge], [c, -top, ridge], [c - 0.03, -top * 0.8, roof - 0.01], [c - 0.03, top * 0.8, roof - 0.01]]]);
  });
  /** Yüzün üstünde, kenarlardan içeride duran cam; u boyunca, v yukarı. */
  const pane = (kit: Kit, [p, q, r, o]: Vec[], u0: number, u1: number, v0: number, v1: number) => {
    const mix = (m: Vec, n: Vec, k: number): Vec => [m[0] + (n[0] - m[0]) * k, m[1] + (n[1] - m[1]) * k, m[2] + (n[2] - m[2]) * k];
    const at = (u: number, v: number) => mix(mix(p, q, u), mix(o, r, u), v);
    const [e, f] = [at(1, 0).map((v, i) => v - at(0, 0)[i]), at(0, 1).map((v, i) => v - at(0, 0)[i])];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n) / 0.008;
    kit.faces("#ffffff", [[at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)].map((v): Vec => [v[0] + n[0] / l, v[1] + n[1] / l, v[2] + n[2] / l])]);
  };
  shell.part(GLASS, (kit) => {
    pane(kit, faces[0], 0.045, 0.955, 0.06, 0.95);
    pane(kit, faces[1], 0.055, 0.945, 0.1, 0.93);
    // Yan camlar orta direkle ikiye ayrılır.
    pane(kit, faces[2], 0.07, 0.475, 0.08, 0.9);
    pane(kit, faces[2], 0.505, 0.9, 0.08, 0.9);
    pane(kit, faces[3], 0.1, 0.495, 0.08, 0.9);
    pane(kit, faces[3], 0.525, 0.93, 0.08, 0.9);
  });
  shell.part(MATTE, (kit) => {
    const mid = (a + d) / 2 + 0.02;
    for (const e of [-1, 1]) {
      kit.box(s.dark, [(s.axles[0] + s.axles[1]) / 2, e * (s.body[5][4] * 0.94), 0.16], [2.1, 0.09, 0.11]);
      // Çamurluk boşluğu
      for (const x of s.axles) {
        // Gövde uçlara doğru daralır; boşluk o dingildeki yan yüze oturur.
        const near = s.body.reduce((best, row) => (Math.abs(row[0] - x) < Math.abs(best[0] - x) ? row : best));
        kit.faces("#0d1012", [Array.from({ length: 20 }, (_, i): Vec => {
        const t = (i / 20) * Math.PI * 2 * -e;
        return [x + Math.cos(t) * (s.wheel + 0.05), e * (near[4] + 0.003), s.wheel + 0.01 + Math.sin(t) * (s.wheel + 0.05)];
        })]);
      }
    }
    kit.box(s.dark, [0, 0, 0.17], [front - back - 0.5, s.body[5][4] * 1.7, 0.12]);
    // Tampon altı, ızgara, plaka
    kit.box(s.dark, [front - 0.05, 0, nose[1] - 0.06], [0.17, nose[4] * 1.66, 0.13], [0.9, 0.96]);
    kit.box(s.dark, [back + 0.05, 0, tail[1] - 0.12], [0.17, tail[4] * 1.7, 0.15], [0.9, 0.96]);
    kit.box(s.dark, [front + 0.004, 0, (nose[1] + nose[2]) / 2 - 0.02], [0.03, nose[4] * 0.86, 0.1]);
    for (const [x, e] of [[front + 0.022, 1], [back - 0.022, -1]] as const) {
      kit.box("#f7f8f8", [x, 0, e > 0 ? nose[1] + 0.02 : (tail[1] + tail[2]) / 2 - 0.07], [0.03, 0.5, 0.115]);
      kit.box("#1a4fb0", [x + 0.004 * e, -0.225 * e, e > 0 ? nose[1] + 0.02 : (tail[1] + tail[2]) / 2 - 0.07], [0.03, 0.05, 0.115]);
    }
    if (fine) {
      for (const e of [-1, 1]) {
        kit.box("#c9ced1", [0.02, e * (s.body[5][4] + 0.005), belt - 0.2], [0.2, 0.035, 0.035]);
        kit.box("#c9ced1", [-0.95, e * (s.body[5][4] + 0.005), belt - 0.2], [0.2, 0.035, 0.035]);
        for (const x of [a - 0.16, mid, d + 0.5]) kit.box("#0b0d0e", [x, e * (s.body[5][4] - 0.006), 0.32], [0.01, 0.014, belt - 0.42]);
      }
      // İçeride koltuk ve direksiyon
      for (const e of [-1, 1]) kit.box("#33383c", [-0.12, e * 0.36, 0.55], [0.16, 0.46, 0.68], 0.9);
      kit.box("#33383c", [-0.98, 0, 0.6], [0.16, 1.2, 0.5], 0.92);
    }
    if (taxi) for (let i = 0; i < 12; i++) for (const e of [-1, 1]) for (const row of [0, 1]) kit.box((i + row) % 2 ? "#15181a" : "#f4f4f0", [0.92 - i * 0.15, e * (s.body[5][4] - 0.013), 0.58 + row * 0.065], [0.15, 0.034, 0.065]);
  });
  shell.part(PAINT, (kit) => {
    for (const e of [-1, 1]) kit.box("#ffffff", [a - 0.18, e * (s.body[5][4] + 0.11), belt + 0.01], [0.13, 0.2, 0.13], 0.85);
  });
  shell.part(HEAD, (kit) => {
    for (const e of [-1, 1]) kit.at(front - 0.045, e * nose[4] * 0.8, nose[2] - 0.11, e * 16, () => kit.box("#e9eef0", [0, 0, 0], [0.13, 0.27, 0.085], [0.86, 0.94]));
  });
  shell.part(TAIL, (kit) => {
    for (const e of [-1, 1]) kit.at(back + 0.04, e * tail[4] * 0.8, tail[2] - 0.15, e * -14, () => kit.box("#a81c1c", [0, 0, 0], [0.12, 0.29, 0.12], [0.88, 0.95]));
  });
  if (taxi) {
    shell.part(SIGN, (kit) => kit.box("#fff6d2", [-0.3, 0, roof + 0.055], [0.17, 0.62, 0.17], [0.7, 0.92]));
    shell.part(MATTE, (kit) => {
      // Levhadaki "TAKSİ" yerine geçen koyu şerit
      for (const e of [-1, 1]) for (let i = -2; i <= 2; i++) kit.box("#17191b", [-0.3 + e * 0.082, i * 0.1, roof + 0.1], [0.012, 0.06, 0.075]);
    });
  }
  if (!fine) for (const x of s.axles) for (const e of [-1, 1]) shell.take(wheel(s.wheel, 0.2, 8), () => MATTE, new Matrix4().makeTranslation(x, e * (s.body[5][4] - 0.1), s.wheel));
  return shell.done();
}

/** Tekerlek kendi ekseninde (y) döner; jantı iki yana da bakar. */
function wheel(r: number, wide: number, sides = 20): BufferGeometry {
  const kit = new Kit();
  kit.rod("#17191b", [0, -wide / 2, 0], [0, wide / 2, 0], r, sides);
  for (const e of [-1, 1]) {
    kit.rod("#17191b", [0, e * (wide / 2 - 0.01), 0], [0, e * (wide / 2 + 0.002), 0], r * 0.98, sides);
    const face = Array.from({ length: sides }, (_, i): Vec => {
      const t = (i / sides) * Math.PI * 2 * -e;
      return [Math.cos(t) * r * 0.98, e * (wide / 2), Math.sin(t) * r * 0.98];
    });
    kit.faces("#17191b", [face]);
    kit.faces("#aeb6ba", [face.map(([x, , z]): Vec => [x * 0.66, e * (wide / 2 + 0.006), z * 0.66])]);
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * Math.PI * 2;
      kit.rod("#4b5357", [Math.cos(t) * r * 0.2, e * (wide / 2 + 0.012), Math.sin(t) * r * 0.2], [Math.cos(t) * r * 0.58, e * (wide / 2 + 0.012), Math.sin(t) * r * 0.58], r * 0.07, 4);
    }
  }
  return kit.done();
}

/** Haritadaki otobüs ve minibüs, gerçek ölçüsüne getirilmiş. */
function coach(id: "minibus" | "otobus"): BufferGeometry {
  const spec = CARS.find((c) => c.id === id)!;
  const model = buildModels()[id === "otobus" ? "bus" : "mini"];
  const place = new Matrix4().makeScale(spec.length / model.length, id === "otobus" ? 0.77 : 0.72, id === "otobus" ? 0.83 : 0.84);
  const close = (c: number[], r: number, g: number, b: number) => Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) < 0.06;
  return new Shell()
    .take(model.body, () => PAINT, place)
    .take(model.trim, (c) => (close(c, 0.239, 0.333, 0.388) ? GLASS : MATTE), place)
    .take(model.lamps, (c) => (close(c, 1, 0.914, 0.69) ? HEAD : close(c, 1, 0.29, 0.239) ? TAIL : CABIN), place)
    .done();
}

const rolling = (g: BufferGeometry) => new Shell().take(g, () => MATTE).done();

/** Sürülen arabanın gövdesi ve tekerleği; otobüsün tekerlekleri gövdesindedir. */
export function playerCar(id: CarId): { body: BufferGeometry; wheel: BufferGeometry | null; axles: [number, number]; track: number } {
  const spec = CARS.find((c) => c.id === id)!;
  if (id === "minibus" || id === "otobus") return { body: coach(id), wheel: null, axles: [spec.base / 2, -spec.base / 2], track: spec.width / 2 - 0.15 };
  const shape = id === "taksi" ? MODERN : CLASSIC;
  return { body: sedan(shape, true, id === "taksi"), wheel: rolling(wheel(shape.wheel, 0.21)), axles: shape.axles, track: shape.body[5][4] - 0.095 };
}

export type Squad = "taksi" | "araba" | "eski" | "minibus" | "otobus";
/** Trafikteki ve kaldırıma çıkmış arabalar: uzaktan görülür, daha az üçgen. */
export function trafficCar(kind: Squad): { body: BufferGeometry; length: number; width: number } {
  if (kind === "minibus" || kind === "otobus") {
    const spec = CARS.find((c) => c.id === kind)!;
    return { body: coach(kind), length: spec.length, width: spec.width };
  }
  return { body: sedan(kind === "eski" ? CLASSIC : MODERN, false, kind === "taksi"), length: 4.4, width: 1.8 };
}
/** İstanbul sokaklarının renkleri: çoğu beyaz, gri, siyah. */
export const PAINTS = ["#f4f5f5", "#f4f5f5", "#e7e9ea", "#c5c9cc", "#9aa0a4", "#6b7176", "#2b2f33", "#1d2023", "#1d2023", "#8d1f22", "#b3342b", "#23406b", "#3d6ea5", "#cfc4ad", "#5f6b4f"];
