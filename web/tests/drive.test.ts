import assert from "node:assert/strict";
import { test } from "node:test";
import type { VectorTile } from "@mapbox/vector-tile";
import { DECKS, deckOf, lift } from "../src/drive/decks.ts";
import { makeGrid, look } from "../src/drive/grid.ts";
import { buildGround, FACE, foot, type GroundJob, WET } from "../src/drive/ground.ts";
import { Motion, type Pedals, type Surroundings } from "../src/drive/physics.ts";

const TAXI = { length: 4.5, width: 1.82, base: 2.66, top: 50, pull: 7.4, grip: 9.4 };
const open: Surroundings = { floor: () => ({ z: 0, paved: true }), hits: () => {} };
const press = (p: Partial<Pedals>): Pedals => ({ gas: 0, brake: 0, steer: 0, hand: false, ...p });
const run = (car: Motion, seconds: number, pedals: Pedals, world = open) => {
  for (let i = 0; i < seconds * 120; i++) car.step(1 / 120, pedals, world);
};

test("araba hızlanır, son hızını aşmaz, frenle durur ve geri gider", () => {
  const car = new Motion(TAXI);
  run(car, 5, press({ gas: 1 }));
  assert.ok(car.ahead > 22, `beş saniyede ${car.ahead}`);
  run(car, 60, press({ gas: 1 }));
  assert.ok(car.ahead > 38 && car.ahead <= 50, `son hız ${car.ahead}`);
  assert.ok(Math.abs(car.y) < 0.01, "düz gider");
  run(car, 4, press({ brake: 1 }));
  assert.ok(car.ahead < 0.5, "durur");
  run(car, 3, press({ brake: 1 }));
  assert.ok(car.ahead < -3 && car.ahead > -10, `geri ${car.ahead}`);
});

test("sola kırınca sola döner; el freni kaydırır", () => {
  const car = new Motion(TAXI);
  run(car, 3, press({ gas: 1 }));
  run(car, 1, press({ gas: 0.4, steer: 1 }));
  assert.ok(car.heading > 0.3 && car.y > 0);
  const calm = Math.abs(car.aside);
  run(car, 0.6, press({ steer: 1, hand: true }));
  assert.ok(Math.abs(car.aside) > calm + 1, "yana kayar");
});

test("son hızda duvara giren araba öbür yana geçmez", () => {
  const wall: Surroundings = {
    ...open,
    hits: (x, _y, _z, r, hit) => {
      const out = 100 - x;
      if (out < r && out > -1.6) hit(-1, 0, r - out);
    },
  };
  const car = new Motion(TAXI);
  car.vx = 50;
  let hardest = 0;
  for (let i = 0; i < 120 * 6; i++) {
    car.crash = 0;
    car.step(1 / 60, press({ gas: 1 }), wall);
    hardest = Math.max(hardest, car.crash);
    assert.ok(car.x < 100, `duvarın içinde: ${car.x}`);
  }
  assert.ok(hardest > 20);
});

test("köprü rampası kesintisizdir, uçları yerdedir", () => {
  for (const d of DECKS) {
    const a = (d.turn * Math.PI) / 180;
    const at = (s: number) => lift(d, d.x + Math.cos(a) * s, d.y + Math.sin(a) * s);
    assert.ok(Math.abs(at(0) - d.height) < 0.01);
    assert.equal(at(d.flat + d.ramp + 1), 0);
    for (let s = 0; s < d.flat + d.ramp; s += 5) assert.ok(Math.abs(at(s + 5) - at(s)) < 1.3, `${d.id} ${s} m`);
  }
  const [b] = DECKS;
  const a = (b.turn * Math.PI) / 180;
  const along = [-900, 900].flatMap((s) => [b.x + Math.cos(a) * s, b.y + Math.sin(a) * s]);
  const across = [-60, 60].flatMap((s) => [b.x + Math.cos(a) * 900 - Math.sin(a) * s, b.y + Math.sin(a) * 900 + Math.cos(a) * s]);
  assert.equal(deckOf("motorway", along), 0);
  assert.equal(deckOf("minor", along), -1, "mahalle sokağı köprüye çıkmaz");
  assert.equal(deckOf("motorway", across), -1, "altından geçen yol yerde kalır");
});

