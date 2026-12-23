/**
 * Haritanın içindeki 3D sahne. MapLibre'nin kendi tuvaline çizer: yapılar sokağın üstünde durur,
 * gün videosuna girer, yazılar hep üstte kalır.
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap, VectorTileSource } from "maplibre-gl";
import {
  AdditiveBlending,
  AlwaysStencilFunc,
  BufferAttribute,
  BufferGeometry,
  Camera,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  ReplaceStencilOp,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";
import type { Fleet, SquadName } from "../map/fleet";
import type { Network } from "../map/network";
import { streetCat } from "./cat";
import { City, SHADE_LAYER } from "./city/city";
import { GRADE_FRAGMENT, SCREEN_VERTEX, SKY_FRAGMENT, RIDGE_FRAGMENT, RIDGE_VERTEX, SPAN_FRAGMENT, SPAN_VERTEX } from "./city/shaders";
import { Glow } from "./glow";
import { Crowd, type WaitingStop } from "./crowd";
import { buildFishermen, buildLandmark, buildSpan } from "./landmarks";
import { type Light, lightAt, makeLight, raw } from "./light";
import { type Landmark, LANDMARKS, STREET_CATS, type StreetCat } from "./places";
import { SIGHTS } from "./sights";
import { clamp, deckHeight, floodlit, type Frame, TUBE, ORIGIN, raised, RAISED_ZOOM, smooth, snowed, steps, toWorld, WATER_SPANS, withSnow } from "./space";
import { SPANS, TURN } from "./spans";
import { newYear } from "./state";
import { type Escort, type Hero, Traffic } from "./traffic";
import { Traveller } from "./traveller";
import { type Sky, Weather } from "./weather";
import { Dolphins, Fireworks, Gulls, Plane } from "./wildlife";

/** Yapının ekrandaki en küçük boyu, piksel. */
const LANDMARK_PIXELS: [number, number][] = [[9.5, 26], [11, 34], [12.5, 44], [14, 54], [15, 52], [16, 44]];
/** Uzaktan halatlar kaybolmasın diye köprünün kalınlık basamakları. */
const THICK: [zoom: number, thick: number][] = [[15, 1], [RAISED_ZOOM, 1.8], [11.8, 4.5], [0, 10]];

/** Köprünün üstünden geçen hat çizgisi. */
export interface Ribbon {
  from: [lon: number, lat: number];
  to: [lon: number, lat: number];
  color: string;
  /** Ağ çizgisinin kalınlığına göre oran. */
  width: number;
  alpha: number;
}

const SIGHT_IDS = new Set(SIGHTS.map((s) => s.id));

interface Model {
  info: Landmark;
  node: Group;
  shade: Mesh;
  /** Uzaktayken hangi gerçek boya göre büyütüleceği. */
  size: number;
  x: number;
  y: number;
  /** 0 gizli, 1 yerinde; belirirken zıplayarak büyür. */
  shown: number;
  hop: number;
}

export interface Hit3D {
  landmark?: Landmark;
  cat?: StreetCat;
  vehicle?: { pattern: number; trip: number };
}

export interface StageState {
  clock: number;
  night: number;
  motion: boolean;
  sky: Sky;
  strength: number;
  wind: number;
  /** 0 açık, 1 kapalı. */
  cloud: number;
  /** Tek hat, yolculuk gibi sahnelerde yapılar solar, konu öne çıkar. */
  busy: number;
  shelters: boolean;
  /** Gezi bölümünde yerler daha uzaktan görünür. */
  exploring: boolean;
}

export class Stage implements CustomLayerInterface {
  readonly id = "alive";
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;
  /** Bu karede istenen tazeleme hızı; 0 ise sahne durgun. */
  fps = 0;
  state: StageState = { clock: 43200, night: 0, motion: true, sky: "clear", strength: 1, wind: 0, cloud: 0, busy: 40, shelters: true, exploring: false };

