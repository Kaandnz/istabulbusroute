import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ErrandWalk, findErrand } from "../src/engine/errand.ts";
import { StreetGraph } from "../src/engine/streets.ts";
import type { LatLon, Place } from "../src/types.ts";

const at = (x: number, y: number): LatLon => ({ lon: 29 + x / 84_000, lat: 41 + y / 110_996 });
const shop = (id: string, x: number, y: number): Place => ({ id, name: id, kind: "eczane", district: "", ...at(x, y) });
const graph = new StreetGraph([{ points: [0, 0, 1000, 0], cost: 1, level: 0, steps: false }, { points: [500, 0, 500, 400], cost: 1, level: 0, steps: false }]);
const streets = { walks: async (from: LatLon, to: LatLon[], stepfree?: boolean) => graph.walks(from, to, stepfree) };
const leg = (walk: number, x0: number, x1: number, spare: number | null): ErrandWalk => ({ walk, from: at(x0, 0), to: at(x1, 0), seconds: Math.abs(x1 - x0) / 1.25, spare });

describe("yolda uğra", () => {
  it("yolu en az uzatan dükkânı seçer", async () => {
    const found = await findErrand(streets, () => [shop("sapa", 500, 300), shop("yolda", 700, 8)], [leg(0, 0, 1000, null)], false);
    assert.equal(found?.place.id, "yolda");
    assert.ok(found!.added < 20, String(found!.added));
  });
  it("aktarmada bekleme süresine sığıyorsa yolculuk uzamaz", async () => {
    const found = await findErrand(streets, () => [shop("sapa", 500, 100)], [leg(1, 400, 600, 600)], false);
    assert.deepEqual([found?.walk, found?.added], [1, 0]);
    assert.ok(found!.way.seconds > 160);
  });
  it("aktarmayı kaçırtacak yere sokmaz", async () => assert.equal(await findErrand(streets, () => [shop("sapa", 500, 380)], [leg(1, 400, 600, 300)], false), null));
  it("yakında yoksa boş döner", async () => assert.equal(await findErrand(streets, () => [], [leg(0, 0, 1000, null)], false), null));
});
