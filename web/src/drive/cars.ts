/** Sürülen ve trafikteki arabaların modelleri. x ileri, y sol, z yukarı; birim metre. */
import { BufferAttribute, BufferGeometry, Color, Matrix4 } from "three";
import { Kit } from "../alive/kit";
import { buildModels } from "../alive/vehicles3d";
import { type CarId, carOf } from "./garage";

/** `shaders.ts`teki `aKind` ile aynı sıra. */
export const MATTE = 0, PAINT = 1, GLASS = 2, HEAD = 3, TAIL = 4, CABIN = 5, SIGN = 6, CHROME = 7; // prettier-ignore

type Vec = [number, number, number];

/** Gövdenin `x`teki kesiti, iki satır arasında. */
function across(body: Shape["body"], x: number): Shape["body"][number] {
  let i = 1;
  while (i < body.length - 1 && body[i][0] > x) i++;
  const [p, q] = [body[i - 1], body[i]];
  const k = (p[0] - x) / (p[0] - q[0]);
  return p.map((v, n) => v + (q[n] - v) * k) as Shape["body"][number];
}

export class Shell {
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

  /** Kendi yumuşak normalleriyle hazır bir şekil: yuvarlak köşeli kutu, silindir, küre. */
  solid(kind: number, color: string, shape: BufferGeometry): this {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const [p, n] = [g.getAttribute("position").array, g.getAttribute("normal").array];
    this.paint.set(color).convertLinearToSRGB();
    for (let i = 0; i < p.length; i += 3) {
      this.position.push(p[i], p[i + 1], p[i + 2]);
      this.normal.push(n[i], n[i + 1], n[i + 2]);
      this.color.push(this.paint.r, this.paint.g, this.paint.b);
      this.kind.push(kind);
    }
    return this;
  }
  /** Başka bir kabuğu, kendi düzleminden buraya taşıyarak katar. */
  join(other: Shell, place: Matrix4): this {
    const g = other.done().applyMatrix4(place);
    const [p, n, c, k] = ["position", "normal", "color", "aKind"].map((name) => g.getAttribute(name).array);
    for (const [from, to] of [[p, this.position], [n, this.normal], [c, this.color], [k, this.kind]] as const) for (let i = 0; i < from.length; i++) to.push(from[i]);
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

  /** Gövdeyi enine saran boya şeridi. */
  band(color: string, s: Shape, from: number, to: number, out: number): this {
    const at = (x: number): Vec[] => {
      const [, low, belt, crown, w] = across(s.body, x);
      const right: Vec[] = [[x, w * 0.985 + out, low + 0.13], [x, w + out, (low + belt) / 2], [x, w * 0.975 + out, belt - 0.07], [x, w * 0.9 + out * 0.6, belt + out * 0.6], [x, w * 0.5, crown - 0.008 + out]];
      return [...right, [x, 0, crown + out], ...right.map(([a, y, z]): Vec => [a, -y, z]).reverse()];
    };
    return this.loft(MATTE, color, [at(from), at(to)]);
  }
  /** Kaputun ortasında gövdeye oturan boya; `wide` yarı en. */
  panel(color: string, s: Shape, from: number, to: number, wide: number, out: number): this {
    const rows = Array.from({ length: 7 }, (_, i) => from + ((to - from) * i) / 6);
    return this.loft(MATTE, color, rows.map((x): Vec[] => {
      const [, , belt, crown, w] = across(s.body, x);
      const z = (y: number) => (y < w * 0.5 ? crown - (0.008 * y) / (w * 0.5) : crown - 0.008 + ((belt - crown + 0.008) * (y - w * 0.5)) / (w * 0.4)) + out;
      return [wide, wide / 2, 0, -wide / 2, -wide].map((y): Vec => [x, y, z(Math.abs(y))]);
    }));
  }

  done(): BufferGeometry {
    const g = new BufferGeometry();
    for (const [name, list] of [["position", this.position], ["normal", this.normal], ["color", this.color]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(list), 3));
    g.setAttribute("aKind", new BufferAttribute(new Float32Array(this.kind), 1));
    g.computeBoundingSphere();
    return g;
  }
}

type Rim = "five" | "steel" | "mesh" | "turbine" | "blade";
interface Shape {
  /** Gövdenin yandan görünüşü, önden arkaya: x, alt kenar, omuz çizgisi, orta kaput yüksekliği, yarı en. */
  body: [x: number, low: number, belt: number, crown: number, half: number][];
  /** Köşeli gövdede yan yüz dik iner, omuz keskindir. */
  boxy: boolean;
  /** Kabin: ön cam dibi, tavan başı, tavan sonu, arka cam dibi (x). */
  cabin: [number, number, number, number];
  belt: number;
  roof: number;
  waist: number;
  top: number;
  /** Camların yüzdeki payı: ön, arka [u0, u1, v0, v1]; yan camlar [baş, son]. */
  screen: [number, number, number, number];
  rear: [number, number, number, number];
  sides: [number, number][];
  /** Tavan camdan mı. */
  glassRoof?: boolean;
  wheel: number;
  wide: number;
  axles: [number, number];
  rim: Rim;
  dark: string;
  /** Kapı çizgileri ve kolları (x). */
  doors: number[];
  handles: number[];
  /** Tamponlar: krom, plastik ya da gövde renginde. */
  bumper: "chrome" | "dark" | "paint";
  mirrors: "chrome" | "paint" | "dark";
  /** Burun, kuyruk ve arabaya özel parçalar. */
  dress: (shell: Shell, s: Shape, fine: boolean) => void;
  /** Gece çıkan farlar: kapalıyken gövdenin içinde bekler. */
  pop?: { from: Vec; build: (shell: Shell) => void };
}

const both = (visit: (side: 1 | -1) => void) => {
  visit(1);
  visit(-1);
};

/** Bugünün orta sınıf sedanı; taksi de bu gövde. */
const MODERN: Shape = {
  body: [
    [2.24, 0.34, 0.56, 0.58, 0.62], [2.17, 0.26, 0.68, 0.72, 0.76], [1.98, 0.2, 0.74, 0.8, 0.86], [1.4, 0.18, 0.84, 0.92, 0.905], [0.92, 0.18, 0.9, 0.99, 0.91],
    [0, 0.18, 0.92, 0.96, 0.91], [-1.0, 0.18, 0.94, 0.98, 0.91], [-1.5, 0.19, 0.95, 1.01, 0.9], [-1.98, 0.22, 0.93, 0.98, 0.85], [-2.18, 0.3, 0.84, 0.88, 0.77], [-2.24, 0.4, 0.7, 0.72, 0.68],
  ],
  boxy: false, cabin: [1.02, 0.2, -0.92, -1.66], belt: 0.92, roof: 1.45, waist: 0.84, top: 0.62,
  screen: [0.045, 0.955, 0.06, 0.95], rear: [0.055, 0.945, 0.1, 0.93], sides: [[0.07, 0.475], [0.505, 0.9]],
  wheel: 0.33, wide: 0.21, axles: [1.37, -1.29], rim: "five", dark: "#20262b", doors: [0.86, -0.3, -1.16], handles: [0.02, -0.95], bumper: "dark", mirrors: "paint",
  dress: (shell, s) => {
    const [nose, tail] = [s.body[0], s.body[s.body.length - 1]];
    shell.part(MATTE, (kit) => kit.box(s.dark, [nose[0] + 0.004, 0, (nose[1] + nose[2]) / 2 - 0.02], [0.03, nose[4] * 0.86, 0.1]));
    shell.part(HEAD, (kit) => both((e) => kit.at(nose[0] - 0.045, e * nose[4] * 0.8, nose[2] - 0.11, e * 16, () => kit.box("#e9eef0", [0, 0, 0], [0.13, 0.27, 0.085], [0.86, 0.94]))));
    shell.part(TAIL, (kit) => both((e) => kit.at(tail[0] + 0.04, e * tail[4] * 0.8, tail[2] - 0.15, e * -14, () => kit.box("#a81c1c", [0, 0, 0], [0.12, 0.29, 0.12], [0.88, 0.95]))));
  },
}; // prettier-ignore

/** '69 Charger: kola şişesi yanlar, boydan boya ızgara, arkaya akan tavan ve iki geniş stop. */
const CHARGER: Shape = {
  body: [
    [2.64, 0.38, 0.72, 0.73, 0.82], [2.6, 0.29, 0.79, 0.8, 0.89], [2.3, 0.21, 0.82, 0.86, 0.93], [1.62, 0.19, 0.86, 0.91, 0.955], [0.95, 0.19, 0.86, 0.93, 0.94],
    [0, 0.19, 0.86, 0.9, 0.915], [-0.75, 0.19, 0.89, 0.93, 0.935], [-1.35, 0.2, 0.96, 0.99, 0.975], [-1.95, 0.22, 0.95, 0.98, 0.955], [-2.5, 0.29, 0.92, 0.94, 0.9], [-2.64, 0.37, 0.87, 0.88, 0.87],
  ],
  boxy: false, cabin: [0.74, 0.05, -0.9, -2.12], belt: 0.87, roof: 1.33, waist: 0.8, top: 0.61,
  // Arka cam, iki yanda kuyruğa uzanan geniş direklerin arasında içeride kalır.
  screen: [0.05, 0.95, 0.07, 0.94], rear: [0.17, 0.83, 0.36, 0.93], sides: [[0.06, 0.34], [0.352, 0.56]],
  wheel: 0.355, wide: 0.27, axles: [1.62, -1.35], rim: "five", dark: "#121416", doors: [0.72, -0.78], handles: [-0.6], bumper: "chrome", mirrors: "chrome",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => {
      kit.box("#07080a", [front + 0.01, 0, 0.43], [0.05, 1.62, 0.27]);
      kit.box("#07080a", [back - 0.01, 0, 0.56], [0.05, 1.68, 0.25]);
      // Kapıdaki iki çentik ve kaputtaki sinyal yuvaları
      both((e) => {
        for (const x of [0.36, 0.16]) kit.box("#0b0c0e", [x, e * 0.921, 0.5], [0.05, 0.02, 0.2], [0.5, 1]);
        kit.box("#0b0c0e", [1.35, e * 0.42, 0.918], [0.5, 0.1, 0.012]);
      });
      kit.box("#0b0c0e", [0.99, 0, 0.93], [0.1, 1.2, 0.012]);
    });
    shell.part(CHROME, (kit) => {
      kit.box("#dfe4e7", [front + 0.045, 0, 0.545], [0.03, 0.05, 0.13]);
      kit.box("#dfe4e7", [front + 0.03, 0, 0.695], [0.05, 1.66, 0.022]);
      for (let i = -9; i <= 9; i++) if (i) kit.box("#6d7579", [front + 0.03, i * 0.083, 0.44], [0.02, 0.012, 0.25]);
      // Yakıt kapağı: sol çamurluğun üstünde
      kit.tube("#dfe4e7", [-1.62, 0.8, 0.955], 0.075, 0.07, 0.02, 12);
      both((e) => kit.rod("#cfd5d8", [-2.5, e * 0.45, 0.24], [-2.76, e * 0.45, 0.23], 0.035, 8));
    });
    shell.part(TAIL, (kit) => both((e) => {
      kit.box("#b01a1a", [back - 0.035, e * 0.44, 0.585], [0.03, 0.74, 0.075]);
      kit.box("#b01a1a", [back - 0.035, e * 0.44, 0.695], [0.03, 0.74, 0.075]);
    }));
    // R/T'nin kuyruğu saran şeridi
    shell.band("#f1f1ee", s, -2.16, -2.34, 0.024);
    shell.band("#f1f1ee", s, -2.38, -2.42, 0.024);
  },
  pop: { from: [-0.2, 0, 0], build: (shell) => shell.part(HEAD, (kit) => both((e) => { for (const y of [0.52, 0.69]) kit.rod("#f3f6f6", [2.64, e * y, 0.565], [2.685, e * y, 0.565], 0.072, 14); for (const y of [0.52, 0.69]) kit.faces("#f3f6f6", [disc([2.686, e * y, 0.565], 0.072, 14)]); })) },
}; // prettier-ignore

