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
  /** Yayların yumuşaklığı; 1 sıradan araba. */
  sway?: number;
}
/** Arabanın çevresi: yer, duvarlar ve öteki arabalar. */
export interface Surroundings {
  /** `z` yüksekliğindeki arabanın altındaki yüzey. `grip`: yağmurda ve karda 1'den az. `rough`: parke 1, asfalt 0. */
  floor(x: number, y: number, z: number): { z: number; paved: boolean; grip?: number; rough?: number };
  /** (x, y) merkezli `r` yarıçaplı daireye değen engeller: dışa doğru yön, gömülme, engelin hızı ve itilebiliyorsa kütlesi (kg). */
  hits(x: number, y: number, z: number, r: number, hit: (nx: number, ny: number, deep: number, vx?: number, vy?: number, mass?: number) => void): void;
  /** Arazinin eğimi (dh/dx, dh/dy); yoksa yer düzdür. `z` yine yerden ölçülür. */
  slope?(x: number, y: number): [gx: number, gy: number];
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
  /** Son adımlardaki en sert çarpma, m/s, ve nereden geldiği: burna göre açı, sol artı. */
  crash: number;
  crashAt?: number;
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
/** Şehirde keskin dönülebilsin diye lastikler gerçeğinden iyi tutar. */
const FORGIVING = 1.55;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Arabanın saçı duvara sürterken ve başka arabaya dayanırken. */
const RUB = 0.34;
const FLAT: [number, number] = [0, 0];
/** Ezilen saç enerjiyi yutar, geri vermez. */
const BOUNCE = 0.02;
/** Yolun küçük pürüzleri, gidilen metreye göre; -1..1. */
const grain = (s: number) => (Math.sin(s * 5.1) + 0.7 * Math.sin(s * 11.7 + 1) + 0.5 * Math.sin(s * 19.3 + 2)) / 2.2;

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
  crashAt = 0;
  /** Duvara sürterkenki hız, m/s; kasisin ve kaldırımın vuruşu, m/s. */
  scrape = 0;
  bump = 0;
  /** Yaylar üstündeki gövde: yana yatma (sola dönerken artı), öne dalma, inip kalkma (metre). */
  lean = 0;
  nod = 0;
  heave = 0;
  /** Yanal ivme, m/s²; sola artı. */
  swing = 0;
  /** Tekerleklerin yer düzlemine göre yüksekliği: ön sağ, ön sol, arka sağ, arka sol. */
  readonly tread: [number, number, number, number] = [0, 0, 0, 0];
  rpm = 0;
  gear = 1;
  load = 0;
  private shifting = 0;
  /** Sürücünün niyeti: gaz bırakılınca hemen unutulmaz, vites virajda bekler. */
  private urge = 0;
  /** Debriyajın kavraması, 0..1. */
  private clutch = 1;
  private rested = 0;
  private surface = 1;
  /** Kuyruğun ne kadar boşta olduğu, 0..1: el freni ve arkadan itişte gaz açar, kendiliğinden kapanır. */
  private tail = 0;
  /** Ayağın pedaldaki yeri: ağır araçta gaz ve fren geç dolar. */
  private gas = 0;
  private press = 0;
  /** Durunca geri vitese geçmeden beklenen süre. */
  private pause = 0;
  /** Gövdenin mutlak hızları (yatma, dalma, kalkma) ve tekerleğe binen yük payı. */
  private leaning = 0;
  private nodding = 0;
  private heaving = 0;
  private weight = 1;
  private tilt = 0;
  private rough = 0;
  private under: [number, number, number, number] = [0, 0, 0, 0];
  private gone = 0;
  /** Yokuşun geriye çektiği ivme. */
  private uphill = 0;
  /** İtilen araba: hızı ve temasın kalan süresi. */
  private shove = { vx: 0, vy: 0, left: 0 };

  spec: Handling;
  constructor(spec: Handling) {
    this.spec = spec;
    this.rpm = spec.engine.idle;
  }

