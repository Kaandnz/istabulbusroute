import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inOrder, timetable } from "../src/engine/tour.ts";

const at = (name: string, x: number, minutes = 60, y = 0) => ({ name, lat: 41 + y / 1000, lon: 29 + x / 1000, minutes });

describe("kendi gezini kur", () => {
  it("dağınık seçilen yerleri yol üstünde sıralar", () => assert.equal(inOrder([at("b", 10), at("d", 30), at("a", 0), at("c", 20)], { lat: 41, lon: 28.99 }).map((p) => p.name).join(""), "abcd"));
  it("on yerde de zikzak çizmez", () => {
    const places = [7, 2, 9, 0, 5, 1, 8, 3, 6, 4].map((x) => at(String(x), x * 10, 60, x % 2));
    const order = inOrder(places).map((p) => Number(p.name));
    assert.ok([order.join(), [...order].reverse().join()].includes("0,1,2,3,4,5,6,7,8,9"), order.join());
  });
  it("saatleri arka arkaya yerleştirir", async () => {
    const day = await timetable([at("a", 0, 60), at("b", 10, 30)], 36_000, async (_, __, now) => ({ lines: ["T1"], leave: now + 300, arrive: now + 1200 }));
    assert.deepEqual(day.visits.map((v) => [v.in, v.out]), [[36_000, 39_600], [40_800, 42_600]]);
    assert.equal(day.complete, true);
  });
  it("öğlen bir kez yemek molası verir", async () => {
    const day = await timetable([at("a", 0, 150), at("b", 10, 60), at("c", 20, 60)], 36_000, async (_, __, now) => ({ lines: null, leave: now, arrive: now + 600 }));
    assert.deepEqual(day.visits.map((v) => v.meal), [2700, 0, 0]);
    assert.equal(day.visits[1].in, 36_000 + 150 * 60 + 2700 + 600);
  });
  it("yol bulunamayınca orada durur ve söyler", async () => {
    const day = await timetable([at("a", 0), at("b", 10), at("c", 20)], 36_000, async (_, to) => (to.name === "c" ? null : { lines: null, leave: 0, arrive: 40_000 }));
    assert.deepEqual([day.visits.length, day.complete], [2, false]);
  });
});
