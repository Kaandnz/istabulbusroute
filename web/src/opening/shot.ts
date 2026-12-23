/**
 * Açılış çekimi: suya yakın, bir vapurun ardından başlar; Kız Kulesi'nin üstüne yükselip Tarihî Yarımada'da durur.
 * Bu sırada saat, son gün batımından ya da gün doğumundan şu ana akar.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import { toLngLat, toWorld } from "../alive/space";
import type { Stage } from "../alive/stage";
import { clock } from "../clock";
import { facing, flow, type OpeningPlan, START_PITCH, WIDE } from "./plan";
import { showClock } from "./index";

type Vec = [number, number, number];
const world = (lon: number, lat: number, up: number): Vec => [...toWorld(lon, lat), up];
const rad = Math.PI / 180;

const TOWER = toWorld(29.0041, 41.0211);
/** Yaz akşamı güneş Galata'nın ardına iner; oradan bakınca Kız Kulesi arkada kalır, vapur açıktan başlar. */
const OPEN = toWorld(29.0002, 41.0229);
const upright = innerWidth < innerHeight;

/** Vapurun çıkışı ve rotası (derece): güneşe doğru, Kız Kulesi'nin yanından. */
function boatFor(bearing: number): { at: [number, number]; heading: number } {
  const [s, c] = [Math.sin(bearing * rad), Math.cos(bearing * rad)];
  if (bearing > 264) return { at: OPEN, heading: bearing };
  // Kule 180 metre ileride, solda.
  const [back, side] = [180, upright ? 62 : 84];
  return { at: [TOWER[0] - s * back + c * side, TOWER[1] - c * back - s * side], heading: bearing };
}

/** Son bakış: Üsküdar'ın üstünden yarımadaya. */
const LAST = { eye: world(29.0175, 41.0279, 550), pitch: 77, bearing: 238 };
/** Bakılan kıyı; binalar buraya kurulur. */
export const FACING: [number, number] = toWorld(28.9795, 41.0117);

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
/** Kamera için: sonda uzun uzun sürünmez. */
const soft = (x: number) => x * x * (3 - 2 * x);
/** `a`dan `b`ye en kısa dönüş, derece. */
const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Haritanın olağan görüş açısı; açılışın başında geniş, sonunda bu. */
const LENS = 36.87;

/** Gözün yeri ve bakış yönünden haritanın kamerası. */
function camera(eye: Vec, pitch: number, bearing: number, tall: number, lens = LENS) {
  const away = eye[2] / Math.cos(pitch * rad);
  const flat = away * Math.sin(pitch * rad);
  const [lon, lat] = toLngLat(eye[0] + Math.sin(bearing * rad) * flat, eye[1] + Math.cos(bearing * rad) * flat);
  return { center: [lon, lat] as [number, number], zoom: Math.log2((59070 * tall * 0.5) / Math.tan((lens * rad) / 2) / away), pitch, bearing };
}

/** Durulan kare; ana ekrana her dönüşte de burası görünür. */
export const goldenView = (tall: number) => camera(LAST.eye, LAST.pitch, LAST.bearing, tall);

export interface ShotHost {
  map: MapLibreMap;
  stage: Stage;
  tall: () => number;
  padding: () => { left: number; right: number; top: number; bottom: number };
  /** Hatların görünürlüğü, 0..1. */
  reveal: (k: number) => void;
  ready: () => boolean;
}

export class OpeningShot {
  private begun = 0;
  private rested = 0;
  private hurry = 0;
  private asked = false;
  /** Çekimin başında bakışın kuleden kaç derece yana olduğu. */
  private lead: number | null = null;
  private placed = 0;
  private lines = 0;
  private last = performance.now();
  private ms = 2000;
  private from: number;
  private boat: [number, number];
  private heading: number;
  private span: number;

  constructor(
    private host: ShotHost,
    private plan: OpeningPlan,
    /** Kamera neredeyse durdu: arama kutusu gelebilir. */
    private nearly: () => void,
    private done: () => void,
  ) {
    this.span = (plan.now - plan.from + 86400) % 86400;
    this.from = facing(plan.kind === "full" ? plan.from : plan.now);
    if (plan.kind !== "full") this.from = 240;
    const { at, heading } = boatFor(this.from);
    [this.boat, this.heading] = [at, heading];
    host.stage.city.focus = FACING;
    host.map.setMaxPitch(85);
    this.place(plan.kind === "still" ? 1 : this.first);
  }

  /** Kısa açılış yolun sonundan başlar. */
  private get first() {
    return this.plan.kind === "short" ? 0.66 : 0;
  }

  begin() {
    this.begun = performance.now();
    // Yavaş bağlantıda bekleyen, sekiz saniyeyi aşmasın diye çekim kısalır.
    if (this.plan.kind === "full") this.ms = Math.max(4400, Math.min(6400, 8000 - this.begun));
    if (this.plan.kind === "still") this.begun = -1e9;
    this.host.stage.rolling = true;
  }