/** '69 Mustang SportsRoof: uzun kaput, yatık arka, üçlü stoplar. */
const MUSTANG: Shape = {
  body: [
    [2.38, 0.36, 0.68, 0.69, 0.76], [2.33, 0.27, 0.75, 0.77, 0.83], [2.05, 0.2, 0.79, 0.84, 0.875], [1.5, 0.18, 0.83, 0.89, 0.9], [0.9, 0.18, 0.84, 0.92, 0.895],
    [0, 0.18, 0.84, 0.88, 0.88], [-0.7, 0.18, 0.87, 0.91, 0.895], [-1.24, 0.19, 0.92, 0.95, 0.915], [-1.8, 0.22, 0.91, 0.94, 0.89], [-2.27, 0.28, 0.9, 0.93, 0.83], [-2.38, 0.36, 0.83, 0.86, 0.79],
  ],
  boxy: false, cabin: [0.68, 0.02, -0.72, -2.06], belt: 0.85, roof: 1.27, waist: 0.76, top: 0.575,
  screen: [0.05, 0.95, 0.07, 0.94], rear: [0.1, 0.9, 0.3, 0.92], sides: [[0.06, 0.4], [0.412, 0.52]],
  wheel: 0.34, wide: 0.25, axles: [1.5, -1.24], rim: "five", dark: "#141618", doors: [0.68, -0.68], handles: [-0.5], bumper: "chrome", mirrors: "chrome",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => {
      kit.box("#08090b", [front + 0.008, 0, 0.42], [0.05, 1.12, 0.24]);
      kit.box("#0c0d0f", [back - 0.006, 0, 0.5], [0.03, 1.36, 0.26]);
      // Kaputta hava girişi, siyah kaput boyası, yan şerit
      kit.box("#101214", [1.35, 0, 0.885], [0.5, 0.42, 0.085], [0.72, 0.8]);
      both((e) => {
        kit.box("#101214", [0.12, e * 0.888, 0.55], [2.5, 0.012, 0.085]);
        kit.box("#0b0c0e", [-0.96, e * 0.905, 0.66], [0.26, 0.02, 0.1], [0.7, 0.9]);
        // Arka camdaki panjur
        for (let i = 0; i < 4; i++) kit.box("#0d0e10", [-1.02 - i * 0.2, 0, 1.235 - i * 0.072], [0.17, 0.86, 0.02]);
      });
    });
    shell.panel("#101214", s, 1.98, 0.86, 0.5, 0.02);
    shell.part(CHROME, (kit) => {
      kit.box("#dfe4e7", [front + 0.045, 0, 0.51], [0.02, 0.22, 0.07]);
      kit.box("#dfe4e7", [front + 0.03, 0, 0.665], [0.04, 1.14, 0.018]);
      kit.rod("#dfe4e7", [back - 0.02, 0, 0.62], [back - 0.05, 0, 0.62], 0.075, 14);
      both((e) => {
        kit.rod("#cfd5d8", [-2.26, e * 0.42, 0.24], [-2.5, e * 0.42, 0.23], 0.035, 8);
        for (const y of [0.45, 0.68]) kit.rod("#dfe4e7", [front - 0.03, e * y, 0.545], [front + 0.045, e * y, 0.545], y > 0.6 ? 0.098 : 0.086, 16);
      });
    });
    shell.part(HEAD, (kit) => both((e) => { for (const [y, r] of [[0.45, 0.074], [0.68, 0.086]]) kit.faces("#f3f6f6", [disc([front + 0.048, e * y, 0.545], r, 14)]); }));
    shell.part(TAIL, (kit) => both((e) => { for (let i = 0; i < 3; i++) kit.box("#b01a1a", [back - 0.028, e * (0.36 + i * 0.13), 0.52], [0.03, 0.085, 0.22]); }));
    // Kuyruktaki kanat
    shell.part(PAINT, (kit) => { kit.box("#ffffff", [-2.24, 0, 1.03], [0.24, 1.5, 0.03]); both((e) => kit.box("#ffffff", [-2.24, e * 0.62, 0.92], [0.12, 0.04, 0.12])); });
  },
}; // prettier-ignore

