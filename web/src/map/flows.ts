/** Sokak ağının yoğunluğu: aynı yolu kullanan güzergâhlar tek çizgide toplanır. */
import type { Network } from "../engine/network";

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
