import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lineDetail, stopDetail } from "../src/engine/detail.ts";
import { type PlanRequest, PREFS, TRANSFER_BUFFER } from "../src/engine/planner.ts";
import type { Group } from "../src/types.ts";
import { ALL, data, KADIKOY, skip, TAKSIM } from "./data.ts";

const LEVENT = { lat: 41.0862, lon: 29.0066 };
const BUSES = new Set<Group>(["bus", "metrobus"]);
type Point = PlanRequest["from"];
const plan = (from: Point, to: Point, more: Partial<PlanRequest> = {}) =>
  data.planner.plan({ from, to, service: 0, groups: ALL, prefer: "fast", stepfree: false, ...more });
type Plan = ReturnType<typeof plan>;

const legs = (p: Plan, j: Plan["journeys"][number]) => p.options[j.option].legs;
const walks = (p: Plan, j: Plan["journeys"][number]) => p.options[j.option].walks;
const direct = (p: Plan) => p.journeys.filter((j) => legs(p, j).length === 1);
const change = (p: Plan) => p.journeys.filter((j) => legs(p, j).length > 1);
const walked = (p: Plan) => p.journeys.reduce((sum, j) => sum + walks(p, j).reduce((a, w) => a + w.distance, 0), 0) / p.journeys.length;

describe("yol tarifi", { skip }, () => {
  const there = data && plan(TAKSIM, LEVENT, { groups: BUSES });
  const back = data && plan(LEVENT, TAKSIM, { groups: BUSES });
  const crossing = data && plan(KADIKOY, TAKSIM, { groups: BUSES });

  it("iki nokta arasındaki aktarmasız otobüsleri bulur", () => {
    assert.ok(direct(there).length > 100);
    for (const { times } of direct(there)) assert.ok(times[1] > times[0] && times[1] - times[0] < 3 * 3600);
  });

  it("yolculukları kalkış sırasıyla verir", () => {
    for (const p of [there, crossing]) p.journeys.reduce((a, b) => (assert.ok(a.times[0] <= b.times[0]), b));
  });

  it("aktarmasız otobüs yoksa aktarmalı bulur", () => {
    assert.equal(direct(crossing).length, 0);
    assert.ok(change(crossing).length);
  });

  it("her aktarmaya yetişilir", () => {
    for (const p of [there, back, crossing])
      for (const j of change(p)) {
        assert.deepEqual(j.times, [...j.times].sort((a, b) => a - b));
        for (let leg = 1; leg < j.times.length / 2; leg++) assert.ok(j.times[leg * 2] - j.times[leg * 2 - 1] >= walks(p, j)[leg].seconds + TRANSFER_BUFFER - 2);
      }
  });

  it("aktarma saatleri gerçek seferlerdir", () => {
    for (const j of change(crossing))
      legs(crossing, j).forEach(({ pattern, frac: [a, b] }, n) => {
        const { start, duration } = data.city.trips(pattern, 0);
        const [on, off] = [j.times[n * 2], j.times[n * 2 + 1]];
        assert.ok(start.some((s, k) => Math.abs(s + duration[k] * a - on) <= 1 && Math.abs(s + duration[k] * b - off) <= 1));
      });
  });

  it("aktarmayı yalnızca zaman kazandırıyorsa önerir", () => {
    const door = (j: Plan["journeys"][number]) => [j.times[0] - walks(there, j)[0].seconds, j.times.at(-1)! + walks(there, j).at(-1)!.seconds];
    const rides = direct(there).map(door);
    for (const [leave, arrive] of change(there).map(door))
      // Yürüme süreleri saniyeye yuvarlandığı için 2 saniyelik pay bırakılır.
      assert.ok(!rides.some(([l, a]) => l >= leave + 2 && a < arrive + PREFS.fast.worth - 2));
  });

  it("şehrin bir ucundan öbürüne iki aktarmayla gider", () => {
    const p = plan({ lat: 41.033, lon: 28.675 }, { lat: 40.962, lon: 29.266 });
    assert.equal(Math.max(...p.options.map((o) => o.legs.length)), 3);
  });

  it("tercihler sonucu değiştirir", () => {
    const fast = plan(KADIKOY, TAKSIM);
    assert.ok(walked(plan(KADIKOY, TAKSIM, { prefer: "walk" })) < walked(fast));
    assert.ok(change(plan(KADIKOY, TAKSIM, { prefer: "few" })).length < change(fast).length);
  });

  it("merdivensiz aramada asansörü doğrulanmamış istasyon kullanmaz", () => {
    const p = plan({ lat: 40.98, lon: 29.07 }, { lat: 41.025, lon: 29.099 }, { stepfree: true });
    const blocked = new Set([...data.city.noLift].map((s) => data.city.ids[s]));
    assert.ok(blocked.size > 0 && p.options.length > 0);
    for (const o of p.options) for (const leg of o.legs) assert.ok(!blocked.has(leg.board.id) && !blocked.has(leg.alight.id));
  });

  it("bağlantısı olmayan yerler için yolculuk uydurmaz", () => {
    assert.equal(plan({ lat: 41.137, lon: 29.856 }, { lat: 41.074, lon: 28.247 }).journeys.length, 0);
  });

  it("iki yöne de yalnızca ring seferler gider", () => {
    const patterns = (p: Plan) => new Set(direct(p).map((j) => legs(p, j)[0].pattern));
    const other = patterns(back);
    for (const id of patterns(there)) if (other.has(id)) assert.ok(data.city.routes[id].ring);
  });

  it("aynı soruya hep aynı cevabı verir", () => {
    assert.deepEqual(plan(KADIKOY, TAKSIM), plan(KADIKOY, TAKSIM));
  });
});

