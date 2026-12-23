/** Ağ dosyasındaki güzergâhları deck.gl'in doğrudan okuduğu ikili çizgi dizilerine çevirir. */

import type { Network } from "../engine/network";

export interface PathData {
  length: number;
  startIndices: Uint32Array;
  attributes: { getPath: { value: Float64Array; size: number } };
}

/** Verilen güzergâhların çizgilerini tek ikili diziye toplar. */
export function gatherPaths(net: Network, chosen: number[], hidden: (p: number, k: number) => boolean = () => false): PathData {
  let vertices = 0;
  for (const p of chosen) vertices += net.offsets[p + 1] - net.offsets[p];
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
      // Kuş uçuşu aralık yol gibi görünmesin; denizin altındaki parça da su üstünde çizilmesin.
      if (net.gap[k] || (k > net.offsets[p] && hidden(p, k - 1) && hidden(p, k))) close();
      value[v * 3] = net.lonlat[k * 2];
      value[v * 3 + 1] = net.lonlat[k * 2 + 1];
    }
    close();
  }
  const startIndices = Uint32Array.from([...starts, v]);
  return { length: starts.length, startIndices, attributes: { getPath: { value, size: 3 } } };
}

const CELL = 0.0011; // yaklaşık 100 m; gidiş ve dönüş rayları aynı hücreye düşer

/**
 * Bir hattın haritada görünmesi için gereken en az güzergâh: en uzunu ve onun geçmediği
 * yere giden kollar (M2'nin Seyrantepe'si gibi). Dönüş yönü üst üste çizilmez.
 */
export function distinctPatterns(net: Network, patterns: number[]): number[] {
  const size = (p: number) => {
    let sum = 0;
    for (let k = net.offsets[p] + 1; k < net.offsets[p + 1]; k++) {
      sum += Math.hypot(
        (net.lonlat[k * 2] - net.lonlat[k * 2 - 2]) * 0.7547,
        net.lonlat[k * 2 + 1] - net.lonlat[k * 2 - 1],
      );
    }
    return sum;
  };
  const covered = new Set<string>();
  const cellsOf = (p: number) => {
    const cells: [number, number][] = [];
    for (let k = net.offsets[p] + 1; k < net.offsets[p + 1]; k++) {
      const [x0, y0] = [net.lonlat[k * 2 - 2], net.lonlat[k * 2 - 1]];
      const [x1, y1] = [net.lonlat[k * 2], net.lonlat[k * 2 + 1]];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (CELL / 2)));
      for (let s = 0; s <= steps; s++) {
        const r = s / steps;
        cells.push([Math.round((x0 + (x1 - x0) * r) / CELL), Math.round((y0 + (y1 - y0) * r) / CELL)]);
      }
    }
    return cells;
  };
  const chosen: number[] = [];
  for (const p of [...patterns].sort((a, b) => size(b) - size(a))) {
    const cells = cellsOf(p);
    const fresh = cells.filter(([x, y]) => !covered.has(`${x},${y}`)).length;
    if (fresh < cells.length * 0.1) continue;
    chosen.push(p);
    for (const [x, y] of cells) {
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) covered.add(`${x + dx},${y + dy}`);
    }
  }
  return chosen;
}

/** Yaklaşık metre; İstanbul enleminde. */
const span = (x0: number, y0: number, x1: number, y1: number) =>
  Math.hypot((x1 - x0) * 84_000, (y1 - y0) * 111_000);

const PIER_REACH = 170; // iskeleye bu kadar yaklaşan vapur ona uğramış sayılır
const SAME_PORT = 380; // Kadıköy'ün iskeleleri gibi yan yana olanlar tek liman

/**
 * Deniz yolları: iki liman arasında tek çizgi. Aynı iki iskele arasında onlarca seferin
 * her biri biraz farklı çizilmiş; hepsi birden çizilince Boğaz yumağa dönüyor.
 */
export function ferryLanes(
  net: Network,
  patterns: number[],
  trips: Uint32Array,
  piers: { lon: number; lat: number }[],
): PathData {
  const port = piers.map((_, i) => i);
  const root = (i: number): number => (port[i] === i ? i : (port[i] = root(port[i])));
  piers.forEach((a, i) => {
    for (let j = 0; j < i; j++) {
      if (span(a.lon, a.lat, piers[j].lon, piers[j].lat) < SAME_PORT) port[root(i)] = root(j);
    }
  });

  interface Lane {
    points: [number, number][];
    meters: number;
    trips: number;
  }
  const lanes = new Map<string, Lane>();
  for (const p of patterns) {
    let from = -1;
    let points: [number, number][] = [];
    let meters = 0;
    const visit = (x: number, y: number) => {
      const last = points[points.length - 1];
      if (last) meters += span(last[0], last[1], x, y);
      points.push([x, y]);
      let near = -1;
      let best = PIER_REACH;
      piers.forEach((pier, i) => {
        const d = span(x, y, pier.lon, pier.lat);
        if (d < best) [best, near] = [d, i];
      });
      if (near < 0) return;
      const here = root(near);
      if (from >= 0 && here !== from) {
        const key = here < from ? `${here}-${from}` : `${from}-${here}`;
        const known = lanes.get(key);
        // Limanlar arası en kısa kayıt, dolanmayan yoldur.
        if (!known || meters < known.meters * 0.97) {
          lanes.set(key, { points: [...points], meters, trips: trips[p] + (known?.trips ?? 0) });
        } else known.trips += trips[p];
      }
      from = here;
      points = [[x, y]];
      meters = 0;
    };
    for (let k = net.offsets[p]; k < net.offsets[p + 1]; k++) {
      const [x, y] = [net.lonlat[k * 2], net.lonlat[k * 2 + 1]];
      const last = k > net.offsets[p] ? [net.lonlat[k * 2 - 2], net.lonlat[k * 2 - 1]] : [x, y];
      const steps = Math.max(1, Math.ceil(span(last[0], last[1], x, y) / 120));
      for (let s = 1; s <= steps; s++) {
        visit(last[0] + ((x - last[0]) * s) / steps, last[1] + ((y - last[1]) * s) / steps);
      }
    }
  }

  // Kısa yollar önce: uzun ekspres, arada zaten çizilmiş yolları izliyorsa yeniden çizilmez.
  const cell = 230;
  const key = (x: number, y: number) => Math.round((x * 84_000) / cell) * 1e6 + Math.round((y * 111_000) / cell);
  const taken = new Set<number>();
  const starts: number[] = [];
  const value: number[] = [];
  for (const { points } of [...lanes.values()].sort((a, b) => a.meters - b.meters)) {
    const fresh = points.filter(([x, y]) => !taken.has(key(x, y))).length;
    if (points.length < 2 || fresh < points.length * 0.3) continue;
    starts.push(value.length / 3);
    for (const [x, y] of points) {
      value.push(x, y, 0);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) taken.add(key(x + (dx * cell) / 84_000, y + (dy * cell) / 111_000));
      }
    }
  }
  return {
    length: starts.length,
    startIndices: Uint32Array.from([...starts, value.length / 3]),
    attributes: { getPath: { value: Float64Array.from(value), size: 3 } },
  };
}
