import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { VectorTile } from "@mapbox/vector-tile";
import { DECKS, deckOf, lift } from "../src/drive/decks.ts";
import { makeGrid, look } from "../src/drive/grid.ts";
import { buildGround, FACE, foot, type GroundJob, rounded, WET } from "../src/drive/ground.ts";
import { BoatMotion } from "../src/drive/boat.ts";
import { blend, CREDITS, ENGINES, pitchOf } from "../src/drive/records.ts";
import { CARS, carOf } from "../src/drive/garage.ts";
import { charted, localize, realOf } from "../src/drive/real.ts";
import { Motion, type Pedals, type Surroundings } from "../src/drive/physics.ts";
import { nearestFirst } from "../src/drive/nearest.ts";
import { RailMotion } from "../src/drive/rail.ts";
import { signal } from "../src/drive/signals.ts";
import { levels, Shift } from "../src/drive/shift.ts";
import { Track } from "../src/drive/track.ts";
import { StreetGraph } from "../src/engine/streets.ts";

const TAXI = carOf("taksi");
const open: Surroundings = { floor: () => ({ z: 0, paved: true }), hits: () => {} };
const press = (p: Partial<Pedals>): Pedals => ({ gas: 0, brake: 0, steer: 0, hand: false, ...p });
const run = (car: Motion, seconds: number, pedals: Pedals, world = open) => {
  for (let i = 0; i < seconds * 120; i++) car.step(1 / 120, pedals, world);
};

test("her araba kendi gibi: hızlanır, durur, geri gider, düz kalır", () => {
  const sprint = (id: Parameters<typeof carOf>[0]) => {
    const car = new Motion(carOf(id));
    let t = 0;
    while (car.ahead < 100 / 3.6 && t < 40) {
      car.step(1 / 120, press({ gas: 1 }), open);
      t += 1 / 120;
    }
    assert.ok(Math.abs(car.y) < 0.01, `${id} düz gider`);
    return t;
  };
  const times = CARS.map((c) => [c.id, sprint(c.id)] as const);
  const of = (id: string) => times.find(([k]) => k === id)![1];
  assert.ok(of("tesla") < of("mustang") && of("mustang") < of("broadway") && of("broadway") < of("otobus"), JSON.stringify(times));
  for (const spec of CARS) {
    const car = new Motion(spec);
    car.vx = 20;
    run(car, 6, press({ brake: 1 }));
    assert.ok(car.ahead < 0 && car.ahead > -12, `${spec.id} durur, sonra geri gider: ${car.ahead}`);
  }
});

test("vitesler sırayla büyür, devir sınırı aşılmaz", () => {
  for (const spec of CARS) {
    const car = new Motion(spec);
    let most = 0;
    for (let i = 0; i < 120 * 30; i++) {
      car.step(1 / 120, press({ gas: 1 }), open);
      most = Math.max(most, car.gear);
      assert.ok(car.rpm <= spec.engine.red * 1.06, `${spec.id} ${car.rpm}`);
    }
    assert.ok(most >= Math.min(spec.engine.gears.length, 3), `${spec.id} en çok ${most}`);
  }
});

