import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { meetings } from "../src/engine/meet.ts";
import type { LatLon, Place } from "../src/types.ts";
import { ALL, data, KADIKOY, skip } from "./data.ts";

const BAKIRKOY = { lat: 40.9802, lon: 28.8722 };

describe("ortada buluşalım", { skip }, () => {
  const places = data && data.index.places.map(([id, name, kind, district, lat, lon]) => ({ id, name, kind, district, lat, lon }) as Place);
  const byId = data && new Map(data.index.stops.map((s) => [s[0], { lat: s[3], lon: s[4] }]));
  const from = (at: LatLon) => {
    const stops = data.planner.reach(at, 19 * 3600, 0, ALL).map(([id, t]) => [byId.get(id)!, t] as const);
    return (p: LatLon) => stops.reduce((best, [s, t]) => Math.min(best, t + Math.hypot((s.lat - p.lat) * 110_996, (s.lon - p.lon) * 83_950)), Infinity);
  };
  const found = data && (() => {
    const [a, b] = [from(BAKIRKOY), from(KADIKOY)];
    return meetings(places, (p) => [a(p), b(p)]);
  })();

  it("19.00'da Bakırköy ile Kadıköy, Marmaray üstünde buluşur", () => {
    const near = found.filter((m) => m.place.lon > 28.93 && m.place.lon < 28.99 && m.times.every((t) => t < 32 * 60));
    assert.ok(near.length, found.map((m) => `${m.place.name} ${m.times.map((t) => Math.round(t / 60))}`).join(", "));
  });
  it("beş ayrı yer verir, süreler dengelidir", () => {
    assert.equal(found.length, 5);
    assert.ok(Math.abs(found[0].times[0] - found[0].times[1]) < 12 * 60);
  });
  it("kimsenin varamadığı yeri önermez", () => assert.deepEqual(meetings(places.slice(0, 5), () => [1200, Infinity]), []));
});