test("ızgara, yakındaki her parçayı bulur", () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const segments = Array.from({ length: 400 }, () => {
    const [x, y] = [random() * 1845, -random() * 1845];
    return [x, y, x + (random() - 0.5) * 300, y + (random() - 0.5) * 300];
  }).flat();
  const grid = makeGrid(segments, 1845, () => 5);
  for (let k = 0; k < 500; k++) {
    const [x, y] = [random() * 1845, -random() * 1845];
    const found = new Set<number>();
    look(grid, x, y, (i) => found.add(i));
    for (let i = 0; i < 400; i++) if (foot(segments, i, x, y)[0] < 5) assert.ok(found.has(i));
  }
});

/** Tek yollu, tek binalı küçük karo. Koordinatlar karo birimi (4096 = 1845 m). */
const tile = (layers: Record<string, { type: 1 | 2 | 3; properties: object; lines: [number, number][][] }[]>) =>
  ({
    layers: Object.fromEntries(
      Object.entries(layers).map(([name, features]) => [
        name,
        { extent: 4096, length: features.length, feature: (i: number) => ({ ...features[i], loadGeometry: () => features[i].lines.map((l) => l.map(([x, y]) => ({ x, y }))) }) },
      ]),
    ),
  }) as unknown as VectorTile;
const job: GroundJob = { id: 1, url: "", z: 14, x: 0, y: 0, origin: { x: 0, y: 0, unit: 1 }, base: [0, 0], cleared: [], detail: true, trees: 100 };
const SIZE = 1845;

test("karodan yol, bina duvarı, su ve tabela çıkar", () => {
  const made = buildGround(
    tile({
      transportation: [
        { type: 2, properties: { class: "primary", oneway: 1 }, lines: [[[100, 2000], [3000, 2000]]] },
        { type: 2, properties: { class: "primary", brunnel: "tunnel" }, lines: [[[100, 2500], [3000, 2500]]] },
      ],
      building: [{ type: 3, properties: { render_height: 12 }, lines: [[[1000, 1900], [1100, 1900], [1100, 1980], [1000, 1980], [1000, 1900]]] }],
      water: [{ type: 3, properties: { class: "ocean" }, lines: [[[0, 3000], [4096, 3000], [4096, 4096], [0, 4096], [0, 3000]]] }],
      poi: [{ type: 1, properties: { class: "shop", name: "Tekel" }, lines: [[[1050, 1970]]] }],
      transportation_name: [{ type: 2, properties: { class: "primary", name: "İstiklal Caddesi" }, lines: [[[100, 2000], [3000, 2000]]] }],
    }),
    job,
    [0, 0],
    SIZE,
  );
  assert.equal(made.lines.length, 1, "tünel çizilmez");
  assert.deepEqual([made.lines[0].oneway, made.lines[0].lanes], [true, 2]);
  assert.ok(made.strip.road.filter((_, i) => i % 4 === 3).includes(FACE.plain + 2));
  assert.equal(made.walls.length / 4, 4);
  assert.deepEqual(made.names, ["İstiklal Caddesi"]);
  assert.equal(made.wet[Math.floor(WET * 0.9) * WET + 100], 1);
  assert.equal(made.wet[Math.floor(WET * 0.5) * WET + 100], 0);
  assert.equal(made.signs[0].name, "Tekel");
  assert.ok(made.signs[0].ny < -0.9, "tabela yola bakan duvarda");
  for (let i = 0; i < made.trees.length; i += 4) assert.ok(foot(made.segments, 0, made.trees[i], made.trees[i + 1])[0] > made.lines[0].half, "ağaç yolda değil");
});

test("karo sınırındaki binayı iki karo örtüşmeden paylaşır", () => {
  const house = (shift: number) => tile({ building: [{ type: 3, properties: { render_height: 12 }, lines: [[[4050 - shift, 500], [4140 - shift, 500], [4140 - shift, 600], [4050 - shift, 600], [4050 - shift, 500]]] }] });
  const spread = (t: VectorTile) => {
    const xs = buildGround(t, job, [0, 0], SIZE).chunks.flatMap((c) => [...c.position].filter((_, i) => i % 3 === 0));
    return [Math.min(...xs), Math.max(...xs)];
  };
  const [left, right] = [spread(house(0)), spread(house(4096))];
  assert.ok(Math.abs(left[1] - SIZE) < 1 && Math.abs(right[0]) < 1);
});
