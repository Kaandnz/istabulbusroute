/** Sürülen arabanın hareketi. Oyun gibi affedici, ama ağırlığı ve kayması olan bir araba. Three.js gerektirmez. */

export interface Pedals {
  /** 0..1 */
  gas: number;
  brake: number;
  /** -1 sağ, 1 sol */
  steer: number;
  hand: boolean;
}
export interface Handling {
  length: number;
  width: number;
  base: number;
  top: number;
  pull: number;
  grip: number;
}
/** Arabanın çevresi: yer, duvarlar ve öteki arabalar. */
export interface Surroundings {
  /** `z` yüksekliğindeki arabanın altındaki yüzey. */
  floor(x: number, y: number, z: number): { z: number; paved: boolean };
  /** (x, y) merkezli `r` yarıçaplı daireye değen engeller: dışa doğru yön, gömülme ve engelin hızı. */
  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number, vx?: number, vy?: number) => void): void;
}

const GRAVITY = 14;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export class Motion {
  x = 0;
  y = 0;
  z = 0;
  /** Doğudan saat yönünün tersine, radyan. */
  heading = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  /** Dönme hızı, radyan/s. */
  spin = 0;
  /** Direksiyonun o anki açısı, radyan. */
  steer = 0;
  /** İleri ve yana hız, m/s. */
  ahead = 0;
  aside = 0;
  /** Boylamasına ivme; gövde buna göre yatar. */
  push = 0;
  pitch = 0;
  paved = true;
  airborne = false;
  /** Lastiklerin kayması, 0..1. */
  slip = 0;
  /** Son adımdaki en sert çarpma, m/s. */
  crash = 0;

  spec: Handling;
  constructor(spec: Handling) {
    this.spec = spec;
  }

  place(x: number, y: number, heading: number, z = 0) {
    Object.assign(this, { x, y, z, heading, vx: 0, vy: 0, vz: 0, spin: 0, steer: 0, ahead: 0, aside: 0, push: 0, slip: 0, crash: 0, airborne: false });
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  step(dt: number, pedals: Pedals, world: Surroundings) {
    const { spec } = this;
    let [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let ahead = this.vx * c + this.vy * s;
    let aside = -this.vx * s + this.vy * c;
    const before = ahead;
    const v = Math.abs(ahead);

    // Direksiyon hızlandıkça ağırlaşır; araba yolda kalır.
    const most = 0.62 / (1 + (v / 13) ** 1.35);
    const want = clamp(pedals.steer, -1, 1) * most;
    const quick = (Math.abs(want) > Math.abs(this.steer) ? 5.2 : 8) * (0.35 + most);
    this.steer += clamp(want - this.steer, -quick * dt, quick * dt);

    if (!this.airborne) {
      const rough = this.paved ? 1 : 0.62;
      const back = pedals.brake > 0 && ahead < 1.2 && pedals.gas === 0;
      let force = 0;
      if (pedals.gas > 0) force += ahead < -0.5 ? 15 * pedals.gas : spec.pull * pedals.gas * rough * Math.max(0, 1 - (v / (spec.top * (this.paved ? 1 : 0.5))) ** 1.7);
      if (back) force -= spec.pull * 0.62 * pedals.brake * Math.max(0, 1 - v / 9);
      else if (pedals.brake > 0) force -= Math.min(15 * pedals.brake, Math.max(0, ahead) / dt);
      // Yuvarlanma ve hava direnci; gaz kesilince motor da frenler.
      const drag = (this.paved ? 0.35 : 2.2) + v * 0.018 + (pedals.gas || back ? 0 : 1.3);
      force -= Math.sign(ahead) * Math.min(drag, v / dt);
      if (pedals.hand) force -= Math.sign(ahead) * Math.min(7, v / dt);
      force -= Math.sin(this.pitch) * 9.8 * 0.55;
      ahead += force * dt;

      // Yan kayma söner; el freninde arka lastikler bırakır.
      const hold = spec.grip * (pedals.hand && v > 3 ? 0.16 : 1) * (this.paved ? 1 : 0.55);
      const lost = Math.min(Math.abs(aside), hold * (0.55 + Math.abs(aside) * 0.32) * 3.2 * dt);
      aside -= Math.sign(aside) * lost;
      // Kayarken yitirilen yan hızın bir kısmı ileri akar.
      if (v > 4 && !pedals.hand) ahead += Math.sign(ahead) * lost * 0.16;

      const limit = (spec.grip * (pedals.hand ? 1.9 : 1.12) * (this.paved ? 1 : 0.7)) / Math.max(v, 3);
      let turn = clamp((ahead * Math.tan(this.steer)) / spec.base, -limit, limit);
      if (pedals.hand && v > 5) turn += pedals.steer * 0.75 * Math.min(1, v / 14);
      this.spin += (turn - this.spin) * (1 - Math.exp(-dt * (pedals.hand ? 4.5 : 11)));
      this.slip = clamp((Math.abs(aside) - 1.6) / 5 + (pedals.hand && v > 4 ? 0.45 : 0) + (pedals.brake > 0.8 && !back && v > 9 ? 0.3 : 0), 0, 1);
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
    if (this.z > ground + 0.25 || (this.airborne && this.z > ground)) {
      this.airborne = true;
      this.vz -= GRAVITY * dt;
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