describe("araç türleri", { skip }, () => {
  const modes = data && new Map(data.index.lines.map((l) => [l[0], l[3]]));
  const used = (from: Point, to: Point, groups: Group[]) => {
    const p = plan(from, to, { groups: new Set(groups) });
    return p.journeys.map((j) => legs(p, j).map((l) => l.line));
  };

  it("aynı kodlu otobüs ve metro karışmaz", () => {
    assert.equal(modes.get("M5"), "bus");
    assert.equal(modes.get("metro:M5"), "metro");
  });

  it("bütün raylı hatlar vardır", () => {
    const rail = new Set(data.index.lines.filter((l) => ["metro", "tram", "funicular", "cable"].includes(l[3])).map((l) => l[1]));
    for (const code of "M1A M1B M2 M3 M4 M5 M6 M7 M8 M9 M11 M12 T1 T3 T4 T5 F1 F2 F3 F4 TF1 TF2".split(" ")) assert.ok(rail.has(code), code);
  });

  it("Marmaray ve metro Boğaz'ı birlikte geçer", () => {
    assert.ok(used({ lat: 40.88, lon: 29.231 }, TAKSIM, ["rail"]).some((l) => l.join() === "tren:Marmaray,metro:M2"));
  });

  it("vapur Kadıköy'den Beşiktaş'a gider", () => {
    const lines = used(KADIKOY, { lat: 41.0422, lon: 29.0068 }, ["ferry"]).flat();
    assert.ok(lines.length && lines.every((l) => l.startsWith("vapur:")));
  });

  it("kapatılan araç kullanılmaz", () => {
    const lines = used(KADIKOY, TAKSIM, ["rail", "ferry"]).flat();
    assert.ok(lines.length && lines.every((l) => !["bus", "metrobus", "minibus", "dolmus"].includes(modes.get(l)!)));
  });

  it("sıklığı bilinen hattın her kalkışı seferlerde vardır", () => {
    const line = data.index.lines.filter((l) => l[3] === "minibus").sort((a, b) => b[8] - a[8])[0][0];
    const pattern = lineDetail(data.city, line)!.patterns.find((p) => p.bands[0].length)!;
    const starts = new Set(pattern.trips[0].map((t) => t[0]));
    const [first, last, every] = pattern.bands[0][0];
    for (let s = first; s < last; s += every) assert.ok(starts.has(s));
  });
});

describe("hat ve durak", { skip }, () => {
  it("ring otobüs dönüşte başladığı yeri yazar", () => {
    const ring = lineDetail(data.city, "63")!.patterns.filter((p) => p.ring).sort((a, b) => b.tripCount - a.tripCount)[0];
    assert.notEqual(ring.to, ring.from);
    const signs = (id: number) => new Set(stopDetail(data.city, id, 0)!.departures.filter((d) => d[1] === "63").map((d) => d[3]));
    assert.ok(signs(ring.stops[3].id).has(ring.to));
    assert.ok(signs(ring.stops.at(-4)!.id).has(ring.from));
  });

  it("durak saati hattın saatiyle aynıdır", () => {
    const pattern = lineDetail(data.city, "14B")!.patterns[0];
    const [stop, [start, duration]] = [pattern.stops[10], pattern.trips[0][0]];
    const times = stopDetail(data.city, stop.id, 0)!.departures.filter((d) => d[1] === "14B").map((d) => d[0]);
    assert.ok(times.some((t) => Math.abs(t - Math.trunc(start + duration * stop.frac)) <= 1));
  });

  it("olmayan hat ve durak boş döner", () => {
    assert.equal(lineDetail(data.city, "yok"), null);
    assert.equal(stopDetail(data.city, -1, 0), null);
  });
});

