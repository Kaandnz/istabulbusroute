/** İnen karoların üstünde "burada ne var" soruları: yol, duvar, su, sokak adı. */
import { DECKS, lift } from "./decks.ts";
import { kerbAt } from "./edges.ts";
import { foot, type GroundTile, type Line, WET } from "./ground.ts";
import { look } from "./grid.ts";

export interface Spot {
  tile: GroundTile;
  line: number;
  info: Line;
  /** `segments` sırası ve parçadaki oran. */
  segment: number;
  t: number;
  /** Yolun ekseninden uzaklık, metre. */
  d: number;
}
export interface Land {
  tile: GroundTile;
  /** Haritacıkta karonun suyu; ilk çizimde boyanır. */
  lagoon?: HTMLCanvasElement;
}
/** Kendi modelimiz olan yapının yere basan yerleri: bir metrelik gözler. Kutusuna değil duvarına çarpılır. */
export interface Footing {
  x: number;
  y: number;
  reach: number;
  cells: Set<number>;
}
const slot = (ix: number, iy: number) => (ix + 1024) * 2048 + iy + 1024;

/** Modelin tampon hizasından geçen üçgenlerini gözlere yazar. `at`: modelin köşesini sahneye taşır. */
export function footprint(position: ArrayLike<number>, x: number, y: number, turn: number): Footing {
  const cells = new Set<number>();
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  let reach = 0;
  for (let i = 0; i < position.length; i += 9) {
    const z = [position[i + 2], position[i + 5], position[i + 8]];
    // Alçak basamak ve çim engel değildir; saçak ve kubbe de tamponun üstündedir.
    if (Math.max(...z) < 0.75 || Math.min(...z) > 2.2) continue;
    const long = Math.max(...[0, 3, 6].map((k) => Math.hypot(position[i + k] - position[i + ((k + 3) % 9)], position[i + k + 1] - position[i + ((k + 4) % 9)], position[i + k + 2] - position[i + ((k + 5) % 9)])));
    const n = Math.min(160, Math.ceil(long / 0.55) + 1);
    for (let u = 0; u <= n; u++)
      for (let v = 0; v <= n - u; v++) {
        const [p, q] = [u / n, v / n];
        const mix = (k: number) => position[i + k] * (1 - p - q) + position[i + 3 + k] * p + position[i + 6 + k] * q;
        const h = mix(2);
        if (h < 0.55 || h > 2.2) continue;
        const [lx, ly] = [mix(0), mix(1)];
        const [wx, wy] = [lx * c - ly * s, lx * s + ly * c];
        cells.add(slot(Math.floor(wx), Math.floor(wy)));
        reach = Math.max(reach, Math.hypot(wx, wy) + 1.5);
      }
  }
  return { x, y, reach, cells };
}
/** Gözün sahnedeki ortaları. */
export function* cellsOf(f: Footing): Generator<[number, number]> {
  for (const k of f.cells) yield [f.x + Math.floor(k / 2048) - 1024 + 0.5, f.y + (k % 2048) - 1024 + 0.5];
}

export class Terrain {
  readonly tiles = new Map<string, Land>();
  footings: Footing[] = [];
  /** Çizilmeyen ağaç, direk ve park etmiş araba çarpılmaz da: görünmez engel kalmaz. */
  hidden: (x: number, y: number) => boolean = () => false;

  /** `base`: sıfır noktasının sahnedeki yeri; köprüler sahne metresiyle tanımlı. */
  readonly base: [number, number];
  constructor(base: [number, number]) {
    this.base = base;
  }

  add(key: string, tile: GroundTile) {
    this.tiles.set(key, { tile });
  }

  private *near(x: number, y: number, margin: number): Generator<[Land, number, number]> {
    for (const land of this.tiles.values()) {
      const { corner, size } = land.tile;
      const [u, v] = [x - corner[0], y - corner[1]];
      if (u > -margin && u < size + margin && v < margin && v > -size - margin) yield [land, u, v];
    }
  }

