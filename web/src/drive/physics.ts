/**
 * Sürülen arabanın hareketi: iki dingilli lastik modeli, ağırlık aktarımı, vites ve tork eğrisi. Ayarları
 * oyun gibi affedicidir ama her araba kendi gibi davranır. Three.js gerektirmez.
 */

export interface Pedals {
  /** 0..1 */
  gas: number;
  brake: number;
  /** -1 sağ, 1 sol */
  steer: number;
  hand: boolean;
}
export type Curve = "v8" | "four" | "diesel" | "electric";
export interface Engine {
  curve: Curve;
  /** En yüksek tork, Nm; elektriklide ayrıca güç sınırı, kW. */
  torque: number;
  power?: number;
  idle: number;
  red: number;
  /** Vitesten tekerleğe toplam oranlar. */
  gears: number[];
  /** Vites değişirken gücün kesildiği süre, saniye. */
  shift: number;
}
export interface Handling {
  length: number;
  width: number;
  /** Dingil aralığı ve ağırlığın öne düşen payı. */
  base: number;
  front: number;
  mass: number;
  /** Ağırlık merkezinin yerden yüksekliği. */
  center: number;
  wheel: number;
  drive: "front" | "rear" | "all";
  engine: Engine;
  /** Ön ve arka lastiğin tutuşu; arkası azsa kuyruk atar. */
  grip: [front: number, rear: number];
  brakes: number;
  /** Hava direnci alanı, m². */
  drag: number;
  /** Savrulmayı toplayan yardım, 0..1. */
  calm: number;
}
/** Arabanın çevresi: yer, duvarlar ve öteki arabalar. */
export interface Surroundings {
  /** `z` yüksekliğindeki arabanın altındaki yüzey. `grip`: yağmurda ve karda 1'den az. */
  floor(x: number, y: number, z: number): { z: number; paved: boolean; grip?: number };
  /** (x, y) merkezli `r` yarıçaplı daireye değen engeller: dışa doğru yön, gömülme ve engelin hızı. */
  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number, vx?: number, vy?: number) => void): void;
}
/** Sürülen her şeyin ortak hâli: araba, tren, vapur. Kamera, ses ve göstergeler yalnız bunu bilir. */
export interface Craft {
  x: number;
  y: number;
  z: number;
  /** Doğudan saat yönünün tersine, radyan. */
  heading: number;
  pitch: number;
  vx: number;
  vy: number;
  spin: number;
  steer: number;
  /** İleri ve yana hız, m/s. */
  ahead: number;
  aside: number;
  /** Boylamasına ivme; gövde buna göre yatar. */
  push: number;
  /** Lastiklerin kayması, 0..1. */
  slip: number;
  /** Son adımlardaki en sert çarpma, m/s. */
  crash: number;
  paved: boolean;
  airborne: boolean;
  /** Motor devri, d/dk; vites 0 boş, -1 geri. */
  rpm: number;
  gear: number;
  /** Motora binen yük, 0..1; sesi belirler. */
  load: number;
  readonly speed: number;
  place(x: number, y: number, heading: number, z?: number): void;
  step(dt: number, pedals: Pedals, world: Surroundings): void;
}

const G = 9.81;
/** Yolda kalmak kolay olsun diye lastikler gerçeğinden biraz iyi tutar. */
const FORGIVING = 1.22;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Devrin son devre oranına göre tork payı. */
const CURVES: Record<Curve, [at: number, share: number][]> = {
  v8: [[0, 0.7], [0.2, 0.86], [0.55, 1], [0.8, 0.92], [1, 0.72], [1.08, 0]],
  four: [[0, 0.5], [0.2, 0.68], [0.62, 1], [0.86, 0.94], [1, 0.8], [1.06, 0]],
  diesel: [[0, 0.5], [0.22, 0.72], [0.42, 1], [0.66, 0.96], [1, 0.62], [1.05, 0]],
  electric: [[0, 1], [1, 1], [1.02, 0]],
};
export function pull(e: Engine, rpm: number): number {
  const u = rpm / e.red;
  const curve = CURVES[e.curve];
  let share = 0;
  for (let i = 1; i < curve.length; i++)
    if (u <= curve[i][0]) {
      const [[a, p], [b, q]] = [curve[i - 1], curve[i]];
      share = p + ((q - p) * (u - a)) / (b - a);
      break;
    }
  const most = e.torque * share;
  return e.power ? Math.min(most, (e.power * 9549) / Math.max(rpm, 1)) : most;
}
/** Lastiğin yan kuvveti: kayma açısı arttıkça önce hızla büyür, tepeden sonra yavaşça azalır. */
const bite = (angle: number) => Math.sin(1.42 * Math.atan(15 * angle));

