/**
 * Altlık karosundan 3D şehir: binalar (çatı, cephe), ağaçlar, sokak lambaları ve deniz.
 * Haritanın ve araba sürmenin işçileri çağırır. Çıktı doğrudan ekran kartına giden dizilerdir.
 */
import type { VectorTile, VectorTileLayer } from "@mapbox/vector-tile";
import earcut from "earcut";

export interface TileJob {
  id: number;
  kind: "city" | "water";
  url: string;
  z: number;
  x: number;
  y: number;
  /** Sahnenin merkezi ve bir metrenin Mercator karşılığı. */
  origin: { x: number; y: number; unit: number };
  /** Kendi modelimiz olan yapılar: [x, y, yarıçap] metre. Buradaki kutu binalar atlanır. */
  cleared: [number, number, number][];
  trees: number;
}

export interface CityTile {
  /** Karonun kuzeybatı köşesi, metre. */
  corner: [number, number];
  size: number;
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  tint: Uint8Array;
  /** Binanın ortası: yol verirken bütün olarak alçalır. */
  home: Int16Array;
  index: Uint32Array;
  /** Bina dibindeki yumuşak gölge: x, y, koyuluk (0/1) */
  skirt: Float32Array;
  skirtIndex: Uint32Array;
  /** x, y, boy, tür (0 yayvan, 1 servi) */
  trees: Float32Array;
  lamps: Float32Array;
}
export interface WaterTile {
  corner: [number, number];
  size: number;
  position: Float32Array;
  index: Uint32Array;
  /** Kıyı şeridi: x, y, içeri doğru yön x, y, kıyıdan uzaklık (0/1), kıyı boyunca metre */
  shore: Float32Array;
  shoreIndex: Uint32Array;
}

export type P = [number, number];

export const hash = (x: number, y: number) => {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
};

/** Yumuşak, maket gibi renkler: hat çizgileri hep önde kalsın. */
const WALLS = [
  [240, 230, 212], [234, 218, 194], [246, 239, 226], [226, 206, 178], [230, 223, 211], [238, 211, 186],
  [212, 220, 220], [240, 218, 168], [232, 194, 172], [222, 214, 192], [248, 242, 230], [206, 214, 204],
  [226, 176, 148], [214, 200, 178], [196, 208, 214], [236, 204, 150],
];
/** Her mahallenin kendi kiremidi: taze kırmızı, yıllanmış, güneşten solmuş, isli. */
const TILES = [
  [[194, 114, 84], [180, 102, 76], [204, 130, 98], [170, 96, 72], [188, 118, 90]],
  [[168, 104, 80], [152, 94, 74], [182, 118, 90], [140, 88, 72], [196, 128, 98]],
  [[212, 150, 116], [198, 138, 108], [222, 166, 132], [186, 126, 100], [206, 142, 104]],
  [[126, 96, 86], [112, 98, 94], [146, 108, 90], [104, 92, 92], [160, 116, 94]],
];
const FLATS = [[208, 199, 182], [190, 185, 175], [222, 213, 196], [174, 171, 166], [200, 183, 160], [160, 166, 168], [214, 194, 166], [184, 154, 134], [232, 226, 212]];

export class Mesh {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  tint: number[] = [];
  home: number[] = [];
  /** Kurulan binanın ortası. */
  root: [number, number] = [0, 0];
  index: number[] = [];

  vertex(x: number, y: number, z: number, n: [number, number, number], kind: number, u: number, v: number, c: number[], seed: number) {
    this.position.push(x, y, z);
    this.normal.push(n[0] * 127, n[1] * 127, n[2] * 127, kind);
    this.uv.push(u, v);
    this.tint.push(c[0], c[1], c[2], seed * 255);
    this.home.push(this.root[0], this.root[1]);
    return this.position.length / 3 - 1;
  }
  /** Yüzü köşelerinden bulunan çokgen. */
  face(points: [number, number, number][], kind: number, c: number[], seed: number) {
    const [a, b, d] = points;
    const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const l = Math.hypot(...n) || 1;
    const normal: [number, number, number] = [n[0] / l, n[1] / l, n[2] / l];
    const first = this.position.length / 3;
    for (const p of points) this.vertex(p[0], p[1], p[2], normal, kind, p[0], p[1], c, seed);
    for (let i = 1; i < points.length - 1; i++) this.index.push(first, first + i, first + i + 1);
  }
}

