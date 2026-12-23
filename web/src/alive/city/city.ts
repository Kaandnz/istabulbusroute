/** Karo karo örülen 3D şehir ve deniz. Yakındaki karolar yüklenir, uzaklaşınca bellekten atılır. */
import {
  AdditiveBlending,
  AlwaysStencilFunc,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  EqualStencilFunc,
  Group,
  IncrementStencilOp,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  KeepStencilOp,
  Mesh,
  type Object3D,
  Points,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { Kit } from "../kit";
import type { Light } from "../light";
import { clamp, type Frame, ORIGIN, smooth, steps } from "../space";
import {
  BUILDING_FRAGMENT,
  BUILDING_VERTEX,
  LAMP_FRAGMENT,
  LAMP_VERTEX,
  PLAIN_SHADOW_VERTEX,
  SHADOW_FRAGMENT,
  SHADOW_VERTEX,
  SHORE_FRAGMENT,
  SHORE_VERTEX,
  SKIRT_FRAGMENT,
  SKIRT_VERTEX,
  TREE_FRAGMENT,
  TREE_SHADOW_VERTEX,
  TREE_VERTEX,
  WATER_FRAGMENT,
  WATER_VERTEX,
} from "./shaders";
import type { CityTile, TileJob, WaterTile } from "./tile.worker";

export const CITY_ZOOM = 14.2;
/** Gölgeler ayrı geçişte ve önce çizilir; yoksa saydam oldukları için binaların üstüne binerler. */
export const SHADE_LAYER = 1;
const CITY_TILE_ZOOM = 14;

/** İki işçi, tek sıra: önce en yakın karo. Her işçi birkaç karoyu birden bekler; çoğu zaman ağda geçer. */
const SLOTS = 4;
class Pool {
  private workers = Array.from({ length: 2 }, () => new Worker(new URL("./tile.worker.ts", import.meta.url), { type: "module" }));
  private idle = Array.from({ length: SLOTS }, () => this.workers).flat();
  private queue: { job: TileJob; done: (result: unknown) => void; wanted: () => boolean }[] = [];
  private running = new Map<number, (result: unknown) => void>();
  private next = 1;

  constructor() {
    for (const w of this.workers) {
      w.onmessage = ({ data }) => {
        this.running.get(data.id)?.(data.result);
        this.running.delete(data.id);
        this.idle.push(w);
        this.pump();
      };
    }
  }
  ask(job: Omit<TileJob, "id">, wanted: () => boolean, done: (result: unknown) => void) {
    this.queue.push({ job: { ...job, id: this.next++ }, wanted, done });
    this.pump();
  }
  private pump() {
    while (this.idle.length && this.queue.length) {
      const task = this.queue.shift()!;
      if (!task.wanted()) {
        task.done(undefined);
        continue;
      }
      this.running.set(task.job.id, task.done);
      this.idle.pop()!.postMessage(task.job);
    }
  }
  stop() {
    this.queue = [];
    this.running.clear();
    this.workers.forEach((w) => w.terminate());
  }
}

interface Entry {
  node: Object3D | null;
  /** Görünmeye başladığı an; binalar buradan büyür. */
  born: number;
  used: number;
}

class TileSet<T> {
  private tiles = new Map<string, Entry | "loading">();
  constructor(
    private pool: Pool,
    private kind: TileJob["kind"],
    private keep: number,
    private group: Group,
    private make: (tile: T, entry: Entry) => Object3D,
    private job: () => Pick<TileJob, "url" | "cleared" | "trees">,
  ) {}
  private wanted = new Set<string>();

  /** Son istenen listenin en yakın `n` karosu indi mi. */
  near(n: number): boolean {
    return [...this.wanted].slice(0, n).every((key) => this.tiles.has(key) && this.tiles.get(key) !== "loading");
  }

  /** @returns hâlâ inen karo var mı */
  show(list: { z: number; x: number; y: number }[], now: number): boolean {
    this.wanted = new Set(list.map((t) => `${t.z}/${t.x}/${t.y}`));
    let busy = false;
    for (const t of list) {
      const key = `${t.z}/${t.x}/${t.y}`;
      const known = this.tiles.get(key);
      if (known === "loading") busy = true;
      else if (known) {
        if (known.node && !known.node.visible) known.born = now;
        known.used = now;
      } else {
        busy = true;
        this.tiles.set(key, "loading");
        this.pool.ask({ ...t, kind: this.kind, origin: ORIGIN, ...this.job() }, () => this.wanted.has(key), (result) => {
          if (!result) {
            // Sırada vazgeçilen karo yeniden istenebilir; bozuk karo boş sayılır.
            if (result === undefined) this.tiles.delete(key);
            else this.tiles.set(key, { node: null, born: 0, used: performance.now() / 1000 });
            return;
          }
          const entry: Entry = { node: null, born: performance.now() / 1000, used: performance.now() / 1000 };
          entry.node = this.make(result as T, entry);
          this.group.add(entry.node);
          this.tiles.set(key, entry);
          this.trim();
        });
      }
    }
    for (const [key, entry] of this.tiles) if (entry !== "loading" && entry.node) entry.node.visible = this.wanted.has(key);
    return busy;
  }

  private trim() {
    const spare = [...this.tiles].filter((x): x is [string, Entry] => x[1] !== "loading" && !this.wanted.has(x[0]));
    spare.sort((a, b) => a[1].used - b[1].used);
    for (const [key, entry] of spare.slice(0, Math.max(0, this.tiles.size - this.keep))) {
      entry.node?.traverse((o) => (o as Mesh).geometry?.dispose());
      entry.node?.removeFromParent();
      this.tiles.delete(key);
    }
  }
}

const vec = () => new Vector3();
const u = <T>(value: T) => ({ value });

export class City {
  /** Yolların altında çizilen deniz ve üstünde çizilen şehir. */
  readonly sea = new Scene();
  readonly town = new Scene();
  /** Simge yapıların gölgeleri; kendi modellerinin matrisini paylaşır. */
  readonly shadows = new Group();

  private pool = new Pool();
  private blocks = new Group();
  private nearSea = new Group();
  private farSea = new Group();
  private small = matchMedia("(max-width: 820px)").matches;
  private uniforms = {
    uSun: u(vec()), uSunColor: u(vec()), uAmbient: u(vec()), uHorizon: u(vec()), uZenith: u(vec()), uFog: u(vec()),
    uNight: u(0), uLit: u(0), uSnow: u(0), uTime: u(0), uWind: u(0), uMpp: u(1), uGrow: u(0), uReach: u(2600),
    uCenter: u(new Vector2()), uShift: u(new Vector2()), uShadow: u(0.2), uLamp: u(0), uSize: u(8),
    uMoon: u(vec()), uMoonlight: u(0),
    uGloom: u(0), uGolden: u(0), uHaze: u(0), uHole: u(new Vector4()),
    uWater: u(vec()), uEye: u(vec()), uGlint: u(1), uWide: u(60), uNear: u(1000), uTilt: u(0),
  }; // prettier-ignore
  private building: ShaderMaterial;
  private buildingShadow: ShaderMaterial;
  private skirt: ShaderMaterial;
  private tree: ShaderMaterial;
  private treeShadow: ShaderMaterial;
  private lamp: ShaderMaterial;
  readonly plainShadow: ShaderMaterial;
  private waters: Record<"near" | "far", { water: ShaderMaterial; shore: ShaderMaterial }>;
  private city: TileSet<CityTile>;
  private near: TileSet<WaterTile>;
  private far: TileSet<WaterTile>;
  private shapes: [BufferGeometry, BufferGeometry];
  private youngest = 0;
  /** Kameranın birazdan varacağı yer; binaları önceden iner. */
  soon: [number, number] | null = null;
  private loading = false;
  /** Açılış bakışında binalar kameranın önüne değil, karşı kıyıya kurulur. */
  focus: [number, number] | null = null;
  /** Zayıf cihaz: daha az karo. */
  spare = false;
  /** Deniz ve kara ilk kez yerine oturdu mu. */
  grounded = false;
  /** Görünen bina karoları indi mi. */
  built = false;
  private asked = 0;
  private at: [number, number] = [0, 0];
  private gliding = false;
  private placed = false;
  /** Önü açılacak yer: x, y, yarıçap, güç. */
  get hole(): Vector4 {
    return this.uniforms.uHole.value;
  }
  get eye(): Vector3 {
    return this.uniforms.uEye.value;
  }

  constructor(
    private url: () => string | null,
    private cleared: [number, number, number][],
  ) {
    const share = this.uniforms;
    const make = (vertexShader: string, fragmentShader: string, extra: object = {}, own: object = {}) =>
      new ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...share, ...own }, ...extra });
    // Üst üste binen gölgeler koyulaşmasın: her piksel bir kez boyanır.
    const once = {
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: DoubleSide,
      stencilWrite: true,
      stencilFunc: EqualStencilFunc,
      stencilRef: 0,
      stencilZPass: IncrementStencilOp,
      stencilFail: KeepStencilOp,
    };
    this.building = make(BUILDING_VERTEX, BUILDING_FRAGMENT, {}, { uAge: u(9) });
    this.buildingShadow = make(SHADOW_VERTEX, SHADOW_FRAGMENT, once, { uAge: u(9) });
    this.skirt = make(SKIRT_VERTEX, SKIRT_FRAGMENT, { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide }, { uAge: u(9) });
    this.tree = make(TREE_VERTEX, TREE_FRAGMENT, { vertexColors: true }, { uAge: u(9) });
    this.treeShadow = make(TREE_SHADOW_VERTEX, SHADOW_FRAGMENT, once, { uAge: u(9) });
    this.plainShadow = make(PLAIN_SHADOW_VERTEX, SHADOW_FRAGMENT, once);
    this.lamp = make(LAMP_VERTEX, LAMP_FRAGMENT, { transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
    const flat = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide, stencilFunc: AlwaysStencilFunc };
    const pair = (far: boolean) => ({
      water: make(WATER_VERTEX, WATER_FRAGMENT, flat, { uFar: u(far ? -1 : 1) }),
      shore: make(SHORE_VERTEX, SHORE_FRAGMENT, flat, { uFar: u(far ? -1 : 1) }),
    });
    this.waters = { near: pair(false), far: pair(true) };

    this.shapes = [
      new Kit()
        .tube("#8a6f55", [0, 0, 0], 0.45, 0.34, 2.6, 5)
        .ball("#86b372", [0, 0, 4.9], [2.7, 2.6, 2.7], 1)
        .ball("#9cc386", [0.9, 0.6, 6.3], [1.8, 1.7, 1.6], 1)
        .ball("#79a567", [-1.2, -0.5, 5.6], [1.6, 1.7, 1.5], 0)
        .done(),
      new Kit().tube("#8a6f55", [0, 0, 0], 0.35, 0.3, 1.2, 5).cone("#5f9068", [0, 0, 0.9], 1.35, 10, 7).done(),
    ];

    this.town.add(this.shadows, this.blocks);
    this.sea.add(this.farSea, this.nearSea);
    const job = (trees: number) => () => ({ url: this.url()!, cleared: this.cleared, trees });
    this.city = new TileSet(this.pool, "city", this.small ? 12 : 24, this.blocks, (t, e) => this.buildTile(t, e), job(this.small ? 900 : 2600));
    this.near = new TileSet(this.pool, "water", 40, this.nearSea, (t) => this.buildWater(t, "near"), job(0));
    this.far = new TileSet(this.pool, "water", 24, this.farSea, (t) => this.buildWater(t, "far"), job(0));
  }

  private buildTile(tile: CityTile, entry: Entry): Object3D {
    const node = new Group();
    node.position.set(tile.corner[0], tile.corner[1], 0);
    const place = (g: BufferGeometry, material: ShaderMaterial, order: number) => {
      const mesh = new Mesh(g, material);
      mesh.renderOrder = order;
      if (material === this.buildingShadow || material === this.treeShadow || material === this.skirt) mesh.layers.set(SHADE_LAYER);
      // Malzeme ortak, yaş karoya özel: çizimden hemen önce yazılır.
      mesh.onBeforeRender = () => {
        material.uniforms.uAge.value = performance.now() / 1000 - entry.born;
        material.uniformsNeedUpdate = true;
      };
      node.add(mesh);
    };
    const bounds = new Sphere(new Vector3(tile.size / 2, -tile.size / 2, 30), tile.size * 0.76);
    if (tile.index.length) {
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(tile.position, 3));
      g.setAttribute("aNormal", new BufferAttribute(tile.normal, 4, true));
      g.setAttribute("aUv", new BufferAttribute(tile.uv, 2));
      g.setAttribute("aTint", new BufferAttribute(tile.tint, 4, true));
      g.setAttribute("aHome", new BufferAttribute(tile.home, 2));
      g.setIndex(new BufferAttribute(tile.index, 1));
      g.boundingSphere = bounds;
      if (!this.small) place(g, this.buildingShadow, 0);
      const s = new BufferGeometry();
      const [at, dark] = [new Float32Array(tile.skirt.length), new Float32Array(tile.skirt.length / 3)];
      for (let i = 0; i < dark.length; i++) {
        at.set([tile.skirt[i * 3], tile.skirt[i * 3 + 1], 0], i * 3);
        dark[i] = tile.skirt[i * 3 + 2];
      }
      s.setAttribute("position", new BufferAttribute(at, 3));
      s.setAttribute("aDark", new BufferAttribute(dark, 1));
      s.setIndex(new BufferAttribute(tile.skirtIndex, 1));
      s.boundingSphere = bounds;
      place(s, this.skirt, 1);
      place(g, this.building, 2);
    }
    for (const kind of [0, 1]) {
      const rows: number[] = [];
      for (let i = 0; i < tile.trees.length; i += 4) if (tile.trees[i + 3] === kind) rows.push(tile.trees[i], tile.trees[i + 1], tile.trees[i + 2], kind);
      if (!rows.length) continue;
      const g = new InstancedBufferGeometry();
      for (const name of ["position", "normal", "color"]) g.setAttribute(name, this.shapes[kind].getAttribute(name));
      g.setAttribute("aTree", new InstancedBufferAttribute(new Float32Array(rows), 4));
      g.instanceCount = rows.length / 4;
      g.boundingSphere = bounds;
      if (!this.small) place(g, this.treeShadow, 0);
      place(g, this.tree, 2);
    }
    if (tile.lamps.length) {
      const g = new BufferGeometry();
      const flat = new Float32Array((tile.lamps.length / 2) * 3);
      for (let i = 0; i < tile.lamps.length / 2; i++) flat.set([tile.lamps[i * 2], tile.lamps[i * 2 + 1], 0], i * 3);
      g.setAttribute("position", new BufferAttribute(flat, 3));
      g.boundingSphere = bounds;
      const lamps = new Points(g, this.lamp);
      lamps.renderOrder = 3;
      node.add(lamps);
    }
    this.youngest = entry.born;
    return node;
  }

  private buildWater(tile: WaterTile, level: "near" | "far"): Object3D {
    const node = new Group();
    node.position.set(tile.corner[0], tile.corner[1], 0);
    const bounds = new Sphere(new Vector3(tile.size / 2, -tile.size / 2, 0), tile.size * 0.78);
    if (tile.index.length) {
      const g = new BufferGeometry();
      const p = new Float32Array((tile.position.length / 2) * 3);
      for (let i = 0; i < tile.position.length / 2; i++) p.set([tile.position[i * 2], tile.position[i * 2 + 1], 0], i * 3);
      g.setAttribute("position", new BufferAttribute(p, 3));
      g.setIndex(new BufferAttribute(tile.index, 1));
      g.boundingSphere = bounds;
      const mesh = new Mesh(g, this.waters[level].water);
      mesh.renderOrder = level === "far" ? 0 : 1;
      node.add(mesh);
    }
    if (tile.shoreIndex.length) {
      const n = tile.shore.length / 6;
      const [p, inward, edge] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 2)];
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        p.set([tile.shore[o], tile.shore[o + 1], 0], i * 3);
        inward.set([tile.shore[o + 2], tile.shore[o + 3]], i * 2);
        edge.set([tile.shore[o + 4], tile.shore[o + 5]], i * 2);
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(p, 3));
      g.setAttribute("aIn", new BufferAttribute(inward, 2));
      g.setAttribute("aEdge", new BufferAttribute(edge, 2));
      g.setIndex(new BufferAttribute(tile.shoreIndex, 1));
      g.boundingSphere = bounds;
      const mesh = new Mesh(g, this.waters[level].shore);
      mesh.renderOrder = level === "far" ? 0.5 : 2;
      node.add(mesh);
    }
    return node;
  }

  /** Merkez çevresindeki karolar, yakından uzağa. */
  private around(center: [number, number], z: number, reach: number, most: number) {
    const n = 2 ** z;
    const size = 1 / n / ORIGIN.unit;
    const tx = (ORIGIN.x + center[0] * ORIGIN.unit) * n;
    const ty = (ORIGIN.y - center[1] * ORIGIN.unit) * n;
    const span = Math.ceil(reach / size);
    const out: { z: number; x: number; y: number; d: number }[] = [];
    for (let x = Math.floor(tx) - span; x <= Math.floor(tx) + span; x++) {
      for (let y = Math.floor(ty) - span; y <= Math.floor(ty) + span; y++) {
        const [dx, dy] = [Math.max(x - tx, 0, tx - x - 1), Math.max(y - ty, 0, ty - y - 1)];
        const d = Math.hypot(dx, dy) * size;
        if (d < reach && x >= 0 && y >= 0 && x < n && y < n) out.push({ z, x, y, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).slice(0, most);
  }

  /** @returns istenen kare hızı */
  update(f: Frame, light: Light, water: Color, fog: Color, snow: number, wind: number, distance: number): number {
    const U = this.uniforms;
    const put = (to: { value: Vector3 }, c: Color) => to.value.set(c.r, c.g, c.b);
    U.uSun.value.copy(light.dir);
    put(U.uSunColor, light.sun);
    put(U.uAmbient, light.ambient);
    put(U.uHorizon, light.horizon);
    put(U.uZenith, light.zenith);
    put(U.uWater, water);
    put(U.uFog, fog);
    U.uMoon.value.copy(light.moon);
    U.uMoonlight.value = light.moonlight;
    U.uGloom.value = light.gloom;
    U.uGolden.value = clamp(1 - Math.abs(light.altitude - 3) / 7) * (1 - light.gloom);
    U.uHaze.value = smooth(40, 62, f.pitch) * 0.9;
    U.uNight.value = f.night;
    U.uLit.value = light.lit;
    U.uSnow.value = snow;
    U.uTime.value = f.motion ? f.time % 7200 : 4;
    U.uWind.value = wind;
    U.uMpp.value = f.mpp;
    U.uTilt.value = smooth(18, 42, f.pitch);
    U.uShift.value.set(...light.shift);
    U.uShadow.value = light.shadow;
    U.uGlint.value = clamp((light.altitude + 6) / 8, 0.12, 1);
    // Kameranın yeri: bakış noktasından geriye ve yukarıya
    const away = distance * f.mpp;
    const [p, b] = [(f.pitch * Math.PI) / 180, (f.bearing * Math.PI) / 180];
    U.uEye.value.set(f.center[0] - Math.sin(b) * Math.sin(p) * away, f.center[1] - Math.cos(b) * Math.sin(p) * away, Math.cos(p) * away);

    const url = this.url();
    if (!url) return 2;
    let fps = 0;

    // Deniz: yakın karolar haritanınkiyle aynı zumda, uzak karolar üç basamak kaba.
    const wz = Math.max(7, Math.min(14, Math.floor(f.zoom)));
    const size = 1 / 2 ** wz / ORIGIN.unit;
    const near = size * (this.small ? 1.7 : 2.6);
    U.uNear.value = near;
    U.uWide.value = Math.min(steps([[9, 9], [12, 15], [14, 26], [16, 60], [18, 120]], f.zoom) * f.mpp, 260);
    this.loading = this.near.show(this.around(f.center, wz, near, 30), f.time);
    this.loading = this.far.show(this.around(f.center, Math.max(5, wz - 3), near * 7, 16), f.time) || this.loading;
    this.asked ||= f.time;
    // Karo servisi yavaşsa şehir sonsuza dek beklemesin.
    this.grounded ||= (this.near.near(5) && this.far.near(9)) || f.time - this.asked > 6;
    if (f.motion) fps = f.zoom > 12 ? 24 : 14;

    // Şehir
    const grow = smooth(CITY_ZOOM, CITY_ZOOM + 0.7, f.zoom);
    U.uGrow.value = grow;
    const reach = this.small ? (this.spare ? 1700 : 1700 + 500 * smooth(55, 72, f.pitch)) : clamp(2100 + f.pitch * 18, 2100, this.spare ? 2600 : 3300);
    U.uReach.value = reach;
    // Eğik bakışta ekranın çoğu ilerisi: merkez bakış yönüne kaydırılır.
    const ahead = Math.sin(p) * Math.min(reach * 0.32, 700 * f.mpp * 0.5);
    const seen: [number, number] = this.focus ?? [f.center[0] + Math.sin(b) * ahead, f.center[1] + Math.cos(b) * ahead];
    // Odak bir yerden öbürüne kayarak geçer; binalar bir anda silinip dikilmez.
    if (this.focus || this.gliding) {
      this.gliding = true;
      const k = f.motion && this.placed ? 0.05 : 1;
      this.at[0] += (seen[0] - this.at[0]) * k;
      this.at[1] += (seen[1] - this.at[1]) * k;
      if (!this.focus && Math.hypot(seen[0] - this.at[0], seen[1] - this.at[1]) < 30) this.gliding = false;
    } else this.at = seen;
    this.placed = true;
    const focus = this.at;
    U.uCenter.value.set(...focus);
    this.blocks.visible = grow > 0;
    const tiles = grow > 0 ? this.around(focus, CITY_TILE_ZOOM, reach, this.small ? (this.spare ? 7 : 10) : 16) : [];
    if (this.soon) for (const t of this.around(this.soon, CITY_TILE_ZOOM, 900, 4)) if (!tiles.some((x) => x.x === t.x && x.y === t.y)) tiles.push(t);
    if (tiles.length) {
      const busy = this.city.show(tiles, f.time);
      this.built = !busy;
      this.loading = busy || this.loading;
    }
    if (grow > 0) {
      if (grow < 1 || f.time - this.youngest < 2) fps = 60;
      U.uLamp.value = clamp(light.lit * 2.4) * f.night * grow;
      U.uSize.value = steps([[14, 5], [16, 11], [17, 18], [18.5, 34]], f.zoom) * devicePixelRatio;
    }
    if (this.loading) fps = Math.max(fps, 12);
    return fps;
  }

  /** Köprü altındaki düz yol çizgilerinin üstüne denizi yeniden çizer; yalnızca `ref` işaretli piksellere. */
  masked(ref: number | null) {
    for (const { water, shore } of Object.values(this.waters)) {
      for (const m of [water, shore]) {
        m.stencilWrite = ref !== null;
        m.stencilFunc = ref === null ? AlwaysStencilFunc : EqualStencilFunc;
        m.stencilRef = ref ?? 0;
      }
    }
  }

  dispose() {
    this.pool.stop();
    for (const scene of [this.sea, this.town]) scene.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const m of [this.skirt, this.building, this.buildingShadow, this.tree, this.treeShadow, this.lamp, this.plainShadow]) m.dispose();
    for (const pair of Object.values(this.waters)) {
      pair.water.dispose();
      pair.shore.dispose();
    }
  }
}

