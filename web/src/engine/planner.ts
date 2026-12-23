/**
 * A'dan B'ye toplu taşıma yolculukları (en çok iki aktarma) ve bir noktadan erişilebilen yerler.
 *
 * Aktarmalı arama iki adımdır. Önce saatlere bakmadan, A'dan binilip B'de inilebilen güzergâh
 * zincirleri ve en iyi aktarma noktaları bulunur; belirgin biçimde uzun olanlar elenir. Sonra günün
 * bütün seferleri bu zincirlere yerleştirilir ve başka bir yolculuğun hem daha geç çıkıp hem daha
 * erken vardığı yolculuklar atılır.
 */
import type { Group, LatLon, Service } from "../types.ts";
import { DELIGHT, Scenery } from "./scenic.ts";
import { type City, lowerBound, meters, type Route, WALK_DETOUR, WALK_SPEED, walkSeconds } from "./city.ts";

/** Bundan az hat bulunursa daha uzağa bakılır. */
const ENOUGH_LINES = 3;
/** Saatler yaklaşık; aktarmada en az bu kadar pay, saniye. */
export const TRANSFER_BUFFER = 120;
const MAX_TRANSFER_WAIT = 45 * 60;
const SLACK = 30 * 60;
const MARGIN = 5 * 60;
const MAX_PAIRS = 1200;
const MAX_TRIPLES = 900;
/** İki aktarmalı aramada her durakta akılda tutulan ayrı hat sayısı. */
const BRANCHES = 4;
/** "Nereye ulaşırım"da ilk durağa en çok bu kadar yürünür, metre. */
const REACH_WALK = 1200;
const REACH_BUFFER = 60;
const REACH_BOARDINGS = 3;
const AROUND_RADII = [500, 800, 1200, 2500];
const AROUND_ENOUGH = 6;

export type Prefer = "fast" | "walk" | "few" | "scenic";
/** Yolcunun tercihi. Süreler saniye, uzaklıklar metre. */
interface Prefs {
  /** Yürümek, araçta oturmaktan bu kadar zahmetli sayılır. */
  walkWeight: number;
  /** İki yolculuk karşılaştırılırken yürümenin varışa eklenen cezası. */
  walkExtra: number;
  /** Her aktarma, en az bu kadar erken vardırıyorsa değer. */
  worth: number;
  /** A ve B çevresinde durak aranan uzaklıklar. */
  radii: number[];
  /** İki araç arasında en çok bu kadar yürünür. */
  transferRadius: number;
}
export const PREFS: Record<Prefer, Prefs> = {
  fast: { walkWeight: 1.6, walkExtra: 0, worth: 300, radii: [450, 800, 1200], transferRadius: 350 },
  walk: { walkWeight: 4, walkExtra: 2, worth: 300, radii: [300, 500, 800], transferRadius: 250 },
  few: { walkWeight: 1.6, walkExtra: 0, worth: 900, radii: [450, 800, 1200], transferRadius: 350 },
  scenic: { walkWeight: 1.3, walkExtra: 0, worth: 240, radii: [600, 900, 1200], transferRadius: 400 },
};

/** Güzergâh, biniş ve iniş durağının sırası. */
interface Leg {
  r: Route;
  i: number;
  j: number;
}
/** Bir durağa gelmenin veya oradan gitmenin yolu ve zahmeti. */
interface Way extends Leg {
  cost: number;
}
type Chain = Leg[];
type Ways = Map<number, Way[]>;

interface Query {
  service: Service;
  groups: ReadonlySet<Group>;
  prefs: Prefs;
  /** Kullanılamayan duraklar (asansörsüz istasyon). */
  blocked: ReadonlySet<number>;
  /** Karşılaştırmada kullanılan süre; manzaralı aramada gerçeğinden kısa. */
  time: (r: Route) => ArrayLike<number>;
}
const effort = (q: Query, distance: number) => q.prefs.walkWeight * walkSeconds(distance);
const NOTHING: ReadonlySet<number> = new Set();