/** Tofaş Şahin: dik burunlu, köşeli, basık durur. */
const SAHIN: Shape = {
  body: [
    [2.13, 0.33, 0.7, 0.71, 0.76], [2.1, 0.24, 0.78, 0.79, 0.8], [1.9, 0.19, 0.81, 0.83, 0.815], [1.32, 0.17, 0.84, 0.865, 0.825], [0.82, 0.17, 0.86, 0.885, 0.825],
    [0, 0.17, 0.86, 0.87, 0.825], [-1.17, 0.17, 0.86, 0.88, 0.825], [-1.45, 0.17, 0.86, 0.895, 0.82], [-1.98, 0.21, 0.85, 0.875, 0.81], [-2.1, 0.26, 0.83, 0.845, 0.795], [-2.13, 0.34, 0.76, 0.77, 0.77],
  ],
  boxy: true, cabin: [0.86, 0.36, -0.92, -1.36], belt: 0.86, roof: 1.36, waist: 0.775, top: 0.655,
  screen: [0.04, 0.96, 0.07, 0.93], rear: [0.05, 0.95, 0.1, 0.92], sides: [[0.06, 0.46], [0.485, 0.83], [0.85, 0.93]],
  wheel: 0.3, wide: 0.22, axles: [1.32, -1.17], rim: "mesh", dark: "#191c1f", doors: [0.72, -0.3, -1.02], handles: [-0.14, -0.86], bumper: "dark", mirrors: "dark",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => {
      kit.box("#0d0f11", [front + 0.004, 0, 0.5], [0.03, 0.86, 0.17]);
      for (let i = 0; i < 4; i++) kit.box("#2b3035", [front + 0.02, 0, 0.515 + i * 0.038], [0.012, 0.84, 0.01]);
      both((e) => kit.box("#15181a", [0.02, e * 0.832, 0.46], [2.3, 0.016, 0.06]));
      kit.rod("#0f1113", [-0.86, 0.5, 1.34], [-1.3, 0.5, 1.72], 0.008, 4);
    });
    shell.part(CHROME, (kit) => {
      kit.box("#dfe4e7", [front + 0.026, 0, 0.555], [0.012, 0.075, 0.075]);
      kit.rod("#cfd5d8", [-2.06, 0.45, 0.2], [-2.24, 0.45, 0.2], 0.042, 10);
    });
    shell.part(HEAD, (kit) => both((e) => kit.box("#eef2f3", [front - 0.005, e * 0.595, 0.51], [0.05, 0.27, 0.15])));
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [front - 0.02, e * 0.755, 0.51], [0.06, 0.06, 0.15])));
    shell.part(TAIL, (kit) => both((e) => kit.box("#a81c1c", [back + 0.004, e * 0.62, 0.53], [0.04, 0.3, 0.17])));
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [back - 0.002, e * 0.735, 0.53], [0.04, 0.07, 0.17])));
  },
}; // prettier-ignore

