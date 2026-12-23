/**
 * Yoldayım: konuma ve tarifeye bakıp yolculuğun neresinde olduğunu bulur. Yer altında konum gelmez;
 * o sırada tarifeyle, son ölçülen gecikme kadar kaydırarak ilerler. Yalnızca hesap yapar, ekranı bilmez.
 */
import type { Journey, LatLon, PlanOption, PlanStop, ShapePoint } from "../types.ts";
import { meters, WALK_SPEED } from "./city.ts";

export interface Fix extends LatLon {
  /** Metre; ne kadar küçükse o kadar güvenilir. */
  accuracy: number;
}
export interface RidePart {
  kind: "ride";
  line: string;
  headsign: string;
  on: number;
  off: number;
  board: PlanStop;
  alight: PlanStop;
  shape: ShapePoint[];
  from: number;
  to: number;
  /** Binilenden sonraki duraklar, inilecek dahil. */
  stops: { name: string; frac: number }[];
}
export interface WalkPart {
  kind: "walk";
  path: [lon: number, lat: number][];
  /** Yürünecek durak; son yürüyüşte null. */
  stop: PlanStop | null;
  goal: LatLon;
  distance: number;
}
export type Part = RidePart | WalkPart;

/** `soon`: sıradaki durakta in. `off`: şimdi in. `missed`: araç kaçtı. `astray`: yoldan çıkıldı. */
export type GuideEvent = "boarded" | "soon" | "off" | "walk" | "missed" | "astray" | "arrived";

export interface GuideView {
  part: number;
  /** wait: durakta araç bekleniyor. */
  now: "walk" | "wait" | "ride" | "arrived";
  /** Araçta: inene kadar geçilecek durak. Yürürken: kalan metre. */
  left: number;
  /** Bütün yolculuğun ne kadarı bitti, 0..1. */
  progress: number;
  /** Konum alınamıyor, tarifeyle tahmin ediliyor. */
  guessed: boolean;
}

export function partsOf(from: LatLon, to: LatLon, option: PlanOption, journey: Journey, stopsOf: (leg: PlanOption["legs"][number]) => { name: string; frac: number }[]): Part[] {
  const { legs, walks } = option;
  const walk = (a: LatLon, b: LatLon, i: number, stop: PlanStop | null): WalkPart => ({
    kind: "walk",
    path: walks[i].path ?? [[a.lon, a.lat], [b.lon, b.lat]],
    stop,
    goal: b,
    distance: walks[i].distance,
  });
  const out: Part[] = [walk(from, legs[0].board, 0, legs[0].board)];
  legs.forEach((leg, i) => {
    const between = stopsOf(leg).filter((s) => s.frac > leg.frac[0] + 1e-6 && s.frac < leg.frac[1] - 1e-6);
    out.push({
      kind: "ride", line: leg.line, headsign: leg.headsign, on: journey.times[i * 2], off: journey.times[i * 2 + 1],
      board: leg.board, alight: leg.alight, shape: leg.shape, from: leg.frac[0], to: leg.frac[1],
      stops: [...between, { name: leg.alight.name, frac: leg.frac[1] }],
    }); // prettier-ignore
    const next = legs[i + 1];
    out.push(next ? walk(leg.alight, next.board, i + 1, next.board) : walk(leg.alight, to, i + 1, null));
  });
  return out;
}

/** Noktanın çizgiye yaslanması: sapma ve baştan beri metre. */
function along(points: ArrayLike<number>[], p: LatLon): { off: number; gone: number; all: number; index: number; k: number } {
  let best = { off: Infinity, gone: 0, index: 1, k: 0 };
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const l = meters(a[1], a[0], b[1], b[0]);
    const [dx, dy] = [(b[0] - a[0]) * 84_000, (b[1] - a[1]) * 111_000];
    const k = Math.min(1, Math.max(0, ((p.lon - a[0]) * 84_000 * dx + (p.lat - a[1]) * 111_000 * dy) / (dx * dx + dy * dy || 1)));
    const off = meters(p.lat, p.lon, a[1] + (b[1] - a[1]) * k, a[0] + (b[0] - a[0]) * k);
    if (off < best.off) best = { off, gone: sum + l * k, index: i, k };
    sum += l;
  }
  return { ...best, all: sum };
}

