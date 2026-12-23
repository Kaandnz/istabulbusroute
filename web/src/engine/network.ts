/** network.bin: bütün çizgiler ve sefer kalkışları. */
import type { Service } from "../types.ts";

export interface TripTable {
  /** Kalkışa göre sıralı. */
  start: Uint32Array;
  duration: Uint32Array;
  pattern: Uint32Array;
  /** Aktif sefer ararken ne kadar geriye bakılacağı. */
  longest: number;
}

export interface Network {
  /** Hat kimlikleri. */
  codes: string[];
  codeIndex: Map<string, number>;
  /** Güzergâh -> `codes` sırası. */
  lineOf: Uint32Array;
  /** Güzergâh -> ilk nokta; son eleman toplam nokta sayısı. */
  offsets: Uint32Array;
  /** boylam, enlem, boylam, enlem... */
  lonlat: Float32Array;
  /** Noktanın seferdeki süre oranı, 0..65535. */
  vt: Uint32Array;
  trips: Record<Service, TripTable>;
  /** Güzergâh -> tabelada yazan yer. */
  signs: string[];
  /** 1 ise bu noktaya gelen çizgi kuş uçuşudur, gerçek yol değildir. */
  gap: Uint8Array;
}

export function parseNetwork(buffer: ArrayBuffer): Network {
  const headerLength = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as {
    codes: string[];
    patterns: number;
    vertices: number;
    trips: Record<string, number>;
    bands?: Record<string, number>;
    signs: string[];
    gaps: [number, number][];
  };
  let at = 4 + headerLength;
  const u32 = (n: number) => {
    const view = new Uint32Array(buffer, at, n);
    at += n * 4;
    return view;
  };
  const offsets = u32(header.patterns + 1);
  const lineOf = u32(header.patterns);
  const lonlat = new Float32Array(buffer, at, header.vertices * 2);
  at += header.vertices * 8;
  const vt = u32(header.vertices);
  const trips = {} as Record<Service, TripTable>;
  for (const key of Object.keys(header.trips).sort((a, b) => Number(a) - Number(b))) {
    const n = header.trips[key];
    const exact = { start: u32(n), duration: u32(n), pattern: u32(n) };
    const table = mergeBands(exact, u32((header.bands?.[key] ?? 0) * 5));
    trips[Number(key) as Service] = table;
  }
  const codeIndex = new Map(header.codes.map((code, i) => [code, i]));
  const gap = new Uint8Array(header.vertices);
  for (const [a, b] of header.gaps) gap.fill(1, a, b + 1);
  return { codes: header.codes, codeIndex, lineOf, offsets, lonlat, vt, trips, signs: header.signs, gap };
}

/**
 * "10 dakikada bir" kalkan hatları tek tek sefere açar ve saatli seferlerle birleştirir.
 * Yüz binden fazla sefer kalkış saniyesine göre sayarak dizilir; karşılaştırmalı sıralamadan hızlı.
 */
function mergeBands(exact: Omit<TripTable, "longest">, bands: Uint32Array): TripTable {
  let total = exact.start.length;
  let latest = 0;
  for (const start of exact.start) if (start > latest) latest = start;
  for (let b = 0; b < bands.length; b += 5) {
    const [first, last, every] = [bands[b], bands[b + 1], bands[b + 2]];
    if (last <= first) continue;
    total += Math.ceil((last - first) / every);
    if (last > latest) latest = last;
  }
  // slot[s]: s saniyesinde kalkan ilk seferin tablodaki yeri.
  const slot = new Uint32Array(latest + 2);
  const eachBand = (visit: (start: number, band: number) => void) => {
    for (let b = 0; b < bands.length; b += 5) {
      for (let at = bands[b]; at < bands[b + 1]; at += bands[b + 2]) visit(at, b);
    }
  };
  for (const start of exact.start) slot[start + 1]++;
  eachBand((start) => slot[start + 1]++);
  for (let i = 1; i < slot.length; i++) slot[i] += slot[i - 1];

  const table: TripTable = {
    start: new Uint32Array(total),
    duration: new Uint32Array(total),
    pattern: new Uint32Array(total),
    longest: 0,
  };
  const put = (start: number, duration: number, pattern: number) => {
    const i = slot[start]++;
    table.start[i] = start;
    table.duration[i] = duration;
    table.pattern[i] = pattern;
    if (duration > table.longest) table.longest = duration;
  };
  for (let i = 0; i < exact.start.length; i++) put(exact.start[i], exact.duration[i], exact.pattern[i]);
  eachBand((start, b) => put(start, bands[b + 3], bands[b + 4]));
  return table;
}
