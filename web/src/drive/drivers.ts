/**
 * Trafikteki sürücüler. Her araba önündeki yolu baştan çizer: şeridinin ortası, kavşakta yumuşak bir kavis. İki dingili
 * bu çizginin üstünde yürür; yana kayamaz, burnu dönüşle birlikte döner. Hızını önündekine, virajına, ışığa ve
 * yolu kesişene göre ayarlar. Three.js gerektirmez.
 */
import type { GroundTile, Line } from "./ground.ts";
import { lightAt, signal } from "./signals.ts";
import type { Terrain } from "./terrain.ts";

/** Çizilen yolun noktası; `s` yolun başından metre, `v` buradan geçilebilecek hız. */
export interface Node {
  x: number;
  y: number;
  z: number;
  s: number;
  v: number;
}
/** Yolun bir sokağa düşen bölümü. */
interface Leg {
  tile: GroundTile;
  line: number;
  dir: 1 | -1;
  /** Sağdan kaçıncı şerit. */
  lane: number;
  from: number;
  to: number;
  /** Yol bitmeden sapacaksa, kavşağa varan parça. */
  exit?: number;
}
interface Halt {
  s: number;
  angle: number;
}
export interface Kind {
  length: number;
  width: number;
  base: number;
  wheel: number;
  /** Ağır araç yavaş kalkar, geniş döner. */
  heavy: boolean;
}
export interface Driver extends Kind {
  born: number;
  nodes: Node[];
  legs: Leg[];
  halts: Halt[];
  /** Yol burada bitiyor; ötesi yok. */
  ended: boolean;
  s: number;
  speed: number;
  accel: number;
  /** Kendi temposu: kimi ağır, kimi aceleci. */
  eager: number;
  x: number;
  y: number;
  z: number;
  angle: number;
  pitch: number;
  /** Gövdenin yatması ve burnun dalması, tekerleğin dönüşü ve direksiyonu, radyan. */
  lean: number;
  nod: number;
  roll: number;
  steer: number;
  /** Fren lambası 0..1; sinyal: -1 sağ, 1 sol. */
  stop: number;
  blink: number;
  /** Çarpılınca: kayma hızı, savrulma ve bekleme. */
  push: { x: number; y: number; vx: number; vy: number; turn: number };
  stun: number;
  /** Kırmızıda ya da kırmızının sırasında. */
  held: boolean;
  /** Önü kapalı beklediği süre, son şerit değişiminden bu yana geçen süre. */
  stuck: number;
  rested: number;
  /** Yolunu kesen duran engelin uzaklığı; yoksa sonsuz. */
  blocked: number;
}
/** Yoldaki herhangi bir şey: öteki arabalar ve sürücünün kendisi. */
interface Body {
  x: number;
  y: number;
  z: number;
  angle: number;
  speed: number;
  length: number;
  width: number;
}

const STEP = 2;
const AHEAD = 70;
const SEE = 46;
const bend = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (k: number) => k * k * (3 - 2 * k);
type Spot = [x: number, y: number, z: number];

/** Bu yöndeki şerit sayısı ve genişliği. */
const lanesOf = (info: Line) => {
  const count = info.oneway ? Math.max(1, info.lanes) : Math.max(1, Math.floor(info.lanes / 2));
  return { count, wide: (info.oneway ? info.half * 2 : info.half) / count };
};
/** Şeridin ortasının yol ekseninden sağa uzaklığı. */
const sideOf = (info: Line, lane: number) => {
  const { count, wide } = lanesOf(info);
  const side = info.half - (Math.min(lane, count - 1) + 0.5) * wide;
  return info.oneway ? side : Math.min(info.half - 1.05, side);
};

