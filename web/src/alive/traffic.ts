/** Yoldaki araçların 3D halleri: her karede binlerce nesne değil, tür başına tek çizim. */
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  type Material,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
} from "three";
import type { Fleet, SquadName } from "../map/fleet";
import { type Network, type OnPath, stepBack } from "../map/network";
import { lineOf } from "../lines";
import type { Group as Kind } from "../types";
import { deckHeight, type Frame, steps, toWorld, TUBE, underSea, withSnow } from "./space";
import type { Perch } from "./traveller";
import { buildModels, type Model, type Parts } from "./vehicles3d";

/** Aracın vagonları, önden arkaya. */
function carsOf(net: Network, pattern: number, name: SquadName): Model[] {
  if (name === "mini") return ["mini"];
  if (name === "sea") return ["boat"];
  const { mode } = lineOf(net.codes[net.lineOf[pattern]]);
  if (mode === "metrobus") return ["metrobus", "metrobusTail"];
  if (name === "road") return ["bus"];
  if (mode === "cable") return ["gondola"];
  if (mode === "metro") return ["trainHead", "trainCar", "trainCar", "trainHead"];
  if (mode === "train") return ["trainHead", "trainCar", "trainCar", "trainCar", "trainHead"];
  if (mode === "tram") return ["tramHead", "tramCar", "tramHead"];
  return ["tramHead", "tramHead"];
}

/** Aynı parçanın çok kopyası; dizi gerektikçe büyür. */
class Swarm {
  mesh: InstancedMesh;
  count = 0;
  constructor(
    private group: Group,
    private geometry: BufferGeometry,
    private material: Material,
    private tinted: boolean,
    private order = 0,
  ) {
    this.mesh = this.make(64);
  }
  private make(size: number) {
    const mesh = new InstancedMesh(this.geometry, this.material, size);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    if (this.tinted) mesh.setColorAt(0, new Color());
    this.group.add(mesh);
    return mesh;
  }
  /** Bir sonraki kopyanın sırası. */
  next(): number {
    if (this.count === this.mesh.instanceMatrix.count) {
      const old = this.mesh;
      this.mesh = this.make(this.count * 2);
      (this.mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array);
      if (this.tinted) (this.mesh.instanceColor!.array as Float32Array).set(old.instanceColor!.array);
      this.group.remove(old);
      old.dispose();
    }
    return this.count++;
  }
  flush() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.count = 0;
  }
}

/** Boy, zuma göre piksel: uzakta oyuncak, yakında gerçeğe yakın. */
const PIXELS: Record<SquadName, [number, number][]> = {
  road: [[13, 13], [14, 17], [15, 24], [16, 34], [17, 54], [18.5, 124], [19, 168]],
  mini: [[13, 9], [14, 12], [15, 18], [16, 26], [17, 42], [18.5, 98]],
  rail: [[13, 13], [14, 17], [15, 25], [16, 38], [17, 62], [18.5, 140], [19, 190]],
  sea: [[11, 22], [13, 34], [14, 44], [15, 62], [16, 88], [17, 130], [18.5, 300]],
};
/** Bu pikseller hangi gerçek boy için verildi. */
const BASE: Record<SquadName, number> = { road: 10.5, mini: 7, rail: 14, sea: 34 };

/** Kedinin bindiği araç: tarifedeki eşinin yerine, duraklarda yavaşlayarak çizilir. */
export interface Hero {
  pattern: number;
  group: Kind;
  trip: number;
  at: OnPath;
  /** Tarifeye göre yolun neresinde; geride kalan duraklarda bekleyen kalmaz. */
  passed: number;
}
const SQUAD: Record<Kind, SquadName> = { bus: "road", metrobus: "road", rail: "rail", ferry: "sea", minibus: "mini" };
/** Tavan yüksekliği ve kedinin oturduğu yerin öne kayması, aracın kendi metresiyle. */
const ROOF: Record<SquadName, [roof: number, ahead: number]> = { road: [4.15, 1.6], mini: [3.35, -0.6], rail: [4.35, 2], sea: [11.55, 6.2] };

