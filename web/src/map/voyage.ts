/**
 * Yolculuk yönetmeni: "Araca bin" ve "Yolculuğu izle" aynı sahnedir. Kediyi yürütür, aracı duraklarda
 * yavaşlatır, kamera açılarını değiştirir ve yandan geçilen yerleri haber verir.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import { SIGHTS, spotOf } from "../alive/sights";
import { deckHeight, toWorld } from "../alive/space";
import type { Stage } from "../alive/stage";
import { clock, DAY_SECONDS } from "../clock";
import type { Group, LatLon } from "../types";
import { headingAt, locate, type Network, type OnPath, spot, stepBack } from "./network";

interface Span {
  /** Günün saniyesi; gece yarısını aşınca 86400'ü geçer. */
  t0: number;
  t1: number;
}
export type Leg = Span &
  (
    | { kind: "walk"; from: LatLon; to: LatLon; /** Sokaktan giden yolun köşeleri; yoksa düz yürünür. */ path?: [lon: number, lat: number][] }
    | { kind: "wait"; at: LatLon }
    | {
        kind: "ride";
        pattern: number;
        line: string;
        group: Group;
        color: string;
        f0: number;
        f1: number;
        /** Biliniyorsa geçilen durakların adı ve yoldaki yeri. */
        stops: { name: string; frac: number }[];
        /** O günün sefer tablosundaki araç; bilinmiyorsa -1. */
        trip: number;
      }
  );

export interface VoyageStep {
  leg: number;
  /** O parçanın ne kadarı bitti, 0..1. */
  part: number;
  /** Bütün yolculuğun ne kadarı bitti, 0..1. */
  progress: number;
  clock: number;
  /** Araçtayken sıradaki durak. */
  next: string;
  index: number;
  eta: number;
  /** Durakta bekliyor. */
  stopped: boolean;
  /** Yanından geçilen yer. */
  passing: { id: string; side: "left" | "right" } | null;
  camera: Shot | "auto" | "free";
}

export type Shot = "behind" | "front" | "beside" | "above";

/** Bakış: yola göre dönüş, eğim ve yakınlık farkı. */
const LOOKS: Record<Shot | "left" | "wide" | "depart" | "arrive", { orbit: number; pitch: number; zoom: number }> = {
  behind: { orbit: -15, pitch: 75, zoom: 0 },
  beside: { orbit: -68, pitch: 73, zoom: 0.25 },
  left: { orbit: 56, pitch: 72, zoom: 0.15 },
  above: { orbit: -22, pitch: 48, zoom: -1 },
  front: { orbit: 156, pitch: 70, zoom: 0.3 },
  wide: { orbit: -52, pitch: 77.5, zoom: -1.3 },
  // Kalkış: araç kameraya doğru gelir, arkasında ardında bıraktığı semt. Varış: kedi, ışığı ve bütün şehir.
  depart: { orbit: 124, pitch: 77, zoom: -0.1 },
  arrive: { orbit: 148, pitch: 77.5, zoom: -0.75 },
};
/** Kendi haline bırakılınca açılar bu sırayla, her biri dokuz saniye. */
const REEL = ["behind", "beside", "above", "left", "behind", "front"] as const;
const REEL_SECONDS = 9;
const SHOTS: Shot[] = ["behind", "front", "beside", "above"];
/** Bir yer kaç metreden görülür ve kaç saniye gösterilir. */
const SEEN = 620;
const SHOW = 4.6;

const smooth = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const metres = (a: LatLon, b: LatLon) => Math.hypot((a.lat - b.lat) * 111050, (a.lon - b.lon) * 84010);

export interface VoyageHost {
  map: MapLibreMap;
  container: HTMLElement;
  net: Network;
  stage: Stage;
  calm: boolean;
  /** Verilirse bütün yolculuk bu kadar saniyeye sığar; paylaşılan video için. */
  within?: number;
}

