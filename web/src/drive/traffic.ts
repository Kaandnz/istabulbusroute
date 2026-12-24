/** Trafik: karodaki yolları kendi yönünde izleyen, önündekine çarpmayan arabalar ve kenara park etmişler. */
import { type BufferGeometry, Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, type ShaderMaterial } from "three";
import { raw } from "../alive/light";
import { PAINTS, type Squad, trafficCar } from "./cars";
import type { GroundTile, Line } from "./ground";
import { lightAt, signal } from "./signals";
import type { Terrain } from "./terrain";

interface Mover {
  squad: Squad;
  length: number;
  width: number;
  paint: Color;
  tile: GroundTile;
  line: number;
  /** Çizgi boyunca gidiş yönü. */
  dir: 1 | -1;
  segment: number;
  /** Parçada kat edilen yol, metre. */
  gone: number;
  lane: number;
  eager: number;
  speed: number;
  x: number;
  y: number;
  z: number;
  angle: number;
  /** Çizgiden geçici sapma: bağlanırken ve çarpılınca. */
  ox: number;
  oy: number;
  /** Çarpılınca bekleme, tıkanınca sabır; saniye. */
  stun: number;
  stuck: number;
  stop: number;
  /** Dar yolda karşıdan gelene yol verirken sağa çekilme, metre. */
  yield: number;
  /** Uzun tıkanınca kısa süre öteki arabalara bakmadan ilerler; kavşak kilitlenmez. */
  bold: number;
  idle: number;
  /** Kırmızıda ya da kırmızının sırasında bekliyor. */
  held: boolean;
}