  place(x: number, y: number, heading: number, z = 0) {
    Object.assign(this, { x, y, z, heading, vx: 0, vy: 0, vz: 0, spin: 0, steer: 0, ahead: 0, aside: 0, push: 0, slip: 0, crash: 0, scrape: 0, bump: 0, airborne: false, gear: 1, rpm: this.spec.engine.idle, load: 0, shifting: 0, clutch: 1, urge: 0, tail: 0 });
    Object.assign(this, { lean: 0, nod: 0, heave: 0, swing: 0, leaning: 0, nodding: 0, heaving: 0, tilt: 0, pitch: 0, gas: 0, press: 0, pause: 0, uphill: 0, weight: 1 });
    this.shove.left = 0;
    this.tread.fill(0);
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
    else if (this.gear < 1 && (gas > 0 || this.ahead > -0.3)) this.gear = 1;
    // Yokuş yukarı vitesi uzun tutar.
    const climb = clamp(this.uphill / G, 0, 0.2) * gas;
    this.urge = gas > this.urge ? gas : Math.max(gas, this.urge - dt / 3.2);
    const { urge } = this;
    const at = Math.max(1, this.gear);
    if (this.gear > 0 && this.rested > 0.9 && !this.airborne) {
      const now = turns(at) / e.red;
      let next = at;
      // Büyütme yalnız ayak gazdayken ya da uzun süre boşta gidince; virajda ve kısa kesmede vites durur.
      if (now > Math.min(0.96, 0.4 + 0.55 * urge + climb) && at < e.gears.length && this.slip < 0.7 && (gas > 0.12 || now > 0.98)) next = at + 1;
      // Küçültme tek hamlededir: devri yerine oturan vitese doğrudan iner.
      else if (at > 1 && now < (gas > 0.8 ? 0.42 : gas > 0.12 ? 0.3 + 0.1 * gas : 0.24) + climb * 0.8) {
        next = at - 1;
        while (next > 1 && turns(next - 1) < e.red * (gas > 0.5 ? 0.62 : 0.4)) next--;
      }
      if (next !== at) {
        this.gear = next;
        this.shifting = e.shift;
        this.rested = 0;
      }
    }
    // Kalkışta debriyaj kaçırır: motor tekerlekten hızlı döner.
    const wheels = turns(Math.max(1, this.gear));
    const free = e.curve === "electric" ? 0 : e.idle + gas * e.red * 0.3;
    const spun = this.slip > 0.3 && this.spec.drive !== "front" && this.shifting === 0 && this.rested > 0.8 ? gas * this.slip * e.red * 0.14 : 0;
    // Tekerlek devre yetişene dek motor bekler, sonra onunla tırmanır; arada düşüp yeniden çıkmaz.
    const want = this.shifting > 0 ? Math.max(e.idle, wheels) : Math.min(e.red * 1.02, Math.max(e.idle, ((wheels + spun) ** 5 + free ** 5) ** 0.2));
    this.rpm += (want - this.rpm) * (1 - Math.exp(-dt * (this.shifting > 0 ? 2.6 / e.shift : 14)));
    this.clutch += clamp((this.shifting > 0 ? 0 : 1) - this.clutch, -dt / 0.07, dt / (0.1 + e.shift * 0.35));
    this.load += (gas * (0.74 + 0.26 * this.clutch) * clamp(0.92 + (this.uphill / G) * 1.6, 0.6, 1) - this.load) * (1 - Math.exp(-dt * 12));
    const ratio = e.gears[Math.max(1, this.gear) - 1];
    if (gas > 0) return ((pull(e, this.rpm) * ratio * 0.9) / wheel) * gas * this.clutch;
    // Gaz kesilince motor frenler; elektrikli araba enerjiyi geri alır.
    const hold = e.curve === "electric" ? 0.11 * this.spec.mass * Math.min(1, Math.abs(this.ahead) / 6) : e.torque * 0.16 * (this.rpm / e.red) * (ratio / wheel);
    return -hold * Math.min(1, Math.abs(this.ahead)) * this.clutch;
  }

