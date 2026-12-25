/** Raydaki araç: yalnız ileri ve geri gider, bütün iş gaz, fren ve tam yerinde durmaktır. */
import type { Craft, Pedals } from "./physics.ts";
import type { Track } from "./track.ts";

export interface RailSpec {
  /** Vagonların boyu, önden arkaya, metre. */
  cars: number[];
  width: number;
  height: number;
  /** Kalkış ve fren ivmesi m/s², son hız m/s. */
  pull: number;
  brake: number;
  top: number;
  /** Teleferik havadan gider. */
  air?: boolean;
}
export interface CarPose {
  x: number;
  y: number;
  z: number;
  angle: number;
  pitch: number;
}

export class RailMotion implements Craft {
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
  rpm = 0;
  gear = 1;
  load = 0;
  /** Trenin burnunun çizgideki yeri. */
  s: number;
  readonly total: number;
  private cars: CarPose[] = [];
  readonly spec: RailSpec;
  private track: Track;
  /** Rayın yüksekliği: tünelde eksi, köprüde artı. */
  private level: (s: number) => number;
  /** Gidilebilecek son yer; tren çizgiyi geçemez. */
  private end: number;

  constructor(spec: RailSpec, track: Track, level: (s: number) => number, start: number, end: number) {
    this.spec = spec;
    this.track = track;
    this.level = level;
    this.s = start;
    this.end = end;
    this.total = spec.cars.reduce((sum, l) => sum + l, 0);
    this.settle();
  }
  get speed() {
    return Math.abs(this.ahead);
  }
  place() {
    this.ahead = 0;
  }

  step(dt: number, pedals: Pedals) {
    if (!(dt > 0)) return;
    const { spec } = this;
    const v = this.ahead;
    let force = 0;
    if (pedals.gas > 0 && v > -0.05) force += spec.pull * pedals.gas * Math.max(0, 1 - (v / spec.top) ** 3) * (v > spec.top * 0.45 ? (spec.top * 0.45) / v : 1);
    if (pedals.hand) force -= Math.sign(v) * Math.min(spec.brake * 1.9, Math.abs(v) / dt);
    else if (pedals.brake > 0) {
      // Dururken fren geri manevradır: istasyonu az geçen geri gelebilir.
      if (v > 0.05) force -= Math.min(spec.brake * pedals.brake, v / dt);
      else if (v > -2.2) force -= 0.5 * pedals.brake;
    }
    if (pedals.gas > 0 && v < -0.05) force += Math.min(spec.brake, -v / dt);
    force -= Math.sign(v) * Math.min(0.035 + v * v * 0.00012, Math.abs(v) / dt);
    force -= Math.sin(this.pitch) * 9.81 * 0.3 * (Math.abs(v) > 0.05 ? 1 : 0);
    this.ahead = Math.max(-2.4, v + force * dt);
    if (!pedals.gas && !pedals.brake && Math.abs(this.ahead) < 0.03) this.ahead = 0;
    this.s += this.ahead * dt;
    if (this.s > this.end) {
      this.crash = Math.max(this.crash, this.ahead);
      [this.s, this.ahead] = [this.end, 0];
    }
    this.push += ((this.ahead - v) / dt - this.push) * (1 - Math.exp(-dt * 5));
    this.load += (pedals.gas - this.load) * (1 - Math.exp(-dt * 6));
    const before = this.heading;
    this.settle();
    this.spin = Math.atan2(Math.sin(this.heading - before), Math.cos(this.heading - before)) / dt;
    [this.vx, this.vy] = [Math.cos(this.heading) * this.ahead, Math.sin(this.heading) * this.ahead];
    this.rpm = Math.abs(this.ahead) * 60;
  }

  /** Her vagon iki bojisinin rayda durduğu yere göre döner. */
  private settle() {
    let front = this.s;
    this.cars = this.spec.cars.map((long) => {
      const [p, q] = [this.track.spot(front - long * 0.2), this.track.spot(front - long * 0.8)];
      const [zp, zq] = [this.level(front - long * 0.2), this.level(front - long * 0.8)];
      front -= long;
      return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (zp + zq) / 2, angle: Math.atan2(p.y - q.y, p.x - q.x), pitch: this.spec.air ? 0 : Math.atan2(zp - zq, long * 0.6) };
    });
    const [head] = this.cars;
    Object.assign(this, { x: head.x, y: head.y, z: head.z, heading: head.angle, pitch: head.pitch });
  }
  get poses(): readonly CarPose[] {
    return this.cars;
  }
}