export interface PlanRequest {
  from: LatLon;
  to: LatLon;
  service: Service;
  groups: ReadonlySet<Group>;
  prefer: Prefer;
  stepfree: boolean;
}

interface Trip {
  /** Evden çıkış ve varış. */
  leave: number;
  arrive: number;
  chain: number;
  times: number[];
}

export class Planner {
  private readonly city: City;
  private readonly scenery: Scenery;
  constructor(city: City) {
    this.city = city;
    this.scenery = new Scenery(city);
  }

  /** Ortalama bekleme. Zahmete katılmazsa seyrek ama kısa hat, sık geçeni listeden iter. */
  private wait(route: number, service: Service): number {
    return Math.min(20 * 60, (9 * 3600) / this.city.trips(route, service).start.length);
  }

  /** Bu duraklardan geçen güzergâhlar: güzergâh -> {durak sırası: yürüme uzaklığı}. */
  private calls(stops: Map<number, number>, q: Query, anyDay = false): Map<number, Map<number, number>> {
    const calls = new Map<number, Map<number, number>>();
    for (const [stop, distance] of stops) {
      if (q.blocked.has(stop)) continue;
      const at = this.city.at[stop];
      for (let k = 0; k < at.length; k += 2) {
        const id = at[k];
        let hits = calls.get(id);
        if (!hits) {
          if (!q.groups.has(this.city.routes[id].group)) continue;
          if (!anyDay && !this.city.trips(id, q.service).start.length) continue;
          calls.set(id, (hits = new Map()));
        }
        hits.set(at[k + 1], distance);
      }
    }
    return calls;
  }

  // --- Yolculuk ---

  plan(request: PlanRequest) {
    this.city.forget();
    const prefs = PREFS[request.prefer];
    const q: Query = { service: request.service, groups: request.groups, prefs, blocked: request.stepfree ? this.city.noLift : NOTHING, time: request.prefer === "scenic" ? (r) => this.scenery.time(r) : (r) => r.time };
    const far = PREFS.fast.radii;
    let result = this.search(request.from, request.to, q, prefs.radii);
    // Az yürüme istendi ama yakında hiçbir şey yok: hiç göstermemektense uzağa bak.
    if (!result.journeys.length && prefs.radii.at(-1)! < far.at(-1)!) result = this.search(request.from, request.to, q, far);
    return result;
  }

  private search(a: LatLon, b: LatLon, q: Query, radii: number[]) {
    const { city } = this;
    const widest = radii.at(-1)!;
    const [nearA, nearB] = [city.near(a.lat, a.lon, widest), city.near(b.lat, b.lon, widest)];
    let direct: Leg[] = [];
    for (const radius of radii) {
      direct = this.direct(a, b, radius, q);
      if (new Set(direct.map((leg) => leg.r.line)).size >= ENOUGH_LINES) break;
    }
    const chains: Chain[] = direct.map((leg) => [leg]);
    // Yürüyerek varılacak kadar yakınsa aktarma aranmaz.
    if (walkSeconds(meters(a.lat, a.lon, b.lat, b.lon)) > 20 * 60) {
      // Aktarma, aktarmasızdan hızlı olmak zorunda: ondan uzun sürecekler hiç hesaplanmaz.
      let cap = Infinity;
      for (const { r, i, j } of direct)
        cap = Math.min(cap, effort(q, nearA.get(r.stops[i])! + nearB.get(r.stops[j])!) + q.time(r)[j] - q.time(r)[i] + this.wait(r.id, q.service));
      chains.push(...this.transfers(nearA, nearB, q, cap));
    }

    const trips: Trip[] = [];
    const boards = new Map<number, Board>();
    const walks = chains.map((chain) => this.walks(chain, nearA, nearB));
    chains.forEach((chain, n) => this.ride(chain, walks[n], n, q.service, boards, trips));
    const views = chains.map((chain) => chain.reduce((sum, { r, i, j }) => sum + this.scenery.seconds(r, i, j), 0));
    const kept = this.worthwhile(trips, chains, walks, q.prefs, q.prefs === PREFS.scenic ? views : null);

    const index = new Map<number, number>();
    for (const t of kept) if (!index.has(t.chain)) index.set(t.chain, index.size);
    const used = [...index.keys()];
    const shapes: Record<number, [number, number, number][]> = {};
    for (const n of used) for (const { r } of chains[n]) shapes[r.id] ??= city.shape(r.id);
    return {
      options: used.map((n) => ({ ...this.describe(chains[n], walks[n]), scenic: Math.round(views[n]) })),
      journeys: kept.map((t) => ({ option: index.get(t.chain)!, times: t.times })),
      shapes,
      // Bugün yok ama başka gün var mı: kullanıcıya gün değiştirmesini söylemek için.
      otherDays: !direct.length && this.direct(a, b, widest, q, true).length > 0,
    };
  }