export const area = (ring: P[]) => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return sum / 2;
};
export const inside = ([x, y]: P, rings: P[][]) => {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[i], ring[j]];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
  }
  return hit;
};

/** Karodaki çokgenler, metre; dış halka saat yönünün tersine, delikler tersi. */
export function polygons(layer: VectorTileLayer | undefined, scale: number, wanted: (p: Record<string, unknown>) => boolean) {
  const out: { rings: P[][]; properties: Record<string, unknown> }[] = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer!.feature(i);
    if (feature.type !== 3 || !wanted(feature.properties)) continue;
    let current: P[][] | null = null;
    for (const raw of feature.loadGeometry()) {
      const ring = raw.map((p): P => [p.x * scale, -p.y * scale]);
      const [a, z] = [ring[0], ring[ring.length - 1]];
      if (a[0] === z[0] && a[1] === z[1]) ring.pop();
      if (ring.length < 3) continue;
      ring.reverse(); // karoda y aşağı bakar; çevrilince yön de değişir
      if (area(ring) > 0) out.push({ rings: (current = [ring]), properties: feature.properties });
      else current?.push(ring);
    }
  }
  return out;
}

/** Bir binanın yazıldığı yer; haritada karonun tamamı, araba sürerken küçük bir parçası. */
export interface Plot {
  mesh: Mesh;
  skirt: number[];
  skirtIndex: number[];
}

export interface House {
  rings: P[][];
  properties: Record<string, unknown>;
  center: P;
  area: number;
  /** Rengi belirleyen nokta; ikiye bölünen binanın iki yarısında da aynıdır. */
  key?: P;
}

/** Halkanın karo içinde kalan bölümü (Sutherland-Hodgman). */
function trim(ring: P[], size: number): P[] {
  const sides: [axis: 0 | 1, at: number, keep: 1 | -1][] = [[0, 0, 1], [0, size, -1], [1, 0, -1], [1, -size, 1]];
  let out = ring;
  for (const [axis, at, keep] of sides) {
    const from = out;
    out = [];
    from.forEach((q, i) => {
      const p = from[(i + from.length - 1) % from.length];
      const [a, b] = [(p[axis] - at) * keep, (q[axis] - at) * keep];
      if (a >= 0 !== b >= 0) {
        const cut: P = [p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)];
        cut[axis] = at;
        out.push(cut);
      }
      if (b >= 0) out.push(q);
    });
  }
  return out;
}

/**
 * Karodaki binalar: dış halkası, merkezi ve alanıyla. Komşu karonunki ve kendi modelimiz olanlar elenir.
 * `split`: kenardaki binayı iki karo paylaşır; yoksa merkezi kimdeyse bütününü o çizer.
 */
export function* houses(tile: VectorTile, job: Pick<TileJob, "cleared">, corner: P, size: number, split = false): Generator<House> {
  const layer = tile.layers.building;
  const scale = size / (layer?.extent ?? 4096);
  const near = job.cleared
    .map(([x, y, r]): [number, number, number] => [x - corner[0], y - corner[1], r])
    .filter(([x, y, r]) => x > -r && x < size + r && y < r && y > -size - r);

  for (const shape of polygons(layer, scale, (p) => !p.hide_3d)) {
    let { rings } = shape;
    let key: P | undefined;
    if (split && rings[0].some(([x, y]) => x < 0 || x > size || y > 0 || y < -size)) {
      rings = rings.map((r) => trim(r, size)).filter((r) => r.length > 2);
      if (!rings.length) continue;
      // Duvarın karo sınırını kestiği yer iki karoda da aynıdır.
      const seam = rings[0].filter(([x, y]) => x === 0 || x === size || y === 0 || y === -size).map(([x, y]): P => [Math.round(x + corner[0]), Math.round(y + corner[1])]);
      key = seam.sort((a, b) => a[0] + a[1] - b[0] - b[1])[0];
    }
    const outer = rings[0];
    let [cx, cy] = [0, 0];
    for (const p of outer) {
      cx += p[0] / outer.length;
      cy += p[1] / outer.length;
    }
    // Karo kenarındaki binayı komşu karo da taşır; merkezi kimdeyse o çizer.
    if (cx < 0 || cx > size || cy > 0 || cy < -size) continue;
    if (near.some(([x, y, r]) => Math.hypot(cx - x, cy - y) < r)) continue;
    const a = area(outer);
    if (a < 9) continue;
    yield { rings, properties: shape.properties, center: [cx, cy], area: a, key };
  }
}

