/** Her karede o an yoldaki otobüslerin konum, renk ve izini hesaplar. Diziler yeniden kullanılır. */

import type { Service } from "../types";
import { headingAt, locate, spot, upperBound, type Network } from "./network";
import type { Rgb } from "./style";

const DAY = 86400;
/** İz bu kadar parçadan oluşur; geriye doğru solar. */
const TRAIL_PARTS = 4;

export interface FleetStyle {
  bus: Rgb;
  metro: Rgb;
  trailBus: Rgb;
  trailMetro: Rgb;
  /** Başlangıçtaki iz opaklığı 0..255. */
  trailAlpha: number;
}

export class Fleet {
  count = 0;
  trailCount = 0;
  positions = new Float64Array(0);
  colors = new Uint8Array(0);
  angles = new Float32Array(0);
  /** Otobüs sırası -> güzergâh. */
  patterns = new Uint32Array(0);
  trailFrom = new Float64Array(0);
  trailTo = new Float64Array(0);
  trailColors = new Uint8Array(0);

  constructor(
    private net: Network,
    private metroLine: Uint8Array,
  ) {}

  private reserve(n: number) {
    if (n <= this.patterns.length) return;
    this.positions = new Float64Array(n * 3);
    this.colors = new Uint8Array(n * 4);
    this.angles = new Float32Array(n);
    this.patterns = new Uint32Array(n);
    this.trailFrom = new Float64Array(n * TRAIL_PARTS * 3);
    this.trailTo = new Float64Array(n * TRAIL_PARTS * 3);
    this.trailColors = new Uint8Array(n * TRAIL_PARTS * 4);
  }

  /**
   * @param mask güzergâh başına 1/0; null ise bütün hatlar
   * @param trail izin kapsadığı süre, sn; 0 ise iz yok
   */
  update(
    t: number,
    service: Service,
    mask: Uint8Array | null,
    trail: number,
    angles: boolean,
    style: FleetStyle,
    /** Yalnızca bu dikdörtgendekiler: [batı, güney, doğu, kuzey]. */
    view: [number, number, number, number],
  ) {
    const { net } = this;
    const table = net.trips[service];
    this.count = 0;
    this.trailCount = 0;
    if (!table) return;

    let window = 0;
    const ends: number[] = [];
    for (let time = t; time <= t + DAY; time += DAY) {
      const end = upperBound(table.start, time);
      const begin = upperBound(table.start, time - table.longest);
      ends.push(time, begin, end);
      window += end - begin;
    }
    this.reserve(window);

    let n = 0;
    let m = 0;
    for (let w = 0; w < ends.length; w += 3) {
      const time = ends[w];
      for (let i = ends[w + 1]; i < ends[w + 2]; i++) {
        const duration = table.duration[i];
        const elapsed = time - table.start[i];
        if (elapsed >= duration) continue;
        const pattern = table.pattern[i];
        if (mask && !mask[pattern]) continue;
        locate(net, pattern, elapsed / duration);
        if (spot.lon < view[0] || spot.lon > view[2] || spot.lat < view[1] || spot.lat > view[3]) continue;
        const metro = this.metroLine[net.lineOf[pattern]];
        const color = metro ? style.metro : style.bus;
        const wake = metro ? style.trailMetro : style.trailBus;
        this.patterns[n] = pattern;
        this.positions[n * 3] = spot.lon;
        this.positions[n * 3 + 1] = spot.lat;
        this.colors[n * 4] = color[0];
        this.colors[n * 4 + 1] = color[1];
        this.colors[n * 4 + 2] = color[2];
        this.colors[n * 4 + 3] = 255;
        if (angles) this.angles[n] = headingAt(net, pattern, spot.segment);
        n++;

        if (trail > 0) {
          let lon = spot.lon;
          let lat = spot.lat;
          for (let p = 1; p <= TRAIL_PARTS; p++) {
            const back = elapsed - (trail * p) / TRAIL_PARTS;
            if (back <= 0) break;
            locate(net, pattern, back / duration);
            this.trailFrom[m * 3] = lon;
            this.trailFrom[m * 3 + 1] = lat;
            this.trailTo[m * 3] = lon = spot.lon;
            this.trailTo[m * 3 + 1] = lat = spot.lat;
            this.trailColors[m * 4] = wake[0];
            this.trailColors[m * 4 + 1] = wake[1];
            this.trailColors[m * 4 + 2] = wake[2];
            this.trailColors[m * 4 + 3] = style.trailAlpha * (1 - (p - 0.5) / TRAIL_PARTS) ** 1.6;
            m++;
          }
        }
      }
    }
    this.count = n;
    this.trailCount = m;
  }
}
