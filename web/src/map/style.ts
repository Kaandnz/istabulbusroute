/** Altlık harita: OpenFreeMap karoları, kendi çizimimiz. Renkler gün ışığına (k) göre karışır. */

import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { DAY, NIGHT, type Palette } from "../palette";

export type Rgb = [number, number, number];

const parse = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

export function mixRgb(night: string, day: string, k: number): Rgb {
  const a = parse(night);
  const b = parse(day);
  return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as Rgb;
}

export const css = (c: Rgb, alpha = 1) => `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;

/** Paletin `k` anındaki hali; k: 0 gece, 1 gündüz. */
export function paletteAt(k: number): Palette {
  const crisp = k < 0.5 ? NIGHT : DAY;
  const at = (key: keyof Palette) => css(mixRgb(NIGHT[key], DAY[key], k));
  return {
    land: at("land"),
    water: at("water"),
    park: at("park"),
    building: at("building"),
    road: at("road"),
    roadMajor: at("roadMajor"),
    roadCasing: at("roadCasing"),
    track: at("track"),
    seaLane: at("seaLane"),
    bus: at("bus"),
    metrobus: at("metrobus"),
    rail: at("rail"),
    ferry: at("ferry"),
    minibus: at("minibus"),
    // Yazı ara tonda okunmaz olur; bu yüzden yarı yolda keskin değişir.
    label: crisp.label,
    // Alacakaranlıkta zemin ortaya yaklaşır; küçük yazılar o sırada zeminden uzaklaşır.
    labelSoft:
      k < 0.5
        ? css(mixRgb(NIGHT.labelSoft, "#D3DDE1", k * 2))
        : css(mixRgb("#22333B", DAY.labelSoft, k * 2 - 1)),
    labelWater: crisp.labelWater,
    halo: crisp.halo,
  };
}

/** deck.gl ağ katmanı bunun altına, otobüsler LABELS'ın altına girer. */
export const ANCHOR_ROUTES = "anchor-routes";
export const ANCHOR_LABELS = "anchor-labels";
/** Düz araçlar bunun altında, 3D sahne üstünde, yazılar ikisinin de üstünde. */
export const ANCHOR_3D = "anchor-3d";
export const FIRST_LABEL = "label-road";
/** 3D deniz bunun, 3D binalar ANCHOR_ROUTES'un altına girer. */
export const ABOVE_WATER = "waterway";

const NAME = ["coalesce", ["get", "name:tr"], ["get", "name"]];
const SOURCE = "omt";
/** Karoların güncel adresini veren belge. */
export const PLANET = "https://tiles.openfreemap.org/planet";

const zoomed = (...stops: number[]) => ["interpolate", ["exponential", 1.5], ["zoom"], ...stops];
const linear = (...stops: number[]) => ["interpolate", ["linear"], ["zoom"], ...stops];
const inClass = (...names: string[]) => ["match", ["get", "class"], names, true, false];
const notTunnel = ["!=", ["get", "brunnel"], "tunnel"];
const isBridge = ["==", ["get", "brunnel"], "bridge"];

const ROADS: { id: string; classes: string[]; minzoom: number; width: number[]; major: boolean }[] = [
  { id: "minor", classes: ["minor", "service"], minzoom: 13, width: [13, 0.8, 15, 3, 18, 16], major: false },
  { id: "tertiary", classes: ["tertiary"], minzoom: 12, width: [12, 0.8, 14, 2.6, 18, 20], major: false },
  { id: "secondary", classes: ["secondary"], minzoom: 10.5, width: [10.5, 0.6, 14, 3.6, 18, 24], major: false },
  { id: "primary", classes: ["primary"], minzoom: 9, width: [9, 0.6, 12, 1.8, 14, 4.4, 18, 28], major: true },
  { id: "motorway", classes: ["motorway", "trunk"], minzoom: 7, width: [7, 0.7, 11, 2, 14, 5.4, 18, 32], major: true },
];

const wider = (width: number[], by: number) => width.map((v, i) => (i % 2 ? v + by : v));

/** Altlıktaki renklerin tümü; hem ilk stil hem ışık değişimi buradan beslenir. `snow`: tutan kar, 0..1. */
export function basemapPaint(k: number, snow = 0): [layer: string, property: string, value: unknown][] {
  const p = paletteAt(k);
  if (snow > 0) {
    const whiten = (key: "land" | "park" | "building", day: string, night: string, most: number) => {
      const from = mixRgb(NIGHT[key], DAY[key], k);
      const to = mixRgb(night, day, k);
      p[key] = css(from.map((v, i) => Math.round(v + (to[i] - v) * snow * most)) as Rgb);
    };
    whiten("land", "#FBFDFE", "#26333C", 1);
    whiten("park", "#EDF4F3", "#22312F", 0.9);
    whiten("building", "#F6F9FA", "#33424C", 1);
  }
  return [
    ["land", "background-color", p.land],
    ["park", "fill-color", p.park],
    ["water", "fill-color", p.water],
    ["waterway", "line-color", p.water],
    ["sea-lane", "line-color", p.seaLane],
    ["runway", "line-color", p.road],
    ["building-flat", "fill-color", p.building],
    ["building-3d", "fill-extrusion-color", p.building],
    ["track", "line-color", p.track],
    ...ROADS.flatMap((r): [string, string, unknown][] => [
      [`road-${r.id}-casing`, "line-color", p.roadCasing],
      [`road-${r.id}`, "line-color", r.major ? p.roadMajor : p.road],
    ]),
    ["bridge-casing", "line-color", css(mixRgb("#0A1A22", "#B4C8CE", k))],
    ["bridge", "line-color", css(mixRgb("#3A4B56", "#FFFFFF", k))],
    ["label-water", "text-color", p.labelWater],
    ["label-water-line", "text-color", p.labelWater],
    ["label-road", "text-color", p.labelSoft],
    ["label-road", "text-halo-color", p.halo],
    ["label-small", "text-color", p.labelSoft],
    ["label-small", "text-halo-color", p.halo],
    ["label-suburb", "text-color", p.labelSoft],
    ["label-suburb", "text-halo-color", p.halo],
    ["label-town", "text-color", p.label],
    ["label-town", "text-halo-color", p.halo],
  ];
}

/** Araca binince ufukta görünen gökyüzü. */
export const skyAt = (k: number, horizon?: string) => ({
  "sky-color": css(mixRgb("#0B1620", "#7FB6D6", k)),
  "horizon-color": horizon ?? css(mixRgb("#24384A", "#EAF3F5", k)),
  "fog-color": horizon ?? css(mixRgb("#16222B", "#EAF1F2", k)),
  "sky-horizon-blend": 0.7,
  "horizon-fog-blend": 0.7,
  "fog-ground-blend": 0.55,
});

export function buildStyle(k: number): StyleSpecification {
  const empty = { type: "FeatureCollection", features: [] };
  const road = (id: string, extra: object) => ({
    id,
    type: "line",
    source: SOURCE,
    "source-layer": "transportation",
    ...extra,
  });
  const label = (id: string, sourceLayer: string, extra: object) => ({
    id,
    type: "symbol",
    source: SOURCE,
    "source-layer": sourceLayer,
    ...extra,
  });
  const halo = { "text-halo-width": 1.4, "text-halo-blur": 0.4 };

  const layers = [
    { id: "land", type: "background", paint: {} },
    {
      id: "park",
      type: "fill",
      source: SOURCE,
      "source-layer": "landcover",
      filter: inClass("wood", "grass", "farmland"),
      paint: {
        "fill-opacity": ["match", ["get", "class"], "wood", 1, "farmland", 0.35, 0.8],
        "fill-antialias": false,
      },
    },
    { id: "water", type: "fill", source: SOURCE, "source-layer": "water", paint: {} },
    {
      id: "waterway",
      type: "line",
      source: SOURCE,
      "source-layer": "waterway",
      minzoom: 11,
      paint: { "line-width": linear(11, 0.6, 16, 3) },
    },
    road("sea-lane", {
      filter: inClass("ferry"),
      minzoom: 9.5,
      paint: { "line-width": 1, "line-dasharray": [4, 4], "line-opacity": linear(9.5, 0.4, 12, 0.9) },
    }),
    {
      id: "runway",
      type: "line",
      source: SOURCE,
      "source-layer": "aeroway",
      filter: inClass("runway", "taxiway"),
      minzoom: 10,
      paint: {
        "line-width": zoomed(10, 1, 14, 8, 17, 40),
        "line-opacity": ["match", ["get", "class"], "runway", 1, 0.4],
      },
    },
    {
      id: "building-flat",
      type: "fill",
      source: SOURCE,
      "source-layer": "building",
      // 3D binaların erişmediği uzak mahalleler boş arazi gibi durmasın.
      minzoom: 13,
      maxzoom: 16.5,
      paint: { "fill-opacity": linear(13, 0, 13.8, 0.8), "fill-antialias": false },
    },
    ...ROADS.map((r) =>
      road(`road-${r.id}-casing`, {
        filter: ["all", inClass(...r.classes), notTunnel],
        minzoom: Math.max(r.minzoom, 11),
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": zoomed(...wider(r.width, 1.6)) },
      }),
    ),
    ...ROADS.map((r) =>
      road(`road-${r.id}`, {
        filter: ["all", inClass(...r.classes), notTunnel],
        minzoom: r.minzoom,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-width": zoomed(...r.width) },
      }),
    ),
    road("track", {
      filter: ["all", inClass("rail", "transit"), notTunnel],
      minzoom: 11,
      paint: { "line-width": linear(11, 0.7, 16, 2), "line-dasharray": [5, 2] },
    }),
    // Boğaz ve Haliç köprüleri suyun üstünde kaybolmasın.
    road("bridge-casing", {
      filter: ["all", inClass("motorway", "trunk"), isBridge],
      minzoom: 9,
      layout: { "line-cap": "butt" },
      paint: { "line-width": zoomed(...wider(ROADS[ROADS.length - 1].width, 1.8)) },
    }),
    road("bridge", {
      filter: ["all", inClass("motorway", "trunk"), isBridge],
      minzoom: 9,
      layout: { "line-cap": "butt" },
      paint: { "line-width": zoomed(...ROADS[ROADS.length - 1].width) },
    }),
    {
      id: "building-3d",
      type: "fill-extrusion",
      source: SOURCE,
      "source-layer": "building",
      minzoom: 14.5,
      paint: {
        "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.72,
      },
    },
    { id: ANCHOR_ROUTES, type: "line", source: "none", paint: {} },
    { id: ANCHOR_LABELS, type: "line", source: "none", paint: {} },
    { id: ANCHOR_3D, type: "line", source: "none", paint: {} },
    label("label-road", "transportation_name", {
      minzoom: 13,
      filter: [
        "step",
        ["zoom"],
        inClass("motorway", "trunk", "primary"),
        14,
        inClass("motorway", "trunk", "primary", "secondary", "tertiary"),
        15.3,
        inClass("motorway", "trunk", "primary", "secondary", "tertiary", "minor"),
      ],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 320,
        "text-field": NAME,
        "text-font": ["Noto Sans Regular"],
        "text-size": linear(13, 10.5, 17, 13),
        "text-max-angle": 30,
      },
      paint: halo,
    }),
    label("label-water-line", "water_name", {
      filter: ["match", ["geometry-type"], ["LineString", "MultiLineString"], true, false],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 500,
        "text-field": NAME,
        "text-font": ["Noto Sans Italic"],
        "text-size": linear(9, 12, 14, 17),
        "text-letter-spacing": 0.22,
        "text-max-angle": 40,
      },
      paint: {},
    }),
    label("label-water", "water_name", {
      filter: ["match", ["geometry-type"], ["Point", "MultiPoint"], true, false],
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Italic"],
        "text-size": linear(8, 11, 13, 16),
        "text-letter-spacing": 0.18,
        "text-max-width": 6,
      },
      paint: {},
    }),
    label("label-small", "place", {
      minzoom: 13,
      filter: inClass("neighbourhood", "hamlet", "isolated_dwelling"),
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Regular"],
        "text-size": linear(13, 10.5, 16, 13),
        "text-max-width": 7,
      },
      paint: halo,
    }),
    label("label-suburb", "place", {
      minzoom: 11.2,
      maxzoom: 16,
      filter: inClass("suburb", "quarter", "village", "island"),
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Regular"],
        "text-size": linear(11, 10.5, 15, 14),
        "text-max-width": 7,
        "text-padding": 8,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: halo,
    }),
    label("label-town", "place", {
      maxzoom: 15.5,
      // Yakından bakınca kocaman "İstanbul" yazısı yapıların üstüne düşmesin.
      filter: ["step", ["zoom"], inClass("town", "city"), 14, inClass("town")],
      layout: {
        "text-field": NAME,
        "text-font": ["Noto Sans Bold"],
        "text-size": [
          "interpolate", ["linear"], ["zoom"],
          8, ["match", ["get", "class"], "city", 15, 10],
          13, ["match", ["get", "class"], "city", 22, 16],
        ],
        "text-max-width": 7,
        "text-padding": 6,
        "symbol-sort-key": ["coalesce", ["get", "rank"], 99],
      },
      paint: halo,
    }),
  ] as unknown as LayerSpecification[];

  const byId = new Map(layers.map((l) => [l.id, l]));
  for (const [id, property, value] of basemapPaint(k)) {
    const layer = byId.get(id) as { paint: Record<string, unknown> };
    layer.paint = { ...layer.paint, [property]: value };
  }

  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    light: { anchor: "viewport", color: "#ffffff", intensity: 0.25, position: [1.2, 200, 35] },
    transition: { duration: 250, delay: 0 },
    sky: skyAt(k),
    sources: {
      [SOURCE]: { type: "vector", url: PLANET },
      none: { type: "geojson", data: empty },
    },
    layers,
  } as StyleSpecification;
}
