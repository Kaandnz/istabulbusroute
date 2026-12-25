/**
 * Araba sürülen şehir: kendi tuvali ve kamerası olan ayrı bir Three.js sahnesi. Karolar yaklaştıkça iner,
 * uzaklaşınca bellekten atılır; kare hızı düşerse önce çözünürlük, sonra görüş uzaklığı kısılır.
 */
import {
  AdditiveBlending,
  AlwaysStencilFunc,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  EqualStencilFunc,
  FloatType,
  Group,
  HemisphereLight,
  IncrementStencilOp,
  InstancedMesh,
  KeepStencilOp,
  NotEqualStencilFunc,
  RedFormat,
  ReplaceStencilOp,
  LessEqualDepth,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  type ShaderMaterialParameters,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import { streetCat } from "../alive/cat";
import { BUILDING_FRAGMENT, PLAIN_SHADOW_VERTEX, SHADOW_FRAGMENT, SKIRT_FRAGMENT, SKY_FRAGMENT } from "../alive/city/shaders";
import { Glow } from "../alive/glow";
import { Kit } from "../alive/kit";
import { buildLandmark, buildSpan } from "../alive/landmarks";
import { type Light, lightAt, makeLight, raw } from "../alive/light";
import { type Landmark, LANDMARKS } from "../alive/places";
import { skyNow } from "../alive/sky";
import { floodlit, ORIGIN, smooth, snowed, toLngLat, toWorld, withSnow } from "../alive/space";
import { SPANS, TURN } from "../alive/spans";
import { alive } from "../alive/state";
import { Weather } from "../alive/weather";
import { clock } from "../clock";
import { distance } from "../format";
import { mixRgb, PLANET } from "../map/style";
import { daylight } from "../map/sun";
import { DAY, NIGHT } from "../palette";
import { metrobusTail, playerCar } from "./cars";
import { Cockpit } from "./cockpit";
import { type CarId, carOf, CARS, type CarSpec } from "./garage";
import { DECKS, lift } from "./decks";
import { BoatMotion } from "./boat";
import { DUTIES, ferryBody, railCars } from "./fleet";
import { type Block, type Chunk, FACE, type GroundJob, type GroundTile } from "./ground";
import type { ShiftPlan } from "./jobs";
import { NUDGE } from "./nudge";
import { type Craft, Motion, type Pedals, type Surroundings } from "./physics";
import { RailMotion } from "./rail";
import type { CarRoute } from "./road";
import { cableway, type Halt, Halts, laneOf, Pin, Ribbon, Tunnel, Wake } from "./scenery";
import { Hills, hilly, onHills, SIDE } from "./hills";
import { Fronts } from "./fronts";
import { GROUND, styleAt } from "./quarters";
import * as S from "./shaders";
import { Street } from "./street";
import { type Card, levels, Shift, type ShiftEvent, type ShiftStop } from "./shift";
import type { Sketch } from "./Ask";
import { CarSound, prepare } from "./sound";
import { EDGE_FRAGMENT, EDGE_VERTEX } from "./edges.shaders";
import { footprint, Terrain } from "./terrain";
import { Track, type Turn, type Way } from "./track";
import { Traffic } from "./traffic";

const Z = 14;
/** Başlanacak yerde yol yoksa: Karaköy. */
/** Haliç Metro Köprüsü: ortası ve rayın yüksekliği. */
const HALIC = { lon: 28.966757, lat: 41.022779, deck: 13.2 };
const HARBOUR: [lon: number, lat: number] = [28.9752, 41.0232];
/** Yakında ayrıntı, uzakta siluet: telefonda ve bilgisayarda. */
const TIERS = [
  { reach: 520, far: 0, shade: 0, trees: 130, stall: 60, traffic: 14, lamps: 60 },
  { reach: 700, far: 1500, shade: 130, trees: 220, stall: 110, traffic: 22, lamps: 90 },
  { reach: 950, far: 2600, shade: 300, trees: 460, stall: 240, traffic: 40, lamps: 160 },
  { reach: 1150, far: 3600, shade: 440, trees: 700, stall: 320, traffic: 52, lamps: 220 },
];
const FULL = TIERS[TIERS.length - 1];

export type View = "chase" | "cockpit" | "far" | "hood";
const VIEWS: View[] = ["chase", "cockpit", "far", "hood"];

export interface Goal {
  name: string;
  lat: number;
  lon: number;
  /** Varmış sayılacağı uzaklık, metre. */
  r: number;
}
export interface Report {
  /** km/sa */
  speed: number;
  /** Devir payı 0..1 ve vites yazısı. */
  revs: number;
  gear: string;
  street: string;
  quarter: string;
  /** Yanından geçilen yapı. */
  near: Landmark | null;
  target: { distance: number; turn: number; seconds: number } | null;
  /** Rotadaki sıradaki dönüş. */
  next: { way: Way; distance: number; street: string } | null;
  job: { stop: string; left: number; index: number; total: number; phase: Shift["phase"]; aboard: number; comfort: number; late: number; hold: number; /** İki durak arasında alınan yol, 0..1. */ part: number } | null;
  reversing: boolean;
  sunk: boolean;
}
export interface DriveEvents {
  /** İlk sokaklar kuruldu. */
  ready: () => void;
  failed: () => void;
  report: (r: Report) => void;
  arrived: (goal: Goal) => void;
  /** Rota arandı; yoldan gidilemiyorsa boş gelir. */
  routed: (sketch: Sketch | null) => void;
  /** Görevde olanlar; vardiya bitince karne gelir. */
  shift: (what: ShiftEvent, card: Card | null) => void;
}

interface Job {
  key: string;
  x: number;
  y: number;
  detail: boolean;
}
interface Loaded {
  detail: boolean;
  nodes: Object3D[];
  chunks: { at: [number, number]; r: number; data: Chunk | null; node: Group | null }[];
  corner: [number, number];
  size: number;
}

const u = <T>(value: T) => ({ value });
const v3 = () => new Vector3();
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class DriveWorld {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  /** Yer üstündeki her şey; metro tünele girince topluca gizlenir. */
  private town = new Group();
  private camera = new PerspectiveCamera(58, 1, 0.35, 16000);
  private light: Light = makeLight();
  private sun = new DirectionalLight("#fff4e2", 2.7);
  private air = new HemisphereLight("#ffffff", "#c9d3d0", 2.9);
  private voidTone = new Color();
  private stone = withSnow(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), true);
  private cables = new MeshBasicMaterial({ vertexColors: true });
  private uniforms = {
    uSun: u(v3()), uSunColor: u(v3()), uAmbient: u(v3()), uHorizon: u(v3()), uZenith: u(v3()), uEye: u(v3()), uMoon: u(v3()), uWater: u(v3()), uFog: u(v3()),
    uNight: u(0), uLit: u(0), uSnow: u(0), uWet: u(0), uTime: u(0), uWind: u(0), uMoonlight: u(0), uGloom: u(0), uGolden: u(0),
    uCenter: u(new Vector2()), uGarden: u(-1), uTown: u(0), uReach: u(900), uShadeReach: u(300), uShift: u(new Vector2()), uShadow: u(0.2),
    uHills: u<DataTexture | null>(null), uHillBox: u(new Vector4(0, 0, 1, SIDE)), uBeam: u(new Vector4(0, 0, 1, 0)), uBeamOn: u(0), uHazeLong: u(2600), uSize: u(900), uScale: u(900),
  }; // prettier-ignore
  private materials: ShaderMaterial[] = [];
  private mat = this.makeMaterials();
  private glow = new Glow();
  private weather = new Weather();
  private sky = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: S.SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      depthWrite: false,
      depthFunc: LessEqualDepth,
      uniforms: {
        uHorizonY: u(0), uAspect: u(1), uCloud: u(0), uTurn: u(0), uPhase: u(0.5), uStars: u(0), uDisc: u(new Vector2(9, 9)),
        ...(({ uNight, uTime, uMoonlight, uZenith, uHorizon, uSunColor, uFog }) => ({ uNight, uTime, uMoonlight, uZenith, uHorizon, uSunColor, uFog }))(this.uniforms),
      }, // prettier-ignore
    }),
  );
  private land = new Mesh(landGrid(), this.mat.land);
  private hills!: Hills;

  // --- Şehir
  private workers = Array.from({ length: 2 }, () => new Worker(new URL("./tile.worker.ts", import.meta.url), { type: "module" }));
  private idle = [...this.workers, ...this.workers];
  private waiting = new Map<number, (tile: GroundTile | null) => void>();
  private asked = new Map<string, boolean>();
  private failures = new Map<string, number>();
  private jobs = 0;
  private url: string | null = null;
  private loaded = new Map<string, Loaded>();
  private base: [number, number];
  private terrain: Terrain;
  private monuments: { place: Landmark; x: number; y: number; r: number; node: Object3D | null; shadow: Mesh | null }[] = [];
  private trees: InstancedMesh[];
  private treeShades: InstancedMesh[];
  private lamps: InstancedMesh;
  private pools: InstancedMesh;
  private bulbs: Points;
  private dressed = { x: Infinity, y: 0, at: 0 };

  // --- Araba
  spec!: CarSpec;
  private motion!: Craft;
  private car!: Motion;
  /** Görevde sürülen: raylıysa vagonları, metrobüsse körüklü arkası. */
  private rail: RailMotion | null = null;
  private boat: BoatMotion | null = null;
  private wagons: Group[] = [];
  private tail: { node: Mesh; heading: number } | null = null;
  private body = new Group();
  /** Arabanın dış gövdesi; sürücü koltuğundan bakınca gizlenir. */
  private shell: Mesh | null = null;
  private perch: [x: number, z: number] = [0, 0];
  private frame = new Group();
  private wheels: { node: Group; roll: Mesh; front: boolean }[] = [];
  private blob = new Mesh(new PlaneGeometry(1, 1), this.mat.blob);
  private cat: Mesh;
  private pop: { mesh: Mesh; from: [number, number, number]; open: number } | null = null;
  private roll = 0;
  private dive = 0;
  private turned = 0;
  private traffic: Traffic;
  private signs = new Signs(this.uniforms);
  private fronts: Fronts;
  private street = new Street(this.uniforms, this.mat.fixture);
  private skids: Skids;
  private puffs: Puffs;
  private sound: CarSound | null = null;
  private safe = { x: 0, y: 0, heading: 0 };
  private sunk = 0;
  private started = false;
  /** Marş sürerken kalan saniye; motor tutuşunca araba yürür. */
  private waking = 0;

  // --- Kamera
  view: View = "chase";
  private yaw = 0;
  private lookYaw = 2.4;
  private lookPitch = 0;
  private looked = -10;
  private far = 1;
  /** Tünele girilmişlik, 0..1. */
  private vault = 0;
  private shake = 0;
  /** Çarpmanın kamerayı savurması: yatay yay. */
  private jolt = { x: 0, y: 0, vx: 0, vy: 0 };
  private bumped = 0;
  private scraped = 0;
  /** Sürücü koltuğu; ilk oturuşta kurulur. */
  private cockpit: Cockpit | null = null;
  private fov = 58;
  private raised = 0.2;
  private eye = v3();
  private lens = v3();
  private aimed = v3();

  readonly pedals: Pedals = { gas: 0, brake: 0, steer: 0, hand: false };
  private goal: Goal | null = null;
  /** Yoldaki rota: araba için aranan yol, görevde hattın güzergâhı. */
  private route: { track: Track; s: number; off: number; turns: Turn[]; seconds: number } | null = null;
  private seeking = 0;
  private sought = -10;
  private job: { plan: ShiftPlan; shift: Shift; track: Track; stops: ShiftStop[]; docks: { x: number; y: number }[] } | null = null;
  private tunnel: Tunnel | null = null;
  /** Teleferiğin halatı ya da metrobüsün kendi yolu. */
  private cable: Mesh | null = null;
  private halts = new Halts(this.uniforms, this.mat.car);
  private ribbon = new Ribbon(this.uniforms);
  private wake = new Wake(this.uniforms);
  private pin = new Pin(this.uniforms);
  /** Tünel ağzında ekranı bir an karartan perde. */
  private curtain = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: S.SKY_VERTEX, fragmentShader: "uniform float uDark; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uDark); }", uniforms: { uDark: u(0) }, transparent: true, depthTest: false, depthWrite: false }));
  /** Denizde ve rayda zamanı hızlandırma. */
  rate = 1;
  private below = false;
  /** Görev çizgisinde aracın yeri. */
  private along = 0;
  /** Elle seçilen saat; boşsa uygulamanın saati. */
  hour: number | null = null;
  private held = false;
  get paused() {
    return this.held;
  }
  set paused(on: boolean) {
    this.held = on;
    if (on) this.sound?.hush();
  }
  private quiet = () => document.hidden && this.sound?.hush();
  /** Her karenin başında: pedallar okunur. */
  before = () => {};

  private raf = 0;
  private last = performance.now();
  private time = 0;
  private told = 0;
  private address = { street: "", quarter: "" };
  private readonly phone = matchMedia("(max-width: 820px), (max-height: 500px)").matches || navigator.maxTouchPoints > 1;
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private tier = this.phone ? 1 : 3;
  private scale = 1;
  private beats: number[] = [];
  private settledAt = 0;
  private ceiling = 1;
  /** Bundan uzun kare gecikmiş sayılır, ms. */
  private slow = 18.6;
  private before30: { scale: number; tier: number; tries: number } | null = null;

  private canvas = document.createElement("canvas");

  constructor(host: HTMLElement, at: { lat: number; lon: number }, car: CarId, private events: DriveEvents) {
    const [bx, by] = toWorld(at.lon, at.lat);
    this.base = [Math.round(bx), Math.round(by)];
    this.terrain = new Terrain(this.base);
    this.hills = new Hills({ origin: ORIGIN, base: this.base }, new URL("./", document.baseURI).href);
    const heights = new DataTexture(this.hills.data, SIDE, SIDE, RedFormat, FloatType);
    this.uniforms.uHills.value = heights;
    this.hills.onChange = () => {
      const { x, y, cell } = this.hills.box;
      this.uniforms.uHillBox.value.set(x, y, cell, SIDE);
      heights.needsUpdate = true;
    };
    for (const m of [this.stone, this.cables]) hilly(m, this.uniforms);
    this.terrain.hidden = (x, y) => this.halts.covers(x, y);
    host.append(this.canvas);
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, stencil: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 1);
    this.camera.up.set(0, 0, 1);

    // Önce gök ve yer, sonra üstündekiler: zemin derinliği tepenin ardını gizler.
    this.sky.renderOrder = -20;
    this.land.renderOrder = -14;
    this.sky.frustumCulled = this.land.frustumCulled = false;
    this.town.add(this.sky, this.land, this.weather.group);
    this.scene.add(this.sun, this.air, this.town, this.frame, this.blob, this.halts.group, this.ribbon.mesh, this.wake.mesh, this.pin.group, this.curtain);
    this.curtain.frustumCulled = false;
    this.curtain.renderOrder = 60;
    this.blob.renderOrder = 4;

    const shapes = [
      new Kit().tube("#8a6f55", [0, 0, 0], 0.3, 0.22, 2.8, 6).ball("#86b372", [0, 0, 5], [2.6, 2.5, 2.4], 1).ball("#9cc386", [0.9, 0.6, 6.4], [1.8, 1.7, 1.6], 1).ball("#79a567", [-1.2, -0.5, 5.4], [1.7, 1.7, 1.5], 1).done(),
      new Kit().tube("#8a6f55", [0, 0, 0], 0.3, 0.26, 1.2, 6).cone("#5f9068", [0, 0, 0.9], 1.3, 10, 8).done(),
    ];
    for (const g of shapes) unlinear(g);
    this.trees = shapes.map((g) => this.crowd(g, this.mat.tree, FULL.trees, 0));
    this.treeShades = shapes.map((g) => this.crowd(g, this.mat.treeShade, FULL.trees, 3));
    const post = new Kit().tube("#5a6468", [0, 0, 0], 0.13, 0.07, 7.6, 6).tube("#4c5559", [0, 0, 0], 0.2, 0.17, 0.9, 6).rod("#5a6468", [0, 0, 7.5], [1.7, 0, 7.8], 0.05, 5).box("#70797d", [1.85, 0, 7.68], [0.75, 0.24, 0.13], 0.8).done();
    unlinear(post);
    post.setAttribute("aKind", new BufferAttribute(new Float32Array(post.getAttribute("position").count), 1));
    this.lamps = this.crowd(post, this.mat.fixture, FULL.lamps, 0);
    this.pools = this.crowd(new PlaneGeometry(1, 1), this.mat.pool, FULL.lamps, 5);
    const bulbs = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(2400 * 3), 3).setUsage(DynamicDrawUsage));
    this.bulbs = new Points(bulbs, this.mat.bulb);
    this.bulbs.frustumCulled = false;
    this.bulbs.renderOrder = 8;
    this.traffic = new Traffic(this.mat.car, this.mat.blob, 34, FULL.stall);
    this.skids = new Skids(this.mat.skid);
    this.puffs = new Puffs(this.mat.puff);
    this.fronts = new Fronts(this.mat.front, this.mat.shop, this.phone);
    this.town.add(this.bulbs, this.fronts.group, this.signs.group, this.street.group, this.traffic.group, this.skids.mesh, this.puffs.points);

    this.frame.add(this.body);
    this.cat = new Mesh(streetCat("sarman"), hilly(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), this.uniforms));
    this.cat.scale.setScalar(0.62);
    this.body.add(this.cat);
    this.motion = this.car = new Motion(CARS[0]);
    this.choose(car);

    for (const place of LANDMARKS) {
      const [x, y] = toWorld(place.lon, place.lat);
      const [east, north] = NUDGE[place.id] ?? [0, 0];
      this.monuments.push({ place, x: x - this.base[0] + east, y: y - this.base[1] + north, r: place.clear ?? 60, node: null, shadow: null });
    }
    for (const w of this.workers)
      w.onmessage = ({ data }) => {
        this.idle.push(w);
        this.waiting.get(data.id)?.(data.result);
        this.waiting.delete(data.id);
      };
    this.road.onmessage = ({ data }) => {
      this.questions.get(data.id)?.(data.value as never);
      this.questions.delete(data.id);
    };
    fetch(PLANET)
      .then((r) => r.json())
      .then((planet: { tiles: string[] }) => (this.url = planet.tiles[0]))
      .catch(() => events.failed());
    this.resize();
    addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.quiet);
    this.raf = requestAnimationFrame(this.loop);
    if (import.meta.env.DEV) Object.assign(window, { surus: this });
  }

  private makeMaterials() {
    const make = (vertexShader: string, fragmentShader: string, extra: ShaderMaterialParameters = {}, own: object = {}, root?: string) => {
      const m = new ShaderMaterial({ vertexShader: onHills(vertexShader, root), fragmentShader, uniforms: { ...this.uniforms, ...own }, ...extra });
      this.materials.push(m);
      return m;
    };
    // Yer düzlemi derinlik yazmaz: katmanları sırayla, binaların ardında kalan yeri hiç çizmeden boyanır.
    // Alt geçidin ağzı kalıp tamponunda işaretlidir: zemin katmanları orayı boyamaz, aşağısı görünür.
    const flat = { depthWrite: false, stencilWrite: true, stencilRef: 128, stencilFunc: NotEqualStencilFunc, stencilFuncMask: 128, stencilWriteMask: 0 };
    const once = { transparent: true, depthWrite: false, side: DoubleSide, stencilWrite: true, stencilFunc: EqualStencilFunc, stencilRef: 0, stencilZPass: IncrementStencilOp, stencilFail: KeepStencilOp };
    const soft = { transparent: true, depthWrite: false };
    const light = { transparent: true, depthWrite: false, blending: AdditiveBlending };
    const house = S.AIR + BUILDING_FRAGMENT;
    return {
      house: make(S.HOUSE_VERTEX, house, { defines: { DRIVE: 1 } }, {}, HOME),
      distant: make(S.HOUSE_VERTEX, house, { defines: { DRIVE: 1, FAR: 1 } }, {}, HOME),
      houseShade: make(S.HOUSE_SHADOW_VERTEX, SHADOW_FRAGMENT, once),
      skirt: make(S.HOUSE_SKIRT_VERTEX, SKIRT_FRAGMENT, soft),
      land: make(LAND_DEEP, S.LAND_FRAGMENT, { ...flat, depthWrite: true }),
      street: make(S.STREET_VERTEX, S.STREET_FRAGMENT, { ...flat, side: DoubleSide }),
      raised: make(S.STREET_VERTEX, S.STREET_FRAGMENT, { side: DoubleSide }),
      pit: make(S.LAND_VERTEX, "void main() { gl_FragColor = vec4(0.0); }", { colorWrite: false, depthWrite: false, side: DoubleSide, stencilWrite: true, stencilRef: 128, stencilFunc: AlwaysStencilFunc, stencilWriteMask: 128, stencilZPass: ReplaceStencilOp }),
      guard: make(S.GUARD_VERTEX, S.GUARD_FRAGMENT, { side: DoubleSide }),
      edge: make(EDGE_VERTEX, EDGE_FRAGMENT, { side: DoubleSide }),
      sea: make(S.LAND_VERTEX, S.SEA_FRAGMENT, { ...flat, side: DoubleSide }),
      quay: make(S.QUAY_VERTEX, S.QUAY_FRAGMENT, { ...soft, side: DoubleSide }),
      car: make(S.CAR_VERTEX, S.CAR_FRAGMENT, { side: DoubleSide }, { uPaint: u(new Vector3(1, 1, 1)), uStop: u(0), uSelf: u(0) }),
      self: make(S.CAR_VERTEX, S.CAR_FRAGMENT, { side: DoubleSide }, { uPaint: u(new Vector3(1, 1, 1)), uStop: u(0), uSelf: u(1) }),
      selfShade: make(PLAIN_SHADOW_VERTEX, SHADOW_FRAGMENT, once),
      plainShade: make(PLAIN_SHADOW_VERTEX, SHADOW_FRAGMENT, once),
      blob: make(S.BLOB_VERTEX, S.BLOB_FRAGMENT, soft),
      tree: make(S.TREE_VERTEX, S.TREE_FRAGMENT, { vertexColors: true }, {}, STEM),
      treeShade: make(TREE_SHADE_VERTEX, SHADOW_FRAGMENT, once),
      fixture: make(FIXTURE_VERTEX, S.CAR_FRAGMENT, {}, { uSelf: u(0) }, STEM),
      front: make(S.FRONT_VERTEX, S.CAR_FRAGMENT, { side: DoubleSide }, { uSelf: u(0), uFront: u(200) }, "aRoot.xy"),
      shop: make(S.SHOP_VERTEX, S.SHOP_FRAGMENT, {}, {}, "aRoot"),
      pool: make(S.POOL_VERTEX, S.POOL_FRAGMENT, light),
      bulb: make(S.BULB_VERTEX, S.BULB_FRAGMENT, light),
      skid: make(S.SKID_VERTEX, S.SKID_FRAGMENT, soft),
      puff: make(S.PUFF_VERTEX, S.PUFF_FRAGMENT, soft),
    };
  }

  private crowd(g: BufferGeometry, material: ShaderMaterial, room: number, order: number) {
    const mesh = new InstancedMesh(g, material, room);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = order;
    this.town.add(mesh);
    return mesh;
  }

  // --- Dışarıdan --------------------------------------------------------------------

  /** Eski aracın bütün parçalarını kaldırır. */
  private strip() {
    for (const node of [...this.body.children])
      if (node !== this.cat) {
        node.removeFromParent();
        (node as Mesh).geometry?.dispose();
      }
    for (const { node, roll } of this.wheels) {
      node.removeFromParent();
      roll.geometry.dispose();
    }
    for (const w of this.wagons) {
      w.removeFromParent();
      w.traverse((o) => (o as Mesh).geometry?.dispose());
    }
    if (this.tail) {
      this.tail.node.removeFromParent();
      this.tail.node.geometry.dispose();
    }
    this.wheels = [];
    this.wagons = [];
    this.tail = this.pop = null;
  }

  choose(id: CarId) {
    this.spec = carOf(id);
    this.tint(this.spec.paints[0]);
    const model = playerCar(id);
    this.strip();
    this.cockpit?.dispose();
    this.cockpit = null;
    this.shell = new Mesh(model.body, this.mat.self);
    this.perch = model.perch;
    this.body.add(this.shell);
    const shade = new Mesh(model.body, this.mat.selfShade);
    shade.renderOrder = 3;
    this.body.add(shade);
    if (model.wheel)
      for (const [i, x] of model.axles.entries())
        for (const side of [-1, 1]) {
          const node = new Group();
          node.position.set(x, side * model.track, this.spec.wheel);
          const roll = new Mesh(model.wheel, this.mat.self);
          node.add(roll);
          this.frame.add(node);
          this.wheels.push({ node, roll, front: i === 0 });
        }
    this.pop = model.pop && { mesh: new Mesh(model.pop.body, this.mat.self), from: model.pop.from, open: 0 };
    if (this.pop) this.body.add(this.pop.mesh);
    this.cat.position.set(model.perch[0], 0, model.perch[1]);
    this.cat.scale.setScalar(0.62);
    this.blob.scale.set(this.spec.length * 1.22, this.spec.width * 1.6, 1);
    this.car.spec = this.spec;
    this.motion = this.car;
    this.rail = this.boat = null;
    if (id === "metrobus") {
      const node = new Mesh(metrobusTail(), this.mat.self);
      node.frustumCulled = false;
      this.scene.add(node);
      this.tail = { node, heading: this.motion.heading };
    }
    this.uncull();
    prepare(id);
    this.sound?.become(id);
  }

  /** Ses ancak dokunuştan sonra açılabilir. */
  go() {
    this.started = true;
    this.looked = this.time - 2;
    this.last = performance.now();
    this.sound ??= new CarSound(this.job ? DUTIES[this.job.plan.mode].voice : this.spec.id);
    this.waking = this.sound.start();
  }
  horn() {
    this.sound?.horn();
  }

  // --- Rota ve görev ----------------------------------------------------------------

  private road = new Worker(new URL("./road.worker.ts", import.meta.url), { type: "module" });
  private questions = new Map<number, (value: never) => void>();
  private asks = 0;
  private ask<T>(question: object): Promise<T | null> {
    const id = ++this.asks;
    this.road.postMessage({ id, planet: PLANET, ...question });
    return new Promise((ok) => this.questions.set(id, ok as (value: never) => void));
  }
  private local(lon: number, lat: number): [number, number] {
    const [x, y] = toWorld(lon, lat);
    return [x - this.base[0], y - this.base[1]];
  }
  where(): { lat: number; lon: number } {
    const [lon, lat] = toLngLat(this.motion.x + this.base[0], this.motion.y + this.base[1]);
    return { lat, lon };
  }

  get target(): Goal | null {
    return this.goal;
  }
  /** Hedefe yoldan gidilir; rota arka planda aranır, gelene kadar ok kuş uçuşu gösterir. */
  set target(goal: Goal | null) {
    this.goal = goal;
    this.route = null;
    this.ribbon.hide();
    this.pin.drop(goal && this.local(goal.lon, goal.lat));
    if (goal) void this.seek();
  }
  /** Araba bırakıldığı yerden henüz kıpırdamadı mı; "Sür"e rota gelmeden basılmış olabilir. */
  private get parked(): boolean {
    const { motion, safe } = this;
    return !this.started || (motion.speed < 1.5 && Math.hypot(motion.x - safe.x, motion.y - safe.y) < 4);
  }
  private async seek() {
    const { goal } = this;
    if (!goal || this.job) return;
    const ticket = ++this.seeking;
    this.sought = this.time;
    const { heading } = this.motion;
    const found = await this.ask<CarRoute>({ what: "route", from: this.where(), to: { lat: goal.lat, lon: goal.lon }, heading: this.parked ? null : heading });
    if (ticket !== this.seeking || goal !== this.goal) return;
    if (!found || found.path.length < 2) return this.events.routed(null);
    const track = new Track(found.path.map(([lon, lat]) => this.local(lon, lat)));
    this.route = { track, s: 0, off: 0, turns: track.turns(), seconds: found.seconds };
    this.ribbon.paint("#2f9bff");
    this.ribbon.hide();
    const end = track.spot(track.length);
    this.pin.move(end.x, end.y);
    this.events.routed(this.sketch(track, found.seconds));
    // Yola çıkmadan önce araba rotanın başında, gidiş yönüne bakar.
    if (!this.parked || !this.landed || track.length < 40) return;
    const p = track.spot(8);
    const angle = track.heading(10, 6);
    const { aside, z } = this.lane(p.x, p.y, angle);
    this.motion.place(p.x + Math.sin(angle) * aside, p.y - Math.cos(angle) * aside, angle, z);
    this.yaw = angle;
    this.safe = { x: this.motion.x, y: this.motion.y, heading: angle };
  }
  /** Yolun kuşbakışı çizgisi, yüz birimlik kareye ortalanmış. */
  private sketch(track: Track, seconds: number): Sketch {
    const points = Array.from({ length: 91 }, (_, i) => track.spot((track.length * i) / 90));
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = 100 / Math.max(x1 - x0, y1 - y0, 1);
    const [px, py] = [(100 - (x1 - x0) * k) / 2, (100 - (y1 - y0) * k) / 2];
    const at = points.map((p): [number, number] => [Number((px + (p.x - x0) * k).toFixed(1)), Number((py + (y1 - p.y) * k).toFixed(1))]);
    return { d: `M${at.map((p) => p.join(" ")).join("L")}`, from: at[0], to: at[90], metres: track.length, seconds };
  }
  /** Uzun yolun sonuna yaklaştırır: varışa bir kilometre kala bırakır. */
  skip() {
    const { route } = this;
    if (!route || route.track.length - route.s < 1600) return;
    const p = route.track.spot(route.track.length - 1000);
    const [lon, lat] = toLngLat(p.x + this.base[0], p.y + this.base[1]);
    this.jump({ lat, lon });
    this.motion.heading = p.angle;
    route.s = route.track.length - 1000;
  }

  /** Vapur için kıyı: çevresine bakar, kara olan yanın tersine itilir. */
  private shore: Surroundings["hits"] = (x, y, _z, r, hit) => {
      const { terrain } = this;
      let [sx, sy, n] = [0, 0, 0];
      for (let k = 0; k < 12; k++) {
        const [cx, cy] = [Math.cos((k / 12) * Math.PI * 2), Math.sin((k / 12) * Math.PI * 2)];
        if (terrain.dry(x + cx * r, y + cy * r)) [sx, sy, n] = [sx + cx, sy + cy, n + 1];
      }
      const l = Math.hypot(sx, sy);
      if (n && l > 0.1) hit(-sx / l, -sy / l, 0.15 + n * 0.05);
  };

  /** Vardiyayı kurar: aracı ilk durağa koyar, durakları ve rayı yerleştirir. */
  async begin(plan: ShiftPlan) {
    this.endShift();
    this.pin.drop(null);
    this.goal = null;
    this.route = null;
    this.ribbon.hide();
    const duty = DUTIES[plan.mode];
    const track = new Track(plan.points.map(([lon, lat]) => this.local(lon, lat)));
    let from = 0;
    const stops: ShiftStop[] = plan.stops.map((st, i) => {
      const [x, y] = this.local(st.lon, st.lat);
      const { s } = i ? track.find(x, y, from + 20, 20000) : track.find(x, y);
      from = s;
      return { name: st.name, x, y, at: s, due: st.due, waiting: st.waiting };
    });
    const first = track.spot(stops[0].at);
    const [lon, lat] = toLngLat(first.x + this.base[0], first.y + this.base[1]);
    const docks = stops.map(({ x, y }) => ({ x, y }));
    this.job = { plan, shift: new Shift(duty.ground, stops), track, stops, docks };
    this.along = stops[0].at;
    this.rate = 1;

    let level = (_s: number) => 0;
    if (duty.rail && !duty.rail.air) {
      const step = 40;
      const points = Array.from({ length: Math.ceil(track.length / step) + 1 }, (_, i) => {
        const p = track.spot(Math.min(track.length, i * step));
        const [lo, la] = toLngLat(p.x + this.base[0], p.y + this.base[1]);
        return { lat: la, lon: lo };
      });
      const waited = await Promise.race([this.ask<("open" | "under" | "bridge")[]>({ what: "surface", points }), new Promise<null>((ok) => setTimeout(ok, 7000, null))]);
      const galata = DECKS.find((d) => d.id === "galata-koprusu")!;
      const [hx, hy] = toWorld(HALIC.lon, HALIC.lat);
      const kinds = points.map(({ lat: la, lon: lo }, i) => {
        const [gx, gy] = toWorld(lo, la);
        // Tramvay Galata'yı arabalarla aynı tabliyeden, metro Haliç'i kendi köprüsünden geçer.
        const deck = plan.mode === "tram" ? lift(galata, gx, gy) : 0;
        if (deck > 0) return deck + 0.34;
        if (plan.mode === "metro" && Math.hypot(gx - hx, gy - hy) < 260) return HALIC.deck;
        const kind = waited?.[i] ?? (duty.under ? "under" : "open");
        return kind === "bridge" ? "open" : kind;
      });
      level = levels(kinds, step);
    } else if (duty.rail) {
      // Teleferik: istasyonda alçak, ortada halat boyunca yüksek
      const [a, b] = [stops[0].at, stops[stops.length - 1].at];
      level = (s) => 4 + Math.sin(Math.PI * Math.min(1, Math.max(0, (s - a) / (b - a)))) * Math.min(46, (b - a) * 0.09);
    }
    if (this.job?.plan !== plan) return;

    this.jump({ lat, lon });
    if (plan.mode === "metrobus") {
      const over = DECKS.filter((d) => d.height > 20);
      this.cable = new Mesh(laneOf(track, Math.max(0, stops[0].at - 160), Math.min(track.length, stops[stops.length - 1].at + 160), 2.3, FACE.busway, (x, y) => over.some((d) => lift(d, x + this.base[0], y + this.base[1]) > 0.03)), this.mat.street);
      this.cable.frustumCulled = false;
      this.cable.renderOrder = 5.5;
      this.town.add(this.cable);
    }
    if (duty.car) {
      this.choose(duty.car);
      if (plan.mode !== "metrobus") this.tint(plan.mode === "dolmus" ? "#f2b705" : this.spec.paints[0]);
    } else this.board(plan, track, level, stops);
    this.sound?.become(duty.voice);
    this.halts.build(this.haltsOf(plan, track, level, stops, docks), plan.color, plan.ink);
    this.placeAtStart();
  }

  private greeting: (() => void)[] = [];
  /** Işınlanılan yerin sokakları inene kadar bekler. */
  arrival(): Promise<void> {
    return this.landed ? Promise.resolve() : new Promise((ok) => this.greeting.push(ok));
  }
  /** Görevde sıradaki durağın adı. */
  get upcoming(): string | null {
    return this.job?.shift.stop.name ?? null;
  }

  /** Raylı araç, teleferik ya da vapur. */
  private board(plan: ShiftPlan, track: Track, level: (s: number) => number, stops: ShiftStop[]) {
    const duty = DUTIES[plan.mode];
    this.strip();
    const size = duty.rail ? { length: duty.rail.cars[0], width: duty.rail.width, height: duty.rail.height } : { length: duty.boat!.length, width: duty.boat!.width, height: duty.boat!.height };
    this.spec = { ...CARS[0], ...size, base: size.length * 0.6, wheel: 0.4, sway: duty.rail ? 0.18 : 0.5 };
    this.tint(plan.mode === "ferry" ? "#1f3f63" : plan.mode === "cable" ? plan.color : plan.mode === "tram" || plan.mode === "metro" || plan.mode === "train" ? "#eef1f2" : plan.color);
    this.blob.scale.set(size.length * 1.05, size.width * 1.25, 1);
    if (duty.rail) {
      const total = duty.rail.cars.reduce((sum, l) => sum + l, 0);
      const last = stops[stops.length - 1].at + total / 2 + 24;
      this.rail = new RailMotion(duty.rail, track, level, stops[0].at + total / 2, last);
      this.motion = this.rail;
      this.boat = null;
      railCars(plan.mode).forEach((g, i) => {
        const mesh = new Mesh(g, this.mat.self);
        if (!i) return void this.body.add(mesh);
        const node = new Group();
        node.add(mesh);
        this.scene.add(node);
        this.wagons.push(node);
      });
      if (duty.rail.air) {
        this.cable = new Mesh(cableway(track, level, stops[0].at - 4, stops[stops.length - 1].at + 4), this.mat.car);
        this.scene.add(this.cable);
      } else {
        this.tunnel = new Tunnel(this.uniforms, track, level, stops.map(({ at, name }) => ({ at, name })), total + 14, plan.color, plan.ink, last);
        this.scene.add(this.tunnel.group);
      }
      this.cat.position.set(plan.mode === "cable" ? 0 : 3, 0, size.height);
    } else {
      this.boat = new BoatMotion(duty.boat!);
      this.motion = this.boat;
      this.rail = null;
      this.body.add(new Mesh(ferryBody(), this.mat.self));
      this.cat.position.set(7.4, 0, 12.45);
    }
  }

  private haltsOf(plan: ShiftPlan, track: Track, level: (s: number) => number, stops: ShiftStop[], docks: { x: number; y: number }[]): Halt[] {
    const duty = DUTIES[plan.mode];
    const total = duty.rail?.cars.reduce((sum, l) => sum + l, 0) ?? 0;
    return stops.map((st, i) => {
      const p = track.spot(st.at);
      const angle = track.heading(st.at, 5);
      const z = level(st.at);
      if (duty.ground === "sea") return { name: st.name, x: docks[i].x, y: docks[i].y, z: 0, angle, aside: 0, waiting: st.waiting, kind: "sea", long: 34 };
      const kind = duty.ground === "road" ? "road" : duty.ground === "air" ? "air" : z < -6 ? "tunnel" : "rail";
      return { name: st.name, x: p.x, y: p.y, z: kind === "road" ? 0 : z, angle, aside: kind === "road" ? 4.6 : 1.75, waiting: st.waiting, kind, long: kind === "road" ? 17 : total + 12 };
    });
  }

  /** Karolar inince: yolun gerçek genişliği ve iskelenin suyu bilinir, duraklar yerine oturur. */
  private placeAtStart() {
    const { job } = this;
    if (!job) return;
    const { track, stops, plan } = job;
    const duty = DUTIES[plan.mode];
    const p = track.spot(stops[0].at);
    const angle = track.heading(stops[0].at + 3, 5);
    if (duty.ground === "road") {
      const { aside, z } = this.lane(p.x, p.y, angle);
      this.motion.place(p.x + Math.sin(angle) * aside, p.y - Math.cos(angle) * aside, angle, z);
      if (this.tail) this.tail.heading = angle;
    } else if (duty.ground === "sea") {
      const toward = track.heading(stops[0].at + 60, 40);
      const d = job.docks[0];
      this.motion.place(d.x + Math.cos(toward) * 26, d.y + Math.sin(toward) * 26, toward);
      this.wake.clear();
    }
    this.yaw = this.motion.heading;
    this.safe = { x: this.motion.x, y: this.motion.y, heading: this.motion.heading };
  }
  private fitted = new Set<number>();
  /** Yakına gelen durakları gerçek kaldırıma ve suya oturtur. */
  private fitHalts() {
    const { job, terrain } = this;
    if (!job) return;
    const duty = DUTIES[job.plan.mode];
    if (duty.ground !== "road" && duty.ground !== "sea") return;
    job.stops.forEach((st, i) => {
      if (this.fitted.has(i) || Math.hypot(st.x - this.motion.x, st.y - this.motion.y) > 420) return;
      const p = job.track.spot(st.at);
      const angle = job.track.heading(st.at, 5);
      if (duty.ground === "road") {
        if (!terrain.roads(p.x, p.y, 5).length) return;
        const { curb, z } = this.lane(p.x, p.y, angle);
        const out = curb + 1.5;
        this.halts.settle(i, p.x, p.y, z || terrain.kerb(p.x + Math.sin(angle) * out, p.y - Math.cos(angle) * out), angle, curb + 0.5);
      } else {
        // İskele kıyıda durur: durağın çevresinde denize en yakın yer ve denizin yönü aranır.
        let best: { x: number; y: number; d: number } | null = null;
        for (let ring = 0; ring < 260 && !best; ring += 6)
          for (let k = 0; k < 28; k++) {
            const [x, y] = [st.x + Math.cos((k / 28) * 6.2832) * ring, st.y + Math.sin((k / 28) * 6.2832) * ring];
            if (terrain.wet(x, y)) {
              best = { x, y, d: ring };
              break;
            }
          }
        if (!best) return;
        let [ox, oy] = [0, 0];
        for (let k = 0; k < 24; k++) for (const far of [14, 30, 55]) {
          const [cx, cy] = [Math.cos((k / 24) * 6.2832), Math.sin((k / 24) * 6.2832)];
          if (terrain.wet(best.x + cx * far, best.y + cy * far)) [ox, oy] = [ox + cx, oy + cy];
        }
        const out = Math.atan2(oy, ox);
        // Rıhtım denize bakar; vapur ona yandan yanaşır.
        this.halts.settle(i, best.x + Math.cos(out) * 3, best.y + Math.sin(out) * 3, 0, out - Math.PI / 2, 0);
        job.docks[i] = { x: best.x + Math.cos(out) * 15, y: best.y + Math.sin(out) * 15 };
        if (i === 0 && job.shift.phase === "start") {
          const a = out - Math.PI / 2;
          const onward = Math.cos(job.track.heading(st.at + 80, 60) - a) >= 0 ? a : a + Math.PI;
          this.motion.place(job.docks[0].x, job.docks[0].y, onward);
          this.yaw = onward;
        }
      }
      this.fitted.add(i);
      this.dressed.x = Infinity;
    });
  }

  /**
   * Güzergâhtaki bu noktadan gerçek yolun sağ şeridine olan pay, yolun yarı genişliği ve yüksekliği. Tarifedeki
   * çizgi yoldan birkaç metre kayık olabilir; bu yüzden pay çizgiden değil yolun kendi ekseninden ölçülür.
   */
  private lane = (x: number, y: number, angle: number): { aside: number; curb: number; z: number } => {
    const roads = this.terrain.roads(x, y, 5).map((s) => ({ s, p: this.terrain.point(s) }));
    const { s, p } = roads.find((r) => Math.abs(Math.cos(r.p.angle - angle)) > 0.8 && (!r.s.info.oneway || Math.cos(r.p.angle - angle) > 0)) ?? roads.find((r) => r.s.d < r.s.info.half) ?? {};
    if (!s || !p) return { aside: 0, curb: 4, z: 0 };
    const center = (p.x - x) * Math.sin(angle) - (p.y - y) * Math.cos(angle);
    // Tek yönde çift şerit varsa orta, çizginin üstüdür: sağdaki şeridin ortası gösterilir.
    return { aside: center + (s.info.oneway ? (s.info.lanes > 1 && s.info.lanes % 2 === 0 ? s.info.half / s.info.lanes : 0) : Math.max(0.3, Math.min(s.info.half * 0.5, 2.6, s.info.half - this.spec.width / 2 - 0.9))), curb: center + s.info.half, z: this.terrain.deck(s, x, y) };
  };

  endShift() {
    if (!this.job) return;
    this.job = null;
    this.fitted.clear();
    this.halts.clear();
    this.ribbon.hide();
    this.wake.clear();
    this.tunnel?.dispose();
    this.tunnel = null;
    if (this.cable) {
      this.cable.removeFromParent();
      this.cable.geometry.dispose();
      this.cable = null;
    }
    this.rate = 1;
    if (this.motion !== this.car) {
      const { x, y } = this.motion;
      this.car.place(x, y, this.motion.heading);
      this.choose("taksi");
    }
  }
  tint(paint: string) {
    const { r, g, b } = raw(paint);
    this.mat.self.uniforms.uPaint.value.set(r, g, b);
  }
  nextView(): View {
    this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length];
    // Trenin ve vapurun ön bakışı zaten kaptanındır.
    if (this.view === "cockpit" && this.motion !== this.car) this.view = "far";
    return this.view;
  }
  /** Basılı tutuldukça kamera arabanın önünden arkaya bakar. */
  behind = false;
  /** Sürükleyerek etrafa bakma, radyan. */
  look(dx: number, dy: number) {
    this.lookYaw = wrap(this.lookYaw - dx);
    this.lookPitch = Math.min(0.75, Math.max(-0.12, this.lookPitch + dy));
    this.looked = this.time;
    this.whirl = 0;
  }
  /** Parmak hızla kalktıysa dönüş biraz daha sürer; radyan/s. */
  fling(pace: number) {
    this.whirl = Math.min(7, Math.max(-7, pace));
  }
  private whirl = 0;
  /** Başka bir semte ışınlanır; orada yol yoksa Karaköy'e. */
  jump(at: { lat: number; lon: number }) {
    const [x, y] = toWorld(at.lon, at.lat);
    this.motion.place(x - this.base[0], y - this.base[1], this.motion.heading);
    this.landed = this.around = false;
  }
  /** En yakın yola, yolun yönünde. */
  rescue() {
    const { x, y } = this.motion;
    this.settle(x, y, this.motion.heading);
  }
  /** Yakından uzağa gidilebilecek yapılar. */
  sights(): { place: Landmark; distance: number; r: number }[] {
    const { x, y } = this.motion;
    return this.monuments
      .filter((m) => !m.place.id.includes("ada") && m.place.id !== "kiz-kulesi")
      .map((m) => ({ place: m.place, distance: Math.hypot(m.x - x, m.y - y), r: m.r + 45 }))
      .sort((a, b) => a.distance - b.distance);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.quiet);
    this.workers.forEach((w) => w.terminate());
    this.road.terminate();
    this.endShift();
    this.halts.dispose();
    this.ribbon.dispose();
    this.wake.dispose();
    this.pin.dispose();
    this.sound?.stop();
    this.traffic.dispose();
    this.signs.dispose();
    this.fronts.dispose();
    this.street.dispose();
    this.scene.traverse((node) => (node as Mesh).geometry?.dispose());
    for (const m of [...this.materials, this.stone, this.cables, this.cat.material as MeshLambertMaterial, this.sky.material]) m.dispose();
    this.glow.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // --- Karolar ----------------------------------------------------------------------

  private settle(x: number, y: number, heading: number | null): boolean {
    const road = this.terrain.nearest(x, y, 3, 700) ?? this.terrain.nearest(x, y, 2, 1400);
    if (!road) return false;
    let { angle } = road;
    if (!road.info.oneway && heading !== null && Math.cos(angle - heading) < 0) angle += Math.PI;
    // Sağ şeritte durur.
    const lane = road.info.oneway ? 0 : Math.min(road.info.half * 0.5, 2.4);
    const [px, py] = [road.x + Math.sin(angle) * lane, road.y - Math.cos(angle) * lane];
    this.motion.place(px, py, angle);
    this.safe = { x: px, y: py, heading: angle };
    this.yaw = angle;
    this.sunk = 0;
    this.far = 1;
    this.dressed.x = Infinity;
    return true;
  }

  private stream() {
    if (!this.url) return;
    const { x, y, vx, vy } = this.motion;
    const tier = TIERS[this.tier];
    // Hızlı giderken karo, varmadan önce istenir.
    const [ax, ay] = [x + vx * 5, y + vy * 5];
    const n = 2 ** Z;
    const size = 1 / n / ORIGIN.unit;
    const corner = (tx: number, ty: number): [number, number] => [(tx / n - ORIGIN.x) / ORIGIN.unit - this.base[0], (ORIGIN.y - ty / n) / ORIGIN.unit - this.base[1]];
    const most = Math.max(tier.far, tier.reach + 200);
    const [cx, cy] = [(ORIGIN.x + (ax + this.base[0]) * ORIGIN.unit) * n, (ORIGIN.y - (ay + this.base[1]) * ORIGIN.unit) * n];
    const span = Math.ceil(most / size);
    const wanted: (Job & { d: number })[] = [];
    for (let tx = Math.floor(cx) - span; tx <= Math.floor(cx) + span; tx++)
      for (let ty = Math.floor(cy) - span; ty <= Math.floor(cy) + span; ty++) {
        const [qx, qy] = corner(tx, ty);
        const away = (px: number, py: number) => Math.hypot(Math.max(qx - px, 0, px - qx - size), Math.max(py - qy, 0, qy - size - py));
        const d = Math.min(away(x, y), away(ax, ay));
        if (d < most) wanted.push({ key: `${tx}/${ty}`, x: tx, y: ty, d, detail: d < tier.reach + 120 });
      }
    wanted.sort((a, b) => a.d - b.d);
    const keep = new Map(wanted.map((t) => [t.key, t]));
    this.around = wanted.every((t) => t.d > 420 || !t.detail || this.loaded.get(t.key)?.detail || this.failures.has(t.key));
    for (const [key, tile] of this.loaded) {
      const [qx, qy] = tile.corner;
      const d = Math.hypot(Math.max(qx - x, 0, x - qx - size), Math.max(y - qy, 0, qy - size - y));
      if (!keep.has(key) && d > most + 500) this.drop(key);
    }
    for (const t of wanted) {
      if (!this.idle.length) return;
      const have = this.loaded.get(t.key);
      if ((have && (have.detail || !t.detail)) || this.asked.has(t.key) || (this.failures.get(t.key) ?? 0) > this.time) continue;
      this.asked.set(t.key, t.detail);
      const id = ++this.jobs;
      const near = LANDMARKS.filter((l) => l.clear).map((l): [number, number, number] => {
        const [lx, ly] = toWorld(l.lon, l.lat);
        return [lx - this.base[0], ly - this.base[1], l.clear!];
      });
      const job: GroundJob = {
        id, url: this.url, z: Z, x: t.x, y: t.y, base: this.base, cleared: near, detail: t.detail, trees: this.phone ? 700 : 1500, home: new URL("./", document.baseURI).href,
        origin: { x: ORIGIN.x + this.base[0] * ORIGIN.unit, y: ORIGIN.y - this.base[1] * ORIGIN.unit, unit: ORIGIN.unit },
      }; // prettier-ignore
      this.waiting.set(id, (tile) => {
        this.asked.delete(t.key);
        if (tile) this.raise(t.key, tile, t.detail);
        else {
          this.failures.set(t.key, this.time + 8);
          if (!this.loaded.size && ++this.lost > 5) this.events.failed();
        }
      });
      this.idle.pop()!.postMessage(job);
    }
  }
  private lost = 0;
  /** Yakındaki karoların hepsi indi mi. */
  private around = false;

  private geometry(b: Block): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(b.position, 3));
    g.setAttribute("aNormal", new BufferAttribute(b.normal, 4, true));
    g.setAttribute("aUv", new BufferAttribute(b.uv, 2));
    g.setAttribute("aTint", new BufferAttribute(b.tint, 4, true));
    g.setAttribute("aHome", new BufferAttribute(b.home, 2));
    g.setIndex(new BufferAttribute(b.index, 1));
    return g;
  }

  private drop(key: string) {
    const tile = this.loaded.get(key);
    if (!tile) return;
    for (const node of [...tile.nodes, ...tile.chunks.map((c) => c.node)]) {
      node?.traverse((o) => (o as Mesh).geometry?.dispose());
      node?.removeFromParent();
    }
    this.loaded.delete(key);
    this.terrain.tiles.delete(key);
  }

  private raise(key: string, tile: GroundTile, detail: boolean) {
    this.drop(key);
    const { corner, size } = tile;
    const nodes: Object3D[] = [];
    const add = (g: BufferGeometry, material: ShaderMaterial, order: number, bounds: Sphere) => {
      g.boundingSphere = bounds;
      const mesh = new Mesh(g, material);
      mesh.position.set(corner[0], corner[1], 0);
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.town.add(mesh);
      nodes.push(mesh);
    };
    const whole = new Sphere(new Vector3(size / 2, -size / 2, 30), size * 0.76);
    if (tile.far) add(this.geometry(tile.far), this.mat.distant, 0, whole);

    if (tile.water.index.length) {
      const g = new BufferGeometry();
      const at = new Float32Array((tile.water.position.length / 2) * 3);
      for (let i = 0; i < at.length / 3; i++) at.set([tile.water.position[i * 2], tile.water.position[i * 2 + 1], 0], i * 3);
      g.setAttribute("position", new BufferAttribute(at, 3));
      g.setIndex(new BufferAttribute(tile.water.index, 1));
      add(g, this.mat.sea, -13, whole);
    }
    if (detail) {
      if (tile.water.shoreIndex.length) {
        const g = new BufferGeometry();
        const { shore } = tile.water;
        const n = shore.length / 6;
        const [at, inward, edge] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 2)];
        for (let i = 0; i < n; i++) {
          at.set([shore[i * 6], shore[i * 6 + 1], 0], i * 3);
          inward.set(shore.subarray(i * 6 + 2, i * 6 + 4), i * 2);
          edge.set(shore.subarray(i * 6 + 4, i * 6 + 6), i * 2);
        }
        g.setAttribute("position", new BufferAttribute(at, 3));
        g.setAttribute("aIn", new BufferAttribute(inward, 2));
        g.setAttribute("aEdge", new BufferAttribute(edge, 2));
        g.setIndex(new BufferAttribute(tile.water.shoreIndex, 1));
        add(g, this.mat.quay, 0, whole);
      }
      const strip = (s: GroundTile["strip"], index: Uint32Array, share?: BufferGeometry) => {
        const g = new BufferGeometry();
        if (share) for (const name of ["position", "aRoad", "aRoom"]) g.setAttribute(name, share.getAttribute(name));
        else {
          g.setAttribute("position", new BufferAttribute(s.position, 3));
          g.setAttribute("aRoad", new BufferAttribute(s.road, 4));
          g.setAttribute("aRoom", new BufferAttribute(s.room, 2));
        }
        g.setIndex(new BufferAttribute(index, 1));
        return g;
      };
      const green = strip(tile.strip, tile.green);
      add(green, this.mat.street, -12, whole);
      add(strip(tile.strip, tile.under, green), this.mat.street, -11, whole);
      add(strip(tile.strip, tile.over, green), this.mat.street, -10, whole);
      if (tile.raised.index.length) add(strip(tile.raised, tile.raised.index), this.mat.raised, 0, whole);
      if (tile.pit.index.length) {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(tile.pit.position, 3));
        g.setIndex(new BufferAttribute(tile.pit.index, 1));
        add(g, this.mat.pit, -15, whole);
      }
      if (tile.guard.index.length) {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(tile.guard.position, 3));
        g.setAttribute("normal", new BufferAttribute(tile.guard.normal, 3));
        g.setIndex(new BufferAttribute(tile.guard.index, 1));
        add(g, this.mat.guard, 0, whole);
      }
      if (tile.edges?.index.length) {
        const g = new BufferGeometry();
        g.setAttribute("position", new BufferAttribute(tile.edges.position, 3));
        g.setAttribute("aEdge", new BufferAttribute(tile.edges.edge, 4));
        g.setAttribute("aFace", new BufferAttribute(tile.edges.normal, 4, true));
        g.setIndex(new BufferAttribute(tile.edges.index, 1));
        add(g, this.mat.edge, 0, whole);
      }
      this.terrain.add(key, tile);
      this.dressed.x = Infinity;
    }
    this.loaded.set(key, {
      detail, nodes, corner, size,
      chunks: tile.chunks.map((data) => ({ at: [corner[0] + data.at[0], corner[1] + data.at[1]], r: data.at[2], data, node: null })),
    }); // prettier-ignore
  }

  /** Binalar yaklaştıkça ekran kartına verilir; karede en çok birkaç parça, takılma olmasın. */
  private unfold(budget: number) {
    const { x, y } = this.motion;
    const { reach, shade } = TIERS[this.tier];
    const ready: { d: number; tile: Loaded; i: number }[] = [];
    for (const tile of this.loaded.values()) {
      tile.chunks.forEach((c, i) => {
        const d = Math.hypot(c.at[0] - x, c.at[1] - y) - c.r;
        if (c.node) {
          c.node.visible = d < reach;
          c.node.children[1].visible = shade > 0 && d < shade;
        } else if (c.data && d < reach) ready.push({ d, tile, i });
      });
    }
    ready.sort((a, b) => a.d - b.d);
    for (const { tile, i } of ready.slice(0, budget)) {
      const c = tile.chunks[i];
      const data = c.data!;
      const node = new Group();
      node.position.set(tile.corner[0], tile.corner[1], 0);
      const g = this.geometry(data);
      const bounds = new Sphere(new Vector3(data.at[0], data.at[1], data.at[3] / 2 + this.hills.at(c.at[0], c.at[1])), Math.hypot(c.r, data.at[3] / 2) + 30);
      g.boundingSphere = bounds;
      const shadow = new Mesh(g, this.mat.houseShade);
      shadow.renderOrder = 3;
      // Gölge binanın dışına uzar; kendi sınırı yerine uzaklıkla açılıp kapanır.
      shadow.frustumCulled = false;
      const skirt = new BufferGeometry();
      const [at, dark] = [new Float32Array(data.skirt.length), new Float32Array(data.skirt.length / 3)];
      for (let k = 0; k < dark.length; k++) {
        at.set([data.skirt[k * 3], data.skirt[k * 3 + 1], 0], k * 3);
        dark[k] = data.skirt[k * 3 + 2];
      }
      skirt.setAttribute("position", new BufferAttribute(at, 3));
      skirt.setAttribute("aDark", new BufferAttribute(dark, 1));
      skirt.setIndex(new BufferAttribute(data.skirtIndex, 1));
      skirt.boundingSphere = bounds;
      const foot = new Mesh(skirt, this.mat.skirt);
      foot.renderOrder = 1;
      node.add(new Mesh(g, this.mat.house), shadow, foot);
      this.town.add(node);
      c.node = node;
      c.data = null;
    }
  }

  /** Simge yapılar uzaktan da görünür; karede en çok biri kurulur. */
  private monumentsNear() {
    const { x, y } = this.motion;
    let next: (typeof this.monuments)[number] | null = null;
    let near = 5200;
    for (const m of this.monuments) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (m.shadow) m.shadow.visible = d < 700 && TIERS[this.tier].shade > 0;
      if (!m.node && d < near) [next, near] = [m, d];
    }
    if (!next) return;
    const { place } = next;
    const node = new Group();
    const deck = DECKS.find((d) => d.id === place.id);
    const span = SPANS.find((s) => s.id === place.id);
    node.position.set(next.x, next.y, 0);
    if (deck) node.position.set(deck.x - this.base[0], deck.y - this.base[1], 0);
    node.rotation.z = ((deck?.turn ?? TURN[place.id] ?? 0) * Math.PI) / 180;
    if (span) {
      // Rampayı yolun kendisi kurar; modelden yalnız orta açıklık, kuleler ve halatlar kalır.
      const { solid, cables } = buildSpan({ ...span, ramp: 1 }, 1, false);
      node.add(new Mesh(solid, this.stone), new Mesh(cables, this.cables));
    } else {
      const mesh = new Mesh(buildLandmark(place), this.stone);
      if (deck) {
        // Yolu biz döşeriz; modelin açık renkli tabanı şeritlerin arasından beyaz yama gibi görünmesin.
        const [at, up, tone] = ["position", "normal", "color"].map((name) => mesh.geometry.getAttribute(name));
        for (let i = 0; i < at.count; i++) if (up.getZ(i) > 0.9 && Math.abs(at.getZ(i) - deck.height) < 1.2) tone.setXYZ(i, 0.2, 0.195, 0.18);
      }
      node.add(mesh);
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!;
      if (!place.fixed) {
        next.shadow = new Mesh(mesh.geometry, this.mat.plainShade);
        next.shadow.renderOrder = 3;
        next.shadow.frustumCulled = false;
        node.add(next.shadow);
      }
      if (box.max.z > 1) this.terrain.footings.push(footprint(mesh.geometry.getAttribute("position").array, node.position.x, node.position.y, node.rotation.z));
    }
    node.traverse((o) => (o.frustumCulled = false));
    this.town.add(node);
    next.node = node;
  }

  /** Araziye çizerken oturan nesnenin kutusu düz zemindedir; tepede yanlışlıkla görünmez sayılmasın. */
  private uncull() {
    for (const group of [this.frame, this.halts.group, this.blob, this.wake.mesh, ...this.wagons]) group.traverse((o) => (o.frustumCulled = false));
  }

  /** Ağaç, lamba ve park etmiş arabalar yalnız yakında durur. */
  private dress() {
    const { x, y } = this.motion;
    if (Math.hypot(x - this.dressed.x, y - this.dressed.y) < 22 && this.time - this.dressed.at < 6) return;
    this.dressed = { x, y, at: this.time };
    const tier = TIERS[this.tier];
    const m = new Matrix4();
    const trees: [number, number, number, number, number][] = [];
    const lamps: [number, number, number, number, number][] = [];
    const [leaf, glow] = [this.phone ? 260 : 430, this.phone ? 600 : 1000];
    for (const { tile } of this.terrain.tiles.values()) {
      const [cx, cy] = tile.corner;
      if (x < cx - glow || x > cx + tile.size + glow || y > cy + glow || y < cy - tile.size - glow) continue;
      for (let i = 0; i < tile.trees.length; i += 4) {
        const d = Math.hypot(tile.trees[i] + cx - x, tile.trees[i + 1] + cy - y);
        if (d < leaf && !this.halts.covers(tile.trees[i] + cx, tile.trees[i + 1] + cy)) trees.push([d, tile.trees[i] + cx, tile.trees[i + 1] + cy, tile.trees[i + 2], tile.trees[i + 3]]);
      }
      for (let i = 0; i < tile.lamps.length; i += 4) {
        const d = Math.hypot(tile.lamps[i] + cx - x, tile.lamps[i + 1] + cy - y);
        if (d < glow && !this.halts.covers(tile.lamps[i] + cx, tile.lamps[i + 1] + cy)) lamps.push([d, tile.lamps[i] + cx, tile.lamps[i + 1] + cy, tile.lamps[i + 2], tile.lamps[i + 3]]);
      }
    }
    trees.sort((a, b) => a[0] - b[0]);
    lamps.sort((a, b) => a[0] - b[0]);
    for (const list of [...this.trees, ...this.treeShades]) list.count = 0;
    for (const [d, tx, ty, size, kind] of trees.slice(0, tier.trees)) {
      m.makeRotationZ(tx * 7.3).scale({ x: size, y: size, z: size * (0.92 + ((ty * 13.7) % 0.2)) } as never).setPosition(tx, ty, 0);
      const k = kind ? 1 : 0;
      this.trees[k].setMatrixAt(this.trees[k].count++, m);
      if (tier.shade && d < tier.shade) this.treeShades[k].setMatrixAt(this.treeShades[k].count++, m);
    }
    const bulbs = this.bulbs.geometry.getAttribute("position") as BufferAttribute;
    this.lamps.count = this.pools.count = 0;
    let n = 0;
    lamps.forEach(([, lx, ly, z, a], i) => {
      const [bx, by] = [lx + Math.cos(a) * 1.85, ly + Math.sin(a) * 1.85];
      if (i < tier.lamps) {
        this.lamps.setMatrixAt(this.lamps.count++, m.makeRotationZ(a).setPosition(lx, ly, z));
        this.pools.setMatrixAt(this.pools.count++, m.makeScale(25, 25, 1).setPosition(bx, by, z + 0.17));
      }
      if (n < bulbs.count) bulbs.setXYZ(n++, bx, by, z + 7.6);
    });
    this.bulbs.geometry.setDrawRange(0, n);
    bulbs.needsUpdate = true;
    for (const mesh of [...this.trees, ...this.treeShades, this.lamps, this.pools]) mesh.instanceMatrix.needsUpdate = true;
    this.signs.gather(this.terrain, x, y, this.phone ? 70 : 110);
    for (const { tile } of this.terrain.tiles.values()) {
      const [u, v] = [x - tile.corner[0], tile.corner[1] - y];
      if (u >= 0 && v >= 0 && u < tile.size && v < tile.size) {
        // Semt değişince boş yerin hâli yavaşça değişir.
        const [garden, town] = tile.dressed ? GROUND[styleAt(x + this.base[0], y + this.base[1])] : [0, 0];
        const k = this.uniforms.uGarden.value < 0 ? 1 : 0.35;
        this.uniforms.uGarden.value = Math.max(0, this.uniforms.uGarden.value) + (garden - Math.max(0, this.uniforms.uGarden.value)) * k;
        this.uniforms.uTown.value += (town - this.uniforms.uTown.value) * k;
      }
    }
    const fronts = this.phone ? 110 : 200;
    this.mat.front.uniforms.uFront.value = fronts;
    this.fronts.gather(this.terrain, x, y, fronts);
    this.street.gather(this.terrain, x, y, this.phone ? 110 : 190, (px, py) => this.halts.covers(px, py));
    this.traffic.park(this.terrain, x, y, this.phone ? 130 : 210, (px, py) => this.halts.covers(px, py));
    this.traffic.most = tier.traffic;
    this.uncull();
  }

  // --- Kare -------------------------------------------------------------------------

  private resize = () => {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    const k = Math.min(devicePixelRatio, this.phone ? 1.8 : 2) * this.scale;
    this.renderer.setSize(Math.round(w * k), Math.round(h * k), false);
    this.camera.aspect = w / h;
    this.uniforms.uScale.value = this.renderer.domElement.height;
    this.uniforms.uSize.value = this.renderer.domElement.height * 1.5;
  };

  /** Kareler gecikiyorsa çözünürlük, o da yetmezse görüş uzaklığı düşer; rahatlayınca geri gelir. */
  private pace(ms: number) {
    if (document.hidden || ms > 250) return;
    this.beats.push(ms);
    if (this.beats.length < 40) return;
    const typical = [...this.beats].sort((a, b) => a - b)[24];
    this.beats.length = 0;
    if (typical > this.slow) {
      this.settledAt = this.time;
      this.before30 ??= { scale: this.scale, tier: this.tier, tries: 0 };
      // Düşük güç kipinde ekran 30 karede sabittir: kısmak işe yaramıyorsa görüntü geri verilir.
      if (Math.abs(typical - 33.3) < 1.2 && ++this.before30.tries > 3) {
        [this.scale, this.tier, this.slow] = [this.before30.scale, this.before30.tier, 36];
        return this.resize();
      }
      if (this.scale > 0.62) {
        this.ceiling = this.scale;
        this.scale = Math.max(0.6, this.scale * (typical > 28 ? 0.78 : 0.88));
        this.resize();
      } else if (this.tier > 0) {
        this.tier--;
        this.dressed.x = Infinity;
      }
      return;
    }
    this.before30 = null;
    if (this.time - this.settledAt > 9 && this.scale < 1 && this.scale * 1.1 < this.ceiling) {
      this.settledAt = this.time;
      this.scale = Math.min(1, this.scale * 1.1);
      this.resize();
    } else if (this.time - this.settledAt > 45) {
      // Tek seferlik bir takılma yüzünden hep bulanık kalmasın.
      this.settledAt = this.time;
      this.ceiling = 1.2;
    }
  }

  /** Ekranın kare süresi (sn) ve gerçek zamana borç; sarsıntısız akış için süre yumuşatılır, borç sonraki karelere yayılır. */
  private beat = 1 / 60;
  private debt = 0;
  private loop = (stamp: number) => {
    this.raf = requestAnimationFrame(this.loop);
    // Saat, kodun çalıştığı an değil karenin ekrana gideceği andır; yoksa her şey birkaç santim ileri geri titrer.
    const gap = Math.max(0, stamp - this.last);
    this.last = stamp;
    const real = Math.min(0.06, gap / 1000);
    this.beat += (real - this.beat) * (Math.abs(real - this.beat) > this.beat * 0.6 ? 0.5 : 0.08);
    this.debt = Math.max(-0.03, Math.min(0.03, this.debt + real - this.beat));
    const dt = Math.max(0, Math.min(0.06, this.beat + this.debt * 0.1));
    this.debt -= dt - this.beat;
    this.time += dt;
    this.before();
    this.stream();
    if (!this.terrain.tiles.size) return;
    // Çevredeki sokakların tamamı inmeden yerleşilmez; yoksa uzak bir caddeye düşülür.
    const level = this.hills.near(this.motion.x, this.motion.y);
    if (!this.landed && (!this.around || !level)) return;
    if (!this.landed) {
      const { x, y } = this.motion;
      if (this.job) this.placeAtStart();
      else if (!this.settle(x, y, null)) {
        // Denizin ortası: çevredeki karolar inene kadar beklenir, yol yine yoksa Karaköy'e gidilir.
        if (this.asked.size) return;
        if (this.lostAt !== this.jobs) return void (this.lostAt = this.jobs);
        const [hx, hy] = toWorld(...HARBOUR);
        return this.motion.place(hx - this.base[0], hy - this.base[1], 0);
      }
      this.landed = true;
      for (const ok of this.greeting.splice(0)) ok();
      for (let i = 0; i < 12; i++) this.monumentsNear();
      this.unfold(30);
    }
    this.unfold(this.started ? 2 : 6);
    this.monumentsNear();
    this.dress();
    this.signs.write();
    this.fitHalts();
    if (this.landed && !this.greeted && [...this.loaded.values()].some((t) => t.chunks.some((c) => c.node))) {
      this.greeted = true;
      this.events.ready();
    }
    if (!this.paused) this.drive(dt);
    this.aim(dt);
    this.paint(dt);
    this.pace(gap);
    if (this.time - this.told > 0.1) this.tell();
  };
  private landed = false;
  /** Yol bulunamadığında kaç karo istenmişti; yeni istek çıkmıyorsa orada yol yoktur. */
  private lostAt = -1;
  private greeted = false;

  private drive(dt: number) {
    const { motion, terrain, traffic } = this;
    const { job, boat } = this;
    // Kapılar açıkken araç kıpırdamaz; vapur ağır ağır durulur.
    const locked = !this.started || this.sunk > 0 || !!(job && job.shift.phase !== "drive");
    const still: Pedals = { gas: 0, brake: 0, steer: 0, hand: !boat };
    this.waking = Math.max(0, this.waking - dt);
    const pedals = locked || this.waking ? still : this.pedals;
    if (boat && locked) [motion.vx, motion.vy, motion.spin] = [motion.vx * (1 - dt * 1.4), motion.vy * (1 - dt * 1.4), motion.spin * (1 - dt)];
    const wet = this.uniforms.uWet.value;
    const slick = 1 - wet * 0.2 - this.uniforms.uSnow.value * 0.38;
    const around: Surroundings = {
      floor: (x, y, z) => {
        const f = terrain.floor(x, y, z);
        return { z: f.z, paved: f.paved || (job?.plan.mode === "metrobus" && job.track.find(x, y, this.along, 200).d < 3.4), grip: slick, rough: f.rough };
      },
      slope: boat ? undefined : (x, y) => this.hills.slope(x, y),
      hits: boat
        ? this.shore
        : (x, y, z, r, hit) => {
            terrain.hits(x, y, z, r, hit);
            // Trafikteki araba duvar değildir: ağır araç onu önüne katar.
            traffic.hits(x, y, z, r, hit);
          },
    };
    motion.crash = this.car.bump = 0;
    const fast = motion === this.car ? 1 : this.rate;
    const n = Math.max(1, Math.ceil(dt * 120 * (boat ? 0.5 : 1)) * fast);
    for (let i = 0; i < n; i++) motion.step((dt * fast) / n, pedals, around);
    if (motion.crash > 1.5) {
      this.sound?.thump(motion.crash);
      if (!this.calm) {
        this.shake = Math.min(1, this.shake + motion.crash * 0.035);
        // Kamera darbenin geldiği yana savrulur, yay geri çeker.
        const at = motion.heading + (motion.crashAt ?? 0);
        const push = Math.min(1, motion.crash / 14) * 4.6;
        this.jolt.vx += Math.cos(at) * push;
        this.jolt.vy += Math.sin(at) * push;
        this.cockpit?.jolt(motion.crash, motion.crashAt ?? 0);
      }
      if (motion.crash > 6) for (let i = 0; i < 6; i++) this.puffs.add(motion.x + (Math.random() - 0.5) * 2, motion.y + (Math.random() - 0.5) * 2, motion.z + 0.6, 1.1, 0.3);
    }
    if (motion === this.car) {
      const { car } = this;
      if (car.bump > 0.45 && this.time - this.bumped > 0.16) {
        this.bumped = this.time;
        this.sound?.thump(Math.min(2.4, car.bump));
      }
      if (car.scrape > 1.5 && this.time - this.scraped > 0.07) {
        this.scraped = this.time;
        this.sound?.scrape(car.scrape);
      }
    }
    const hour = (this.hour ?? clock.now()) / 3600;
    const busy = hour < 6 ? 0.35 : hour < 7 || hour > 22 ? 0.6 : 1;
    // Yolun ortasından giden tramvay önündekini iter; metro ve vapur trafiğe karışmaz.
    if (this.rail && motion.z > -2 && !this.rail.spec.air) traffic.hits(motion.x + Math.cos(motion.heading) * 5, motion.y + Math.sin(motion.heading) * 5, motion.z, this.spec.width / 2 + 0.3, () => {});
    this.street.night = hour < 5.5;
    if (!this.rail && !boat && this.started) {
      const fell = this.street.knock({ x: motion.x, y: motion.y, z: motion.z, heading: motion.heading, speed: motion.speed, length: this.spec.length, width: this.spec.width });
      if (fell) {
        this.sound?.thump(1.4 + Math.min(3, motion.speed * 0.12));
        [motion.vx, motion.vy] = [motion.vx * 0.965, motion.vy * 0.965];
      }
    }
    this.street.update(dt, this.time);
    [traffic.night, traffic.time] = [this.street.night, this.time];
    traffic.step(dt, terrain, { x: motion.x, y: motion.y, z: motion.z, heading: motion.heading, speed: motion.speed, length: this.spec.length, width: this.spec.width }, busy);

    // Deniz: araba batar, son güvenli yolda yeniden doğar.
    if (motion !== this.car) this.sunk = 0;
    else if (this.sunk) {
      this.sunk += dt;
      motion.vx *= 1 - dt * 3;
      motion.vy *= 1 - dt * 3;
      if (this.sunk > 1.9) {
        const { x, y, heading } = this.safe;
        motion.place(x, y, heading);
        this.yaw = heading;
        this.sunk = 0;
      }
    } else if (motion.z < 0.5 && !motion.paved && terrain.wet(motion.x, motion.y)) {
      this.sunk = 0.01;
      this.sound?.splash();
      for (let i = 0; i < 26; i++) this.puffs.add(motion.x + (Math.random() - 0.5) * 5, motion.y + (Math.random() - 0.5) * 5, 0.4 + Math.random() * 2, 1.6, 0);
    } else if (motion.paved && motion.z < 0.5 && motion.speed > 2 && Math.hypot(motion.x - this.safe.x, motion.y - this.safe.y) > 25) this.safe = { x: motion.x, y: motion.y, heading: motion.heading };

    this.pose(dt);
this.sound?.update({ on: alive.get().sound && !document.hidden && !this.sunk, rpm: motion.rpm, load: motion.load, gear: motion.gear, speed: motion.speed, slip: motion.slip, paved: motion.paved, braking: pedals.brake > 0.1 });

    this.follow(dt);
    if (job) this.duty(dt * fast);
  }

  /** Rotada ilerleme: sapılırsa yenisi aranır, sonuna gelinince varılır. */
  private follow(dt: number) {
    const { route, goal, motion } = this;
    if (!goal) return;
    const [gx, gy] = this.local(goal.lon, goal.lat);
    const away = Math.hypot(gx - motion.x, gy - motion.y);
    if (route) {
      const { s, d } = route.track.find(motion.x, motion.y, route.s, 220);
      const back = s < route.s - 25;
      if (d < 24) route.s = s;
      route.off = d > 34 || back ? route.off + dt : 0;
      if (route.off > 2.2 && motion.paved && motion.speed > 1 && this.time - this.sought > 4) void this.seek();
      this.ribbon.show(route.track, route.s, 0.7, 200, this.lane);
      if (route.track.length - route.s < 26 && d < 24) return this.reach(goal);
    } else if (this.time - this.sought > 12 && motion.speed > 1) void this.seek();
    if (away < goal.r) this.reach(goal);
  }
  private reach(goal: Goal) {
    this.pin.drop(null);
    this.goal = null;
    this.route = null;
    this.ribbon.hide();
    this.sound?.chime(true);
    this.events.arrived(goal);
  }

  /** Görev: duraklar, kapılar, yolcular. */
  private duty(dt: number) {
    const job = this.job!;
    const { shift, track, plan } = job;
    const { motion, rail, boat } = this;
    let [s, d] = [0, 0];
    if (rail) s = rail.s - rail.total / 2;
    else if (boat) {
      const dock = job.docks[Math.min(shift.next, job.docks.length - 1)];
      d = Math.hypot(dock.x - motion.x, dock.y - motion.y);
    } else {
      const here = track.find(motion.x, motion.y, job.stops[Math.max(0, shift.next - 1)].at - 60, 6000);
      this.along = here.s;
      // Kapı önde: durak, aracın ön kapısına göre ölçülür.
      [s, d] = [here.s + this.spec.length * 0.25, here.d];
    }
    if (this.started && !this.waking)
      for (const what of shift.step(dt, s, d, motion.speed, motion.push, motion.crash)) {
        if (what === "opened") this.sound?.doors(true);
        else if (what === "closed") this.sound?.doors(false);
        else if (what === "boarded") this.sound?.coin(shift.carried);
        else if (what === "missed") this.sound?.chime(false);
        else this.sound?.chime(true);
        this.events.shift(what, what === "finished" ? shift.card() : null);
      }
    const boarded = shift.phase === "start" || shift.phase === "board" ? shift.boardedHere : 0;
    this.halts.update(shift.phase === "start" ? 0 : shift.next, boarded, this.time, motion);
    if (boat) {
      const dock = job.docks[Math.min(shift.next, job.docks.length - 1)];
      const at = track.find(motion.x, motion.y);
      this.ribbon.show(track, at.s, 3.2, 900, () => ({ aside: 0, z: 0.05 }));
      if (Math.hypot(dock.x - motion.x, dock.y - motion.y) < 260) this.ribbon.hide();
      this.wake.update(dt, motion.x - Math.cos(motion.heading) * this.spec.length * 0.46, motion.y - Math.sin(motion.heading) * this.spec.length * 0.46, motion.heading, Math.abs(motion.ahead), this.spec.width);
    } else if (!rail) this.ribbon.show(track, s, 0.75, 200, this.lane);
    this.ribbon.paint(plan.color);
    this.tunnel?.update(rail!.s);
  }

  private pose(dt: number) {
    const { motion, spec } = this;
    const { car } = this;
    // Gövde yaylarının üstünde durur: virajda dışa, frende öne yatar, aşar ve oturur. Sert çarpmada kuyruk kalkar.
    let [heave, tipped] = [0, 0];
    if (motion === car) {
      [this.roll, this.dive, heave] = [car.lean, car.nod, car.heave];
      tipped = Math.max(0, car.nod - 0.075) * spec.base;
    } else {
      const ease = 1 - Math.exp(-dt * 7);
      this.roll += (Math.max(-0.12, Math.min(0.12, motion.spin * motion.ahead * 0.0042 * spec.sway)) - this.roll) * ease;
      this.dive += (Math.max(-0.05, Math.min(0.06, -motion.push * 0.0038 * spec.sway)) - this.dive) * ease;
    }
    this.frame.position.set(motion.x, motion.y, motion.z + 0.02 - (this.sunk ? Math.min(2.6, this.sunk ** 2 * 1.2) : 0));
    this.frame.rotation.set(0, -motion.pitch, motion.heading, "ZYX");
    this.body.rotation.set(this.roll, this.dive + (this.sunk ? 0.16 : 0), 0);
    this.body.position.z = heave + tipped * 0.55 + (motion.speed < 0.5 && this.started ? Math.sin(this.time * 70) * 0.0012 : 0);
    this.turned += (motion.ahead * dt) / spec.wheel;
    for (const [i, { node, roll, front }] of this.wheels.entries()) {
      node.rotation.z = front ? motion.steer : 0;
      node.position.z = spec.wheel + car.tread[i] + (front ? 0 : tipped * 0.8);
      roll.rotation.y = this.turned;
    }
    if (this.pop) {
      // Gizli farlar hava kararınca çıkar.
      const { mesh, from } = this.pop;
      this.pop.open += ((this.uniforms.uBeamOn.value > 0.2 ? 1 : 0) - this.pop.open) * (1 - Math.exp(-dt * 5));
      const k = 1 - this.pop.open;
      mesh.position.set(from[0] * k, from[1] * k, from[2] * k);
      mesh.visible = this.pop.open > 0.02;
    }
    // Kedi rüzgârda ve virajda dengesini bulur.
    this.cat.rotation.set(-this.roll * 1.2, -this.dive * 1.2 - Math.min(0.2, motion.speed * 0.005), Math.sin(this.time * 0.7) * 0.25 - motion.steer * 0.6);
    if (this.boat) {
      // Dalgada hafifçe yalpalar.
      const calm = this.calm ? 0 : 1;
      this.frame.position.z = Math.sin(this.time * 0.9) * 0.14 * calm - 0.2;
      this.body.rotation.x = Math.sin(this.time * 0.7) * 0.012 * calm - motion.spin * motion.ahead * 0.035;
      this.body.rotation.y = Math.sin(this.time * 0.55 + 1) * 0.008 * calm;
    }
    this.rail?.poses.forEach((c, i) => {
      if (!i) return;
      this.wagons[i - 1].position.set(c.x, c.y, c.z + 0.02);
      this.wagons[i - 1].rotation.set(0, -c.pitch, c.angle, "ZYX");
    });
    if (this.tail) {
      const hitch = spec.length / 2 + 0.55;
      this.tail.heading += Math.sin(motion.heading - this.tail.heading) * (motion.ahead * dt) / 5.2;
      this.tail.node.position.set(motion.x - Math.cos(motion.heading) * hitch, motion.y - Math.sin(motion.heading) * hitch, motion.z);
      this.tail.node.rotation.set(0, -motion.pitch, this.tail.heading, "ZYX");
    }
    this.blob.position.set(motion.x, motion.y, motion.z + 0.03);
    this.blob.rotation.z = motion.heading;
    this.blob.visible = !motion.airborne && !this.sunk && !this.boat && !this.rail?.spec.air;
    this.mat.self.uniforms.uStop.value = this.pedals.brake > 0.1 || this.pedals.hand ? 1 : 0;
    // Köprüde gölge yere değil tabliyeye düşer; orada yalnız alttaki karanlık kalır.
    this.mat.selfShade.visible = motion.z < 0.4 && motion.z > -0.4 && !this.sunk;

    if (motion === this.car && motion.slip > 0.22 && motion.paved && !motion.airborne) {
      const [c, s] = [Math.cos(motion.heading), Math.sin(motion.heading)];
      const back = -spec.base / 2;
      for (const [k, side] of [-1, 1].entries()) {
        const w = spec.width / 2 - 0.2;
        this.skids.mark(k, motion.x + c * back - s * w * side, motion.y + s * back + c * w * side, motion.z + 0.025, motion.slip);
      }
      if (Math.random() < dt * 34 * motion.slip) this.puffs.add(motion.x + c * back + (Math.random() - 0.5) * spec.width, motion.y + s * back + (Math.random() - 0.5) * spec.width, motion.z + 0.25, 0.9, 0);
    } else this.skids.lift();
    if (!motion.paved && motion.speed > 5 && Math.random() < dt * motion.speed * 1.1) {
      const [c, s] = [Math.cos(motion.heading), Math.sin(motion.heading)];
      this.puffs.add(motion.x - c * spec.base * 0.6 + (Math.random() - 0.5), motion.y - s * spec.base * 0.6 + (Math.random() - 0.5), motion.z + 0.2, 1, 1);
    }
    this.puffs.step(dt);
  }

  private aim(dt: number) {
    const { motion, spec, camera, terrain } = this;
    const portrait = camera.aspect < 0.9;
    const ease = (k: number) => 1 - Math.exp(-dt * k);
    // Kayarken kamera burnun değil gidişin arkasında kalır.
    const course = motion.ahead > 4 ? motion.heading + Math.atan2(motion.aside, motion.ahead) * 0.45 : motion.heading;
    this.yaw = wrap(this.yaw + wrap(course - this.yaw) * ease(this.view === "hood" || this.view === "cockpit" ? 30 : 4.6 + motion.speed * 0.1));
    if (Math.abs(this.whirl) > 0.05) {
      this.lookYaw = wrap(this.lookYaw - this.whirl * dt);
      this.whirl *= 1 - ease(3.4);
      if (Math.abs(this.whirl) > 0.4) this.looked = this.time;
    }
    if (this.time - this.looked > (this.phone ? 2.4 : 1.6)) {
      this.lookYaw *= 1 - ease(2.6);
      this.lookPitch *= 1 - ease(2.6);
    }
    if (!this.started) {
      // Araba seçilirken kamera çevresinde ağır ağır döner.
      this.lookYaw = wrap(this.lookYaw + (this.calm ? 0 : dt * 0.22));
      this.looked = this.time;
    }
    const kick = this.calm ? 0 : Math.min(1, motion.speed / 50);
    this.fov += (this.cockpit?.group.visible ? (portrait ? 80 : 60) + kick * 7 - this.fov : (portrait ? 70 : 54) + kick * 15 - this.fov) * ease(3);
    camera.fov = this.fov;
    this.shake *= 1 - ease(6);
    const tremble = this.shake * 0.22;
    const [jx, jz] = [Math.sin(this.time * 61) * tremble, Math.sin(this.time * 47 + 1) * tremble];
    const { jolt } = this;
    for (const k of ["x", "y"] as const) {
      const v = `v${k}` as "vx";
      jolt[v] -= (jolt[k] * 170 + jolt[v] * 15) * dt;
      jolt[k] += jolt[v] * dt;
    }
    const inside = this.view === "cockpit" && motion === this.car && this.started;
    this.sit(inside, dt);
    const yaw = this.yaw + (this.behind ? Math.PI : this.lookYaw);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const z = motion.z;
    const { rail } = this;
    if (inside) {
      // Göz gövdeyle birlikte sallanır; bakış yatmanın yalnız bir kısmına uyar, ufuk sakin kalır.
      const { head } = this.cockpit!;
      const look = motion.heading + head.turn + (this.behind ? Math.PI : this.lookYaw);
      const [lc, ls] = [Math.cos(look), Math.sin(look)];
      this.eye.copy(head.at).applyMatrix4(this.body.matrixWorld);
      this.eye.z += jz * 0.12;
      const along = Math.cos(look - motion.heading);
      const down = (portrait ? 0.15 : 0.1) + this.lookPitch * 0.8 + (this.dive * 0.55 - Math.sin(motion.pitch)) * along;
      this.lens.set(this.eye.x + lc * 20, this.eye.y + ls * 20, this.eye.z - Math.tan(Math.min(1.2, down)) * 20);
      // Bakış, arabanın bastığı yokuşun eğimine uyar.
      const [gx, gy] = this.hills.slope(motion.x, motion.y);
      this.lens.z += this.hills.at(this.eye.x, this.eye.y) + (gx * lc + gy * ls) * 20 - this.hills.at(this.lens.x, this.lens.y);
      const bank = this.calm ? 0 : this.roll * 0.4 * along;
      camera.up.set(-ls * -bank, lc * -bank, 1).normalize();
    } else if (this.view === "hood" || (this.view === "cockpit" && this.started) || (rail && this.below)) {
      const [hc, hs] = [Math.cos(motion.heading), Math.sin(motion.heading)];
      const at = spec.length > 6 ? spec.length * 0.47 : spec.length * 0.1;
      const high = spec.length > 6 ? spec.height * 0.62 : spec.height * 0.86;
      this.eye.set(motion.x + hc * at, motion.y + hs * at, z + high + jz);
      this.lens.set(this.eye.x + c * 20, this.eye.y + s * 20, this.eye.z - 0.9 + Math.sin(motion.pitch) * 20 - this.lookPitch * 14);
      this.body.visible = spec.length <= 6;
      this.cat.visible = false;
      if (rail) {
        // Makinist camı; arkaya bakınca vagonun içi değil, tünelin gerisi görünür.
        const nose = this.behind ? -rail.total + spec.length / 2 - 0.6 : spec.length / 2 + 0.25;
        this.eye.set(motion.x + hc * nose, motion.y + hs * nose, z + Math.min(2.5, spec.height * 0.72) + jz);
        this.lens.set(this.eye.x + c * 20, this.eye.y + s * 20, this.eye.z - 1.1 + Math.sin(motion.pitch) * 20 * (this.behind ? -1 : 1) - this.lookPitch * 14);
      } else if (this.boat) {
        this.eye.set(motion.x + hc * 9.5, motion.y + hs * 9.5, 12.4 + jz);
        this.lens.set(this.eye.x + c * 20, this.eye.y + s * 20, 9.6 - this.lookPitch * 14);
      }
    } else {
      this.body.visible = this.cat.visible = true;
      const wide = this.view === "far";
      const train = rail ? (rail.spec.air ? 15 : Math.min(46, rail.total * 0.52 + 9)) : 0;
      const long = (train || spec.length * (this.boat ? 0.95 : spec.length > 9 ? 0.92 : 0.62) + 3.3 + motion.speed * 0.035) * (wide ? (train || this.boat ? 1.8 : 2.5) : 1) * (portrait ? 1.18 : 1);
      const pitch = (wide ? 0.42 : rail?.spec.air ? 0.1 : train ? 0.3 : this.boat ? 0.24 : spec.length > 9 ? 0.24 : 0.17) + this.lookPitch - motion.pitch * 0.5;
      const [bx, by] = [motion.x - c * long * Math.cos(pitch), motion.y - s * long * Math.cos(pitch)];
      const free = z > 1.2 || train || this.boat ? 1 : this.terrain.sight(motion.x, motion.y, bx, by);
      // Duvara yaslanınca kamera hemen yaklaşır, açılınca yavaşça uzaklaşır.
      const room = free < 1 ? Math.max(0.28, free * 0.9) : 1;
      this.far += (room - this.far) * ease(room < this.far ? 14 : 2);
      const reach = long * Math.cos(pitch) * this.far;
      // Yüksek aracın arkasında kamera tavanın üstüne çıkar, yol görünür.
      const high = spec.height * (spec.height > 2 ? 1.02 : 0.78) + 0.35 + Math.sin(pitch) * long + (1 - this.far) * 1.5;
      this.eye.set(motion.x - c * reach - s * jx + jolt.x, motion.y - s * reach + c * jx + jolt.y, z + Math.max(0.6, high) + jz);
      const look = wide ? 3 : 5.5;
      this.lens.set(motion.x + c * look, motion.y + s * look, z + Math.min(spec.height * 0.72, 1.6) + Math.sin(motion.pitch) * look * 0.7);
    }
    if (!rail && !this.boat && motion.z < -1) {
      // Tünelde kamera tavanın altında, arabanın hemen arkasında kalır.
      const roof = terrain.roofed(motion.x, motion.y, motion.z) || terrain.roofed(this.eye.x, this.eye.y, motion.z);
      this.vault += ((roof ? 1 : 0) - this.vault) * ease(5);
    } else this.vault *= 1 - ease(5);
    if (this.vault > 0.01 && this.view !== "hood" && !inside) {
      const back = Math.hypot(this.eye.x - motion.x, this.eye.y - motion.y) || 1;
      const near = Math.min(1, (spec.length * 0.6 + 4.2) / back);
      const k = this.vault;
      this.eye.x += (motion.x + (this.eye.x - motion.x) * near - this.eye.x) * k;
      this.eye.y += (motion.y + (this.eye.y - motion.y) * near - this.eye.y) * k;
      this.eye.z += (Math.min(this.eye.z, motion.z + Math.min(4.1, spec.height + 1.1)) - this.eye.z) * k;
    }
    // Göz yerin altına inince şehir kapanır, tünel açılır; tam ağızda ekran bir an kararır.
    this.below = !!rail && !rail.spec.air && motion.z < -2.4;
    const under = this.below && this.eye.z < -0.2;
    this.town.visible = this.halts.group.visible = !under;
    if (this.tunnel) this.tunnel.group.visible = this.below || motion.z < -0.3;
    if (rail && under) this.halts.group.visible = true;
    const mouth = rail && this.tunnel ? Math.max(0, 1 - Math.abs(motion.z + 2.6) / 1.5) : 0;
    this.curtain.material.uniforms.uDark.value = mouth;
    this.curtain.visible = mouth > 0.01;
    camera.position.copy(this.eye);
    camera.position.z += this.hills.at(this.eye.x, this.eye.y);
    const aimed = this.aimed.copy(this.lens);
    aimed.z += this.hills.at(this.lens.x, this.lens.y);
    camera.lookAt(aimed);
    this.pin.update(dt, this.time, this.eye);
    // Araba seçilirken görüntü yukarı kayar: araba alttaki panelin üstünde kalır.
    this.raised += ((this.started ? 0 : portrait ? 0.17 : 0.2) - this.raised) * ease(4);
    if (this.raised > 0.002) camera.setViewOffset(1000 * camera.aspect, 1000, 0, 1000 * this.raised, 1000 * camera.aspect, 1000);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (inside && this.tier > 1) this.cockpit!.reflect(this.renderer, this.scene, camera, [this.frame, this.blob, this.weather.group, this.signs.group, this.pin.group, ...this.treeShades], (x, y) => this.hills.at(x, y), this.skyBack);
  }
  /** Sürücü koltuğuna oturtur ya da kaldırır: dış gövde gizlenir, içerisi görünür. */
  private sit(inside: boolean, dt: number) {
    const { shell, camera } = this;
    if (inside && !this.cockpit && shell) {
      this.cockpit = new Cockpit(this.spec.id, this.spec, shell.geometry, this.mat.self, this.uniforms, !this.phone);
      this.body.add(this.cockpit.group);
    }
    const { cockpit } = this;
    if (!cockpit || !shell) return;
    if (cockpit.group.visible !== inside || shell.visible === inside) {
      cockpit.group.visible = inside;
      shell.visible = !inside;
      camera.near = inside ? 0.12 : 0.35;
      camera.up.set(0, 0, 1);
      // Göz birden yer değiştirir; görüş açısı da onunla gelir.
      this.fov = (camera.aspect < 0.9 ? 70 : 54) + (inside ? 8 : 0);
      const [x, y, z] = inside ? cockpit.seat : [this.perch[0], 0, this.perch[1]];
      if (this.motion === this.car) this.cat.position.set(x, y, z);
      this.cat.scale.setScalar(inside ? 0.44 : 0.62);
    }
    if (!inside) return;
    this.body.visible = this.cat.visible = true;
    cockpit.update(dt, this.car, this.calm);
    this.frame.updateMatrixWorld(true);
  }
  private skyBack = (yaw: number, horizon: number, aspect: number) => {
    const sky = this.sky.material.uniforms;
    sky.uHorizonY.value = horizon;
    sky.uAspect.value = aspect;
    sky.uTurn.value = Math.PI / 2 - yaw;
    sky.uDisc.value.set(9, 9);
  };

  private paint(dt: number) {
    const { uniforms: U, light: L, camera, renderer, motion } = this;
    const t = this.hour ?? clock.now();
    // Saati elle seçen o saatin ışığını görmek istiyor: bugünün bulutu ve yağmuru yalnız şu anda geçerli.
    const weather = this.hour === null ? skyNow(t) : { ...skyNow(t), sky: "clear" as const, cloud: 0.18 };
    const k = daylight(t);
    const night = 1 - k;
    lightAt(t, weather.cloud, L);
    const put = (to: { value: Vector3 }, c: Color) => to.value.set(c.r, c.g, c.b);
    U.uSun.value.copy(L.dir);
    for (const [name, c] of [["uSunColor", L.sun], ["uAmbient", L.ambient], ["uHorizon", L.horizon], ["uZenith", L.zenith]] as const) put(U[name], c);
    put(U.uFog, L.horizon);
    U.uMoon.value.copy(L.moon);
    U.uMoonlight.value = L.moonlight;
    const water = mixRgb(NIGHT.water, DAY.water, k);
    U.uWater.value.set(water[0] / 255, water[1] / 255, water[2] / 255).multiplyScalar(1 - L.gloom * 0.25);
    U.uNight.value = night;
    U.uLit.value = L.lit;
    U.uGloom.value = L.gloom;
    U.uGolden.value = Math.max(0, 1 - Math.abs(L.altitude - 3) / 7) * (1 - L.gloom);
    U.uSnow.value = snowed.value = this.weather.settled;
    U.uWet.value += ((weather.sky === "rain" ? 1 : 0) - U.uWet.value) * Math.min(1, dt * 0.8);
    U.uTime.value = this.time % 7200;
    U.uWind.value = weather.wind;
    U.uShift.value.set(...L.shift);
    U.uShadow.value = Math.min(0.42, L.shadow * 1.35);
    const tier = TIERS[this.tier];
    U.uReach.value = tier.reach;
    U.uShadeReach.value = Math.max(1, tier.shade);
    U.uCenter.value.set(motion.x, motion.y);
    // Işık ve pus düz zeminde hesaplanır; göz de oradaki yerinden bakar.
    U.uEye.value.copy(this.eye);
    const long = weather.sky === "fog" ? 420 : weather.sky === "rain" ? 1300 : weather.sky === "snow" ? 1100 : 3000 - weather.cloud * 900;
    U.uHazeLong.value = Math.min(long, tier.far ? tier.far * 0.95 : tier.reach * 0.75);
    const [c, s] = [Math.cos(motion.heading), Math.sin(motion.heading)];
    const nose = this.spec.length / 2;
    U.uBeam.value.set(motion.x + c * nose, motion.y + s * nose, c, s);
    U.uBeamOn.value = Math.max(night > 0.3 ? smooth(0.3, 0.7, night) : 0, L.gloom * 0.25);

    // Simge yapılar haritadaki malzemeyle, gece projektörle
    this.sun.position.copy(L.dir);
    this.sun.color.copy(L.sun).convertSRGBToLinear();
    this.sun.intensity = 2.7 + night * 1.2;
    this.air.color.copy(L.ambient).convertSRGBToLinear();
    this.air.groundColor.copy(L.horizon).convertSRGBToLinear().multiplyScalar(0.7);
    this.air.intensity = 2.9 + night * 3.6;
    this.stone.color.setRGB(1.06 - night * 0.56, 1.06 - night * 0.5, 1.06 - night * 0.34);
    floodlit.value = night * night * Math.min(1, Math.max(0.45, 0.35 + L.lit * 1.6)) * 1.1;
    if (night > 0.05) this.cables.color.setHSL((this.time * 0.018) % 1, 0.85, 0.62).lerp(new Color("#8fa3ae"), 1 - night);
    else this.cables.color.set("#8fa3ae");

    // Köşeler hep aynı noktalara düşsün: arazi araba giderken kıpırdamaz.
    const grid = this.hills.box.cell * 4;
    this.land.position.set(Math.round(camera.position.x / grid) * grid, Math.round(camera.position.y / grid) * grid, 0);
this.land.scale.set(this.hills.box.cell, this.hills.box.cell, 1);
    this.pools.visible = this.bulbs.visible = night > 0.12;

    const sky = this.sky.material.uniforms;
    const at = (x: number, y: number, z: number): Vector4 => new Vector4(x, y, z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
    const front = v3();
    camera.getWorldDirection(front);
    const yaw = Math.atan2(front.y, front.x);
    const h = at(Math.cos(yaw), Math.sin(yaw), 0);
    sky.uHorizonY.value = h.y / h.w;
    sky.uAspect.value = camera.aspect;
    sky.uCloud.value = weather.cloud;
    sky.uTurn.value = Math.PI / 2 - yaw;
    sky.uPhase.value = L.phase;
    sky.uStars.value = Math.min(1, Math.max(0, (-L.altitude - 5) / 5)) * (1 - weather.cloud);
    const [az, el] = [(L.azimuth * Math.PI) / 180, (L.altitude * Math.PI) / 180];
    const disc = L.altitude > -5 ? at(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)) : at(L.moon.x, L.moon.y, L.moon.z + 0.12);
    if (disc.w > 0) sky.uDisc.value.set(disc.x / disc.w, disc.y / disc.w);
    else sky.uDisc.value.set(9, 9);

    const { clientWidth, clientHeight } = this.canvas;
    this.weather.update({ time: this.time, clock: t, zoom: 17, pitch: 70, bearing: 0, mpp: 1, night, center: [0, 0], motion: !this.calm }, dt, weather.sky, weather.strength, weather.wind, clientWidth, clientHeight);

    // Çukurda duvarların ardı boşluk değil betondur; yolun üstündeyken orası zaten görünmez.
    const day = this.uniforms.uAmbient.value as Vector3;
    const wall = this.motion.z < -0.3 && !this.rail && !this.boat ? 0.46 : 0;
    this.renderer.setClearColor(this.voidTone.setRGB(day.x * wall, day.y * wall, day.z * wall, this.renderer.outputColorSpace), 1);
    renderer.render(this.scene, camera);
    if (this.tier > 1 && night > 0.2) {
      const { r, g, b } = L.horizon;
      const { width, height } = renderer.domElement;
      renderer.autoClear = false;
      this.glow.render(renderer, width, height, night * 0.6, Math.min(0.86, Math.max(0.52, Math.max(r, g, b) * 0.96 + 0.04)));
      renderer.autoClear = true;
    }
  }

  private tell() {
    const { motion } = this;
    const beat = Math.floor(this.time * 2.5) !== Math.floor(this.told * 2.5);
    this.told = this.time;
    if (beat) this.address = this.terrain.address(motion.x, motion.y);
    let near: Landmark | null = null;
    let best = 1;
    for (const m of this.monuments) {
      const d = Math.hypot(m.x - motion.x, m.y - motion.y) / (m.r + 150);
      if (d < best) [near, best] = [m.place, d];
    }
    const { goal, route, job } = this;
    const [gx, gy] = goal ? this.local(goal.lon, goal.lat) : [0, 0];
    const left = route ? route.track.length - route.s : Math.hypot(gx - motion.x, gy - motion.y);
    // Dönüşün adı, dönülünce girilecek yolun adıdır.
    const turn = route?.turns.find((tn) => tn.at > route.s - 6);
    const exit = turn && beat && turn.at - route!.s < 900 ? route!.track.spot(Math.min(route!.track.length, turn.at + 32)) : null;
    if (exit) this.exit = { at: turn!.at, street: this.terrain.address(exit.x, exit.y).street };
    const engine = motion === this.car ? this.spec.engine : null;
    this.events.report({
      speed: Math.abs(motion.ahead) * 3.6,
      revs: engine ? Math.min(1, motion.rpm / engine.red) : Math.min(1, Math.abs(motion.load)),
      gear: !engine ? "" : motion.gear < 0 ? "R" : engine.gears.length < 2 ? "D" : String(motion.gear),
      ...this.address,
      near,
      target: goal ? { distance: left, turn: wrap(this.yaw - Math.atan2(gy - motion.y, gx - motion.x)), seconds: route ? (route.seconds * left) / route.track.length : 0 } : null,
      next: turn ? { way: turn.way, distance: Math.max(0, turn.at - route!.s), street: this.exit.at === turn.at ? this.exit.street : "" } : null,
      job: job && {
        stop: job.shift.phase === "start" ? job.stops[0].name : job.shift.stop.name,
        left: job.shift.left,
        index: job.shift.next,
        total: job.stops.length,
        phase: job.shift.phase,
        aboard: job.shift.aboard,
        comfort: job.shift.comfort,
        late: job.shift.phase === "drive" ? job.shift.seconds - job.shift.stop.due : job.shift.late,
        hold: job.shift.hold,
        part: this.between(job),
      },
      reversing: motion.ahead < -0.5,
      sunk: this.sunk > 0,
    });
  }
  private exit = { at: -1, street: "" };
  private between({ shift, stops, docks }: NonNullable<DriveWorld["job"]>): number {
    const [a, b] = [Math.max(0, shift.next - 1), Math.min(shift.next, stops.length - 1)];
    const long = this.boat ? Math.hypot(docks[a].x - docks[b].x, docks[a].y - docks[b].y) : stops[b].at - stops[a].at;
    return Math.min(1, Math.max(0, 1 - shift.left / Math.max(1, long)));
  }

  /** Gidilecek yer: haritacıkta görünüyorsa bayrak, dışındaysa kenarda yönünü gösteren ok ve kalan yol. */
  private pinpoint(paper: CanvasRenderingContext2D, size: number, x: number, y: number, metres: number) {
    const [mid, red] = [size / 2, "#cf1f2e"];
    const [dx, dy] = [x - mid, y - mid];
    const edge = mid - size * 0.1;
    paper.lineJoin = "round";
    if (Math.hypot(dx, dy) <= edge) {
      const [w, h] = [size * 0.105, size * 0.075];
      paper.lineWidth = size * 0.022;
      paper.strokeStyle = "#ffffff";
      paper.fillStyle = red;
      const flag = new Path2D(`M${x} ${y}V${y - h * 2.1}H${x + w}L${x + w * 0.76} ${y - h * 1.6}L${x + w} ${y - h * 1.1}H${x}`);
      paper.stroke(flag);
      paper.fill(flag);
      paper.lineWidth = size * 0.012;
      paper.strokeStyle = "#5d0f16";
      paper.stroke(new Path2D(`M${x} ${y}V${y - h * 2.1}`));
      return;
    }
    const a = Math.atan2(dy, dx);
    const [ex, ey] = [mid + Math.cos(a) * edge, mid + Math.sin(a) * edge];
    paper.save();
    paper.translate(ex, ey);
    paper.rotate(a);
    const r = size * 0.05;
    const arrow = new Path2D(`M${r * 1.3} 0L${-r * 0.8} ${r}L${-r * 0.3} 0L${-r * 0.8} ${-r}Z`);
    paper.lineWidth = size * 0.028;
    paper.strokeStyle = "#ffffff";
    paper.fillStyle = red;
    paper.stroke(arrow);
    paper.fill(arrow);
    paper.restore();
    paper.font = `600 ${size * 0.075}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
    paper.textAlign = "center";
    paper.textBaseline = "middle";
    const [tx, ty] = [mid + Math.cos(a) * (edge - size * 0.14), mid + Math.sin(a) * (edge - size * 0.1)];
    paper.lineWidth = size * 0.022;
    paper.strokeStyle = "#ffffff";
    paper.strokeText(distance(metres), tx, ty);
    paper.fillStyle = red;
    paper.fillText(distance(metres), tx, ty);
  }

  /** Haritacık: çevredeki yollar, gidiş yönü yukarıda. */
  chart(paper: CanvasRenderingContext2D, size: number) {
    const { motion, terrain } = this;
    const night = this.uniforms.uNight.value > 0.5;
    const metres = this.boat ? 900 : this.rail ? 420 : 210 + motion.speed * 5;
    const scale = size / 2 / metres;
    paper.setTransform(1, 0, 0, 1, 0, 0);
    paper.fillStyle = night ? "#16212a" : "#e3ddd0";
    paper.fillRect(0, 0, size, size);
    paper.translate(size / 2, size * 0.62);
    paper.rotate(this.yaw - Math.PI / 2);
    paper.scale(scale, -scale);
    paper.lineCap = "round";
    for (const land of terrain.tiles.values()) {
      const { tile } = land;
      const [cx, cy] = [tile.corner[0] - motion.x, tile.corner[1] - motion.y];
      if (Math.abs(cx + tile.size / 2) > tile.size && Math.abs(cy - tile.size / 2) > tile.size) continue;
      paper.save();
      paper.translate(cx, cy);
      paper.scale(1, -1);
      paper.drawImage(terrain.lagoon(land), 0, 0, tile.size, tile.size);
      paper.restore();
    }
    const paths = new Map<number, Path2D>();
    const range = metres * 1.25;
    for (const { tile } of terrain.tiles.values()) {
      const [cx, cy] = [tile.corner[0] - motion.x, tile.corner[1] - motion.y];
      if (cx > range || cx + tile.size < -range || cy < -range || cy - tile.size > range) continue;
      for (let i = 0; i < tile.segmentLine.length; i++) {
        const [ax, ay, bx, by] = [tile.segments[i * 4] + cx, tile.segments[i * 4 + 1] + cy, tile.segments[i * 4 + 2] + cx, tile.segments[i * 4 + 3] + cy];
        if (Math.min(ax, bx) > range || Math.max(ax, bx) < -range || Math.min(ay, by) > range || Math.max(ay, by) < -range) continue;
        const { rank } = tile.lines[tile.segmentLine[i]];
        const path = paths.get(rank) ?? new Path2D();
        paths.set(rank, path);
        path.moveTo(ax, ay);
        path.lineTo(bx, by);
      }
    }
    for (const rank of [...paths.keys()].sort()) {
      paper.lineWidth = [2, 3, 5, 7, 9, 11, 13, 15][rank] * (0.6 + 0.25 / scale / 2);
      paper.strokeStyle = rank > 4 ? (night ? "#7a6a4c" : "#f0b94d") : night ? "#3d4a54" : "#ffffff";
      paper.stroke(paths.get(rank)!);
    }
    const dot = (x: number, y: number, r: number, color: string) => {
      paper.fillStyle = color;
      paper.beginPath();
      paper.arc(x, y, r / scale, 0, Math.PI * 2);
      paper.fill();
    };
    for (const m of this.traffic.spots) dot(m.x - motion.x, m.y - motion.y, size * 0.011, night ? "#93a5ae" : "#7b8a91");
    const job = this.job;
    const line = this.route?.track ?? job?.track;
    if (line) {
      const from = this.route?.s ?? (job ? line.find(motion.x, motion.y).s : 0);
      paper.beginPath();
      for (let d = -60; d < range * 1.6; d += 14) {
        const p = line.spot(Math.min(line.length, Math.max(0, from + d)));
        paper.lineTo(p.x - motion.x, p.y - motion.y);
      }
      paper.lineWidth = (size * 0.034) / scale;
      paper.strokeStyle = job ? job.plan.color : "#2f9bff";
      paper.stroke();
    }
    const next = job ? (job.plan.mode === "ferry" ? job.docks : job.stops)[Math.min(job.shift.next, job.stops.length - 1)] : null;
    const [tx, ty] = this.goal ? this.local(this.goal.lon, this.goal.lat) : [0, 0];
    const mark = next ?? (this.goal && { x: tx, y: ty });
    if (mark) {
      const at = paper.getTransform().transformPoint({ x: mark.x - motion.x, y: mark.y - motion.y });
      paper.setTransform(1, 0, 0, 1, 0, 0);
      this.pinpoint(paper, size, at.x, at.y, Math.hypot(mark.x - motion.x, mark.y - motion.y));
    }
  }
}

/** Yer örtüsü, arazi gözü biriminde: yakında sık, uzakta seyrek, ufka kadar. */
function landGrid(): BufferGeometry {
  const line = [...Array.from({ length: 49 }, (_, i) => i), ...Array.from({ length: 60 }, (_, i) => 48 + (i + 1) * 4), 340, 480, 800, 2200];
  const xs = [...line.slice(1).reverse().map((v) => -v), ...line];
  const n = xs.length;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(xs.flatMap((y) => xs.flatMap((x) => [x, y, 0]))), 3));
  const index: number[] = [];
  for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) {
    const k = y * n + x;
    index.push(k - n - 1, k - n, k, k - n - 1, k, k - 1);
  }
  g.setIndex(index);
  return g;
}

/** Kit renkleri doğrusal saklar; bu sahnenin gölgelendiricileri sRGB ile hesaplar. */
function unlinear(g: BufferGeometry) {
  const color = g.getAttribute("color") as BufferAttribute;
  const c = new Color();
  for (let i = 0; i < color.count; i++) {
    c.setRGB(color.getX(i), color.getY(i), color.getZ(i)).convertLinearToSRGB();
    color.setXYZ(i, c.r, c.g, c.b);
  }
}

/** Bina ortasının, ağaç ve direk dibinin yüksekliğinde durur. */
const HOME = "(modelMatrix * vec4(aHome, 0.0, 1.0)).xy";
const STEM = "(modelMatrix * instanceMatrix)[3].xy";
/** Zemin derinlik tamponunda biraz geri itilir: üstündeki yol ve tekerlek ona gömülmez. */
const LAND_DEEP = `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0); vWorld = world.xyz;
  vec4 eye = viewMatrix * world;
  float far = length(eye.xyz);
  eye.xyz *= 1.0 + min(0.45 + far * 0.006, 0.3 * far) / max(far, 0.5);
  gl_Position = projectionMatrix * eye;
}`;
const TREE_SHADE_VERTEX = `
uniform vec2 uShift, uCenter; uniform float uShadeReach; varying float vFade;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vFade = 1.0 - smoothstep(uShadeReach * 0.6, uShadeReach, distance(world.xy, uCenter));
  gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * world.z, 0.0, 1.0);
}`;
const FIXTURE_VERTEX = `
attribute vec3 color; attribute float aKind; varying vec3 vNormal, vWorld, vColor; varying float vKind, vStop;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz; vNormal = normalize(mat3(instanceMatrix) * normal); vColor = color; vKind = aKind; vStop = 0.0;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