/** Semte özgü bina; verilmezse harita gibi tahmin edilir. */
export interface Look {
  height: number;
  wall: number[];
  roof: number[];
  pitched: boolean;
  /** Duvarın cephe türü. */
  face: (p: P, q: P) => number;
  /** Damın üstüne eklenenler. */
  finish?: (mesh: Mesh, ring: P[], h: number) => void;
}

/** Binayı duvarı, çatısı ve dibindeki gölgeyle kurar. @returns tabanı ve tepesi, metre */
export function raise(plot: Plot, house: House, corner: P, size: number, look?: Look): [base: number, top: number] {
  const { mesh, skirt, skirtIndex } = plot;
  const { rings, properties, center: [cx, cy], area: a } = house;
  const outer = rings[0];
  const edge = (v: number) => v <= 0.01 || v >= size - 0.01;
  mesh.root = [Math.round(cx), Math.round(cy)];
  const cut = outer.some(([x, y]) => edge(x) || edge(-y));
  const [kx, ky] = house.key ?? [cx, cy];
  const seed = house.key ? hash(kx, ky) : cut ? hash(Math.round((cx + corner[0]) / 60), Math.round((cy + corner[1]) / 60)) : hash(cx, cy);
  const known = Number(properties.render_height ?? 5);
  // Yüksekliği girilmemiş binalar haritada hep 5 m; İstanbul apartmanı boyuna tamamlanır.
  // Upuzun ve incecik "binalar" mendirek, rıhtım, sundurmadır: alçak ve taş.
  const around = outer.reduce((sum, p, i) => sum + Math.hypot(p[0] - outer[(i + 1) % outer.length][0], p[1] - outer[(i + 1) % outer.length][1]), 0);
  const pier = known <= 5.01 && around > 260 && (12.57 * a) / around ** 2 < 0.075;
  const guess = pier ? 2.4 : a < 45 ? 3.6 : a < 500 ? 8.5 + seed * 9.5 : a < 2200 ? 9 + seed * 9 : 7.5 + seed * 6;
  const h = look ? look.height : known > 5.01 ? known : cut && !pier ? 11 : guess;
  const base = known > 5.01 && !look?.finish ? Number(properties.render_min_height ?? 0) : 0;
  const wall = look?.wall ?? (pier ? [196, 190, 178] : WALLS[Math.floor(hash(ky, kx) * WALLS.length)]);
  const pitched = look ? look.pitched && rings.length === 1 : !pier && h < 21 && a < 650 && a > 28 && rings.length === 1;
  // Kiremitler mahalle mahalle değişir ama her yerde biraz karışıktır.
  const quarter = hash(Math.round((cx + corner[0]) / 210), Math.round((cy + corner[1]) / 210));
  const batch = TILES[Math.floor((hash(ky + 3, kx - 5) < 0.62 ? quarter : seed) * TILES.length)];
  const roofColor = look?.roof ?? (pier ? [198, 190, 174] : pitched ? batch[Math.floor(hash(kx - 9, ky + 4) * batch.length)] : FLATS[Math.floor(seed * FLATS.length)]);
  if (!pier && !cut) shade(skirt, skirtIndex, outer, Math.min(6.5, 2.2 + h * 0.2));

  // Katlar da duvara tam sığar: çatının altında yarım pencere kalmaz.
  const eaves = base + Math.max(1, Math.round((h - base - 0.4) / 3.05)) * 3.05 + 0.4;
  for (const ring of rings) {
    let along = 0;
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const l = Math.hypot(dx, dy);
      if (l < 0.05) continue;
      // Karo sınırında kesilen kenar duvar değildir.
      const border = (edge(p[0]) && p[0] === q[0]) || (edge(-p[1]) && p[1] === q[1]);
      if (!border) {
        const n: [number, number, number] = [dy / l, -dx / l, 0];
        // Pencereler duvara tam sığsın diye boy, üç metrenin katına yuvarlanır.
        const bays = Math.max(1, Math.round(l / 3)) * 3;
        const face = look ? look.face(p, q) : pier ? 3 : 0;
        const k = mesh.vertex(p[0], p[1], base, n, face, along, base, wall, seed);
        mesh.vertex(q[0], q[1], base, n, face, along + bays, base, wall, seed);
        mesh.vertex(q[0], q[1], h, n, face, along + bays, eaves, wall, seed);
        mesh.vertex(p[0], p[1], h, n, face, along, eaves, wall, seed);
        mesh.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
        along += bays;
      }
    }
  }

  if (pitched && outer.length === 4 && !cut) hip(mesh, outer, h, roofColor, seed);
  else if (pitched && !cut && outer.length <= 9 && convex(outer)) tent(mesh, outer, [cx, cy], h, roofColor, seed);
  else {
    const flat = rings.flat();
    const holes: number[] = [];
    let at = 0;
    for (const ring of rings.slice(0, -1)) holes.push((at += ring.length));
    const first = mesh.position.length / 3;
    for (const [x, y] of flat) mesh.vertex(x, y, h, [0, 0, 1], pitched ? 1 : 2, x, y, roofColor, seed);
    const tris = earcut(flat.flat(), holes);
    // Üçgenler yukarı baksın: earcut'ın yönü halkaya göre değişir.
    for (let i = 0; i < tris.length; i += 3) {
      const [p, q, r] = [flat[tris[i]], flat[tris[i + 1]], flat[tris[i + 2]]];
      const up = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      mesh.index.push(first + tris[i], first + tris[i + (up ? 1 : 2)], first + tris[i + (up ? 2 : 1)]);
    }
    if (a > 130 && !pitched && !pier && !look?.finish && inside([cx, cy], rings)) rooftop(mesh, cx, cy, h, a, outer, seed);
  }
  look?.finish?.(mesh, outer, h);
  return [base, h];
}

