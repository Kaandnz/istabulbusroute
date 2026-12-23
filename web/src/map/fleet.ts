/** Her karede o an yoldaki araçların konum, renk ve izini hesaplar. Diziler yeniden kullanılır. */

import { GROUPS } from "../lines";
import type { Group, Service } from "../types";
import { headingAt, locate, spot, upperBound, type Network } from "./network";

const DAY = 86400;
/** İz bu kadar parçadan oluşur; geriye doğru solar. */
const TRAIL_PARTS = 4;

/** Aynı biçimde çizilen araçlar: otobüs ve metrobüs, minibüs ve dolmuş, raylı, vapur. */
export type SquadName = "road" | "mini" | "rail" | "sea";
export const SQUADS: SquadName[] = ["mini", "road", "sea", "rail"]; // alttan üste
export const SQUAD_OF: Record<Group, SquadName> = {
  bus: "road",
  metrobus: "road",
  rail: "rail",
  ferry: "sea",
  minibus: "mini",
};

export class Squad {
  count = 0;
  positions = new Float64Array(0);
  colors = new Uint8Array(0);
  angles = new Float32Array(0);
  /** Araç sırası -> güzergâh. */
  patterns = new Uint32Array(0);
  /** Araç sırası -> o günün sefer tablosundaki yeri. */
  trips = new Uint32Array(0);
  /** Araç sırası -> üstünde olduğu çizgi parçasının ilk noktası. */
  segments = new Uint32Array(0);

  reserve(n: number) {
    if (n <= this.patterns.length) return;
    this.positions = new Float64Array(n * 3);
    this.colors = new Uint8Array(n * 4).fill(255);
    this.angles = new Float32Array(n);
    this.patterns = new Uint32Array(n);
    this.trips = new Uint32Array(n);
    this.segments = new Uint32Array(n);
  }
}

export interface FleetFrame {
  t: number;
  service: Service;
  /** Güzergâh başına 1/0; null ise bütün hatlar. */
  mask: Uint8Array | null;
  /** Bu karede çizilmeyecek takımlar. */
  hidden: ReadonlySet<SquadName>;
  /** İzin kapsadığı süre, sn; 0 ise iz yok. */
  trail: number;
  trailAlpha: number;
  /** Karayolu araçlarının yönü de gerekli mi; raylı ve vapurda her zaman hesaplanır. */
  angles: boolean;
  /** Hat başına üç bayt: gövde ve iz rengi. */
  body: Uint8Array;
  wake: Uint8Array;
  /** Yalnızca bu dikdörtgendekiler: [batı, güney, doğu, kuzey]. */
  view: [number, number, number, number];
}

export class Fleet {
  readonly squads: Record<SquadName, Squad> = {
    road: new Squad(),
    mini: new Squad(),
    rail: new Squad(),
    sea: new Squad(),
  };
  trailCount = 0;
  trailFrom = new Float64Array(0);
  trailTo = new Float64Array(0);
  trailColors = new Uint8Array(0);
  /** Güzergâh -> takım sırası (SQUADS içinde). */
  private squadOf: Uint8Array;

  constructor(
    private net: Network,
    /** Hat -> GROUPS içindeki sıra. */
    groupOfLine: Uint8Array,
  ) {
    const byGroup = GROUPS.map((g) => SQUADS.indexOf(SQUAD_OF[g]));
    this.squadOf = Uint8Array.from(net.lineOf, (line) => byGroup[groupOfLine[line]]);
  }

  get count(): number {
    return SQUADS.reduce((sum, name) => sum + this.squads[name].count, 0);
  }

  private reserveTrails(n: number) {
    if (n * 4 <= this.trailColors.length) return;
    this.trailFrom = new Float64Array(n * 3);
    this.trailTo = new Float64Array(n * 3);
    this.trailColors = new Uint8Array(n * 4);
  }

  update(frame: FleetFrame) {
    const { net, squadOf } = this;
    const { t, mask, trail, body, wake, view } = frame;
    const squads = SQUADS.map((name) => this.squads[name]);
    const shown = SQUADS.map((name) => !frame.hidden.has(name));
    const turned = SQUADS.map((name) => frame.angles || name === "rail" || name === "sea");
    const miniIndex = SQUADS.indexOf("mini");
    for (const s of squads) s.count = 0;
    this.trailCount = 0;
    const table = net.trips[frame.service];
    if (!table) return;

    let window = 0;
    const ends: number[] = [];
    for (let time = t; time <= t + DAY; time += DAY) {
      const end = upperBound(table.start, time);
      const begin = upperBound(table.start, time - table.longest);
      ends.push(time, begin, end);
      window += end - begin;
    }
    for (const s of squads) s.reserve(window);
    if (trail > 0) this.reserveTrails(window * TRAIL_PARTS);

    let m = 0;
    for (let w = 0; w < ends.length; w += 3) {
      const time = ends[w];
      for (let i = ends[w + 1]; i < ends[w + 2]; i++) {
        const duration = table.duration[i];
        const elapsed = time - table.start[i];
        if (elapsed >= duration) continue;
        const pattern = table.pattern[i];
        const kind = squadOf[pattern];
        if (!shown[kind] || (mask && !mask[pattern])) continue;
        locate(net, pattern, elapsed / duration);
        if (spot.lon < view[0] || spot.lon > view[2] || spot.lat < view[1] || spot.lat > view[3]) continue;
        const squad = squads[kind];
        const n = squad.count++;
        const color = net.lineOf[pattern] * 3;
        squad.patterns[n] = pattern;
        squad.trips[n] = i;
        squad.segments[n] = spot.segment;
        squad.positions[n * 3] = spot.lon;
        squad.positions[n * 3 + 1] = spot.lat;
        squad.colors[n * 4] = body[color];
        squad.colors[n * 4 + 1] = body[color + 1];
        squad.colors[n * 4 + 2] = body[color + 2];
        if (turned[kind]) squad.angles[n] = headingAt(net, pattern, spot.segment);

        // Minibüsler çok ve yavaş; iz bırakırlarsa ağın altını doldururlar.
        if (trail > 0 && kind !== miniIndex) {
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
            this.trailColors[m * 4] = wake[color];
            this.trailColors[m * 4 + 1] = wake[color + 1];
            this.trailColors[m * 4 + 2] = wake[color + 2];
            this.trailColors[m * 4 + 3] = frame.trailAlpha * (1 - (p - 0.5) / TRAIL_PARTS) ** 1.6;
            m++;
          }
        }
      }
    }
    this.trailCount = m;
  }
}
