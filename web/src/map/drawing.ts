/**
 * Haritadaki çizgilerin hazırlığı: yüz binlerce noktadan sokak ağı, raylar ve deniz yolları.
 * Arka plan işçisinde bir kez yapılır; harita bu sırada takılmaz.
 */
import { underSea } from "../alive/tube";
import type { RawIndex } from "../engine/city";
import type { Network } from "../engine/network";
import { GROUP_OF, GROUPS } from "../groups";
import type { Group, Mode } from "../types";
import { type StreetFlows, streetFlows, weekdayTrips } from "./flows";
import { distinctPatterns, ferryLanes, gatherPaths, type PathData } from "./paths";

/** Sokak ağı grupları alttan üste. Vapur ve raylı hatlar ayrı çizilir. */
export const STREET_GROUPS = ["minibus", "bus", "metrobus"] as const;
export type StreetGroup = (typeof STREET_GROUPS)[number];

export interface Drawing {
  /** Hat -> GROUPS içindeki sıra. */
  groupOf: Uint8Array;
  flows: Record<StreetGroup, StreetFlows>;
  lanes: PathData;
  rail: PathData;
  /** Raylı çizimin her noktası -> hat. */
  railLine: Uint32Array;
  /** Rozeti yazılacak güzergâhlar. */
  badges: number[];
}

export function drawNetwork(net: Network, index: RawIndex): Drawing {
  const lines = new Map(index.lines.map(([id, code, , mode, color]) => [id, { code, mode: mode as Mode, color }]));
  const groupOf = Uint8Array.from(net.codes, (id) => GROUPS.indexOf(GROUP_OF[lines.get(id)?.mode ?? "bus"]));
  const inGroup = (group: Group) => {
    const wanted = GROUPS.indexOf(group);
    return (p: number) => groupOf[net.lineOf[p]] === wanted;
  };
  const trips = weekdayTrips(net);
  const flows = Object.fromEntries(STREET_GROUPS.map((g) => [g, streetFlows(net, trips, inGroup(g))])) as Drawing["flows"];
  const piers = index.stops.filter((s) => s[6] === "ferry").map((s) => ({ lat: s[3], lon: s[4] }));
  const lanes = ferryLanes(net, Array.from(net.lineOf.keys()).filter(inGroup("ferry")), trips, piers);

  // Marmaray'ın kısa seferleri ayrı hat kaydı; haritada aynı çizgi, tek rozet.
  const isRail = inGroup("rail");
  const byName = new Map<string, number[]>();
  for (let p = 0; p < net.lineOf.length; p++) {
    if (!isRail(p)) continue;
    const line = lines.get(net.codes[net.lineOf[p]]);
    const key = `${line?.code}|${line?.color}`;
    byName.set(key, [...(byName.get(key) ?? []), p]);
  }
  const drawn = [...byName.values()].map((patterns) => distinctPatterns(net, patterns));
  const chosen = drawn.flat();
  const deep = (p: number, k: number) => lines.get(net.codes[net.lineOf[p]])?.mode === "train" && underSea(net.lonlat[k * 2], net.lonlat[k * 2 + 1]);
  const railLine: number[] = [];
  for (const p of chosen) for (let k = net.offsets[p]; k < net.offsets[p + 1]; k++) railLine.push(net.lineOf[p]);
  return { groupOf, flows, lanes, rail: gatherPaths(net, chosen, deep), railLine: Uint32Array.from(railLine), badges: drawn.map((patterns) => patterns[0]) };
}

/** Kopyalanmadan geçirilecek diziler. */
export const buffersOf = (d: Drawing): ArrayBuffer[] =>
  [
    ...Object.values(d.flows).flatMap((f) => [f.from, f.to, f.weight]),
    ...[d.lanes, d.rail].flatMap((p) => [p.startIndices, p.attributes.getPath.value]),
    d.railLine,
    d.groupOf,
  ].map((a) => a.buffer as ArrayBuffer);