/** Bir binişin kendi çizgisi ve üstünde süre oranı ile metre arasındaki geçiş. */
class Track {
  readonly points: ShapePoint[];
  private gone: number[] = [0];
  constructor(ride: RidePart) {
    const at = (f: number): ShapePoint => {
      const i = Math.max(1, ride.shape.findIndex((p) => p[2] >= f));
      const [a, b] = [ride.shape[i - 1], ride.shape[i] ?? ride.shape[ride.shape.length - 1]];
      const k = b[2] > a[2] ? Math.min(1, Math.max(0, (f - a[2]) / (b[2] - a[2]))) : 0;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, f];
    };
    this.points = [at(ride.from), ...ride.shape.filter((p) => p[2] > ride.from && p[2] < ride.to), at(ride.to)];
    for (let i = 1; i < this.points.length; i++) this.gone.push(this.gone[i - 1] + meters(this.points[i - 1][1], this.points[i - 1][0], this.points[i][1], this.points[i][0]));
  }
  get long() {
    return this.gone[this.gone.length - 1];
  }
  locate(p: LatLon): { off: number; gone: number } {
    return along(this.points, p);
  }
  /** Süre oranındaki nokta. */
  at(f: number): LatLon {
    const i = Math.max(1, this.points.findIndex((p) => p[2] >= f));
    const [a, b] = [this.points[i - 1], this.points[i]];
    const k = b[2] > a[2] ? Math.min(1, Math.max(0, (f - a[2]) / (b[2] - a[2]))) : 0;
    return { lon: a[0] + (b[0] - a[0]) * k, lat: a[1] + (b[1] - a[1]) * k };
  }
  metresAt(f: number): number {
    const i = Math.max(1, this.points.findIndex((p) => p[2] >= f));
    if (i >= this.points.length) return this.long;
    const [a, b] = [this.points[i - 1], this.points[i]];
    return this.gone[i - 1] + (b[2] > a[2] ? ((f - a[2]) / (b[2] - a[2])) * (this.gone[i] - this.gone[i - 1]) : 0);
  }
  /** Metreden süre oranına. */
  fracAt(m: number): number {
    const i = Math.max(1, this.gone.findIndex((g) => g >= m));
    if (i >= this.gone.length) return this.points[this.points.length - 1][2];
    const [a, b] = [this.points[i - 1], this.points[i]];
    const l = this.gone[i] - this.gone[i - 1];
    return a[2] + (l ? (m - this.gone[i - 1]) / l : 0) * (b[2] - a[2]);
  }
}

/** Durağın dibi. */
const HERE = 75;
/** Bu kadar yol alan araçtadır. */
const MOVING = 140;
/** Konum bu kadar gelmezse kesilmiş sayılır, saniye. */
const LOST = 40;

export class Guide {
  readonly parts: Part[];
  private tracks: (Track | null)[];
  private at = 0;
  /** Binişte alınan metre; geri gitmez. */
  private gone = 0;
  private delay = 0;
  private fixAt: number;
  private fix: Fix | null = null;
  private nearest = Infinity;
  private reached = 0;
  private strayed = 0;
  private told = new Set<string>();
  private done = false;
  private time: number;

  constructor(parts: Part[], now: number) {
    this.parts = parts;
    this.tracks = parts.map((p) => (p.kind === "ride" ? new Track(p) : null));
    this.time = this.fixAt = now;
  }

  private tell(event: GuideEvent): GuideEvent[] {
    const key = `${this.at}${event}`;
    if (this.told.has(key)) return [];
    this.told.add(key);
    return [event];
  }
  private enter(at: number) {
    this.at = at;
    this.gone = this.reached = this.strayed = 0;
    this.nearest = Infinity;
  }
  private get lost() {
    return this.time - this.fixAt > LOST;
  }