/** Accord CA3: alçak kama burun, açılır far, boydan boya stop. */
const ACCORD: Shape = {
  body: [
    [2.285, 0.32, 0.55, 0.56, 0.68], [2.22, 0.24, 0.63, 0.65, 0.77], [2.0, 0.2, 0.68, 0.72, 0.825], [1.35, 0.19, 0.78, 0.83, 0.845], [0.95, 0.19, 0.83, 0.885, 0.85],
    [0, 0.19, 0.85, 0.87, 0.85], [-1.25, 0.19, 0.87, 0.9, 0.85], [-1.55, 0.2, 0.88, 0.915, 0.84], [-2.1, 0.24, 0.87, 0.9, 0.815], [-2.24, 0.3, 0.85, 0.86, 0.79], [-2.285, 0.38, 0.77, 0.78, 0.76],
  ],
  boxy: true, cabin: [0.99, 0.26, -0.84, -1.48], belt: 0.85, roof: 1.34, waist: 0.785, top: 0.62,
  screen: [0.035, 0.965, 0.05, 0.95], rear: [0.04, 0.96, 0.08, 0.94], sides: [[0.06, 0.46], [0.475, 0.82], [0.835, 0.92]],
  wheel: 0.305, wide: 0.2, axles: [1.35, -1.25], rim: "turbine", dark: "#1b1f23", doors: [0.86, -0.28, -1.1], handles: [-0.12, -0.92], bumper: "dark", mirrors: "dark",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => {
      kit.box("#0d0f11", [front + 0.006, 0, 0.47], [0.03, 1.2, 0.05]);
      both((e) => kit.box("#1b1f23", [0.02, e * 0.858, 0.45], [2.45, 0.016, 0.07]));
      // Far kapaklarının çizgisi
      both((e) => { for (const y of [0.4, 0.71]) kit.box("#0b0d0e", [2.0, e * y, 0.7], [0.3, 0.008, 0.012]); });
    });
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [front - 0.03, e * 0.6, 0.46], [0.07, 0.24, 0.06])));
    shell.part(TAIL, (kit) => { kit.box("#a81c1c", [back - 0.002, 0, 0.6], [0.035, 1.42, 0.13]); });
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [back - 0.006, e * 0.66, 0.6], [0.035, 0.12, 0.05])));
    shell.part(CHROME, (kit) => { kit.rod("#cfd5d8", [-2.2, 0.5, 0.21], [-2.36, 0.5, 0.21], 0.03, 8); });
  },
  pop: {
    from: [-0.02, 0, -0.17],
    build: (shell) => {
      shell.part(PAINT, (kit) => both((e) => kit.box("#ffffff", [1.98, e * 0.555, 0.69], [0.26, 0.29, 0.145], [0.8, 1])));
      shell.part(HEAD, (kit) => both((e) => kit.box("#f3f6f6", [2.11, e * 0.555, 0.7], [0.03, 0.25, 0.11])));
    },
  },
}; // prettier-ignore

