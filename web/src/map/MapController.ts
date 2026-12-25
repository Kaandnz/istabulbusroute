/** Haritanın tamamı: altlık, ağ, hareketli araçlar ve seçili sahnenin çizimi. */

import { IconLayer, LineLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import {
  AttributionControl,
  type GeoJSONSource,
  type ImageSource,
  LngLatBounds,
  Map as MapLibreMap,
  type MapMouseEvent,
  Marker,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { type Landmark, LANDMARKS, landmarkOf } from "../alive/places";
import { sightOf, SIGHTS, spotOf } from "../alive/sights";
import { skyNow } from "../alive/sky";
import { layout } from "../layout";
import { horizonAt } from "../alive/skytone";
import type { Hit3D, Ribbon, Stage } from "../alive/stage";
import { deckHeight, toWorld, underSea, WATER_SPANS } from "../alive/space";
import { alive, newYear } from "../alive/state";
import { clock, DAY_SECONDS } from "../clock";
import { towardsText } from "../format";
import { onLang, t as translate } from "../i18n";
import { colorOf, groupColor, GROUPS, groupOfLine, inkOn, labelOf, lineOf } from "../lines";
import { crowdAt, getLive } from "../live";
import { modes } from "../modes";
import type { OpeningPlan } from "../opening/plan";
import { goldenView, OpeningShot } from "../opening/shot";
import { DAY, NIGHT } from "../palette";
import type { Group, LatLon, MapEvents, Pattern, Scene, ShapePoint, StopInfo } from "../types";
import { Fleet, type Squad, type SquadName } from "./fleet";
import "./map.css";
import type { StreetFlows } from "./flows";
import { locate, type Network, spot, upperBound } from "./network";
import { type Drawing, STREET_GROUPS, type StreetGroup } from "./drawing";
import { gatherPaths, type PathData } from "./paths";
import {
  ANCHOR_3D,
  ANCHOR_LABELS,
  ABOVE_WATER,
  ANCHOR_ROUTES,
  basemapPaint,
  buildStyle,
  css,
  FIRST_LABEL,
  mixRgb,
  skyAt,
} from "./style";
import { paintReach } from "./reach";
import { daylight } from "./sun";
import { type Shape, vehicleAtlas } from "./vehicles";
import { type Leg, Voyage, type VoyageStep } from "./voyage";

setWorkerUrl(workerUrl);

export interface MapPadding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type Position = [number, number];
type Zoomed = [zoom: number, value: number][];

const CITY = new LngLatBounds([28.74, 40.94], [29.24, 41.14]);
/** Canlı şehir açıkken genel bakış hafif eğik: kuleler ve köprüler ayağa kalkar. */
const CITY_PITCH = 44;
/** Tepeden bakışta ağın yoğun olduğu yer: Yenikapı, Mecidiyeköy, Kadıköy ve Üsküdar kadrajdadır. */
const ALL_LINES = new LngLatBounds([28.905, 40.975], [29.105, 41.095]);
const SIGHTSEEING = new LngLatBounds([28.925, 40.985], [29.085, 41.09]);
/** Eğik bakışta uzak kıyı küçülür; kıyıları kırpıp merkeze biraz yaklaşılır. */
const CITY_TILTED = new LngLatBounds([28.82, 40.965], [29.2, 41.1]);
const BUS_SPEED = 6; // m/sn; yalnızca ne sıklıkta çizileceğini kestirmek için
const ICON_ZOOM = 13;
/** Otobüsler de açıkken minibüsler ancak bu zumdan sonra görünür: sayıları otobüsün iki katı. */
const MINI_ZOOM = 13.4;
/** Trenin vagonları bu zumdan sonra okunur; öncesinde hattın içinde akan ışıktır. */
const CARS_ZOOM = 13.2;
/** İstasyon ve iskele adları şehir görünümünde bu zumda başlar. */
const STATION_NAMES_ZOOM = 12.8;
/** Bu zumdan sonra aracın üstünde hat kodu yazar. */
const CODE_ZOOM = 14.4;
const DRAW_MS = 1100;
/** Yan seçenek olarak en çok bu kadar güzergâh çizilir. */
const MAX_OTHERS = 16;
/** Seçili yolun parçaları: aktarmalı yolculukta her otobüsün kendi rengi olur. */
const ROUTES = ["scene-main", "scene-next", "scene-last"] as const;
/** Bu zumdan sonra araçlar düz simge değil 3D model. Vapur büyük ve seyrek, daha erken başlar. */
const SOLID_ZOOM: Record<SquadName, number> = { road: 13.6, mini: 13.6, rail: 13.6, sea: 12 };
const NOT_SOLID: ReadonlySet<SquadName> = new Set();
/** Oyunda hattın kendi rengi ipucu olmasın. */
const SECRET = { day: "#24353D", night: "#D5DFE3", major: false };

/** Sefer sayısına göre saydamlık: [en az, gündüz en çok, gece en çok, eğri] ve kalınlık çarpanı. */
const STREET_LOOK: Record<StreetGroup, { alpha: [number, number, number, number]; width: number }> = {
  minibus: { alpha: [12, 95, 105, 1.8], width: 0.7 },
  bus: { alpha: [20, 118, 185, 2.2], width: 1 },
  metrobus: { alpha: [120, 200, 190, 1], width: 1 },
};

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function at(stops: Zoomed, zoom: number): number {
  if (zoom <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, v1] = stops[i];
    if (zoom <= z1) {
      const [z0, v0] = stops[i - 1];
      return v0 + ((v1 - v0) * (zoom - z0)) / (z1 - z0);
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * İstasyonun kayıtlı yeri girişi olabilir, ray ise 100-200 m ötede. Raylı hat ve vapurda
 * daire çizginin üstüne konur; otobüs durağı kaldırımda, kendi yerinde kalır.
 */
function onLine<T extends LatLon>(stop: T, shape: ShapePoint[], frac: number, paint: Paint): T {
  if (!paint.major) return stop;
  const [lon, lat] = cut(shape, frac, frac)[0];
  return { ...stop, lon, lat };
}

const ALWAYS = { depthCompare: "always", depthWriteEnabled: false };
/** Araçlar bütün yazıların altında, bütün çizgilerin üstünde. */
const VEHICLES = { beforeId: ANCHOR_3D, parameters: ALWAYS };
const BELOW_RAIL = { beforeId: ANCHOR_ROUTES, parameters: ALWAYS };
const LETTERS =
  "ABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZabcçdefgğhıijklmnoöpqrsştuüvwxyzÂâÎîÛû0123456789-–./()'’:& ";

const collection = (features: Feature[]): FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

/** Bir hattın çizgi ve duraklarında kullanılan renk; ışığa göre biri seçilir. */
interface Paint {
  day: string;
  night: string;
  /** Raylı hat ve vapur: az durak, uzaktan da adıyla görünür. */
  major: boolean;
}
const paintOf = (id: string): Paint => ({
  day: colorOf(id, false),
  night: colorOf(id, true),
  major: ["rail", "ferry"].includes(groupOfLine(id)),
});
const paintOfKind = (kind: StopInfo["kind"]): Paint => ({
  day: groupColor(kind, DAY),
  night: groupColor(kind, NIGHT),
  major: kind === "rail" || kind === "ferry",
});

const lineFeature = (coordinates: Position[], role: string, paint: Paint): Feature<LineString> => ({
  type: "Feature",
  properties: { role, ...paint },
  geometry: { type: "LineString", coordinates },
});

const stopFeature = (
  stop: { id: number; name: string; lat: number; lon: number },
  paint: Paint,
  extra: { end: boolean; tag?: string; side?: "left" | "right" },
): Feature<Point> => ({
  type: "Feature",
  properties: { id: stop.id, name: stop.name, tag: "", side: "left", ...paint, ...extra },
  geometry: { type: "Point", coordinates: [stop.lon, stop.lat] },
});

/** Uç etiketi rotanın üstüne binmesin: rota doğuya gidiyorsa yazı solda (çapası sağda) durur. */
function sideAwayFrom(line: Position[], fromEnd: boolean): "left" | "right" {
  const tip = fromEnd ? line[line.length - 1] : line[0];
  const near = line.filter((p) => Math.hypot(p[0] - tip[0], p[1] - tip[1]) < 0.02);
  const drift = near.reduce((sum, p) => sum + p[0] - tip[0], 0);
  return drift > 0 ? "right" : "left";
}

/** Çizginin iki süre oranı arasında kalan parçası. */
function cut(shape: ShapePoint[], from: number, to: number): Position[] {
  const pointAt = (f: number): Position => {
    for (let i = 1; i < shape.length; i++) {
      if (shape[i][2] >= f) {
        const [x0, y0, f0] = shape[i - 1];
        const [x1, y1, f1] = shape[i];
        const r = f1 > f0 ? (f - f0) / (f1 - f0) : 0;
        return [x0 + (x1 - x0) * r, y0 + (y1 - y0) * r];
      }
    }
    const end = shape[shape.length - 1];
    return [end[0], end[1]];
  };
  const inner = shape.filter((p) => p[2] > from && p[2] < to).map((p): Position => [p[0], p[1]]);
  return [pointAt(from), ...inner, pointAt(to)];
}

/** Rota üzerinde gidiş yönünü gösteren ok ucu. */
function chevron(color: string): ImageData {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.strokeStyle = color;
  g.lineWidth = 5;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  g.moveTo(12, 8);
  g.lineTo(20, 16);
  g.lineTo(12, 24);
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

/** Şehir turu: yapı, zum ve ilk bakış yönü. Kuzeyden güneye, Boğaz'dan yarımadaya. */
const TOUR: [id: string, zoom: number, bearing: number][] = [
  ["kiz-kulesi", 17, -60],
  ["galata-kulesi", 16.9, 20],
  ["galata-koprusu", 15.9, 150],
  ["suleymaniye", 16, 40],
  ["ayasofya", 16.2, -20],
  ["sultanahmet-camii", 16.2, 200],
  ["dolmabahce", 15.9, 300],
  ["ortakoy-camii", 16.4, 80],
  ["bogazici-koprusu", 14.6, 20],
  ["rumeli-hisari", 16, 250],
  ["camlica-kulesi", 15.1, 320],
  ["haydarpasa", 16.2, 20],
];

export class MapController {
  private map: MapLibreMap;
  private overlay = new MapboxOverlay({ interleaved: true, layers: [] });
  private ready = false;
  private destroyed = false;
  private frame = 0;

  private net: Network | null = null;
  private fleet: Fleet | null = null;
  private flows: Record<StreetGroup, StreetFlows> | null = null;
  private flowData: Partial<Record<StreetGroup, { light: number; data: object }>> = {};
  private lanes: PathData | null = null;
  private railPaths: PathData | null = null;
  /** Raylı çizimin her noktası -> hat. */
  private railLine: Uint32Array = new Uint32Array(0);
  private railData: { light: number; data: object } | null = null;
  /** Hat -> GROUPS içindeki sıra. */
  private groupOf: Uint8Array = new Uint8Array(0);
  /** Hat başına üç bayt: araç gövdesi ve hattın kendi rengi, o anki ışıkta. */
  private body = new Uint8Array(0);
  private wake = new Uint8Array(0);
  private colorLight = -1;
  private focusPaths: { paint: Paint; data: PathData }[] = [];
  private mask: Uint8Array | null = null;
  private stops: StopInfo[] = [];
  private stopById = new Map<number, StopInfo>();

  private scene: Scene = { kind: "city" };
  private sceneKey = "";
  private padding: MapPadding = { left: 0, right: 0, top: 0, bottom: 0 };
  private picking = false;
  private markers: Marker[] = [];
  private tip: HTMLDivElement;
  private pointer: { x: number; y: number } | null = null;

  private light = -1;
  private snow = 0;
  private lightListeners = new Set<(k: number) => void>();
  private lastT = -1;
  private lastService = -1;
  private dirty = true;
  /** Rotanın çizilme animasyonu: başlangıç anı, bitince 0. */
  private drawing = 0;
  private networkOpacity = 0;
  private atlas = vehicleAtlas();
  private stopModes = () => {};
  private stopAlive = () => {};
  /** Açılış çekimi; oynarken kamera ve saat onundur. */
  private shot: OpeningShot | null = null;
  private wanted: { plan: OpeningPlan; began: () => void; nearly: () => void; done: () => void; rolling: boolean } | null = null;
  /** Hatların açılıştaki yayılışı, 0..1. */
  private reveal = 1;
  private stopLang = () => {};
  /** Adını sahnenin kendisinin yazdığı duraklar; genel katman bunları tekrar yazmaz. */
  private labelled: number[] = [];
  private codeFontReady = false;

  constructor(
    private container: HTMLElement,
    private events: MapEvents,
  ) {
    container.classList.add("map-root");
    this.tip = document.createElement("div");
    this.tip.className = "map-tip";
    this.tip.innerHTML = "<b></b><span></span>";

    this.light = daylight(clock.now());
    this.map = new MapLibreMap({
      container,
      style: buildStyle(this.light),
      bounds: CITY,
      minZoom: 8,
      maxZoom: 19,
      maxPitch: 78,
      // Üç kat keskinlik gözle seçilmez ama telefonda kareyi yarıya düşürür.
      pixelRatio: Math.min(devicePixelRatio, layout() === "wide" ? 2 : 2.2),
      canvasContextAttributes: { antialias: true },
      maxBounds: [
        [27.2, 40.3],
        [30.8, 41.95],
      ],
      attributionControl: false,
      fadeDuration: 150,
    });
    this.map.addControl(
      new AttributionControl({
        compact: layout() !== "wide",
        customAttribution:
          'Sefer ve duraklar: <a href="https://data.ibb.gov.tr" target="_blank" rel="noreferrer">İBB Açık Veri</a>',
      }),
      "bottom-right",
    );
    // MapLibre dar ekranda atıfı açık başlatıyor; haritayı örtmesin diye kapalı başlat.
    const fold = () => {
      const credit = container.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      credit?.classList.remove("maplibregl-compact-show");
      credit?.removeAttribute("open");
    };
    this.map.on("styledata", fold);
    this.map.once("idle", () => {
      fold();
      this.map.off("styledata", fold);
    });
    // Yatık bakışta ufka doğru karo sayısı katlanır; uzaktakiler zaten pusun içinde.
    this.map.setSourceTileLodParams(9.3, layout() === "wide" ? 2 : 1.4);
    // MapLibre 6 `transform` alanını kaldırdı, deck.gl 9.4 ise yüksekliği hâlâ oradan okuyor.
    if (!("transform" in this.map)) {
      Object.defineProperty(this.map, "transform", {
        get: () => ({ height: container.clientHeight, elevation: 0 }),
      });
    }
    container.append(this.tip);
    // Yazı tipi inmeden harf haritası üretilirse yedek tiple kalıcı olur.
    document.fonts
      .load('600 32px "Barlow Semi Condensed"', "34BZ")
      .then(() => (this.codeFontReady = this.dirty = true))
      .catch(() => (this.codeFontReady = true));

    this.stopModes = modes.subscribe(() => {
      if (!this.ready) return;
      this.applyMask();
      this.applyStopFilter();
      this.placeRibbons();
      this.hideTip();
      this.dirty = true;
    });
    this.stopAlive = alive.subscribe(() => this.wake3d());
    this.map.once("style.load", () => {
      if (this.destroyed) return;
      this.addSceneLayers();
      this.map.addControl(this.overlay);
      this.ready = true;
      for (const layer of ["label-road", "label-small", "label-suburb", "label-town", "label-water", "label-water-line", "stops-label", "stops-major-label", "rail-badges", "sights-label"])
        this.map.setPaintProperty(layer, "text-opacity-transition" as never, { duration: 420, delay: 0 } as never);
      this.applyHush();
      this.applyLight(this.light, true);
      this.applyStops();
      this.applyScene(false);
      this.wake3d();
      this.loop();
    });
    this.map.on("mousemove", (e) => {
      // Dokunmatik ekranda imleç yoktur; dokunuş ipucu kutusunu açık bırakmasın.
      if (!matchMedia("(hover: hover)").matches) return;
      this.pointer = { x: e.point.x, y: e.point.y };
      this.hover();
    });
    this.map.on("mouseout", () => {
      this.pointer = null;
      this.hideTip();
    });
    this.map.on("movestart", () => this.hideTip());
    // İki parmakla döndüren de haritayı eline almıştır; kadraj kendiliğinden geri dönmez.
    this.map.on("rotatestart", (e) => {
      if (!e.originalEvent) return;
      this.stopTour();
      this.touched = true;
    });
    for (const grab of ["dragstart", "wheel"] as const)
      this.map.on(grab, () => {
        this.stopTour();
        this.touched = true;
        if (this.guided) this.guided.free = performance.now() + 12_000;
        if (grab === "dragstart" && !this.voyage) this.events.onGrab();
      });
    this.map.on("move", () => (this.dirty = true));
    this.map.on("moveend", () => this.declutter());
    this.map.on("movestart", () => this.hush(true));
    this.map.on("moveend", () => this.hush(false));
    this.map.on("click", (e) => this.click(e));
  }

  // --- Dışarıya açık ---------------------------------------------------------------

  setNetwork(net: Network, drawing: Drawing) {
    this.net = net;
    this.prepare(net, drawing);
  }

  setStops(stops: StopInfo[]) {
    this.stops = stops;
    this.stopById = new Map(stops.map((s) => [s.id, s]));
    if (this.ready) this.applyStops();
  }

  setScene(scene: Scene) {
    this.scene = scene;
    if ((this.shot || this.wanted) && !this.vacant) this.endOpening();
    if (this.ready) this.applyScene(true);
  }

  /** Kullanıcı haritayı kendi eliyle kaydırdı mı; kaydırdıysa panel oynayınca kadraj değişmez. */
  private touched = false;

  /** `refit`: açılan veya kapanan yere göre sahneyi yeniden kadraja al. */
  setPadding(padding: MapPadding, refit = false) {
    const first = this.padding.left + this.padding.right + this.padding.bottom === 0;
    const { top, bottom } = this.padding;
    this.padding = padding;
    if (this.shot || this.wanted || this.arrived || this.guided) refit = false;
    if (refit && this.ready && !first && !this.touched && !this.voyage && !this.touring && (top !== padding.top || bottom !== padding.bottom) && this.framed()) this.fitScene(520, true);
    this.container.style.setProperty("--map-pad-bottom", `${padding.bottom}px`);
    this.container.style.setProperty("--map-pad-right", `${padding.right}px`);
    if (first && this.scene.kind === "city" && !this.wanted) this.fit(CITY, 0);
  }

  // --- Açılış -----------------------------------------------------------------------

  /** Harita kurulur kurulmaz çağrılır: saat geriye alınır, kamera suyun üstüne iner. Zemin inince çekim başlar. */
  open(plan: OpeningPlan, on: { began: () => void; nearly: () => void; done: () => void }) {
    this.wanted = { plan, ...on, rolling: false };
    if (plan.kind !== "still") clock.show(plan.from);
    this.reveal = 0;
    // Sahne hiç gelmezse (eski cihaz, kopuk bağlantı) ekran ilk karede kalmasın.
    setTimeout(() => this.wanted && !this.wanted.rolling && this.endOpening(), 9000);
  }

  /** Dokunan beklemez. */
  hurry() {
    if (this.shot?.resting) this.endOpening();
    else this.shot?.skip();
  }

  /** Kamera ve saat kullanıcıya geçer; bakış olduğu yerde kalır. */
  endOpening() {
    const { wanted, shot } = this;
    this.wanted = this.shot = null;
    if (!wanted) return;
    if (shot) shot.end();
    else clock.goLive();
    this.reveal = 1;
    this.dirty = true;
    this.applyHush();
    if (!wanted.rolling) wanted.began();
    if (!shot?.resting) wanted.done();
    if (!shot && this.ready) this.fitScene(0, true);
    // Panel alttan gelince Kız Kulesi onun üstünde kalsın.
    else if (shot && this.vacant && this.aerial) this.fitScene(1800, true);
    else if (shot && this.portrait && this.vacant) this.overlook(800);
  }

  private prepareShot() {
    const { wanted, stage } = this;
    if (!wanted || !stage || this.shot) return;
    this.shot = new OpeningShot(
      {
        map: this.map,
        stage,
        tall: () => this.container.clientHeight,
        padding: () => this.openingPadding(),
        reveal: (k) => {
          this.reveal = k;
        },
        ready: () => this.net !== null && this.fleet !== null,
      },
      wanted.plan,
      wanted.nearly,
      wanted.done,
    );
  }
  /** Uzun ekranda öndeki kıyı aşağıda kalsın, gökyüzüne yer açılsın. */
  private openingPadding() {
    const h = this.container.clientHeight;
    return { left: 0, right: 0, top: this.portrait ? Math.round(h * 0.1) : Math.round(h * 0.06), bottom: 0 };
  }

  setPicking(on: boolean) {
    this.picking = on;
    this.container.classList.toggle("map-picking", on);
    this.hideTip();
  }

  /** Gün ışığı değiştikçe (0 gece, 1 gündüz) ve abone olurken bir kez çağrılır. */
  onDaylight(listener: (k: number) => void): () => void {
    this.lightListeners.add(listener);
    listener(this.light);
    return () => this.lightListeners.delete(listener);
  }

  zoomIn() {
    this.map.zoomIn();
  }

  zoomOut() {
    this.map.zoomOut();
  }

  /** Kuşbakışı ile eğik görünüm arasında geçer; yeni durumu döner. */
  toggleTilt(): boolean {
    const tilted = this.map.getPitch() < 20;
    this.tilted = tilted;
    this.map.easeTo({
      pitch: tilted ? 55 : 0,
      bearing: tilted ? this.map.getBearing() : 0,
      duration: 700,
    });
    return tilted;
  }

  /** Bütün hatlar tepeden, kuzey yukarıda. Kapanınca olağan manzaraya döner. */
  private aerial = false;
  overview(on: boolean) {
    if (this.aerial === on) return;
    this.aerial = on;
    if (on) this.tilted = false;
    if (this.ready && this.vacant && !this.wanted && !this.shot) this.fitScene(1600, true);
  }

  canvas(): HTMLCanvasElement {
    return this.map.getCanvas();
  }

  /** Her kare çizildiğinde; tuval yalnızca bu sırada okunabilir. */
  onRender(listener: () => void): () => void {
    this.map.on("render", listener);
    return () => this.map.off("render", listener);
  }

  recenter() {
    this.aerial = false;
    this.fitScene(900, true);
  }

  get tilt(): boolean {
    return this.map.getPitch() >= 20;
  }

  private here: Marker | null = null;

  /** Konumun mavi noktası. `fly`: oraya da git. */
  setMe(at: LatLon | null, fly = false) {
    if (!at) {
      this.here?.remove();
      this.here = null;
      return;
    }
    this.here ??= new Marker({ element: Object.assign(document.createElement("div"), { className: "map-me" }) });
    this.here.setLngLat([at.lon, at.lat]).addTo(this.map);
    if (fly) this.map.flyTo({ center: [at.lon, at.lat], zoom: Math.max(15.2, this.map.getZoom()), padding: this.padding, duration: reducedMotion() ? 0 : 1600, essential: true });
  }

  /** Bir şeyi gösteren sahneler panelle birlikte yeniden kadraja girer; boş şehir yerinde durur. */
  private framed() {
    const { scene } = this;
    return scene.kind !== "city" && !(scene.kind === "plan" && !(scene.from && scene.to));
  }

  destroy() {
    this.destroyed = true;
    this.stopModes();
    this.stopAlive();
    this.stopLang();
    clearTimeout(this.settling);
    this.wanted = this.shot = null;
    this.leave();
    cancelAnimationFrame(this.frame);
    this.ready = false;
    this.markers.forEach((m) => m.remove());
    this.map.remove();
    this.tip.remove();
    this.lightListeners.clear();
    this.container.classList.remove("map-root", "map-picking", "map-hot");
  }

  // --- Canlı şehir ------------------------------------------------------------------

  private stage: Stage | null = null;
  private waking = false;
  private lastPaint = 0;
  /** İmlecin veya tıklamanın son gösterdiği araç; "Araca bin" onu seçer. */
  private pointed: { pattern: number; trip: number } | null = null;

  /** 3D sahne ayrı pakettir: harita açıldıktan sonra iner, kapatılınca katmanı kalkar. */
  private async wake3d(): Promise<void> {
    if (!this.ready || this.waking) return;
    const { on } = alive.get();
    if (on && !this.stage) {
      this.waking = true;
      try {
        const { Stage } = await import("../alive/stage");
        if (this.destroyed) return;
        const stage = new Stage();
        this.map.addLayer(stage, FIRST_LABEL);
        // Deniz yaması kalıp tamponunu harcar; ardından gelen kesikli çizgi hiç çizilmiyordu. Bu yüzden yürüyüşten sonra gelir.
        const place = { water: ABOVE_WATER, routes: ANCHOR_ROUTES, walk: "stops-mini" };
        for (const { layer, before } of stage.passes) this.map.addLayer(layer, place[before]);
        this.stage = stage;
      } catch (err) {
        console.warn("3D sahne açılamadı", err);
      } finally {
        this.waking = false;
      }
      if (!alive.get().on) return this.wake3d();
    } else if (!on && this.stage) {
      this.leave();
      for (const { layer } of this.stage.passes) this.map.removeLayer(layer.id);
      this.map.removeLayer(this.stage.id);
      this.stage = null;
    }
    this.hideTip();
    this.placeCrowd();
    this.applyScene(false);
    // Sayfa doğrudan bir yerle açıldıysa kamera sahne gelince yaklaşır.
    this.prepareShot();
    if (this.shot) {
      // Kamera açılış çekiminin.
    } else if (this.stage && (this.scene.kind === "explore" || (this.scene.kind === "place" && landmarkOf(this.scene.place.id)))) this.fitScene(1800, true);
    else if (this.stage && this.vacant && this.portrait && !this.touched) this.overlook(3400);
    // Kendi şehrimiz varken haritanın kutu binaları çizilmez.
    this.map.setLayoutProperty("building-3d", "visibility", this.stage ? "none" : "visible");
    this.applyLight(this.light, true);
    this.dirty = true;
  }

  /** Bu zumda 3D çizilecek takımlar; geri kalanı düz simge kalır. */
  private solid(zoom: number, focused: boolean): ReadonlySet<SquadName> {
    if (!this.stage || (this.scene.kind === "line" && this.scene.secret)) return NOT_SOLID;
    const names = (Object.keys(SOLID_ZOOM) as SquadName[]).filter((name) => zoom >= SOLID_ZOOM[name]);
    return new Set(focused || zoom >= MINI_ZOOM ? names : names.filter((n) => n !== "mini"));
  }

  private solidHit(x: number, y: number): Hit3D | null {
    return this.stage?.pick(x, y) ?? null;
  }

  private beats: number[] = [];
  private beat = 0;
  /**
   * Akıcılığı kollar: art arda kareler yavaşsa önce haleyi, sonra uzak binaları ve ekran keskinliğini kısar.
   * Yalnızca harita her karede çizilirken ölçer; duran haritada seyrek kare olağandır.
   */
  private pace(now: number) {
    const gap = now - this.beat;
    this.beat = now;
    const { stage } = this;
    if (!stage || stage.quality === 0 || stage.fps < 30 || gap > 400) {
      this.beats.length = 0;
      return;
    }
    this.beats.push(gap);
    if (this.beats.length < 45) return;
    const typical = [...this.beats].sort((a, b) => a - b)[28];
    this.beats.length = 0;
    if (typical < (layout() === "wide" ? 21 : 30)) return;
    stage.quality--;
    if (stage.quality === 0) {
      stage.city.spare = true;
      this.map.setPixelRatio(Math.min(this.map.getPixelRatio(), 1.4));
    }
  }

  /** Araçlar kıpırdamasa da martı, yağmur ve ışıklar için haritayı gerektiği kadar tazeler. */
  private breathe(t: number) {
    const { stage } = this;
    if (!stage) return;
    const sky = skyNow(t);
    Object.assign(stage.state, {
      clock: t,
      night: 1 - this.light,
      // Yoldayken ekran uzun süre açık kalır; dalga ve martı durur ki pil dayansın.
      motion: !reducedMotion() && !this.guided,
      sky: sky.sky,
      strength: sky.strength,
      wind: sky.wind,
      cloud: sky.cloud,
      exploring: this.scene.kind === "explore",
      busy: this.scene.kind === "line" ? (crowdAt(getLive(), this.scene.line.id, t) ?? 40) : 40,
      shelters: this.scene.kind !== "line" || ["bus", "minibus"].includes(groupOfLine(this.scene.line.id)),
    });
    // Yılbaşı gecesi, saat ister kendiliğinden ister kaydırılarak gece yarısını geçsin.
    if (newYear().night && t < 600) stage.celebrate(2);
    const now = performance.now();
    if (stage.fps && now - this.lastPaint > 1000 / stage.fps - 4) {
      this.lastPaint = now;
      this.map.triggerRepaint();
    }
  }

  /** Köprülerden geçen sokak parçaları ve raylar; ağ yüklenince bir kez bulunur. */
  private crossings: { group: Group; line: number; ends: [Position, Position]; width: number }[] | null = null;

  private findCrossings() {
    const { net, flows } = this;
    if (!net || !flows) return [];
    const out: NonNullable<MapController["crossings"]> = [];
    const near = (lon: number, lat: number) => WATER_SPANS.some(([a, b]) => {
      const pad = 0.007;
      return lon > Math.min(a[0], b[0]) - pad && lon < Math.max(a[0], b[0]) + pad && lat > Math.min(a[1], b[1]) - pad && lat < Math.max(a[1], b[1]) + pad;
    });
    for (const group of ["bus", "metrobus"] as const) {
      const f = flows[group];
      for (let i = 0; i < f.count; i++) {
        const [a, b]: [Position, Position] = [[f.from[i * 3], f.from[i * 3 + 1]], [f.to[i * 3], f.to[i * 3 + 1]]];
        if (near(...a) || near(...b)) out.push({ group, line: -1, ends: [a, b], width: f.weight[i] });
      }
    }
    const seen = new Set<string>();
    const rail = GROUPS.indexOf("rail");
    for (let p = 0; p < net.lineOf.length; p++) {
      const line = net.lineOf[p];
      if (this.groupOf[line] !== rail || lineOf(net.codes[line]).mode === "train") continue; // Marmaray denizin altından
      for (let k = net.offsets[p] + 1; k < net.offsets[p + 1]; k++) {
        const at = (v: number): Position => [net.lonlat[v * 2], net.lonlat[v * 2 + 1]];
        const [a, b] = [at(k - 1), at(k)];
        const key = `${line}|${a.map((v) => v.toFixed(4))}|${b.map((v) => v.toFixed(4))}`;
        if (seen.has(key) || !(near(...a) || near(...b))) continue;
        seen.add(key);
        out.push({ group: "rail", line, ends: [a, b], width: 0.9 });
      }
    }
    return out;
  }

  /** Köprü üstündeki çizgileri sahneye verir: şehirde bütün ağ, ötekilerde yalnızca seçilen yol. */
  private placeRibbons() {
    const { stage, net, scene } = this;
    if (!stage || !net) return;
    const night = this.light < 0.5;
    const parts: Ribbon[] = [];
    if (this.roaming()) {
      this.crossings ??= this.findCrossings();
      const on = modes.get();
      for (const c of this.crossings) {
        if (!on.has(c.group)) continue;
        const color = c.line < 0 ? groupColor(c.group, night ? NIGHT : DAY) : colorOf(net.codes[c.line], night);
        parts.push({ from: c.ends[0], to: c.ends[1], color, width: c.width, alpha: { rail: 1, metrobus: 0.85 }[c.group as string] ?? 0.5 });
      }
    } else if (scene.kind === "line" || scene.kind === "plan") {
      const chosen = scene.kind === "plan" ? scene.options[scene.selected] : null;
      const routes =
        scene.kind === "line"
          ? [{ path: scene.pattern.shape.map((p): Position => [p[0], p[1]]), paint: scene.secret ? SECRET : paintOf(scene.line.id) }]
          : (chosen?.legs ?? []).map((leg) => ({ path: cut(leg.shape, ...leg.frac), paint: paintOf(leg.line) }));
      for (const { path, paint } of routes) {
        for (let i = 1; i < path.length; i++) parts.push({ from: path[i - 1], to: path[i], color: night ? paint.night : paint.day, width: 0.95, alpha: 1 });
      }
      // Köprüden yürünen yol da tabliyenin üstünde görünsün.
      for (const { path } of chosen?.walks ?? []) {
        for (let i = 1; i < (path?.length ?? 0); i++) parts.push({ from: path![i - 1], to: path![i], color: night ? NIGHT.label : DAY.label, width: 0.4, alpha: 0.9 });
      }
    }
    stage.setRibbons(parts);
  }

  /** Seçili hattın duraklarına bekleyen yolcuları dizer. */
  private placeCrowd() {
    const { scene } = this;
    if (!this.stage) return;
    if (scene.kind !== "line" || scene.secret) {
      this.stage.setStops([]);
      return;
    }
    const { shape, stops } = scene.pattern;
    this.stage.setStops(
      stops.map((s) => {
        const [a, b] = cut(shape, Math.max(0, s.frac - 0.004), Math.min(1, s.frac + 0.004)).flatMap((p, i, all) =>
          i === 0 || i === all.length - 1 ? [p] : [],
        );
        const [lon, lat] = cut(shape, s.frac, s.frac)[0];
        return { lon, lat, angle: Math.atan2(b[1] - a[1], (b[0] - a[0]) * 0.7547), frac: s.frac };
      }),
    );
  }

  /** Kedi avında ipucu: kedinin mahallesine gider ama tam üstüne değil. */
  peek(at: LatLon) {
    const aside = () => (Math.random() - 0.5) * 0.007;
    this.map.flyTo({
      center: [at.lon + aside(), at.lat + aside() * 0.6],
      zoom: 14.7,
      padding: this.padding,
      duration: reducedMotion() ? 0 : 2600,
      essential: true,
    });
  }

  celebrate(seconds: number) {
    this.stage?.celebrate(seconds);
  }

  // --- Araca bin --------------------------------------------------------------------

  private voyage: { run: Voyage; keep: (scene: Scene) => boolean } | null = null;

  /** Güzergâhta şu an yolda olan sefer: tıklanan araç, yoksa ekranın ortasına en yakını. */
  private tripOn(pattern: number): number {
    const table = this.net?.trips[clock.service];
    if (!this.net || !table) return -1;
    const now = clock.now();
    const running = (i: number) => (now - table.start[i] + 2 * DAY_SECONDS) % DAY_SECONDS < table.duration[i];
    const { pointed } = this;
    if (pointed?.pattern === pattern && table.pattern[pointed.trip] === pattern && running(pointed.trip)) return pointed.trip;
    const center = this.map.getCenter();
    let [best, trip] = [Infinity, -1];
    for (let time = now; time <= now + DAY_SECONDS; time += DAY_SECONDS) {
      const end = upperBound(table.start, time);
      for (let i = upperBound(table.start, time - table.longest); i < end; i++) {
        if (table.pattern[i] !== pattern) continue;
        const f = (time - table.start[i]) / table.duration[i];
        if (f >= 0.97) continue;
        locate(this.net, pattern, f);
        // Yolun sonuna gelmiş araç yerine önünde yol olan seçilsin.
        const d = Math.hypot(spot.lon - center.lng, spot.lat - center.lat) * (1 + f);
        if (d < best) [best, trip] = [d, i];
      }
    }
    return trip;
  }

  canRide(pattern: number): boolean {
    return this.stage !== null && this.tripOn(pattern) >= 0;
  }

  /**
   * Hattın yoldaki aracına biner.
   * @returns binilecek araç yoksa false
   */
  ride(pattern: Pattern, report: (step: VoyageStep) => void, done: (finished: boolean, seen: string[]) => void): boolean {
    const net = this.net!;
    const trip = this.tripOn(pattern.id);
    if (!this.stage || trip < 0) return false;
    const table = net.trips[clock.service];
    const [start, duration] = [table.start[trip], table.duration[trip]];
    const elapsed = (clock.now() - start + 2 * DAY_SECONDS) % DAY_SECONDS;
    const line = net.codes[net.lineOf[pattern.id]];
    const leg: Leg = {
      kind: "ride",
      pattern: pattern.id,
      line,
      group: groupOfLine(line),
      color: colorOf(line, this.light < 0.5),
      f0: elapsed / duration,
      f1: 1,
      t0: start + elapsed,
      t1: start + duration,
      stops: pattern.stops.map((s) => ({ name: s.name, frac: s.frac })),
      trip,
    };
    const { service } = clock;
    this.travel([leg], false, (scene) => scene.kind === "line" && scene.pattern.id === pattern.id && clock.service === service, report, done);
    return true;
  }

  /** Planlanan yolculuğu baştan sona oynatır. */
  play(legs: Leg[], report: (step: VoyageStep) => void, done: (finished: boolean, seen: string[]) => void, within?: number): boolean {
    if (!this.stage || !this.net) return false;
    const key = this.sceneKey;
    this.travel(legs, true, (scene) => this.keyOf(scene) === key, report, done, within);
    return true;
  }

  private travel(legs: Leg[], directed: boolean, keep: (scene: Scene) => boolean, report: (step: VoyageStep) => void, done: (finished: boolean, seen: string[]) => void, within?: number) {
    this.leave();
    this.stopTour();
    this.arrived = false;
    this.map.stop();
    const run: Voyage = new Voyage(
      { map: this.map, container: this.container, net: this.net!, stage: this.stage!, calm: reducedMotion(), within },
      legs,
      directed,
      report,
      (finished) => {
        this.voyage = null;
        done(finished, run.seen);
        if (this.destroyed) return;
        this.roadNames(true);
        if (this.scene.kind === "line") for (const layer of ["stops-label", "stops-major-label"]) this.map.setLayoutProperty(layer, "visibility", "none");
        // Varış karesi, özet kartı kapanana kadar ekranda kalır.
        if (finished && directed) {
          this.arrived = true;
          // Özet kartı alttan gelir; kedi onun üstünde görünsün.
          if (this.portrait) this.map.easeTo({ padding: { left: 0, right: 0, top: 0, bottom: this.container.clientHeight * 0.46 }, duration: reducedMotion() ? 0 : 900, essential: true });
          if (this.light < 0.5) this.stage?.celebrate(4);
        } else this.fitScene(1500, true);
      },
    );
    this.voyage = { run, keep };
    this.roadNames(false);
    this.hideTip();
  }

  private guided: { angle: number; free: number } | null = null;
  /** Yoldayım: kedi kullanıcının yerinde durur, harita onu arkasından izler. Elle kaydırılınca bir süre bırakır. */
  follow(at: LatLon | null, heading: number | null = null, ahead: LatLon | null = null) {
    const traveller = this.stage?.traveller;
    if (!at) {
      if (!this.guided) return;
      this.guided = null;
      if (this.stage) this.stage.alone = false;
      traveller?.end();
      if (!this.destroyed) this.fitScene(1200, true);
      return;
    }
    const first = !this.guided;
    this.guided ??= { angle: this.map.getBearing(), free: 0 };
    if (heading !== null) this.guided.angle = heading;
    if (first) traveller?.begin("#d3202e");
    if (this.stage) this.stage.alone = true;
    const before = traveller?.walk;
    const moving = !!before && Math.hypot((before.lon - at.lon) * 84010, (before.lat - at.lat) * 111050) > 0.6;
    if (traveller) traveller.walk = { lon: at.lon, lat: at.lat, angle: ((90 - this.guided.angle) * Math.PI) / 180, moving };
    this.dirty = true;
    if (performance.now() < this.guided.free) return;
    const h = this.container.clientHeight;
    // Yolcu altta, varacağı yer üstte: ikisi arası görünen haritanın yarısı kadar yer tutar.
    const far = ahead ? Math.hypot((ahead.lon - at.lon) * 84_010, (ahead.lat - at.lat) * 111_050) : 0;
    const zoom = Math.min(16.6, Math.max(13, Math.log2((40_075_017 * Math.cos((at.lat * Math.PI) / 180) * h * 0.26) / (512 * Math.max(far, 60)))));
    const k = ahead ? 0.42 : 0;
    this.map.easeTo({
      center: [at.lon + ((ahead?.lon ?? at.lon) - at.lon) * k, at.lat + ((ahead?.lat ?? at.lat) - at.lat) * k], zoom, pitch: this.canTilt ? 58 - Math.max(0, 16 - zoom) * 6 : 0, bearing: this.canTilt ? this.guided.angle : 0,
      padding: layout() === "wide" ? { left: 440, right: 0, top: 0, bottom: 0 } : { left: 0, right: 0, top: h * 0.12, bottom: h * 0.4 },
      duration: reducedMotion() ? 0 : first ? 1600 : 1000, ...(first ? {} : { easing: (x: number) => x }), essential: true,
    }); // prettier-ignore
  }

  /** Yolda uğranacak yeri yakından gösterir. */
  lookAt(at: LatLon) {
    this.touched = true;
    this.map.easeTo({ center: [at.lon, at.lat], zoom: 16, duration: reducedMotion() ? 0 : 1400, essential: true });
  }

  private arrived = false;
  /** Varış kartı kapandı: kedi kalkar, harita yolculuğun tamamına döner. */
  settle() {
    if (!this.arrived) return;
    this.arrived = false;
    this.stage?.traveller.end();
    if (!this.voyage) this.fitScene(1500, true);
  }

  /** Süren yolculuk; hız, kamera ve duraklatma düğmeleri buna dokunur. */
  get journey(): Voyage | null {
    return this.voyage?.run ?? null;
  }

  /** 3D sahne ve ağ hazır olunca doğru döner; canlı şehir kapalıysa açar. Yavaş bağlantıda on saniye bekler. */
  async raise(): Promise<boolean> {
    if (!alive.get().on) alive.set({ on: true });
    for (let i = 0; i < 100 && !this.destroyed; i++) {
      if (this.stage && this.net) return true;
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  }

  /** Yolculuk birazdan buradan başlayacak: binalar kart okutulurken insin. */
  expect(at: LatLon) {
    this.stage?.expect(at);
    this.dirty = true;
  }

  leave() {
    this.voyage?.run.finish(false);
  }

  // --- Yazılar ----------------------------------------------------------------------

  /** Manzaraya bakılıyor: harita yatık. */
  private get scenic() {
    return this.map.getPitch() > 38;
  }
  private hushed = false;
  private hushKey = "";
  private settling = 0;

  /**
   * Manzarada yazı azdır: kamera kıpırdarken yalnız simge yapıların adı kalır, durunca da ötekiler ancak
   * yaklaşınca belirir. Düz haritada semt adları yön bulmak için hep durur.
   */
  private hush(moving: boolean) {
    if (!this.ready) return;
    clearTimeout(this.settling);
    if (!moving && this.hushed) {
      this.settling = window.setTimeout(() => {
        this.hushed = false;
        this.applyHush();
      }, 260);
      return;
    }
    if (moving) this.hushed = true;
    this.applyHush();
  }

  private applyHush() {
    const { scenic, hushed } = this;
    const key = `${scenic}${hushed}${this.shot ? (this.shot.resting ? 1 : 2) : 0}`;
    if (key === this.hushKey || !this.ready) return;
    this.hushKey = key;
    this.dirty = true;
    /** Bu zumdan yakında belirir; `false` hiç görünmez. */
    const from = (zoom: number | false, most = 1) => (zoom === false ? 0 : zoom <= 0 ? most : ["interpolate", ["linear"], ["zoom"], zoom, 0, zoom + 0.6, most]);
    const looks: [layer: string, flat: unknown, tilted: unknown, move: unknown][] = [
      ["label-road", 1, from(15.8), 0],
      ["label-small", 1, from(15.2), scenic ? 0 : 0.6],
      ["label-suburb", 1, from(14.9, 0.85), scenic ? 0 : 1],
      ["label-town", 1, 0, scenic ? 0 : 1],
      ["label-water", 1, 0, scenic ? 0 : 1],
      ["label-water-line", 1, 0, scenic ? 0 : 1],
      ["stops-label", 1, from(16.1), 0],
      ["stops-major-label", 1, from(15.4), 0],
      ["rail-badges", 1, 0, scenic ? 0 : 1],
    ];
    // Açılış yazısız oynar; durunca yalnız üç ad belirir.
    this.map.setPaintProperty("sights-label", "text-opacity", this.shot ? (this.shot.resting ? (["match", ["get", "id"], ["kiz-kulesi", "ayasofya", "topkapi"], 1, 0] as never) : 0) : 1);
    for (const [layer, flat, tilted, move] of looks) this.map.setPaintProperty(layer, "text-opacity", (hushed ? move : scenic ? tilted : flat) as never);
    this.fadeStops();
  }

  /** Durak halkaları: sahne kalabalıksa silik, manzarada ancak yakında. */
  private fadeStops() {
    const { scene } = this;
    const busy = scene.kind === "city" ? 1 : scene.kind === "line" ? 0.35 : 0.55;
    const calm = this.scenic && this.roaming();
    for (const [layer, from] of [["stops", calm ? 15.6 : 13.2], ["stops-major", calm ? 15 : 11.3], ["stops-mini", calm ? 16 : 15]] as const) {
      const fade = ["interpolate", ["linear"], ["zoom"], from, 0, from + 0.6, busy] as never;
      this.map.setPaintProperty(layer, "circle-opacity", fade);
      this.map.setPaintProperty(layer, "circle-stroke-opacity", fade);
    }
  }

  /** Yolculukta sokak adları ve ilgisiz duraklar gizlenir; sahne aracın ve şehrin. */
  private roadNames(on: boolean) {
    for (const layer of ["label-road", "label-small", "label-suburb", "stops", "stops-mini", "stops-major", "stops-label", "stops-major-label"]) {
      this.map.setLayoutProperty(layer, "visibility", on ? "visible" : "none");
    }
  }

  // --- Şehir turu -------------------------------------------------------------------

  private touring: { cancel: () => void; done: () => void } | null = null;

  /** Kamera simge yapıları sırayla gezer. `report`: o an bakılan yapı; bitince null. */
  tour(report: (id: string | null) => void, ids?: string[]) {
    this.stopTour();
    let timer = 0;
    let at = 0;
    const calm = reducedMotion();
    const stops = ids?.map((id, i): (typeof TOUR)[number] => {
      const s = spotOf(id);
      return [id, Math.max(15.7, Math.min(17.5, 17.7 - Math.log2(Math.max(s.height, (s.clear ?? 14) * 0.8) / 26))), (i * 67 + 20) % 360];
    }) ?? TOUR;
    const next = () => {
      if (at >= stops.length) return this.stopTour();
      const place = LANDMARKS.find((l) => l.id === stops[at][0])!;
      const [, zoom, bearing] = stops[at++];
      report(place.id);
      const camera = { center: [place.lon, place.lat] as Position, zoom: zoom - 0.25, bearing, pitch: 73, padding: { left: 40, right: 40, top: this.container.clientHeight * 0.2, bottom: 40 } };
      if (calm) this.map.jumpTo(camera);
      else this.map.flyTo({ ...camera, duration: 5200, curve: 1.25, essential: true });
      timer = window.setTimeout(() => {
        this.stage?.hop(place.id);
        if (!calm) this.map.easeTo({ bearing: bearing + 38, duration: 5200, easing: (x) => x, essential: true });
        timer = window.setTimeout(next, 4600);
      }, calm ? 600 : 5300);
    };
    this.touring = { cancel: () => clearTimeout(timer), done: () => report(null) };
    next();
  }

  stopTour() {
    const { touring } = this;
    if (!touring) return;
    this.touring = null;
    touring.cancel();
    touring.done();
    if (this.destroyed) return;
    this.map.stop();
    if (this.scene.kind === "city" || this.scene.kind === "explore") this.fitScene(1600, true);
  }

  // --- Hazırlık ---------------------------------------------------------------------

  /** Ağ inince bir kez; ağır hesabı arka plan işçisi yapmıştır. */
  private prepare(net: Network, drawing: Drawing) {
    this.groupOf = drawing.groupOf;
    this.fleet = new Fleet(net, this.groupOf);
    this.body = new Uint8Array(net.codes.length * 3);
    this.wake = new Uint8Array(net.codes.length * 3);
    this.colorLight = -1;
    this.flowData = {};
    this.railData = null;
    this.crossings = null;
    this.flows = drawing.flows;
    this.lanes = drawing.lanes;
    this.railPaths = drawing.rail;
    this.railLine = drawing.railLine;
    this.badges = drawing.badges.flatMap((pattern) => this.badgesFor(net, pattern));
    if (this.ready) {
      this.setData("rail-badges", this.badges);
      this.applyMask();
      this.placeRibbons();
      this.applyStopFilter();
      if (this.stops.length) this.applyStops();
    }
    this.dirty = true;
  }

  private badges: Feature[] = [];

  /** Metro haritalarındaki gibi: hat kodu iki uçta, uzun hatlarda yol üstünde de yazar. */
  private badgesFor(net: Network, pattern: number): Feature[] {
    const [first, last] = [net.offsets[pattern], net.offsets[pattern + 1] - 1];
    const id = net.codes[net.lineOf[pattern]];
    const paint = paintOf(id);
    const steps = last - first > 60 ? [0, 0.35, 0.65, 1] : [0, 1];
    return steps.flatMap((r) => {
      const k = first + Math.round((last - first) * r);
      if (underSea(net.lonlat[k * 2], net.lonlat[k * 2 + 1])) return [];
      const end = r === 0 || r === 1;
      return {
        type: "Feature",
        properties: {
          code: labelOf(lineOf(id)),
          ...paint,
          dayInk: inkOn(paint.day),
          nightInk: inkOn(paint.night),
          rank: end ? 0 : 1,
        },
        geometry: { type: "Point", coordinates: [net.lonlat[k * 2], net.lonlat[k * 2 + 1]] },
      } as Feature;
    });
  }

  // --- Sahne ------------------------------------------------------------------------

  private addSceneLayers() {
    const { map } = this;
    const geojson = (id: string, extra: object = {}) =>
      map.addSource(id, { type: "geojson", data: collection([]), ...extra });
    geojson("scene-lines");
    for (const id of ROUTES) geojson(id, { lineMetrics: true });
    geojson("scene-stops");
    geojson("stops");
    geojson("rail-badges");
    geojson("sights");
    this.nameSights();
    this.stopLang = onLang(() => this.ready && this.nameSights());
    this.setData("rail-badges", this.badges);

    map.addImage("arrow-light", chevron("rgba(255,255,255,0.95)"), { pixelRatio: 2 });
    map.addImage("arrow-dark", chevron("rgba(16,20,24,0.85)"), { pixelRatio: 2 });

    const round = { "line-cap": "round", "line-join": "round" } as const;
    const width = (a: number, b: number, c: number) =>
      ["interpolate", ["exponential", 1.4], ["zoom"], 9, a, 13, b, 17, c] as unknown as number;
    const role = (name: string) => ["==", ["get", "role"], name] as never;
    const add = (layer: object, before = ANCHOR_LABELS) => map.addLayer(layer as never, before);

    add({
      id: "scene-other",
      type: "line",
      source: "scene-lines",
      filter: role("other"),
      layout: round,
      paint: { "line-width": width(1.2, 2.2, 5), "line-opacity": 0.55 },
    });
    add({
      id: "scene-rest",
      type: "line",
      source: "scene-lines",
      filter: role("rest"),
      layout: round,
      paint: { "line-width": width(1.5, 2.8, 7), "line-opacity": 0.32 },
    });
    for (const id of ROUTES) {
      add({
        id: `${id}-casing`,
        type: "line",
        source: id,
        layout: round,
        paint: { "line-width": width(5.5, 9, 20) },
      });
    }
    for (const id of ROUTES) {
      add({
        id,
        type: "line",
        source: id,
        layout: round,
        paint: { "line-width": width(3.2, 5.5, 14) },
      });
    }
    // Yolu bilinmeyen aralık: çizginin üstüne çerçeve renginde boşluklar.
    add({
      id: "scene-approx",
      type: "line",
      source: "scene-lines",
      filter: role("approx"),
      layout: { "line-join": "round" },
      paint: { "line-width": width(3.6, 6, 14.5), "line-dasharray": [0.9, 1.3] },
    });
    for (const id of ROUTES) add({
      id: `${id}-arrows`,
      type: "symbol",
      source: id,
      minzoom: 12.8,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 110,
        "icon-image": "arrow-light",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 12.8, 0.6, 14, 0.8, 17, 1.3],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
      },
      paint: { "icon-opacity": 0 },
    });
    add({
      id: "scene-walk",
      type: "line",
      source: "scene-lines",
      filter: role("walk"),
      layout: round,
      paint: { "line-width": width(2.6, 4, 6), "line-dasharray": [0.01, 1.9] },
    });
    const byZoom = (...stops: unknown[]) => ["interpolate", ["linear"], ["zoom"], ...stops];
    add({
      id: "stops-mini",
      type: "circle",
      source: "stops",
      minzoom: 15,
      paint: {
        "circle-radius": byZoom(15, 1.8, 17, 4),
        "circle-stroke-width": byZoom(15, 1, 17, 1.6),
      },
    });
    add({
      id: "stops",
      type: "circle",
      source: "stops",
      minzoom: 13.2,
      paint: {
        "circle-radius": byZoom(13.2, 1.6, 15, 3.4, 17, 6),
        "circle-stroke-width": byZoom(13.2, 0.8, 16, 1.8),
      },
    });
    add({
      id: "stops-major",
      type: "circle",
      source: "stops",
      minzoom: 11.3,
      paint: {
        "circle-radius": byZoom(11.3, 1.8, 13, 3.6, 15, 5.5, 17, 9),
        "circle-stroke-width": byZoom(11.3, 1, 13, 1.8, 16, 3),
      },
    });
    add({
      id: "scene-stops",
      type: "circle",
      source: "scene-stops",
      filter: ["!", ["get", "end"]],
      paint: {
        "circle-radius": byZoom(10, ["case", ["get", "major"], 2.6, 0.9], 12, ["case", ["get", "major"], 3.8, 2.2], 14, 5, 17, 8),
        "circle-stroke-width": byZoom(10, ["case", ["get", "major"], 1.4, 0.6], 12, ["case", ["get", "major"], 2, 1.4], 16, 3),
      },
    });
    add({
      id: "scene-ends",
      type: "circle",
      source: "scene-stops",
      filter: ["get", "end"],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 4.5, 14, 7, 17, 11],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 9, 2.6, 14, 4],
      },
    });
    // Durak adları altlık yazılarının önüne geçer: en üste, ama birbiriyle çakışmadan.
    const text = {
      "text-field": ["get", "name"],
      "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 16, 13.5],
      "text-variable-anchor": ["left", "right", "top", "bottom"],
      "text-radial-offset": 0.8,
      "text-justify": "auto",
      "text-max-width": 9,
      "text-padding": 4,
    };
    map.addLayer({
      id: "rail-badges",
      type: "symbol",
      source: "rail-badges",
      minzoom: 9.8,
      maxzoom: 15,
      layout: {
        "text-field": ["get", "code"],
        "text-font": ["Noto Sans Bold"],
        "text-size": byZoom(10, 10.5, 13, 13),
        "text-padding": 6,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: { "text-halo-width": 3 },
    } as never);
    map.addLayer({
      id: "sights-label",
      type: "symbol",
      source: "sights",
      minzoom: 9,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Bold"],
        "text-size": byZoom(10, 11.5, 14, 13, 17, 15),
        "text-anchor": "top",
        "text-offset": [0, 0.7],
        "text-max-width": 8,
        "text-padding": 5,
        "symbol-sort-key": ["get", "rank"],
      },
      paint: { "text-halo-width": 1.8 },
    } as never);
    map.addLayer({
      id: "stops-major-label",
      type: "symbol",
      source: "stops",
      minzoom: STATION_NAMES_ZOOM,
      layout: { ...text, "text-size": byZoom(12.5, 11, 16, 14), "text-radial-offset": 0.9 },
      paint: { "text-halo-width": 1.6 },
    } as never);
    map.addLayer({
      id: "stops-label",
      type: "symbol",
      source: "stops",
      minzoom: 15.3,
      layout: text,
      paint: { "text-halo-width": 1.5 },
    } as never);
    map.addLayer({
      id: "scene-stops-label",
      type: "symbol",
      source: "scene-stops",
      minzoom: 12.6,
      filter: ["!", ["get", "end"]],
      layout: text,
      paint: { "text-halo-width": 1.6 },
    } as never);
    map.addLayer({
      id: "scene-ends-label",
      type: "symbol",
      source: "scene-stops",
      filter: ["get", "end"],
      layout: {
        "text-justify": "auto",
        // Dar ekranda uzun ad iki satıra bölünür, kenardan taşmaz.
        "text-max-width": layout() === "sheet" ? 5.5 : 9,
        "text-field": [
          "case",
          ["==", ["get", "tag"], ""],
          ["get", "name"],
          ["format", ["get", "tag"], { "font-scale": 0.78 }, "\n", {}, ["get", "name"], {}],
        ],
        "text-font": ["Noto Sans Bold"],
        "text-size": 14,
        // İki yazı üst üste gelirse biri öbür yana, üste ya da alta geçer.
        "text-variable-anchor-offset": [
          "match", ["get", "side"],
          "right", ["literal", ["right", [-1, 0], "left", [1, 0], "bottom", [0, -1], "top", [0, 1]]],
          ["literal", ["left", [1, 0], "right", [-1, 0], "bottom", [0, -1], "top", [0, 1]]],
        ],
      },
      paint: { "text-halo-width": 2 },
    } as never);
  }

  /** Gezilecek yerlerin adı; editör sırası öncelik verir. */
  private nameSights() {
    this.setData(
      "sights",
      LANDMARKS.map((l) => {
        const rank = SIGHTS.findIndex((s) => s.id === l.id);
        return {
          type: "Feature",
          properties: { id: l.id, name: translate(l.name), rank: rank < 0 ? 99 : rank, kind: sightOf(l.id)?.kind ?? "", from: l.from },
          geometry: { type: "Point", coordinates: [l.lon, l.lat] },
        } as Feature;
      }),
    );
  }

  private setData(source: string, features: Feature[]) {
    (this.map.getSource(source) as GeoJSONSource).setData(collection(features));
  }

  private applyStops() {
    const onMetrobus = this.metrobusStops();
    const named = this.namedStations();
    this.setData(
      "stops",
      this.stops.map((s) => {
        const feature = stopFeature(s, paintOfKind(s.kind), { end: false });
        Object.assign(feature.properties!, { kind: s.kind, metrobus: onMetrobus(s), named: named.has(s.id) });
        return feature;
      }),
    );
    this.applyStopFilter();
  }

  /** Bir istasyonun her peronu ve hattı ayrı kayıt; adı haritada bir kez yazılsın. */
  private namedStations(): Set<number> {
    const chosen = new Set<number>();
    const seen = new Map<string, StopInfo[]>();
    const major = this.stops.filter((s) => s.kind === "rail" || s.kind === "ferry");
    for (const s of major.sort((a, b) => b.lineCount - a.lineCount)) {
      const same = seen.get(s.name) ?? [];
      if (same.some((o) => Math.abs(o.lon - s.lon) < 0.007 && Math.abs(o.lat - s.lat) < 0.005)) continue;
      seen.set(s.name, [...same, s]);
      chosen.add(s.id);
    }
    return chosen;
  }

  /** Metrobüs durakları veride otobüs durağı; metrobüs yolunun dibinde olmalarından tanınır. */
  private metrobusStops(): (s: StopInfo) => boolean {
    const { net } = this;
    if (!net) return () => false;
    const cell = 0.0002; // yaklaşık 20 m
    const near = new Set<string>();
    const metrobus = GROUPS.indexOf("metrobus");
    for (let p = 0; p < net.lineOf.length; p++) {
      if (this.groupOf[net.lineOf[p]] !== metrobus) continue;
      for (let k = net.offsets[p]; k < net.offsets[p + 1]; k++) {
        const [x, y] = [Math.round(net.lonlat[k * 2] / cell), Math.round(net.lonlat[k * 2 + 1] / cell)];
        near.add(`${x},${y}`);
      }
    }
    return (s) => s.kind === "bus" && near.has(`${Math.round(s.lon / cell)},${Math.round(s.lat / cell)}`);
  }

  /** Kapalı araçların durakları ve hat rozetleri de gizlenir. */
  private applyStopFilter() {
    const on = modes.get();
    const kind = (name: string) => ["==", ["get", "kind"], name];
    const never = ["literal", false];
    const bus = on.has("bus") ? kind("bus") : on.has("metrobus") ? ["get", "metrobus"] : never;
    const major = ["any", on.has("rail") ? kind("rail") : never, on.has("ferry") ? kind("ferry") : never];
    const mini = on.has("minibus") ? kind("minibus") : never;
    const set = (layer: string, filter: unknown) => this.map.setFilter(layer, filter as never);
    set("stops", bus);
    const other = ["!", ["in", ["get", "id"], ["literal", this.labelled]]];
    set("stops-label", ["step", ["zoom"], ["all", other, bus], 16.2, ["all", other, ["any", bus, mini]]]);
    set("stops-major", major);
    set("stops-major-label", ["all", ["get", "named"], other, major]);
    set("stops-mini", mini);
    const badges = on.has("rail") && this.roaming();
    this.map.setLayoutProperty("rail-badges", "visibility", badges ? "visible" : "none");
    // Şehirde yakınlaşınca, gezi bölümünde uzaktan da okunur. Rotada adları numaralı işaretler taşır.
    const { scene } = this;
    const exploring = scene.kind === "explore";
    const quiet = scene.kind === "line" || scene.kind === "stop" || (exploring && !!scene.trail);
    this.map.setLayoutProperty("sights-label", "visibility", (this.stage || exploring) && !quiet ? "visible" : "none");
    this.map.setLayerZoomRange("sights-label", exploring ? 9 : 13.4, 24);
    this.map.setFilter("sights-label", exploring ? ["<", ["get", "rank"], 99] : null);
    // Vapur hatlarımız çiziliyken altlığın kesikli deniz yolları onlarla yarışmasın.
    const ferry = GROUPS.indexOf("ferry");
    const sailing = this.mask?.some((shown, p) => shown && this.groupOf[this.net!.lineOf[p]] === ferry);
    const lanes = this.roaming() ? !on.has("ferry") : !sailing;
    this.map.setLayoutProperty("sea-lane", "visibility", lanes ? "visible" : "none");
  }

  /** Tek bir hat, durak veya yolculuk değil, bütün şehir gösteriliyor. */
  private roaming(): boolean {
    const { scene } = this;
    return scene.kind === "city" || scene.kind === "place" || (scene.kind === "plan" && !scene.options.length);
  }

  /** Aynı şeyi anlatan sahne tekrar gelirse kamera ve çizilme animasyonu tekrarlanmaz. */
  private keyOf(scene: Scene): string {
    switch (scene.kind) {
      case "city":
        return "city";
      case "line":
        return `line:${scene.pattern.id}:${scene.secret ? 1 : 0}`;
      case "stop":
        return `stop:${scene.stop.id}`;
      case "place":
        return `place:${scene.place.id}`;
      case "reach":
        return `reach:${[scene.at, ...scene.friends].map((p) => `${p.lat},${p.lon}`).join("_")}:${scene.field ? 1 : 0}`;
      case "explore":
        return `explore:${scene.trail?.id ?? ""}`;
      case "plan": {
        const p = (x: LatLon | null) => (x ? `${x.lat},${x.lon}` : "");
        const chosen = scene.options[scene.selected];
        const route = chosen
          ? chosen.legs.map((leg) => `${leg.pattern}:${leg.board.id}:${leg.alight.id}`).join("+")
          : scene.options.length;
        return `plan:${p(scene.from)}:${p(scene.to)}:${route}`;
      }
    }
  }

  /** Süre alanı suyun altına serilir: kıyıdaki halkalar denize taşmış görünmez. */
  private paintField() {
    const field = this.scene.kind === "reach" ? this.scene.field : null;
    const { map } = this;
    if (!field) {
      if (map.getLayer("reach")) map.setLayoutProperty("reach", "visibility", "none");
      return;
    }
    const url = paintReach(field, this.light < 0.5);
    const corners: [Position, Position, Position, Position] = [
      [field.west, field.north],
      [field.east, field.north],
      [field.east, field.south],
      [field.west, field.south],
    ];
    const source = map.getSource("reach") as ImageSource | undefined;
    if (source) source.updateImage({ url, coordinates: corners as never });
    else {
      map.addSource("reach", { type: "image", url, coordinates: corners as never });
      map.addLayer(
        { id: "reach", type: "raster", source: "reach", paint: { "raster-opacity": 0.94, "raster-fade-duration": 250 } },
        "water",
      );
    }
    map.setLayoutProperty("reach", "visibility", "visible");
  }

  private applyScene(animate: boolean) {
    if (this.voyage && !this.voyage.keep(this.scene)) this.leave();
    if (this.arrived && this.keyOf(this.scene) !== this.sceneKey) {
      this.arrived = false;
      this.stage?.traveller.end();
    }
    if (this.scene.kind !== "city" && this.scene.kind !== "explore") this.stopTour();
    this.placeCrowd();
    this.paintField();
    const { scene } = this;
    const key = this.keyOf(scene);
    const changed = key !== this.sceneKey;
    this.sceneKey = key;

    const lines: Feature[] = [];
    const stops: Feature[] = [];
    let main: Feature[] = [];
    let paints: Paint[] = [];
    this.markers.forEach((m) => m.remove());
    this.markers = [];

    if (scene.kind === "line") {
      const { pattern, secret } = scene;
      const paint = secret ? SECRET : paintOf(scene.line.id);
      paints = [paint];
      main = [lineFeature(pattern.shape.map((p) => [p[0], p[1]]), "main", paint)];
      if (!secret) lines.push(...this.approxFeatures(pattern, paint));
      const last = secret ? -1 : pattern.stops.length - 1;
      pattern.stops.forEach((s, i) => {
        if (i > 0 && i < last) stops.push(stopFeature(onLine(s, pattern.shape, s.frac, paint), paint, { end: false }));
      });
      const [first, final] = [0, Math.max(0, last)].map((i) =>
        onLine(pattern.stops[i], pattern.shape, pattern.stops[i].frac, paint),
      );
      // Ring hatlarda iki uç aynı durak; adı bir kez yazılsın.
      const path = pattern.shape.map((p): Position => [p[0], p[1]]);
      if (!secret && first.id !== final.id) {
        const side = sideAwayFrom(path, false);
        stops.push(stopFeature(first, paint, { end: true, tag: translate("Kalkış"), side }));
      }
      const tag = translate(first.id === final.id ? "Ring" : "Son durak");
      if (!secret) stops.push(stopFeature(final, paint, { end: true, tag, side: sideAwayFrom(path, true) }));
    } else if (scene.kind === "stop") {
      stops.push(stopFeature(scene.stop, paintOfKind(scene.stop.kind), { end: true }));
    } else if (scene.kind === "place") {
      for (const s of scene.stops) stops.push(stopFeature(s, paintOfKind(s.kind), { end: false }));
      if (!this.stage || !landmarkOf(scene.place.id)) this.addEnd("", scene.place);
    } else if (scene.kind === "reach") {
      this.addEnd(scene.friends.length ? "A" : "", scene.at);
      scene.friends.forEach((f, i) => this.addEnd("BCD"[i], f));
      scene.meet.forEach((m, i) => this.addSpot(i + 1, m));
    } else if (scene.kind === "explore") {
      scene.trail?.stops.forEach((id, i) => this.addStop(i + 1, spotOf(id), scene.trail!.color));
    } else if (scene.kind === "plan") {
      const chosen = scene.options[scene.selected];
      // Çok seçenekte harita çizgiye boğulmasın: aynı güzergâh bir kez çizilir.
      const drawn = new Set(chosen?.legs.map((leg) => leg.pattern));
      this.planned = drawn;
      for (const option of scene.options) {
        for (const leg of option.legs) {
          if (drawn.has(leg.pattern) || drawn.size > MAX_OTHERS) continue;
          drawn.add(leg.pattern);
          lines.push(lineFeature(cut(leg.shape, ...leg.frac), "other", paintOf(leg.line)));
        }
      }
      if (chosen) {
        const { legs } = chosen;
        const rides = legs.map((leg) => cut(leg.shape, ...leg.frac));
        paints = legs.map((leg) => paintOf(leg.line));
        main = rides.map((ride, i) => lineFeature(ride, "main", paints[i]));
        legs.forEach((leg, i) => {
          const [start, end] = leg.frac;
          if (start > 0.001) lines.push(lineFeature(cut(leg.shape, 0, start), "rest", paints[i]));
          if (end < 0.999) lines.push(lineFeature(cut(leg.shape, end, 1), "rest", paints[i]));
        });
        // Yürüyüşün öbür ucunda A/B işareti var; yazı ondan uzağa düşsün.
        const awayFrom = (stop: LatLon, end: LatLon | null, fallback: "left" | "right") =>
          end && Math.abs(end.lon - stop.lon) > 0.0015 ? (end.lon < stop.lon ? "left" : "right") : fallback;
        const last = legs.length - 1;
        const boards = legs.map((leg, i) => onLine(leg.board, leg.shape, leg.frac[0], paints[i]));
        const alights = legs.map((leg, i) => onLine(leg.alight, leg.shape, leg.frac[1], paints[i]));
        const first = boards[0];
        const final = alights[last];
        // Dar ekranda yazı haritanın ortasına doğru uzar, kenarda kesilmez.
        const inward = (stop: LatLon) => (stop.lon < (first.lon + final.lon) / 2 ? "left" : "right");
        const narrow = layout() === "sheet" && Math.abs(first.lon - final.lon) > 0.01;
        const firstSide = narrow ? inward(first) : awayFrom(first, scene.from, sideAwayFrom(rides[0], false));
        const finalSide = narrow ? inward(final) : awayFrom(final, scene.to, sideAwayFrom(rides[last], true));
        stops.push(stopFeature(first, paints[0], { end: true, tag: translate("Bin"), side: firstSide }));
        stops.push(stopFeature(final, paints[last], { end: true, tag: translate("İn"), side: finalSide }));
        const walk = (a: LatLon, b: LatLon, i: number) =>
          lines.push(lineFeature([[a.lon, a.lat], ...(chosen.walks[i].path ?? []), [b.lon, b.lat]], "walk", paints[0]));
        for (let i = 0; i < last; i++) {
          const [off, on] = [alights[i], boards[i + 1]];
          const side = narrow ? inward(off) : sideAwayFrom(rides[i], true);
          stops.push(stopFeature(off, paints[i], { end: true, tag: translate("Aktarma"), side }));
          if (off.id !== on.id) {
            stops.push(stopFeature(on, paints[i + 1], { end: false }));
            walk(off, on, i + 1);
          }
        }
        if (scene.from) walk(scene.from, first, 0);
        if (scene.to) walk(final, scene.to, last + 1);
      }
      if (chosen?.errand) this.addSpot(0, chosen.errand.place);
      if (scene.from) this.addEnd("A", scene.from);
      if (scene.to) this.addEnd("B", scene.to);
    }

    this.stage?.setTrail(scene.kind === "explore" ? (scene.trail?.stops.map(spotOf) ?? null) : null, scene.kind === "explore" ? (scene.trail?.color ?? "") : "");
    this.setData("scene-lines", lines);
    ROUTES.forEach((id, i) => this.setData(id, main.slice(i, i + 1)));
    this.setData("scene-stops", stops);
    this.labelled = stops.map((f) => f.properties!.id as number);
    this.paints = paints;

    this.fadeStops();
    const names = scene.kind === "line" ? "none" : "visible";
    this.map.setLayoutProperty("stops-label", "visibility", names);
    this.map.setLayoutProperty("stops-major-label", "visibility", names);
    // Yolculuk ve durak sahnesinde asıl konu seçilen durak; ötekilerin adı yakınlaşınca çıkar.
    this.map.setLayerZoomRange("stops-major-label", this.roaming() ? STATION_NAMES_ZOOM : 14.4, 24);
    // Metro ve vapurda durak az: adları uzaktan da sığar.
    this.map.setLayerZoomRange("scene-stops-label", paints[0]?.major && scene.kind === "line" ? 9.5 : 12.6, 24);
    this.applyMask();
    this.applyStopFilter();
    this.placeRibbons();
    if (changed) {
      this.legCount = Math.max(1, main.length);
      this.drawing = main.length && animate && !reducedMotion() ? performance.now() : 0;
      this.fitScene(animate ? 1000 : 0);
    }
    this.paintRoute();
    this.hideTip();
    this.dirty = true;
  }

  /** Çizilen rotanın parçalarının renkleri. */
  private paints: Paint[] = [];
  private legCount = 1;
  /** Yolculuk sahnesinde çizilen güzergâhlar; araçları da yalnızca bunlarda gösterilir. */
  private planned: ReadonlySet<number> = new Set();

  private approxFeatures(pattern: Pattern, paint: Paint): Feature[] {
    const features: Feature[] = [];
    pattern.stops.forEach((stop, i) => {
      if (i > 0 && stop.approx) {
        const part = cut(pattern.shape, pattern.stops[i - 1].frac, stop.frac);
        features.push(lineFeature(part, "approx", paint));
      }
    });
    return features;
  }

  /** Üst üste binen durak etiketlerinden sonrakiler yalnızca numara olarak kalır. */
  private declutter() {
    if (this.scene.kind !== "explore" || !this.scene.trail) return;
    const kept: DOMRect[] = [];
    for (const marker of this.markers) {
      const element = marker.getElement();
      element.dataset.small = "false";
      const box = element.getBoundingClientRect();
      const hit = kept.some((k) => box.left < k.right + 4 && box.right > k.left - 4 && box.top < k.bottom + 2 && box.bottom > k.top - 2);
      if (hit) element.dataset.small = "true";
      kept.push(element.getBoundingClientRect());
    }
  }

  private addStop(n: number, where: Landmark, color: string) {
    const element = document.createElement("div");
    element.className = "map-stop";
    element.style.setProperty("--c", color);
    element.innerHTML = `<i>${n}</i><span></span>`;
    element.querySelector("span")!.textContent = translate(where.name);
    element.addEventListener("click", (e) => {
      e.stopPropagation();
      this.events.onLandmark(where.id);
    });
    this.markers.push(new Marker({ element, anchor: "bottom", offset: [0, -4] }).setLngLat([where.lon, where.lat]).addTo(this.map));
  }

  /** Ortada buluşulacak yer: numarası ve adı. */
  private addSpot(n: number, where: { name: string; lat: number; lon: number }) {
    const element = document.createElement("div");
    element.className = "map-stop map-spot";
    element.innerHTML = `<i>${n || "✓"}</i><span></span>`;
    element.querySelector("span")!.textContent = n <= 1 ? where.name : "";
    this.markers.push(new Marker({ element, anchor: "bottom", offset: [0, -4] }).setLngLat([where.lon, where.lat]).addTo(this.map));
  }

  private addEnd(letter: string, where: LatLon) {
    const wrap = document.createElement("div");
    wrap.className = "map-end-wrap";
    wrap.innerHTML = `<div class="map-end"><i>${letter}</i></div>`;
    this.markers.push(
      new Marker({ element: wrap, anchor: "bottom", offset: [0, -5] })
        .setLngLat([where.lon, where.lat])
        .addTo(this.map),
    );
  }

  private applyMask() {
    const { net, scene } = this;
    this.mask = null;
    this.focusPaths = [];
    if (!net) return;
    const mask = new Uint8Array(net.lineOf.length);
    if (this.roaming()) {
      const on = modes.get();
      if (on.size === GROUPS.length) return;
      const shown = GROUPS.map((g) => (on.has(g) ? 1 : 0));
      for (let p = 0; p < mask.length; p++) mask[p] = shown[this.groupOf[net.lineOf[p]]];
      this.mask = mask;
      return;
    }
    if (scene.kind === "explore") {
      // Gezerken yalnızca vapurlar yüzer; otobüs kalabalığı yerlerin önüne geçmez.
      const ferry = GROUPS.indexOf("ferry");
      for (let p = 0; p < mask.length; p++) if (this.groupOf[net.lineOf[p]] === ferry) mask[p] = 1;
      this.mask = mask;
      return;
    }
    // Seçilen hatlar araç süzgecinden bağımsız görünür.
    if (scene.kind === "plan") {
      for (const p of this.planned) mask[p] = 1;
    } else if (scene.kind === "line" || scene.kind === "stop") {
      const ids = scene.kind === "stop" ? scene.lines : scene.secret ? [] : [scene.line.id];
      const wanted = new Set(ids.map((id) => net.codeIndex.get(id)));
      for (let p = 0; p < mask.length; p++) if (wanted.has(net.lineOf[p])) mask[p] = 1;
      if (scene.kind === "line") this.maskLineDirection(mask, scene.pattern);
    }
    this.mask = mask;
    if (scene.kind === "stop") {
      const byColor = new Map<string, { paint: Paint; patterns: number[] }>();
      for (let p = 0; p < mask.length; p++) {
        if (!mask[p]) continue;
        const paint = paintOf(net.codes[net.lineOf[p]]);
        const entry = byColor.get(paint.day) ?? { paint, patterns: [] };
        entry.patterns.push(p);
        byColor.set(paint.day, entry);
      }
      this.focusPaths = [...byColor.values()]
        .sort((a, b) => Number(a.paint.major) - Number(b.paint.major))
        .map(({ paint, patterns }) => ({ paint, data: gatherPaths(net, patterns) }));
    }
  }

  /** Hat sahnesinde ters yöne giden otobüsler çizilen rotanın üstünde kafa karıştırmasın. */
  private maskLineDirection(mask: Uint8Array, pattern: Pattern) {
    if (this.scene.kind !== "line") return;
    for (const other of this.scene.line.patterns) {
      if (other.direction !== pattern.direction) mask[other.id] = 0;
    }
  }

  // --- Kamera -----------------------------------------------------------------------

  /** Yere sinematik yaklaşma: boyuna göre uzaklık, eğik bakış. */
  private visit(spot: Landmark, duration: number, bearing = -24) {
    this.stage?.expect(spot);
    const zoom = Math.min(17.6, Math.max(15, 17.6 - Math.log2(Math.max(spot.height, (spot.clear ?? 14) * 0.9) / 26)));
    const narrow = this.container.clientWidth < 700 ? 0.7 : 0;
    const camera = { center: [spot.lon, spot.lat] as Position, zoom: zoom - narrow, pitch: 60, bearing, padding: this.padding };
    if (duration && !reducedMotion()) this.map.flyTo({ ...camera, duration, curve: 1.3, essential: true });
    else this.map.jumpTo(camera);
  }

  private fit(bounds: LngLatBounds, duration: number, maxZoom = 15.5, pitch?: number) {
    const { clientWidth: w, clientHeight: h } = this.container;
    // Uç durak adları kenardan taşmasın diye yatay pay geniş.
    const margin = Math.min(48, w * 0.06);
    const side = this.scene.kind === "city" ? 0 : w < 700 ? 18 : Math.min(80, w * 0.05);
    let { left, right, top, bottom } = this.padding;
    // Paneller küçük ekranı kaplarsa haritaya en az üçte bir pay kalsın.
    const sx = Math.min(1, (w * 0.66) / Math.max(1, left + right));
    const sy = Math.min(1, (h * 0.66) / Math.max(1, top + bottom));
    [left, right, top, bottom] = [left * sx, right * sx, top * sy, bottom * sy];
    const tilt = bounds === CITY && alive.get().on && this.canTilt;
    this.map.fitBounds(tilt ? CITY_TILTED : bounds, {
      padding: {
        left: left + margin + side,
        right: right + margin + side,
        top: top + margin,
        bottom: bottom + margin,
      },
      // Yer ziyareti ve yolculuk haritada kendi payını bırakır; üstüne eklenmesin, yerine geçsin.
      absolutePadding: true,
      maxZoom,
      duration,
      pitch: pitch ?? (tilt ? CITY_PITCH : bounds === CITY ? 0 : this.restingPitch),
    });
  }

  /** Hat, durak ve yolculuk düz haritada okunur; kullanıcı kendisi eğdiyse öyle kalır. */
  private get restingPitch() {
    return this.tilted ? 55 : 0;
  }
  private tilted = false;
  private get canTilt() {
    return !reducedMotion();
  }

  /** Yolculuğun tek ucu belliyken, öteki uç da seçilebilsin diye haritayı yerinde tutar. */
  private showPoint(at: LatLon | null, duration: number) {
    if (!at) return;
    const { clientWidth: w, clientHeight: h } = this.container;
    const { left, right, top, bottom } = this.padding;
    const { x, y } = this.map.project([at.lon, at.lat]);
    if (x > left && x < w - right && y > top && y < h - bottom) return;
    const near = 0.06;
    const around = new LngLatBounds([at.lon - near, at.lat - near], [at.lon + near, at.lat + near]);
    this.fit(around, duration);
  }

  private get portrait() {
    return this.container.clientWidth < 700 && this.container.clientHeight > this.container.clientWidth;
  }
  /** Gösterilecek bir hat, yer veya yol yok. */
  private get vacant() {
    const { scene } = this;
    return scene.kind === "city" || (scene.kind === "plan" && !scene.from && !scene.to);
  }

  /** Dar ekranda boş harita: açılışın durduğu kare, Kız Kulesi'nin üstünden yarımada. */
  private overlook(duration: number) {
    const h = this.container.clientHeight;
    const camera = { ...goldenView(h), padding: { left: 0, right: 0, top: 0, bottom: Math.round(h * 0.12) } };
    if (duration && !reducedMotion()) this.map.easeTo({ ...camera, duration, essential: true });
    else this.map.jumpTo(camera);
  }

  private fitScene(duration: number, force = false) {
    const { scene } = this;
    if (this.shot || this.wanted || this.guided) return;
    this.touched = false;
    if (this.vacant && this.aerial) {
      this.fit(ALL_LINES, duration, 15.5, 0);
      return;
    }
    if (this.vacant && this.portrait && this.stage && this.canTilt) {
      this.overlook(duration && 2000);
      return;
    }
    const spot = scene.kind === "place" ? landmarkOf(scene.place.id) : undefined;
    if (spot && this.stage && this.canTilt) {
      this.visit(spot, duration && (duration === 520 ? 700 : 2600));
      return;
    }
    if (scene.kind === "explore") {
      const path = new LngLatBounds();
      for (const id of scene.trail?.stops ?? []) path.extend([spotOf(id).lon, spotOf(id).lat]);
      this.fit(scene.trail ? path : SIGHTSEEING, duration && 1800, 15.4, this.canTilt && this.stage ? (scene.trail ? 52 : 48) : undefined);
      return;
    }
    if (scene.kind === "plan" && !(scene.from && scene.to) && !force) {
      this.showPoint(scene.from ?? scene.to, duration);
      return;
    }
    const bounds = new LngLatBounds();
    if (scene.kind === "line") {
      for (const p of scene.pattern.shape) bounds.extend([p[0], p[1]]);
    } else if (scene.kind === "stop") {
      const { lon, lat } = scene.stop;
      bounds.extend([lon - 0.012, lat - 0.008]).extend([lon + 0.012, lat + 0.008]);
    } else if (scene.kind === "place") {
      const { lon, lat } = scene.place;
      bounds.extend([lon - 0.009, lat - 0.006]).extend([lon + 0.009, lat + 0.006]);
      for (const s of scene.stops) bounds.extend([s.lon, s.lat]);
    } else if (scene.kind === "reach") {
      // Bir saatlik alanın tamamı değil, 45 dakikalık çekirdeği ekrana sığsın.
      const f = scene.field;
      if (scene.friends.length) {
        // Herkes ve ortadaki alan birlikte görünsün.
        for (const p of [scene.at, ...scene.friends]) bounds.extend([p.lon - 0.02, p.lat - 0.015]).extend([p.lon + 0.02, p.lat + 0.015]);
      } else if (f) {
        const k = 0.36;
        bounds.extend([scene.at.lon - (scene.at.lon - f.west) * k - 0.02, scene.at.lat - (scene.at.lat - f.south) * k - 0.02]);
        bounds.extend([scene.at.lon + (f.east - scene.at.lon) * k + 0.02, scene.at.lat + (f.north - scene.at.lat) * k + 0.02]);
      } else bounds.extend([scene.at.lon - 0.08, scene.at.lat - 0.06]).extend([scene.at.lon + 0.08, scene.at.lat + 0.06]);
    } else if (scene.kind === "plan") {
      for (const end of [scene.from, scene.to]) if (end) bounds.extend([end.lon, end.lat]);
      const chosen = scene.options[scene.selected];
      for (const leg of chosen?.legs ?? []) {
        for (const p of cut(leg.shape, ...leg.frac)) bounds.extend(p);
      }
    }
    this.fit(bounds.isEmpty() ? CITY : bounds, duration);
  }

  // --- Renk ve ışık -----------------------------------------------------------------

  private applyLight(k: number, force = false) {
    const snow = Math.round((this.stage?.settled ?? 0) * 12) / 12;
    if (!force && snow === this.snow && Math.abs(k - this.light) < 0.012 && !(k !== this.light && (k === 0 || k === 1))) return;
    this.snow = snow;
    const flipped = force || k < 0.5 !== this.light < 0.5;
    this.light = k;
    for (const [layer, property, value] of basemapPaint(k, snow)) {
      this.map.setPaintProperty(layer, property as never, value as never);
    }
    this.tintSky(true);
    this.stage?.setGround(mixRgb(NIGHT.water, DAY.water, k), mixRgb(snow > 0.5 ? "#26333C" : NIGHT.land, snow > 0.5 ? "#FBFDFE" : DAY.land, k));
    if (flipped) this.placeRibbons();
    this.container.dataset.mapLight = k < 0.5 ? "night" : "day";
    if (flipped) this.hideTip(); // ipucundaki rozetin rengi değişti
    if (flipped) this.paintField();
    this.paintRoute();
    this.dirty = true;
    this.lightListeners.forEach((f) => f(k));
  }

  private horizon = "";
  private tinted = 0;
  /** Ufkun pusu gökyüzüyle aynı renkte: gün ışığı değişmese de güneş yükseldikçe değişir. */
  private tintSky(force = false) {
    const now = performance.now();
    if (!force && now - this.tinted < 180) return;
    this.tinted = now;
    const color = this.stage ? horizonAt(clock.now()) : "";
    if (!force && color === this.horizon) return;
    this.horizon = color;
    this.map.setSky(skyAt(this.light, color || undefined));
  }

  private paintRoute() {
    const { map } = this;
    const night = this.light < 0.5;
    const crisp = night ? NIGHT : DAY;
    const byLine = ["get", night ? "night" : "day"] as never;
    const paper = night ? "#0E1519" : "#FFFFFF";
    const set = (layer: string, property: string, value: unknown) =>
      map.setPaintProperty(layer, property as never, value as never);

    set("scene-other", "line-color", byLine);
    set("scene-rest", "line-color", byLine);
    set("scene-approx", "line-color", paper);
    set("scene-walk", "line-color", crisp.label);
    set("scene-stops", "circle-color", paper);
    set("scene-stops", "circle-stroke-color", byLine);
    set("scene-ends", "circle-color", paper);
    set(
      "scene-ends",
      "circle-stroke-color",
      this.scene.kind === "stop" ? crisp.label : byLine,
    );
    for (const layer of ["stops", "stops-mini", "stops-major"]) {
      set(layer, "circle-color", paper);
      set(layer, "circle-stroke-color", layer === "stops-major" ? byLine : crisp.labelSoft);
    }
    set("rail-badges", "text-halo-color", byLine);
    set("sights-label", "text-color", night ? "#FFD9A0" : "#8A3B1E");
    set("sights-label", "text-halo-color", crisp.halo);
    set("rail-badges", "text-color", ["get", night ? "nightInk" : "dayInk"]);
    for (const layer of ["stops-label", "stops-major-label", "scene-stops-label", "scene-ends-label"]) {
      set(layer, "text-color", layer === "stops-label" ? crisp.labelSoft : crisp.label);
      set(layer, "text-halo-color", crisp.halo);
    }

    let progress = 1;
    if (this.drawing) {
      const x = Math.min(1, (performance.now() - this.drawing) / DRAW_MS);
      progress = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
      if (x >= 1) this.drawing = 0;
    }
    const casing = night ? css([9, 14, 17], 0.9) : css([255, 255, 255], 0.95);
    const gradient = (c: string, done: number) => [
      "step", ["line-progress"], done > 0 ? c : "rgba(0,0,0,0)", Math.max(0.0001, Math.min(0.9999, done)),
      done >= 1 ? c : "rgba(0,0,0,0)",
    ]; // prettier-ignore
    const settled = this.drawing ? 0 : 1;
    ROUTES.forEach((id, i) => {
      // Aktarmalı yolculukta her araç, öncekinin yolu çizilip bitince başlar.
      const done = Math.min(1, Math.max(0, progress * this.legCount - i));
      const paint = this.paints[i];
      if (!paint) return;
      const color = night ? paint.night : paint.day;
      set(id, "line-gradient", gradient(color, done));
      const arrow = inkOn(color) === "#ffffff" ? "arrow-light" : "arrow-dark";
      if (map.getLayoutProperty(`${id}-arrows`, "icon-image") !== arrow) {
        map.setLayoutProperty(`${id}-arrows`, "icon-image", arrow);
      }
      set(`${id}-casing`, "line-gradient", gradient(casing, done));
      set(`${id}-arrows`, "icon-opacity", settled);
    });
    set("scene-approx", "line-opacity", settled);
  }

  // --- Canlandırma ------------------------------------------------------------------

  /** Araba sürerken harita durur: pil ve ekran kartı sürülen şehre kalır. */
  asleep = false;
  /** Bakılan yer; şehrin tamamına bakılıyorsa null. */
  get focus(): LatLon | null {
    if (this.map.getZoom() < 12.4) return null;
    const { lat, lng } = this.map.getCenter();
    return { lat, lon: lng };
  }

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    if (this.asleep) return;
    const t = clock.now();
    this.applyLight(daylight(t));
    this.tintSky();
    this.voyage?.run.step();
    if (this.shot && this.wanted) {
      if (!this.wanted.rolling && this.stage!.city.grounded) {
        this.wanted.rolling = true;
        this.shot.begin();
        this.wanted.began();
      }
      this.shot.step();
      this.applyHush();
      if (!this.net) this.stage!.drawTraffic(null, null, NOT_SOLID, this.wake);
    }
    if (this.drawing) this.paintRoute();
    this.breathe(t);
    this.pace(performance.now());

    // Bir semte bakarken ağ geri çekilir ama kaybolmaz; araçlar yolsuz görünmesin.
    const wantedOpacity = this.scene.kind === "place" ? 0.55 : this.scene.kind === "explore" ? 0.16 : this.roaming() ? 1 : 0;
    if (this.networkOpacity !== wantedOpacity) {
      const step = reducedMotion() ? 1 : 0.06;
      const gap = wantedOpacity - this.networkOpacity;
      this.networkOpacity = Math.abs(gap) <= step ? wantedOpacity : this.networkOpacity + Math.sign(gap) * step;
      this.dirty = true;
    }

    // Otobüs ekranda gözle görülür kadar ilerlemediyse yeniden çizmenin anlamı yok.
    const metersPerPixel = 59070 / 2 ** this.map.getZoom();
    const moved = (Math.abs(t - this.lastT) * BUS_SPEED) / metersPerPixel;
    if (!this.dirty && moved < 0.2 && clock.service === this.lastService) return;
    this.dirty = false;
    this.lastT = t;
    this.lastService = clock.service;
    this.draw(t, metersPerPixel);
    if (this.pointer && moved > 0) this.hover();
  };

  /** Hatların o anki ışıktaki renkleri. Gece araçlar far gibi: gövde hattın renginden açık. */
  private updateLineColors(net: Network) {
    if (this.colorLight === this.light) return;
    this.colorLight = this.light;
    const night = 1 - this.light;
    const lift: Record<Group, number> = { bus: 0.62, metrobus: 0.4, rail: 0.42, ferry: 0.45, minibus: 0.25 };
    const lifts = GROUPS.map((g) => lift[g] * night);
    net.codes.forEach((id, i) => {
      const color = mixRgb(colorOf(id, true), colorOf(id, false), this.light);
      this.wake.set(color, i * 3);
      this.body.set(color.map((v) => v + (255 - v) * lifts[this.groupOf[i]]), i * 3);
    });
  }

  private draw(t: number, metersPerPixel: number) {
    const { net, fleet } = this;
    if (!net || !fleet) return;
    const zoom = this.map.getZoom();
    const night = 1 - this.light;
    const focused = !this.roaming();
    const on = modes.get();
    this.updateLineColors(net);
    const hidden = new Set<SquadName>();
    if (!focused && on.has("bus") && zoom < MINI_ZOOM) hidden.add("mini");
    const trail =
      reducedMotion() || zoom > 14.5 || (this.stage && zoom >= SOLID_ZOOM.road)
        ? 0
        : Math.min(240, Math.max(25, ((focused ? 30 : 17) * metersPerPixel) / BUS_SPEED));
    const seen = this.map.getBounds();
    const padX = (seen.getEast() - seen.getWest()) * 0.08;
    const padY = (seen.getNorth() - seen.getSouth()) * 0.08;
    fleet.update({
      t,
      service: clock.service,
      mask: this.mask,
      hidden,
      trail,
      trailAlpha: 190,
      angles: zoom >= ICON_ZOOM || focused,
      body: this.body,
      wake: this.wake,
      view: [seen.getWest() - padX, seen.getSouth() - padY, seen.getEast() + padX, seen.getNorth() + padY],
    });

    const { mini, road, sea, rail } = fleet.squads;
    const icons = zoom >= ICON_ZOOM || focused;
    const layers: unknown[] = [];
    const below: unknown[] = [];
    const solid = this.solid(zoom, focused);
    this.stage?.drawTraffic(fleet, net, solid, this.wake);
    if (!icons) {
      if (fleet.trailCount) this.drawTrails(below, zoom, focused);
      if (mini.count) this.drawDots(below, "mini", mini, zoom, night);
      this.drawDots(below, "road", road, zoom, night);
    }
    if (this.networkOpacity > 0) this.drawNetwork(layers, zoom, on, below);
    else layers.push(...below);
    const width = at([[9, 1.6], [12, 2.4], [15, 4.5], [17, 8]], zoom);
    this.focusPaths.forEach(({ paint, data }, i) => {
      layers.push(
        new PathLayer({
          id: `focus-${i}`,
          beforeId: ANCHOR_ROUTES,
          parameters: ALWAYS,
          data: data as never,
          _pathType: "open",
          getColor: mixRgb(paint.night, paint.day, this.light),
          getWidth: paint.major ? width * 1.4 : width,
          widthUnits: "pixels",
          jointRounded: true,
          capRounded: true,
          opacity: paint.major ? 0.6 : 0.32,
        } as never),
      );
    });

    if (icons) {
      if (fleet.trailCount) this.drawTrails(layers, zoom, focused);
      if (solid.has("mini")) {
        // 3D sahne çiziyor
      } else if (focused || zoom >= MINI_ZOOM) this.drawShapes(layers, "mini", mini, zoom, focused);
      else if (mini.count) this.drawDots(layers, "mini", mini, zoom, night);
      if (!solid.has("road")) this.drawBuses(layers, road, zoom, focused);
    }
    if (!solid.has("sea")) this.drawShapes(layers, "sea", sea, zoom, focused);
    if (!solid.has("rail")) this.drawShapes(layers, "rail", rail, zoom, focused);
    this.drawCodes(layers, zoom);
    this.overlay.setProps({ layers: layers as never });
  }

  private drawTrails(layers: unknown[], zoom: number, focused: boolean) {
    const fleet = this.fleet!;
    layers.push(
      new LineLayer({
        ...(focused || zoom >= ICON_ZOOM ? VEHICLES : BELOW_RAIL),
        id: "trails",
        data: {
          length: fleet.trailCount,
          attributes: {
            getSourcePosition: { value: fleet.trailFrom, size: 3 },
            getTargetPosition: { value: fleet.trailTo, size: 3 },
            getColor: { value: fleet.trailColors, size: 4, normalized: true },
          },
        },
        getWidth: at([[9, 1.2], [12, 2.4], [14, 3.4]], zoom) * (focused ? 1.8 : 1),
        widthUnits: "pixels",
      } as never),
    );
  }

  /** Uzak zumda otobüsler rayların ve vapur yollarının altında akar; omurga hep okunur kalır. */
  private drawNetwork(layers: unknown[], zoom: number, on: ReadonlySet<Group>, vehicles: unknown[]) {
    const { flows, lanes, railPaths } = this;
    if (!flows || !lanes || !railPaths) return;
    const fade = at([[13, 1], [15, 0.75 - 0.15 * this.light], [17, 0.45]], zoom);
    // Beş ağ birden açıkken karayolu geri çekilir ki raylı omurga okunabilsin.
    const behindRail = on.has("rail") ? at([[10, 0.72], [13, 0.9]], zoom) : 1;
    // Açılışta önce ana damarlar kalınlaşır, sonra kılcallar belirir.
    const { reveal } = this;
    const strength: Record<StreetGroup, number> = {
      minibus: on.has("bus") ? at([[12.6, 0], [13.6, 0.4], [15, 0.6]], zoom) : behindRail,
      bus: behindRail,
      metrobus: 1,
    };
    for (const group of STREET_GROUPS) {
      const opacity = this.networkOpacity * strength[group] * fade * reveal;
      if (!on.has(group) || opacity < 0.01) continue;
      layers.push(
        new LineLayer({
          id: `network-${group}`,
          beforeId: ANCHOR_ROUTES,
          parameters: ALWAYS,
          data: this.streetData(group, flows[group]),
          widthUnits: "pixels",
          widthScale: at([[9, 1.5], [11, 2.6], [13, 4.6], [15, 8], [17, 15]], zoom) * STREET_LOOK[group].width * (0.35 + 0.65 * reveal) * (this.scenic ? 0.62 : 1),
          widthMinPixels: 0.6,
          opacity,
        } as never),
      );
    }
    layers.push(...vehicles);
    const path = {
      beforeId: ANCHOR_ROUTES,
      parameters: ALWAYS,
      _pathType: "open",
      widthUnits: "pixels",
      jointRounded: true,
      capRounded: true,
      opacity: this.networkOpacity * reveal,
    };
    if (on.has("ferry")) {
      layers.push(
        new PathLayer({
          ...path,
          id: "lanes",
          data: lanes as never,
          getColor: mixRgb(NIGHT.ferry, DAY.ferry, this.light),
          getWidth: at([[9, 1], [12, 1.7], [15, 2.6]], zoom),
          opacity: this.networkOpacity * 0.72 * reveal,
        } as never),
      );
    }
    if (!on.has("rail")) return;
    const width = this.railWidth(zoom);
    layers.push(
      new PathLayer({
        ...path,
        id: "rail-casing",
        data: railPaths as never,
        getColor: this.light < 0.5 ? [9, 14, 17] : [255, 255, 255],
        getWidth: width + at([[9, 1.4], [12, 2.4], [16, 4]], zoom),
      } as never),
      new PathLayer({ ...path, id: "rail", data: this.coloredRail(railPaths), getWidth: width } as never),
    );
  }

  private railWidth(zoom: number): number {
    return at([[9, 1.9], [11, 3.2], [13, 4.8], [15, 6.5], [17, 11]], zoom);
  }

  /** Sefer arttıkça belirginleşen sokaklar. Renkler ışık değişince bir kez hesaplanır. */
  private streetData(group: StreetGroup, flows: StreetFlows): object {
    const known = this.flowData[group];
    // Açılışta ışık her karede değişir; yüz bin parçayı her seferinde boyamak yerine birkaç basamak yeter.
    if (known && Math.abs(known.light - this.light) <= (this.shot && !this.shot.resting ? 0.3 : 0)) return known.data;
    const color = mixRgb(groupColor(group, NIGHT), groupColor(group, DAY), this.light);
    const [low, day, night, curve] = STREET_LOOK[group].alpha;
    const high = night + (day - night) * this.light;
    const colors = new Uint8Array(flows.count * 4);
    for (let i = 0; i < flows.count; i++) {
      colors.set(color, i * 4);
      colors[i * 4 + 3] = low + (high - low) * flows.weight[i] ** curve;
    }
    // Konum dizileri aynı nesne kalınca yüz bin parça ekran kartına yeniden yollanmaz.
    const previous = known?.data as { attributes: object } | undefined;
    const data = {
      length: flows.count,
      attributes: {
        getSourcePosition: { value: flows.from, size: 3 },
        getTargetPosition: { value: flows.to, size: 3 },
        getWidth: { value: flows.weight, size: 1 },
        ...previous?.attributes,
        getColor: { value: colors, size: 4, normalized: true },
      },
    };
    this.flowData[group] = { light: this.light, data };
    return data;
  }

  private coloredRail(paths: PathData): object {
    if (this.railData?.light === this.light) return this.railData.data;
    const colors = new Uint8Array(this.railLine.length * 4).fill(255);
    this.railLine.forEach((line, i) => {
      for (let c = 0; c < 3; c++) colors[i * 4 + c] = this.wake[line * 3 + c];
    });
    const data = {
      ...paths,
      attributes: { ...paths.attributes, getColor: { value: colors, size: 4, normalized: true } },
    };
    this.railData = { light: this.light, data };
    return data;
  }

  private drawDots(layers: unknown[], name: "road" | "mini", squad: Squad, zoom: number, night: number) {
    // Gündüz ışıma yok; nokta biraz büyür ve ince beyaz çerçeveyle çizgiden ayrılır.
    const radius =
      at([[9, 0.9], [11, 1.5], [13, 3]], zoom) * (1 + 0.45 * (1 - night)) * (name === "mini" && modes.get().has("bus") ? 0.72 : 1);
    const place = zoom >= ICON_ZOOM ? VEHICLES : BELOW_RAIL;
    const data = () => ({
      length: squad.count,
      attributes: {
        getPosition: { value: squad.positions, size: 3 },
        getFillColor: { value: squad.colors, size: 4, normalized: true },
      },
    });
    if (night > 0.3 && name === "road") {
      layers.push(
        new ScatterplotLayer({
          ...place,
          id: "road-glow",
          data: data(),
          getRadius: radius * 2.4,
          radiusUnits: "pixels",
          opacity: 0.2 * night,
        } as never),
      );
    }
    layers.push(
      new ScatterplotLayer({
        ...place,
        id: `${name}-dots`,
        data: data(),
        getRadius: radius,
        radiusUnits: "pixels",
        stroked: night < 0.5,
        getLineColor: [255, 255, 255, 230],
        getLineWidth: at([[9, 0.5], [11, 0.9], [13, 1.4]], zoom),
        lineWidthUnits: "pixels",
        pickable: true,
      } as never),
    );
  }

  /** Metrobüs gibi sık hatlarda yüzden fazla araç var; uzaktan birbirine girmesinler. */
  private crowding(count: number, zoom: number): number {
    return zoom < 13 ? Math.min(1, Math.max(0.5, Math.sqrt(32 / Math.max(1, count)))) : 1;
  }

  private drawBuses(layers: unknown[], squad: Squad, zoom: number, focused: boolean) {
    const net = this.net!;
    const suffix = this.light < 0.5 ? "night" : "day";
    const metrobus = GROUPS.indexOf("metrobus");
    layers.push(
      new IconLayer({
        ...VEHICLES,
        id: "road-icons",
        data: {
          length: squad.count,
          attributes: {
            getPosition: { value: squad.positions, size: 3 },
            getAngle: { value: squad.angles, size: 1 },
          },
        },
        iconAtlas: this.atlas.url,
        iconMapping: this.atlas.icons,
        getIcon: (_: unknown, { index }: { index: number }) =>
          `${this.groupOf[net.lineOf[squad.patterns[index]]] === metrobus ? "metrobus" : "bus"}-${suffix}`,
        updateTriggers: { getIcon: [suffix] },
        getSize: 12,
        sizeUnits: "meters",
        sizeMinPixels:
          this.scene.kind === "line"
            ? at([[9.5, 9], [12, 14], [14, 17]], zoom) * this.crowding(squad.count, zoom)
            : at([[9.5, 6.5], [13, focused ? 10 : 8], [15, 14]], zoom),
        sizeMaxPixels: 44,
        billboard: false,
        alphaCutoff: 0.05,
        pickable: true,
      } as never),
    );
  }

  /** Minibüs, vapur ve trenler: altta zeminden ayıran çerçeve, üstte hattın renginde gövde. */
  private drawShapes(layers: unknown[], name: "mini" | "sea" | "rail", squad: Squad, zoom: number, focused: boolean) {
    if (!squad.count) return;
    const net = this.net!;
    const single = this.scene.kind === "line";
    const cars = zoom >= CARS_ZOOM;
    if (name === "rail" && !cars && !focused) {
      this.drawBeads(layers, squad, zoom);
      return;
    }
    const shapeOf = (pattern: number): Shape => {
      if (name === "mini") return "mini";
      if (name === "sea") return "boat";
      if (!cars) return "railcar";
      const { mode } = lineOf(net.codes[net.lineOf[pattern]]);
      return mode === "metro" || mode === "train" ? "train" : "tram";
    };
    // Tek hat sahnesinde araç, altındaki çizgiden belirgin biçimde kalın olmalı.
    const grow = { mini: 1.9, sea: 1.7, rail: cars ? 1.6 : 2.5 }[name];
    const look = {
      mini: { meters: 10, pixels: at([[9.5, 5], [13.4, 7.5], [15, 12]], zoom) },
      sea: { meters: 24, pixels: at([[9, 6.5], [11, 9.5], [13, 13], [15, 18]], zoom) },
      rail: { meters: 16, pixels: at([[9, 4.2], [11, 6], [13.2, 11], [15, 17]], zoom) },
    }[name];
    const pixels = look.pixels * (single ? grow * this.crowding(squad.count, zoom) : focused ? 1 + (grow - 1) / 2 : 1);
    const data = () => ({
      length: squad.count,
      attributes: {
        getPosition: { value: squad.positions, size: 3 },
        getAngle: { value: squad.angles, size: 1 },
        getColor: { value: squad.colors, size: 4, normalized: true },
      },
    });
    const icon = {
      ...VEHICLES,
      iconAtlas: this.atlas.url,
      iconMapping: this.atlas.icons,
      updateTriggers: { getIcon: [cars] },
      getSize: look.meters,
      sizeUnits: "meters",
      sizeMinPixels: pixels,
      sizeMaxPixels: 60,
      billboard: false,
      alphaCutoff: 0.05,
    };
    const { getColor: _, ...bare } = data().attributes;
    layers.push(
      new IconLayer({
        ...icon,
        id: `${name}-edge`,
        data: { length: squad.count, attributes: bare },
        getIcon: (_: unknown, { index }: { index: number }) => `${shapeOf(squad.patterns[index])}-edge`,
        getColor: this.light < 0.5 ? [8, 13, 16] : [255, 255, 255],
        pickable: true,
      } as never),
      new IconLayer({
        ...icon,
        id: `${name}-body`,
        data: data(),
        getIcon: (_: unknown, { index }: { index: number }) => `${shapeOf(squad.patterns[index])}-body`,
      } as never),
    );
  }

  /** Uzak zumda trenler: hattın içinde akan küçük ışıklar. Çizgiyi bölmez, noktadan da ayrılır. */
  private drawBeads(layers: unknown[], squad: Squad, zoom: number) {
    layers.push(
      new IconLayer({
        ...VEHICLES,
        id: "rail-edge",
        data: {
          length: squad.count,
          attributes: {
            getPosition: { value: squad.positions, size: 3 },
            getAngle: { value: squad.angles, size: 1 },
          },
        },
        iconAtlas: this.atlas.url,
        iconMapping: this.atlas.icons,
        getIcon: () => "railcar-body",
        getColor: this.light < 0.5 ? [250, 252, 255, 235] : [255, 255, 255],
        getSize: this.railWidth(zoom) * at([[10.5, 0.85], [12.5, 1.15]], zoom),
        sizeUnits: "pixels",
        billboard: false,
        alphaCutoff: 0.05,
        pickable: true,
      } as never),
    );
  }

  /** Aracın üstünde hat kodu; kodu olmayan vapurda gittiği yer. */
  private drawCodes(layers: unknown[], zoom: number) {
    // Tek hat seçiliyken kodu her araca yazmak gürültü olur.
    if (this.voyage || this.hushed || zoom < (this.scenic ? 15.7 : CODE_ZOOM) || this.scene.kind === "line" || !this.codeFontReady) return;
    const raised = this.solid(zoom, !this.roaming()).size > 0;
    const net = this.net!;
    const codes: { text: string; position: [number, number, number]; rise: number }[] = [];
    const taken: { x: number; y: number }[] = [];
    for (const name of ["rail", "sea", "road", "mini"] as const) {
      if (name === "mini" && zoom < 15.2) continue;
      const squad = this.fleet!.squads[name];
      const rise = !raised ? 20 : name === "sea" ? at([[14, 40], [16, 66], [18, 170]], zoom) : at([[14, 24], [16, 32], [18, 62]], zoom);
      for (let i = 0; i < squad.count && codes.length < 260; i++) {
        const pattern = squad.patterns[i];
        const text = lineOf(net.codes[net.lineOf[pattern]]).code || net.signs[pattern];
        const spot: Position = [squad.positions[i * 3], squad.positions[i * 3 + 1]];
        if (name === "rail" && underSea(...spot)) continue;
        // Aynı yere düşen iki kod okunmaz; önce gelen yazılır.
        const { x, y } = this.map.project(spot);
        const room = 14 + text.length * 4;
        if (taken.some((t) => Math.abs(t.x - x) < room && Math.abs(t.y - y) < 17)) continue;
        taken.push({ x, y });
        codes.push({ text, position: [...spot, raised ? deckHeight(...toWorld(...spot)) : 0], rise });
      }
    }
    const night = this.light < 0.5;
    layers.push(
      new TextLayer({
        beforeId: FIRST_LABEL,
        parameters: ALWAYS,
        id: "codes",
        data: codes,
        getText: (d: { text: string }) => d.text,
        getPosition: (d: { position: [number, number, number] }) => d.position,
        characterSet: LETTERS,
        fontFamily: '"Barlow Semi Condensed", Barlow, sans-serif',
        fontWeight: 600,
        fontSettings: { fontSize: 48, buffer: 6 },
        getSize: 13,
        getPixelOffset: (d: { rise: number }) => [0, -d.rise],
        getColor: night ? [232, 238, 240] : [20, 36, 44],
        background: true,
        getBackgroundColor: night ? [17, 26, 32, 225] : [255, 255, 255, 235],
        backgroundPadding: [4, 1, 4, 2],
        backgroundBorderRadius: 3,
      } as never),
    );
  }

  // --- İşaretçi ---------------------------------------------------------------------

  /** İmlecin altındaki aracın güzergâhı; yoksa -1. */
  private vehicleAt(x: number, y: number): number {
    if (!this.fleet) return -1;
    const lifted = this.solidHit(x, y)?.vehicle;
    if (lifted) {
      this.pointed = lifted;
      return lifted.pattern;
    }
    const layerIds = ["road-dots", "road-icons", "mini-dots", "mini-edge", "sea-edge", "rail-edge"];
    const hit = this.overlay.pickObject({ x, y, radius: 6, layerIds });
    if (!hit?.layer || hit.index < 0) return -1;
    const squad = this.fleet.squads[hit.layer.id.split("-")[0] as SquadName];
    if (hit.index >= squad.count) return -1;
    this.pointed = { pattern: squad.patterns[hit.index], trip: squad.trips[hit.index] };
    return squad.patterns[hit.index];
  }

  private stopAt(x: number, y: number): StopInfo | null {
    const layers = ["scene-ends", "scene-stops", "stops-major", "stops", "stops-mini"];
    const box: [Position, Position] = [
      [x - 5, y - 5],
      [x + 5, y + 5],
    ];
    const hit = this.map.queryRenderedFeatures(box, { layers })[0];
    return hit ? (this.stopById.get(Number(hit.properties.id)) ?? null) : null;
  }

  private hovering = false;

  private hover() {
    if (!this.ready || this.picking || this.hovering || this.voyage || this.map.isMoving()) return;
    this.hovering = true;
    requestAnimationFrame(() => {
      this.hovering = false;
      if (!this.ready || !this.pointer || this.map.isMoving()) return;
      const { x, y } = this.pointer;
      const hit = this.solidHit(x, y);
      if (hit?.cat) {
        this.showTip(x, y, "", translate("Bir kedi!"));
        return;
      }
      const pattern = this.vehicleAt(x, y);
      if (pattern >= 0) {
        this.showTip(x, y, this.net!.codes[this.net!.lineOf[pattern]], this.net!.signs[pattern]);
        return;
      }
      const stop = this.stopAt(x, y);
      if (stop) this.showTip(x, y, "", stop.name, stop.towards && towardsText(stop.towards));
      else if (hit?.landmark) this.showTip(x, y, "", translate(hit.landmark.name), hit.landmark.year ? String(hit.landmark.year) : "");
      else this.hideTip();
    });
  }

  private showTip(x: number, y: number, lineId: string, text: string, detail = "") {
    const [badge, label] = this.tip.children as unknown as [HTMLElement, HTMLElement];
    badge.textContent = lineId && labelOf(lineOf(lineId));
    if (lineId) {
      const color = colorOf(lineId, this.light < 0.5);
      badge.style.background = color;
      badge.style.color = inkOn(color);
    }
    label.textContent = text;
    if (detail) label.append(Object.assign(document.createElement("small"), { textContent: detail }));
    const { offsetWidth: w, offsetHeight: h } = this.tip;
    const left = Math.max(8, Math.min(x + 14, this.container.clientWidth - w - 8));
    const top = y - h - 12 < 8 ? y + 18 : y - h - 12;
    this.tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    this.tip.dataset.on = "true";
    this.container.classList.add("map-hot");
  }

  private hideTip() {
    this.tip.dataset.on = "false";
    this.container.classList.remove("map-hot");
  }

  private click(e: MapMouseEvent) {
    const where = { lat: e.lngLat.lat, lon: e.lngLat.lng };
    if (this.voyage) return;
    const hit = this.solidHit(e.point.x, e.point.y);
    if (hit?.cat) {
      this.stage!.hop(hit.cat.id);
      this.events.onCat(hit.cat.id);
      return;
    }
    if (!this.picking) {
      const pattern = this.vehicleAt(e.point.x, e.point.y);
      if (pattern >= 0) {
        this.events.onLine(this.net!.codes[this.net!.lineOf[pattern]], pattern);
        return;
      }
      const stop = this.stopAt(e.point.x, e.point.y);
      if (stop) {
        this.events.onStop(stop.id);
        return;
      }
      if (hit?.landmark && (this.roaming() || this.scene.kind === "explore")) {
        this.stage!.hop(hit.landmark.id);
        this.events.onLandmark(hit.landmark.id);
        return;
      }
    }
    this.events.onPoint(where);
  }
}