  /** Zaman geçti; yeni konum varsa onunla. */
  tick(now: number, fix: Fix | null): GuideEvent[] {
    this.time = now;
    if (this.done) return [];
    // Çok kaba konum (baz istasyonu) durak ayırt etmez.
    if (fix && fix.accuracy <= 250) {
      this.fix = fix;
      this.fixAt = now;
    } else fix = null;
    const part = this.parts[this.at];
    return part.kind === "walk" ? this.onFoot(part, now, fix) : this.riding(part, now, fix);
  }

  private onFoot(part: WalkPart, now: number, fix: Fix | null): GuideEvent[] {
    const next = this.parts[this.at + 1] as RidePart | undefined;
    if (fix) this.nearest = meters(fix.lat, fix.lon, part.goal.lat, part.goal.lon);
    const slop = Math.max(HERE, Math.min(140, fix?.accuracy ?? 0));
    if (!next) {
      if (this.nearest < 40 || (this.nearest < slop && this.lost)) {
        this.done = true;
        return this.tell("arrived");
      }
      return [];
    }
    if (fix) {
      const { off, gone } = this.tracks[this.at + 1]!.locate(fix);
      // Hattın çizgisi üstünde duraktan uzaklaşan, araca binmiştir. Yürürken aynı caddeden gelen ise durağa yaklaşıyordur.
      if (now > next.on - 240 && off < Math.max(55, Math.min(120, fix.accuracy)) && this.told.has(`${this.at}near`)) {
        // Metroda durağın kaydı ile rayın başı arasında birkaç yüz metre olabilir; duraktan iyice uzaklaşmak da yeter.
        if ((gone > MOVING && this.nearest > MOVING * 0.8) || (gone > 30 && this.nearest > 220)) return this.board(now, gone);
      }
      if (this.nearest < slop) this.told.add(`${this.at}near`);
    }
    // Metroya inince konum kesilir: duraktaydıysa ve saati geldiyse binmiş say.
    if (this.lost && this.nearest < 320 && now >= next.on + 15) return this.board(now, 0);
    if (this.lost && this.nearest < 320) return [];
    // Bir kez durağa varmış olan, kaldırımda birkaç adım gezinse de bekliyordur.
    const waiting = this.nearest < slop || (this.told.has(`${this.at}near`) && this.nearest < 170);
    if (now > next.on + (waiting ? 330 : 40)) return this.tell("missed");
    return [];
  }

  private board(now: number, gone: number): GuideEvent[] {
    this.enter(this.at + 1);
    this.gone = gone;
    const ride = this.parts[this.at] as RidePart;
    this.delay = Math.max(0, now - this.dueAt(ride, gone));
    return [...this.tell("boarded"), ...this.riding(ride, now, null)];
  }

  /** Tarifeye göre bu metrede olunacak saat. */
  private dueAt(ride: RidePart, gone: number): number {
    const f = this.tracks[this.at]!.fracAt(gone);
    return ride.on + ((f - ride.from) / (ride.to - ride.from || 1)) * (ride.off - ride.on);
  }

  private riding(ride: RidePart, now: number, fix: Fix | null): GuideEvent[] {
    const track = this.tracks[this.at]!;
    if (fix) {
      const { off, gone } = track.locate(fix);
      if (off < Math.max(90, fix.accuracy)) {
        this.strayed = 0;
        this.gone = Math.max(this.gone, gone);
        this.delay = now - this.dueAt(ride, this.gone);
      } else if (off > 380) {
        this.strayed ||= now;
        if (now - this.strayed > 90) return this.tell("astray");
      }
    } else if (this.lost || !this.fix) {
      const k = (now - ride.on - this.delay) / (ride.off - ride.on || 1);
      this.gone = Math.max(this.gone, track.metresAt(ride.from + Math.min(1, Math.max(0, k)) * (ride.to - ride.from)));
    }
    const out: GuideEvent[] = [];
    if (this.stopsLeft(ride) <= 1) out.push(...this.tell("soon"));
    const rest = track.long - this.gone;
    if (rest < HERE) {
      out.push(...this.tell("off"));
      this.reached ||= now;
    }
    if (!this.reached) return out;
    const away = fix ? meters(fix.lat, fix.lon, ride.alight.lat, ride.alight.lon) : 0;
    // İndi: duraktan yürüyerek uzaklaştı ya da araç gidecek kadar zaman geçti.
    if (now - this.reached > 30 || (away > 50 && track.locate(fix!).off > 30)) {
      this.enter(this.at + 1);
      const walk = this.parts[this.at] as WalkPart;
      this.nearest = this.fix && !this.lost ? meters(this.fix.lat, this.fix.lon, walk.goal.lat, walk.goal.lon) : walk.distance;
      out.push(...this.tell("walk"));
    }
    return out;
  }