/** Renault Broadway: kısa, dik ve köşeli bir aile arabası. */
const BROADWAY: Shape = {
  body: [
    [2.03, 0.38, 0.69, 0.7, 0.72], [1.99, 0.28, 0.77, 0.78, 0.775], [1.8, 0.24, 0.8, 0.825, 0.795], [1.28, 0.22, 0.84, 0.875, 0.81], [0.88, 0.22, 0.88, 0.905, 0.81],
    [0, 0.22, 0.89, 0.9, 0.81], [-1.2, 0.22, 0.89, 0.91, 0.81], [-1.45, 0.22, 0.89, 0.92, 0.805], [-1.86, 0.26, 0.88, 0.905, 0.79], [-1.99, 0.31, 0.86, 0.87, 0.775], [-2.03, 0.39, 0.79, 0.8, 0.75],
  ],
  boxy: true, cabin: [0.94, 0.44, -0.86, -1.26], belt: 0.89, roof: 1.39, waist: 0.76, top: 0.645,
  screen: [0.04, 0.96, 0.06, 0.94], rear: [0.05, 0.95, 0.09, 0.93], sides: [[0.07, 0.47], [0.495, 0.86]],
  wheel: 0.285, wide: 0.18, axles: [1.28, -1.2], rim: "steel", dark: "#24282c", doors: [0.8, -0.24, -1.06], handles: [-0.08, -0.9], bumper: "dark", mirrors: "dark",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => {
      kit.box("#15181b", [front + 0.004, 0, 0.53], [0.03, 0.8, 0.12]);
      for (let i = 0; i < 3; i++) kit.box("#3a4046", [front + 0.02, 0, 0.545 + i * 0.036], [0.012, 0.78, 0.012]);
      both((e) => kit.box("#24282c", [0, e * 0.818, 0.5], [2.2, 0.014, 0.075]));
    });
    // Markanın baklavası yerine sade krom eşkenar
    shell.part(CHROME, (kit) => { kit.at(front + 0.03, 0, 0.59, 0, () => kit.faces("#dfe4e7", [[[0, -0.03, 0], [0, 0, -0.045], [0, 0.03, 0], [0, 0, 0.045]]])); });
    shell.part(HEAD, (kit) => both((e) => kit.box("#eef2f3", [front - 0.012, e * 0.565, 0.525], [0.05, 0.28, 0.135], [1, 0.96])));
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [front - 0.03, e * 0.735, 0.525], [0.06, 0.05, 0.135])));
    shell.part(TAIL, (kit) => both((e) => kit.box("#a81c1c", [back + 0.002, e * 0.58, 0.55], [0.04, 0.32, 0.145])));
    shell.part(SIGN, (kit) => both((e) => kit.box("#f08a1c", [back - 0.004, e * 0.685, 0.56], [0.04, 0.09, 0.05])));
  },
}; // prettier-ignore

/** Tesla: ızgarasız burun, tek parça cam tavan. */
const TESLA: Shape = {
  body: [
    [2.35, 0.34, 0.55, 0.58, 0.6], [2.27, 0.24, 0.67, 0.72, 0.76], [2.0, 0.18, 0.75, 0.83, 0.86], [1.5, 0.17, 0.83, 0.93, 0.915], [1.15, 0.17, 0.87, 0.975, 0.92],
    [0, 0.17, 0.9, 0.95, 0.92], [-1.0, 0.17, 0.93, 0.98, 0.925], [-1.38, 0.17, 0.96, 1.02, 0.925], [-1.95, 0.2, 0.98, 1.05, 0.875], [-2.24, 0.28, 0.96, 1.02, 0.78], [-2.35, 0.42, 0.82, 0.85, 0.68],
  ],
  boxy: false, cabin: [1.36, 0.36, -0.62, -1.95], belt: 0.91, roof: 1.43, waist: 0.845, top: 0.6,
  screen: [0.03, 0.97, 0.03, 0.985], rear: [0.05, 0.95, 0.12, 0.985], sides: [[0.1, 0.43], [0.445, 0.76]], glassRoof: true,
  wheel: 0.345, wide: 0.23, axles: [1.5, -1.38], rim: "blade", dark: "#15181b", doors: [0.95, -0.14, -1.06], handles: [0.02, -0.92], bumper: "paint", mirrors: "dark",
  dress: (shell, s) => {
    const [front, back] = [s.body[0][0], s.body[10][0]];
    shell.part(MATTE, (kit) => { kit.box("#0c0e10", [front - 0.03, 0, 0.3], [0.08, 0.95, 0.07], [0.8, 0.94]); kit.box("#0c0e10", [back + 0.05, 0, 0.33], [0.12, 1.2, 0.16], [0.8, 0.94]); });
    shell.part(HEAD, (kit) => both((e) => kit.at(2.185, e * 0.775, 0.6, e * 49, () => kit.box("#eef4f8", [0, 0, 0], [0.05, 0.36, 0.055], [0.7, 0.94]))));
    shell.part(TAIL, (kit) => both((e) => {
      kit.box("#b3151b", [back - 0.004, e * 0.47, 0.74], [0.03, 0.4, 0.07]);
      kit.at(back + 0.05, e * 0.735, 0.74, e * -42, () => kit.box("#b3151b", [0, 0, 0], [0.045, 0.2, 0.07], [0.8, 0.9]));
    }));
  },
}; // prettier-ignore

const disc = ([x, y, z]: Vec, r: number, sides: number): Vec[] => Array.from({ length: sides }, (_, i) => [x, y + Math.cos((i / sides) * Math.PI * 2) * r, z + Math.sin((i / sides) * Math.PI * 2) * r]);