  private map!: MapLibreMap;
  private renderer!: WebGLRenderer;
  private camera = new Camera();
  private scene = new Scene();
  private heaven = new Scene();
  private sun = new DirectionalLight("#fff4e2", 2.3);
  private air = new HemisphereLight("#ffffff", "#c9d3d0", 2.1);
  private stone = withSnow(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), true);
  private cables = new MeshBasicMaterial({ vertexColors: true });
  private models: Model[] = [];
  private spans: { info: Landmark; node: Group; levels: (Group | null)[]; x: number; y: number }[] = [];
  private fishermen: Mesh | null = null;
  /** Yoldayken sokak kedileri saklanır: haritadaki tek kedi yolcunun kendisidir. */
  alone = false;
  private cats: { cat: StreetCat; mesh: Mesh; x: number; y: number; z: number; hop: number }[] = [];
  private traffic = new Traffic();
  readonly traveller = new Traveller();
  /** Kameranın birazdan varacağı yer; şehir oraya önceden kurulur. */
  expect(at: { lon: number; lat: number } | null) {
    this.city.soon = at && toWorld(at.lon, at.lat);
  }
  private hero: Hero | null = null;
  city!: City;
  /** Açılıştaki vapur ve öteki araçların beliriş oranı. */
  escort: Escort | null = null;
  appear = 1;
  private glow: Light = makeLight();
  /** Deniz ve binalar yolların altında kendi katmanlarında çizilir. */
  readonly passes: { layer: CustomLayerInterface; before: "water" | "routes" | "walk" }[] = [
    { layer: this.pass("alive-sea", () => this.renderer.render(this.city.sea, this.camera)), before: "water" },
    { layer: this.pass("alive-city", (gl) => this.drawCity(gl)), before: "routes" },
    { layer: this.pass("alive-patch", (gl) => this.patchSea(gl)), before: "walk" },
  ];
  private sky = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: SCREEN_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uHorizonY: { value: 2 }, uAspect: { value: 1 }, uNight: { value: 0 }, uCloud: { value: 0 }, uTime: { value: 0 }, uTurn: { value: 0 }, uPhase: { value: 0.5 }, uMoonlight: { value: 0 }, uStars: { value: 0 },
        uDisc: { value: new Vector2(9, 9) }, uZenith: { value: new Vector3() }, uHorizon: { value: new Vector3() }, uSunColor: { value: new Vector3() }, uFog: { value: new Vector3() },
      }, // prettier-ignore
    }),
  );
  private grade = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      vertexShader: SCREEN_VERTEX,
      fragmentShader: GRADE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uGrade: { value: new Vector3() }, uAmount: { value: 0 }, uAspect: { value: 1 }, uToward: { value: new Vector2() }, uDisc: { value: new Vector2(9, 9) } },
    }),
  );
  private crowd = new Crowd();
  private gulls = new Gulls();
  private dolphins = new Dolphins();
  private plane = new Plane();
  private fireworks = new Fireworks();
  private weather = new Weather();
  private view = new Matrix4();
  private ribbons = new Mesh(
    new BufferGeometry(),
    new ShaderMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -16,
      uniforms: { width: { value: 1 } },
      vertexShader: `attribute vec2 out2; attribute vec4 tone; uniform float width; varying vec4 vTone;
        void main() { vTone = tone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(out2 * width, 0.0), 1.0); }`,
      fragmentShader: "varying vec4 vTone; void main() { gl_FragColor = vTone; }",
    }),
  );
  private bloom = new Glow();
  /** Hatlar açılışta damar gibi parlarken geçici olarak artar. */
  surge = 0;
  /** Açılışta karşı kıyının puslu sırtı, 0..1. */
  ridge = 0;
  /** Kamera her karede kıpırdıyor. */
  rolling = false;
  /** 2 hepsi, 1 hale kapalı, 0 en sade. Kare hızı düşünce kendiliğinden iner. */
  quality = 2;
  private haze = new Color();
  private sea = new Color();
  private last = performance.now();
  private frame: Frame = { time: 0, clock: 0, zoom: 10, pitch: 0, bearing: 0, mpp: 38, night: 0, center: [0, 0], motion: true };

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.camera.matrixAutoUpdate = false;
    this.scene.add(
      this.sun, this.sun.target, this.air, this.traffic.group, this.crowd.group, this.gulls.mesh,
      this.dolphins.group, this.plane.group, this.fireworks.points, this.weather.group, this.ribbons,
      this.grade, this.trail, this.traveller.group, this.tube, this.hill,
    );
    // Gökyüzü kendi sahnesinde ve en önce: kuleler önünde kalsın.
    this.heaven.add(this.sky);
    this.trail.frustumCulled = false;
    this.tube.frustumCulled = this.hill.frustumCulled = false;
    // Yapılardan önce çizilir: camiler sırtın önünde durur.
    this.hill.renderOrder = -5;
    this.hill.visible = false;
    this.tube.renderOrder = 0.3;
    this.trail.renderOrder = 7;
    this.trail.visible = false;
    for (const [mesh, order] of [[this.sky, -10], [this.grade, 15]] as const) {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
    }
    this.ribbons.frustumCulled = false;
    this.ribbons.renderOrder = 1.5;
    this.buildCity();
  }

  onRemove() {
    // Tuval haritanın: bağlam kapatılmaz, yalnızca bu sahnenin tamponları geri verilir.
    this.city.shadows.clear();
    this.scene.traverse((node) => {
      const { geometry, material } = node as Mesh;
      geometry?.dispose();
      for (const m of Array.isArray(material) ? material : [material]) m?.dispose();
    });
    this.scene.clear();
    this.city.dispose();
    this.bloom.dispose();
    this.renderer.dispose();
  }

  private buildCity() {
    const cleared = LANDMARKS.filter((l) => l.clear).map((l): [number, number, number] => [...toWorld(l.lon, l.lat), l.clear!]);
    this.city = new City(() => (this.map.getSource("omt") as VectorTileSource | undefined)?.tiles?.[0] ?? null, cleared);
    const shade = new MeshBasicMaterial({ color: "#0c1a22", transparent: true, opacity: 0.1, depthWrite: false });
    const disc = new CircleGeometry(1, 28);
    const raise = (info: Landmark) => {
      const [x, y] = toWorld(info.lon, info.lat);
      const span = SPANS.findIndex((s) => s.id === info.id);
      const node = new Group();
      node.rotation.z = ((TURN[info.id] ?? 0) * Math.PI) / 180;
      node.position.set(x, y, 0);
      this.scene.add(node);
      if (span >= 0) {
        this.spans.push({ info, node, levels: THICK.map(() => null), x, y });
        this.mirrorSpan(SPANS[span], node);
        return;
      }
      const geometry = buildLandmark(info);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const mesh = new Mesh(geometry, this.stone);
      mesh.renderOrder = 1;
      node.add(mesh);
      this.addShadow(mesh);
      const reach = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
      const floor = new Mesh(disc, shade);
      floor.scale.set((box.max.x - box.min.x) * 0.53, (box.max.y - box.min.y) * 0.53, 1);
      floor.position.set((box.max.x + box.min.x) / 2, (box.max.y + box.min.y) / 2, 0);
      floor.visible = !info.fixed && reach < 46;
      node.add(floor);
      this.models.push({ info, node, shade: floor, size: Math.max(info.height, reach * 0.62), x, y, shown: 0, hop: 0 });
    };
    // Açılışta görünenler hemen, ötekiler her karede birkaçı: ilk görüntü altmış yapıyı beklemez.
    const first = new Set(["kiz-kulesi", "ayasofya", "sultanahmet-camii", "suleymaniye", "topkapi", "yeni-cami", "galata-kulesi"]);
    this.pending = LANDMARKS.filter((l) => {
      if (first.has(l.id)) raise(l);
      return !first.has(l.id);
    }).map((l) => () => raise(l));
    const paint = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    for (const cat of STREET_CATS) {
      const mesh = new Mesh(streetCat(cat.coat), paint);
      const [x, y] = toWorld(cat.lon, cat.lat);
      mesh.position.set(x, y, 0);
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.cats.push({ cat, mesh, x, y, z: 0, hop: 0 });
    }
  }

  /** Gölge, modelin geometrisini ve o anki yerini paylaşan ikinci bir çizimdir. */
  private addShadow(mesh: Mesh) {
    const twin = new Mesh(mesh.geometry, this.city.plainShadow);
    twin.matrixAutoUpdate = false;
    twin.frustumCulled = false;
    twin.layers.set(SHADE_LAYER);
    this.twins.push({ twin, mesh });
    this.city.shadows.add(twin);
  }
  private pending: (() => void)[] = [];
  private twins: { twin: Mesh; mesh: Mesh }[] = [];

  private pass(id: string, draw: (gl: WebGL2RenderingContext) => void): CustomLayerInterface {
    return {
      id,
      type: "custom",
      renderingMode: "3d",
      render: (gl, input) => {
        if (!this.renderer) return;
        this.aim(input);
        this.renderer.resetState();
        this.renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.depthRange(0, 1);
        draw(gl as WebGL2RenderingContext);
        this.renderer.resetState();
      },
    };
  }

  private drawCity(gl: WebGL2RenderingContext) {
    for (const { twin, mesh } of this.twins) {
      let shown = this.frame.zoom > 13.2;
      for (let o: typeof mesh.parent = mesh; o; o = o.parent) shown &&= o.visible;
      twin.visible = shown;
      if (shown) twin.matrix.copy(mesh.matrixWorld);
      twin.matrixWorldNeedsUpdate = true;
    }
    this.clearStencil(gl);
    this.renderer.clearDepth();
    this.camera.layers.set(SHADE_LAYER);
    this.renderer.render(this.city.town, this.camera);
    this.camera.layers.set(0);
    this.renderer.render(this.city.town, this.camera);
    this.returnStencil(gl);
  }

  private clearStencil(gl: WebGL2RenderingContext) {
    gl.stencilMask(0xff);
    gl.clearStencil(0);
    gl.clear(gl.STENCIL_BUFFER_BIT);
  }

  /** Köprülerin altı: önce dikdörtgenler işaretlenir, sonra deniz yalnızca oraya çizilir. */
  private patchScene: Scene | null = null;
  private patchSea(gl: WebGL2RenderingContext) {
    if (!raised.on) return;
    if (!this.patchScene) {
      this.patchScene = new Scene();
      const mark = new MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, side: DoubleSide });
      Object.assign(mark, { stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp });
      for (const [a, b] of WATER_SPANS) {
        const [[ax, ay], [bx, by]] = [toWorld(...a), toWorld(...b)];
        const quad = new Mesh(new PlaneGeometry(Math.hypot(bx - ax, by - ay), 84), mark);
        quad.position.set((ax + bx) / 2, (ay + by) / 2, 0);
        quad.rotation.z = Math.atan2(by - ay, bx - ax);
        quad.frustumCulled = false;
        this.patchScene.add(quad);
      }
    }
    this.clearStencil(gl);
    this.renderer.render(this.patchScene, this.camera);
    this.city.masked(1);
    this.renderer.render(this.city.sea, this.camera);
    this.city.masked(null);
    this.returnStencil(gl);
  }

  private returnStencil(gl: WebGL2RenderingContext) {
    // Harita karo kırpmak için aynı tamponu kullanır: temizlenir ve yeniden çizmesi istenir.
    this.clearStencil(gl);
    const painter = (this.map as unknown as { painter: { currentStencilSource?: string; nextStencilID: number } }).painter;
    painter.currentStencilSource = undefined;
    painter.nextStencilID = 1;
  }

  // --- Dışarıdan --------------------------------------------------------------------

  drawTraffic(fleet: Fleet | null, net: Network | null, only: ReadonlySet<SquadName>, paint: Uint8Array) {
    this.sense();
    if (only.size || this.hero || this.escort) this.traffic.update(fleet, net, this.frame, only, this.hero, paint, this.escort, this.appear);
    else this.traffic.clear();
  }

  /** Yalnızca köprü üstünde kalan parçalar çizilir. */
  setRibbons(parts: Ribbon[]) {
    const [position, out, tone, index] = [[], [], [], []] as number[][];
    const before = raised.on;
    raised.on = true;
    const paint = new Color();
    for (const r of parts) {
      const [ax, ay] = toWorld(...r.from);
      const [bx, by] = toWorld(...r.to);
      const length = Math.hypot(bx - ax, by - ay);
      if (length < 0.5) continue;
      paint.set(r.color).convertLinearToSRGB();
      const [nx, ny] = [(-(by - ay) / length) * r.width, ((bx - ax) / length) * r.width];
      // Uzun parçalar rampanın eğrisini izlesin diye bölünür.
      const n = Math.ceil(length / 40);
      for (let i = 0; i <= n; i++) {
        const [x, y] = [ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n];
        const z = deckHeight(x, y);
        const k = position.length / 3;
        position.push(x, y, z + 1.2, x, y, z + 1.2);
        out.push(nx, ny, -nx, -ny);
        for (let side = 0; side < 2; side++) tone.push(paint.r, paint.g, paint.b, r.alpha);
        // Yerdeki parçayı harita zaten çiziyor.
        if (i && z > 0.05) index.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
    raised.on = before;
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("out2", new BufferAttribute(new Float32Array(out), 2));
    g.setAttribute("tone", new BufferAttribute(new Float32Array(tone), 4));
    g.setIndex(index);
    this.ribbons.geometry.dispose();
    this.ribbons.geometry = g;
  }

  /** Gezi rotası: duraklar arasında havada kavis çizen, üstünde ışık yürüyen ip. */
  private trail = new Mesh(
    new BufferGeometry(),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { width: { value: 1 }, time: { value: 0 }, tone: { value: new Vector3() }, rise: { value: 1 } },
      vertexShader: `attribute vec2 out2; attribute float along; uniform float width, rise; varying float vAlong, vSide;
        void main() { vAlong = along; vSide = sign(out2.x + out2.y * 0.001); vec3 p = position; p.z *= rise; p.xy += out2 * width;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float time; uniform vec3 tone; varying float vAlong;
        void main() { float dash = smoothstep(0.42, 0.5, abs(fract(vAlong * 9.0 - time * 0.35) - 0.5) * 2.0 + 0.12);
          float comet = pow(fract(vAlong - time * 0.09), 14.0);
          gl_FragColor = vec4(mix(tone, vec3(1.0), comet * 0.8), max(dash * 0.92, comet)); }`,
    }),
  );
  /** Yarımadanın ve Galata'nın sırtı; gerçek tepelerin boyuna yakın. */
  private hill = (() => {
    const lines: [lon: number, lat: number, high: number][][] = [
      [[28.9872, 41.0162, 6], [28.9845, 41.0125, 34], [28.9805, 41.0085, 42], [28.976, 41.0062, 40], [28.97, 41.0055, 34], [28.962, 41.0045, 44], [28.952, 41.0048, 38], [28.942, 41.0035, 30], [28.93, 40.9985, 26], [28.915, 40.9925, 22], [28.89, 40.985, 18]],
      [[28.9805, 41.0165, 12], [28.972, 41.0135, 40], [28.964, 41.0165, 52], [28.953, 41.019, 56], [28.944, 41.026, 48]],
      [[28.9715, 41.0225, 10], [28.9742, 41.0258, 44], [28.978, 41.0305, 60], [28.985, 41.0365, 72], [28.993, 41.0405, 58], [29.002, 41.0438, 46], [29.01, 41.0475, 54]],
    ];
    const [position, top, index] = [[], [], []] as number[][];
    for (const line of lines) {
      const at = line.map(([lon, lat, high]) => [...toWorld(lon, lat), high]);
      const n = 60;
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * (at.length - 1);
        const k = Math.min(at.length - 2, Math.floor(u));
        const r = u - k;
        const [x, y, h] = [0, 1, 2].map((d) => at[k][d] + (at[k + 1][d] - at[k][d]) * r);
        // Çatıların tırtığı: sırtın üstü ip gibi düz değildir.
        const rough = h * (1 + 0.1 * Math.sin(i * 1.9) + 0.07 * Math.sin(i * 4.7 + 1));
        const edge = Math.min(1, i / 4, (n - i) / 6);
        for (const up of [0, 1]) {
          position.push(x, y, up ? rough * 1.12 : 0);
          top.push(up, edge);
        }
        const first = position.length / 3;
        if (i) index.push(first - 4, first - 3, first - 1, first - 4, first - 1, first - 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("aTop", new BufferAttribute(new Float32Array(top), 2));
    g.setIndex(index);
    return new Mesh(g, new ShaderMaterial({
      vertexShader: RIDGE_VERTEX,
      fragmentShader: RIDGE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { uHorizon: { value: new Vector3() }, uZenith: { value: new Vector3() }, uShow: { value: 0 }, uNight: { value: 0 } },
    }));
  })();

  /** Yürüyen kedinin önündeki binalar aralanır; araçta ve açık yerde gerek kalmaz. */
  private openFor(f: Frame, dt: number) {
    const { hole } = this.city;
    const { walk } = this.traveller;
    const want = walk && f.pitch > 40 ? 1 : 0;
    if (walk) [hole.x, hole.y] = toWorld(walk.lon, walk.lat);
    hole.z = clamp(f.mpp * 150, 26, 150);
    hole.w += (want - hole.w) * (f.motion ? 1 - Math.exp(-dt * 3) : 1);
    if (hole.w < 0.01) hole.w = 0;
  }

  /** Marmaray denizin altında: suyun içinden sızan soluk bir ışık, trenler geçerken kısa bir parıltı. */
  private tube = (() => {
    const at = TUBE.map(([lon, lat]) => toWorld(lon, lat));
    const [position, out, along, index] = [[], [], [], []] as number[][];
    const whole = at.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - at[i][0], p[1] - at[i][1]), 0);
    let gone = 0;
    at.forEach((p, i) => {
      const [a, b] = [at[Math.max(0, i - 1)], at[Math.min(at.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (i) gone += Math.hypot(p[0] - at[i - 1][0], p[1] - at[i - 1][1]);
      for (const side of [1, -1]) {
        position.push(p[0], p[1], 0.02);
        out.push((-(b[1] - a[1]) / l) * side, ((b[0] - a[0]) / l) * side);
        along.push(gone / whole, side);
      }
      const n = i * 2;
      if (i) index.push(n - 2, n - 1, n, n - 1, n + 1, n);
    });
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("out2", new BufferAttribute(new Float32Array(out), 2));
    g.setAttribute("aAlong", new BufferAttribute(new Float32Array(along), 2));
    g.setIndex(index);
    return new Mesh(g, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: { width: { value: 20 }, uTime: { value: 0 }, uNight: { value: 0 }, uTrain: { value: [-1, -1, -1, -1] } },
      vertexShader: `attribute vec2 out2, aAlong; uniform float width; varying vec2 vAt;
        void main() { vAt = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(out2 * width, 0.0), 1.0); }`,
      fragmentShader: `varying vec2 vAt; uniform float uTime, uNight, uTrain[4];
        void main() {
          float soft = exp(-vAt.y * vAt.y * 5.0) - 0.0067;
          float ends = smoothstep(0.0, 0.1, vAt.x) * smoothstep(1.0, 0.9, vAt.x);
          float a = 0.09 + 0.05 * sin(vAt.x * 90.0 - uTime * 0.8);
          for (int i = 0; i < 4; i++) if (uTrain[i] >= 0.0) a += 0.3 * exp(-pow((vAt.x - uTrain[i]) * 26.0, 2.0));
          vec3 tone = mix(vec3(0.86, 0.97, 1.0), vec3(0.55, 0.82, 1.0), uNight);
          gl_FragColor = vec4(tone, a * soft * ends * mix(0.95, 0.7, uNight));
        }`,
    }));
  })();
  setTrail(stops: { lon: number; lat: number }[] | null, color: string) {
    this.trail.visible = !!stops && stops.length > 1;
    if (!this.trail.visible) return;
    const [position, out, along, index] = [[], [], [], []] as number[][];
    for (let s = 1; s < stops!.length; s++) {
      const [ax, ay] = toWorld(stops![s - 1].lon, stops![s - 1].lat);
      const [bx, by] = toWorld(stops![s].lon, stops![s].lat);
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const [nx, ny] = [-(by - ay) / l, (bx - ax) / l];
      const n = 40;
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        const z = Math.sin(k * Math.PI) * l * 0.24 + 4;
        const first = position.length / 3;
        for (const side of [1, -1]) {
          position.push(ax + (bx - ax) * k, ay + (by - ay) * k, z);
          out.push(nx * side, ny * side);
          along.push(s - 1 + k);
        }
        if (i) index.push(first - 2, first - 1, first, first - 1, first + 1, first);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("out2", new BufferAttribute(new Float32Array(out), 2));
    g.setAttribute("along", new BufferAttribute(new Float32Array(along), 1));
    g.setIndex(index);
    this.trail.geometry.dispose();
    this.trail.geometry = g;
    const c = raw(color);
    this.trail.material.uniforms.tone.value.set(c.r, c.g, c.b);
  }

  setStops(stops: WaitingStop[]) {
    this.crowd.setStops(stops);
  }

  /** Kedinin bindiği araç; yaya iken null. */
  setHero(hero: Hero | null) {
    this.hero = hero;
    this.crowd.passed = hero?.passed ?? -1;
  }

  celebrate(seconds: number) {
    this.fireworks.light(seconds, this.now());
    this.fps = 60;
  }

  hop(id: string) {
    const model = this.models.find((m) => m.info.id === id);
    if (model) model.hop = 1;
    const cat = this.cats.find((c) => c.cat.id === id);
    if (cat) cat.hop = 1;
    this.fps = 60;
  }

  get settled() {
    return this.weather.settled;
  }

  /** İmlecin altındaki 3D nesne: önce kedi, sonra araç, sonra yapı. */
  pick(px: number, py: number): Hit3D | null {
    const canvas = this.map.getCanvas();
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const v = new Vector4();
    const at = (x: number, y: number, z: number): [number, number] => {
      v.set(x, y, z, 1).applyMatrix4(this.view);
      return v.w > 0 ? [((v.x / v.w + 1) / 2) * w, ((1 - v.y / v.w) / 2) * h] : [-1e5, -1e5];
    };
    /** Taban ile tepe arasındaki doğruya uzaklık. */
    const away = (x: number, y: number, tall: number) => {
      const [x0, y0] = at(x, y, 0);
      const [x1, y1] = at(x, y, tall);
      const [dx, dy] = [x1 - x0, y1 - y0];
      const k = clamp(((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy || 1));
      return Math.hypot(px - x0 - dx * k, py - y0 - dy * k);
    };
    for (const c of this.cats) if (c.mesh.visible && away(c.x, c.y, c.z) < 17) return { cat: c.cat };
    let best: { d: number; hit: Hit3D } | null = null;
    for (const t of this.traffic.targets) {
      const [x, y] = at(t.x, t.y, t.z);
      const d = Math.hypot(px - x, py - y);
      const near = Math.max(9, (t.length * 0.5) / this.frame.mpp);
      if (d < near && d < (best?.d ?? Infinity)) best = { d, hit: { vehicle: { pattern: t.pattern, trip: t.trip } } };
    }
    if (best) return best.hit;
    for (const m of this.models) {
      if (m.shown < 0.5) continue;
      const s = m.node.scale.x;
      const radius = clamp((m.size * s * 0.2) / this.frame.mpp, 11, 42);
      if (away(m.x, m.y, m.info.height * s) < radius) return { landmark: m.info };
    }
    for (const s of this.spans) {
      const { main, tower } = SPANS.find((x) => x.id === s.info.id)!;
      const a = s.node.rotation.z;
      for (const e of [-1, 1]) {
        if (away(s.x + Math.cos(a) * main * e, s.y + Math.sin(a) * main * e, tower * s.node.scale.z) < 11) return { landmark: s.info };
      }
    }
    return null;
  }

  // --- Çizim ------------------------------------------------------------------------

  private now() {
    return performance.now() / 1000;
  }

  private sense() {
    const { map, frame, state } = this;
    const center = map.getCenter();
    frame.time = this.now();
    frame.clock = state.clock;
    frame.zoom = map.getZoom();
    frame.pitch = map.getPitch();
    frame.bearing = map.getBearing();
    frame.mpp = 59070 / 2 ** frame.zoom;
    frame.night = state.night;
    frame.motion = state.motion;
    raised.on = frame.zoom >= RAISED_ZOOM;
    frame.center = toWorld(center.lng, center.lat);
  }

  /** Haritanın o anki kamerasını sahneye taşır; her katman çizilmeden önce çağrılır. */
  private aim(input: CustomRenderMethodInput) {
    const { frame: f, camera } = this;
    this.sense();
    // Harita kuşbakışıyken yükseklik ekranın yukarısına kaydırılır: yapılar yandan da görünür.
    const up = (f.bearing * Math.PI) / 180;
    const slant = 0.72 * (1 - smooth(8, 46, f.pitch));
    const shear = new Matrix4().set(
      1, 0, Math.sin(up) * slant, 0,
      0, 1, Math.cos(up) * slant, 0,
      0, 0, 1, 0,
      0, 0, 0, 1,
    ); // prettier-ignore
    const s = ORIGIN.unit;
    const place = new Matrix4().makeTranslation(ORIGIN.x, ORIGIN.y, 0).scale({ x: s, y: -s, z: s } as never);
    this.view.fromArray(input.defaultProjectionData.mainMatrix as unknown as number[]).multiply(place).multiply(shear);
    camera.projectionMatrix.copy(this.view);
    camera.projectionMatrixInverse.copy(this.view).invert();

  }

  render(gl: WebGL2RenderingContext | WebGLRenderingContext, input: CustomRenderMethodInput) {
    const { frame: f, renderer, camera } = this;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.aim(input);
    const up = (f.bearing * Math.PI) / 180;
    this.light();
    let fps = this.updateCity(f, dt);
    const { clientWidth, clientHeight } = this.map.getCanvas();
    const t = (this.tube.material as ShaderMaterial).uniforms;
    this.tube.visible = f.zoom > 11.5 && this.city.grounded;
    t.width.value = Math.max(9, 8 * f.mpp);
    t.uTime.value = f.motion ? f.time % 3600 : 0;
    t.uNight.value = f.night;
    t.uTrain.value = [0, 1, 2, 3].map((i) => this.traffic.diving[i] ?? -1);
    if (this.trail.visible) {
      this.trail.material.uniforms.time.value = f.motion ? f.time % 3600 : 0;
      this.trail.material.uniforms.width.value = 2.6 * f.mpp;
      if (f.motion) fps = Math.max(fps, 30);
    }
    this.paintSky(up, clientWidth / clientHeight);
    // Uzak mahalleler kara renginde bitmez, ufkun pusuna karışır.
    this.haze.copy(this.land).lerp(this.glow.horizon, 0.62 - f.night * 0.22);
    // Yağmurda deniz kurşuni olur.
    this.sea.copy(this.water).lerp(raw("#6d828c"), this.glow.gloom * 0.78);
    this.hill.visible = this.ridge > 0.01;
    if (this.hill.visible) {
      const u = this.hill.material.uniforms;
      u.uShow.value = this.ridge;
      u.uNight.value = f.night;
      for (const [name, c] of [["uHorizon", this.glow.horizon], ["uZenith", this.glow.zenith]] as const) u[name].value.set(c.r, c.g, c.b);
    }
    this.openFor(f, dt);
    fps = Math.max(fps, this.city.update(f, this.glow, this.sea, this.haze, this.weather.settled, this.state.wind, (clientHeight * 0.5) / Math.tan((this.map.getVerticalFieldOfView() * Math.PI) / 360)));
    this.traveller.perch = this.hero ? this.traffic.perch : null;
    const { sky: weather } = this.state;
    if (this.traveller.update(f, dt, { hat: newYear().week, umbrella: weather === "rain", scarf: weather === "snow" })) fps = 60;
    const boats = [...this.traffic.guests, ...this.traffic.targets.filter((t) => t.squad === "sea")];
    if (boats.length && f.motion && f.zoom > 13) fps = Math.max(fps, 30);
    if (this.rolling) fps = 60;
    if (this.gulls.update(f, boats)) fps = Math.max(fps, 40);
    if (this.dolphins.update(f)) fps = Math.max(fps, this.dolphins.group.visible ? 40 : 2);
    if (this.plane.update(f)) fps = Math.max(fps, 30);
    if (this.fireworks.update(f)) fps = 60;
    fps = Math.max(fps, this.crowd.update(f, this.state.busy, this.state.shelters));
    const canvas = this.map.getCanvas();
    const { sky, strength, wind } = this.state;
    if (this.weather.update(f, dt, sky, strength, wind, canvas.clientWidth, canvas.clientHeight)) fps = Math.max(fps, sky === "fog" ? 15 : 45);
    snowed.value = this.weather.settled;
    this.fps = f.motion ? fps : 0;

    renderer.resetState();
    renderer.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.depthRange(0, 1);
    renderer.clearDepth(); // yapılar ve araçlar altlığın kutu binalarının önünde
    if (this.sky.visible) renderer.render(this.heaven, camera);
    renderer.render(this.scene, camera);
    // Gece her ışık, gün batımında güneş ve sudaki izi ışır.
    const golden = clamp(1 - Math.abs(this.glow.altitude - 0.5) / 5.5);
    const shine = Math.max(f.night * (0.62 + this.surge), golden * 0.2);
    if (this.quality > 1 && shine > 0.03) {
      // Alacakaranlıkta gök hâlâ aydınlık: ondan parlak olmayan ışımaz.
      const { r, g, b } = this.glow.horizon;
      this.bloom.render(renderer, gl.drawingBufferWidth, gl.drawingBufferHeight, shine, clamp(Math.max(r, g, b) * 0.96 + 0.04, 0.48, 0.86));
    }
    renderer.resetState();
  }

  /** Işık gerçek güneşin yönünden gelir; gece ay ışığına ve projektörlere döner. */
  private light() {
    const n = this.frame.night;
    const { glow } = this;
    lightAt(this.state.clock, this.state.cloud, glow);
    this.sun.position.copy(glow.dir);
    this.sun.color.copy(glow.sun).convertSRGBToLinear();
    this.sun.intensity = 2.7 + n * 1.2;
    this.air.color.copy(glow.ambient).convertSRGBToLinear();
    this.air.groundColor.copy(glow.horizon).convertSRGBToLinear().multiplyScalar(0.7);
    this.air.intensity = 2.9 + n * 3.6;
    // Gece yapılar projektörle aydınlanır.
    this.stone.color.setRGB(1.06 - n * 0.56, 1.06 - n * 0.5, 1.06 - n * 0.34);
    // Projektörler hava iyice kararınca parlar.
    floodlit.value = n * n * clamp(0.35 + glow.lit * 1.6, 0.45, 1) * 1.1;
    if (n > 0.05) {
      const hue = this.frame.motion ? (this.frame.time * 0.018) % 1 : 0.6;
      this.cables.color.setHSL(hue, 0.85, 0.62).lerp(new Color("#8fa3ae"), 1 - n);
    } else this.cables.color.set("#8fa3ae");
  }

  /** Haritanın o anki deniz ve kara rengi; sahne aynı tonları kullanır. */
  setGround(water: [number, number, number], land: [number, number, number]) {
    this.water.setRGB(water[0] / 255, water[1] / 255, water[2] / 255, LinearSRGBColorSpace);
    this.land.setRGB(land[0] / 255, land[1] / 255, land[2] / 255, LinearSRGBColorSpace);
  }
  private water = raw("#a8cdd6");
  private land = raw("#eef1f0");
  private paintSky(up: number, aspect: number) {
    const { glow, frame: f } = this;
    const v = new Vector4();
    /** Sonsuzdaki bir yönün ekrandaki yeri. */
    const at = (x: number, y: number, z: number): [number, number] | null => {
      v.set(x, y, z, 0).applyMatrix4(this.view);
      return v.w > 1e-9 ? [v.x / v.w, v.y / v.w] : null;
    };
    const s = this.sky.material.uniforms;
    const horizon = at(Math.sin(up), Math.cos(up), 0);
    this.sky.visible = f.pitch > 62 && !!horizon && horizon[1] < 1.15;
    if (this.sky.visible) {
      s.uHorizonY.value = horizon![1];
      s.uAspect.value = aspect;
      s.uNight.value = f.night;
      s.uCloud.value = this.state.cloud;
      s.uTime.value = f.motion ? f.time % 7200 : 0;
      s.uTurn.value = up;
      // Güneş ufka inip kaybolunca yerini ay alır.
      const [a, e] = [(glow.azimuth * Math.PI) / 180, (glow.altitude * 0.62 * Math.PI) / 180];
      const { moon } = glow;
      s.uDisc.value.set(...((glow.altitude > -5 ? at(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)) : at(moon.x, moon.y, moon.z)) ?? [9, 9]));
      s.uPhase.value = glow.phase;
      s.uMoonlight.value = glow.moonlight;
      s.uStars.value = clamp((-glow.altitude - 5) / 5) * (1 - this.state.cloud);
      for (const [name, c] of [["uZenith", glow.zenith], ["uHorizon", glow.horizon], ["uSunColor", glow.sun], ["uFog", this.land]] as const) s[name].value.set(c.r, c.g, c.b);
    }
    const g = this.grade.material.uniforms;
    this.grade.visible = glow.gradeAlpha > 0.004;
    g.uGrade.value.set(glow.grade.r, glow.grade.g, glow.grade.b);
    g.uAmount.value = glow.gradeAlpha;
    g.uAspect.value = aspect;
    g.uDisc.value.copy(this.sky.visible && glow.altitude > -5 ? s.uDisc.value : new Vector2(9, 9));
    const toward = (glow.azimuth * Math.PI) / 180 - up;
    g.uToward.value.set(Math.sin(toward), Math.cos(toward));
  }

  private updateCity(f: Frame, dt: number): number {
    let fps = 0;
    if (this.city.grounded && this.pending.length) {
      const until = performance.now() + 4;
      while (this.pending.length && performance.now() < until) this.pending.shift()!();
      fps = 60;
    }
    const near = steps(LANDMARK_PIXELS, f.zoom);
    for (const m of this.models) {
      // Gezi bölümünde yalnızca gezilecek yerler, daha uzaktan.
      const { exploring } = this.state;
      const want = this.city.grounded && f.zoom >= m.info.from - (exploring ? 1.3 : 0) && (!exploring || SIGHT_IDS.has(m.info.id)) ? 1 : 0;
      if (m.shown !== want) {
        const step = f.motion ? dt * 2.4 : 1;
        m.shown = clamp(m.shown + Math.sign(want - m.shown) * step);
        fps = 60;
      }
      m.node.visible = m.shown > 0;
      if (!m.node.visible) continue;
      // Yerine otururken hafifçe taşıp geri gelir.
      const k = m.shown;
      const pop = want ? 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2 : k * k;
      const scale = m.info.fixed ? 1 : Math.max(1, (near * f.mpp) / m.size);
      m.hop = Math.max(0, m.hop - dt * 1.7);
      if (m.hop > 0) fps = 60;
      const bounce = Math.abs(Math.sin(m.hop * Math.PI * 2)) * m.hop;
      m.node.scale.set(scale * pop, scale * pop, scale * pop * (1 + bounce * 0.3));
      m.node.position.z = bounce * m.info.height * scale * 0.22;
    }

    const level = THICK.findIndex(([z]) => f.zoom >= z);
    const rise = raised.on ? 1 : Math.max(1, (steps([[9, 20], [11, 32], [12.5, 42], [13.6, 40]], f.zoom) * f.mpp) / 165);
    this.ribbons.visible = raised.on;
    this.ribbons.material.uniforms.width.value = (steps([[13, 4.6], [15, 8], [17, 15]], f.zoom) * f.mpp) / 2;
    for (const s of this.spans) {
      s.node.visible = this.city.grounded;
      s.levels[level] ??= this.buildLevel(s.info.id, THICK[level][1], !raised.on, s.node);
      s.levels.forEach((g, i) => g && (g.visible = i === level));
      s.node.scale.z = rise;
    }
    if (f.night > 0.05 && f.zoom > 11) fps = Math.max(fps, 6);
    const m = this.mirror.uniforms;
    m.uNight.value = f.night;
    m.uTime.value = f.motion ? f.time % 7200 : 4;
    m.uEye.value.copy(this.city.eye);
    m.uLong.value = clamp(f.mpp * 150, 120, 420);
    m.uTone.value.set(this.cables.color.r, this.cables.color.g, this.cables.color.b);

    if (f.zoom > 14.8 && !this.fishermen && !this.pending.length) {
      this.fishermen = new Mesh(buildFishermen(), this.stone);
      this.fishermen.renderOrder = 2;
      this.models.find((m) => m.info.id === "galata-koprusu")?.node.add(this.fishermen);
    }
    if (this.fishermen) this.fishermen.visible = f.zoom > 14.8;

    const grow = smooth(13.7, 14.3, f.zoom);
    const size = Math.max(1.4, steps([[14, 21], [16, 30], [18, 46]], f.zoom) * f.mpp * 0.75) * grow;
    for (const c of this.cats) {
      c.mesh.visible = grow > 0 && !this.alone;
      if (!c.mesh.visible) continue;
      c.hop = Math.max(0, c.hop - dt * 0.9);
      if (c.hop > 0) fps = 60;
      const jump = Math.abs(Math.sin(c.hop * Math.PI * 3)) * c.hop;
      const breathe = f.motion ? Math.sin(f.time * 2 + c.x) * 0.02 : 0;
      c.mesh.scale.set(size, size, size * (1 + breathe));
      c.mesh.position.z = jump * size * 0.9;
      c.z = size * 1.35;
      // Yüzü hep bize dönük, başını hafifçe çevirerek
      c.mesh.rotation.z = (-f.bearing * Math.PI) / 180 - Math.PI / 2 + (f.motion ? Math.sin(f.time * 0.5 + c.y) * 0.35 : 0) + (c.hop > 0 ? c.hop * Math.PI * 2 : 0);
      if (f.motion) fps = Math.max(fps, 20);
    }
    return fps;
  }

  /** Köprünün denizdeki ışığı: iki yana birer şerit, yalnızca bakana dönük olanı parlar. */
  private mirror = new ShaderMaterial({
    vertexShader: SPAN_VERTEX,
    fragmentShader: SPAN_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uEye: { value: new Vector3() }, uLong: { value: 320 }, uTime: { value: 0 }, uNight: { value: 0 }, uTone: { value: new Vector3(1, 1, 1) } },
  });
  private mirrorSpan(span: (typeof SPANS)[number], parent: Group) {
    const [position, edge, inward, index] = [[], [], [], []] as number[][];
    const n = 40;
    for (const side of [-1, 1]) {
      for (let i = 0; i <= n; i++) {
        const k = (i / n) * 2 - 1;
        for (const far of [0, 1]) {
          position.push(k * span.main * 1.06, side * span.width, 0);
          edge.push(k, far);
          inward.push(0, side);
        }
        const at = position.length / 3;
        if (i) index.push(at - 4, at - 3, at - 1, at - 4, at - 1, at - 2);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
    g.setAttribute("aEdge", new BufferAttribute(new Float32Array(edge), 2));
    g.setAttribute("aIn", new BufferAttribute(new Float32Array(inward), 2));
    g.setIndex(index);
    const mesh = new Mesh(g, this.mirror);
    mesh.frustumCulled = false;
    mesh.renderOrder = 0.4;
    parent.add(mesh);
  }

  private buildLevel(id: string, thick: number, far: boolean, parent: Group): Group {
    const { solid, cables } = buildSpan(SPANS.find((s) => s.id === id)!, thick, far);
    const group = new Group();
    const body = new Mesh(solid, this.stone);
    const ropes = new Mesh(cables, this.cables);
    body.renderOrder = ropes.renderOrder = 1;
    group.add(body, ropes);
    parent.add(group);
    return group;
  }
}