export interface Rider {
  x: number;
  y: number;
  z: number;
  /** Yön, radyan; doğudan saat yönünün tersine. */
  angle: number;
  scale: number;
  length: number;
}
/** Açılışta kameranın önünde giden vapur. */
export interface Escort {
  x: number;
  y: number;
  angle: number;
  scale: number;
}
interface Target extends Rider {
  pattern: number;
  trip: number;
  squad: SquadName;
}

export class Traffic {
  readonly group = new Group();
  /** Tıklama ve "bin" için o karede çizilen araçlar. */
  readonly targets: Target[] = [];
  /** Tıklanmaz ama martıları peşine takar. */
  readonly guests: Rider[] = [];
  /** Denizin altından geçen trenler, tüpün neresinde (0..1). */
  readonly diving: number[] = [];
  private bodies = {} as Record<Model, Swarm>;
  private trims = {} as Record<Model, Swarm>;
  private lamps = {} as Record<Model, Swarm>;
  private shadows: Swarm;
  private beams: Swarm;
  private wakes: Swarm;
  private smoke: Swarm;
  private haze: ShaderMaterial;
  private models: Record<Model, Parts> = buildModels();
  private paint = withSnow(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  private glow = new MeshBasicMaterial({ vertexColors: true, transparent: true });
  private beam: MeshBasicMaterial;
  private foam: ShaderMaterial;
  private tint = new Color();

  constructor() {
    for (const [name, parts] of Object.entries(this.models) as [Model, Parts][]) {
      this.bodies[name] = new Swarm(this.group, parts.body, this.paint, true, 2);
      this.trims[name] = new Swarm(this.group, parts.trim, this.paint, false, 2);
      this.lamps[name] = new Swarm(this.group, parts.lamps, this.glow, false, 3);
    }
    const flat = (l: number, w: number, dx = 0) => new PlaneGeometry(l, w).translate(dx, 0, 0);
    const shade = new MeshBasicMaterial({ map: softBox(), transparent: true, depthWrite: false, color: "#0c1a22", opacity: 0.34 });
    this.shadows = new Swarm(this.group, flat(1.3, 1.5), shade, false, 0);
    this.beam = new MeshBasicMaterial({ map: beamTexture(), transparent: true, depthWrite: false, blending: AdditiveBlending, color: "#ffdf9c" });
    this.beams = new Swarm(this.group, flat(1, 1, 0.5), this.beam, false, 1);
    this.foam = foamMaterial();
    this.wakes = new Swarm(this.group, flat(1, 1, -0.5), this.foam, false, 0);
    this.smoke = new Swarm(this.group, new PlaneGeometry(2.6, 2.6), (this.haze = smokeMaterial()), false, 4);
  }

  /** `only`: yalnızca bu takımlar 3D çizilir. `paint`: hat başına üç bayt, hattın kendi rengi. */
  update(fleet: Fleet | null, net: Network | null, f: Frame, only: ReadonlySet<SquadName>, hero: Hero | null, paint: Uint8Array, escort: Escort | null, appear: number) {
    this.targets.length = this.guests.length = this.diving.length = 0;
    this.perch = null;
    if (escort) this.sail(escort, f);
    const [hx, hy] = hero ? toWorld(hero.at.lon, hero.at.lat) : [0, 0];
    const heroScale = hero ? this.heroScale(hero, f) : 1;
    for (const name of only) {
      if (!fleet || !net || appear <= 0) break;
      const squad = fleet.squads[name];
      const scale = Math.max(1, (steps(PIXELS[name], f.zoom) * f.mpp) / BASE[name]);
      for (let i = 0; i < squad.count; i++) {
        const pattern = squad.patterns[i];
        const at = { lon: squad.positions[i * 3], lat: squad.positions[i * 3 + 1], segment: squad.segments[i] };
        const trip = squad.trips[i];
        if (name === "rail" && underSea(at.lon, at.lat) && lineOf(net.codes[net.lineOf[pattern]]).mode === "train") {
          this.diving.push((at.lon - TUBE[0][0]) / (TUBE[TUBE.length - 1][0] - TUBE[0][0]));
          if (trip !== hero?.trip) continue;
        }
        if (hero) {
          // Binilen araç bir kez çizilir; aynı yoldaki eşi de üstüne binmesin.
          if (trip === hero.trip) continue;
          const [x, y] = toWorld(at.lon, at.lat);
          if (pattern === hero.pattern && Math.hypot(x - hx, y - hy) < BASE[name] * heroScale * 3) continue;
        }
        this.dye(net, pattern, paint);
        this.convoy(net, pattern, trip, name, carsOf(net, pattern, name), at, scale, f);
      }
    }
    if (hero && net) {
      const name = SQUAD[hero.group];
      this.dye(net, hero.pattern, paint);
      this.convoy(net, hero.pattern, hero.trip, name, carsOf(net, hero.pattern, name), hero.at, heroScale, f, true);
    }
    for (const set of [this.bodies, this.trims, this.lamps]) for (const s of Object.values(set)) s.flush();
    for (const s of [this.shadows, this.beams, this.wakes, this.smoke]) s.flush();
    // Sokak lambaları: gece de hattın rengi okunur.
    // Alacakaranlıkta gök hâlâ aydınlık; o sırada araçlar parlamaz.
    const dark = f.night ** 3;
    this.paint.color.setRGB(1.12 + dark * 0.95, 1.12 + dark * 0.78, 1.12 + dark * 0.55);
    // Beliren araçlar büyümez, saydamlıktan gelir.
    this.paint.transparent = appear < 1;
    this.paint.opacity = Math.max(appear, escort ? 1 - appear : 0);
    this.glow.opacity = f.night * (escort ? 1 : appear);
    this.glow.visible = f.night > 0.03;
    this.beam.opacity = f.night * 0.5;
    this.beam.visible = f.night > 0.05;
    this.foam.uniforms.time.value = f.motion ? f.time : 0;
    this.foam.uniforms.night.value = f.night;
    this.haze.uniforms.night.value = f.night;
    this.haze.uniforms.turn.value = ((90 - f.bearing) * Math.PI) / 180;
  }

  /** Kedinin aracı uzaktan da seçilsin diye ötekilerden biraz iri. */
  private heroScale(hero: Hero, f: Frame): number {
    const name = SQUAD[hero.group];
    const least = name === "sea" ? 96 : name === "rail" ? 44 : 50;
    return Math.max(1, (Math.max(least, steps(PIXELS[name], f.zoom)) * f.mpp) / BASE[name]) * 1.06;
  }
  /** Kedinin aracının bu karedeki duruşu. */
  perch: Perch | null = null;

  private dye(net: Network, pattern: number, paint: Uint8Array) {
    const line = net.lineOf[pattern] * 3;
    this.tint.setRGB(paint[line] / 255, paint[line + 1] / 255, paint[line + 2] / 255, SRGBColorSpace);
  }

  /** Tarifedeki vapurlardan değil; açılışın ve gecenin süsü. */
  private sail(boat: Escort, f: Frame) {
    const { x, y, angle, scale } = boat;
    const wave = f.motion ? f.time * 0.9 : 0;
    const pale = 0.95 - f.night * 0.5;
    this.tint.setRGB(pale, pale, pale * 1.02);
    this.put("boat", x, y, Math.sin(wave) * 0.35 * scale, angle, Math.sin(wave * 0.8) * 0.014, Math.sin(wave * 0.7 + 1) * 0.03, scale);
    const length = this.models.boat.length * scale;
    this.plate(this.shadows, x, y, 0.05, angle, length, 10 * scale);
    this.plate(this.wakes, x + Math.cos(angle) * length * 0.42, y + Math.sin(angle) * length * 0.42, 0.05, angle, length * 3.4, length * 0.8);
    this.puff(x, y, 0, angle, scale, 3, f);
    this.guests.push({ x, y, z: 2 * scale, angle, scale, length });
  }

  clear() {
    this.targets.length = this.guests.length = this.diving.length = 0;
    this.perch = null;
    for (const set of [this.bodies, this.trims, this.lamps]) for (const s of Object.values(set)) s.flush();
    for (const s of [this.shadows, this.beams, this.wakes, this.smoke]) s.flush();
  }

  /** Vagonlar yolu izler: her biri kendi iki ucunun arasındaki kirişe oturur. */
  private convoy(net: Network, pattern: number, trip: number, squad: SquadName, cars: Model[], at: OnPath, scale: number, f: Frame, hero = false) {
    let head = { ...at };
    const last = cars.length - 1;
    cars.forEach((model, i) => {
      const length = this.models[model].length * scale;
      const tail = stepBack(net, pattern, head, length);
      const [x0, y0] = toWorld(head.lon, head.lat);
      const [x1, y1] = toWorld(tail.lon, tail.lat);
      const angle = Math.atan2(y0 - y1, x0 - x1);
      const x = (x0 + x1) / 2;
      const y = (y0 + y1) / 2;
      const [z0, z1] = squad === "sea" ? [0, 0] : [deckHeight(x0, y0), deckHeight(x1, y1)];
      let z = (z0 + z1) / 2;
      let climb = (z0 - z1) / length;
      let roll = 0;
      if (model === "gondola") z += 26 * Math.min(2.2, scale);
      if (squad === "sea" && f.motion) {
        const wave = f.time * 0.9 + trip * 1.7;
        z += Math.sin(wave) * 0.35 * scale;
        climb = Math.sin(wave * 0.8) * 0.014;
        roll = Math.sin(wave * 0.7 + 1) * 0.03;
      }
      // Trenin son vagonu ters döner: sürücü kabini arkaya bakar.
      const flip = i === last && last > 0 && model.endsWith("Head");
      const facing = flip ? angle + Math.PI : angle;
      this.put(model, x, y, z, facing, flip ? -climb : climb, roll, scale);

      const ground = model === "gondola" ? 0 : z;
      const width = squad === "sea" ? 11 : squad === "mini" ? 3.4 : 3.9;
      this.plate(this.shadows, x + 0.8 * scale, y - 0.9 * scale, ground + 0.05, angle, length, width * scale * (squad === "sea" ? 0.9 : 1));
      if (i === 0) {
        if (squad !== "sea" && model !== "gondola" && f.night > 0.05) {
          this.plate(this.beams, x0, y0, ground + 0.12, angle, length * 1.5, width * scale * 2.1);
        }
        if (squad === "sea") {
          this.plate(this.wakes, x + Math.cos(angle) * length * 0.42, y + Math.sin(angle) * length * 0.42, 0.05, angle, length * 2.7, length * 0.72);
          this.puff(x, y, z, angle, scale, trip, f);
        }
        this.targets.push({ x, y, z: z + 2 * scale, angle, scale, length, pattern, trip, squad });
        if (hero) {
          const [roof, ahead] = ROOF[squad];
          this.perch = { x, y, z, angle, scale, length: length * (squad === "rail" ? 1.4 : 1), roof, ahead };
        }
      }
      head = stepBack(net, pattern, tail, 0.5 * scale);
    });
  }

  private put(model: Model, x: number, y: number, z: number, angle: number, climb: number, roll: number, s: number) {
    const [c, n] = [Math.cos(angle) * s, Math.sin(angle) * s];
    const body = this.bodies[model];
    const index = body.next();
    const m = body.mesh.instanceMatrix.array as Float32Array;
    const o = index * 16;
    // Sütunlar: ileri, sol, yukarı. Küçük eğimlerde dönme yerine kaydırma yeter.
    m[o] = c; m[o + 1] = n; m[o + 2] = climb * s; m[o + 3] = 0;
    m[o + 4] = -n; m[o + 5] = c; m[o + 6] = roll * s; m[o + 7] = 0;
    m[o + 8] = (-c * climb) + n * roll; m[o + 9] = (-n * climb) - c * roll; m[o + 10] = s; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    body.mesh.setColorAt(index, this.tint);
    for (const swarm of [this.trims[model], this.lamps[model]]) {
      const k = swarm.next() * 16;
      (swarm.mesh.instanceMatrix.array as Float32Array).set(m.subarray(o, o + 16), k);
    }
  }

  private plate(swarm: Swarm, x: number, y: number, z: number, angle: number, l: number, w: number) {
    const o = swarm.next() * 16;
    const m = swarm.mesh.instanceMatrix.array as Float32Array;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    m[o] = c * l; m[o + 1] = s * l; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = -s * w; m[o + 5] = c * w; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = 1; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
  }

  /** Vapurun bacasından çıkan, büyüyüp dağılan duman. */
  private puff(x: number, y: number, z: number, angle: number, s: number, seed: number, f: Frame) {
    if (!f.motion || f.zoom < 13) return;
    for (let i = 0; i < 5; i++) {
      const age = (f.time * 0.22 + i / 5 + seed * 0.13) % 1;
      const r = (0.7 + age * 2.6) * s * (age > 0.75 ? (1 - age) * 4 : 1);
      const back = (-3.4 - age * 15) * s;
      const drift = Math.sin(age * 5 + seed) * 1.2 * s;
      const o = this.smoke.next() * 16;
      const m = this.smoke.mesh.instanceMatrix.array as Float32Array;
      m.fill(0, o, o + 16);
      m[o] = m[o + 5] = m[o + 10] = r;
      m[o + 12] = x + Math.cos(angle) * back - Math.sin(angle) * drift;
      m[o + 13] = y + Math.sin(angle) * back + Math.cos(angle) * drift;
      m[o + 14] = z + (13.6 + age * 11) * s;
      m[o + 15] = 1;
    }
  }
}

function canvasOf(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  return new CanvasTexture(canvas);
}

/** Aracı yere oturtan yumuşak gölge. */
function softBox() {
  return canvasOf(128, 64, (g) => {
    g.filter = "blur(7px)";
    g.fillStyle = "#fff";
    g.beginPath();
    g.roundRect(18, 14, 92, 36, 10);
    g.fill();
  });
}

/** Far ışığı: önde açılıp sönen yelpaze. */
function beamTexture() {
  return canvasOf(128, 64, (g) => {
    g.filter = "blur(3px)";
    for (const y of [24, 40]) {
      const fade = g.createLinearGradient(0, 0, 128, 0);
      fade.addColorStop(0, "rgba(255,255,255,0.85)");
      fade.addColorStop(0.5, "rgba(255,255,255,0.28)");
      fade.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = fade;
      g.beginPath();
      g.moveTo(0, y - 4);
      g.lineTo(122, y - 20);
      g.lineTo(122, y + 20);
      g.lineTo(0, y + 4);
      g.fill();
    }
  });
}

/** Baca dumanı: kenarı yumuşak, hep kameraya dönük pamuklar. */
function smokeMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { night: { value: 0 }, turn: { value: 0 } },
    vertexShader: `
      varying vec2 vUv; varying float vSeed; uniform float turn;
      void main() {
        vUv = uv;
        vec3 at = instanceMatrix[3].xyz; float size = instanceMatrix[0].x;
        vSeed = fract(float(gl_InstanceID) * 0.37);
        vec2 right = vec2(sin(turn), -cos(turn));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at + vec3(right * position.x, position.y) * size, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vSeed; uniform float night;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float lump = sin(p.x * 5.0 + vSeed * 20.0) * sin(p.y * 4.0 + vSeed * 9.0) * 0.12;
        float a = smoothstep(1.0, 0.1, length(p) + lump);
        gl_FragColor = vec4(mix(mix(vec3(0.74, 0.76, 0.78), vec3(0.97), vUv.y), vec3(0.2, 0.24, 0.32), night * 0.8), a * a * 0.42);
      }`,
  });
}

/** Vapurun arkasında açılan köpük. */
function foamMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, night: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform float time, night;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float back = 1.0 - vUv.x;             // 0 tekne, 1 izin sonu
        float side = abs(vUv.y - 0.5) * 2.0;
        float arm = 0.12 + back * 0.74;          // V kolunun o uzaklıktaki yeri
        float n = noise(vec2(vUv.x * 30.0 + time * 1.6, vUv.y * 11.0)) * 0.6 + noise(vec2(vUv.x * 70.0 + time * 2.2, vUv.y * 27.0)) * 0.55;
        float edge = smoothstep(0.13 + back * 0.1, 0.0, abs(side - arm)) * 0.8;
        float churn = smoothstep(0.24 + back * 0.1, 0.0, side) * (1.0 - smoothstep(0.1, 0.62, back));
        float a = (edge * 0.8 + churn) * smoothstep(0.2, 0.85, n) * 1.35 * (1.0 - smoothstep(0.15, 1.0, back));
        gl_FragColor = vec4(mix(vec3(1.0), vec3(0.55, 0.72, 0.8), night), min(0.92, a) * mix(1.0, 0.4, night));
      }`,
  });
}