export class Motion implements Craft {
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  spin = 0;
  steer = 0;
  ahead = 0;
  aside = 0;
  push = 0;
  pitch = 0;
  paved = true;
  airborne = false;
  slip = 0;
  crash = 0;
  rpm = 0;
  gear = 1;
  load = 0;
  private shifting = 0;
  private rested = 0;
  private surface = 1;
  /** Kuyruğun ne kadar boşta olduğu, 0..1: el freni ve arkadan itişte gaz açar, kendiliğinden kapanır. */
  private tail = 0;

  spec: Handling;
  constructor(spec: Handling) {
    this.spec = spec;
    this.rpm = spec.engine.idle;
  }

  place(x: number, y: number, heading: number, z = 0) {
    Object.assign(this, { x, y, z, heading, vx: 0, vy: 0, vz: 0, spin: 0, steer: 0, ahead: 0, aside: 0, push: 0, slip: 0, crash: 0, airborne: false, gear: 1, rpm: this.spec.engine.idle, load: 0, shifting: 0, tail: 0 });
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  /** Otomatik vites: gaza basılıysa geç, dokunulmuyorsa erken büyütür. @returns motorun itişi, N */
  private drive(dt: number, gas: number, back: boolean): number {
    const { engine: e, wheel } = this.spec;
    const turns = (gear: number) => ((Math.abs(this.ahead) / wheel) * e.gears[gear - 1] * 60) / (2 * Math.PI);
    this.shifting = Math.max(0, this.shifting - dt);
    this.rested += dt;
    if (back) this.gear = -1;
    else if (this.gear < 1) this.gear = 1;
    const at = Math.max(1, this.gear);
    if (this.gear > 0 && this.rested > 0.45 && !this.airborne) {
      const next = turns(at) > e.red * (0.42 + 0.53 * gas) && at < e.gears.length && this.slip < 0.7 ? at + 1 : at > 1 && turns(at - 1) < e.red * (0.34 + 0.5 * gas) ? at - 1 : at;
      if (next !== at) {
        this.gear = next;
        this.shifting = e.shift;
        this.rested = 0;
      }
    }
    // Kalkışta debriyaj kaçırır: motor tekerlekten hızlı döner.
    const wheels = turns(Math.max(1, this.gear));
    const free = e.idle + (e.curve === "electric" ? 0 : gas * e.red * 0.42);
    const spun = this.slip > 0.3 && this.spec.drive !== "front" ? gas * this.slip * e.red * 0.3 : 0;
    const want = this.shifting > 0 ? wheels * 0.96 : Math.min(e.red * 1.02, Math.max(e.idle, wheels + spun, free * (1 - wheels / (e.red * 0.6))));
    this.rpm += (want - this.rpm) * (1 - Math.exp(-dt * (this.shifting > 0 ? 9 : 14)));
    this.load += ((this.shifting > 0 ? 0 : gas) - this.load) * (1 - Math.exp(-dt * 12));
    if (this.shifting > 0) return 0;
    const ratio = e.gears[Math.max(1, this.gear) - 1];
    if (gas > 0) return ((pull(e, this.rpm) * ratio * 0.9) / wheel) * gas;
    // Gaz kesilince motor frenler; elektrikli araba enerjiyi geri alır.
    const hold = e.curve === "electric" ? 0.11 * this.spec.mass * Math.min(1, Math.abs(this.ahead) / 6) : e.torque * 0.16 * (this.rpm / e.red) * (ratio / wheel);
    return -hold * Math.min(1, Math.abs(this.ahead));
  }

  step(dt: number, pedals: Pedals, world: Surroundings) {
    const { spec } = this;
    let [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let ahead = this.vx * c + this.vy * s;
    let aside = -this.vx * s + this.vy * c;
    this.ahead = ahead;
    const before = ahead;
    const v = Math.abs(ahead);
    const surface = (this.paved ? 1 : 0.62) * this.surface * FORGIVING;

    // Tam kırınca ön lastik tutuşunun tepesine gelir, ötesine geçmez: hızlıyken direksiyon az döner.
    const most = Math.min(0.6, (spec.base * spec.grip[0] * surface * G) / Math.max(v * v, 1) + 0.034);
    const beta = v > 4 && ahead > 0 ? Math.atan2(aside, ahead) : 0;
    // Kuyruk atınca direksiyon kendiliğinden gidiş yönüne toplar.
    const astray = beta - clamp(beta, -0.16, 0.16);
    const catching = clamp(astray * 0.9, -0.42, 0.42);
    const want = clamp(clamp(pedals.steer, -1, 1) * most + catching, -0.62, 0.62);
    // Hafif araba direksiyona anında uyar, ağır araç biraz bekletir.
    const agile = clamp(1.25 - spec.mass / 16000, 0.5, 1.2);
    const quick = (Math.abs(want) > Math.abs(this.steer) ? 4.6 : 7.5) * (0.4 + most) * agile;
    this.steer += clamp(want - this.steer, -quick * dt, quick * dt);

    if (!this.airborne) {
      const back = pedals.brake > 0 && ahead < 0.8 && pedals.gas === 0;
      const halting = (pedals.gas > 0 && ahead < -0.6) || (pedals.brake > 0 && !back);
      const power = this.drive(dt, back ? pedals.brake * 0.75 : ahead < -0.6 ? 0 : pedals.gas, back);
      const engine = back ? (v > 9 ? 0 : -Math.max(0, power)) : power * (ahead < -0.3 && power < 0 ? -1 : 1);

      const { mass, front } = spec;
      const [a, b] = [spec.base * (1 - front), spec.base * front];
      const shift = clamp((mass * this.push * spec.center) / spec.base, -mass * G * 0.32, mass * G * 0.32);
      const [capF, capR] = [Math.max(0, mass * G * front - shift) * spec.grip[0] * surface, Math.max(0, mass * G * (1 - front) + shift) * spec.grip[1] * surface];

      const share = spec.drive === "front" ? 1 : spec.drive === "rear" ? 0 : 0.42;
      const stop = halting ? Math.min(spec.brakes * mass * Math.max(pedals.brake, pedals.gas * (ahead < -0.6 ? 1 : 0)), (v * mass) / dt) * -Math.sign(ahead) : 0;
      let fxF = engine * share + stop * 0.64;
      let fxR = engine * (1 - share) + stop * 0.36;
      const [askF, askR] = [Math.abs(fxF) / (capF || 1), Math.abs(fxR) / (capR || 1)];
      fxF = clamp(fxF, -capF * 0.97, capF * 0.97);
      fxR = clamp(fxR, -capR * 0.97, capR * 0.97);
      const locked = pedals.hand && v > 0.4;
      if (pedals.hand) fxR = -Math.sign(ahead) * Math.min(capR * 0.72, (v * mass) / dt);

      // Gaza ya da frene harcanan tutuş yana kalmaz.
      const side = (cap: number, fx: number, floor: number) => Math.sqrt(Math.max(cap * cap - fx * fx, (cap * floor) ** 2));
      const loose = 0.42 + spec.calm * 0.34;
      const latF = side(capF, fxF, 0.62);
      const latR = locked ? capR * 0.34 : side(capR, fxR, loose);
      const [cf, sf] = [Math.cos(this.steer), Math.sin(this.steer)];
      const vyF = aside + a * this.spin;
      const slipF = Math.atan2(-sf * ahead + cf * vyF, Math.abs(cf * ahead + sf * vyF) + 2.4);
      const slipR = Math.atan2(aside - b * this.spin, v + 2.4);
      const [fyF, fyR] = [-latF * bite(slipF), -latR * bite(slipR)];

      const drag = 0.6 * spec.drag * ahead * v + mass * G * (this.paved ? 0.013 : 0.11) * Math.sign(ahead) * Math.min(1, v * 2);
      const ax = (fxF * cf - fyF * sf + fxR - drag) / mass - G * Math.sin(this.pitch) * 0.8;
      let ay = (fyF * cf + fxF * sf + fyR) / mass;
      const inertia = (mass * (spec.length ** 2 + spec.width ** 2)) / 12.5;
      let turn = (a * (fyF * cf + fxF * sf) - b * fyR) / inertia;
      // Denge kontrolü: araba, direksiyonun istediği ve yolun izin verdiği kadar döner. Arkadan itişlide gaz kuyruğu biraz bırakır.
      if (v > 2.5) {
        const most = spec.grip[0] * surface * G;
        const limit = (most * 0.94) / Math.max(v, 4);
        const asked = clamp((ahead * Math.tan(clamp(this.steer - catching, -0.62, 0.62))) / spec.base, -limit, limit);
        // Arkadan itişlide tam kırıp gaza basmak kuyruğu açar; el freni her arabada.
        const swing = share < 0.3 ? pedals.gas * clamp(Math.abs(pedals.steer) * 2 - 1, 0, 1) * clamp((0.62 - spec.calm) * 1.5, 0, 0.72) * clamp((24 - v) / 10, 0, 1) : 0;
        const open = pedals.hand ? 1 : swing;
        this.tail += (open - this.tail) * (1 - Math.exp(-dt * (open > this.tail ? (pedals.hand ? 14 : 2.2) : 2.8)));
        const held = (1 - this.tail) * Math.min(1, (v - 2.5) / 4);
        turn += (asked - this.spin) * (0.6 + 13 * agile * held);
        // Lastik arabayı burnunun gösterdiği yöne, yolun izin verdiği kadar iter.
        const want = clamp(this.spin * ahead - aside * 7 * agile, -most, most);
        ay += (want - ay) * held * (0.66 + spec.calm * 0.26);
      } else this.tail = 0;
      // Drift açısının bir sınırı var: kuyruk o açıda asılı kalır, araba kendi çevresinde dönmez.
      if (ahead > 3) {
        const hang = pedals.hand ? 0.95 : 0.46 - spec.calm * 0.26;
        const over = beta - clamp(beta, -hang, hang);
        turn += over * 26 - (over ? this.spin * 3.2 * (over * this.spin < 0 ? 1 : 0) : 0);
      }
      turn -= this.spin * (v < 3 ? 1.6 : 0.25);

      // Hız dünya ekseninde saklanır, dönüş payı bir sonraki adımda kendiliğinden gelir; burada eklenirse iki kez sayılır.
      ahead += ax * dt;
      aside += ay * dt;
      this.spin += turn * dt;
      const idle = pedals.gas === 0 && (!back || pedals.hand);
      if (idle && Math.abs(ahead) < 0.22 && Math.abs(this.pitch) < 0.1) [ahead, aside, this.spin] = [0, aside * 0.8, this.spin * 0.8];

      const spinning = engine > 0 ? Math.max(0, Math.max(askF * (share > 0 ? 1 : 0), askR * (share < 1 ? 1 : 0)) - 1) : 0;
      const sliding = Math.max(Math.abs(slipR), Math.abs(slipF) * 0.8) - 0.16;
      const now = clamp(Math.max(sliding * 4.2 * Math.min(1, v / 6), Math.min(0.85, spinning * 1.3), locked ? 0.55 : 0, halting && (askF > 1 || askR > 1) && v > 7 ? 0.4 : 0), 0, 1);
      this.slip += (now - this.slip) * (1 - Math.exp(-dt * 16));
    } else this.slip = 0;

    this.vx = ahead * c - aside * s;
    this.vy = ahead * s + aside * c;
    this.heading += this.spin * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.push += ((ahead - before) / dt - this.push) * (1 - Math.exp(-dt * 9));

    this.collide(world);

    // Yer: iki dingilin altına bakılır, araba eğime yatar.
    [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    const half = spec.base / 2;
    const front = world.floor(this.x + c * half, this.y + s * half, this.z);
    const rear = world.floor(this.x - c * half, this.y - s * half, this.z);
    const ground = (front.z + rear.z) / 2;
    this.surface = Math.min(front.grip ?? 1, rear.grip ?? 1);
    if (this.z > ground + 0.25 || (this.airborne && this.z > ground)) {
      this.airborne = true;
      this.vz -= 14 * dt;
      this.z = Math.max(ground, this.z + this.vz * dt);
      this.pitch += (clamp(this.vz * 0.03, -0.3, 0.3) - this.pitch) * dt * 2;
    }
    if (this.z <= ground + 0.25) {
      if (this.airborne) this.crash = Math.max(this.crash, -this.vz * 0.5);
      this.airborne = false;
      this.vz = 0;
      this.z = ground;
      this.pitch += (Math.atan2(front.z - rear.z, spec.base) - this.pitch) * (1 - Math.exp(-dt * 14));
    }
    this.paved = front.paved || rear.paved;
    this.ahead = this.vx * c + this.vy * s;
    this.aside = -this.vx * s + this.vy * c;
  }

  /** Araba boyunca dizili daireler duvardan dışarı itilir. */
  private collide(world: Surroundings) {
    const { length, width } = this.spec;
    const r = width / 2 + 0.04;
    const n = Math.max(2, Math.ceil(length / (width * 0.95)));
    for (let i = 0; i < n; i++) {
      const at = (i / (n - 1) - 0.5) * (length - 2 * r);
      const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
      world.hits(this.x + c * at, this.y + s * at, this.z, r, (nx, ny, deep, ox = 0, oy = 0) => {
        this.x += nx * deep;
        this.y += ny * deep;
        const into = (this.vx - ox) * nx + (this.vy - oy) * ny;
        if (into >= 0) return;
        this.crash = Math.max(this.crash, -into);
        this.vx -= nx * into * 1.22;
        this.vy -= ny * into * 1.22;
        // Duvara sürtünerek yavaşlar ve burnu duvar boyunca döner.
        const rub = Math.min(0.12, -into * 0.012);
        this.vx *= 1 - rub;
        this.vy *= 1 - rub;
        const lever = (c * ny - s * nx) * at;
        this.spin = clamp(this.spin + clamp(lever * -into * 0.22, -1.4, 1.4), -2.6, 2.6);
      });
    }
  }
}