test("tam gaz tam direksiyonda hiçbir araba kendi çevresinde dönmez; arkadan itişli kayar", () => {
  for (const spec of CARS) {
    const car = new Motion(spec);
    car.vx = 12;
    for (let i = 0; i < 120 * 5; i++) {
      car.step(1 / 120, press({ gas: 1, steer: 1 }), open);
      if (car.ahead > 5) assert.ok(Math.abs(Math.atan2(car.aside, car.ahead)) < 1.1, `${spec.id} savruldu`);
    }
    assert.ok(car.heading > 0.8, `${spec.id} sola döner`);
  }
  const angle = (id: Parameters<typeof carOf>[0]) => {
    const car = new Motion(carOf(id));
    car.vx = 11;
    run(car, 2.5, press({ gas: 1, steer: 1 }));
    return Math.abs(Math.atan2(car.aside, car.ahead));
  };
  assert.ok(angle("charger") > angle("accord") + 0.12);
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
  car.vx = 48;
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

test("tek yön araba rotasında tutulur, yürüyüşte tutulmaz", () => {
  const at = (x: number, y: number) => ({ lon: 29 + x / 84_000, lat: 41 + y / 110_996 });
  const street = (points: number[], oneway = false) => ({ points, cost: 0.1, level: 0, steps: false, oneway });
  // Kısa yol ters yönlü; araba çevreden dolanır.
  const graph = new StreetGraph([street([200, 0, 0, 0], true), street([0, 0, 0, 150]), street([0, 150, 200, 150]), street([200, 150, 200, 0])]);
  assert.ok(graph.drive(at(0, 0), at(200, 0), null, 30)!.distance > 450);
  assert.ok(graph.drive(at(200, 0), at(0, 0), null, 30)!.distance < 210);
  assert.ok(graph.walks(at(0, 0), [at(200, 0)])[0]!.distance < 210);
});

test("dönüşler doğru yöne söylenir, düz yol ve geniş kavis dönüş değildir", () => {
  const right = new Track([[0, 0], [200, 0], [200, -200], [400, -200]]);
  assert.deepEqual(right.turns().map((t) => t.way), ["right", "left"]);
  assert.ok(Math.abs(right.turns()[0].at - 200) < 12);
  const wide = new Track(Array.from({ length: 60 }, (_, i) => [Math.sin(i / 40) * 400, 400 - Math.cos(i / 40) * 400]));
  assert.equal(wide.turns().length, 0);
  const { s, d } = right.find(200, -100);
  assert.ok(Math.abs(s - 300) < 0.1 && d < 0.1);
});

test("tren son noktayı geçemez, vagonlar rayda kalır", () => {
  const track = new Track([[0, 0], [600, 0], [600, 600]]);
  const train = new RailMotion({ cars: [15, 14, 15], width: 3, height: 3.6, pull: 1.2, brake: 1.3, top: 22 }, track, () => 0, 44, 1100);
  for (let i = 0; i < 120 * 14; i++) train.step(1 / 120, press({ gas: 1 }));
  assert.ok(train.ahead > 8 && train.ahead < 22, `${train.ahead}`);
  for (const c of train.poses) assert.ok(track.find(c.x, c.y).d < 1.6);
  for (let i = 0; i < 120 * 120; i++) train.step(1 / 120, press({ gas: 1 }));
  assert.equal(train.s, 1100);
});

test("vapur karaya çıkmaz, ters makineyle durur", () => {
  const boat = new BoatMotion({ length: 40, width: 9, height: 12, top: 11, pull: 0.55 });
  for (let i = 0; i < 60 * 60; i++) boat.step(1 / 60, press({ gas: 1 }), open);
  assert.ok(boat.ahead > 8 && boat.ahead < 12, `${boat.ahead}`);
  let t = 0;
  while (boat.ahead > 0.2 && t < 90) {
    boat.step(1 / 60, press({ brake: 1 }), open);
    t += 1 / 60;
  }
  assert.ok(t > 8 && t < 60, `${t} sn`);
  const shore: Surroundings = { ...open, hits: (x, _y, _z, r, hit) => x + r > 2000 && hit(-1, 0, x + r - 2000) };
  boat.place(1900, 0, 0);
  for (let i = 0; i < 60 * 60; i++) boat.step(1 / 60, press({ gas: 1 }), shore);
  assert.ok(boat.x < 1990);
});

test("vardiya: durakta yolcu biner, kaçan durak ve sert fren puan kırar", () => {
  const stops = [0, 300, 600].map((at, i) => ({ name: `D${i}`, x: at, y: 0, at, due: i * 60, waiting: 5 }));
  const play = (skip: boolean) => {
    const shift = new Shift("road", stops);
    let s = 0;
    for (let i = 0; i < 60 * 400 && shift.phase !== "done"; i++) {
      const target = skip && shift.next === 1 ? 600 : shift.stop.at;
      const moving = shift.phase === "drive" && Math.abs(target - s) > 2;
      if (moving) s += 10 / 60;
      shift.step(1 / 60, s, 1, moving ? 10 : 0, skip && i === 900 ? -8 : 0, 0);
    }
    return shift.card();
  };
  const [good, bad] = [play(false), play(true)];
  assert.deepEqual([good.stars, good.carried, good.missed], [3, 10, 0]);
  assert.ok(bad.missed === 1 && bad.stars < 3 && bad.comfort < 100);
});

test("ray rampaları trenin çıkabileceği eğimdedir", () => {
  const z = levels(Array.from({ length: 81 }, (_, i) => (i > 30 && i < 60 ? "under" : "open")), 50);
  assert.ok(z(0) === 0 && z(2250) < -12.5);
  for (let s = 0; s < 3990; s += 10) assert.ok(Math.abs(z(s + 10) - z(s)) / 10 < 0.1, `${s} m`);
});

test("her motorun gerçek kaydı var; devir arttıkça ses tizleşir, geçişte ne susar ne patlar", () => {
  for (const [id, v] of Object.entries(ENGINES)) {
    assert.ok(existsSync(new URL(`../src/drive/ses/${v.file}.m4a`, import.meta.url)), `${id} kaydı yok`);
    v.loops.forEach(([f, at, long], i) => {
      assert.ok(long > 1.5 && at >= 0.09, `${id} döngüsü ${i}`);
      // Döngüler dosyada üst üste binmez ve pesten tize dizilidir.
      if (i) assert.ok(f > v.loops[i - 1][0] && at > v.loops[i - 1][1] + v.loops[i - 1][2], `${id} sırası ${i}`);
    });
    let last = 0;
    for (let u = 0; u <= 1; u += 0.05) {
      const f = pitchOf(v, u);
      assert.ok(f > last, `${id} ${u}`);
      last = f;
      const parts = blend(v, f);
      const sum = parts.reduce((m, b) => m + b.gain ** 2, 0);
      assert.ok(Math.abs(sum - 1) < 0.02, `${id} ${u} toplam ${sum}`);
      // Duyulan döngü aslından çok uzağa çekilmez; yoksa yine yapay durur.
      for (const [i, b] of parts.entries()) if (b.gain > 0.72) assert.ok(b.speed / v.tune / v.loops[i][3] > 0.6 && b.speed / v.tune / v.loops[i][3] < 1.6, `${id} ${u} hız ${b.speed}`);
    }
  }
  // Otobüs pes kalır: ralli arabası gibi bağırmaz.
  assert.ok(pitchOf(ENGINES.otobus!, 1) < 110 && pitchOf(ENGINES.otobus!, 0) < 30);
  for (const c of CREDITS) assert.ok(c.by && /^CC/.test(c.licence) && c.page.startsWith("https://commons.wikimedia.org/"), c.name);
});

test("araba baktığı yöne gider: virajda dışarı kaymaz, direksiyona hemen uyar", () => {
  for (const spec of CARS) {
    const car = new Motion(spec);
    [car.vx, car.gear] = [14, Math.min(3, spec.engine.gears.length)];
    const heavy = spec.mass > 2500;
    for (let i = 0; i < 96; i++) car.step(1 / 120, press({ gas: 0.3, steer: 1 }), open);
    // 0,8 saniyede yana iki metreye yakın (minibüs ve otobüs ağırdır, bir metre) ve küçük kayma açısı
    assert.ok(car.y > (heavy ? 0.85 : 1.6), `${spec.id} yana ${car.y.toFixed(2)}`);
    assert.ok(Math.abs(Math.atan2(car.aside, car.ahead)) < 0.3, `${spec.id} kayıyor`);
  }
});

test("yol köşesi yuvarlanır: uçlar yerinde kalır, eğri köşeden bir metreden çok ayrılmaz", () => {
  const made = rounded([0, 0, 50, 0, 50, 60, 90, 90]);
  assert.deepEqual([made.slice(0, 2), made.slice(-2)], [[0, 0], [90, 90]]);
  let near = Infinity;
  for (let i = 2; i < made.length; i += 2) {
    near = Math.min(near, foot(made.slice(i - 2, i + 2), 0, 50, 0)[0]);
    if (i < made.length - 2) {
      const [ax, ay, x, y, bx, by] = made.slice(i - 2, i + 4);
      assert.ok(Math.abs(Math.atan2((x - ax) * (by - y) - (y - ay) * (bx - x), (x - ax) * (bx - x) + (y - ay) * (by - y))) < 0.45);
    }
  }
  assert.ok(near < 0.95, `köşeden ${near}`);
});

test("aynı adlı yerlerden arabaya en yakını öne gelir, başka adların yeri değişmez", () => {
  const list = [["Ortaköy", 41.19, 28.2], ["Ortaköy Camii", 41.047, 29.027], ["Ortaköy", 41.048, 29.026]].map(([name, lat, lon]) => ({ name: name as string, at: { lat: lat as number, lon: lon as number } }));
  assert.deepEqual(nearestFirst(list, { lat: 41.0433, lon: 29.005 }), [list[2], list[1], list[0]]);
  assert.deepEqual(nearestFirst(list, { lat: 41.2, lon: 28.2 }), list);
});

test("ışıklar: kesişen yollar aynı anda yeşil yanmaz, gece sarı yanıp söner", () => {
  for (let time = 0; time < 70; time += 0.5) assert.ok(!(signal(0, time, false) !== "red" && signal(Math.PI / 2, time, false) !== "red"), `${time}`);
  assert.deepEqual(new Set([0, 0.4, 0.8, 1.1].map((at) => signal(0, at, true))), new Set(["amber", "off"]));
});

test("bina yola taşmaz: köşesi çekilir, ortasından yol geçen ikiye ayrılır", () => {
  const made = buildGround(
    tile({
      transportation: [{ type: 2, properties: { class: "tertiary" }, lines: [[[100, 2000], [4000, 2000]]] }],
      building: [
        { type: 3, properties: { render_height: 12 }, lines: [[[1000, 1960], [1080, 1960], [1080, 1998], [1000, 1998], [1000, 1960]]] },
        { type: 3, properties: { render_height: 12 }, lines: [[[2000, 1940], [2080, 1940], [2080, 2060], [2000, 2060], [2000, 1940]]] },
      ],
    }),
    job,
    [0, 0],
    SIZE,
  );
  const [road] = made.lines;
  for (let i = 0; i < made.walls.length / 4; i++)
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [x, y] = [made.walls[i * 4] + (made.walls[i * 4 + 2] - made.walls[i * 4]) * t, made.walls[i * 4 + 1] + (made.walls[i * 4 + 3] - made.walls[i * 4 + 1]) * t];
      assert.ok(foot(made.segments, 0, x, y)[0] > road.half, `duvar yolda: ${x} ${y}`);
    }
  assert.ok(made.walls.length / 4 >= 12, "ikiye ayrılan binanın iki parçası da durur");
});

test("çizilmeyen engele çarpılmaz", async () => {
  const { Terrain } = await import("../src/drive/terrain.ts");
  const made = buildGround(tile({ transportation: [{ type: 2, properties: { class: "minor" }, lines: [[[100, 2000], [3000, 2000]]] }] }), job, [0, 0], SIZE);
  assert.ok(made.parked.length > 0, "sokakta park etmiş araba var");
  const terrain = new Terrain([0, 0]);
  terrain.add("0/0", made);
  const [x, y] = made.parked;
  const touched = () => {
    let n = 0;
    terrain.hits(x + 0.3, y + 0.3, 0, 0.9, () => n++);
    return n;
  };
  assert.ok(touched() > 0, "görünen arabaya çarpılır");
  terrain.hidden = () => true;
  assert.equal(touched(), 0, "gizlenene çarpılmaz");
});

test("ham verisi olan yolda şerit, yüzey, geçit ve ışık oradan gelir", () => {
  const u = SIZE / 4096;
  const road = (y: number) => [500 * u, -y * u, 1500 * u, -y * u];
  const mark = (x: number, painted: boolean, lit: boolean) => ({ x: x * u, y: -2000 * u, painted, lit, way: 0 });
  const real = realOf(
    [
      { kind: "primary", lanes: 3, surface: "tar", segments: road(2000), marks: [mark(900, true, true), mark(1200, true, false)] },
      { kind: "minor", lanes: 0, surface: "stone", segments: road(2400), marks: [] },
    ],
    [900 * u, -2000 * u, 1200 * u, -2000 * u],
    SIZE,
  );
  const layers = {
    transportation: [
      { type: 2 as const, properties: { class: "primary", oneway: 1 }, lines: [[[500, 2000], [1500, 2000]] as [number, number][]] },
      { type: 2 as const, properties: { class: "minor" }, lines: [[[500, 2400], [1500, 2400]] as [number, number][]] },
    ],
  };
  const made = buildGround(tile(layers), { ...job, real }, [0, 0], SIZE);
  const main = made.lines.filter((l) => l.rank === 5);
  assert.equal(main.length, 3, "iki geçit yolu üçe böler");
  for (const l of main) assert.ok(l.lanes === 3 && l.half * 2 > 9.5, `${l.lanes} şerit ${l.half * 2} m`);
  assert.equal(made.signals.length / 2, 1, "yalnız ışıklı geçitte ışık var");
  assert.ok([...made.strip.road].filter((_, i) => i % 4 === 3).includes(FACE.cobble + 0.25), "ara sokak parke");
  const guess = buildGround(tile(layers), job, [0, 0], SIZE);
  assert.deepEqual(guess.lines.map((l) => l.lanes).sort(), [2, 2], "bölge dışında tahmin sürer");
});

test("binalara yaslanmış geniş yol daralmaz, boş yana kayar", () => {
  const u = SIZE / 4096;
  const box = (y0: number, y1: number): [number, number][][] => [[[500, y0], [1500, y0], [1500, y1], [500, y1], [500, y0]]];
  // Yol 2000'de; üstteki bina 4 metre, alttaki 16 metre uzakta.
  const made = buildGround(
    tile({
      transportation: [{ type: 2, properties: { class: "primary", oneway: 1 }, lines: [[[500, 2000], [1500, 2000]]] }],
      building: [{ type: 3, properties: { render_height: 12 }, lines: box(2000 - 4 / u - 40, 2000 - 4 / u) }, { type: 3, properties: { render_height: 12 }, lines: box(2000 + 16 / u, 2000 + 16 / u + 40) }],
    }),
    { ...job, real: realOf([{ kind: "primary", lanes: 3, surface: "", segments: [500 * u, -2000 * u, 1500 * u, -2000 * u], marks: [] }], [], SIZE) },
    [0, 0],
    SIZE,
  );
  assert.ok(made.lines[0].half > 4.8, `yarı en ${made.lines[0].half}`);
  const middle = [...made.segments].filter((_, i) => i % 4 === 1)[Math.floor(made.lines[0].count / 2)];
  assert.ok(middle < -2000 * u - 1.5, "eksen boş yana kaydı");
});

test("il verisinin parçası karonun metresine doğru çevrilir; kaydı olmayan semtte tahmin sürer", () => {
  // Dosya iki karo eninde: 16384 birim bir karodur. İkinci sütundaki karo sorulur.
  const file = { w: [[2, 3, 1, [16384 + 1000, 500, 800, 0], [1, 1, 1, 0]], [5, 0, 2, [100, 100, 50, 0], []]] as [number, number, number, number[], number[]][], m: [16384 + 1800, 500] };
  const real = localize(file, 1, 0, SIZE);
  const u = SIZE / 16384;
  assert.equal(real.ways.length, 1, "öteki karonun yolu alınmaz");
  assert.ok(Math.abs(real.ways[0].segments[0] - 1000 * u) < 0.01 && Math.abs(real.ways[0].segments[1] + 500 * u) < 0.01);
  assert.deepEqual([real.ways[0].kind, real.ways[0].lanes, real.ways[0].marks[0].lit], ["primary", 3, true]);
  assert.ok(charted(real, [1000 * u, -500 * u, 1800 * u, -500 * u]));
  assert.ok(!charted(real, [1500, -1500, 1600, -1500]));
});
