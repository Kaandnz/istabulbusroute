import assert from "node:assert/strict";
import { test } from "node:test";
import type { VectorTile } from "@mapbox/vector-tile";
import { buildGround, type GroundJob } from "../src/drive/ground.ts";
import { calm, onHills, refine } from "../src/drive/hills.ts";
import { realOf } from "../src/drive/real.ts";
import { Terrain } from "../src/drive/terrain.ts";

const SIZE = 1845;
const u = SIZE / 4096;
const job: GroundJob = { id: 1, url: "", z: 14, x: 0, y: 0, origin: { x: 0, y: 0, unit: 1 }, base: [50000, 50000], cleared: [], detail: true, trees: 10 };
type Line = [number, number][];
const tile = (roads: { properties: object; line: Line }[]) =>
  ({ layers: { transportation: { extent: 4096, length: roads.length, feature: (i: number) => ({ type: 2, properties: roads[i].properties, loadGeometry: () => [roads[i].line.map(([x, y]) => ({ x, y }))] }) } } }) as unknown as VectorTile;

/** Doğu-batı yol ortada `high` metreye çıkar ya da iner; kuzey-güney sokak altından ya da üstünden geçer. */
function crossing(high: number, tunnel = false) {
  const xs = [500, 1000, 1400, 1700, 2100, 2600];
  const zs = [0, 0, high, high, 0, 0];
  const segments: number[] = [];
  const rise: number[] = [];
  const roads: { properties: object; line: Line }[] = [];
  const ways = [];
  for (let i = 1; i < xs.length; i++) {
    const covered = tunnel && i === 3;
    const part = { segments: [xs[i - 1] * u, -2000 * u, xs[i] * u, -2000 * u], rise: [zs[i - 1], zs[i]] };
    segments.push(...part.segments);
    rise.push(...part.rise);
    ways.push({ kind: "primary", lanes: 2, surface: "tar", marks: [], tunnel: covered, ...part });
    roads.push({ properties: { class: "primary", oneway: 1, ...(covered && { brunnel: "tunnel" }) }, line: [[xs[i - 1], 2000], [xs[i], 2000]] });
  }
  roads.push({ properties: { class: "minor" }, line: [[1550, 1000], [1550, 3000]] });
  const made = buildGround(tile(roads), { ...job, real: realOf(ways, [], SIZE) }, [0, 0], SIZE);
  const terrain = new Terrain([50000, 50000]);
  terrain.add("a", made);
  return { made, terrain };
}

test("üst geçitte basamak yoktur; altındaki sokak yerdedir", () => {
  const { made, terrain } = crossing(5.6);
  let z = 0;
  for (let x = 600; x < 2500; x += 2) {
    const next = terrain.floor(x * u, -2000 * u, z).z;
    assert.ok(Math.abs(next - z) < 0.12, `${x}: ${z} → ${next}`);
    z = next;
    if (x === 1500) assert.ok(z > 5.4);
  }
  assert.ok(z < 0.2);
  assert.ok(terrain.floor(1550 * u, -2000 * u, 0).z < 0.2, "alttan gelen araba köprüye sıçramaz");
  assert.equal(made.pit.index.length, 0);
});

test("alt geçide inilir, tünelin üstündeki sokak yerinde kalır", () => {
  const { made, terrain } = crossing(-5.8, true);
  assert.ok(made.pit.index.length > 0, "zeminde açıklık var");
  let z = 0;
  let deepest = 0;
  for (let x = 600; x < 2500; x += 2) {
    const next = terrain.floor(x * u, -2000 * u, z).z;
    assert.ok(Math.abs(next - z) < 0.14, `${x}: ${z} → ${next}`);
    z = next;
    deepest = Math.min(deepest, z);
  }
  assert.ok(deepest < -5.6 && Math.abs(z) < 0.2);
  assert.ok(Math.abs(terrain.floor(1550 * u, -2000 * u, 0).z) < 0.2, "üstteki araba tünele düşmez");
  assert.ok(terrain.roofed(1550 * u, -2000 * u, -5.7) && !terrain.roofed(1550 * u, -2000 * u, 0));
});

test("arazi ızgarası yumuşar, düz yer düz kalır; büyük köprünün ayağı düzdür", () => {
  const flat = refine(new Float32Array(25).fill(12), 4);
  assert.ok(flat.every((v) => Math.abs(v - 12) < 1e-3));
  const hill = new Float32Array(25);
  hill[12] = 60;
  const soft = refine(hill, 4);
  for (let i = 1; i < 17; i++) assert.ok(Math.abs(soft[8 * 17 + i] - soft[8 * 17 + i - 1]) < 12);
  assert.equal(calm(2875, 611), 0);
  assert.equal(calm(-20000, -20000), 1);
});

test("her çizim araziye oturur", () => {
  for (const line of ["gl_Position = projectionMatrix * viewMatrix * world;", "gl_Position = projectionMatrix * viewMatrix * vec4(world.xy + uShift * world.z, 0.0, 1.0);", "gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);"])
    assert.match(onHills(`void main() { ${line} }`), /main\(\).*hill\(/);
});