export function buildCity(tile: VectorTile, job: TileJob, corner: P, size: number): CityTile {
  const plot: Plot = { mesh: new Mesh(), skirt: [], skirtIndex: [] };
  for (const house of houses(tile, job, corner, size)) raise(plot, house, corner, size);
  const { mesh, skirt, skirtIndex } = plot;
  return {
    corner,
    size,
    position: new Float32Array(mesh.position),
    normal: new Int8Array(mesh.normal),
    uv: new Float32Array(mesh.uv),
    tint: new Uint8Array(mesh.tint),
    home: new Int16Array(mesh.home),
    index: new Uint32Array(mesh.index),
    skirt: new Float32Array(skirt),
    skirtIndex: new Uint32Array(skirtIndex),
    trees: plantTrees(tile, size, job.trees),
    lamps: streetLamps(tile, size),
  };
}

/** Binanın çevresine `wide` metre taşan şerit; köşelerde iki kenarın ortasına açılır. */
function shade(out: number[], index: number[], ring: P[], wide: number) {
  const n = ring.length;
  const first = out.length / 3;
  const normal = (a: P, b: P): P => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  };
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const [a, b] = [normal(ring[(i + n - 1) % n], p), normal(p, ring[(i + 1) % n])];
    const [mx, my] = [a[0] + b[0], a[1] + b[1]];
    const k = wide / Math.max(0.7, (mx * mx + my * my) / 2);
    out.push(p[0], p[1], 1, p[0] + mx * k, p[1] + my * k, 0);
    const [q, r] = [first + i * 2, first + ((i + 1) % n) * 2];
    index.push(q, q + 1, r + 1, q, r + 1, r);
  }
}

const convex = (ring: P[]) =>
  ring.every((p, i) => {
    const [q, r] = [ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]];
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > -0.4;
  });

/** Dört köşeli bina: iki uzun yanda eğim, mahya ortada. Saçak biraz dışarı taşar. */
function hip(mesh: Mesh, ring: P[], h: number, color: number[], seed: number) {
  const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const length = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const r = length(ring[0], ring[1]) >= length(ring[1], ring[2]) ? ring : [ring[1], ring[2], ring[3], ring[0]];
  const [cx, cy] = mid(mid(r[0], r[1]), mid(r[2], r[3]));
  const out = r.map(([x, y]): P => {
    const l = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / l) * 0.55, y + ((y - cy) / l) * 0.55];
  });
  const [e0, e1] = [mid(out[3], out[0]), mid(out[1], out[2])];
  const [long, short] = [length(e0, e1), length(out[1], out[2])];
  const rise = Math.min(4.2, short * 0.3);
  const inset = Math.min(0.42, (short * (seed > 0.45 ? 0.5 : 0.04)) / long);
  const at = (k: number): [number, number, number] => [e0[0] + (e1[0] - e0[0]) * k, e0[1] + (e1[1] - e0[1]) * k, h + rise];
  const [m0, m1] = [at(inset), at(1 - inset)];
  const low = out.map(([x, y]): [number, number, number] => [x, y, h - 0.1]);
  mesh.face([low[0], low[1], m1, m0], 1, color, seed);
  mesh.face([low[1], low[2], m1], 1, color, seed);
  mesh.face([low[2], low[3], m0, m1], 1, color, seed);
  mesh.face([low[3], low[0], m0], 1, color, seed);
  if (seed > 0.35) chimney(mesh, at(0.3 + seed * 0.3), seed);
}