/** `fine` yalnız sürülen arabada: tekerlekleri ayrı döner, kapı çizgisi ve içi vardır. */
function sedan(s: Shape, fine: boolean, taxi: boolean): BufferGeometry {
  const shell = new Shell();
  const rows = fine ? s.body : s.body.filter((_, i) => i % 2 === 0);
  // Yan yüz ile kaput ayrı gerilir ki omuz çizgisi keskin kalsın.
  const flank = ([x, low, belt, , w]: Shape["body"][number]): Vec[] =>
    s.boxy
      ? [[x, w * 0.93, low], [x, w * 0.995, low + 0.1], [x, w, (low + belt) / 2], [x, w * 0.99, belt - 0.045], [x, w * 0.955, belt]]
      : [[x, w * 0.86, low], [x, w * 0.985, low + 0.13], [x, w, (low + belt) / 2], [x, w * 0.975, belt - 0.07], [x, w * 0.9, belt]];
  const shoulder = s.boxy ? 0.955 : 0.9;
  for (const e of [1, -1])
    shell.loft(PAINT, "#ffffff", rows.map((row): Vec[] => (e > 0 ? flank(row) : flank(row).reverse()).map(([a, b, c]): Vec => [a, b * e, c])));
  shell.loft(PAINT, "#ffffff", rows.map(([x, , belt, crown, w]): Vec[] => [[x, w * shoulder, belt], [x, w * 0.5, crown - 0.008], [x, 0, crown], [x, -w * 0.5, crown - 0.008], [x, -w * shoulder, belt]]));
  const [nose, tail] = [s.body[0], s.body[s.body.length - 1]];
  const [front, back] = [nose[0], tail[0]];
  shell.part(PAINT, (kit) => {
    // Burun ve kuyruk kapanır.
    for (const [row, e] of [[nose, 1], [tail, -1]] as const) {
      const right = flank(row);
      const ring: Vec[] = [...right, [row[0], 0, row[3]], ...right.map(([x, y, z]): Vec => [x, -y, z]).reverse()];
      kit.faces("#ffffff", [e > 0 ? [...ring].reverse() : ring]);
    }
  });

  // Kabin: boyalı kabuk; camlar her yüzde çerçeveden biraz içeride
  const [a, b, c, d] = s.cabin;
  const { waist, top, belt, roof } = s;
  const ridge = roof - 0.045;
  shell.loft(s.glassRoof ? GLASS : PAINT, "#ffffff", [[b + 0.03, -0.01], [b - 0.14, 0.028], [(b + c) / 2, 0.05], [c + 0.16, 0.032], [c - 0.03, -0.01]].map(([x, z]): Vec[] => [[x, top, ridge], [x, top * 0.8, roof + z], [x, 0, roof + 0.018 + z], [x, -top * 0.8, roof + z], [x, -top, ridge]]));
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
    pane(kit, faces[0], ...s.screen);
    pane(kit, faces[1], ...s.rear);
    for (const [u0, u1] of s.sides) {
      pane(kit, faces[2], u0, u1, 0.08, 0.9);
      pane(kit, faces[3], 1 - u1, 1 - u0, 0.08, 0.9);
    }
  });

  const half = s.body[5][4];
  shell.part(MATTE, (kit) => {
    both((e) => {
      kit.box(s.dark, [(s.axles[0] + s.axles[1]) / 2, e * half * 0.94, s.body[5][1] - 0.02], [s.axles[0] - s.axles[1] - 0.56, 0.09, 0.11]);
      for (const x of s.axles) {
        // Gövde uçlara doğru daralır; çamurluk boşluğu o dingildeki yan yüze oturur.
        const near = s.body.reduce((best, row) => (Math.abs(row[0] - x) < Math.abs(best[0] - x) ? row : best));
        kit.faces("#0d1012", [Array.from({ length: 20 }, (_, i): Vec => {
          const t = (i / 20) * Math.PI * 2 * -e;
          return [x + Math.cos(t) * (s.wheel + 0.05), e * (near[4] + 0.003), s.wheel + 0.01 + Math.sin(t) * (s.wheel + 0.05)];
        })]);
      }
    });
    kit.box(s.dark, [0, 0, s.body[5][1] - 0.01], [front - back - 0.5, half * 1.7, 0.12]);
    for (const [x, e] of [[front + 0.022, 1], [back - 0.022, -1]] as const) {
      const lift = s.bumper === "chrome" ? 0.05 : 0.02;
      const z = e > 0 ? nose[1] + (s.bumper === "chrome" ? -0.12 : lift) : s === MODERN || s === TESLA ? (tail[1] + tail[2]) / 2 - 0.07 : tail[1] + 0.02;
      const out = x + (s.bumper === "paint" || s === MODERN ? 0 : e * 0.075);
      kit.box("#f7f8f8", [out, 0, z], [0.03, 0.5, 0.115]);
      kit.box("#1a4fb0", [out + 0.004 * e, -0.225 * e, z], [0.03, 0.05, 0.115]);
    }
    if (fine) {
      both((e) => { for (const x of s.doors) kit.box("#0b0d0e", [x, e * (half - 0.006), s.body[5][1] + 0.14], [0.01, 0.014, belt - s.body[5][1] - 0.24]); });
      // İçeride koltuk
      both((e) => { kit.box("#33383c", [(a + d) / 2 - 0.04, e * 0.35, 0.5], [0.16, 0.46, roof - 0.82], 0.9); });
      kit.box("#33383c", [d + 0.62, 0, 0.55], [0.16, 1.15, roof - 0.98], 0.92);
    }
    if (taxi) for (let i = 0; i < 12; i++) both((e) => { for (const row of [0, 1]) kit.box((i + row) % 2 ? "#15181a" : "#f4f4f0", [0.92 - i * 0.15, e * (half - 0.013), 0.58 + row * 0.065], [0.15, 0.034, 0.065]); });
  });
  // Tamponlar; Tesla'nınki gövdenin kendisidir.
  if (s.bumper !== "paint") shell.part(s.bumper === "chrome" ? CHROME : MATTE, (kit) => {
    const color = s.bumper === "chrome" ? "#dfe4e7" : s.dark;
    const thick = s.bumper === "chrome" ? 0.085 : 0.13;
    kit.box(color, [front - (s === MODERN ? 0.05 : -0.01), 0, nose[1] - 0.05], [0.16, nose[4] * (s.bumper === "chrome" ? 2.08 : 1.94), thick], [0.9, 0.96]);
    kit.box(color, [back + (s === MODERN ? 0.05 : -0.01), 0, tail[1] - 0.06], [0.16, tail[4] * (s.bumper === "chrome" ? 2.04 : 1.94), thick], [0.9, 0.96]);
  });
  if (fine) shell.part(CHROME, (kit) => both((e) => { for (const x of s.handles) kit.box("#c9ced1", [x, e * (half + 0.004), belt - 0.17], [0.17, 0.03, 0.028]); }));
  shell.part(s.mirrors === "chrome" ? CHROME : s.mirrors === "paint" ? PAINT : MATTE, (kit) => both((e) => kit.box(s.mirrors === "paint" ? "#ffffff" : s.mirrors === "chrome" ? "#dfe4e7" : s.dark, [a - 0.2, e * (half + 0.09), belt + 0.01], [0.11, 0.17, 0.12], 0.85)));
  s.dress(shell, s, fine);
  if (taxi) {
    shell.part(SIGN, (kit) => kit.box("#fff6d2", [-0.3, 0, roof + 0.055], [0.17, 0.62, 0.17], [0.7, 0.92]));
    shell.part(MATTE, (kit) => {
      // Levhadaki "TAKSİ" yerine geçen koyu şerit
      both((e) => { for (let i = -2; i <= 2; i++) kit.box("#17191b", [-0.3 + e * 0.082, i * 0.1, roof + 0.1], [0.012, 0.06, 0.075]); });
    });
  }
  if (!fine) {
    // Trafikteki arabanın çıkan farı hep açık durur.
    if (s.pop) s.pop.build(shell);
    for (const x of s.axles) both((e) => shell.take(wheel(s.wheel, 0.2, 8, s.rim), rimKind, new Matrix4().makeTranslation(x, e * (half - 0.1), s.wheel)));
  }
  return shell.done();
}