  private direct(a: LatLon, b: LatLon, radius: number, q: Query, anyDay = false): Leg[] {
    const fromA = this.calls(this.city.near(a.lat, a.lon, radius), q, anyDay);
    const fromB = this.calls(this.city.near(b.lat, b.lon, radius), q, anyDay);
    const straight = meters(a.lat, a.lon, b.lat, b.lon);
    const found: Leg[] = [];
    for (const [id, boardings] of fromA) {
      const alightings = fromB.get(id);
      if (!alightings) continue;
      const r = this.city.routes[id];
      const time = q.time(r);
      let [best, walk, i, j] = [Infinity, 0, -1, -1];
      for (const [s, walkA] of boardings)
        for (const [e, walkB] of alightings) {
          if (e <= s) continue;
          const cost = time[e] - time[s] + effort(q, walkA + walkB);
          if (cost < best) [best, walk, i, j] = [cost, walkA + walkB, s, e];
        }
      // Yürüyüşü yolculuktan uzun olan veya ters yöne dolanan seçenek işe yaramaz.
      if (i >= 0 && walk < straight && r.dist[j] - r.dist[i] <= 2.5 * straight + 3000) found.push({ r, i, j });
    }
    return found;
  }

  /** durak -> A'dan tek araçla bu durağa gelmenin yolları, az zahmetliden çoğa. */
  private reaching(near: Map<number, number>, q: Query): Ways {
    const ways: Ways = new Map();
    for (const [id, hits] of this.calls(near, q)) {
      const r = this.city.routes[id];
      const time = q.time(r);
      const pause = this.wait(id, q.service);
      let [best, board] = [Infinity, -1];
      for (let seq = 0; seq < r.stops.length; seq++) {
        if (board >= 0 && !q.blocked.has(r.stops[seq])) push(ways, r.stops[seq], { cost: best + time[seq], r, i: board, j: seq });
        const walk = hits.get(seq);
        if (walk === undefined) continue;
        const value = effort(q, walk) + pause - time[seq];
        if (value < best) [best, board] = [value, seq];
      }
    }
    return sorted(ways);
  }

  /** durak -> buradan tek araçla B'ye varmanın yolları, az zahmetliden çoğa. */
  private leaving(near: Map<number, number>, q: Query): Ways {
    const ways: Ways = new Map();
    for (const [id, hits] of this.calls(near, q)) {
      const r = this.city.routes[id];
      const time = q.time(r);
      const pause = this.wait(id, q.service);
      let [best, alight] = [Infinity, -1];
      for (let seq = r.stops.length - 1; seq >= 0; seq--) {
        if (alight >= 0 && !q.blocked.has(r.stops[seq])) push(ways, r.stops[seq], { cost: best - time[seq], r, i: seq, j: alight });
        const walk = hits.get(seq);
        if (walk === undefined) continue;
        const value = effort(q, walk) + pause + time[seq];
        if (value < best) [best, alight] = [value, seq];
      }
    }
    return sorted(ways);
  }

