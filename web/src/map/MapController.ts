/** Haritanın tamamı: altlık, ağ, hareketli otobüsler ve seçili sahnenin çizimi. */

import { IconLayer, LineLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import {
  AttributionControl,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  type MapMouseEvent,
  Marker,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { clock } from "../clock";
import { towardsText } from "../format";
import { DAY, NIGHT } from "../palette";
import {
  isMetrobus,
  type LatLon,
  type MapEvents,
  type Pattern,
  type Scene,
  type ShapePoint,
  type StopInfo,
} from "../types";
import { Fleet } from "./fleet";
import "./map.css";
import { type Network, type StreetFlows, streetFlows } from "./network";
import {
  ANCHOR_LABELS,
  ANCHOR_ROUTES,
  basemapPaint,
  buildStyle,
  css,
  mixRgb,
  paletteAt,
  type Rgb,
} from "./style";
import { daylight } from "./sun";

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
const BUS_SPEED = 6; // m/sn; yalnızca ne sıklıkta çizileceğini kestirmek için
const ICON_ZOOM = 13;
/** Bu zumdan sonra otobüsün üstünde hat kodu yazar. */
const CODE_ZOOM = 14.4;
const DRAW_MS = 1100;
/** Yan seçenek olarak en çok bu kadar güzergâh çizilir. */
const MAX_OTHERS = 16;
/** Seçili yolun parçaları: aktarmalı yolculukta her otobüsün kendi rengi olur. */
const ROUTES = ["scene-main", "scene-next"] as const;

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

const collection = (features: Feature[]): FeatureCollection => ({
  type: "FeatureCollection",
  features,
});

const lineFeature = (coordinates: Position[], role: string, metro: boolean): Feature<LineString> => ({
  type: "Feature",
  properties: { role, metro },
  geometry: { type: "LineString", coordinates },
});

const stopFeature = (
  stop: { id: number; name: string; lat: number; lon: number },
  extra: { end: boolean; tag?: string; metro?: boolean; side?: "left" | "right" },
): Feature<Point> => ({
  type: "Feature",
  properties: { id: stop.id, name: stop.name, tag: "", metro: false, side: "left", ...extra },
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

const ICON = { width: 200, height: 96 };
const ICON_KINDS = ["bus-day", "metro-day", "bus-night", "metro-night"] as const;

/** Tepeden görünen otobüsler, sağa bakar. Gövde hattın renginde, çevresi zeminden ayrışsın diye çerçeveli. */
function busAtlas(): string {
  const canvas = document.createElement("canvas");
  canvas.width = ICON.width;
  canvas.height = ICON.height * ICON_KINDS.length;
  const g = canvas.getContext("2d")!;
  ICON_KINDS.forEach((kind, row) => {
    const night = kind.endsWith("night");
    const palette = night ? NIGHT : DAY;
    const y = row * ICON.height;
    const box = (x: number, dy: number, w: number, h: number, r: number | number[], fill: string) => {
      g.fillStyle = fill;
      g.beginPath();
      g.roundRect(x, y + dy, w, h, r);
      g.fill();
    };
    box(4, 12, 192, 72, [18, 26, 26, 18], night ? "#0B1216" : "#FFFFFF");
    const body = kind.startsWith("bus") ? palette.bus : palette.metro;
    // Gece gövde çizgiden açık olmalı, yoksa kendi rotasının üstünde kaybolur.
    box(12, 20, 176, 56, [12, 20, 20, 12], night ? css(mixRgb(body, "#FFFFFF", 0.5)) : body);
    box(161, 26, 15, 44, [4, 12, 12, 4], night ? "#FFF3D2" : "#22323A");
    const vent = night ? "rgba(0,0,0,0.28)" : "rgba(255,255,255,0.34)";
    box(34, 35, 40, 26, 6, vent);
    box(96, 35, 40, 26, 6, vent);
  });
  return canvas.toDataURL();
}

const ICON_MAPPING = Object.fromEntries(
  ICON_KINDS.map((kind, row) => [
    kind,
    { x: 0, y: row * ICON.height, ...ICON, mask: false },
  ]),
);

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

interface PathData {
  length: number;
  startIndices: Uint32Array;
  attributes: { getPath: { value: Float64Array; size: number } };
}

/** Koşula uyan güzergâhların çizgilerini tek ikili diziye toplar. */
function gatherPaths(net: Network, wanted: (pattern: number) => boolean): PathData {
  const chosen: number[] = [];
  let vertices = 0;
  for (let p = 0; p < net.lineOf.length; p++) {
    if (!wanted(p)) continue;
    chosen.push(p);
    vertices += net.offsets[p + 1] - net.offsets[p];
  }
  const starts: number[] = [];
  const value = new Float64Array(vertices * 3);
  let v = 0;
  let begin = 0;
  const close = () => {
    if (v - begin > 1) starts.push(begin);
    else v = begin; // tek nokta kalan parça çizilmez
    begin = v;
  };
  for (const p of chosen) {
    for (let k = net.offsets[p]; k < net.offsets[p + 1]; k++, v++) {
      if (net.gap[k]) close(); // kuş uçuşu aralık yol gibi görünmesin
      value[v * 3] = net.lonlat[k * 2];
      value[v * 3 + 1] = net.lonlat[k * 2 + 1];
    }
    close();
  }
  const startIndices = Uint32Array.from([...starts, v]);
  return { length: starts.length, startIndices, attributes: { getPath: { value, size: 3 } } };
}

export class MapController {
  private map: MapLibreMap;
  private overlay = new MapboxOverlay({ interleaved: true, layers: [] });
  private ready = false;
  private destroyed = false;
  private frame = 0;

  private net: Network | null = null;
  private fleet: Fleet | null = null;
  private flows: StreetFlows | null = null;
  private flowColors = new Uint8Array(0);
  private flowLight = -1;
  private metroLine = new Uint8Array(0);
  private focusPaths: { bus: PathData; metro: PathData } | null = null;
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
  private lightListeners = new Set<(k: number) => void>();
  private lastT = -1;
  private lastService = -1;
  private dirty = true;
  /** Rotanın çizilme animasyonu: başlangıç anı, bitince 0. */
  private drawing = 0;
  private networkOpacity = 0;
  private icon = busAtlas();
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
      maxZoom: 18.5,
      maxPitch: 65,
      maxBounds: [
        [27.2, 40.3],
        [30.8, 41.95],
      ],
      attributionControl: false,
      fadeDuration: 150,
    });
    this.map.addControl(
      new AttributionControl({
        compact: matchMedia("(max-width: 820px)").matches,
        customAttribution:
          'Sefer ve duraklar: <a href="https://data.ibb.gov.tr" target="_blank" rel="noreferrer">İBB Açık Veri</a>',
      }),
      "bottom-right",
    );
    // MapLibre dar ekranda atıfı açık başlatıyor; haritayı örtmesin diye kapalı başlat.
    this.map.once("idle", () => {
      const credit = container.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact");
      credit?.classList.remove("maplibregl-compact-show");
      credit?.removeAttribute("open");
    });
    this.map.touchZoomRotate.disableRotation();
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

    this.map.once("style.load", () => {
      if (this.destroyed) return;
      this.addSceneLayers();
      this.map.addControl(this.overlay);
      this.ready = true;
      this.applyLight(this.light, true);
      this.applyStops();
      this.applyScene(false);
      this.loop();
    });
    this.map.on("mousemove", (e) => {
      this.pointer = { x: e.point.x, y: e.point.y };
      this.hover();
    });
    this.map.on("mouseout", () => {
      this.pointer = null;
      this.hideTip();
    });
    this.map.on("movestart", () => this.hideTip());
    this.map.on("move", () => (this.dirty = true));
    this.map.on("click", (e) => this.click(e));
  }

  // --- Dışarıya açık ---------------------------------------------------------------

  setNetwork(net: Network) {
    this.net = net;
    this.metroLine = Uint8Array.from(net.codes, (code) => (isMetrobus(code) ? 1 : 0));
    this.fleet = new Fleet(net, this.metroLine);
    this.flows = streetFlows(net, this.metroLine);
    this.flowColors = new Uint8Array(this.flows.count * 4);
    this.flowLight = -1;
    if (this.ready) this.applyMask();
    this.dirty = true;
  }

  setStops(stops: StopInfo[]) {
    this.stops = stops;
    this.stopById = new Map(stops.map((s) => [s.id, s]));
    if (this.ready) this.applyStops();
  }

  setScene(scene: Scene) {
    this.scene = scene;
    if (this.ready) this.applyScene(true);
  }

  setPadding(padding: MapPadding) {
    const first = this.padding.left + this.padding.right + this.padding.bottom === 0;
    this.padding = padding;
    this.container.style.setProperty("--map-pad-bottom", `${padding.bottom}px`);
    this.container.style.setProperty("--map-pad-right", `${padding.right}px`);
    if (first && this.scene.kind === "city") this.fit(CITY, 0);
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
    this.map.easeTo({
      pitch: tilted ? 55 : 0,
      bearing: tilted ? this.map.getBearing() : 0,
      duration: 700,
    });
    return tilted;
  }

  recenter() {
    this.fitScene(900, true);
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    this.ready = false;
    this.markers.forEach((m) => m.remove());
    this.map.remove();
    this.tip.remove();
    this.lightListeners.clear();
    this.container.classList.remove("map-root", "map-picking", "map-hot");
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

    map.addImage("arrow-day", chevron("rgba(255,255,255,0.95)"), { pixelRatio: 2 });
    map.addImage("arrow-night", chevron("rgba(24,14,0,0.85)"), { pixelRatio: 2 });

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
    // Yolu bilinmeyen aralık: çizginin üstüne zemin rengi boşluklar.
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
        "icon-image": "arrow-day",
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
    add({
      id: "stops",
      type: "circle",
      source: "stops",
      minzoom: 13.2,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 13.2, 1.6, 15, 3.4, 17, 6],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 13.2, 0.8, 16, 1.8],
        "circle-opacity": ["interpolate", ["linear"], ["zoom"], 13.2, 0, 13.8, 1],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 13.2, 0, 13.8, 1],
      },
    });
    add({
      id: "scene-stops",
      type: "circle",
      source: "scene-stops",
      filter: ["!", ["get", "end"]],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 0.9, 12, 2.2, 14, 4.2, 17, 8],
        "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 12, 1.4, 16, 3],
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
        "text-max-width": 9,
        "text-field": [
          "case",
          ["==", ["get", "tag"], ""],
          ["get", "name"],
          ["format", ["get", "tag"], { "font-scale": 0.78 }, "\n", {}, ["get", "name"], {}],
        ],
        "text-font": ["Noto Sans Bold"],
        "text-size": 14,
        "text-anchor": ["get", "side"],
        "text-offset": [
          "match", ["get", "side"], "right", ["literal", [-1, 0]], ["literal", [1, 0]],
        ],
        "text-allow-overlap": true,
      },
      paint: { "text-halo-width": 2 },
    } as never);
  }

  private setData(source: string, features: Feature[]) {
    (this.map.getSource(source) as GeoJSONSource).setData(collection(features));
  }

  private applyStops() {
    this.setData(
      "stops",
      this.stops.map((s) => stopFeature(s, { end: false })),
    );
  }

  /** Aynı şeyi anlatan sahne tekrar gelirse kamera ve çizilme animasyonu tekrarlanmaz. */
  private keyOf(scene: Scene): string {
    switch (scene.kind) {
      case "city":
        return "city";
      case "line":
        return `line:${scene.pattern.id}`;
      case "stop":
        return `stop:${scene.stop.id}`;
      case "place":
        return `place:${scene.place.id}`;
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

  private applyScene(animate: boolean) {
    const { scene } = this;
    const key = this.keyOf(scene);
    const changed = key !== this.sceneKey;
    this.sceneKey = key;

    const lines: Feature[] = [];
    const stops: Feature[] = [];
    let main: Feature[] = [];
    let mainMetro = [false, false];
    this.markers.forEach((m) => m.remove());
    this.markers = [];

    if (scene.kind === "line") {
      const { pattern } = scene;
      const metro = isMetrobus(scene.line.code);
      mainMetro = [metro, metro];
      main = [lineFeature(pattern.shape.map((p) => [p[0], p[1]]), "main", metro)];
      lines.push(...this.approxFeatures(pattern, metro));
      const last = pattern.stops.length - 1;
      pattern.stops.forEach((s, i) => {
        if (i > 0 && i < last) stops.push(stopFeature(s, { end: false, metro }));
      });
      const [first, final] = [pattern.stops[0], pattern.stops[last]];
      // Ring hatlarda iki uç aynı durak; adı bir kez yazılsın.
      const path = pattern.shape.map((p): Position => [p[0], p[1]]);
      if (first.id !== final.id) {
        const side = sideAwayFrom(path, false);
        stops.push(stopFeature(first, { end: true, tag: "Kalkış", metro, side }));
      }
      const tag = first.id === final.id ? "Ring" : "Son durak";
      stops.push(stopFeature(final, { end: true, tag, metro, side: sideAwayFrom(path, true) }));
    } else if (scene.kind === "stop") {
      stops.push(stopFeature(scene.stop, { end: true }));
    } else if (scene.kind === "place") {
      for (const s of scene.stops) stops.push(stopFeature(s, { end: false }));
      this.addEnd("", scene.place);
    } else if (scene.kind === "plan") {
      const chosen = scene.options[scene.selected];
      // Çok seçenekte harita çizgiye boğulmasın: aynı güzergâh bir kez çizilir.
      const drawn = new Set(chosen?.legs.map((leg) => leg.pattern));
      for (const option of scene.options) {
        for (const leg of option.legs) {
          if (drawn.has(leg.pattern) || drawn.size > MAX_OTHERS) continue;
          drawn.add(leg.pattern);
          lines.push(lineFeature(cut(leg.shape, ...leg.frac), "other", isMetrobus(leg.line)));
        }
      }
      if (chosen) {
        const { legs } = chosen;
        const rides = legs.map((leg) => cut(leg.shape, ...leg.frac));
        mainMetro = legs.map((leg) => isMetrobus(leg.line));
        main = rides.map((ride, i) => lineFeature(ride, "main", mainMetro[i]));
        legs.forEach((leg, i) => {
          const [start, end] = leg.frac;
          if (start > 0.001) lines.push(lineFeature(cut(leg.shape, 0, start), "rest", mainMetro[i]));
          if (end < 0.999) lines.push(lineFeature(cut(leg.shape, end, 1), "rest", mainMetro[i]));
        });
        // Yürüyüşün öbür ucunda A/B işareti var; yazı ondan uzağa düşsün.
        const awayFrom = (stop: LatLon, end: LatLon | null, fallback: "left" | "right") =>
          end && Math.abs(end.lon - stop.lon) > 0.0015 ? (end.lon < stop.lon ? "left" : "right") : fallback;
        const last = legs.length - 1;
        const first = legs[0].board;
        const final = legs[last].alight;
        const firstSide = awayFrom(first, scene.from, sideAwayFrom(rides[0], false));
        const finalSide = awayFrom(final, scene.to, sideAwayFrom(rides[last], true));
        stops.push(stopFeature(first, { end: true, tag: "Bin", metro: mainMetro[0], side: firstSide }));
        stops.push(stopFeature(final, { end: true, tag: "İn", metro: mainMetro[last], side: finalSide }));
        const walk = (a: LatLon, b: LatLon) =>
          lines.push(lineFeature([[a.lon, a.lat], [b.lon, b.lat]], "walk", mainMetro[0]));
        if (last > 0) {
          const [off, on] = [legs[0].alight, legs[1].board];
          stops.push(
            stopFeature(off, { end: true, tag: "Aktarma", metro: mainMetro[0], side: sideAwayFrom(rides[0], true) }),
          );
          if (off.id !== on.id) {
            stops.push(stopFeature(on, { end: false, metro: mainMetro[1] }));
            walk(off, on);
          }
        }
        if (scene.from) walk(scene.from, first);
        if (scene.to) walk(final, scene.to);
      }
      if (scene.from) this.addEnd("A", scene.from);
      if (scene.to) this.addEnd("B", scene.to);
    }

    this.setData("scene-lines", lines);
    ROUTES.forEach((id, i) => this.setData(id, main.slice(i, i + 1)));
    this.setData("scene-stops", stops);
    this.mainMetro = mainMetro;

    const busy = scene.kind === "city" ? 1 : scene.kind === "line" ? 0.35 : 0.55;
    this.map.setPaintProperty("stops", "circle-opacity", [
      "interpolate", ["linear"], ["zoom"], 13.2, 0, 13.8, busy,
    ]); // prettier-ignore
    this.map.setPaintProperty("stops", "circle-stroke-opacity", [
      "interpolate", ["linear"], ["zoom"], 13.2, 0, 13.8, busy,
    ]); // prettier-ignore
    this.map.setLayoutProperty("stops-label", "visibility", scene.kind === "line" ? "none" : "visible");

    this.applyMask();
    if (changed) {
      this.twoLegs = main.length > 1;
      this.drawing = main.length && animate && !reducedMotion() ? performance.now() : 0;
      this.fitScene(animate ? 1000 : 0);
    }
    this.paintRoute();
    this.hideTip();
    this.dirty = true;
  }

  private mainMetro = [false, false];
  private twoLegs = false;

  private approxFeatures(pattern: Pattern, metro: boolean): Feature[] {
    const features: Feature[] = [];
    pattern.stops.forEach((stop, i) => {
      if (i > 0 && stop.approx) {
        const part = cut(pattern.shape, pattern.stops[i - 1].frac, stop.frac);
        features.push(lineFeature(part, "approx", metro));
      }
    });
    return features;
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
    this.focusPaths = null;
    if (!net || scene.kind === "city" || scene.kind === "place") return;
    const mask = new Uint8Array(net.lineOf.length);
    if (scene.kind === "plan") {
      for (const option of scene.options) for (const leg of option.legs) mask[leg.pattern] = 1;
      // Henüz sonuç yokken şehir boş kalmasın.
      if (!scene.options.length) return;
    } else {
      const codes = scene.kind === "line" ? [scene.line.code] : scene.lines;
      const wanted = new Set(codes.map((c) => net.codeIndex.get(c)));
      for (let p = 0; p < mask.length; p++) if (wanted.has(net.lineOf[p])) mask[p] = 1;
      if (scene.kind === "line") this.maskLineDirection(mask, scene.pattern);
    }
    this.mask = mask;
    if (scene.kind === "stop") {
      const metro = (p: number) => isMetrobus(net.codes[net.lineOf[p]]);
      this.focusPaths = {
        bus: gatherPaths(net, (p) => !!mask[p] && !metro(p)),
        metro: gatherPaths(net, (p) => !!mask[p] && metro(p)),
      };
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

  private fit(bounds: LngLatBounds, duration: number, maxZoom = 15.5) {
    const { clientWidth: w, clientHeight: h } = this.container;
    // Uç durak adları kenardan taşmasın diye yatay pay geniş.
    const margin = Math.min(48, w * 0.06);
    const side = this.scene.kind === "city" ? 0 : Math.min(80, w * 0.05);
    let { left, right, top, bottom } = this.padding;
    // Paneller küçük ekranı kaplarsa haritaya en az üçte bir pay kalsın.
    const sx = Math.min(1, (w * 0.66) / Math.max(1, left + right));
    const sy = Math.min(1, (h * 0.66) / Math.max(1, top + bottom));
    [left, right, top, bottom] = [left * sx, right * sx, top * sy, bottom * sy];
    this.map.fitBounds(bounds, {
      padding: {
        left: left + margin + side,
        right: right + margin + side,
        top: top + margin,
        bottom: bottom + margin,
      },
      maxZoom,
      duration,
    });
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

  private fitScene(duration: number, force = false) {
    const { scene } = this;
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
    if (!force && Math.abs(k - this.light) < 0.012 && !(k !== this.light && (k === 0 || k === 1))) return;
    const flipped = force || k < 0.5 !== this.light < 0.5;
    this.light = k;
    for (const [layer, property, value] of basemapPaint(k)) {
      this.map.setPaintProperty(layer, property as never, value as never);
    }
    this.container.dataset.mapLight = k < 0.5 ? "night" : "day";
    const p = paletteAt(k);
    this.container.style.setProperty("--map-bus", p.bus);
    this.container.style.setProperty("--map-metro", p.metro);
    if (flipped) {
      for (const id of ROUTES) {
        this.map.setLayoutProperty(`${id}-arrows`, "icon-image", k < 0.5 ? "arrow-night" : "arrow-day");
      }
    }
    this.paintRoute();
    this.dirty = true;
    this.lightListeners.forEach((f) => f(k));
  }

  private paintRoute() {
    const { map } = this;
    const night = this.light < 0.5;
    const p = paletteAt(this.light);
    const crisp = night ? NIGHT : DAY;
    const byLine = ["case", ["get", "metro"], p.metro, p.bus] as never;
    const paper = night ? "#0E1519" : "#FFFFFF";
    const set = (layer: string, property: string, value: unknown) =>
      map.setPaintProperty(layer, property as never, value as never);

    set("scene-other", "line-color", byLine);
    set("scene-rest", "line-color", byLine);
    set("scene-approx", "line-color", p.land);
    set("scene-walk", "line-color", crisp.label);
    set("scene-stops", "circle-color", paper);
    set("scene-stops", "circle-stroke-color", byLine);
    set("scene-ends", "circle-color", paper);
    set(
      "scene-ends",
      "circle-stroke-color",
      this.scene.kind === "stop" ? crisp.label : byLine,
    );
    set("stops", "circle-color", paper);
    set("stops", "circle-stroke-color", crisp.labelSoft);
    for (const layer of ["stops-label", "scene-stops-label", "scene-ends-label"]) {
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
      // Aktarmalı yolculukta ikinci otobüs, birincisi çizilip bitince başlar.
      const done = this.twoLegs ? Math.min(1, Math.max(0, progress * 2 - i)) : progress;
      set(id, "line-gradient", gradient(this.mainMetro[i] ? p.metro : p.bus, done));
      set(`${id}-casing`, "line-gradient", gradient(casing, done));
      set(`${id}-arrows`, "icon-opacity", settled);
    });
    set("scene-approx", "line-opacity", settled);
  }

  // --- Canlandırma ------------------------------------------------------------------

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const t = clock.now();
    this.applyLight(daylight(t));
    if (this.drawing) this.paintRoute();

    const wantedOpacity = this.scene.kind === "city" || (this.scene.kind === "plan" && !this.mask) ? 1 : 0;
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

  /** Sokakların rengi: sefer arttıkça belirginleşir. Işık değişince bir kez hesaplanır. */
  private updateFlowColors(flows: StreetFlows) {
    if (this.flowLight === this.light) return;
    this.flowLight = this.light;
    const bus = mixRgb(NIGHT.bus, DAY.bus, this.light);
    const metro = mixRgb(NIGHT.metro, DAY.metro, this.light);
    const [low, high] = [20, 118 + 67 * (1 - this.light)];
    const out = new Uint8Array(this.flowColors.length);
    for (let i = 0; i < flows.count; i++) {
      const color = flows.metro[i] ? metro : bus;
      out[i * 4] = color[0];
      out[i * 4 + 1] = color[1];
      out[i * 4 + 2] = color[2];
      out[i * 4 + 3] = low + (high - low) * flows.weight[i] ** 2.2;
    }
    this.flowColors = out;
  }

  private draw(t: number, metersPerPixel: number) {
    const { net, fleet, flows } = this;
    if (!net || !fleet || !flows) return;
    const zoom = this.map.getZoom();
    const night = 1 - this.light;
    const focused = this.mask !== null;
    const icons = zoom >= ICON_ZOOM || focused;
    const bus = mixRgb(NIGHT.bus, DAY.bus, this.light);
    const metro = mixRgb(NIGHT.metro, DAY.metro, this.light);
    // Gece noktalar far gibi: ortası beyaza yakın, izi hattın renginde.
    const lit = (c: Rgb) => c.map((v) => Math.round(v + (255 - v) * 0.62 * night)) as Rgb;
    const trail =
      reducedMotion() || zoom > 14.5
        ? 0
        : Math.min(240, Math.max(25, ((focused ? 30 : 17) * metersPerPixel) / BUS_SPEED));
    const seen = this.map.getBounds();
    const padX = (seen.getEast() - seen.getWest()) * 0.08;
    const padY = (seen.getNorth() - seen.getSouth()) * 0.08;
    fleet.update(
      t,
      clock.service,
      this.mask,
      trail,
      icons,
      { bus: lit(bus), metro: lit(metro), trailBus: bus, trailMetro: metro, trailAlpha: 190 },
      [seen.getWest() - padX, seen.getSouth() - padY, seen.getEast() + padX, seen.getNorth() + padY],
    );

    const always = { depthCompare: "always", depthWriteEnabled: false };
    const layers: unknown[] = [];
    if (this.networkOpacity > 0) {
      this.updateFlowColors(flows);
      layers.push(
        new LineLayer({
          id: "network",
          beforeId: ANCHOR_ROUTES,
          parameters: always,
          data: this.flowData(flows),
          widthUnits: "pixels",
          widthScale: at([[9, 1.5], [11, 2.6], [13, 4.6], [15, 8], [17, 15]], zoom),
          widthMinPixels: 0.6,
          opacity: this.networkOpacity * at([[13, 1], [15, 0.75 - 0.15 * this.light], [17, 0.45]], zoom),
        } as never),
      );
    }
    if (this.focusPaths) {
      const width = at([[9, 1.6], [12, 2.4], [15, 4.5], [17, 8]], zoom);
      for (const [kind, color] of [["bus", bus], ["metro", metro]] as const) {
        layers.push(
          new PathLayer({
            id: `focus-${kind}`,
            beforeId: ANCHOR_ROUTES,
            parameters: always,
            data: this.focusPaths[kind] as never,
            _pathType: "open",
            getColor: color,
            getWidth: width,
            widthUnits: "pixels",
            jointRounded: true,
            capRounded: true,
            opacity: 0.32,
          } as never),
        );
      }
    }

    const base = { beforeId: "label-road", parameters: always };
    if (fleet.trailCount) {
      layers.push(
        new LineLayer({
          ...base,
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
    if (icons) this.drawIcons(layers, base, zoom, focused);
    else this.drawDots(layers, base, zoom, night);
    this.overlay.setProps({ layers: layers as never });
  }

  private flowDataCache: { colors: Uint8Array; data: object } | null = null;

  /** deck.gl, `data` nesnesi değişmedikçe yüz bin parçayı ekran kartına yeniden yollamaz. */
  private flowData(flows: StreetFlows): object {
    if (this.flowDataCache?.colors !== this.flowColors) {
      const previous = this.flowDataCache?.data as { attributes: object } | undefined;
      this.flowDataCache = {
        colors: this.flowColors,
        data: {
          length: flows.count,
          attributes: {
            getSourcePosition: { value: flows.from, size: 3 },
            getTargetPosition: { value: flows.to, size: 3 },
            getWidth: { value: flows.weight, size: 1 },
            ...previous?.attributes,
            getColor: { value: this.flowColors, size: 4, normalized: true },
          },
        },
      };
    }
    return this.flowDataCache!.data;
  }

  private drawDots(layers: unknown[], base: object, zoom: number, night: number) {
    const fleet = this.fleet!;
    // Gündüz ışıma yok; nokta biraz büyür ve ince beyaz çerçeveyle çizgiden ayrılır.
    const radius = at([[9, 0.9], [11, 1.5], [13, 3]], zoom) * (1 + 0.45 * (1 - night));
    const data = () => ({
      length: fleet.count,
      attributes: {
        getPosition: { value: fleet.positions, size: 3 },
        getFillColor: { value: fleet.colors, size: 4, normalized: true },
      },
    });
    if (night > 0.3) {
      layers.push(
        new ScatterplotLayer({
          ...base,
          id: "bus-glow",
          data: data(),
          getRadius: radius * 2.4,
          radiusUnits: "pixels",
          opacity: 0.2 * night,
        } as never),
      );
    }
    layers.push(
      new ScatterplotLayer({
        ...base,
        id: "bus-dots",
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

  private drawIcons(layers: unknown[], base: object, zoom: number, focused: boolean) {
    const fleet = this.fleet!;
    const net = this.net!;
    const suffix = this.light < 0.5 ? "night" : "day";
    const kinds = { bus: `bus-${suffix}`, metro: `metro-${suffix}` };
    // Metrobüs gibi sık hatlarda yüzden fazla araç var; uzaktan birbirine girmesinler.
    const crowding = zoom < 13 ? Math.min(1, Math.max(0.5, Math.sqrt(32 / Math.max(1, fleet.count)))) : 1;
    layers.push(
      new IconLayer({
        ...base,
        id: "bus-icons",
        data: {
          length: fleet.count,
          attributes: {
            getPosition: { value: fleet.positions, size: 3 },
            getAngle: { value: fleet.angles, size: 1 },
          },
        },
        iconAtlas: this.icon,
        iconMapping: ICON_MAPPING,
        getIcon: (_: unknown, { index }: { index: number }) =>
          this.metroLine[net.lineOf[fleet.patterns[index]]] ? kinds.metro : kinds.bus,
        updateTriggers: { getIcon: [suffix] },
        getSize: 12,
        sizeUnits: "meters",
        sizeMinPixels:
          this.scene.kind === "line"
            ? at([[9.5, 9], [12, 14], [14, 17]], zoom) * crowding
            : at([[9.5, 6.5], [13, focused ? 10 : 8], [15, 14]], zoom),
        sizeMaxPixels: 44,
        billboard: false,
        alphaCutoff: 0.05,
        pickable: true,
      } as never),
    );
    // Tek hat seçiliyken kodu her otobüse yazmak gürültü olur.
    if (zoom < CODE_ZOOM || this.scene.kind === "line" || !this.codeFontReady) return;
    const codes = Array.from({ length: Math.min(fleet.count, 250) }, (_, i) => ({
      text: net.codes[net.lineOf[fleet.patterns[i]]],
      position: [fleet.positions[i * 3], fleet.positions[i * 3 + 1]],
    }));
    const night = this.light < 0.5;
    layers.push(
      new TextLayer({
        ...base,
        id: "bus-codes",
        data: codes,
        getText: (d: { text: string }) => d.text,
        getPosition: (d: { position: Position }) => d.position,
        characterSet: "ABCÇDEFGĞHIİJKLMNOÖPQRSŞTUÜVWXYZ0123456789-./ ",
        fontFamily: '"Barlow Semi Condensed", Barlow, sans-serif',
        fontWeight: 600,
        fontSettings: { fontSize: 48, buffer: 6 },
        getSize: 13,
        getPixelOffset: [0, -20],
        getColor: night ? [232, 238, 240] : [20, 36, 44],
        background: true,
        getBackgroundColor: night ? [17, 26, 32, 225] : [255, 255, 255, 235],
        backgroundPadding: [4, 1, 4, 2],
        backgroundBorderRadius: 3,
      } as never),
    );
  }

  // --- İşaretçi ---------------------------------------------------------------------

  private busAt(x: number, y: number): number {
    if (!this.fleet) return -1;
    const hit = this.overlay.pickObject({ x, y, radius: 6, layerIds: ["bus-dots", "bus-icons"] });
    return hit && hit.index >= 0 && hit.index < this.fleet.count
      ? this.fleet.patterns[hit.index]
      : -1;
  }

  private stopAt(x: number, y: number): StopInfo | null {
    const layers = ["scene-ends", "scene-stops", "stops"];
    const box: [Position, Position] = [
      [x - 5, y - 5],
      [x + 5, y + 5],
    ];
    const hit = this.map.queryRenderedFeatures(box, { layers })[0];
    return hit ? (this.stopById.get(Number(hit.properties.id)) ?? null) : null;
  }

  private hovering = false;

  private hover() {
    if (!this.ready || this.picking || this.hovering || this.map.isMoving()) return;
    this.hovering = true;
    requestAnimationFrame(() => {
      this.hovering = false;
      if (!this.ready || !this.pointer || this.map.isMoving()) return;
      const { x, y } = this.pointer;
      const pattern = this.busAt(x, y);
      if (pattern >= 0) {
        const code = this.net!.codes[this.net!.lineOf[pattern]];
        this.showTip(x, y, code, this.net!.signs[pattern]);
        return;
      }
      const stop = this.stopAt(x, y);
      if (stop) this.showTip(x, y, "", stop.name, stop.towards && towardsText(stop.towards));
      else this.hideTip();
    });
  }

  private showTip(x: number, y: number, code: string, text: string, detail = "") {
    const [badge, label] = this.tip.children as unknown as [HTMLElement, HTMLElement];
    badge.textContent = code;
    badge.dataset.metro = String(isMetrobus(code));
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
    if (!this.picking) {
      const pattern = this.busAt(e.point.x, e.point.y);
      if (pattern >= 0) {
        this.events.onLine(this.net!.codes[this.net!.lineOf[pattern]], pattern);
        return;
      }
      const stop = this.stopAt(e.point.x, e.point.y);
      if (stop) {
        this.events.onStop(stop.id);
        return;
      }
    }
    this.events.onPoint(where);
  }
}