  private stopsLeft(ride: RidePart): number {
    const track = this.tracks[this.at]!;
    return ride.stops.filter((s) => track.metresAt(s.frac) > this.gone + 25).length;
  }

  /** Haritada gösterilecek yer: araçta hattın üstü, yürürken konum. Hiç bilinmiyorsa null. */
  where(): LatLon | null {
    const track = this.tracks[this.at];
    if (!track) return this.fix;
    return track.at(track.fracAt(this.gone));
  }

  /** Sıradaki durak; yürürken gidilen yer. Harita ikisini birden gösterir. */
  ahead(): LatLon | null {
    if (this.done) return null;
    const part = this.parts[this.at];
    const track = this.tracks[this.at];
    if (!track || part.kind !== "ride") return (part as WalkPart).goal;
    const now = track.fracAt(this.gone + 60);
    return track.at((part.stops.find((s) => s.frac > now) ?? part.stops[part.stops.length - 1]).frac);
  }

  /** Gidilen yön, kuzeyden saat yönünde derece. */
  heading(): number | null {
    const here = this.where();
    if (!here) return null;
    const track = this.tracks[this.at];
    let goal: LatLon;
    if (track) {
      const f = track.fracAt(Math.min(track.long, this.gone + 120));
      const p = track.points.find((x) => x[2] >= f) ?? track.points[track.points.length - 1];
      goal = { lon: p[0], lat: p[1] };
    } else {
      const { path, goal: end } = this.parts[this.at] as WalkPart;
      const at = along(path, here);
      const p = at.off < 80 ? path[Math.min(path.length - 1, at.index + 1)] : null;
      goal = p ? { lon: p[0], lat: p[1] } : end;
    }
    const [dx, dy] = [(goal.lon - here.lon) * 84_000, (goal.lat - here.lat) * 111_000];
    return Math.hypot(dx, dy) < 4 ? null : ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  }

  view(): GuideView {
    const part = this.parts[this.at];
    const guessed = this.lost;
    // Her parça tarifedeki süresi kadar yer tutar.
    const share = this.parts.map((p) => (p.kind === "ride" ? p.off - p.on : p.distance / WALK_SPEED) + 1);
    const all = share.reduce((a, b) => a + b, 0);
    const before = share.slice(0, this.at).reduce((a, b) => a + b, 0);
    if (this.done) return { part: this.at, now: "arrived", left: 0, progress: 1, guessed: false };
    if (part.kind === "ride") {
      const k = this.gone / (this.tracks[this.at]!.long || 1);
      return { part: this.at, now: "ride", left: this.stopsLeft(part), progress: (before + share[this.at] * k) / all, guessed };
    }
    const line = this.fix ? along(part.path, this.fix) : null;
    const left = !this.fix || !line ? part.distance : line.off < 120 ? line.all - line.gone + line.off : this.nearest * 1.25;
    const near = part.stop !== null && this.nearest < HERE;
    return { part: this.at, now: near ? "wait" : "walk", left: Math.round(left), progress: (before + share[this.at] * (1 - Math.min(1, left / (part.distance || 1)))) / all, guessed };
  }
}