const MIX: [Squad, number][] = [["araba", 0.44], ["taksi", 0.2], ["sahin", 0.1], ["broadway", 0.08], ["minibus", 0.1], ["otobus", 0.08]];
const SQUADS = MIX.map(([s]) => s);
const bend = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Aynı modelin bir sürü kopyası; tek çizim. */
export class Herd {
  readonly mesh: InstancedMesh;
  private stops: InstancedBufferAttribute;
  constructor(body: BufferGeometry, material: ShaderMaterial, room: number) {
    const g = body.clone();
    this.stops = new InstancedBufferAttribute(new Float32Array(room), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute("aStop", this.stops);
    this.mesh = new InstancedMesh(g, material, room);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  put(m: Matrix4, paint: Color, stop: number) {
    const i = this.mesh.count;
    if (i >= this.stops.count) return;
    this.mesh.setMatrixAt(i, m);
    this.mesh.setColorAt(i, paint);
    this.stops.setX(i, stop);
    this.mesh.count++;
  }
  sent() {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = this.stops.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}

export interface Player {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  length: number;
}

export class Traffic {
  readonly group = new Group();
  private movers: Mover[] = [];
  private herds: Record<Squad, Herd>;
  private parked: Record<"araba" | "sahin" | "broadway" | "taksi", Herd>;
  private blobs: InstancedMesh;
  private sizes = {} as Record<Squad, { length: number; width: number }>;
  private paints = PAINTS.map(raw);
  private m = new Matrix4();
  private still: Matrix4[] = [];
  /** Yolda aynı anda en çok araba. */
  most = 40;
  /** Gece yarısından sonra ışıklar sarı yanar, kimse beklemez. */
  night = false;
  /** Işıkların saati; levhadaki lambayla aynı. */
  time = 0;

  constructor(car: ShaderMaterial, blob: ShaderMaterial, room: number, stall: number) {
    const models = Object.fromEntries(SQUADS.map((s) => [s, trafficCar(s)])) as Record<Squad, ReturnType<typeof trafficCar>>;
    for (const s of SQUADS) this.sizes[s] = models[s];
    this.herds = Object.fromEntries(SQUADS.map((s) => [s, new Herd(models[s].body, car, room)])) as Record<Squad, Herd>;
    this.parked = { araba: new Herd(models.araba.body, car, stall), sahin: new Herd(models.sahin.body, car, stall), broadway: new Herd(models.broadway.body, car, stall), taksi: new Herd(models.taksi.body, car, Math.ceil(stall / 6)) };
    this.blobs = new InstancedMesh(new PlaneGeometry(1, 1), blob, room * SQUADS.length + stall);
    this.blobs.frustumCulled = false;
    this.blobs.renderOrder = 4;
    this.group.add(this.blobs, ...[...Object.values(this.herds), ...Object.values(this.parked)].map((h) => h.mesh));
  }

  private pose(m: Matrix4, x: number, y: number, z: number, a: number, pitch = 0) {
    const [c, s, u] = [Math.cos(a), Math.sin(a), Math.tan(pitch)];
    m.set(c, -s, 0, x, s, c, 0, y, u, 0, 1, z, 0, 0, 0, 1);
    return m;
  }

  /** Park edenler ara sıra, yakındakilerle yeniden doldurulur. */
  park(terrain: Terrain, x: number, y: number, reach: number, covers: (x: number, y: number) => boolean) {
    for (const h of Object.values(this.parked)) h.mesh.count = 0;
    this.still = [];
    const found: [number, number, number, number, number][] = [];
    for (const { tile } of terrain.tiles.values()) {
      const [cx, cy] = tile.corner;
      if (x < cx - reach || x > cx + tile.size + reach || y > cy + reach || y < cy - tile.size - reach) continue;
      for (let i = 0; i < tile.parked.length; i += 4) {
        const [px, py] = [tile.parked[i] + cx, tile.parked[i + 1] + cy];
        const d = Math.hypot(px - x, py - y);
        if (d < reach && !covers(px, py)) found.push([d, px, py, tile.parked[i + 2], tile.parked[i + 3]]);
      }
    }
    // Sığmazsa uzaktakiler eksik kalır.
    found.sort((a, b) => a[0] - b[0]);
    for (const [, px, py, a, seed] of found.slice(0, this.blobs.instanceMatrix.count - this.most)) {
      this.pose(this.m, px, py, 0.02, a);
      const kind = seed < 0.68 ? "araba" : seed < 0.83 ? "sahin" : seed < 0.95 ? "broadway" : "taksi";
      this.parked[kind].put(this.m, kind === "taksi" ? raw("#ffc20e") : this.paints[Math.floor(seed * 977) % this.paints.length], 0);
      this.still.push(new Matrix4().copy(this.m).scale({ x: 5.3, y: 2.7, z: 1 } as never));
    }
    for (const h of Object.values(this.parked)) h.sent();
  }

  private spawn(terrain: Terrain, p: Player, first: boolean): boolean {
    const tiles = [...terrain.tiles.values()].filter(({ tile: t }) => p.x > t.corner[0] - 420 && p.x < t.corner[0] + t.size + 420 && p.y < t.corner[1] + 420 && p.y > t.corner[1] - t.size - 420);
    for (let tries = 0; tries < 24 && tiles.length; tries++) {
      const { tile } = tiles[Math.floor(Math.random() * tiles.length)];
      if (!tile.segmentLine.length) continue;
      const segment = Math.floor(Math.random() * tile.segmentLine.length);
      const info = tile.lines[tile.segmentLine[segment]];
      // Geniş yolda araba çoktur.
      if (info.rank < 2 || info.lanes < 1 || Math.random() > [0, 0, 0.16, 0.45, 0.7, 0.9, 0.9, 1][info.rank]) continue;
      const at = terrain.point({ tile, segment, t: 0.5 });
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      const ahead = (at.x - p.x) * Math.cos(p.heading) + (at.y - p.y) * Math.sin(p.heading) > 0;
      if (d > 430 || d < (first ? 26 : ahead ? 210 : 70)) continue;
      let roll = Math.random();
      const [squad] = MIX.find(([, share]) => (roll -= share) < 0) ?? MIX[0];
      if ((squad === "otobus" && info.rank < 3) || this.movers.some((m) => Math.hypot(m.x - at.x, m.y - at.y) < 14)) continue;
      const dir = info.oneway || Math.random() < 0.5 ? 1 : -1;
      const m: Mover = {
        squad, ...this.sizes[squad], paint: squad === "taksi" ? raw("#ffc20e") : squad === "minibus" ? raw(Math.random() < 0.6 ? "#2f7fd0" : "#f1f2f0") : squad === "otobus" ? raw(["#d3222f", "#f0a81c", "#2f8f5b"][Math.floor(Math.random() * 3)]) : this.paints[Math.floor(Math.random() * this.paints.length)],
        tile, line: tile.segmentLine[segment], dir, segment, gone: 0, lane: Math.random(), eager: 0.78 + Math.random() * 0.36, speed: info.speed * 0.7,
        x: at.x, y: at.y, z: 0, angle: dir > 0 ? at.angle : at.angle + Math.PI, ox: 0, oy: 0, stun: 0, stuck: 0, stop: 0, yield: 0, bold: 0, idle: 0, held: false,
      }; // prettier-ignore
      this.movers.push(m);
      return true;
    }
    return false;
  }

  /** Şeridin eksenden sağa uzaklığı; trafik sağdan akar. */
  private offset({ info, lane }: { info: Line; lane: number }): number {
    const wide = (info.half * 2) / info.lanes;
    if (info.oneway) return (Math.floor(lane * info.lanes) + 0.5) * wide - info.half;
    const own = Math.max(1, info.lanes / 2);
    return Math.min(info.half - 1.05, (Math.floor(lane * own) + 0.5) * wide);
  }

  private spot(m: Mover): { x: number; y: number; angle: number; left: number } {
    const info = m.tile.lines[m.line];
    const s = m.tile.segments;
    const i = m.segment * 4;
    const [dx, dy] = [s[i + 2] - s[i], s[i + 3] - s[i + 1]];
    const l = Math.hypot(dx, dy) || 0.01;
    const t = Math.min(1, m.gone / l);
    const k = m.dir > 0 ? t : 1 - t;
    const [ux, uy] = [(dx / l) * m.dir, (dy / l) * m.dir];
    const side = this.offset({ info, lane: m.lane }) + m.yield;
    return { x: m.tile.corner[0] + s[i] + dx * k + uy * side, y: m.tile.corner[1] + s[i + 1] + dy * k - ux * side, angle: Math.atan2(uy, ux), left: l - m.gone };
  }

  /** Çizgi bitince ucuna değen yollardan birine geçer. */
  private turn(m: Mover, terrain: Terrain): boolean {
    const s = m.tile.segments;
    const i = m.segment * 4 + (m.dir > 0 ? 2 : 0);
    const [x, y] = [m.tile.corner[0] + s[i], m.tile.corner[1] + s[i + 1]];
    const options: { weight: number; go: () => void }[] = [];
    for (const r of terrain.roads(x, y, 0)) {
      if (r.d > 3 || (r.tile === m.tile && r.line === m.line) || r.info.rank < 2 || r.info.lanes < 1) continue;
      const at = terrain.point(r);
      const long = Math.hypot(r.tile.segments[r.segment * 4 + 2] - r.tile.segments[r.segment * 4], r.tile.segments[r.segment * 4 + 3] - r.tile.segments[r.segment * 4 + 1]);
      for (const dir of r.info.oneway ? ([1] as const) : ([1, -1] as const)) {
        const gone = dir > 0 ? r.t * long : (1 - r.t) * long;
        const last = dir > 0 ? r.info.first + r.info.count - 1 : r.info.first;
        if (r.segment === last && long - gone < 1.5) continue;
        const swing = Math.abs(bend((dir > 0 ? at.angle : at.angle + Math.PI) - m.angle));
        if (swing > 2.2) continue;
        options.push({
          weight: (Math.cos(swing) + 1.25) ** 2 * r.info.rank,
          go: () => Object.assign(m, { tile: r.tile, line: r.line, dir, segment: r.segment, gone }),
        });
      }
    }
    let roll = Math.random() * options.reduce((sum, o) => sum + o.weight, 0);
    const pick = options.find((o) => (roll -= o.weight) <= 0);
    pick?.go();
    return !!pick;
  }

  /** Önündeki kırmızı ışığın dur çizgisine kalan yol; yoksa sonsuz. */
  private red(m: Mover, info: Line): number {
    const room = info.rank < 4 ? undefined : lightAt(m.tile, m.line * 2 + (m.dir > 0 ? 1 : 0));
    if (room === undefined || signal(m.angle, this.time, this.night) === "green" || this.night) return Infinity;
    const s = m.tile.segments;
    const last = m.dir > 0 ? info.first + info.count - 1 : info.first;
    let left = -m.gone;
    for (let i = m.segment; ; i += m.dir) {
      left += Math.hypot(s[i * 4 + 2] - s[i * 4], s[i * 4 + 3] - s[i * 4 + 1]);
      if (i === last || left > 90) break;
    }
    left -= room + 6 + m.length / 2;
    // Sarıda yetişemeyecek kadar yakınsa geçer; kavşağa girmiş olan durmaz.
    return left < -1.5 || left > 46 || (signal(m.angle, this.time, this.night) === "amber" && left < m.speed * 1.1) ? Infinity : Math.max(0, left);
  }

  step(dt: number, terrain: Terrain, p: Player, crowd: number) {
    const want = Math.round(this.most * crowd);
    const first = this.movers.length === 0;
    for (let i = 0; i < (first ? want : 1) && this.movers.length < want; i++) this.spawn(terrain, p, first);
    this.movers = this.movers.filter((m) => {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d > 520) return false;
      const info = m.tile.lines[m.line];
      const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
      // Önündeki en yakın engel
      let gap = Infinity;
      let lead = 0;
      const see = (x: number, y: number, z: number, heading: number, speed: number, length: number, wide: number) => {
        const [dx, dy] = [x - m.x, y - m.y];
        const ahead = dx * c + dy * s;
        if (ahead <= 0 || ahead > 46 || Math.abs(z - m.z) > 3 || Math.abs(-dx * s + dy * c) > wide + ahead * 0.02) return;
        const room = ahead - (m.length + length) / 2;
        if (room < gap) [gap, lead] = [room, speed * Math.cos(heading - m.angle)];
      };
      if (m.stuck > 4) [m.bold, m.stuck] = [3.5, 0];
      m.bold = Math.max(0, m.bold - dt);
      if (!m.bold) for (const o of this.movers) if (o !== m) see(o.x, o.y, o.z, o.angle, o.speed, o.length, 1.7);
      const clear = gap;
      see(p.x, p.y, p.z, p.heading, p.speed, p.length, 1.9);
      // Burun buruna gelince kenara çekilir, sürücü geçer.
      const facing = gap < clear && Math.cos(p.heading - m.angle) < -0.4 && gap < 26;
      m.yield += ((facing || (m.yield > 0.4 && d < 24) ? 2.5 : 0) - m.yield) * (1 - Math.exp(-dt * 1.7));
      if (facing && m.yield > 1.4) [gap, lead] = [Math.max(gap, 9), 0];
      let goal = info.speed * m.eager;
      // Kırmızıda dur çizgisinin önünde bekler; arkasındakiler de sıraya girer.
      const red = this.red(m, info);
      if (red < gap) [gap, lead] = [red, 0];
      m.held = red < 30 || (gap < 9 && this.movers.some((o) => o.held && o !== m && Math.hypot(o.x - m.x, o.y - m.y) < 16 && Math.cos(o.angle - m.angle) > 0.7));
      // Viraja ve yol sonuna yavaşlayarak girer.
      const here = this.spot(m);
      const swing = Math.abs(bend(here.angle - m.angle));
      goal *= 1 - Math.min(0.62, swing * 0.9);
      if (gap < 40) goal = Math.min(goal, Math.max(0, lead + (gap - 2.6 - m.speed * 0.7) * 0.9));
      m.stun = Math.max(0, m.stun - dt);
      if (m.stun > 0) goal = 0;
      const rate = goal > m.speed ? 2.6 : 8.5;
      const before = m.speed;
      m.speed += Math.min(rate * dt, Math.max(-rate * dt, goal - m.speed));
      m.stop += ((before - m.speed > 1.2 * dt || m.speed < 0.4 ? 1 : 0) - m.stop) * Math.min(1, dt * 10);
      m.stuck = m.held ? 0 : m.speed < 0.4 && !m.stun ? m.stuck + dt : Math.max(0, m.stuck - dt * 2);
      m.idle = m.held ? 0 : m.speed < 0.4 ? m.idle + dt : 0;
      if (m.idle > 11 && d > 45) return false;

      m.gone += m.speed * dt;
      for (let guard = 0; guard < 6; guard++) {
        const at = this.spot(m);
        if (at.left > 0) break;
        const was = at;
        const last = m.dir > 0 ? info.first + info.count - 1 : info.first;
        if (m.segment !== last && m.tile.segmentLine[m.segment] === m.line) {
          m.segment += m.dir;
          m.gone = -at.left;
        } else if (!this.turn(m, terrain)) return false;
        // Yeni parçaya sıçramadan, kayarak oturur.
        const now = this.spot(m);
        m.ox += was.x - now.x;
        m.oy += was.y - now.y;
        break;
      }
      const at = this.spot(m);
      if (!m.stun) {
        const ease = Math.exp(-dt * (0.5 + m.speed * 0.32));
        m.ox *= ease;
        m.oy *= ease;
      }
      m.x = at.x + m.ox;
      m.y = at.y + m.oy;
      m.z = terrain.deck(m.tile.lines[m.line], m.x, m.y);
      m.angle += bend(at.angle - m.angle) * (1 - Math.exp(-dt * (0.6 + m.speed * 0.55)));
      return true;
    });

    for (const h of Object.values(this.herds)) h.mesh.count = 0;
    let n = 0;
    for (const m of this.movers) {
      const rise = m.z > 0.3 ? Math.atan((terrain.deck(m.tile.lines[m.line], m.x + Math.cos(m.angle) * 2, m.y + Math.sin(m.angle) * 2) - m.z) / 2) : 0;
      this.herds[m.squad].put(this.pose(this.m, m.x, m.y, m.z, m.angle, rise), m.paint, m.stop);
      this.blobs.setMatrixAt(n++, this.m.scale({ x: m.length * 1.2, y: m.width * 1.5, z: 1 } as never).setPosition(m.x, m.y, m.z + 0.03));
    }
    for (const s of this.still) if (n < this.blobs.instanceMatrix.count) this.blobs.setMatrixAt(n++, s);
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
    for (const h of Object.values(this.herds)) h.sent();
  }

  /** Sürülen arabanın değdiği araçlar; çarpılan savrulur ve bir süre durur. */
  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number, vx: number, vy: number) => void) {
    for (const m of this.movers) {
      if (Math.abs(m.x - x) + Math.abs(m.y - y) > 16 || Math.abs(m.z - z) > 2.5) continue;
      const [c, s] = [Math.cos(m.angle), Math.sin(m.angle)];
      const half = m.length / 2 - m.width / 2;
      const along = Math.min(half, Math.max(-half, (x - m.x) * c + (y - m.y) * s));
      const [px, py] = [m.x + c * along, m.y + s * along];
      const d = Math.hypot(x - px, y - py);
      const deep = r + m.width / 2 - d;
      if (deep <= 0 || d < 0.01) continue;
      const [nx, ny] = [(x - px) / d, (y - py) / d];
      const heavy = m.squad === "otobus" ? 0.15 : 0.55;
      m.ox -= nx * deep * heavy;
      m.oy -= ny * deep * heavy;
      m.x -= nx * deep * heavy;
      m.y -= ny * deep * heavy;
      m.stun = Math.max(m.stun, 1.6);
      hit(nx, ny, deep * (1 - heavy), c * m.speed, s * m.speed);
      m.speed *= 0.4;
    }
  }

  /** Haritacıkta görünsün diye. */
  get spots(): { x: number; y: number }[] {
    return this.movers;
  }

  dispose() {
    for (const h of [...Object.values(this.herds), ...Object.values(this.parked)]) {
      h.mesh.geometry.dispose();
      h.mesh.dispose();
    }
    this.blobs.geometry.dispose();
    this.blobs.dispose();
  }
}