  step(dt: number, pedals: Pedals, world: Surroundings) {
    if (!(dt > 0)) return;
    const { spec } = this;
    let [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    let ahead = this.vx * c + this.vy * s;
    let aside = -this.vx * s + this.vy * c;
    this.ahead = ahead;
    const before = ahead;
    const v = Math.abs(ahead);
    const surface = (this.paved ? 1 : 0.62) * this.surface * FORGIVING;
    // Ağır ve yüksek araç viraja yavaş girer, geç toplar.
    const heavy = clamp((spec.mass - 1400) / 9000, 0, 1);
    const tall = clamp(0.36 + (0.44 * spec.width) / (2 * spec.center), 0.8, 1) * (1 - heavy * 0.26);
    const [gx, gy] = world.slope?.(this.x, this.y) ?? FLAT;
    this.uphill = G * (gx * c + gy * s);
    const cross = G * (gy * c - gx * s);
    this.gas += clamp(pedals.gas - this.gas, -14 * dt, (8 - heavy * 5.4) * dt);
    this.press += clamp(pedals.brake - this.press, -12 * dt, (7 - heavy * 4.4) * dt);
    this.scrape = 0;
    let [pushed, thrown] = [0, 0];

    // Tam kırınca ön lastik tutuşunun tepesine gelir, ötesine geçmez: hızlıyken direksiyon az döner.
    const most = Math.min(0.68, (spec.base * spec.grip[0] * surface * tall * G) / Math.max(v * v, 1) + 0.034);
    const beta = v > 4 && ahead > 0 ? Math.atan2(aside, ahead) : 0;
    // Kuyruk atınca direksiyon kendiliğinden gidiş yönüne toplar.
    const astray = beta - clamp(beta, -0.16, 0.16);
    const catching = clamp(astray * 0.9, -0.42, 0.42);
    const want = clamp(clamp(pedals.steer, -1, 1) * most + catching, -0.7, 0.7);
    // Hafif araba direksiyona anında uyar, ağır araç biraz bekletir.
    const agile = clamp(1.25 - spec.mass / 16000, 0.5, 1.2);
    // Tuş açık ya da kapalıdır, el ise direksiyonu çevirir: hızlandıkça daha sakin kırar, bırakınca daha çabuk toplar.
    const turning = (0.09 + Math.min(0.16, v * 0.005)) / Math.max(0.98, agile);
    const away = Math.abs(want) > Math.abs(this.steer) && want * this.steer >= 0;
    const quick = (most / turning) * (away ? 1 : 1.6) + Math.abs(catching) * 5;
    const pace = clamp((want - this.steer) * 16, -quick, quick);
    this.steer += pace * dt;

    if (!this.airborne) {
      // Fren arabayı önce durdurur; basılı kalırsa bir an sonra geri vites girer.
      if (pedals.brake === 0) this.pause = 0;
      else if (ahead > 0.8 || (this.gear > 0 && ahead < -0.3)) this.pause = 0.35;
      else this.pause = Math.max(0, this.pause - dt);
      const back = pedals.brake > 0 && ahead < 0.8 && pedals.gas === 0 && this.pause === 0;
      const halting = (pedals.gas > 0 && ahead < -0.6) || (pedals.brake > 0 && !back);
      const power = this.drive(dt, back ? this.press * 0.75 : ahead < -0.6 ? 0 : pedals.gas && this.gas, back);
      const engine = back ? (v > 9 ? 0 : -Math.max(0, power)) : power * (ahead < 0 && power < 0 ? -1 : 1);

      const { mass, front } = spec;
      const [a, b] = [spec.base * (1 - front), spec.base * front];
      const shift = clamp((mass * this.push * spec.center) / spec.base, -mass * G * 0.32, mass * G * 0.32);
      // Virajda yük dış tekerleklere biner; yüklenen lastik payına düşenden az tutar. Zıplayan araba da az tutar.
      const over = Math.min(1, (Math.abs(this.swing) * spec.center * 2.3) / (G * spec.width));
      const hold = surface * this.weight * (1 - 0.13 * over * over);
      const [capF, capR] = [Math.max(0, mass * G * front - shift) * spec.grip[0] * hold, Math.max(0, mass * G * (1 - front) + shift) * spec.grip[1] * hold];

      const share = spec.drive === "front" ? 1 : spec.drive === "rear" ? 0 : 0.42;
      const stop = halting ? Math.min(spec.brakes * mass * Math.max(this.press, this.gas * (ahead < -0.6 ? 1 : 0)), (v * mass) / dt) * -Math.sign(ahead) : 0;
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
      const latF = side(capF, fxF, 0.62) * tall;
      const latR = (locked ? capR * 0.34 : side(capR, fxR, loose)) * tall;
      const [cf, sf] = [Math.cos(this.steer), Math.sin(this.steer)];
      const vyF = aside + a * this.spin;
      const slipF = Math.atan2(-sf * ahead + cf * vyF, Math.abs(cf * ahead + sf * vyF) + 2.4);
      const slipR = Math.atan2(aside - b * this.spin, v + 2.4);
      const [fyF, fyR] = [-latF * bite(slipF), -latR * bite(slipR)];

      const drag = 0.6 * spec.drag * ahead * v + mass * G * (this.paved ? 0.013 : 0.11) * Math.sign(ahead) * Math.min(1, v * 2);
      const ax = (fxF * cf - fyF * sf + fxR - drag) / mass - G * Math.sin(this.pitch) * 0.8 - this.uphill;
      let ay = (fyF * cf + fxF * sf + fyR) / mass;
      const inertia = (mass * (spec.length ** 2 + spec.width ** 2)) / 12.5;
      let turn = (a * (fyF * cf + fxF * sf) - b * fyR) / inertia;
      // Denge kontrolü: araba, direksiyonun istediği ve yolun izin verdiği kadar döner. Arkadan itişlide gaz kuyruğu biraz bırakır.
      if (v > 2.5) {
        const most = spec.grip[0] * surface * tall * G;
        const limit = (most * 0.94) / Math.max(v, 4);
        const asked = clamp((ahead * Math.tan(clamp(this.steer - catching, -0.7, 0.7))) / spec.base, -limit, limit);
        // Arkadan itişlide tam kırıp gaza basmak kuyruğu açar; el freni her arabada.
        const swing = share < 0.3 ? pedals.gas * clamp(Math.abs(pedals.steer) * 2 - 1, 0, 1) * clamp((0.62 - spec.calm) * 0.6, 0, 0.26) * clamp((24 - v) / 10, 0, 1) : 0;
        const open = pedals.hand ? 1 : swing;
        this.tail += (open - this.tail) * (1 - Math.exp(-dt * (open > this.tail ? (pedals.hand ? 14 : 2.2) : 2.8)));
        const held = (1 - this.tail) * Math.min(1, (v - 2.5) / 4);
        turn += (asked - this.spin) * (0.6 + 8 * agile * held);
        // Lastik arabayı burnunun gösterdiği yöne, yolun izin verdiği kadar iter.
        // Virajda burun gidişin biraz içine bakar: lastik ancak kayarak tutar, yumuşak araba daha çok.
        const drift = this.spin * ahead * ahead * (0.0036 + (1 - spec.calm) * 0.0042);
        const want = clamp(this.spin * ahead - (aside + drift) * 4.4 * agile, -most, most);
        ay += (want - ay) * held * (0.5 + spec.calm * 0.26);
      } else this.tail = 0;
      // Drift açısının bir sınırı var: kuyruk o açıda asılı kalır, araba kendi çevresinde dönmez.
      if (ahead > 3) {
        const hang = pedals.hand ? 0.95 : 0.46 - spec.calm * 0.26;
        const over = beta - clamp(beta, -hang, hang);
        turn += over * 26 - (over ? this.spin * 3.2 * (over * this.spin < 0 ? 1 : 0) : 0);
      }
      turn -= this.spin * (v < 3 ? 1.6 : 0.25);

      // Hız dünya ekseninde saklanır, dönüş payı bir sonraki adımda kendiliğinden gelir; burada eklenirse iki kez sayılır.
      [pushed, thrown] = [ax, ay];
      ahead += ax * dt;
      aside += (ay - cross) * dt;
      this.spin += turn * dt;
      const idle = pedals.gas === 0 && (!back || pedals.hand);
      // Frende ve el freninde yokuşta da durur; pedalsız araba ancak düzde durur, yokuşta kayar.
      const pulling = Math.abs(this.uphill + G * Math.sin(this.pitch) * 0.8);
      const gripped = (pedals.hand && !pedals.gas) || (halting && ahead * before >= 0);
      if (gripped ? Math.abs(ahead) < 0.3 && pulling < 5.5 * hold : idle && Math.abs(ahead) < 0.22 && pulling < 0.3) [ahead, aside, this.spin] = [0, aside * 0.8, this.spin * 0.8];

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
    this.gone += ahead * dt;
    this.push += ((ahead - before) / dt - this.push) * (1 - Math.exp(-dt * 9));
    this.swing += (thrown - this.swing) * (1 - Math.exp(-dt * 12));

    this.collide(world, dt);

    // Yer: dört tekerleğin altına bakılır, araba eğime yatar.
    [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    const half = spec.base / 2;
    const track = spec.width * 0.42;
    const { tread } = this;
    let [paved, grip, rough] = [false, 1, 0];
    for (let i = 0; i < 4; i++) {
      const [along, side] = [i < 2 ? half : -half, i % 2 ? track : -track];
      const f = world.floor(this.x + c * along - s * side, this.y + s * along + c * side, this.z);
      this.under[i] = f.z;
      paved ||= f.paved;
      grip = Math.min(grip, f.grip ?? 1);
      rough = Math.max(rough, f.rough ?? 0);
    }
    const [fr, fl, rr, rl] = this.under;
    const [front, rear] = [(fr + fl) / 2, (rr + rl) / 2];
    const ground = (front + rear) / 2;
    const [was, bowed] = [this.z, this.pitch];
    this.surface = grip;
    if (this.z > ground + 0.25 || (this.airborne && this.z > ground)) {
      this.airborne = true;
      this.vz -= 14 * dt;
      this.z = Math.max(ground, this.z + this.vz * dt);
      this.pitch += (clamp(this.vz * 0.03, -0.3, 0.3) - this.pitch) * dt * 2;
    }
    if (this.z <= ground + 0.25) {
      if (this.airborne) {
        this.crash = Math.max(this.crash, -this.vz * 0.5);
        this.bump = Math.max(this.bump, -this.vz);
        this.heaving = Math.min(this.heaving, this.vz * 0.5);
      }
      this.airborne = false;
      this.vz = 0;
      // Lastik basamağa bir anda değil, yuvarlanarak çıkar.
      const climb = (3 + this.speed * 0.6) * dt;
      this.z += clamp(ground - this.z, -climb, climb);
      this.pitch += (Math.atan2(front - rear, spec.base) - this.pitch) * (1 - Math.exp(-dt * 22));
    }
    this.paved = paved;
    this.rough = Math.max(rough, paved ? 0.06 : 0.55);
    const level = 1 - Math.exp(-dt * 34);
    for (let i = 0; i < 4; i++) {
      const plane = this.z + Math.tan(this.pitch) * (i < 2 ? half : -half);
      const want = this.airborne ? -0.07 : clamp(this.under[i] - plane, -0.16, 0.16);
      const step = Math.abs(want - tread[i]);
      if (step > 0.035 && !this.airborne) this.bump = Math.max(this.bump, step * Math.min(12, 2 + this.speed));
      tread[i] += (want - tread[i]) * level;
    }
    this.ride(dt, pushed, thrown, this.z - was, this.pitch - bowed, Math.atan2((tread[1] + tread[3] - tread[0] - tread[2]) / 2, track * 2));
    this.ahead = this.vx * c + this.vy * s;
    this.aside = -this.vx * s + this.vy * c;
  }

  /**
   * Yaylar: gövde yerin ve ivmenin istediği yere amortisörle, biraz aşarak gider. Hızlar mutlaktır: yer aniden
   * yükselirse gövde önce eski yerinde kalır, sonra yaylanır.
   */
  private ride(dt: number, ax: number, ay: number, rise: number, bow: number, tilt: number) {
    const { spec } = this;
    const soft = spec.sway ?? 1;
    const heavy = clamp((spec.mass - 1400) / 9000, 0, 1);
    const w = 2 * Math.PI * clamp(1.98 - 0.35 * soft - heavy * 0.4, 0.95, 1.8);
    // Amortisör: yatma bir kez oturur, burun ve kasis bir tur yaylanıp söner.
    const [firm, nose, damp] = [2 * 0.72 * w, 2 * 0.62 * w, 2 * 0.42 * w];
    const give = soft ** 0.8 * (spec.center / 0.52) ** 0.4;
    const lean = this.airborne ? 0 : clamp(ay * 0.0042 * give, -0.09, 0.09) + tilt;
    const nod = this.airborne ? 0 : clamp(-ax * 0.0032 * give, -0.06, 0.06);
    const rock = this.airborne ? 0 : this.rough * Math.min(1, Math.abs(this.ahead) / 7);
    const [near, far] = [grain(this.gone), grain(this.gone * 0.83 + 40)];

    this.leaning += (-w * w * (this.lean - lean) - firm * (this.leaning - (tilt - this.tilt) / dt) + (near - far) * rock * 4.5) * dt;
    this.lean += this.leaning * dt;
    this.nodding += (-w * w * (this.nod - nod) - nose * (this.nodding + bow / dt) + far * rock * 2.6) * dt;
    this.nod += this.nodding * dt + bow;
    const spring = -w * w * (this.heave - (this.airborne ? 0.05 : 0)) - damp * (this.heaving - rise / dt);
    this.heaving += (spring + near * rock * 6) * dt;
    this.heave += this.heaving * dt - rise;
    this.tilt = tilt;
    this.weight = clamp(1 + (spring / G) * 0.3, 0.7, 1.15);
    // Yay sonuna dayanır.
    if (Math.abs(this.lean) > 0.24) [this.lean, this.leaning] = [clamp(this.lean, -0.24, 0.24), this.leaning * -0.1];
    if (Math.abs(this.nod) > 0.2) [this.nod, this.nodding] = [clamp(this.nod, -0.2, 0.2), this.nodding * -0.1];
    if (this.heave < -0.11 || this.heave > 0.14) [this.heave, this.heaving] = [clamp(this.heave, -0.11, 0.14), this.heaving * -0.1];
  }

  /**
   * Araba boyunca dizili daireler engelden dışarı itilir. Çarpma esnemez: duvara giren hız ezilen saçta kaybolur,
   * duvar boyunca olan hız sürtünmeyle azalır, vuruşun kolu arabayı döndürür.
   */
  private collide(world: Surroundings, dt: number) {
    const { length, width, mass } = this.spec;
    const { shove } = this;
    const inertia = (length ** 2 + width ** 2) / 12.5;
    const r = width / 2 + 0.04;
    const n = Math.max(2, Math.ceil(length / (width * 0.95)));
    const [c, s] = [Math.cos(this.heading), Math.sin(this.heading)];
    if ((shove.left -= dt) > 0) {
      // İtilen arabanın lastikleri yolda sürüklenir.
      const pace = Math.hypot(shove.vx, shove.vy);
      const kept = Math.max(0, 1 - (6 * dt) / Math.max(pace, 0.01));
      shove.vx *= kept;
      shove.vy *= kept;
    }
    let at = 0;
    const touch = (nx: number, ny: number, deep: number, ox = 0, oy = 0, other = 0) => {
      // Duvar yer vermez; itilen araba yavaş yavaş açılır.
      const out = other ? Math.max(0, deep - 0.12) : deep;
      this.x += nx * out;
      this.y += ny * out;
      if (other) {
        if (shove.left > 0) [ox, oy] = [shove.vx, shove.vy];
        else [shove.vx, shove.vy] = [ox, oy];
        shove.left = 0.12;
      }
      // Değdiği nokta ve oranın engele göre hızı
      const [rx, ry] = [c * at - nx * r, s * at - ny * r];
      const [vx, vy] = [this.vx - this.spin * ry - ox, this.vy + this.spin * rx - oy];
      const into = vx * nx + vy * ny;
      if (into >= 0) return;
      const [tx, ty] = [-ny, nx];
      const along = vx * tx + vy * ty;
      const give = 1 + (other ? mass / other : 0);
      const [arm, lever] = [rx * ny - ry * nx, rx * ty - ry * tx];
      // Kütleye bölünmüş vuruş: yüzeye dik ve yüzey boyunca
      const blow = (-into * (into < -2 ? 1 + BOUNCE : 1)) / (give + (arm * arm) / inertia);
      const drag = clamp(-along / (give + (lever * lever) / inertia), -RUB * blow, RUB * blow);
      const [dx, dy] = [nx * blow + tx * drag, ny * blow + ty * drag];
      this.vx += dx;
      this.vy += dy;
      this.spin = clamp(this.spin + (arm * blow + lever * drag) / inertia, -3.4, 3.4);
      if (other) {
        shove.vx -= (dx * mass) / other;
        shove.vy -= (dy * mass) / other;
      }
      this.scrape = Math.max(this.scrape, Math.abs(along));
      if (-into > this.crash) {
        this.crash = -into;
        this.crashAt = Math.atan2(nx * s - ny * c, -nx * c - ny * s);
      }
      // Gövde yaylarının üstünde ileri savrulur: burun dalar, kuyruk kalkar.
      if (blow > 0.8) {
        this.nodding += clamp((dx * c + dy * s) * -0.17, -2.6, 2.6);
        this.leaning += clamp((dy * c - dx * s) * 0.16, -2.2, 2.2);
        this.heaving += Math.min(0.5, blow * 0.04);
      }
    };
    for (let i = 0; i < n; i++) {
      at = (i / (n - 1) - 0.5) * (length - 2 * r);
      world.hits(this.x + c * at, this.y + s * at, this.z, r, touch);
    }
  }
}
