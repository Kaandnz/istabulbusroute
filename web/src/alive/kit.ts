/**
 * Oyuncak şehir parçaları: basit şekilleri renkleriyle tek geometride toplar.
 * Eksenler harita gibidir: x ileri (doğu), y sol (kuzey), z yukarı; birim metre.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Matrix4,
  SphereGeometry,
  TorusGeometry,
} from "three";

type Vec = [number, number, number];
/** Tek renk ya da yüzeyin yerine göre renk: çizgili, benekli kediler için. */
export type Paint = string | ((x: number, y: number, z: number) => string);
const UP = new Matrix4().makeRotationX(Math.PI / 2); // three'nin y'si bizim z'miz

export class Kit {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private paint = new Color();
  /** Sonraki parçalara uygulanacak yer değiştirme. */
  private place = new Matrix4();

  /** `build` içindeki her şeyi (x,y,z)'ye taşır, z çevresinde `turn` derece döndürür. */
  at(x: number, y: number, z: number, turn: number, build: () => void): this {
    const before = this.place.clone();
    this.place.multiply(new Matrix4().makeTranslation(x, y, z));
    this.place.multiply(new Matrix4().makeRotationZ((turn * Math.PI) / 180));
    build();
    this.place.copy(before);
    return this;
  }

  add(geometry: BufferGeometry, color: Paint, local = new Matrix4()): this {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    const shape = flat.applyMatrix4(local).getAttribute("position").array.slice();
    flat.applyMatrix4(this.place);
    flat.computeVertexNormals(); // indekssiz geometride yüzey başına normal: keskin, oyuncak görünüm
    if (typeof color === "string") this.paint.set(color);
    const count = flat.getAttribute("position").count;
    this.position.push(...flat.getAttribute("position").array);
    this.normal.push(...flat.getAttribute("normal").array);
    for (let i = 0; i < count; i++) {
      if (typeof color !== "string" && i % 3 === 0) {
        const mid = (axis: number) => (shape[i * 3 + axis] + shape[i * 3 + 3 + axis] + shape[i * 3 + 6 + axis]) / 3;
        this.paint.set(color(mid(0), mid(1), mid(2)));
      }
      this.color.push(this.paint.r, this.paint.g, this.paint.b);
    }
    return this;
  }

  /** Taban ortası (x,y,z) olan kutu. `taper`: üst yüzün tabana oranı. */
  box(color: string, [x, y, z]: Vec, [l, w, h]: Vec, taper: number | [number, number] = 1): this {
    const [tx, ty] = typeof taper === "number" ? [taper, taper] : taper;
    const [a, b] = [l / 2, w / 2];
    const bottom: Vec[] = [[-a, -b, 0], [a, -b, 0], [a, b, 0], [-a, b, 0]];
    const top = bottom.map(([px, py]): Vec => [px * tx, py * ty, h]);
    const quads = [
      [bottom[3], bottom[2], bottom[1], bottom[0]],
      [top[0], top[1], top[2], top[3]],
      ...[0, 1, 2, 3].map((i) => [bottom[i], bottom[(i + 1) % 4], top[(i + 1) % 4], top[i]]),
    ];
    return this.faces(color, quads, [x, y, z]);
  }

  /** Dışbükey yüzler; köşeler dışarıdan bakınca saat yönünün tersine. */
  faces(color: string, polygons: Vec[][], [x, y, z]: Vec = [0, 0, 0]): this {
    const points: number[] = [];
    for (const p of polygons) {
      for (let i = 1; i < p.length - 1; i++) points.push(...p[0], ...p[i], ...p[i + 1]);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
    return this.add(g, color, new Matrix4().makeTranslation(x, y, z));
  }

  /** Yandan görünüşü verilen gövde: köşeler (x,z) düzleminde, saat yönünün tersine. */
  extrude(color: string, side: [number, number][], width: number, [x, y, z]: Vec = [0, 0, 0]): this {
    const w = width / 2;
    const near = side.map(([px, pz]): Vec => [px, -w, pz]);
    const far = side.map(([px, pz]): Vec => [px, w, pz]);
    const n = side.length;
    const rim = side.map((_, i) => [near[(i + 1) % n], near[i], far[i], far[(i + 1) % n]]);
    return this.faces(color, [near, [...far].reverse(), ...rim], [x, y, z]);
  }

  /** Dik silindir veya kesik koni. */
  tube(color: Paint, [x, y, z]: Vec, r0: number, r1: number, h: number, sides = 12): this {
    const m = new Matrix4().makeTranslation(x, y, z + h / 2).multiply(UP);
    return this.add(new CylinderGeometry(r1, r0, h, sides), color, m);
  }

  cone(color: Paint, [x, y, z]: Vec, r: number, h: number, sides = 12): this {
    const m = new Matrix4().makeTranslation(x, y, z + h / 2).multiply(UP);
    return this.add(new ConeGeometry(r, h, sides), color, m);
  }

  /** Kubbe: `tall` yüksekliğin yarıçapa oranı. */
  dome(color: string, [x, y, z]: Vec, r: number, tall = 0.8, sides = 16): this {
    const m = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(1, 1, tall)).multiply(UP);
    return this.add(new SphereGeometry(r, sides, 6, 0, Math.PI * 2, 0, Math.PI / 2), color, m);
  }

  ball(color: Paint, [x, y, z]: Vec, r: number | Vec, detail = 1): this {
    const [a, b, c] = typeof r === "number" ? [r, r, r] : r;
    const m = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(a, b, c));
    return this.add(new IcosahedronGeometry(1, detail), color, m);
  }

  ring(color: string, [x, y, z]: Vec, r: number, thick: number, sides = 16): this {
    return this.add(new TorusGeometry(r, thick, 6, sides), color, new Matrix4().makeTranslation(x, y, z));
  }

  /** İki nokta arasında çubuk: halat, direk, kol. */
  rod(color: Paint, from: Vec, to: Vec, r: number, sides = 5): this {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(...d);
    if (length < 1e-6) return this;
    // z eksenini `d` yönüne çeviren dönme
    const yaw = Math.atan2(d[1], d[0]);
    const tilt = Math.acos(d[2] / length);
    const m = new Matrix4()
      .makeTranslation((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2)
      .multiply(new Matrix4().makeRotationZ(yaw))
      .multiply(new Matrix4().makeRotationY(tilt))
      .multiply(UP);
    return this.add(new CylinderGeometry(r, r, length, sides, 1, true), color, m);
  }

  done(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.color), 3));
    return g;
  }
}
