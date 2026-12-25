/** Vapur: ağır, geç hızlanır, geç döner, frenle değil ters makineyle durur. */
import type { Craft, Pedals, Surroundings } from "./physics.ts";

export interface BoatSpec {
  length: number;
  width: number;
  height: number;
  /** m/s ve m/s² */
  top: number;
  pull: number;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class BoatMotion implements Craft {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  pitch = 0;
  vx = 0;
  vy = 0;
  spin = 0;
  steer = 0;
  ahead = 0;
  aside = 0;
  push = 0;
  slip = 0;
  crash = 0;
  paved = true;
  airborne = false;
  rpm = 150;
  gear = 1;
  load = 0;
  spec: BoatSpec;
  constructor(spec: BoatSpec) {
    this.spec = spec;
  }
  get speed() {
    return Math.hypot(this.vx, this.vy);
  }
  place(x: number, y: number, heading: number) {
    Object.assign(this, { x, y, heading, vx: 0, vy: 0, spin: 0, ahead: 0, aside: 0, load: 0, rpm: 150 });
  }

  step(dt: number, pedals: Pedals, world: Surroundings) {
    if (!(dt > 0)) return;
    const { spec } = this;
    let [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let ahead = this.vx * c + this.vy * s;
    let aside = -this.vx * s + this.vy * c;
    const before = ahead;
    // Makine emri geç işler: devir yavaşça değişir.
    const order = pedals.gas - (pedals.brake + (pedals.hand ? 1 : 0)) * 0.85;
    this.load += (clamp(order, -1, 1) - this.load) * (1 - Math.exp(-dt * 1.1));
    ahead += this.load * spec.pull * dt;
    const drag = spec.pull / spec.top ** 2;
    ahead -= (ahead * Math.abs(ahead) * drag + ahead * 0.012) * dt;
    aside *= Math.exp(-dt * 0.9);

    // Dümen suyun akışıyla çalışır; dururken pervane az da olsa döndürür.
    this.steer += (pedals.steer - this.steer) * (1 - Math.exp(-dt * 1.6));
    const flow = clamp(Math.abs(ahead) / 6, 0, 1) * Math.sign(ahead || 1);
    const turn = this.steer * (0.05 * Math.min(1, Math.abs(this.load) + 0.2) + 0.2 * flow);
    this.spin += (turn - this.spin) * (1 - Math.exp(-dt * 0.85));
    ahead *= 1 - Math.abs(this.spin) * dt * 0.35;
    this.heading += this.spin * dt;
    // Kıç dışa savrulur
    aside -= this.spin * ahead * 0.55 * dt;

    [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    this.vx = ahead * c - aside * s;
    this.vy = ahead * s + aside * c;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.push += ((ahead - before) / dt - this.push) * (1 - Math.exp(-dt * 3));

    // Baş, orta ve kıç karaya değiyor mu
    const r = spec.width * 0.42;
    for (const at of [0.42, 0, -0.42])
      world.hits(this.x + c * spec.length * at, this.y + s * spec.length * at, 0, r, (nx, ny, deep) => {
        const step = Math.min(deep, 0.6);
        this.x += nx * step;
        this.y += ny * step;
        const into = this.vx * nx + this.vy * ny;
        if (into >= 0) return;
        this.crash = Math.max(this.crash, -into);
        this.vx -= nx * into * 1.1;
        this.vy -= ny * into * 1.1;
        this.spin += clamp((c * ny - s * nx) * at * -into * 0.12, -0.15, 0.15);
      });
    this.ahead = this.vx * c + this.vy * s;
    this.aside = -this.vx * s + this.vy * c;
    this.rpm = 150 + Math.abs(this.load) * 200 + Math.abs(this.ahead) * 6;
    this.load = clamp(this.load, -1, 1);
  }
}
