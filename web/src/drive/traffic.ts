/** Trafiğin görünen yüzü: sürücüleri (`drivers.ts`) doğurur, çizer, uzakta kalanı çeker; kenara park etmişleri dizer. */
import { type BufferGeometry, Color, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, type ShaderMaterial } from "three";
import { raw } from "../alive/light";
import { PAINTS, type Squad, trafficCar, type TrafficModel } from "./cars";
import { type Driver, Fleet } from "./drivers";
import type { Terrain } from "./terrain";

const MIX: [Squad, number][] = [["araba", 0.44], ["taksi", 0.2], ["sahin", 0.1], ["broadway", 0.08], ["minibus", 0.1], ["otobus", 0.08]];
const SQUADS = MIX.map(([s]) => s);

/** Aynı modelin bir sürü kopyası; tek çizim. */
export class Herd {
  readonly mesh: InstancedMesh;
  private stops: InstancedBufferAttribute;
  /** Tekerleğin dönüşü, direksiyon, sinyal. */
  private moves: InstancedBufferAttribute;
  constructor(body: BufferGeometry, material: ShaderMaterial, room: number) {
    const g = body.clone();
    this.stops = new InstancedBufferAttribute(new Float32Array(room), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute("aStop", this.stops);
    this.moves = new InstancedBufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute("aMove", this.moves);
    this.mesh = new InstancedMesh(g, material, room);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  put(m: Matrix4, paint: Color, stop: number, roll = 0, steer = 0, blink = 0) {
    const i = this.mesh.count;
    if (i >= this.stops.count) return;
    this.mesh.setMatrixAt(i, m);
    this.mesh.setColorAt(i, paint);
    this.stops.setX(i, stop);
    this.moves.setXYZ(i, roll, steer, blink);
    this.mesh.count++;
  }
  sent() {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = this.stops.needsUpdate = this.moves.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
}

export interface Player {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  length: number;
  width: number;
}

export class Traffic {
  readonly group = new Group();
  private fleet = new Fleet();
  private looks = new Map<Driver, { squad: Squad; paint: Color }>();
  private herds: Record<Squad, Herd>;
  private parked: Record<"araba" | "sahin" | "broadway" | "taksi", Herd>;
  private blobs: InstancedMesh;
  private sizes = {} as Record<Squad, TrafficModel>;
  private paints = PAINTS.map(raw);
  private m = new Matrix4();
  private tilt = new Euler(0, 0, 0, "ZYX");
  private still: Matrix4[] = [];
  /** Yolda aynı anda en çok araba. */
  most = 40;
  /** Gece yarısından sonra ışıklar sarı yanar, kimse beklemez. */
  set night(on: boolean) {
    this.fleet.night = on;
  }
  /** Işıkların saati; levhadaki lambayla aynı. */
  set time(t: number) {
    this.fleet.time = t;
  }
  get movers(): readonly Driver[] {
    return this.fleet.drivers;
  }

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

  private roll = new Matrix4();
  private pose(m: Matrix4, x: number, y: number, z: number, a: number) {
    return m.makeRotationZ(a).setPosition(x, y, z);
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
      // Yarısı kaldırımdaki araba yana yatar.
      const [ox, oy] = [-Math.sin(a) * 0.75, Math.cos(a) * 0.75];
      const [left, right] = [terrain.kerb(px + ox, py + oy), terrain.kerb(px - ox, py - oy)];
      this.pose(this.m, px, py, 0.02 + (left + right) / 2, a);
      if (left !== right) this.m.multiply(this.roll.makeRotationX(Math.atan((left - right) / 1.5)));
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
      const line = tile.segmentLine[segment];
      const info = tile.lines[line];
      // Geniş yolda araba çoktur.
      if (info.rank < 2 || info.lanes < 1 || Math.random() > [0, 0, 0.16, 0.45, 0.7, 0.9, 0.9, 1][info.rank]) continue;
      const at = terrain.point({ tile, segment, t: 0.5 });
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      const ahead = (at.x - p.x) * Math.cos(p.heading) + (at.y - p.y) * Math.sin(p.heading) > 0;
      if (d > 430 || d < (first ? 26 : ahead ? 210 : 70)) continue;
      let roll = Math.random();
      const [squad] = MIX.find(([, share]) => (roll -= share) < 0) ?? MIX[0];
      if ((squad === "otobus" && info.rank < 3) || this.movers.some((m) => Math.hypot(m.x - at.x, m.y - at.y) < 18)) continue;
      const { length, width, base, wheel } = this.sizes[squad];
      const made = this.fleet.add(terrain, { length, width, base, wheel, heavy: squad === "otobus" }, tile, line, info.oneway || Math.random() < 0.5 ? 1 : -1, segment, 0.5);
      if (!made) continue;
      const paint = squad === "taksi" ? raw("#ffc20e") : squad === "minibus" ? raw(Math.random() < 0.6 ? "#2f7fd0" : "#f1f2f0") : squad === "otobus" ? raw(["#d3222f", "#f0a81c", "#2f8f5b"][Math.floor(Math.random() * 3)]) : this.paints[Math.floor(Math.random() * this.paints.length)];
      this.looks.set(made, { squad, paint });
      return true;
    }
    return false;
  }

  step(dt: number, terrain: Terrain, p: Player, crowd: number) {
    const { drivers } = this.fleet;
    const want = Math.round(this.most * crowd);
    const first = drivers.length === 0;
    for (let i = 0; i < (first ? want : 1) && drivers.length < want; i++) this.spawn(terrain, p, first);
    this.fleet.step(dt, terrain, { x: p.x, y: p.y, z: p.z, angle: p.heading, speed: p.speed, length: p.length, width: p.width });
    for (let i = drivers.length - 1; i >= 0; i--) {
      const m = drivers[i];
      const [dx, dy] = [m.x - p.x, m.y - p.y];
      const d = Math.hypot(dx, dy);
      const behind = dx * Math.cos(p.heading) + dy * Math.sin(p.heading) < -20;
      const over = m.ended && m.nodes[m.nodes.length - 1].s - m.s < m.length / 2 + 5;
      // Yolu biten ya da sıkışan araba gözün önünde kaybolmaz; uzaklaşılınca çekilir.
      if (d > 520 || ((over || m.stuck > 18) && (d > 110 || (behind && d > 35)))) {
        this.looks.delete(m);
        drivers.splice(i, 1);
      }
    }

    for (const h of Object.values(this.herds)) h.mesh.count = 0;
    let n = 0;
    for (const m of drivers) {
      const look = this.looks.get(m)!;
      this.m.makeRotationFromEuler(this.tilt.set(m.lean, m.nod - m.pitch, m.angle)).setPosition(m.x, m.y, m.z);
      this.herds[look.squad].put(this.m, look.paint, m.stop, m.roll % (Math.PI * 2), m.steer, m.blink);
      this.m.makeRotationFromEuler(this.tilt.set(0, -m.pitch, m.angle)).scale({ x: m.length * 1.2, y: m.width * 1.5, z: 1 } as never);
      this.blobs.setMatrixAt(n++, this.m.setPosition(m.x, m.y, m.z + 0.03));
    }
    for (const s of this.still) if (n < this.blobs.instanceMatrix.count) this.blobs.setMatrixAt(n++, s);
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
    for (const h of Object.values(this.herds)) h.sent();
  }

  hits(...args: Parameters<Fleet["hits"]>) {
    this.fleet.hits(...args);
  }

  /** Haritacıkta görünsün diye. */
  get spots(): readonly { x: number; y: number }[] {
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