/** Jantın parlak yerleri krom sayılır. */
const rimKind = (c: [number, number, number]) => (c[0] > 0.62 ? CHROME : MATTE);

/** Tekerlek kendi ekseninde (y) döner; jantı iki yana da bakar. */
function wheel(r: number, wide: number, sides: number, rim: Rim): BufferGeometry {
  const kit = new Kit();
  const tire = "#17191b";
  kit.rod(tire, [0, -wide / 2, 0], [0, wide / 2, 0], r, sides);
  for (const e of [-1, 1]) {
    const y = (k: number) => e * (wide / 2 + k);
    const ring = (q: number, k: number): Vec[] => Array.from({ length: sides }, (_, i): Vec => {
      const t = (i / sides) * Math.PI * 2 * -e;
      return [Math.cos(t) * r * q, y(k), Math.sin(t) * r * q];
    });
    kit.faces(tire, [ring(0.99, 0)]);
    const spoke = (color: string, n: number, from: number, to: number, w: number, lean = 0) => {
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        kit.rod(color, [Math.cos(t) * r * from, y(0.012), Math.sin(t) * r * from], [Math.cos(t + lean) * r * to, y(0.012), Math.sin(t + lean) * r * to], r * w, 4);
      }
    };
    if (rim === "five") {
      kit.faces("#cdd3d6", [ring(0.74, 0.003)]);
      kit.faces("#262b2e", [ring(0.66, 0.006)]);
      spoke("#cdd3d6", 5, 0.05, 0.64, 0.085);
      kit.faces("#cdd3d6", [ring(0.16, 0.022)]);
    } else if (rim === "steel") {
      kit.faces("#8f979b", [ring(0.62, 0.004)]);
      kit.faces("#a9b1b5", [ring(0.3, 0.012)]);
      spoke("#3b4246", 8, 0.42, 0.52, 0.045);
    } else if (rim === "mesh") {
      kit.faces("#c9ced1", [ring(0.72, 0.004)]);
      kit.faces("#24282b", [ring(0.62, 0.006)]);
      spoke("#d3d8db", 9, 0.12, 0.64, 0.03, 0.32);
      spoke("#d3d8db", 9, 0.12, 0.64, 0.03, -0.32);
    } else if (rim === "turbine") {
      kit.faces("#b9c0c4", [ring(0.68, 0.004)]);
      spoke("#4a5156", 12, 0.24, 0.6, 0.03, 0.3);
    } else {
      kit.faces("#2a2f33", [ring(0.74, 0.004)]);
      spoke("#aab2b7", 10, 0.1, 0.7, 0.045, 0.22);
    }
  }
  return kit.done();
}

const SHAPES: Partial<Record<CarId, Shape>> = { taksi: MODERN, charger: CHARGER, mustang: MUSTANG, sahin: SAHIN, accord: ACCORD, broadway: BROADWAY, tesla: TESLA };

/** Kokpitin kurulduğu ölçüler; otobüste ve minibüste yoktur. */
export const shapeOf = (id: CarId): Shape | undefined => SHAPES[id];

