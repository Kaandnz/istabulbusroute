import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bestSlot, lastCall, slotsOf } from "../src/engine/when.ts";
import type { LatLon, Plan } from "../src/types.ts";
import { ALL, data, KADIKOY, skip, TAKSIM } from "./data.ts";

const plan = (from: LatLon, to: LatLon) => data.planner.plan({ from, to, service: 0, groups: ALL, prefer: "fast", stepfree: false }) as unknown as Plan;
const UMRANIYE = { lat: 41.0247, lon: 29.0997 };
const hhmm = (t: number) => `${Math.floor(t / 3600) % 24}.${String(Math.floor(t / 60) % 60).padStart(2, "0")}`;

describe("kaçta çıksam", { skip }, () => {
  it("önümüzdeki üç saati sırayla verir, geçmişi vermez", () => {
    const now = 19 * 3600;
    const slots = slotsOf(plan(KADIKOY, TAKSIM), now, () => null);
    assert.ok(slots.length >= 16 && slots.length <= 19, String(slots.length));
    for (const [i, s] of slots.entries()) assert.ok(s.out >= now && s.out >= s.at && s.out < s.at + 600 && (!i || s.at > slots[i - 1].at));
  });
  it("gece yarısını aşan çıkışları da bulur", () => assert.ok(slotsOf(plan(KADIKOY, TAKSIM), 23.4 * 3600, () => null).some((s) => s.out > 86_400)));
  it("gece yarısından sonra sorulunca önceki günün son seferlerini görür", () => assert.ok(slotsOf(plan(KADIKOY, TAKSIM), 600, () => null, 1800).length > 0));
  it("süre benzerse boş olanı seçer", () => {
    const slot = (took: number, crowd: number) => ({ at: 0, out: 0, home: took * 60, crowd, journey: { option: 0, times: [] } });
    assert.equal(bestSlot([slot(45, 90), slot(47, 20), slot(60, 10)], 75), 1);
    assert.equal(bestSlot([slot(45, 90), slot(58, 20)], 75), 0);
  });
  it("Taksim'den Ümraniye'ye son rahat çıkış gece yarısından sonra, sıradaki sabah", () => {
    const call = lastCall(plan(TAKSIM, UMRANIYE), 19 * 3600)!;
    assert.ok(call.last > 23.5 * 3600 && call.last < 25.5 * 3600, hhmm(call.last));
    assert.ok(call.next! > 29 * 3600 && call.next! < 31 * 3600, hhmm(call.next!));
  });
});