/** Çizginin bir şeridi, gidiş yönünde; `from`: başlanacak parça ve oradaki pay. */
function laneLine(terrain: Terrain, tile: GroundTile, line: number, dir: 1 | -1, lane: number, from?: { segment: number; t: number }, exit?: number): Spot[] {
  const info = tile.lines[line];
  const g = tile.segments;
  const [cx, cy] = tile.corner;
  const [first, last] = [info.first, info.first + info.count - 1];
  const axis: Spot[] = [];
  const add = (segment: number, t: number) => {
    const i = segment * 4;
    const [x, y] = [cx + g[i] + (g[i + 2] - g[i]) * t, cy + g[i + 1] + (g[i + 3] - g[i + 1]) * t];
    const p = axis[axis.length - 1];
    if (!p || Math.hypot(p[0] - x, p[1] - y) > 0.05) axis.push([x, y, terrain.deck({ info, segment, t }, x, y)]);
  };
  const start = from ?? { segment: dir > 0 ? first : last, t: dir > 0 ? 0 : 1 };
  add(start.segment, start.t);
  for (let k = start.segment; k >= first && k <= last; k += dir) {
    add(k, dir > 0 ? 1 : 0);
    if (k === exit) break;
  }
  const side = sideOf(info, lane);
  return axis.map(([x, y, z], i): Spot => {
    const [a, b] = [axis[Math.max(0, i - 1)], axis[Math.min(axis.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [x + ((b[1] - a[1]) / l) * side, y - ((b[0] - a[0]) / l) * side, z];
  });
}
/** Yol boyunca geçilecek kavşaklardan birinde sapmaya karar verir. @returns kavşağa varan parça; düz gidecekse boş */
function exitOf(terrain: Terrain, tile: GroundTile, line: number, dir: 1 | -1, segment: number, random: () => number): number | undefined {
  const info = tile.lines[line];
  const g = tile.segments;
  const last = dir > 0 ? info.first + info.count - 1 : info.first;
  let gone = 0;
  for (let k = segment; k !== last; k += dir) {
    const i = k * 4;
    gone += Math.hypot(g[i + 2] - g[i], g[i + 3] - g[i + 1]);
    if (gone < 28) continue;
    const j = dir > 0 ? i + 2 : i;
    const angle = Math.atan2(g[i + 3] - g[i + 1], g[i + 2] - g[i]);
    for (const r of terrain.roads(tile.corner[0] + g[j], tile.corner[1] + g[j + 1], 0)) {
      if (r.d > 1.2 || (r.tile === tile && r.line === line) || r.info.rank < 2 || r.info.lanes < 1) continue;
      if (Math.abs(Math.sin(terrain.point(r).angle - angle)) < 0.55) continue;
      // Ana yoldan ara sokağa az, denk yola daha çok sapılır.
      if (random() < (r.info.rank < info.rank - 1 ? 0.1 : r.info.rank < info.rank ? 0.18 : 0.3)) return k;
      break;
    }
  }
  return undefined;
}
const lengthOf = (line: Spot[]) => line.reduce((sum, p, i) => (i ? sum + Math.hypot(p[0] - line[i - 1][0], p[1] - line[i - 1][1]) : 0), 0);
/** Çizginin başından `cut` metre atar. */
function trim(line: Spot[], cut: number): Spot[] {
  let left = cut;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left < l) {
      const k = left / l;
      return [[a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k], ...line.slice(i)];
    }
    left -= l;
  }
  return line.slice(-1);
}
/** İki noktayı yönleriyle bağlayan kavis; uçlar dâhil değil. */
function curve(a: Spot, ta: number, b: Spot, tb: number): Spot[] {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const c = d * (0.34 + 0.08 * Math.min(1, Math.abs(bend(tb - ta))));
  const [px, py, qx, qy] = [a[0] + Math.cos(ta) * c, a[1] + Math.sin(ta) * c, b[0] - Math.cos(tb) * c, b[1] - Math.sin(tb) * c];
  const n = Math.max(2, Math.ceil(d / 1.2));
  return Array.from({ length: n - 1 }, (_, i): Spot => {
    const k = (i + 1) / n;
    const m = 1 - k;
    const [w0, w1, w2, w3] = [m * m * m, 3 * m * m * k, 3 * m * k * k, k * k * k];
    return [a[0] * w0 + px * w1 + qx * w2 + b[0] * w3, a[1] * w0 + py * w1 + qy * w2 + b[1] * w3, a[2] + (b[2] - a[2]) * k];
  });
}

export class Fleet {
  readonly drivers: Driver[] = [];
  /** Gece yarısından sonra ışıklar sarı yanar, kimse beklemez. */
  night = false;
  time = 0;
  private count = 0;
  private random: () => number;
  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** Arabayı bir yolun üstüne koyar. */
  add(terrain: Terrain, kind: Kind, tile: GroundTile, line: number, dir: 1 | -1, segment: number, t: number): Driver | null {
    const info = tile.lines[line];
    const { count } = lanesOf(info);
    // Ağır araç sağdan gider.
    const lane = kind.heavy ? 0 : Math.floor(this.random() * count);
    const d: Driver = {
      ...kind, born: ++this.count, nodes: [], legs: [], halts: [], ended: false, s: 0, speed: 0, accel: 0, eager: 0.82 + this.random() * 0.3,
      x: 0, y: 0, z: 0, angle: 0, pitch: 0, lean: 0, nod: 0, roll: 0, steer: 0, stop: 0, blink: 0,
      push: { x: 0, y: 0, vx: 0, vy: 0, turn: 0 }, stun: 0, held: false, stuck: 0, rested: 0, blocked: Infinity,
    }; // prettier-ignore
    const exit = exitOf(terrain, tile, line, dir, segment, this.random);
    const own = laneLine(terrain, tile, line, dir, lane, { segment, t }, exit);
    if (own.length < 2) return null;
    this.lay(d, own);
    this.smooth(d, 1);
    this.enter(d, tile, line, dir, lane, 0, exit);
    this.pace(d, 1);
    this.extend(d, terrain);
    d.s = kind.length / 2;
    if (d.nodes.length < 3 || d.nodes[d.nodes.length - 1].s < kind.length + 6) return null;
    this.settle(d, 0);
    d.speed = Math.min(info.speed * d.eager, this.limit(d)) * 0.8;
    this.drivers.push(d);
    return d;
  }

  /** Noktaları yolun ucuna ekler, ikişer metre aralıkla. */
  private lay(d: Driver, line: Spot[]) {
    const { nodes } = d;
    for (const [x, y, z] of line) {
      const p = nodes[nodes.length - 1];
      if (!p) {
        nodes.push({ x, y, z, s: 0, v: 99 });
        continue;
      }
      const l = Math.hypot(x - p.x, y - p.y);
      if (l < 0.25) continue;
      const n = Math.max(1, Math.round(l / STEP));
      for (let i = 1; i <= n; i++) nodes.push({ x: p.x + ((x - p.x) * i) / n, y: p.y + ((y - p.y) * i) / n, z: p.z + ((z - p.z) * i) / n, s: p.s + (l * i) / n, v: 99 });
    }
  }
  private enter(d: Driver, tile: GroundTile, line: number, dir: 1 | -1, lane: number, from: number, exit?: number) {
    const to = d.nodes[d.nodes.length - 1].s;
    d.legs.push({ tile, line, dir, lane, from, to, exit });
    if (exit !== undefined) return;
    const info = tile.lines[line];
    const room = lightAt(tile, line * 2 + (dir > 0 ? 1 : 0));
    if (room !== undefined) {
      const g = tile.segments;
      const i = (dir > 0 ? info.first + info.count - 1 : info.first) * 4;
      const angle = Math.atan2(g[i + 3] - g[i + 1], g[i + 2] - g[i]) + (dir > 0 ? 0 : Math.PI);
      const s = to - room - 6;
      if (s > from) d.halts.push({ s, angle });
    }
  }
  private heading(d: Driver, i: number): number {
    const { nodes } = d;
    const [a, b] = [nodes[Math.max(0, i - 1)], nodes[Math.min(nodes.length - 1, i + 1)]];
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  /** Önündeki yol kısaldıysa kavşakta bir yön seçer ve kavisi çizer. */
  private extend(d: Driver, terrain: Terrain) {
    const { nodes, legs } = d;
    for (let guard = 0; guard < 6 && !d.ended && nodes[nodes.length - 1].s - d.s < AHEAD; guard++) {
      const leg = legs[legs.length - 1];
      const info = leg.tile.lines[leg.line];
      const g = leg.tile.segments;
      const i = (leg.exit ?? (leg.dir > 0 ? info.first + info.count - 1 : info.first)) * 4;
      const [x, y] = [leg.tile.corner[0] + g[i + (leg.dir > 0 ? 2 : 0)], leg.tile.corner[1] + g[i + (leg.dir > 0 ? 3 : 1)]];
      const angle = Math.atan2(g[i + 3] - g[i + 1], g[i + 2] - g[i]) + (leg.dir > 0 ? 0 : Math.PI);
      const options: { weight: number; swing: number; tile: GroundTile; line: number; dir: 1 | -1; segment: number; t: number }[] = [];
      for (const r of terrain.roads(x, y, 0)) {
        if (r.d > 3 || (r.tile === leg.tile && r.line === leg.line) || r.info.rank < 2 || r.info.lanes < 1) continue;
        const at = terrain.point(r);
        const m = r.segment * 4;
        const long = Math.hypot(r.tile.segments[m + 2] - r.tile.segments[m], r.tile.segments[m + 3] - r.tile.segments[m + 1]);
        for (const dir of r.info.oneway ? ([1] as const) : ([1, -1] as const)) {
          const last = dir > 0 ? r.info.first + r.info.count - 1 : r.info.first;
          if (r.segment === last && (dir > 0 ? 1 - r.t : r.t) * long < 1.5) continue;
          const swing = bend((dir > 0 ? at.angle : at.angle + Math.PI) - angle);
          if (Math.abs(swing) > (d.heavy ? 1.9 : 2.2) || (leg.exit !== undefined && Math.abs(swing) < 0.4)) continue;
          options.push({ weight: (Math.cos(swing) + 1.25) ** 2 * r.info.rank, swing, tile: r.tile, line: r.line, dir, segment: r.segment, t: r.t });
        }
      }
      let roll = this.random() * options.reduce((sum, o) => sum + o.weight, 0);
      const pick = options.find((o) => (roll -= o.weight) <= 0) ?? options[options.length - 1];
      if (!pick) {
        d.ended = true;
        break;
      }
      const next = pick.tile.lines[pick.line];
      const { count } = lanesOf(next);
      // Sağa dönen sağ şeride, sola dönen sola girer; düz giden şeridini korur.
      const lane = pick.swing < -0.5 ? 0 : pick.swing > 0.5 ? count - 1 : Math.min(leg.lane, count - 1);
      const exit = exitOf(terrain, pick.tile, pick.line, pick.dir, pick.segment, this.random);
      let way = laneLine(terrain, pick.tile, pick.line, pick.dir, lane, pick, exit);
      if (way.length < 2) {
        d.ended = true;
        break;
      }
      // Kavşağın içi kavise bırakılır: iki yolun ucu kısalır, arası yay olur.
      const sharp = Math.min(1, Math.abs(pick.swing) / 0.9);
      const spare = nodes[nodes.length - 1].s - Math.max(leg.from, d.s + d.length / 2 + 1);
      const back = clamp((2 + (next.half + 1.5) * sharp) * (d.heavy ? 1.35 : 1), 0, Math.max(0, spare * 0.8));
      const on = clamp((2 + (info.half + 1.5) * sharp) * (d.heavy ? 1.35 : 1), 0, lengthOf(way) * 0.6);
      const end = nodes[nodes.length - 1].s - back;
      while (nodes.length > 2 && nodes[nodes.length - 1].s > end) nodes.pop();
      way = trim(way, on);
      if (way.length < 2) {
        d.ended = true;
        break;
      }
      const tail = nodes[nodes.length - 1];
      const from = nodes.length;
      const [ta, tb] = [this.heading(d, from - 1), Math.atan2(way[1][1] - way[0][1], way[1][0] - way[0][0])];
      this.lay(d, [...curve([tail.x, tail.y, tail.z], ta, way[0], tb), ...way]);
      this.smooth(d, from);
      this.enter(d, pick.tile, pick.line, pick.dir, lane, tail.s, exit);
      this.pace(d, Math.max(1, from - 3));
    }
  }
  /** Haritadaki sert köşeleri yuvarlar: araba kırık çizgi üstünde dönemez. */
  private smooth(d: Driver, from: number) {
    const { nodes } = d;
    for (let pass = 0; pass < 6; pass++) {
      const old = nodes.slice(from - 1).map((n) => [n.x, n.y]);
      for (let i = Math.max(1, from); i < nodes.length - 1; i++) {
        const k = i - from + 1;
        if (!old[k - 1] || !old[k + 1]) continue;
        nodes[i].x = (old[k - 1][0] + old[k][0] * 2 + old[k + 1][0]) / 4;
        nodes[i].y = (old[k - 1][1] + old[k][1] * 2 + old[k + 1][1]) / 4;
      }
    }
    for (let i = Math.max(1, from); i < nodes.length; i++) nodes[i].s = nodes[i - 1].s + Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].y - nodes[i - 1].y);
  }
  /** Noktalardan geçilebilecek hız: virajın yarıçapından. */
  private pace(d: Driver, from: number) {
    const { nodes } = d;
    for (let i = Math.max(2, from); i < nodes.length - 2; i++) {
      const [a, b, c] = [nodes[i - 2], nodes[i], nodes[i + 2]];
      const turn = Math.abs(bend(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)));
      b.v = Math.max(2.4, Math.sqrt((d.heavy ? 1.5 : 2.3) / Math.max(turn / ((c.s - a.s) / 2), 1e-4)));
    }
  }

  private index(d: Driver, s: number): number {
    const { nodes } = d;
    let [lo, hi] = [0, nodes.length - 1];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (nodes[mid].s <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  /** Çizilen yolun `s` metresindeki nokta. */
  at(d: Driver, s: number): Spot {
    const i = this.index(d, s);
    const [a, b] = [d.nodes[i], d.nodes[Math.min(d.nodes.length - 1, i + 1)]];
    const k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
    return [a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k];
  }
  /** Gövdeyi iki dingilinden yola oturtur. */
  private settle(d: Driver, dt: number) {
    const half = d.base / 2;
    const [front, rear] = [this.at(d, d.s + half), this.at(d, d.s - half)];
    const l = Math.hypot(front[0] - rear[0], front[1] - rear[1]) || 1;
    const angle = Math.atan2(front[1] - rear[1], front[0] - rear[0]);
    const tip = this.at(d, d.s + half + 1.5);
    d.steer += (clamp(bend(Math.atan2(tip[1] - front[1], tip[0] - front[0]) - angle), -0.55, 0.55) - d.steer) * (dt ? 1 - Math.exp(-dt * 9) : 1);
    d.angle = angle + d.push.turn;
    d.x = (front[0] + rear[0]) / 2 + d.push.x;
    d.y = (front[1] + rear[1]) / 2 + d.push.y;
    d.z = (front[2] + rear[2]) / 2;
    d.pitch = Math.atan((front[2] - rear[2]) / l);
  }

  /** Yolun ve virajların izin verdiği hız. */
  private limit(d: Driver): number {
    const leg = d.legs.find((l) => l.to > d.s) ?? d.legs[d.legs.length - 1];
    let v = leg.tile.lines[leg.line].speed * d.eager * (d.heavy ? 0.82 : 1);
    for (let i = this.index(d, d.s); i < d.nodes.length; i++) {
      const { s, v: own } = d.nodes[i];
      const far = Math.max(0, s - d.s - 1);
      if (far > 45) break;
      v = Math.min(v, Math.sqrt(own * own + 2 * 1.9 * far));
    }
    return v;
  }

  step(dt: number, terrain: Terrain, player: (Body & { heading?: number }) | null) {
    if (!(dt > 0)) return;
    if (dt <= 0) return;
    const { drivers } = this;
    for (const d of drivers) this.think(dt, d, terrain, player);
    for (const d of drivers) this.move(dt, d);
  }

  /** Önündekine göre ivme (Akıllı Sürücü Modeli): boşluk hıza göre açılır, fren yumuşak başlar. */
  private follow(d: Driver, want: number, gap: number, lead: number): number {
    const most = d.heavy ? 1 : 1.9;
    const need = 2 + Math.max(0, d.speed * 1.15 + (d.speed * (d.speed - lead)) / (2 * Math.sqrt(most * 2.4)));
    return most * (1 - (d.speed / Math.max(want, 0.1)) ** 4 - (need / Math.max(gap, 0.25)) ** 2);
  }

  private think(dt: number, d: Driver, terrain: Terrain, player: Body | null) {
    d.rested += dt;
    if (d.stun > 0) {
      d.stun -= dt;
      if (d.stun <= 0) this.rejoin(d);
      d.accel = -6;
      return;
    }
    this.extend(d, terrain);
    // Geride kalan yol atılır.
    if (d.s > 60) {
      const keep = this.index(d, d.s - 14);
      if (keep > 20) d.nodes.splice(0, keep);
      d.legs = d.legs.filter((l) => l.to > d.s - 14 || l === d.legs[d.legs.length - 1]);
      d.halts = d.halts.filter((h) => h.s > d.s - 4);
    }
    const want = this.limit(d);
    let accel = d.speed > want ? clamp((want - d.speed) * 1.3, -4, 0) : (d.heavy ? 1 : 1.9) * (1 - (d.speed / Math.max(want, 0.1)) ** 4);
    const nose = d.s + d.length / 2;
    const answer = (gap: number, lead: number) => (accel = Math.min(accel, this.follow(d, want, gap, lead)));
    if (d.ended) answer(d.nodes[d.nodes.length - 1].s - nose, 0);

    // Işık: yetişemeyeceği sarıda da durur.
    let red = Infinity;
    if (!this.night)
      for (const h of d.halts) {
        const left = h.s - nose;
        if (left < -1.5 || left > SEE) continue;
        const now = signal(h.angle, this.time, false);
        if (now === "green" || (now === "amber" && left < (d.speed * d.speed) / 5.5)) continue;
        red = Math.min(red, Math.max(0.3, left + 1.6));
      }
    if (red < Infinity) answer(red, 0);

    // Önündeki engel: çizdiği yolun üstünde kim varsa
    const eyes: Spot[] = [];
    const reach = Math.min(SEE, 14 + d.speed * 2.6);
    for (let k = 0; k <= reach; k += 1.6) eyes.push(this.at(d, nose + k));
    let [gap, lead, queue] = [Infinity, 0, false];
    let front: Body | null = null;
    const look = (o: Body, waits: boolean) => {
      const far = Math.hypot(o.x - d.x, o.y - d.y);
      if (far > reach + 12 || Math.abs(o.z - d.z) > 3) return;
      const [c, s] = [Math.cos(o.angle), Math.sin(o.angle)];
      for (let k = 0; k < eyes.length; k++) {
        const room = k * 1.6;
        if (room >= gap) return;
        const [dx, dy] = [eyes[k][0] - o.x, eyes[k][1] - o.y];
        const [along, aside] = [Math.max(0, Math.abs(dx * c + dy * s) - o.length / 2), Math.max(0, Math.abs(-dx * s + dy * c) - o.width / 2)];
        // Karşıdan gelenle dar sokakta sıyrılarak geçilir.
        const facing = Math.cos(o.angle - d.angle) < -0.6;
        if (Math.hypot(along, aside) > d.width / 2 + (facing ? 0.02 : 0.28)) continue;
        const next = eyes[Math.min(eyes.length - 1, k + 1)];
        const way = next === eyes[k] ? d.angle : Math.atan2(next[1] - eyes[k][1], next[0] - eyes[k][0]);
        [gap, lead, queue, front] = [Math.max(0.2, room - 0.4), Math.max(0, o.speed * Math.cos(o.angle - way)), waits, o];
        return;
      }
    };
    for (const o of this.drivers) if (o !== d) look(o, o.held);
    if (player) look(player, false);
    if (gap < Infinity) answer(gap, lead);
    d.held = red < 30 || (queue && gap < 9);

    // Kesişen yollar: ikisi aynı anda aynı yere varacaksa önceliği olmayan yavaşlar.
    const cross = this.crossing(d, nose);
    if (cross < gap) answer(cross, 0);

    d.blocked = front && gap < 9 && (front as Body).speed < 0.4 && !d.held ? gap : Infinity;
    d.stuck = d.speed < 0.5 && !d.held ? d.stuck + dt : Math.max(0, d.stuck - dt * 2);
    if (d.rested > 2.5) this.overtake(d, terrain, player, gap, lead, want);

    // Ayak pedala birden basmaz; yalnız tehlikede sert frenler.
    const goal = clamp(accel, -8, 2.4);
    d.accel += clamp(goal - d.accel, -(goal < -4 ? 40 : 12) * dt, 5 * dt);
  }

  /** Dönüşte mi; dönen, düz gidene yol verir. */
  private turning(d: Driver): number {
    const [a, b] = [this.at(d, d.s), this.at(d, d.s + 3)];
    const [p, q] = [this.at(d, d.s + 19), this.at(d, d.s + 22)];
    return bend(Math.atan2(q[1] - p[1], q[0] - p[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]));
  }
  private rankOf(d: Driver): number {
    const leg = d.legs.find((l) => l.to > d.s) ?? d.legs[d.legs.length - 1];
    return leg.tile.lines[leg.line].rank;
  }
  /** @returns yol verilecek kesişmeye kalan yol, metre; yoksa sonsuz */
  private crossing(d: Driver, nose: number): number {
    let room = Infinity;
    for (const o of this.drivers) {
      // Zaten bekleyen araba geçmeyecektir; onu beklemek iki yanı da kilitler.
      if (o === d || o.held || o.stun > 0 || (o.speed < 0.3 && o.stuck > 1.5) || Math.abs(o.z - d.z) > 2.5) continue;
      const [dx, dy] = [o.x - d.x, o.y - d.y];
      if (dx * dx + dy * dy > 42 * 42 || Math.abs(Math.sin(o.angle - d.angle)) < 0.3) continue;
      const [mine, theirs] = [Math.max(d.speed, 3), Math.max(o.speed, 2.2)];
      for (let t = 0.4; t <= 3.2; t += 0.4) {
        const p = this.at(d, d.s + mine * t);
        let meets = false;
        for (const k of [t - 0.5, t, t + 0.6]) {
          const q = this.at(o, o.s + theirs * Math.max(0, k));
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < (d.width + o.width) / 2 + 1.1) meets = true;
        }
        if (!meets) continue;
        const left = d.s + mine * t - nose - 3.4;
        const [a, b] = [this.rankOf(d), this.rankOf(o)];
        const [i, j] = [Math.abs(this.turning(d)) > 0.5, Math.abs(this.turning(o)) > 0.5];
        // Önce büyük yol, sonra düz giden, sonra sağdan gelen, en son ilk gelen
        const right = Math.sin(o.angle - d.angle) > 0;
        const yields = a !== b ? a < b : i !== j ? i : d.stuck > 3 || o.stuck > 3 ? d.born > o.born : right;
        // Kavşağın içindeyken durmaz, geçer; yalnız öteki hızla önüne kırıyorsa frene basar.
        if (yields && (left > -1 || (o.speed > 2 && mine * t > d.length * 0.3))) room = Math.min(room, Math.max(0.3, left));
        break;
      }
    }
    return room;
  }

  /** Önü yavaşsa yan şeride, kapalıysa çevresinden geçer. */
  private overtake(d: Driver, terrain: Terrain, player: Body | null, gap: number, lead: number, want: number) {
    const leg = d.legs.find((l) => l.to > d.s);
    if (!leg || d.held) return;
    const info = leg.tile.lines[leg.line];
    const { count, wide } = lanesOf(info);
    const left = leg.to - d.s;
    const slow = gap < 30 && lead < want * 0.84 && want > 5;
    if (count > 1 && slow && left > 48 && d.speed > 1.5) {
      for (const lane of d.heavy ? [] : [leg.lane + 1, leg.lane - 1]) {
        if (lane < 0 || lane >= count) continue;
        // Pozitif: sola
        const by = (lane - leg.lane) * wide;
        if (!this.clear(d, player, by, -9 - d.speed * 0.5, 12 + d.speed * 1.3)) continue;
        this.change(d, terrain, leg, lane);
        return;
      }
    }
    // Duran engelin çevresinden, karşısı boşsa yavaşça dolanır.
    if (d.blocked < 9 && d.stuck > 2.2 && gap > 1) {
      const need = d.blocked + d.length + 9;
      if (left < need + 6) return;
      for (const by of [2.7, -2.4]) {
        const side = sideOf(info, leg.lane) - by;
        if (Math.abs(side) > info.half - 0.7) continue;
        if (!this.clear(d, player, by, 2, need + 22, true)) continue;
        this.swerve(d, by, d.s + d.base / 2 + 0.8, d.s + d.length / 2 + need);
        d.rested = 0;
        return;
      }
    }
  }
  /** Yolun `by` metre solu, `from`..`to` arasında boş mu. */
  private clear(d: Driver, player: Body | null, by: number, from: number, to: number, both = false): boolean {
    const spots: Spot[] = [];
    for (let k = from; k <= to; k += 2.5) {
      const s = Math.max(d.nodes[0].s, d.s + k);
      const [a, b] = [this.at(d, s), this.at(d, s + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      spots.push([a[0] - ((b[1] - a[1]) / l) * by, a[1] + ((b[0] - a[0]) / l) * by, a[2]]);
    }
    const free = (o: Body) => {
      if (Math.hypot(o.x - d.x, o.y - d.y) > Math.abs(to) + 30 || Math.abs(o.z - d.z) > 3) return true;
      // Karşıdan gelen, varana dek yaklaşacaktır.
      const facing = Math.cos(o.angle - d.angle) < -0.5;
      const [c, s] = [Math.cos(o.angle), Math.sin(o.angle)];
      const grow = facing && both ? o.speed * 3 : 0;
      return !spots.some(([x, y]) => {
        const [dx, dy] = [x - o.x, y - o.y];
        const along = dx * c + dy * s;
        return Math.abs(-dx * s + dy * c) < (o.width + d.width) / 2 + 0.25 && along < o.length / 2 + 1 + grow && along > -o.length / 2 - 1;
      });
    };
    return this.drivers.every((o) => o === d || free(o)) && (!player || free(player));
  }
  /** Şerit değiştirir: yeni şeride uzun bir S ile geçer, gerisini baştan çizer. */
  private change(d: Driver, terrain: Terrain, leg: Leg, lane: number) {
    const long = clamp(14 + d.speed * 1.7, 18, 40);
    const start = d.s + d.length / 2 + 1;
    const line = laneLine(terrain, leg.tile, leg.line, leg.dir, lane, undefined, leg.exit);
    // Yeni şeridin, S'nin biteceği yerden sonrası
    const goal = this.at(d, start + long);
    let [best, at, gone, sum] = [Infinity, 0, 0, 0];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(dx, dy) || 1;
      const t = clamp(((goal[0] - a[0]) * dx + (goal[1] - a[1]) * dy) / (l * l), 0, 1);
      const off = Math.hypot(a[0] + dx * t - goal[0], a[1] + dy * t - goal[1]);
      if (off < best) [best, at] = [off, sum + l * t];
      sum += l;
    }
    gone = sum - at;
    if (best > 6 || gone < 8) return;
    const rest = trim(line, at);
    const cut = this.index(d, start) + 1;
    const ta = this.heading(d, cut - 1);
    d.nodes.length = cut;
    const tail = d.nodes[cut - 1];
    const tb = Math.atan2(rest[1][1] - rest[0][1], rest[1][0] - rest[0][0]);
    this.lay(d, [...curve([tail.x, tail.y, tail.z], ta, rest[0], tb), ...rest]);
    this.smooth(d, cut);
    d.legs = d.legs.slice(0, d.legs.indexOf(leg));
    d.halts = d.halts.filter((h) => h.s < start);
    d.ended = false;
    d.blink = lane > leg.lane ? 1 : -1;
    this.enter(d, leg.tile, leg.line, leg.dir, lane, leg.from, leg.exit);
    this.pace(d, Math.max(1, cut - 3));
    this.extend(d, terrain);
    d.rested = 0;
  }
  /** Çizilen yolu `from`..`to` arasında `by` metre sola açar, sonra yerine döndürür. */
  private swerve(d: Driver, by: number, from: number, to: number) {
    const { nodes } = d;
    const first = this.index(d, from);
    const moved = nodes.map((n, i): Spot => {
      if (n.s <= from || n.s >= to) return [n.x, n.y, n.z];
      const k = ease(clamp((n.s - from) / 7.5, 0, 1)) * ease(clamp((to - n.s) / 9, 0, 1));
      const a = this.heading(d, i);
      return [n.x - Math.sin(a) * by * k, n.y + Math.cos(a) * by * k, n.z];
    });
    moved.forEach(([x, y], i) => ([nodes[i].x, nodes[i].y] = [x, y]));
    this.pace(d, first);
    // Dolanırken yürüme hızında gider.
    for (const n of nodes) if (n.s > from && n.s < to) n.v = Math.min(n.v, 5);
  }
  /** Çarpılan araba, durduğu yerden yoluna yeni bir kavisle döner. */
  private rejoin(d: Driver) {
    const { push } = d;
    const cut = this.index(d, d.s + d.length / 2 + 9);
    const rest = d.nodes.slice(cut);
    if (rest.length < 3) return;
    const [c, s] = [Math.cos(d.angle), Math.sin(d.angle)];
    const [hx, hy] = [d.base / 2 + 0.5, d.length];
    const [rear, front]: Spot[] = [[d.x - c * hy, d.y - s * hy, d.z], [d.x + c * hx, d.y + s * hx, d.z]];
    const ta = Math.atan2(rest[1].y - rest[0].y, rest[1].x - rest[0].x);
    const old = rest[0].s;
    d.nodes = [];
    this.lay(d, [rear, front, ...curve(front, d.angle, [rest[0].x, rest[0].y, rest[0].z], ta)]);
    const tail = d.nodes[d.nodes.length - 1];
    const shift = tail.s + Math.hypot(rest[0].x - tail.x, rest[0].y - tail.y) - old;
    for (const n of rest) d.nodes.push({ ...n, s: n.s + shift });
    for (const l of d.legs) [l.from, l.to] = [l.from + shift, l.to + shift];
    for (const h of d.halts) h.s += shift;
    d.s = hy;
    Object.assign(push, { x: 0, y: 0, vx: 0, vy: 0, turn: 0 });
    this.pace(d, 2);
  }

  private move(dt: number, d: Driver) {
    const { push } = d;
    const was = d.angle;
    d.speed = Math.max(0, d.speed + d.accel * dt);
    if (d.speed === 0 && d.accel < 0) d.accel = 0;
    const end = d.nodes[d.nodes.length - 1].s - d.length / 2;
    d.s = Math.min(end, d.s + d.speed * dt);
    if (push.vx || push.vy) {
      // Çarpılan araba lastiklerinin üstünde sürüklenip durur.
      const pace = Math.hypot(push.vx, push.vy);
      const kept = Math.max(0, 1 - (7 * dt) / Math.max(pace, 0.01));
      push.x += push.vx * dt;
      push.y += push.vy * dt;
      [push.vx, push.vy] = [push.vx * kept, push.vy * kept];
    }
    this.settle(d, dt);
    const spin = bend(d.angle - was) / dt;
    const calm = 1 - Math.exp(-dt * 7);
    d.lean += (clamp(d.speed * spin * (d.heavy ? 0.009 : 0.0065), -0.075, 0.075) - d.lean) * calm;
    d.nod += (clamp(-d.accel * (d.heavy ? 0.007 : 0.0055), -0.03, 0.045) - d.nod) * calm;
    d.roll += (d.speed * dt) / d.wheel;
    d.stop += ((d.accel < -0.9 || d.speed < 0.3 ? 1 : 0) - d.stop) * Math.min(1, dt * 12);
    // Sinyal: dönüşten yirmi metre önce yanar, düzlükte söner.
    const turn = this.turning(d);
    if (Math.abs(turn) > 0.45) d.blink = Math.sign(turn);
    else if (d.rested > 3) d.blink = 0;
  }

  /** Bir daire değen araçlar; çarpılan savrulur ve bir süre durur. */
  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number, vx: number, vy: number, mass: number) => void) {
    for (const m of this.drivers) {
      if (Math.abs(m.x - x) + Math.abs(m.y - y) > 16 || Math.abs(m.z - z) > 2.5) continue;
      const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
      const half = m.length / 2 - m.width / 2;
      const along = clamp((x - m.x) * c + (y - m.y) * s, -half, half);
      const [px, py] = [m.x + c * along, m.y + s * along];
      const d = Math.hypot(x - px, y - py);
      const deep = r + m.width / 2 - d;
      if (deep <= 0 || d < 0.01) continue;
      const [nx, ny] = [(x - px) / d, (y - py) / d];
      const share = m.length > 9 ? 0.12 : 0.55;
      const [vx, vy] = [c * m.speed, s * m.speed];
      m.push.x -= nx * deep * share;
      m.push.y -= ny * deep * share;
      m.x -= nx * deep * share;
      m.y -= ny * deep * share;
      if (m.stun <= 0) [m.push.vx, m.push.vy] = [vx * 0.35, vy * 0.35];
      m.push.vx = clamp(m.push.vx - nx * deep * share * 14, -7, 7);
      m.push.vy = clamp(m.push.vy - ny * deep * share * 14, -7, 7);
      // Ucundan vurulan araba döner.
      m.push.turn += clamp(along * (c * -ny - s * -nx) * deep * share * 0.12, -0.05, 0.05);
      m.stun = Math.max(m.stun, 2);
      hit(nx, ny, deep * (1 - share), vx, vy, m.length > 9 ? 12500 : m.length > 5.6 ? 3200 : 1350);
      m.speed *= 0.4;
    }
  }
}