  private transfers(nearA: Map<number, number>, nearB: Map<number, number>, q: Query, cap: number): Chain[] {
    const [reach, leave] = [this.reaching(nearA, q), this.leaving(nearB, q)];
    const { pairs, best } = this.pairs(reach, leave, q, cap);
    const triples = this.triples(reach, leave, q, best, cap);
    const cheapest = (list: Costed[], most: number) => list.sort((x, y) => x.cost - y.cost).slice(0, most);
    return [...cheapest(pairs, MAX_PAIRS), ...cheapest(triples, MAX_TRIPLES)].map((c) => c.chain);
  }

  private pairs(reach: Ways, leave: Ways, q: Query, cap: number): { pairs: Costed[]; best: number } {
    const links: { cost: number; x: number; y: number; base: number }[] = [];
    let best = Infinity;
    for (const [x, ways] of reach)
      for (const [y, walk] of this.city.beside(x, q.prefs.transferRadius)) {
        const onward = leave.get(y);
        if (!onward) continue;
        const base = effort(q, walk);
        const cost = ways[0].cost + base + onward[0].cost;
        links.push({ cost, x, y, base });
        if (cost < best) best = cost;
      }
    if (!links.length) return { pairs: [], best };
    // Pay geniş tutulur: en kısa yolun aracı seyrekse, biraz uzunu daha erken vardırabilir.
    const limit = Math.min(best + Math.max(SLACK, 0.6 * best), cap + MARGIN);
    const found = new Map<number, Costed>();
    for (const { cost, x, y, base } of links) {
      if (cost > limit) continue;
      const onward = leave.get(y)!;
      for (const a of reach.get(x)!) {
        if (a.cost + base + onward[0].cost > limit) break;
        for (const b of onward) {
          const total = a.cost + base + b.cost;
          if (total > limit) break;
          if (a.r.line === b.r.line) continue;
          const key = a.r.id * 65536 + b.r.id;
          const known = found.get(key);
          if (!known || total < known.cost) found.set(key, { cost: total, chain: [a, b] });
        }
      }
    }
    return { pairs: [...found.values()], best };
  }

  /** Aktarma yürüyüşüyle komşu duraklara yay; durak başına en iyi birkaç ayrı hat kalır. */
  private spread(ways: Ways, q: Query, cap: number): Ways {
    const out = new Map<number, Map<string, Way>>();
    for (const [x, options] of ways) {
      if (options[0].cost > cap) continue;
      const lines = new Map<string, Way>();
      for (const o of options) {
        if (lines.has(o.r.line)) continue;
        lines.set(o.r.line, o);
        if (lines.size === BRANCHES) break;
      }
      for (const [y, walk] of this.city.beside(x, q.prefs.transferRadius)) {
        if (q.blocked.has(y)) continue;
        const base = effort(q, walk) + TRANSFER_BUFFER;
        let here = out.get(y);
        if (!here) out.set(y, (here = new Map()));
        for (const [line, o] of lines) {
          const known = here.get(line);
          if (!known || o.cost + base < known.cost) here.set(line, { cost: o.cost + base, r: o.r, i: o.i, j: o.j });
        }
      }
    }
    const best: Ways = new Map();
    for (const [y, here] of out) best.set(y, [...here.values()].sort((a, b) => a.cost - b.cost).slice(0, BRANCHES));
    return best;
  }