/** Çok köşeli dışbükey bina: ortaya doğru yükselen, tepesi düz çatı. */
function tent(mesh: Mesh, ring: P[], [cx, cy]: P, h: number, color: number[], seed: number) {
  const n = ring.length;
  const span = Math.sqrt(area(ring));
  const rise = Math.min(3.2, span * 0.2);
  const top = ring.map(([x, y]): [number, number, number] => [cx + (x - cx) * 0.34, cy + (y - cy) * 0.34, h + rise]);
  const low = ring.map(([x, y]): [number, number, number] => [cx + (x - cx) * 1.04, cy + (y - cy) * 1.04, h - 0.1]);
  for (let i = 0; i < n; i++) mesh.face([low[i], low[(i + 1) % n], top[(i + 1) % n], top[i]], 1, color, seed);
  mesh.face(top, 1, color, seed);
}

function block(mesh: Mesh, x: number, y: number, z: number, w: number, d: number, h: number, turn: number, color: number[], seed: number) {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (u: number, v: number, t: number): [number, number, number] => [x + (u * w * c - v * d * s) / 2, y + (u * w * s + v * d * c) / 2, z + t];
  const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % 4]];
    mesh.face([at(a[0], a[1], 0), at(b[0], b[1], 0), at(b[0], b[1], h), at(a[0], a[1], h)], 3, color, seed);
  }
  mesh.face(ring.map(([u, v]) => at(u, v, h)), 3, color, seed);
}
const chimney = (mesh: Mesh, [x, y, z]: [number, number, number], seed: number) =>
  block(mesh, x, y, z - 1, 0.9, 0.9, 2, seed * 3, [226, 214, 200], seed);

/** Düz damların üstü: merdiven kulesi, su deposu, güneş paneli. */
function rooftop(mesh: Mesh, x: number, y: number, h: number, a: number, ring: P[], seed: number) {
  const turn = Math.atan2(ring[1][1] - ring[0][1], ring[1][0] - ring[0][0]);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const put = (u: number, v: number, w: number, d: number, t: number, color: number[]) => block(mesh, x + u * c - v * s, y + u * s + v * c, h, w, d, t, turn, color, seed);
  put(0, 0, 3.4, 2.8, 2.5, [232, 226, 215]);
  if (seed > 0.4) put(3.6, 1, 1.5, 1.5, 1.7, [150, 172, 186]);
  if (seed > 0.55) put(-3.8, -0.8, 2.6, 1.5, 0.5, [78, 100, 124]);
  if (a > 700) {
    put(9, 4, 4, 3, 1.4, [205, 208, 207]);
    put(-9, -4, 3, 3, 1.8, [214, 212, 205]);
  }
}

const GREEN: Record<string, number> = { wood: 13, grass: 27, cemetery: 11, park: 24 };

export function plantTrees(tile: VectorTile, size: number, limit: number): Float32Array {
  const out: number[] = [];
  const sources: [VectorTileLayer | undefined, (p: Record<string, unknown>) => boolean, (p: Record<string, unknown>) => string][] = [
    [tile.layers.landcover, (p) => p.class === "wood" || p.class === "grass", (p) => String(p.class)],
    [tile.layers.landuse, (p) => p.class === "cemetery", () => "cemetery"],
  ];
  let green = 0;
  const areas: { rings: P[][]; kind: string }[] = [];
  for (const [layer, wanted, kindOf] of sources) {
    for (const { rings, properties } of polygons(layer, size / (layer?.extent ?? 4096), wanted)) {
      const kind = kindOf(properties);
      areas.push({ rings, kind });
      green += area(rings[0]) / GREEN[kind] ** 2;
    }
  }
  // Orman karolarında aralık açılır ki toplam sınırı aşmasın.
  const spread = Math.max(1, Math.sqrt(green / limit));
  for (const { rings, kind } of areas) {
    const step = GREEN[kind] * spread;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of rings[0]) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    for (let gx = Math.floor(x0 / step); gx * step < x1; gx++) {
      for (let gy = Math.floor(y0 / step); gy * step < y1; gy++) {
        const [r1, r2] = [hash(gx, gy), hash(gy + 7, gx - 3)];
        const p: P = [(gx + r1) * step, (gy + r2) * step];
        if (p[0] < 0 || p[0] > size || p[1] > 0 || p[1] < -size || !inside(p, rings)) continue;
        const cypress = kind === "cemetery" ? r1 > 0.25 : kind === "wood" ? r2 > 0.86 : r2 > 0.8;
        out.push(p[0], p[1], (0.75 + r2 * 0.6) * (spread > 1.3 && kind === "wood" ? Math.min(1.9, spread) : 1), cypress ? 1 : 0);
        if (out.length >= limit * 4.4) return new Float32Array(out);
      }
    }
  }
  return new Float32Array(out);
}