export class Voyage {
  private at = 0;
  private bearing: number;
  private orbit = 150;
  private pitch: number;
  private zoom: number;
  private manual: { orbit: number; pitch: number; zoom: number } | null = null;
  /** Parmak kalkınca süren dönüş, derece/s. */
  private spin = 0;
  private shot: Shot | "auto" = "auto";
  private begun = performance.now();
  private last = performance.now();
  private reported = "";
  private passed = new Set<string>();
  private passing: { id: string; side: "left" | "right"; until: number } | null = null;
  private quietUntil = performance.now() + 4000;
  private off = () => {};
  /** Yolculuk bitince saat başladığı ana döner; panelde baktığın liste değişmesin. */
  private restore = clock.remember();
  private paused = false;
  /** Araçta kullanıcının seçtiği hız. */
  private rate = 4;

  constructor(
    private host: VoyageHost,
    readonly legs: Leg[],
    /** Hız, parçaların uzunluğuna göre kendiliğinden ayarlanır. */
    private directed: boolean,
    private report: (step: VoyageStep) => void,
    private done: (finished: boolean) => void,
  ) {
    const { map, stage } = host;
    this.bearing = map.getBearing();
    this.pitch = map.getPitch();
    this.zoom = map.getZoom();
    this.grab();
    const ride = legs.find((l) => l.kind === "ride");
    stage.traveller.begin(ride?.kind === "ride" ? ride.color : "#d3202e");
    if (directed) clock.seek(((legs[0].t0 % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS);
    this.pace();
  }

  // --- Kullanıcı ---------------------------------------------------------------------

  /** Sürükleyince bakış döner, tekerlek veya iki parmakla yaklaşılır. */
  private grab() {
    const { map } = this.host;
    const canvas = map.getCanvasContainer();
    const handlers = [map.dragPan, map.scrollZoom, map.doubleClickZoom, map.touchZoomRotate, map.keyboard, map.dragRotate];
    handlers.forEach((h) => h.disable());
    // Haritanın kendi hareketleri kapanınca tarayıcı parmağı sayfa kaydırması sanıp ilk kımıltıda kesiyordu.
    canvas.style.touchAction = "none";
    const fingers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const own = () => (this.manual ??= { orbit: this.orbit, pitch: this.pitch, zoom: 0 });
    // Telefonda yarım ekranlık kaydırma tam arkaya baktırır; farede ince ayar kalır.
    const degrees = (e: PointerEvent) => (e.pointerType === "touch" ? Math.max(0.35, 360 / Math.min(innerWidth, innerHeight)) : 0.35);
    let [pace, moved] = [0, 0];
    let tap = { at: 0, x: 0, y: 0 };
    const down = (e: PointerEvent) => {
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.spin = pace = 0;
      if (fingers.size > 1) return;
      // Çift dokunuş arkaya döndürür, bir daha çift dokunuş geri.
      if (e.timeStamp - tap.at < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 40) {
        own().orbit += 180;
        tap.at = 0;
      } else tap = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      const before = fingers.get(e.pointerId);
      if (!before) return;
      const wide = spread();
      const [dx, dy] = [e.clientX - before.x, e.clientY - before.y];
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size > 1) {
        const now = spread();
        if (wide && now) own().zoom += Math.log2(now / wide);
      } else if (this.manual || Math.hypot(dx, dy) > 1) {
        const m = own();
        const turn = dx * degrees(e);
        m.orbit += turn;
        pace += (turn / Math.max(0.004, (e.timeStamp - moved) / 1000) - pace) * 0.35;
        moved = e.timeStamp;
        m.pitch = Math.min(77, Math.max(18, m.pitch - dy * 0.2));
      }
      if (this.manual) this.manual.zoom = Math.min(1.4, Math.max(-3, this.manual.zoom));
    };
    const up = (e: PointerEvent) => {
      if (!fingers.delete(e.pointerId) || fingers.size) return;
      // Fırlatınca dönüş biraz daha sürer; parmak durup kalktıysa olduğu yerde kalır.
      if (e.timeStamp - moved < 70) this.spin = Math.max(-420, Math.min(420, pace));
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = own();
      m.zoom = Math.min(1.4, Math.max(-3, m.zoom - e.deltaY * 0.0022));
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("wheel", wheel, { passive: false });
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    this.off = () => {
      canvas.style.touchAction = "";
      handlers.forEach((h) => h.enable());
      map.touchZoomRotate.disableRotation();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("wheel", wheel);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
    };
  }

  /** Kamera düğmesi: kendiliğinden → arkadan → yandan → yukarıdan → kendiliğinden. */
  turnCamera() {
    if (this.manual) {
      this.manual = null;
      this.shot = "auto";
    } else {
      const i = this.shot === "auto" ? 0 : SHOTS.indexOf(this.shot) + 1;
      this.shot = SHOTS[i] ?? "auto";
    }
    this.reported = "";
  }

  setPaused(on: boolean) {
    this.paused = on;
    this.pace();
  }
  setRate(rate: number) {
    this.rate = rate;
    this.pace();
  }

  /** Yolculuk çubuğunda bir parçaya dokununca oraya atlar. */
  jump(leg: number) {
    const to = this.legs[leg];
    if (!to || !this.directed) return;
    this.at = leg;
    clock.seek(((to.t0 % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS);
    this.reported = "";
    this.pace();
  }

  // --- Zaman -------------------------------------------------------------------------

  /** Parçanın ekranda kaç saniye süreceği: uzun yol uzun, bekleme kısacık. */
  private seconds(leg: Leg): number {
    const { within } = this.host;
    if (!within) return this.natural(leg);
    this.squeeze ??= within / this.legs.reduce((sum, l) => sum + this.natural(l), 0);
    return this.natural(leg) * this.squeeze;
  }
  private squeeze: number | null = null;
  private natural(leg: Leg): number {
    const minutes = (leg.t1 - leg.t0) / 60;
    if (leg.kind === "wait") return Math.min(2.2, 0.9 + minutes * 0.12);
    // İlk yürüyüşün başı kameranın inişiyle geçer; kediyi görmeye de zaman kalsın.
    if (leg.kind === "walk") return Math.min(8, Math.max(2.8, 2 + minutes * 0.5)) + (leg === this.legs[0] ? 1.6 : 0);
    return Math.min(16, Math.max(5.6, 4.2 + this.km(leg)));
  }
  private lengths = new Map<Leg, number>();
  private km(leg: Leg & { kind: "ride" }): number {
    let km = this.lengths.get(leg);
    if (km === undefined) {
      const { net } = this.host;
      let [last, sum] = [{ lon: 0, lat: 0 }, 0];
      for (let i = 0; i <= 60; i++) {
        locate(net, leg.pattern, leg.f0 + ((leg.f1 - leg.f0) * i) / 60);
        if (i) sum += metres(last, spot);
        last = { lon: spot.lon, lat: spot.lat };
      }
      this.lengths.set(leg, (km = sum / 1000));
    }
    return km;
  }

  private pace() {
    const leg = this.legs[this.at];
    if (this.paused) clock.setRate(0);
    else if (this.directed) clock.setRate(Math.max(1, (leg.t1 - leg.t0) / this.seconds(leg)));
    else clock.setRate(this.rate);
  }

  /** Durağa yaklaşırken yavaşlar, durakta kısa bekler, sonra hızlanır. Durak saatleri değişmez. */
  private ease(leg: Leg & { kind: "ride" }, f: number): { f: number; stopped: boolean } {
    const { stops } = leg;
    if (stops.length < 2) {
      const k = (f - leg.f0) / (leg.f1 - leg.f0 || 1);
      // Duraklar bilinmiyorsa yalnızca kalkış ve varış yumuşar.
      const eased = k < 0.12 ? (k * k) / 0.24 : k > 0.88 ? 1 - ((1 - k) * (1 - k)) / 0.24 : k;
      const flat = k < 0.12 || k > 0.88 ? eased : 0.06 + ((k - 0.12) / 0.76) * 0.88;
      return { f: leg.f0 + flat * (leg.f1 - leg.f0), stopped: false };
    }
    const i = Math.max(1, stops.findIndex((s) => s.frac > f));
    const [a, b] = [stops[i - 1].frac, stops[i]?.frac ?? 1];
    const u = b > a ? (f - a) / (b - a) : 1;
    const k = Math.min(1, Math.max(0, (u - 0.07) / 0.86));
    return { f: a + smooth(k) * (b - a), stopped: k <= 0 || k >= 1 };
  }

  private courses = new Map<Leg, { points: [number, number][]; gone: number[] }>();
  /** Yürüyüşün `k` oranındaki yeri ve biraz ilerisine bakan yönü. */
  private onFoot(leg: Leg & { kind: "walk" }, k: number): LatLon & { angle: number } {
    let course = this.courses.get(leg);
    if (!course) {
      const points = leg.path ?? [[leg.from.lon, leg.from.lat], [leg.to.lon, leg.to.lat]];
      const gone = [0];
      for (let i = 1; i < points.length; i++) gone.push(gone[i - 1] + Math.hypot((points[i][0] - points[i - 1][0]) * 84010, (points[i][1] - points[i - 1][1]) * 111050));
      this.courses.set(leg, (course = { points, gone }));
    }
    const { points, gone } = course;
    const all = gone[gone.length - 1];
    const at = (d: number): [number, number] => {
      const i = Math.max(1, gone.findIndex((g) => g >= Math.min(d, all)));
      const [a, b] = [points[i - 1], points[i] ?? points[points.length - 1]];
      const r = gone[i] > gone[i - 1] ? (Math.min(d, all) - gone[i - 1]) / (gone[i] - gone[i - 1]) : 1;
      return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r];
    };
    // Son metrelerde ileri bakacak yol kalmaz; geriden alınan yön sürer.
    const here = all * k;
    const [[lon, lat], [x0, y0], [x1, y1]] = [at(here), at(Math.min(here, all - 9)), at(Math.min(here, all - 9) + 9)];
    return { lon, lat, angle: Math.atan2((y1 - y0) * 111050, (x1 - x0) * 84010) };
  }
  private far(leg: Leg & { kind: "walk" }): number {
    this.onFoot(leg, 0);
    const { gone } = this.courses.get(leg)!;
    return gone[gone.length - 1];
  }

  // --- Kare --------------------------------------------------------------------------

  /** Her karede bir kez; yolculuk bitince false. */
  step(): boolean {
    const { map, net, stage, container, calm } = this.host;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const [first, end] = [this.legs[0], this.legs[this.legs.length - 1]];
    let since = (((clock.now() - first.t0) % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS;
    if (since > DAY_SECONDS - 300) since = 0; // saat başlangıcın az gerisinde
    const t = first.t0 + since;
    if (t >= end.t1) {
      this.finish(true);
      return false;
    }
    let at = this.legs.findIndex((l) => t < l.t1);
    if (at < 0) at = this.legs.length - 1;
    if (at !== this.at) {
      this.at = at;
      this.pace();
    }
    const leg = this.legs[at];
    const part = Math.min(1, Math.max(0, (t - leg.t0) / (leg.t1 - leg.t0 || 1)));

    let here: LatLon;
    let want: number; // derece, kuzeyden saat yönünde
    let speed = 0; // ekranda saniyede kaç metre
    let [next, index, eta, stopped] = ["", 0, 0, false];
    if (leg.kind === "ride") {
      const linear = leg.f0 + (leg.f1 - leg.f0) * part;
      const eased = this.ease(leg, linear);
      stopped = eased.stopped;
      locate(net, leg.pattern, eased.f);
      const path: OnPath = { lon: spot.lon, lat: spot.lat, segment: spot.segment };
      here = path;
      const back = stepBack(net, leg.pattern, path, 45);
      locate(net, leg.pattern, Math.min(1, eased.f + 0.004));
      const [dx, dy] = [(spot.lon - back.lon) * 0.7547, spot.lat - back.lat];
      want = Math.hypot(dx, dy) > 1e-5 ? (Math.atan2(dx, dy) * 180) / Math.PI : 90 - headingAt(net, leg.pattern, path.segment);
      speed = (this.km(leg) * 1000) / this.seconds(leg);
      stage.setHero({ pattern: leg.pattern, group: leg.group, trip: leg.trip, at: path, passed: linear });
      stage.traveller.walk = null;
      if (leg.stops.length) {
        index = Math.max(1, leg.stops.findIndex((s) => s.frac > linear));
        next = leg.stops[index]?.name ?? leg.stops[leg.stops.length - 1].name;
        eta = Math.max(0, ((leg.stops[index]?.frac ?? 1) - linear) * ((leg.t1 - leg.t0) / (leg.f1 - leg.f0 || 1)));
      } else eta = Math.max(0, leg.t1 - t);
    } else {
      stage.setHero(null);
      const far = leg.kind === "walk" ? this.far(leg) : 0;
      const moving = far > 4;
      const foot = leg.kind === "walk" && moving ? this.onFoot(leg, part) : null;
      here = foot ?? (leg.kind === "walk" ? leg.from : leg.at);
      const angle = foot ? foot.angle : ((90 - this.bearing) * Math.PI) / 180;
      want = foot ? 90 - (angle * 180) / Math.PI : this.bearing;
      speed = far / this.seconds(leg);
      stage.traveller.walk = { lon: here.lon, lat: here.lat, angle, moving };
      stage.traveller.route = foot && leg.kind === "walk" ? this.courses.get(leg)!.points : null;
      eta = Math.max(0, leg.t1 - t);
    }

    // Kedinin halkası ve hedefin ışığı o anki, yürürken binilecek hattın renginde.
    const line = this.legs.slice(at).find((l) => l.kind === "ride") ?? leg;
    if (line.kind === "ride") stage.traveller.tone.set(line.color);
    stage.traveller.goal = this.goal(leg, index);

    this.look(here, want, now);
    this.aim(leg, here, want, speed, part, now, dt);
    // İlk saniyelerde kamera haritadan süzülerek, sarmal çizip kedinin arkasına iner.
    const lead = calm ? 1 : Math.min(1, (now - this.begun) / 2600);
    const pull = lead < 1 ? smooth(lead) ** 2 : 1;
    const center = map.getCenter();
    const tall = container.clientHeight;
    map.jumpTo({
      center: [center.lng + (here.lon - center.lng) * pull, center.lat + (here.lat - center.lat) * pull],
      zoom: this.zoom,
      bearing: this.bearing + this.orbit,
      pitch: this.pitch,
      padding: { left: 0, right: 0, top: tall * 0.18, bottom: 0 },
    });

    if (now > this.scouted + 500) {
      this.scouted = now;
      stage.expect(this.placeAt(t + clock.rate * 4));
    }

    const step: VoyageStep = {
      leg: at,
      part,
      progress: (t - first.t0) / (end.t1 - first.t0 || 1),
      clock: clock.now(),
      next,
      index,
      eta,
      stopped,
      passing: this.passing && { id: this.passing.id, side: this.passing.side },
      camera: this.manual ? "free" : this.shot,
    };
    const key = [at, index, Math.round(eta / 5), Math.round(step.progress * 400), stopped, step.passing?.id, step.camera].join();
    if (key !== this.reported) {
      this.reported = key;
      this.report(step);
    }
    return true;
  }

  private scouted = 0;
  /** Verilen saatte nerede olunacağı. */
  private placeAt(t: number): LatLon {
    const leg = this.legs.find((l) => t < l.t1) ?? this.legs[this.legs.length - 1];
    if (leg.kind === "wait") return leg.at;
    const k = Math.min(1, Math.max(0, (t - leg.t0) / (leg.t1 - leg.t0 || 1)));
    if (leg.kind === "walk") return this.onFoot(leg, k);
    locate(this.host.net, leg.pattern, leg.f0 + (leg.f1 - leg.f0) * k);
    return { lon: spot.lon, lat: spot.lat };
  }

  /** Bu parçanın bittiği yer: yürürken durak, araçta inilecek (serbest binişte sıradaki) durak. */
  private goal(leg: Leg, index: number): LatLon | null {
    if (leg.kind === "wait") return null;
    if (leg.kind === "walk") return metres(leg.from, leg.to) > 60 ? leg.to : null;
    const f = leg.stops.length ? (leg.stops[index]?.frac ?? 1) : leg.f1;
    const key = `${leg.pattern}/${f}`;
    if (this.target?.key !== key) {
      locate(this.host.net, leg.pattern, f);
      this.target = { key, at: { lon: spot.lon, lat: spot.lat } };
    }
    return this.target.at;
  }
  private target: { key: string; at: LatLon } | null = null;

  /** Yandan geçilen yerler: her biri bir kez, birkaç saniye. */
  private look(here: LatLon, heading: number, now: number) {
    if (this.passing && now > this.passing.until) {
      this.passing = null;
      this.quietUntil = now + 1200;
    }
    if (this.passing || now < this.quietUntil) return;
    let [best, id] = [SEEN * (this.directed ? 1.5 : 1), ""];
    for (const s of SIGHTS) {
      if (this.passed.has(s.id)) continue;
      const d = metres(here, spotOf(s.id));
      if (d < best) [best, id] = [d, s.id];
    }
    if (!id) return;
    this.passed.add(id);
    const at = spotOf(id);
    const toward = (Math.atan2((at.lon - here.lon) * 84010, (at.lat - here.lat) * 111050) * 180) / Math.PI;
    const off = ((toward - heading + 540) % 360) - 180;
    this.passing = { id, side: off < 0 ? "left" : "right", until: now + SHOW * 1000 };
    this.host.stage.hop(id);
  }
  get seen(): string[] {
    return [...this.passed];
  }

  private aim(leg: Leg, here: LatLon, want: number, speed: number, part: number, now: number, dt: number) {
    const { calm } = this.host;
    const turn = ((want - this.bearing + 540) % 360) - 180;
    this.bearing += turn * (calm ? 1 : 1 - Math.exp(-dt * 2.7));

    // Yakınlık: hızlı giderken geri çekilir ki şehir göz kamaştırmadan aksın.
    const narrow = this.host.container.clientWidth < 700 ? 0.35 : 0;
    const close = leg.kind === "ride" ? (leg.group === "ferry" ? 17.1 : leg.group === "rail" ? 17.6 : 18) : 18.6;
    const flow = this.directed && speed > 0 ? Math.log2(59070 / (speed / (leg.kind === "walk" ? 640 : 400))) : 99;
    const base = Math.min(close, Math.max(14.9, flow)) - narrow;

    const onBridge = leg.kind === "ride" && deckHeight(...toWorld(here.lon, here.lat)) > 20;
    let look: keyof typeof LOOKS;
    if (this.shot !== "auto") look = this.shot;
    else if (onBridge) look = "wide";
    else if (leg.kind === "wait") look = "front";
    else if (leg.kind === "walk") look = leg === this.legs[this.legs.length - 1] && part > 0.45 ? "arrive" : "behind";
    else if (this.directed) look = part < 0.2 ? "depart" : part < 0.46 ? "left" : part < 0.8 ? "behind" : "above";
    else look = REEL[Math.floor((now - this.begun) / 1000 / REEL_SECONDS) % REEL.length];
    const goal = { ...LOOKS[look] };
    // Yanından geçilen yer kadraja girsin diye kamera ona doğru döner.
    if (this.passing && this.shot === "auto") {
      const at = spotOf(this.passing.id);
      const toward = (Math.atan2((at.lon - here.lon) * 84010, (at.lat - here.lat) * 111050) * 180) / Math.PI;
      goal.orbit = Math.max(-95, Math.min(95, ((toward - this.bearing + 540) % 360) - 180)) * 0.8;
      goal.pitch = 74;
      goal.zoom = -0.35;
    }
    if (this.manual) {
      this.manual.orbit += this.spin * dt;
      this.spin *= Math.exp(-dt * 3.4);
      Object.assign(goal, this.manual);
    }
    const quick = this.manual ? 9 : now - this.begun < 3000 ? 1.5 : 0.95;
    const k = calm ? 1 : 1 - Math.exp(-dt * quick);
    const swing = this.manual ? goal.orbit - this.orbit : ((goal.orbit - this.orbit + 540) % 360) - 180;
    this.orbit += swing * k;
    this.pitch += (goal.pitch - this.pitch) * k;
    this.zoom += (Math.min(19, base + goal.zoom) - this.zoom) * (calm ? 1 : 1 - Math.exp(-dt * (this.manual ? 9 : 1.5)));
  }

  private over = false;
  finish(finished: boolean) {
    if (this.over) return;
    this.over = true;
    this.off();
    this.host.stage.setHero(null);
    const { traveller } = this.host.stage;
    // Vardıysa kedi orada oturur; kart kapanınca `MapController.settle` kaldırır.
    if (finished && traveller.walk) {
      traveller.walk = { ...traveller.walk, moving: false };
      traveller.goal = null;
    } else traveller.end();
    this.host.stage.expect(null);
    this.restore();
    this.done(finished);
  }
}