/** Dükkân tabelaları: en yakındaki gerçek mekân adları. Her tabelanın küçük kendi dokusu vardır, sırayla yazılır. */
class Signs {
  readonly group = new Group();
  private static TONES = ["#a8231d", "#1b4f8c", "#14634a", "#e0a01c", "#23272b", "#f2efe6", "#6d2a6b", "#c4541b"];
  private boards: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; paper: CanvasRenderingContext2D; map: CanvasTexture; key: string }[] = [];
  private queue: { key: string; name: string; tone: number; x: number; y: number; nx: number; ny: number; home: [number, number] }[] = [];
  private shape = new PlaneGeometry(4.3, 0.68).rotateX(Math.PI / 2);

  constructor(share: Record<string, { value: unknown }>, room = 44) {
    for (let i = 0; i < room; i++) {
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [384, 60];
      const map = new CanvasTexture(canvas);
      map.generateMipmaps = true;
      map.minFilter = LinearMipmapLinearFilter;
      map.anisotropy = 4;
      const mesh = new Mesh(this.shape, new ShaderMaterial({ vertexShader: "uniform vec2 uHome;" + onHills(S.SIGN_VERTEX, "uHome"), fragmentShader: S.SIGN_FRAGMENT, uniforms: { ...share, uMap: u(map), uHome: u(new Vector2()) } }));
      mesh.visible = false;
      // Yüksekliği gölgelendirici verir; tepede kutusu yerde kalıp görüş dışı sayılmasın.
      mesh.frustumCulled = false;
      this.group.add(mesh);
      this.boards.push({ mesh, paper: canvas.getContext("2d")!, map, key: "" });
    }
  }

  gather(terrain: Terrain, x: number, y: number, reach: number) {
    const near: ((typeof this.queue)[number] & { d: number })[] = [];
    for (const { tile } of terrain.tiles.values()) {
      const [cx, cy] = tile.corner;
      if (x < cx - reach || x > cx + tile.size + reach || y > cy + reach || y < cy - tile.size - reach) continue;
      for (const s of tile.signs) {
        const d = Math.hypot(s.x + cx - x, s.y + cy - y);
        if (d < reach) near.push({ ...s, home: [s.home[0] + cx, s.home[1] + cy], x: s.x + cx, y: s.y + cy, d, key: `${s.name}/${Math.round(s.x + cx)}/${Math.round(s.y + cy)}` });
      }
    }
    near.sort((a, b) => a.d - b.d);
    const wanted = new Map(near.slice(0, this.boards.length).map((s) => [s.key, s]));
    for (const b of this.boards) if (!wanted.delete(b.key)) [b.key, b.mesh.visible] = ["", false];
    this.queue = [...wanted.values()];
  }

  /** Karede en çok iki tabela yazılır. */
  write() {
    for (let i = 0; i < 2 && this.queue.length; i++) {
      const next = this.queue.shift()!;
      const board = this.boards.find((b) => !b.key);
      if (!board) return;
      const { paper, map, mesh } = board;
      const { width: w, height: h } = paper.canvas;
      const tone = Signs.TONES[Math.floor(next.tone * Signs.TONES.length)];
      paper.fillStyle = tone;
      paper.fillRect(0, 0, w, h);
      paper.fillStyle = ["#f2efe6", "#e0a01c"].includes(tone) ? "#20262b" : "#ffffff";
      paper.textAlign = "center";
      paper.textBaseline = "middle";
      const text = next.name.toLocaleUpperCase("tr");
      let size = 38;
      do paper.font = `600 ${size}px "Barlow Semi Condensed", "Arial Narrow", sans-serif`;
      while (paper.measureText(text).width > w - 28 && (size -= 2) > 14);
      paper.fillText(text, w / 2, h / 2 + 2);
      map.needsUpdate = true;
      board.key = next.key;
      mesh.position.set(next.x + next.nx * 0.16, next.y + next.ny * 0.16, 3.02);
      mesh.material.uniforms.uHome.value.set(...next.home);
      mesh.rotation.z = Math.atan2(next.nx, -next.ny);
      mesh.visible = true;
    }
  }

  dispose() {
    for (const { mesh, map } of this.boards) {
      map.dispose();
      mesh.material.dispose();
    }
    this.shape.dispose();
  }
}