/** Haritadaki otobüs ve minibüs, gerçek ölçüsüne getirilmiş. */
function coach(id: CarId): BufferGeometry {
  const spec = carOf(id);
  const big = id === "otobus" || id === "metrobus";
  const model = buildModels()[id === "metrobus" ? "metrobus" : big ? "bus" : "mini"];
  const place = new Matrix4().makeScale(spec.length / model.length, big ? 0.77 : 0.72, big ? 0.83 : 0.84);
  return vehicle(model, place);
}
const close = (c: number[], r: number, g: number, b: number, by = 0.06) => Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) < by;
/** Haritadaki modelin üç parçası, sürüş sahnesinin yüzey türleriyle tek gövdede. */
export function vehicle(model: { body: BufferGeometry; trim: BufferGeometry; lamps: BufferGeometry }, place: Matrix4): BufferGeometry {
  return new Shell()
    .take(model.body, () => PAINT, place)
    .take(model.trim, (c) => (close(c, 0.239, 0.333, 0.388) ? GLASS : MATTE), place)
    .take(model.lamps, (c) => (close(c, 1, 0.914, 0.69, 0.012) ? HEAD : close(c, 1, 0.29, 0.239) ? TAIL : CABIN), place)
    .done();
}
/** Metrobüsün körüklü arka vagonu; bağlantı noktası sıfırda. */
export function metrobusTail(): BufferGeometry {
  const model = buildModels().metrobusTail;
  return vehicle(model, new Matrix4().makeTranslation(-4.75, 0, 0).premultiply(new Matrix4().makeScale(1, 0.77, 0.83)));
}

export interface PlayerModel {
  body: BufferGeometry;
  wheel: BufferGeometry | null;
  axles: [number, number];
  track: number;
  /** Gece çıkan far ve kapalıyken durduğu yer. */
  pop: { body: BufferGeometry; from: Vec } | null;
  /** Kedinin oturduğu yer: tavanda, x. */
  perch: [x: number, z: number];
}
/** Sürülen arabanın gövdesi ve tekerleği; otobüsün tekerlekleri gövdesindedir. */
export function playerCar(id: CarId): PlayerModel {
  const spec = carOf(id);
  const shape = SHAPES[id];
  if (!shape) return { body: coach(id), wheel: null, axles: [spec.base / 2, -spec.base / 2], track: spec.width / 2 - 0.15, pop: null, perch: [spec.length * 0.12, spec.height] };
  const pop = shape.pop ? new Shell() : null;
  if (pop) shape.pop!.build(pop);
  return {
    body: sedan(shape, true, id === "taksi"),
    wheel: new Shell().take(wheel(shape.wheel, shape.wide, 22, shape.rim), rimKind).done(),
    axles: shape.axles,
    track: shape.body[5][4] - shape.wide / 2 + 0.005,
    pop: pop && { body: pop.done(), from: shape.pop!.from },
    perch: [id === "taksi" ? -0.78 : (shape.cabin[1] + shape.cabin[2]) / 2 - 0.05, shape.roof + 0.04],
  };
}

export type Squad = "taksi" | "araba" | "sahin" | "broadway" | "minibus" | "otobus";
export interface TrafficModel {
  body: BufferGeometry;
  length: number;
  width: number;
  base: number;
  wheel: number;
}
/** Sinyal lambaları: solda 11, sağda 12. */
const BLINK = [11, 12];
/** Trafikteki ve kaldırıma çıkmış arabalar: uzaktan görülür, daha az üçgen. Tekerlekleri gölgelendiricide döner (`aHub`). */
export function trafficCar(kind: Squad): TrafficModel {
  const big = kind === "minibus" || kind === "otobus";
  const spec = carOf(big ? kind : "taksi");
  const shape = kind === "sahin" ? SAHIN : kind === "broadway" ? BROADWAY : MODERN;
  const body = big ? coach(kind) : sedan(shape, false, kind === "taksi");
  const [length, width] = big ? [spec.length, spec.width] : [shape.body[0][0] * 2, shape.body[5][4] * 2];
  const lamps = new Shell();
  for (const [e, code] of [[1, BLINK[0]], [-1, BLINK[1]]] as const)
    lamps.part(code, (kit) => {
      for (const x of [1, -1]) kit.box("#ff9a1f", [x * (length / 2 - (big ? 0.02 : 0.1)), e * (width / 2 - (big ? 0.2 : 0.16)), big ? 0.85 : 0.6], [0.09, 0.2, 0.09]);
    });
  const parts = [body, lamps.done()];
  const count = parts.reduce((n, g) => n + g.getAttribute("position").count, 0);
  const out = new BufferGeometry();
  for (const [name, size] of [["position", 3], ["normal", 3], ["color", 3], ["aKind", 1]] as const) {
    const all = new Float32Array(count * size);
    let at = 0;
    for (const g of parts) {
      all.set(g.getAttribute(name).array, at);
      at += g.getAttribute(name).array.length;
    }
    out.setAttribute(name, new BufferAttribute(all, size));
  }
  // Sedanın gövdesi dört tekerlekle biter: ön sol, ön sağ, arka sol, arka sağ.
  const hubs = new Float32Array(count * 4);
  if (!big) {
    const spokes = wheel(shape.wheel, 0.2, 8, shape.rim);
    const each = spokes.getAttribute("position").count;
    const first = body.getAttribute("position").count - each * 4;
    const track = shape.body[5][4] - 0.1;
    for (let i = 0; i < each * 4; i++) {
      const n = Math.floor(i / each);
      hubs.set([shape.axles[n >> 1], n % 2 ? -track : track, shape.wheel, n < 2 ? 1 : 0], (first + i) * 4);
    }
  }
  out.setAttribute("aHub", new BufferAttribute(hubs, 4));
  return { body: out, length, width, base: big ? spec.base : shape.axles[0] - shape.axles[1], wheel: big ? spec.wheel : shape.wheel };
}
/** İstanbul sokaklarının renkleri: çoğu beyaz, gri, siyah. */
export const PAINTS = ["#f4f5f5", "#f4f5f5", "#e7e9ea", "#c5c9cc", "#9aa0a4", "#6b7176", "#2b2f33", "#1d2023", "#1d2023", "#8d1f22", "#b3342b", "#23406b", "#3d6ea5", "#cfc4ad", "#5f6b4f"];