  /** Noktanın üstünde olduğu yollar, en yakın eksen önce. `slack`: kenardan bu kadar taşan da sayılır. */
  roads(x: number, y: number, slack = 0): Spot[] {
    const out: Spot[] = [];
    for (const [{ tile }, u, v] of this.near(x, y, 1)) {
      look(tile.roadGrid, u, v, (segment) => {
        const line = tile.segmentLine[segment];
        const info = tile.lines[line];
        const [d, t] = foot(tile.segments, segment, u, v);
        if (d > info.half + slack) return;
        const known = out.find((s) => s.tile === tile && s.line === line);
        if (!known) out.push({ tile, line, info, segment, t, d });
        else if (d < known.d) Object.assign(known, { segment, t, d });
      });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  /** En yakın sürülebilir yol; başlangıç ve kurtarma için. */
  nearest(x: number, y: number, rank: number, reach = 1200): (Spot & { x: number; y: number; angle: number }) | null {
    let best: Spot | null = null;
    for (const [{ tile }, u, v] of this.near(x, y, reach)) {
      for (let i = 0; i < tile.segmentLine.length; i++) {
        const info = tile.lines[tile.segmentLine[i]];
        if (info.rank < rank || info.lanes < 1 || info.deck >= 0) continue;
        const [d, t] = foot(tile.segments, i, u, v);
        if (d < (best?.d ?? reach)) best = { tile, line: tile.segmentLine[i], info, segment: i, t, d };
      }
    }
    return best && { ...best, ...this.point(best) };
  }

  /** Yolun üstündeki yer ve yolun yönü. */
  point({ tile, segment, t }: Pick<Spot, "tile" | "segment" | "t">): { x: number; y: number; angle: number } {
    const [ax, ay, bx, by] = tile.segments.subarray(segment * 4, segment * 4 + 4);
    return { x: tile.corner[0] + ax + (bx - ax) * t, y: tile.corner[1] + ay + (by - ay) * t, angle: Math.atan2(by - ay, bx - ax) };
  }

  /** Köprü üstündeki yolun yüksekliği; yoldaki pay `ground.ts`teki çizimle aynı. */
  deck({ info, segment, t }: { info: Line; segment: number; t: number }, x: number, y: number): number {
    if (info.rise) {
      const i = segment - info.first;
      return info.rise[i] + (info.rise[i + 1] - info.rise[i]) * t + 0.02;
    }
    if (info.deck < 0) return 0;
    const z = lift(DECKS[info.deck], x + this.base[0], y + this.base[1]);
    return z > 0.03 ? z + 0.34 : 0;
  }

  /** Kaldırımın ya da refüjün yoldan yüksekliği; yolda 0. */
  kerb(x: number, y: number): number {
    let z = 0;
    for (const [{ tile }, u, v] of this.near(x, y, 0)) if (tile.edges) z = Math.max(z, kerbAt(tile.edges.kerbs, u, v));
    return z;
  }

  floor(x: number, y: number, z: number): { z: number; paved: boolean; bridge: boolean; rough?: number } {
    let [high, paved] = [0, false];
    let pit: number | null = null;
    // En yakın yolun yüzeyi sayılır; kavşakta geniş yol asfaltsa titreme biter.
    let [rough, rank] = [0, -1];
    for (const s of this.roads(x, y, 1.2)) {
      if (s.info.rise && this.past(s, x, y) > 0.4) continue;
      const h = this.deck(s, x, y);
      if (h < -0.03) {
        // Açık alt geçitte yer yoktur, yola inilir; tünelin üstündeki araba ise yerde kalır.
        if (s.d < s.info.half + 0.3 && (!s.info.roof || z < h + 2.6)) pit = pit === null || Math.abs(h - z) < Math.abs(pit - z) ? h : pit;
        continue;
      }
      if (h <= z + 1.6) {
        high = Math.max(high, h);
        paved ||= h > z - 1.6;
        if (s.d < s.info.half && s.info.rank > rank) [rough, rank] = [s.info.stone ? 1 : 0, s.info.rank];
      }
    }
    if (pit !== null && high < 0.03 && z < 1.6) return { z: pit, paved: true, bridge: false };
    // Yerdeyse kaldırımın yüksekliği: bordür 25 santimde tırmanılır.
    const step = high < 0.03 && z < 1.6 ? this.kerb(x, y) : 0;
    return { z: Math.max(high, step), paved: paved || step > 0.05, bridge: high > 1.2, rough: step > 0.05 ? 0.35 : rough };
  }

  /** Nokta yolun ucunun ne kadar ötesinde, metre; oranın yüksekliği devamındaki yolundur. */
  private past({ tile, segment, t }: Spot, x: number, y: number): number {
    if (t > 0 && t < 1) return 0;
    const i = segment * 4;
    const s = tile.segments;
    const [dx, dy] = [s[i + 2] - s[i], s[i + 3] - s[i + 1]];
    const k = t ? i + 2 : i;
    return (((x - tile.corner[0] - s[k]) * dx + (y - tile.corner[1] - s[k + 1]) * dy) / (Math.hypot(dx, dy) || 1)) * (t ? 1 : -1);
  }

  /** Tünelin içi mi; `z` aracın ya da kameranın yüksekliği. */
  roofed(x: number, y: number, z: number): boolean {
    if (z > -0.8) return false;
    return this.roads(x, y, 1).some((s) => s.info.roof && this.deck(s, x, y) < -1.5);
  }

  /** Burası kara mı; karosu inmemiş yer sayılmaz. */
  dry(x: number, y: number): boolean {
    for (const _ of this.near(x, y, 0)) return !this.wet(x, y);
    return false;
  }

  /** Ayağın altı deniz mi; köprüdeyken değil. */
  wet(x: number, y: number): boolean {
    for (const [{ tile }, u, v] of this.near(x, y, 0)) {
      const [cx, cy] = [Math.floor((u / tile.size) * WET), Math.floor((-v / tile.size) * WET)];
      if (tile.wet[Math.min(WET - 1, cy) * WET + Math.min(WET - 1, cx)]) return true;
    }
    return false;
  }

  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number) => void) {
    // Köprüde korkuluk: yolların toplamının dışına çıkılmaz.
    if (z > 1.2 || z < -0.5) {
      const [on] = this.roads(x, y, 12).filter((s) => Math.abs(this.deck(s, x, y) - z) < 2.4).sort((a, b) => a.d - a.info.half - (b.d - b.info.half));
      if (!on) return;
      const over = on.d + r - on.info.half - 0.15;
      if (over <= 0) return;
      const p = this.point(on);
      const d = Math.max(on.d, 0.01);
      hit((p.x - x) / d, (p.y - y) / d, over);
      return;
    }
    // Rampanın toprak dolgusu yandan geçit vermez; yolun kendisinden girilince araba zaten üstündedir.
    for (const s of this.roads(x, y, r + 0.35)) {
      const h = this.deck(s, x, y);
      if (h < z + 1.6 || h > (s.info.rise ? 2.8 : 7.3)) continue;
      const p = this.point(s);
      const d = Math.max(s.d, 0.05);
      hit((x - p.x) / d, (y - p.y) / d, Math.min(0.8, s.info.half + 0.35 + r - s.d));
    }
    const wall = (a: ArrayLike<number>, i: number, u: number, v: number) => {
      const [ax, ay, bx, by] = [a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]];
      const [dx, dy] = [bx - ax, by - ay];
      const l = Math.hypot(dx, dy);
      const t = ((u - ax) * dx + (v - ay) * dy) / (l * l);
      // Halka saat yönünün tersine döner: dışarısı sağdadır.
      const [nx, ny] = [dy / l, -dx / l];
      const out = (u - ax) * nx + (v - ay) * ny;
      if (t >= 0 && t <= 1) {
        if (out < r && out > -1.1) hit(nx, ny, r - out);
        return;
      }
      const [px, py] = t < 0 ? [ax, ay] : [bx, by];
      const d = Math.hypot(u - px, v - py);
      if (d < r && d > 0.01 && out > -0.1) hit((u - px) / d, (v - py) / d, r - d);
    };
    for (const [{ tile }, u, v] of this.near(x, y, 60)) {
      look(tile.wallGrid, u, v, (i) => wall(tile.walls, i, u, v));
      const { posts, edges } = tile;
      if (edges)
        look(edges.railGrid, u, v, (i) => {
          const [d, t] = foot(edges.rails, i, u, v);
          if (d >= r + 0.14 || d < 0.01) return;
          const at = (k: number) => edges.rails[i * 4 + k] + (edges.rails[i * 4 + 2 + k] - edges.rails[i * 4 + k]) * t;
          hit((u - at(0)) / d, (v - at(1)) / d, r + 0.14 - d);
        });
      look(tile.postGrid, u, v, (i) => {
        const [d, t] = foot(posts, i, u, v);
        const car = posts[i * 4] !== posts[i * 4 + 2] || posts[i * 4 + 1] !== posts[i * 4 + 3];
        const thick = car ? 0.86 : 0.2;
        if (d >= r + thick || d < 0.01) return;
        if (this.hidden((posts[i * 4] + posts[i * 4 + 2]) / 2 + tile.corner[0], (posts[i * 4 + 1] + posts[i * 4 + 3]) / 2 + tile.corner[1])) return;
        const [px, py] = [posts[i * 4] + (posts[i * 4 + 2] - posts[i * 4]) * t, posts[i * 4 + 1] + (posts[i * 4 + 3] - posts[i * 4 + 1]) * t];
        hit((u - px) / d, (v - py) / d, r + thick - d);
      });
    }
    for (const f of this.footings) {
      if (Math.hypot(x - f.x, y - f.y) > f.reach + r) continue;
      const [u, v] = [x - f.x, y - f.y];
      let best: [number, number, number] | null = null;
      for (let ix = Math.floor(u - r); ix <= Math.floor(u + r); ix++)
        for (let iy = Math.floor(v - r); iy <= Math.floor(v + r); iy++) {
          if (!f.cells.has(slot(ix, iy))) continue;
          const [dx, dy] = [u - Math.min(ix + 1, Math.max(ix, u)), v - Math.min(iy + 1, Math.max(iy, v))];
          const d = Math.hypot(dx, dy);
          if (d >= r || (best && r - d < best[2])) continue;
          // Yapı yola biniyorsa yol açık kalır.
          if (this.roads(f.x + ix + 0.5, f.y + iy + 0.5, -0.2).some((s) => s.info.rank > 1)) continue;
          best = d > 0.01 ? [dx / d, dy / d, r - d] : [u / Math.hypot(u, v), v / Math.hypot(u, v), r];
        }
      if (best) hit(...best);
    }
  }

  /** Duvar, bakışı kesiyor mu: kameranın gidebileceği oran, 0..1. */
  sight(x0: number, y0: number, x1: number, y1: number): number {
    let free = 1;
    const [dx, dy] = [x1 - x0, y1 - y0];
    const cross = (a: ArrayLike<number>, i: number, ox: number, oy: number) => {
      const [ax, ay] = [a[i * 4] + ox - x0, a[i * 4 + 1] + oy - y0];
      const [ex, ey] = [a[i * 4 + 2] - a[i * 4], a[i * 4 + 3] - a[i * 4 + 1]];
      const k = dx * ey - dy * ex;
      if (Math.abs(k) < 1e-6) return;
      const t = (ax * ey - ay * ex) / k;
      const u = (ax * dy - ay * dx) / k;
      if (t > 0 && t < free && u >= 0 && u <= 1) free = t;
    };
    for (const [{ tile }, u, v] of this.near(x0, y0, 30)) {
      const seen = new Set<number>();
      for (const k of [0, 0.5, 1]) look(tile.wallGrid, u + dx * k, v + dy * k, (i) => seen.add(i));
      for (const i of seen) cross(tile.walls, i, tile.corner[0], tile.corner[1]);
    }
    for (const f of this.footings) {
      if (Math.hypot(x0 - f.x, y0 - f.y) > f.reach + 20) continue;
      const n = Math.ceil(Math.hypot(dx, dy));
      for (let i = 1; i <= n && i / n < free; i++) if (f.cells.has(slot(Math.floor(x0 + (dx * i) / n - f.x), Math.floor(y0 + (dy * i) / n - f.y)))) free = (i - 1) / n;
    }
    return free;
  }

  lagoon(land: Land): HTMLCanvasElement {
    if (land.lagoon) return land.lagoon;
    const n = 128;
    const paper = document.createElement("canvas");
    paper.width = paper.height = n;
    const pen = paper.getContext("2d")!;
    const image = pen.createImageData(n, n);
    const step = WET / n;
    for (let i = 0; i < n * n; i++) if (land.tile.wet[Math.floor(i / n) * step * WET + (i % n) * step]) image.data.set([94, 158, 178, 255], i * 4);
    pen.putImageData(image, 0, 0);
    return (land.lagoon = paper);
  }

  /** Üstünde gidilen yolun adı ve en yakın mahalle. */
  address(x: number, y: number): { street: string; quarter: string } {
    let [street, best] = ["", 16];
    let [quarter, near] = ["", 1600];
    for (const [{ tile }, u, v] of this.near(x, y, 900)) {
      for (const p of tile.places) {
        const d = Math.hypot(p.x - u, p.y - v);
        if (d < near) [quarter, near] = [p.name, d];
      }
      if (u < -20 || v > 20 || u > tile.size + 20 || v < -tile.size - 20) continue;
      for (let i = 0; i < tile.nameOf.length; i++) {
        const d = foot(tile.nameSegments, i, u, v)[0];
        if (d < best) [street, best] = [tile.names[tile.nameOf[i]], d];
      }
    }
    return { street, quarter };
  }
}
