import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEdges, EDGE, type EdgeWay, KERB, kerbAt } from "../src/drive/edges.ts";
import { foot, makeGrid } from "../src/drive/grid.ts";

const SIZE = 1000;
const way = (points: number[], more: Partial<EdgeWay> = {}): EdgeWay => ({ points, half: 4, walk: 2.2, rank: 3, oneway: false, cut: [true, true], room: [-1000, -1000], crossing: false, low: true, ...more });
function build(ways: EdgeWay[], walls: number[] = [], trees: number[] = []) {
  const [segments, owner] = [[], []] as number[][];
  ways.forEach((w, k) => {
    for (let i = 2; i < w.points.length; i += 2) {
      segments.push(...w.points.slice(i - 2, i + 2));
      owner.push(k);
    }
  });
  const made = buildEdges({ ways, segments, owner, grid: makeGrid(segments, SIZE, (i) => ways[owner[i]].half + 4), walls, wallGrid: makeGrid(walls, SIZE, () => 4), size: SIZE }, trees);
  /** Bordürün yolların asfaltına en çok ne kadar girdiği. */
  const { line } = made.edges.kerbs;
  let deep = -Infinity;
  for (let i = 0; i < line.length; i += 4)
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const [x, y] = [line[i] + (line[i + 2] - line[i]) * t, line[i + 1] + (line[i + 3] - line[i + 1]) * t];
      owner.forEach((o, s) => (deep = Math.max(deep, ways[o].half - foot(segments, s, x, y)[0])));
    }
  return { ...made, deep, at: (x: number, y: number) => kerbAt(made.edges.kerbs, x, y) };
}
const cross = [way([300, -500, 500, -500]), way([500, -500, 700, -500]), way([500, -300, 500, -500]), way([500, -500, 500, -700])];

test("düz yolda iki yanda kesintisiz bordür ve kaldırım yükselir", () => {
  const { edges, at, deep } = build([way([100, -500, 900, -500])]);
  assert.ok(deep < 0.01);
  for (let x = 110; x < 890; x += 13) {
    assert.equal(at(x, -500), 0);
    assert.equal(at(x, -503.9), 0);
    for (const side of [1, -1]) assert.ok(Math.abs(at(x, -500 + side * 5) - KERB) < 1e-3, `${x}`);
    assert.equal(at(x, -508), 0, "kaldırımın ardı arsadır");
  }
  // Tepeye uysun diye parçalar kısadır.
  const { line } = edges.kerbs;
  for (let i = 0; i < line.length; i += 4) assert.ok(Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]) < 8.6);
});

test("yükseklik bordürde sıçramaz", () => {
  const { at } = build(cross);
  for (const [x0, y0, x1, y1] of [[420, -500, 420, -520], [490, -510, 515, -489], [495, -480, 480, -495]]) {
    let last = at(x0, y0);
    for (let k = 1; k <= 1000; k++) {
      const z = at(x0 + ((x1 - x0) * k) / 1000, y0 + ((y1 - y0) * k) / 1000);
      assert.ok(Math.abs(z - last) < 0.04, `${k}: ${last} → ${z}`);
      last = z;
    }
  }
});

test("bordür kavşağın içinden geçmez, köşeler yuvarlanır", () => {
  const { deep, fill, at } = build(cross);
  assert.ok(deep < 0.07, `${deep}`);
  assert.ok(fill.length > 0 && fill.length % 6 === 0);
  // Köşenin tam ucu artık asfalttır, iki metre içerisi kaldırım.
  for (const [u, v] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    assert.equal(at(500 + u * 4.4, -500 + v * 4.4), 0);
    assert.ok(at(500 + u * 6.2, -500 + v * 6.2) > KERB * 0.8);
  }
  for (let d = -20; d <= 20; d += 0.5) assert.equal(at(500 + d, -500) + at(500, -500 + d), 0);
});

test("keskin dönen ve ucu kapalı sokakta bordür yola girmez", () => {
  assert.ok(build([way([300, -300, 400, -300, 310, -350])]).deep < 0.4);
  const { deep, at } = build([way([300, -500, 500, -500], { cut: [true, false] })]);
  assert.ok(deep < 0.15);
  assert.ok(at(505.2, -500) > 0.1, "çıkmazın ucunda da kaldırım vardır");
});

test("bölünmüş yolun arası çim refüj, kaldırım duvara kadar uzanır", () => {
  const { edges, at } = build([way([100, -500, 900, -500], { oneway: true, rank: 5 }), way([900, -488, 100, -488], { oneway: true, rank: 5 })], [100, -506, 900, -506]);
  for (let x = 120; x < 880; x += 20) assert.ok(at(x, -494) > 0.12);
  assert.ok(at(500, -505.8) > 0.12);
  const kinds = new Set<number>();
  for (let i = 2; i < edges.edge.length; i += 4) kinds.add(edges.edge[i]);
  assert.ok(kinds.has(EDGE.grass));
});

test("yaya geçidinde bordür iner", () => {
  const { at } = build([way([100, -500, 500, -500], { crossing: true, room: [-1000, -2.8] })]);
  assert.ok(at(500, -504.3) < 0.05);
  assert.ok(at(480, -504.3) > 0.12);
});

test("otoyolun ortasında beton, kenarında çelik bariyer; kaldırım yok", () => {
  const { edges, at } = build([way([100, -500, 900, -500], { oneway: true, rank: 7, walk: 0, half: 6 }), way([900, -486, 100, -486], { oneway: true, rank: 7, walk: 0, half: 6 })]);
  const kinds = new Set<number>();
  for (let i = 2; i < edges.edge.length; i += 4) kinds.add(edges.edge[i]);
  assert.ok(kinds.has(EDGE.concrete) && kinds.has(EDGE.steel));
  assert.ok(edges.rails.length > 0);
  assert.equal(at(500, -507), 0);
});

test("dizinler köşe sayısını aşmaz, sayı olmayan değer çıkmaz", () => {
  const { edges } = build(cross, [], [420, -505.4, 1, 0]);
  const n = edges.position.length / 3;
  assert.equal(edges.edge.length / 4, n);
  assert.equal(edges.normal.length / 4, n);
  for (const i of edges.index) assert.ok(i < n);
  for (const list of [edges.position, edges.edge]) for (const v of list) assert.ok(Number.isFinite(v));
});
