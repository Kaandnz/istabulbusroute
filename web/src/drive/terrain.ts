/** İnen karoların üstünde "burada ne var" soruları: yol, duvar, su, sokak adı. */
import { DECKS, lift } from "./decks";
import { foot, type GroundTile, type Line, WET } from "./ground";
import { look } from "./grid";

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
/** Kendi modelimiz olan yapının tabanı. */
export interface Footing {
  x: number;
  y: number;
  /** Dört kenar: x0, y0, x1, y1... */
  walls: number[];
  reach: number;
}

export class Terrain {
  readonly tiles = new Map<string, Land>();
  footings: Footing[] = [];

  /** `base`: sıfır noktasının sahnedeki yeri; köprüler sahne metresiyle tanımlı. */
  constructor(readonly base: [number, number]) {}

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
        if (info.rank < rank || info.deck >= 0) continue;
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
  deck(info: Line, x: number, y: number): number {
    if (info.deck < 0) return 0;
    const z = lift(DECKS[info.deck], x + this.base[0], y + this.base[1]);
    return z > 0.03 ? z + 0.34 : 0;
  }

  floor(x: number, y: number, z: number): { z: number; paved: boolean; bridge: boolean } {
    let [high, paved] = [0, false];
    for (const s of this.roads(x, y, 1.2)) {
      const h = this.deck(s.info, x, y);
      if (h <= z + 1.6) {
        high = Math.max(high, h);
        paved ||= h > z - 1.6;
      }
    }
    return { z: high, paved, bridge: high > 1.2 };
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
    if (z > 1.2) {
      const [on] = this.roads(x, y, 12).filter((s) => Math.abs(this.deck(s.info, x, y) - z) < 3).sort((a, b) => a.d - a.info.half - (b.d - b.info.half));
      if (!on) return;
      const over = on.d + r - on.info.half - 0.15;
      if (over <= 0) return;
      const p = this.point(on);
      const d = Math.max(on.d, 0.01);
      hit((p.x - x) / d, (p.y - y) / d, over);
      return;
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
        if (out < r && out > -1.6) hit(nx, ny, r - out);
        return;
      }
      const [px, py] = t < 0 ? [ax, ay] : [bx, by];
      const d = Math.hypot(u - px, v - py);
      if (d < r && d > 0.01 && out > -0.1) hit((u - px) / d, (v - py) / d, r - d);
    };
    for (const [{ tile }, u, v] of this.near(x, y, 60)) {
      look(tile.wallGrid, u, v, (i) => wall(tile.walls, i, u, v));
      const { posts } = tile;
      look(tile.postGrid, u, v, (i) => {
        const [d, t] = foot(posts, i, u, v);
        const car = posts[i * 4] !== posts[i * 4 + 2] || posts[i * 4 + 1] !== posts[i * 4 + 3];
        const thick = car ? 0.86 : 0.2;
        if (d >= r + thick || d < 0.01) return;
        const [px, py] = [posts[i * 4] + (posts[i * 4 + 2] - posts[i * 4]) * t, posts[i * 4 + 1] + (posts[i * 4 + 3] - posts[i * 4 + 1]) * t];
        hit((u - px) / d, (v - py) / d, r + thick - d);
      });
    }
    for (const f of this.footings) if (Math.hypot(x - f.x, y - f.y) < f.reach) for (let i = 0; i < f.walls.length / 4; i++) wall(f.walls, i, x, y);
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
    for (const f of this.footings) if (Math.hypot(x0 - f.x, y0 - f.y) < f.reach + 20) for (let i = 0; i < f.walls.length / 4; i++) cross(f.walls, i, 0, 0);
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
