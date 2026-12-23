import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lineDetail } from "../src/engine/detail.ts";
import { type Fix, Guide, type GuideEvent, type Part, partsOf, type RidePart } from "../src/engine/guide.ts";
import type { Journey, PlanOption } from "../src/types.ts";
import { ALL, data, KADIKOY, skip, TAKSIM } from "./data.ts";

/** Kadıköy'den Taksim'e gerçek bir yolculuk; en çok aktarmalı olan. */
function trip(after = 13 * 3600, wanted = 3): { option: PlanOption; journey: Journey; parts: Part[] } {
  const raw = data.planner.plan({ from: KADIKOY, to: TAKSIM, service: 0, groups: ALL, prefer: "fast", stepfree: false });
  const journey = raw.journeys.find((j) => j.times[0] > after && raw.options[j.option].legs.length === wanted)!;
  const o = raw.options[journey.option];
  const option = { ...o, legs: o.legs.map((leg) => ({ ...leg, shape: raw.shapes[leg.pattern] })) } as unknown as PlanOption;
  const stopsOf = (leg: PlanOption["legs"][number]) => lineDetail(data.city, leg.line)!.patterns.find((p) => p.id === leg.pattern)!.stops;
  return { option, journey, parts: partsOf(KADIKOY, TAKSIM, option, journey, stopsOf) };
}
const on = (points: ArrayLike<number>[], k: number): [number, number] => {
  const gone = [0];
  for (let i = 1; i < points.length; i++) gone.push(gone[i - 1] + Math.hypot((points[i][0] - points[i - 1][0]) * 84_000, (points[i][1] - points[i - 1][1]) * 111_000));
  const d = gone[gone.length - 1] * Math.min(1, Math.max(0, k));
  const i = Math.max(1, gone.findIndex((g) => g >= d));
  const r = (d - gone[i - 1]) / (gone[i] - gone[i - 1] || 1);
  return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * r, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * r];
};
const rideAt = (p: RidePart, k: number) => {
  const f = p.from + (p.to - p.from) * Math.min(1, Math.max(0, k));
  const i = Math.max(1, p.shape.findIndex((s) => s[2] >= f));
  const [a, b] = [p.shape[i - 1], p.shape[i]];
  const r = (f - a[2]) / (b[2] - a[2] || 1);
  return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r];
};

/** Yolculuğu yürütür: `late` araçların gecikmesi, `blind` yer altında konum yok. Olayları saatleriyle döner. */
function walkThrough(parts: Part[], start: number, { late = 0, blind = () => false as boolean, noise = 12 } = {}) {
  const guide = new Guide(parts, start);
  const log: { t: number; event: GuideEvent; part: number; left: number }[] = [];
  const seen: string[] = [];
  const rides = parts.filter((p): p is RidePart => p.kind === "ride");
  const end = rides[rides.length - 1].off + late + parts[parts.length - 1].distance! / 1.25 + 400;
  let seed = 7;
  const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  for (let t = start; t < end; t += 5) {
    let [lon, lat, hidden] = [0, 0, false];
    let clock = start;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.kind === "walk") {
        const walkEnd = clock + p.distance / 1.25;
        const until = parts[i + 1] ? (parts[i + 1] as RidePart).on + late : Infinity;
        if (t < until) {
          [lon, lat] = on(p.path, (t - clock) / (walkEnd - clock || 1));
          break;
        }
      } else if (t < p.off + late) {
        [lon, lat] = rideAt(p, (t - p.on - late) / (p.off - p.on));
        hidden = blind(p);
        break;
      } else clock = p.off + late;
    }
    const fix: Fix | null = hidden ? null : { lon: lon + jitter() / 84_000, lat: lat + jitter() / 111_000, accuracy: noise };
    for (const event of guide.tick(t, fix)) log.push({ t, event, part: guide.view().part, left: guide.view().left });
    const v = guide.view();
    const line = `${v.part}:${v.now}`;
    if (seen[seen.length - 1] !== line) seen.push(line);
  }
  return { log, seen, guide };
}

