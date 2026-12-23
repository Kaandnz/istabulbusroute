/** Tüm ağın çizgileri ve sefer kalkışları (network.bin) ile otobüs konumu hesabı. */

import { groupOfLine } from "../lines";
import { type Network } from "../engine/network.ts";
import type { Group, Service } from "../types";

export { type Network, parseNetwork, type TripTable } from "../engine/network.ts";

const DAY = 86400;
/** Süre oranı dosyada 0..65535 tamsayı. */
const FRAC = 65535;

/** Seçili gruplardaki güzergâhlar; hepsi seçiliyse null. */
function patternsIn(net: Network, groups?: ReadonlySet<Group>): Uint8Array | null {
  if (!groups) return null;
  const lines = net.codes.map((id) => (groups.has(groupOfLine(id)) ? 1 : 0));
  return lines.every(Boolean) ? null : Uint8Array.from(net.lineOf, (line) => lines[line]);
}

/** `start` dizisinde `value`'dan büyük ilk elemanın sırası. */
export function upperBound(start: Uint32Array, value: number): number {
  let lo = 0;
  let hi = start.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (start[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Günün her dilimi için, dilimin başında yolda olan araç sayısı. */
export function activeCounts(
  net: Network,
  service: Service,
  bucketSeconds: number,
  groups?: ReadonlySet<Group>,
): Uint16Array {
  const buckets = Math.ceil(DAY / bucketSeconds);
  const counts = new Uint16Array(buckets);
  const table = net.trips[service];
  if (!table) return counts;
  const wanted = patternsIn(net, groups);
  for (let i = 0; i < table.start.length; i++) {
    if (wanted && !wanted[table.pattern[i]]) continue;
    const end = table.start[i] + table.duration[i];
    for (let b = Math.ceil(table.start[i] / bucketSeconds); b * bucketSeconds < end; b++) {
      counts[b % buckets]++;
    }
  }
  return counts;
}

export function countActive(
  net: Network,
  service: Service,
  t: number,
  groups?: ReadonlySet<Group>,
): number {
  const table = net.trips[service];
  if (!table) return 0;
  const wanted = patternsIn(net, groups);
  let count = 0;
  // Gece yarısını aşan seferler ertesi günün ilk saatlerinde de yolda görünür.
  for (let time = t; time <= t + DAY; time += DAY) {
    for (let i = upperBound(table.start, time) - 1; i >= 0; i--) {
      if (table.start[i] + table.longest <= time) break;
      if (table.start[i] + table.duration[i] <= time) continue;
      if (!wanted || wanted[table.pattern[i]]) count++;
    }
  }
  return count;
}

/** `locate` sonucu buraya yazılır; her karede binlerce nesne oluşmasın diye paylaşılır. */
export const spot = { lon: 0, lat: 0, segment: 0 };

/** Güzergâhın süre oranı `f` (0..1) noktasındaki yeri. */
export function locate(net: Network, pattern: number, f: number): void {
  const { vt, lonlat } = net;
  const first = net.offsets[pattern];
  const last = net.offsets[pattern + 1] - 1;
  const target = f <= 0 ? 0 : f >= 1 ? FRAC : f * FRAC;
  let lo = first;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (vt[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = vt[hi] - vt[lo];
  const r = span > 0 ? Math.min(1, Math.max(0, (target - vt[lo]) / span)) : 0;
  const a = lo * 2;
  const b = hi * 2;
  spot.lon = lonlat[a] + (lonlat[b] - lonlat[a]) * r;
  spot.lat = lonlat[a + 1] + (lonlat[b + 1] - lonlat[a + 1]) * r;
  spot.segment = lo;
}

/** İki nokta arasındaki yön, derece; doğudan başlar, saat yönünün tersine artar. */
export function heading(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const x = (lon2 - lon1) * 0.7547; // cos(41°)
  return (Math.atan2(lat2 - lat1, x) * 180) / Math.PI;
}

/** Üst üste binen noktalarda (durak, dönüş) bile anlamlı bir yön bulur. */
export function headingAt(net: Network, pattern: number, segment: number): number {
  const { lonlat } = net;
  const last = net.offsets[pattern + 1] - 1;
  let a = segment;
  let b = Math.min(last, segment + 1);
  while (b < last && lonlat[a * 2] === lonlat[b * 2] && lonlat[a * 2 + 1] === lonlat[b * 2 + 1]) b++;
  while (
    a > net.offsets[pattern] &&
    lonlat[a * 2] === lonlat[b * 2] &&
    lonlat[a * 2 + 1] === lonlat[b * 2 + 1]
  )
    a--;
  return heading(lonlat[a * 2], lonlat[a * 2 + 1], lonlat[b * 2], lonlat[b * 2 + 1]);
}

export interface OnPath {
  lon: number;
  lat: number;
  /** Üstünde olduğu parçanın ilk noktası. */
  segment: number;
}

/** Yol üstünde `meters` geriye gider; hat başında yol biterse ilk parçanın doğrultusunda uzatır. */
export function stepBack(net: Network, pattern: number, from: OnPath, meters: number): OnPath {
  const { lonlat } = net;
  const first = net.offsets[pattern];
  let { lon, lat, segment } = from;
  let left = meters;
  while (left > 0) {
    const [a, b] = [lonlat[segment * 2], lonlat[segment * 2 + 1]];
    const length = Math.hypot((lon - a) * 84010, (lat - b) * 111050);
    if (length >= left) {
      const r = left / length;
      return { lon: lon + (a - lon) * r, lat: lat + (b - lat) * r, segment };
    }
    left -= length;
    [lon, lat] = [a, b];
    if (segment === first) break;
    segment--;
  }
  if (left > 0) {
    const angle = (headingAt(net, pattern, first) * Math.PI) / 180;
    lon -= (Math.cos(angle) * left) / 84010;
    lat -= (Math.sin(angle) * left) / 111050;
  }
  return { lon, lat, segment };
}

/** Güzergâh başına bir hafta içi günündeki sefer sayısı. */
export function weekdayTrips(net: Network): Uint32Array {
  const counts = new Uint32Array(net.lineOf.length);
  for (const p of net.trips[0].pattern) counts[p]++;
  return counts;
}

/** Sokak parçaları ve her birinden bir hafta içi gününde geçen sefer sayısı. */
export interface StreetFlows {
  count: number;
  from: Float64Array;
  to: Float64Array;
  /** 0..1; sefer sayısının logaritmik ölçeği. */
  weight: Float32Array;
}

/**
 * Aynı yolu kullanan güzergâhları tek çizgide toplar. Böylece yoğun koridorlar,
 * üst üste binen binlerce çizgiden değil, gerçek sefer sayısından belli olur.
 */
export function streetFlows(
  net: Network,
  perPattern: Uint32Array,
  wanted: (pattern: number) => boolean,
): StreetFlows {
  const pointIds = new Map<number, number>();
  const pointId = (v: number) => {
    const x = Math.round((net.lonlat[v * 2] - 27) * 1e5);
    const y = Math.round((net.lonlat[v * 2 + 1] - 40) * 1e5);
    const key = x * 262144 + y;
    let id = pointIds.get(key);
    if (id === undefined) pointIds.set(key, (id = pointIds.size));
    return id;
  };
  const segments = new Map<number, number>();
  const first: number[] = [];
  const second: number[] = [];
  const flow: number[] = [];
  for (let p = 0; p < perPattern.length; p++) {
    const trips = perPattern[p];
    if (!trips || !wanted(p)) continue;
    let previous = pointId(net.offsets[p]);
    for (let v = net.offsets[p] + 1; v < net.offsets[p + 1]; v++) {
      const id = pointId(v);
      if (id === previous) continue;
      if (net.gap[v]) {
        previous = id;
        continue;
      }
      const key = Math.min(id, previous) * 2097152 + Math.max(id, previous);
      const known = segments.get(key);
      if (known === undefined) {
        segments.set(key, flow.length);
        first.push(v - 1);
        second.push(v);
        flow.push(trips);
      } else {
        flow[known] += trips;
      }
      previous = id;
    }
  }

  const count = flow.length;
  const from = new Float64Array(count * 3);
  const to = new Float64Array(count * 3);
  const weight = new Float32Array(count);
  const top = Math.log(1500);
  // Yoğun yollar üstte kalsın diye az sefer geçenler önce çizilir.
  const order = Array.from(flow.keys()).sort((a, b) => flow[a] - flow[b]);
  order.forEach((s, i) => {
    from[i * 3] = net.lonlat[first[s] * 2];
    from[i * 3 + 1] = net.lonlat[first[s] * 2 + 1];
    to[i * 3] = net.lonlat[second[s] * 2];
    to[i * 3 + 1] = net.lonlat[second[s] * 2 + 1];
    weight[i] = Math.min(1, Math.log(1 + flow[s]) / top);
  });
  return { count, from, to, weight };
}
