/** Vardiya: durak durak ilerleyen görev. Yolcu, rahatlık ve tarife tutulur; sonunda yıldız verilir. */
export type Ground = "road" | "rail" | "sea" | "air";
export interface ShiftStop {
  name: string;
  x: number;
  y: number;
  /** Çizgideki yeri, metre. */
  at: number;
  /** İlk durağa göre tarifedeki varış, saniye. */
  due: number;
  waiting: number;
}
export type ShiftEvent = "opened" | "boarded" | "closed" | "missed" | "finished";
export interface Card {
  stars: 1 | 2 | 3;
  carried: number;
  comfort: number;
  missed: number;
  /** Tarifeden farkı, saniye; eksi erken. */
  late: number;
  seconds: number;
}

/** Durağın sayıldığı uzaklık, duruş hızı ve kaçtı sayılan uzaklık. */
const WINDOW: Record<Ground, { near: number; aside: number; still: number; lost: number }> = {
  road: { near: 12, aside: 9.5, still: 0.7, lost: 46 },
  rail: { near: 9, aside: 99, still: 0.25, lost: 34 },
  sea: { near: 64, aside: 64, still: 1.8, lost: Infinity },
  air: { near: 7, aside: 99, still: 0.3, lost: Infinity },
};

export class Shift {
  next = 1;
  phase: "start" | "drive" | "board" | "done" = "start";
  aboard = 0;
  carried = 0;
  comfort = 100;
  missed = 0;
  seconds = 0;
  /** Durakta kalan süre ve bu durakta binecekler. */
  hold = 0;
  private boarding = 0;
  private boarded = 0;
  private jolt = 0;
  /** Durağa uzaklık, metre; geçildiyse eksi. */
  left = 0;
  late = 0;
  readonly ground: Ground;
  readonly stops: ShiftStop[];

  constructor(ground: Ground, stops: ShiftStop[]) {
    this.ground = ground;
    this.stops = stops;
    this.open(0);
  }
  get stop(): ShiftStop {
    return this.stops[Math.min(this.next, this.stops.length - 1)];
  }
  /** Bu durakta şimdiye dek binen. */
  get boardedHere(): number {
    return this.boarded;
  }
  get last(): boolean {
    return this.next >= this.stops.length - 1;
  }

  private open(i: number) {
    this.boarding = i === this.stops.length - 1 ? 0 : this.stops[i].waiting;
    this.boarded = 0;
    this.hold = 1.6 + Math.min(5, this.boarding * 0.28);
  }

  /** `s`: aracın durağa hizalanan yerinin çizgideki yeri; `d`: çizgiden ya da iskeleden uzaklığı. */
  step(dt: number, s: number, d: number, speed: number, push: number, crash: number): ShiftEvent[] {
    const out: ShiftEvent[] = [];
    if (this.phase === "done") return out;
    if (this.phase !== "start") this.seconds += dt;
    // Sert fren ve çarpma ayaktakileri savurur; kısa sarsıntı bir kez sayılır.
    this.jolt = Math.max(0, this.jolt - dt);
    if (this.phase === "drive" && this.jolt === 0) {
      const hard = this.ground === "road" ? 5.2 : this.ground === "sea" ? 1.6 : 1.75;
      const cost = crash > 1.2 ? Math.min(30, 6 + crash * 2) : push < -hard ? 5 : 0;
      if (cost) {
        this.comfort = Math.max(0, this.comfort - cost);
        this.jolt = 1.1;
      }
    }

    if (this.phase === "start" || this.phase === "board") {
      this.hold -= dt;
      const due = Math.min(this.boarding, Math.floor((1 - this.hold / (1.6 + Math.min(5, this.boarding * 0.28))) * this.boarding + 0.5));
      while (this.boarded < due) {
        this.boarded++;
        this.aboard++;
        this.carried++;
        out.push("boarded");
      }
      if (this.hold > 0) return out;
      if (this.phase === "board" && this.next >= this.stops.length - 1) {
        this.phase = "done";
        out.push("finished");
        return out;
      }
      if (this.phase === "board") this.next++;
      this.phase = "drive";
      out.push("closed");
      return out;
    }

    const w = WINDOW[this.ground];
    this.left = this.ground === "sea" ? d : this.stop.at - s;
    if (Math.abs(this.left) < w.near && d < w.aside && speed < w.still) {
      this.phase = "board";
      this.late = this.seconds - this.stop.due;
      // İnenler: son durakta herkes, arada bir kısmı
      this.aboard -= this.last ? this.aboard : Math.round(this.aboard * 0.3);
      this.open(this.next);
      out.push("opened");
    } else if (this.left < -w.lost) {
      this.missed++;
      this.comfort = Math.max(0, this.comfort - 8);
      if (this.last) {
        this.phase = "done";
        out.push("missed", "finished");
      } else {
        this.next++;
        out.push("missed");
      }
    }
    return out;
  }

  card(): Card {
    const good = this.missed === 0 && this.comfort >= 78 && this.late < 45;
    const fair = this.missed <= 1 && this.comfort >= 45;
    return { stars: good ? 3 : fair ? 2 : 1, carried: this.carried, comfort: Math.round(this.comfort), missed: this.missed, late: Math.round(this.late), seconds: Math.round(this.seconds) };
  }
}

/** Rayın yüksekliği: açık havada 0, tünelde aşağıda, köprüde verilen metrede; geçişler rampayla yumuşar. */
export function levels(kinds: ("open" | "under" | number)[], step: number, depth = -13): (s: number) => number {
  // Tek noktalık boşluk veri eksiğidir: komşularına uyar.
  const kept = kinds.map((k, i) => (i && i < kinds.length - 1 && kinds[i - 1] === kinds[i + 1] ? kinds[i - 1] : k));
  let z = kept.map((k) => (k === "under" ? depth : k === "open" ? 0 : k));
  const steep = 0.055 * step;
  // Eğim sınırı: iki yandan gelen en yakın basamağa rampayla ulaşılır, istasyon düzlüğü korunur.
  for (let turn = 0; turn < 40; turn++) {
    let still = true;
    const next = z.slice();
    for (let i = 1; i < z.length; i++) {
      const gap = z[i] - z[i - 1];
      if (Math.abs(gap) <= steep + 1e-6) continue;
      still = false;
      const over = (Math.abs(gap) - steep) / 2;
      next[i] -= Math.sign(gap) * over;
      next[i - 1] += Math.sign(gap) * over;
    }
    z = next;
    if (still) break;
  }
  return (s) => {
    const k = Math.min(z.length - 1.001, Math.max(0, s / step));
    const i = Math.floor(k);
    const t = k - i;
    return z[i] + ((z[i + 1] ?? z[i]) - z[i]) * (t * t * (3 - 2 * t));
  };
}
