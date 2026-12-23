import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyStreets } from "../src/engine/onfoot.ts";
import { type Street, StreetGraph } from "../src/engine/streets.ts";
import type { Plan } from "../src/types.ts";

const at = (x: number, y: number) => ({ lon: 29 + x / 84_000, lat: 41 + y / 110_996 });
const street = (points: number[], more: Partial<Street> = {}): Street => ({ points, cost: 1, level: 0, steps: false, ...more });
const walk = (streets: Street[], a: [number, number], b: [number, number], stepfree = false) => new StreetGraph(streets).walks(at(...a), [at(...b)], stepfree)[0];
const near = (got: number | undefined, want: number) => assert.ok(got !== undefined && Math.abs(got - want) <= 2, `${got} ≈ ${want}`);

describe("sokaktan yürüyüş", () => {
  it("binanın içinden değil köşeden döner", () => {
    const w = walk([street([0, 0, 100, 0, 100, 100])], [0, 0], [100, 100])!;
    near(w.distance, 200);
    assert.equal(w.path.length, 3);
    near(w.seconds, 160);
  });
  it("ortak köşesi olmayan kavşağı bulur", () => near(walk([street([0, 50, 200, 50]), street([100, 0, 100, 200])], [0, 50], [100, 200])?.distance, 250));
  it("ucu yola değen sokağı bağlar", () => near(walk([street([0, 0, 200, 0]), street([100, 1.4, 100, 150])], [0, 0], [100, 150])?.distance, 250));
  it("karo sınırında kesilen yolu birleştirir", () => near(walk([street([0, 0, 100, 0]), street([100.6, 0.3, 300, 0])], [0, 0], [300, 0])?.distance, 300));
  it("köprüden altındaki sokağa atlamaz", () => {
    const streets = [street([0, 0, 200, 0]), street([100, -100, 100, 100], { level: 1 }), street([200, 0, 200, 100, 100, 100])];
    near(walk(streets, [0, 0], [100, 60])?.distance, 440);
  });
  it("merdivensiz isteyeni merdivene sokmaz", () => {
    const streets = [street([0, 0, 100, 0], { steps: true }), street([0, 0, 0, 80, 100, 80, 100, 0])];
    near(walk(streets, [0, 0], [100, 0])?.distance, 100);
    near(walk(streets, [0, 0], [100, 0], true)?.distance, 260);
  });
  it("kopuk avlu yoluna değil şehre bağlı sokağa yaslanır", () => {
    const streets = [street([0, 0, 500, 0]), street([250, 30, 260, 30])];
    near(walk(streets, [0, 0], [255, 32])?.distance, 255 + 32);
  });
  it("yakında yol yoksa uydurmaz", () => assert.equal(walk([street([0, 0, 100, 0])], [0, 0], [4000, 4000]), null));
});

describe("yolculuğa sokaktan yürüyüş", () => {
  const plan = {
    otherDays: false,
    options: [{ legs: [{}, {}], walks: [{ distance: 100, seconds: 100 }, { distance: 80, seconds: 80 }, { distance: 50, seconds: 50 }] }],
    journeys: [{ option: 0, times: [1000, 1500, 1700, 2000] }, { option: 0, times: [1000, 1500, 2200, 2500] }],
  } as unknown as Plan;
  const walk = (seconds: number) => ({ distance: seconds, seconds, path: [] });

  it("mesafe ve süre ölçülenle değişir, ölçülemeyen tahmin kalır", () => {
    const got = applyStreets(plan, [[walk(260), null, walk(90)]]).options[0].walks;
    assert.deepEqual(got.map((w) => w.seconds), [260, 80, 90]);
  });
  it("yetişilmeyen aktarmayı eler", () => assert.deepEqual(applyStreets(plan, [[null, walk(400), null]]).journeys.map((j) => j.times[2]), [2200]));
  it("başka yolculuk kalmıyorsa elemez", () => assert.equal(applyStreets(plan, [[null, walk(4000), null]]).journeys.length, 2));
});