/** Ana yollara 42 metrede bir lamba; yalnızca gece yanar. */
export function streetLamps(tile: VectorTile, size: number): Float32Array {
  const out: number[] = [];
  const layer = tile.layers.transportation;
  const scale = size / (layer?.extent ?? 4096);
  const roads = new Set(["motorway", "trunk", "primary", "secondary", "tertiary"]);
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i);
    if (f.type !== 2 || !roads.has(String(f.properties.class)) || f.properties.brunnel === "tunnel") continue;
    for (const line of f.loadGeometry()) {
      let left = 20;
      for (let k = 1; k < line.length; k++) {
        const [ax, ay, bx, by] = [line[k - 1].x * scale, -line[k - 1].y * scale, line[k].x * scale, -line[k].y * scale];
        const l = Math.hypot(bx - ax, by - ay);
        for (; left < l; left += 42) {
          const [x, y] = [ax + ((bx - ax) * left) / l, ay + ((by - ay) * left) / l];
          if (x >= 0 && x <= size && y <= 0 && y >= -size) out.push(x, y);
        }
        left -= l;
      }
    }
  }
  return new Float32Array(out);
}

export function buildWater(tile: VectorTile, corner: [number, number], size: number): WaterTile {
  const position: number[] = [];
  const index: number[] = [];
  const shore: number[] = [];
  const shoreIndex: number[] = [];
  const layer = tile.layers.water;
  const scale = size / (layer?.extent ?? 4096);
  const outside = (v: number) => v <= 0.02 * scale || v >= size - 0.02 * scale;
  for (const { rings, properties } of polygons(layer, scale, (p) => p.class !== "swimming_pool" && p.brunnel !== "tunnel")) {
    const flat = rings.flat();
    const holes: number[] = [];
    let at = 0;
    for (const ring of rings.slice(0, -1)) holes.push((at += ring.length));
    const first = position.length / 2;
    for (const p of flat) position.push(p[0], p[1]);
    for (const i of earcut(flat.flat(), holes)) index.push(first + i);
    if (properties.class !== "ocean" && area(rings[0]) < 60000) continue;
    for (const ring of rings) {
      const n = ring.length;
      let along = 0;
      for (let i = 0; i < n; i++) {
        const [p, q] = [ring[i], ring[(i + 1) % n]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const clipped = (p[0] === q[0] && outside(p[0])) || (p[1] === q[1] && outside(-p[1]));
        if (l < 0.01 || clipped) continue;
        // İçeri doğru yön, köşelerde iki kenarın ortalaması
        const inward = (k: number): P => {
          const [a, b, c] = [ring[(k - 1 + n) % n], ring[k % n], ring[(k + 1) % n]];
          const norm = (u: P, v: P): P => {
            const d = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
            return [-(v[1] - u[1]) / d, (v[0] - u[0]) / d];
          };
          const [m, o] = [norm(a, b), norm(b, c)];
          const s: P = [m[0] + o[0], m[1] + o[1]];
          const d = Math.hypot(...s);
          return d < 0.3 ? o : [s[0] / d, s[1] / d];
        };
        const [np, nq] = [inward(i), inward(i + 1)];
        const k = shore.length / 6;
        shore.push(p[0], p[1], ...np, 0, along, q[0], q[1], ...nq, 0, along + l, q[0], q[1], ...nq, 1, along + l, p[0], p[1], ...np, 1, along);
        shoreIndex.push(k, k + 1, k + 2, k, k + 2, k + 3);
        along += l;
      }
    }
  }
  return {
    corner,
    size,
    position: new Float32Array(position),
    index: new Uint32Array(index),
    shore: new Float32Array(shore),
    shoreIndex: new Uint32Array(shoreIndex),
  };
}