  /** A'dan bir araçla gelinen ve B'ye bir araçla gidilen yerleri bağlayan üçüncü araçlar. */
  private triples(reach: Ways, leave: Ways, q: Query, bestPair: number, cap: number): Costed[] {
    const { city } = this;
    const [come, go] = [this.spread(reach, q, cap), this.spread(leave, q, cap)];
    if (!come.size || !go.size) return [];
    const passing = (ways: Ways) => {
      const seen = new Uint8Array(city.routes.length);
      for (const stop of ways.keys()) for (let k = 0; k < city.at[stop].length; k += 2) seen[city.at[stop][k]] = 1;
      return seen;
    };
    const [arrives, departs] = [passing(come), passing(go)];
    const found: Way[] = [];
    let best = bestPair;
    for (const r of city.routes) {
      if (!arrives[r.id] || !departs[r.id] || !q.groups.has(r.group) || !city.trips(r.id, q.service).start.length) continue;
      const time = q.time(r);
      const pause = this.wait(r.id, q.service);
      let [value, board, total, i, j] = [Infinity, -1, Infinity, 0, 0];
      for (let seq = 0; seq < r.stops.length; seq++) {
        const [stop, t] = [r.stops[seq], time[seq]];
        const onward = board >= 0 ? go.get(stop) : undefined;
        if (onward) {
          const cost = value + t + onward[0].cost;
          if (cost < total) [total, i, j] = [cost, board, seq];
        }
        const before = come.get(stop);
        if (before) {
          const v = before[0].cost + pause - t;
          if (v < value) [value, board] = [v, seq];
        }
      }
      if (total < Infinity) {
        found.push({ cost: total, r, i, j });
        best = Math.min(best, total);
      }
    }
    const limit = Math.min(best + Math.max(SLACK, 0.5 * best), cap);
    const chains: Costed[] = [];
    for (const { r, i, j } of found) {
      const ride = q.time(r)[j] - q.time(r)[i] + this.wait(r.id, q.service);
      for (const a of come.get(r.stops[i])!)
        for (const c of go.get(r.stops[j])!) {
          const cost = a.cost + ride + c.cost;
          if (cost <= limit && a.r.line !== r.line && c.r.line !== r.line && a.r.line !== c.r.line) chains.push({ cost, chain: [a, { r, i, j }, c] });
        }
    }
    return chains;
  }

  /** İlk durağa, aktarmalarda ve son duraktan sonra yürünen süreler, saniye. */
  private walks(chain: Chain, nearA: Map<number, number>, nearB: Map<number, number>): number[] {
    const [first, last] = [chain[0], chain[chain.length - 1]];
    const walks = [walkSeconds(nearA.get(first.r.stops[first.i])!)];
    for (let k = 1; k < chain.length; k++) {
      const [a, b] = [chain[k - 1], chain[k]];
      walks.push(walkSeconds(this.city.between(a.r.stops[a.j], b.r.stops[b.i])));
    }
    walks.push(walkSeconds(nearB.get(last.r.stops[last.j])!));
    return walks;
  }

  /** Güzergâhın bir duraktan geçişleri, geçiş saatine göre sıralı. */
  private board(r: Route, i: number, service: Service, boards: Map<number, Board>): Board {
    const key = r.id * 1024 + i;
    let board = boards.get(key);
    if (board) return board;
    const { start, duration } = this.city.trips(r.id, service);
    const pass = Float64Array.from(start, (s, k) => s + duration[k] * r.frac[i]);
    const order = Uint32Array.from(pass.keys());
    order.sort((x, y) => pass[x] - pass[y] || start[x] - start[y] || duration[x] - duration[y]);
    board = { when: Float64Array.from(order, (k) => pass[k]), start: Uint32Array.from(order, (k) => start[k]), duration: Uint32Array.from(order, (k) => duration[k]) };
    boards.set(key, board);
    return board;
  }