describe("yoldayım", { skip }, () => {
  const { parts, journey, option } = data ? trip() : ({} as ReturnType<typeof trip>);
  const start = data && journey.times[0] - option.walks[0].seconds - 60;
  const rail = (p: RidePart) => /^(metro|tren):/.test(p.line);

  it("Kadıköy'den Taksim'e baştan sona izler", () => {
    const { log, seen } = walkThrough(parts, start);
    assert.deepEqual(log.filter((l) => l.event === "boarded").length, 3);
    assert.equal(log.at(-1)!.event, "arrived");
    assert.ok(!log.some((l) => l.event === "missed" || l.event === "astray"), JSON.stringify(log));
    assert.ok(seen.includes("0:wait") && seen.includes("1:ride") && seen.includes("6:walk"), seen.join(" "));
  });

  it("inmeden bir durak önce haber verir", () => {
    const { log } = walkThrough(parts, start);
    for (const { t, part } of log.filter((l) => l.event === "soon")) {
      const ride = parts[part] as RidePart;
      const before = ride.stops[ride.stops.length - 2];
      const due = before ? ride.on + ((before.frac - ride.from) / (ride.to - ride.from)) * (ride.off - ride.on) : ride.on;
      assert.ok(t < ride.off && t >= due - 40, `${ride.line}: ${t - due} sn, inişe ${ride.off - t}`);
    }
    assert.equal(log.filter((l) => l.event === "soon").length, 3);
  });

  it("yer altında konum kesilince tarifeyle sürdürür", () => {
    const { log } = walkThrough(parts, start, { blind: rail });
    assert.equal(log.filter((l) => l.event === "boarded").length, 3);
    assert.equal(log.at(-1)!.event, "arrived");
    assert.ok(!log.some((l) => l.event === "missed"), JSON.stringify(log));
  });

  it("birkaç dakika geciken aracı kaçmış saymaz", () => {
    const { log } = walkThrough(parts, start, { late: 150 });
    assert.ok(!log.some((l) => l.event === "missed"), JSON.stringify(log));
    assert.equal(log.at(-1)!.event, "arrived");
  });

  it("durağa geç kalınca aracın kaçtığını söyler", () => {
    const guide = new Guide(parts, start);
    const ride = parts[1] as RidePart;
    let missed = 0;
    // Kapıdan hiç çıkmadı.
    for (let t = start; t < ride.on + 300 && !missed; t += 5) if (guide.tick(t, { ...KADIKOY, lat: KADIKOY.lat + 0.004, accuracy: 10 }).includes("missed")) missed = t;
    assert.ok(missed > ride.on && missed < ride.on + 60, String(missed - ride.on));
  });

  it("ters yöne giden araca binince yoldan çıkıldığını anlar", () => {
    const guide = new Guide(parts, start);
    const ride = parts[1] as RidePart;
    const events: GuideEvent[] = [];
    for (let t = start; t < ride.on; t += 5) events.push(...guide.tick(t, { lat: ride.board.lat, lon: ride.board.lon, accuracy: 10 }));
    const [x, y] = rideAt(ride, 0.4);
    events.push(...guide.tick(ride.on + 60, { lat: y, lon: x, accuracy: 10 }));
    for (let t = ride.on + 65; t < ride.on + 260; t += 5) events.push(...guide.tick(t, { lat: y + 0.02, lon: x + 0.02, accuracy: 10 }));
    assert.ok(events.includes("boarded") && events.includes("astray"), events.join());
  });

  it("kalan durak sayısı azalarak biter", () => {
    const guide = new Guide(parts, start);
    const ride = parts[1] as RidePart;
    for (let t = start; t < ride.on; t += 5) guide.tick(t, { lat: ride.board.lat, lon: ride.board.lon, accuracy: 10 });
    const left: number[] = [];
    for (let t = ride.on; t < ride.off; t += 5) {
      const [lon, lat] = rideAt(ride, (t - ride.on) / (ride.off - ride.on));
      guide.tick(t, { lon, lat, accuracy: 10 });
      if (guide.view().now === "ride") left.push(guide.view().left);
    }
    assert.deepEqual(left, [...left].sort((a, b) => b - a));
    assert.ok(left[0] <= ride.stops.length && left[left.length - 1] <= 1);
  });
});