describe("nereye ulaşırım", { skip }, () => {
  it("süreyle büyür, sınırı aşmaz", () => {
    const found = data.planner.reach(KADIKOY, 9 * 3600, 0, ALL);
    assert.ok(Math.max(...found.map(([, t]) => t)) <= 3600);
    assert.ok(found.filter(([, t]) => t <= 900).length * 5 < found.length);
  });

  it("planlanan yolculuktan geç göstermez", () => {
    const [when, horizon] = [9 * 3600, 2 * 3600];
    const found = new Map(data.planner.reach(KADIKOY, when, 0, ALL, false, horizon));
    const p = plan(KADIKOY, TAKSIM);
    for (const j of p.journeys) {
      if (j.times[0] - walks(p, j)[0].seconds < when || j.times.at(-1)! > when + horizon) continue;
      assert.ok(found.get(legs(p, j).at(-1)!.alight.id)! <= j.times.at(-1)! - when + 2);
    }
  });

  it("araç azalınca yer de azalır", () => {
    assert.ok(data.planner.reach(KADIKOY, 9 * 3600, 0, new Set(["ferry"])).length < data.planner.reach(KADIKOY, 9 * 3600, 0, ALL).length);
  });
});

describe("yerler", { skip }, () => {
  const places = data && new Map(data.index.places.map((p) => [p[0], p]));

  it("39 ilçenin hepsi vardır", () => assert.equal(data.index.places.filter((p) => p[2] === "ilçe").length, 39));

  it("iki ilçedeki aynı ad ayrı kalır", () => {
    assert.equal(places.get("cihangir-beyoglu")![3], "Beyoğlu");
    assert.equal(places.get("cihangir-avcilar")![3], "Avcılar");
  });

  it("her yerin yakınında durak vardır", () => {
    for (const [, name, , , lat, lon] of data.index.places) assert.ok(data.city.near(lat, lon, 450).size, name);
  });

  it("çevredeki hatları ve durakları yakından uzağa verir", () => {
    const [, , , , lat, lon] = places.get("kadikoy")!;
    const { lines, stops } = data.planner.around({ lat, lon }, 0);
    assert.ok(lines.some(([id]) => id === "19F"));
    assert.deepEqual(stops.map((s) => s.walk), stops.map((s) => s.walk).sort((a, b) => a - b));
  });
});

describe("manzaralı yol", { skip }, () => {
  const door = (p: Plan, j: Plan["journeys"][number]) => [j.times[0] - walks(p, j)[0].seconds, j.times.at(-1)! + walks(p, j).at(-1)!.seconds];
  const at18 = (p: Plan) => p.journeys.filter((j) => door(p, j)[0] >= 18 * 3600 && door(p, j)[0] < 19 * 3600);
  const fast = data && plan(KADIKOY, TAKSIM);
  const scenic = data && plan(KADIKOY, TAKSIM, { prefer: "scenic" });

  it("Kadıköy'den Taksim'e vapuru öne çıkarır", () => {
    const share = (p: Plan) => at18(p).filter((j) => legs(p, j).some((l) => l.line.startsWith("vapur:"))).length / at18(p).length;
    assert.ok(share(scenic) > 0.5 && share(scenic) > share(fast), `${share(fast)} → ${share(scenic)}`);
  });
  it("en hızlıdan makul ölçüde uzun sürer", () => {
    const best = (p: Plan) => Math.min(...at18(p).map((j) => door(p, j)[1] - door(p, j)[0]));
    assert.ok(best(scenic) - best(fast) < 20 * 60, String((best(scenic) - best(fast)) / 60));
  });
  it("manzarada geçen süreyi söyler, tünelde saymaz", () => {
    for (const o of scenic.options) if (o.legs.every((l) => l.line.startsWith("tren:") || l.line.startsWith("metro:M"))) assert.equal(o.scenic, 0);
    assert.ok(scenic.options.some((o) => o.scenic > 900));
  });
});