  /** Zincire günün seferlerini yerleştirir: inince yetişilen ilk araca binilir. */
  private ride(chain: Chain, walks: number[], n: number, service: Service, boards: Map<number, Board>, out: Trip[]) {
    const rest = chain.slice(1).map(({ r, i, j }, k) => ({ ...this.board(r, i, service, boards), frac: r.frac[j], change: walks[k + 1] + TRANSFER_BUFFER }));
    const { r, i, j } = chain[0];
    const [fi, fj] = [r.frac[i], r.frac[j]];
    const { start, duration } = this.city.trips(r.id, service);
    // Aynı zincirde daha geç çıkıp daha erken varan sefer varsa öncekiler hiç aday olmaz; sondan başa
    // gidilince çoğu burada düşer. Aktarmasızların hepsi gösterildiği için onlara dokunulmaz.
    let [soonest, latest] = [Infinity, Infinity];
    const caught = new Int32Array(rest.length);
    next: for (let t = start.length - 1; t >= 0; t--) {
      let off = start[t] + duration[t] * fj;
      const first = Math.trunc(off);
      for (let l = 0; l < rest.length; l++) {
        const leg = rest[l];
        const k = lowerBound(leg.when, off + leg.change);
        if (k === leg.when.length || leg.when[k] - off > MAX_TRANSFER_WAIT) continue next;
        off = leg.start[k] + leg.duration[k] * leg.frac;
        caught[l] = k;
      }
      const on = Math.trunc(start[t] + duration[t] * fi);
      if (rest.length) {
        if (off >= soonest && on <= latest) continue;
        if (off < soonest) soonest = off;
        if (on < latest) latest = on;
      }
      const times = [on, first];
      rest.forEach((leg, l) => times.push(Math.trunc(leg.when[caught[l]]), Math.trunc(leg.start[caught[l]] + leg.duration[caught[l]] * leg.frac)));
      out.push({ leave: on - walks[0], arrive: off + walks[walks.length - 1], chain: n, times });
    }
  }

  /** Aktarmasızların hepsi kalır; her aktarma ancak yeterince zaman kazandırıyorsa kalır. */
  private worthwhile(trips: Trip[], chains: Chain[], walks: number[][], prefs: Prefs, views: number[] | null): Trip[] {
    const walked = walks.map((w) => w.reduce((a, b) => a + b, 0));
    // Geç çıkandan erkene doğru: sonradan çıkıp daha erken varan varsa bekleyen kazanır.
    const leaves = Float64Array.from(trips, (t) => t.leave);
    const arrives = Float64Array.from(trips, (t) => t.arrive + prefs.walkExtra * walked[t.chain] - (views ? views[t.chain] * DELIGHT : 0));
    const order = Uint32Array.from(trips.keys());
    order.sort((x, y) => leaves[y] - leaves[x] || arrives[x] - arrives[y] || trips[x].times.length - trips[y].times.length || x - y);
    // Araç sayısına göre en erken varış.
    const best = [Infinity, Infinity, Infinity, Infinity];
    const kept: Trip[] = [];
    for (const n of order) {
      const [t, arrive] = [trips[n], arrives[n]];
      const legs = chains[t.chain].length;
      if (legs > 1) {
        const fewer = Math.min(...best.slice(0, legs));
        if (arrive + prefs.worth > fewer || arrive >= best[legs]) continue;
      }
      best[legs] = Math.min(best[legs], arrive);
      kept.push(t);
    }
    return kept.sort((x, y) => x.times[0] - y.times[0] || x.arrive - y.arrive);
  }

  private describe(chain: Chain, walks: number[]) {
    const { city } = this;
    const place = (s: number) => ({ id: city.ids[s], name: city.names[s], lat: city.lat[s], lon: city.lon[s] });
    return {
      legs: chain.map(({ r, i, j }) => ({
        pattern: r.id,
        line: r.line,
        direction: r.direction,
        headsign: i < r.turn ? r.headsign : city.names[r.stops[r.stops.length - 1]],
        note: r.note,
        board: place(r.stops[i]),
        alight: place(r.stops[j]),
        frac: [r.frac[i], r.frac[j]] as [number, number],
        distance: r.dist[j] - r.dist[i],
        stopCount: j - i,
        // Saatleri kesin değil, sıklıktan türetildi.
        loose: city.banded.has(r.id),
      })),
      walks: walks.map((s) => ({ distance: Math.round(s * WALK_SPEED), seconds: Math.round(s) })),
    };
  }

  // --- Nereye ulaşırım ---

