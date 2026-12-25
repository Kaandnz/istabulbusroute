import assert from "node:assert/strict";
import { test } from "node:test";
import type { VectorTile } from "@mapbox/vector-tile";
import { type Driver, Fleet, type Kind } from "../src/drive/drivers.ts";
import { buildGround, type GroundJob } from "../src/drive/ground.ts";
import { Terrain } from "../src/drive/terrain.ts";

const SIZE = 1845;
const job: GroundJob = { id: 1, url: "", z: 14, x: 0, y: 0, origin: { x: 0, y: 0, unit: 1 }, base: [50000, 50000], cleared: [], detail: true, trees: 10 };
type Road = [properties: object, line: [number, number][]];
const CAR: Kind = { length: 4.5, width: 1.8, base: 2.66, wheel: 0.33, heavy: false };
const D = 1 / 60;
const bend = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function city(roads: Road[]) {
  const layer = { extent: 4096, length: roads.length, feature: (i: number) => ({ type: 2, properties: roads[i][0], loadGeometry: () => [roads[i][1].map(([x, y]) => ({ x, y }))] }) };
  const made = buildGround({ layers: { transportation: layer } } as unknown as VectorTile, job, [0, 0], SIZE);
  const terrain = new Terrain([50000, 50000]);
  terrain.add("a", made);
  return { made, terrain };
}
/** Tekrarlanabilir rastlantı. */
const dice = (seed: number) => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const major = { class: "secondary" };
const minor = { class: "minor" };
/** Izgara: dört cadde, dört sokak. */
const grid: Road[] = [600, 1400, 2200, 3000].flatMap((v): Road[] => [
  [v === 1400 || v === 3000 ? major : minor, [[200, v], [600, v], [1400, v], [2200, v], [3000, v], [3800, v]]],
  [v === 1400 || v === 3000 ? major : minor, [[v, 200], [v, 600], [v, 1400], [v, 2200], [v, 3000], [v, 3800]]],
]);
function fill(fleet: Fleet, { made, terrain }: ReturnType<typeof city>, count: number, random: () => number) {
  for (let tries = 0; fleet.drivers.length < count && tries < 4000; tries++) {
    const segment = Math.floor(random() * made.segmentLine.length);
    const line = made.segmentLine[segment];
    if (made.lines[line].lanes < 1) continue;
    const at = terrain.point({ tile: made, segment, t: 0.5 });
    if (fleet.drivers.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < 20)) continue;
    fleet.add(terrain, CAR, made, line, random() < 0.5 ? 1 : -1, segment, 0.5);
  }
}
const touching = (a: Driver, b: { x: number; y: number; angle: number }) =>
  [-0.45, 0, 0.45].some((k) => {
    const [dx, dy] = [a.x + Math.cos(a.angle) * CAR.length * k - b.x, a.y + Math.sin(a.angle) * CAR.length * k - b.y];
    return Math.abs(dx * Math.cos(b.angle) + dy * Math.sin(b.angle)) < CAR.length / 2 && Math.abs(-dx * Math.sin(b.angle) + dy * Math.cos(b.angle)) < CAR.width / 2 + 0.3;
  });

test("trafik akar: kimse sıçramaz, yana kaymaz, burnu birden dönmez, iç içe geçmez", () => {
  const town = city(grid);
  const random = dice(11);
  const fleet = new Fleet(random);
  fill(fleet, town, 26, random);
  assert.ok(fleet.drivers.length > 20);
  let [fast, turned, overlaps] = [0, 0, 0];
  for (let f = 0; f < 50 * 60; f++) {
    fleet.time = f * D;
    const before = fleet.drivers.map((d) => [d.x, d.y, d.angle]);
    fleet.step(D, town.terrain, null);
    fleet.drivers.forEach((d, i) => {
      const [x, y, a] = before[i];
      const gone = Math.hypot(d.x - x, d.y - y);
      assert.ok(gone < d.speed * D + 0.05, `${gone.toFixed(2)} m sıçradı`);
      if (gone > 0.05) assert.ok(Math.abs(Math.sin(Math.atan2(d.y - y, d.x - x) - d.angle)) < 0.35, "yan yan gitti");
      const spin = Math.abs(bend(d.angle - a)) / D;
      assert.ok(spin < 2.6, `burnu ${spin.toFixed(1)} rad/sn döndü`);
      if (spin > 0.25) turned++;
      if (d.speed > 7) fast++;
    });
    if (f % 20 === 0) fleet.drivers.forEach((a, i) => fleet.drivers.slice(i + 1).forEach((b) => touching(a, b) && overlaps++));
    for (let i = fleet.drivers.length - 1; i >= 0; i--) if (fleet.drivers[i].ended && fleet.drivers[i].speed < 0.3) fleet.drivers.splice(i, 1);
    if (f % 60 === 0) fill(fleet, town, 26, random);
  }
  assert.ok(fast > 5000 && turned > 300, `yol aldı ${fast}, döndü ${turned}`);
  assert.ok(overlaps <= 2, `${overlaps} kez iç içe geçti`);
});

const street = () => city([[{ class: "primary", oneway: 1 }, [[200, 2000], [1200, 2000], [2400, 2000], [3800, 2000]]]]);
test("duran arabanın arkasında yumuşakça durur ya da çevresinden geçer; değmez", () => {
  const town = street();
  const fleet = new Fleet(dice(3));
  const d = fleet.add(town.terrain, CAR, town.made, 0, 1, 0, 0.05)!;
  const at = fleet.at(d, d.s + 55);
  const wall = { x: at[0], y: at[1], z: 0, angle: d.angle, speed: 0, length: 4.5, width: 1.8 };
  let hardest = 0;
  for (let f = 0; f < 25 * 60; f++) {
    fleet.step(D, town.terrain, wall);
    hardest = Math.min(hardest, d.accel);
    assert.ok(!touching(d, wall), `${(f * D).toFixed(1)}. saniyede değdi`);
  }
  assert.ok(hardest > -6, `${hardest.toFixed(1)} m/s² ile fren yaptı`);
  assert.ok(d.x > wall.x + 10, "engelde kaldı");
});

test("çarpılan araba savrulur, sonra yoluna yeni bir kavisle döner", () => {
  const town = street();
  const fleet = new Fleet(dice(5));
  const d = fleet.add(town.terrain, CAR, town.made, 0, 1, 0, 0.2)!;
  for (let f = 0; f < 120; f++) fleet.step(D, town.terrain, null);
  let hits = 0;
  for (let f = 0; f < 6; f++) {
    fleet.hits(d.x + 0.6, d.y - 1.4, 0, 0.9, () => hits++);
    fleet.step(D, town.terrain, null);
  }
  assert.ok(hits > 0 && d.stun > 0);
  for (let f = 0; f < 8 * 60; f++) {
    const [x, y] = [d.x, d.y];
    fleet.step(D, town.terrain, null);
    assert.ok(Math.hypot(d.x - x, d.y - y) < Math.max(d.speed, Math.hypot(d.push.vx, d.push.vy)) * D + 0.12, "yoluna sıçradı");
  }
  assert.ok(d.speed > 3 && !d.push.x && !d.push.y, `yoluna döndü: hız ${d.speed.toFixed(1)} sapma ${d.push.x.toFixed(2)},${d.push.y.toFixed(2)} kalan ${(d.nodes[d.nodes.length - 1].s - d.s).toFixed(0)} bekleme ${d.stun.toFixed(1)}`);
});