/** Son birkaç yüz lastik izi; en eskisi silinerek yerine yazılır. */
class Skids {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private at = 0;
  private last: ([number, number, number] | null)[] = [null, null];
  private static ROOM = 420;
  constructor(material: ShaderMaterial) {
    const g = new BufferGeometry();
    const n = Skids.ROOM;
    g.setAttribute("position", new BufferAttribute(new Float32Array(n * 12), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aInk", new BufferAttribute(new Float32Array(n * 4), 1).setUsage(DynamicDrawUsage));
    g.setIndex(Array.from({ length: n }, (_, i) => [0, 1, 2, 1, 3, 2].map((k) => k + i * 4)).flat());
    material.side = DoubleSide;
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }
  mark(wheel: number, x: number, y: number, z: number, ink: number) {
    const from = this.last[wheel];
    if (from && Math.hypot(x - from[0], y - from[1]) < 0.35) return;
    this.last[wheel] = [x, y, z];
    if (!from) return;
    const l = Math.hypot(x - from[0], y - from[1]);
    if (l > 4) return;
    const [nx, ny] = [(-(y - from[1]) / l) * 0.1, ((x - from[0]) / l) * 0.1];
    const i = this.at++ % Skids.ROOM;
    const [p, a] = [this.mesh.geometry.getAttribute("position") as BufferAttribute, this.mesh.geometry.getAttribute("aInk") as BufferAttribute];
    [[from[0] + nx, from[1] + ny, from[2]], [from[0] - nx, from[1] - ny, from[2]], [x + nx, y + ny, z], [x - nx, y - ny, z]].forEach(([px, py, pz], k) => {
      p.setXYZ(i * 4 + k, px, py, pz);
      a.setX(i * 4 + k, Math.min(0.55, 0.16 + ink * 0.42));
    });
    p.needsUpdate = a.needsUpdate = true;
  }
  lift() {
    this.last = [null, null];
  }
}

/** Duman, toz ve su sıçraması. */
class Puffs {
  readonly points: Points<BufferGeometry, ShaderMaterial>;
  private list: { x: number; y: number; z: number; life: number; long: number; dust: number; vx: number; vy: number }[] = [];
  private static ROOM = 90;
  constructor(material: ShaderMaterial) {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(Puffs.ROOM * 3), 3).setUsage(DynamicDrawUsage));
    g.setAttribute("aPuff", new BufferAttribute(new Float32Array(Puffs.ROOM * 4), 4).setUsage(DynamicDrawUsage));
    this.points = new Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
  }
  add(x: number, y: number, z: number, long: number, dust: number) {
    if (this.list.length >= Puffs.ROOM) this.list.shift();
    this.list.push({ x, y, z, life: 0, long, dust, vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6 });
  }
  step(dt: number) {
    this.list = this.list.filter((p) => (p.life += dt / p.long) < 1);
    const [at, puff] = [this.points.geometry.getAttribute("position") as BufferAttribute, this.points.geometry.getAttribute("aPuff") as BufferAttribute];
    this.list.forEach((p, i) => {
      at.setXYZ(i, (p.x += p.vx * dt), (p.y += p.vy * dt), (p.z += dt * 0.9));
      puff.setXYZW(i, 1 - p.life, 0.7 + p.life * 2.6, p.dust, 0);
    });
    this.points.geometry.setDrawRange(0, this.list.length);
    at.needsUpdate = puff.needsUpdate = true;
    this.points.visible = this.list.length > 0;
  }
}