  /** `when` saatinde yola çıkınca `horizon` içinde varılan duraklar (kimlik) ve geçen saniye. */
  reach(at: LatLon, when: number, service: Service, groups: ReadonlySet<Group>, stepfree = false, horizon = 3600): [stop: number, seconds: number][] {
    const { city } = this;
    const blocked = stepfree ? city.noLift : NOTHING;
    // Gece yarısından sonraki seferler tarifede önceki günün 24:00 sonrasıdır.
    const now = when < 3 * 3600 ? when + 86400 : when;
    const deadline = now + horizon;
    const best = new Float64Array(city.ids.length).fill(Infinity);
    let fresh = new Set<number>();
    for (const [s, d] of city.near(at.lat, at.lon, REACH_WALK)) {
      if (blocked.has(s)) continue;
      best[s] = now + walkSeconds(d);
      fresh.add(s);
    }
    for (let boarding = 0; boarding < REACH_BOARDINGS && fresh.size; boarding++) {
      const pause = boarding ? REACH_BUFFER : 0;
      const earlier = best.slice();
      const queue = new Map<number, number>();
      for (const s of fresh)
        for (let k = 0; k < city.at[s].length; k += 2) {
          const [id, seq] = [city.at[s][k], city.at[s][k + 1]];
          if (seq < (queue.get(id) ?? Infinity)) queue.set(id, seq);
        }
      const changed = new Map<number, number>();
      for (const [id, first] of queue) {
        const r = city.routes[id];
        if (!groups.has(r.group)) continue;
        const { start, duration, longest } = city.trips(id, service);
        if (!start.length) continue;
        let on = -1; // binilen sefer
        for (let seq = first; seq < r.stops.length; seq++) {
          const [s, f] = [r.stops[seq], r.frac[seq]];
          let here = on >= 0 ? start[on] + duration[on] * f : Infinity;
          if (here > deadline) [on, here] = [-1, Infinity];
          if (blocked.has(s)) continue;
          if (here < best[s]) {
            best[s] = here;
            changed.set(s, here);
          }
          if (!fresh.has(s)) continue;
          const ready = earlier[s] + pause;
          if (ready >= here) continue;
          let k = lowerBound(start, ready - longest * f);
          while (k < start.length && start[k] + duration[k] * f < ready) k++;
          if (k < start.length && start[k] + duration[k] * f < Math.min(here, deadline)) on = k;
        }
      }
      fresh = new Set(changed.keys());
      for (const [s, t] of changed)
        for (const [y, walk] of city.beside(s, PREFS.fast.transferRadius)) {
          const then = t + walkSeconds(walk);
          if (then < best[y] && then <= deadline && !blocked.has(y)) {
            best[y] = then;
            fresh.add(y);
          }
        }
    }
    const out: [number, number][] = [];
    best.forEach((t, s) => t <= deadline && out.push([city.ids[s], Math.round(t - now)]));
    return out;
  }

  /** Bir yerin yürüme mesafesindeki duraklar ve oradan geçen hatlar. */
  around(at: LatLon, service: Service) {
    const { city } = this;
    let near = new Map<number, number>();
    for (const radius of AROUND_RADII) {
      near = city.near(at.lat, at.lon, radius);
      if (near.size >= AROUND_ENOUGH) break;
    }
    const passing = new Set<number>();
    for (const s of near.keys()) for (let k = 0; k < city.at[s].length; k += 2) passing.add(city.at[s][k]);
    const lines = new Map<string, number>();
    for (const id of passing) {
      const n = city.trips(id, service).start.length;
      if (n) lines.set(city.routes[id].line, (lines.get(city.routes[id].line) ?? 0) + n);
    }
    return {
      lines: [...lines].sort((a, b) => b[1] - a[1]),
      stops: [...near].sort((a, b) => a[1] - b[1]).map(([s, d]) => ({ id: city.ids[s], walk: Math.round(d * WALK_DETOUR) })),
    };
  }
}

interface Costed {
  cost: number;
  chain: Chain;
}
interface Board {
  when: Float64Array;
  start: Uint32Array;
  duration: Uint32Array;
}
function push(ways: Ways, stop: number, way: Way) {
  const list = ways.get(stop);
  if (list) list.push(way);
  else ways.set(stop, [way]);
}
function sorted(ways: Ways): Ways {
  for (const list of ways.values()) list.sort((a, b) => a.cost - b.cost);
  return ways;
}