  /** Dokunan beklemez: kalan yol yarım saniyede alınır. */
  skip() {
    if (!this.rested) this.hurry ||= performance.now();
  }
  get resting() {
    return this.rested > 0;
  }

  /** Vapur: çekim boyunca hızlı, sonra kendi halinde karşıya geçer. */
  private sail(seconds: number, k: number) {
    const gone = 210 * ease(clamp(k * 1.15)) + Math.max(0, seconds - this.ms / 1000) * 9;
    const [s, c] = [Math.sin(this.heading * rad), Math.cos(this.heading * rad)];
    const left = 1750 - gone;
    this.host.stage.escort = left < 0 ? null : { x: this.boat[0] + s * gone, y: this.boat[1] + c * gone, angle: (90 - this.heading) * rad, scale: 1.55 * clamp(left / 140) };
  }

  private place(k: number, sway = 0) {
    const { map, tall, padding } = this.host;
    const [s, c] = [Math.sin(this.heading * rad), Math.cos(this.heading * rad)];
    // Önce vapurun ardında suyun üstünden kayar, sonra geriye ve göğe açılır.
    const chase = 210 * ease(clamp(k * 1.15));
    const low: Vec = [this.boat[0] + s * (chase - 92) - c * 9, this.boat[1] + c * (chase - 92) + s * 9, 11 + k * 22];
    const rise = soft(clamp((k - 0.2) / 0.8));
    const up = rise ** 1.5;
    // Sabah kulenin batısından doğusuna geçilir; üstünden değil, kuzeyinden dolanılır.
    const round = Math.sin(Math.PI * up) * (this.from < 180 ? 260 : 0);
    const eye: Vec = [mix(low[0], LAST.eye[0], up), mix(low[1], LAST.eye[1], up) + round, low[2] * (LAST.eye[2] / low[2]) ** rise];
    const pitch = mix(START_PITCH, LAST.pitch, soft(clamp((k - 0.12) / 0.88)));
    const lens = mix(WIDE, LENS, soft(clamp(k * 1.1)));
    map.setVerticalFieldOfView(lens);
    // Bakış hep Kız Kulesi'ne bağlıdır: güneşin yanında başlar, yarımadanın önünde biter, arada kadrajdan çıkmaz.
    const toTower = (Math.atan2(TOWER[0] - eye[0], TOWER[1] - eye[1]) / rad + 360) % 360;
    this.lead ??= turn(toTower, this.from);
    const view = camera(eye, pitch, toTower + this.lead * (1 - soft(clamp((k - 0.08) / (upright ? 0.34 : 0.6)))) + turn(toTower, LAST.bearing) * soft(clamp((k - 0.55) / 0.45)) + sway, tall(), lens);
    const edge = padding();
    map.jumpTo({ ...view, padding: { ...edge, top: edge.top * rise } });
  }

  /** Haritanın her karesinde. */
  step() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { stage, reveal, ready } = this.host;
    if (!this.begun) return;
    let k = clamp((now - this.begun) / this.ms);
    if (this.hurry) k = Math.max(k, mix(k, 1, ease(clamp((now - this.hurry) / 550))));
    const seconds = (now - this.begun) / 1000;
    if (this.plan.kind !== "still") this.sail(seconds, k);

    // Hatlar yükselirken, veri inmişse, damar gibi yayılır.
    if (ready() && k > 0.42) this.lines = Math.min(1, this.lines + dt / (this.plan.kind === "short" ? 0.9 : 1.7));
    reveal(this.lines);
    stage.surge = Math.sin(Math.PI * this.lines) * 0.9;
    stage.appear = clamp((k - 0.86) / 0.14) * this.lines;

    if (!this.rested) {
      this.place(this.first + (1 - this.first) * k);
      if (this.plan.kind !== "still") {
        const t = this.plan.from + flow(k, this.span);
        clock.show(t);
        showClock(t);
      }
      stage.ridge = clamp((0.62 - k) / 0.2);
      // Soru, kamera daha yerine otururken gelir.
      if (k > 0.84 && !this.asked) {
        this.asked = true;
        this.nearly();
      }
      if (k >= 1) {
        this.rested = now;
        stage.rolling = false;
        clock.goLive();
        this.host.map.setMaxPitch(78);
        this.done();
      }
    } else if (!upright && this.plan.kind !== "still" && !this.hurry && now - this.rested < 45000 && now - this.placed > 30) {
      this.placed = now;
      // Dururken bile nefes alır; dokununca kalır.
      const t = (now - this.rested) / 1000;
      this.place(1, 1.5 * Math.sin(t * 0.11) * clamp(t / 4));
    }
  }

  /** Kullanıcı haritayı devraldı. */
  end() {
    const { stage, reveal, map } = this.host;
    this.hurry ||= 1;
    stage.city.focus = null;
    stage.surge = stage.ridge = 0;
    stage.appear = 1;
    stage.rolling = false;
    reveal(1);
    map.setMaxPitch(78);
    map.setVerticalFieldOfView(LENS);
    if (!this.rested) clock.goLive();
  }
}
