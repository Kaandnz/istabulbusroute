import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { House, P } from "../src/alive/city/build.ts";
import { makeGrid } from "../src/drive/grid.ts";
import { metres, styleAt } from "../src/drive/quarters.ts";
import { balconies, dressHouse, placeQuarter, SHOP, shopOf, STACK, TYPE } from "../src/drive/quarter.ts";

const SIZE = 1850;
const square = (x: number, y: number, w: number, d = w): House => ({ rings: [[[x, y], [x + w, y], [x + w, y + d], [x, y + d]]], properties: { render_height: 5 }, center: [x + w / 2, y + d / 2], area: w * d }); // prettier-ignore
const at = (x: number, y: number) => [Math.round((x / (SIZE * 2)) * 32768), Math.round((-y / (SIZE * 2)) * 32768)];
const quarter = (...b: [number, number, number, number][]) => placeQuarter({ b: b.flatMap(([x, y, t, l]) => [...at(x, y), t, l]) }, 0, 0, SIZE);
const never = () => false;

test("kayıtlı kat sayısı tahminin önüne geçer", () => {
  const skin = dressHouse(square(100, -120, 20), quarter([110, -110, TYPE.flats, 30]), [], never);
  assert.equal(skin.floors, 30);
  assert.ok(Math.abs(skin.height - (30 * 3.05 + 0.4)) < 1e-6);
});

test("müstakil ev alçak, havuzlu sitedeki blok yüksek olur", () => {
  const villa = dressHouse(square(100, -112, 12), quarter([106, -106, TYPE.villa, 0]), [], never);
  assert.ok(villa.floors <= 3);
  const block = dressHouse(square(300, -320, 20), quarter(), [[340, -310]], never);
  assert.ok(block.floors >= 5);
});

test("aynı sitenin blokları aynı boyda ve renktedir", () => {
  const pools: P[] = [[340, -310]];
  const [a, b] = [square(300, -320, 20), square(350, -350, 21)].map((h) => dressHouse(h, quarter(), pools, never));
  assert.equal(a.floors, b.floors);
  assert.deepEqual(a.wall, b.wall);
});

test("iki karoya bölünen bina iki yanda da aynı boydadır ve yarım balkon asılmaz", () => {
  const key: P = [40, -30];
  const [a, b] = [square(0, -60, 30), square(SIZE - 8, -20, 8)].map((h) => dressHouse({ ...h, key }, quarter(), [], never));
  assert.equal(a.height, b.height);
  assert.ok(!a.balconies && !b.balconies);
});

test("yola göre kırpılan bina kaydını ve balkonunu kaybetmez", () => {
  const cut = { ...square(104, -118, 12), key: [120, -110] as P };
  const skin = dressHouse(cut, quarter([120, -110, TYPE.flats, 7]), [], never);
  assert.equal(skin.floors, 7);
  assert.ok(skin.balconies);
});

test("caminin kubbesi vardır, balkonu ve dükkânı yoktur", () => {
  const skin = dressHouse(square(100, -120, 20), quarter([110, -110, TYPE.mosque, 0]), [], () => true);
  assert.ok(skin.finish && !skin.balconies);
  assert.equal(skin.face([0, 0], [10, 0]), 6);
});

test("bitişik binaya bakan duvara balkon asılmaz", () => {
  const skin = dressHouse(square(100, -120, 15), quarter([107, -112, TYPE.flats, 5]), [], never);
  const wall = [100, -120, 115, -120];
  const stacks = (walls: number[]) => balconies(walls, walls.length > 4 ? [skin, null] : [skin], [[107, -112], [107, -130]], makeGrid(walls, SIZE, () => 4)).length / STACK;
  assert.ok(stacks(wall) > 0);
  assert.equal(stacks([...wall, 115, -121.5, 100, -121.5]), 0);
});

test("mekân türü vitrine çevrilir", () => {
  assert.equal(shopOf({ class: "pharmacy", subclass: "pharmacy" }), SHOP.pharmacy);
  assert.equal(shopOf({ class: "bakery", subclass: "bakery" }), SHOP.bakery);
  assert.equal(shopOf({ class: "grocery", subclass: "supermarket" }), SHOP.market);
  assert.equal(shopOf({ class: "shop", subclass: "hairdresser" }), SHOP.hair);
  assert.equal(shopOf({ class: "shop", subclass: "antiques" }), SHOP.plain);
});

test("listedeki her karonun dosyası vardır ve Çekmeköy'ün uzak mahalleleri de listededir", () => {
  const list: string[] = JSON.parse(readFileSync(new URL("../src/drive/quarters.json", import.meta.url), "utf8"));
  for (const name of list) assert.ok(existsSync(new URL(`../public/bina/${name}.json`, import.meta.url)), name);
  const tileOf = (lat: number, lon: number) => {
    const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
    return `${Math.floor(((lon + 180) / 360) * 8192)}-${Math.floor(y * 8192)}`;
  };
  const places = { merkez: [41.0352, 29.1739], tasdelen: [41.0312, 29.2311], alemdag: [41.0497, 29.237], nisantepe: [41.0409, 29.2656], omerli: [41.077, 29.3304], huseyinli: [41.1223, 29.2928], sirapinar: [41.1018, 29.3282] };
  for (const [name, [lat, lon]] of Object.entries(places)) assert.ok(list.includes(tileOf(lat, lon)), name);
});

test("semtler kendi mimarisini alır", () => {
  const places: [string, number, number][] = [
    ["tas", 41.0257, 28.9741], ["tas", 41.0312, 28.949], ["tas", 41.0365, 29.031], ["apartman", 40.982, 29.05], ["apartman", 41.0605, 28.987], ["apartman", 41.039, 28.85],
    ["ada", 40.875, 29.128], ["ada", 40.877, 29.092], ["is", 41.08, 29.011], ["is", 41.111, 29.02], ["yeni", 41.0325, 29.182], ["yeni", 41.1, 28.8], ["yeni", 41.17, 29.6], ["yeni", 41.077, 29.3304],
  ]; // prettier-ignore
  for (const [style, lat, lon] of places) assert.equal(styleAt(...metres(lat, lon)), style, `${lat},${lon}`);
});

const inQuarter = (lat: number, lon: number, ...b: number[]) => placeQuarter({ b }, 0, 0, SIZE, metres(lat, lon));
test("eski şehirde cumba ve dükkânlı taş cephe, iş merkezinde cam kule kurulur", () => {
  const old = dressHouse(square(5, -20, 12), inQuarter(41.0257, 28.9741), [], () => true);
  assert.ok(old.style === "tas" && old.floors >= 3 && old.floors <= 5);
  assert.ok([7, 8].includes(old.face([0, 0], [10, 0])));
  const tower = [0, 40, 80, 120, 160, 200].map((x) => dressHouse(square(x, -40, 30), inQuarter(41.08, 29.011, ...at(x + 15, -25), TYPE.shop, 30), [], never));
  assert.ok(tower.some((t) => t.face([0, 0], [10, 0]) === 9 && !t.balconies));
});

test("kilise camiye dönüşmez: kubbesi ve minaresi yoktur", () => {
  const church = dressHouse(square(100, -120, 20), quarter([110, -110, TYPE.church, 0]), [], () => true);
  assert.equal(church.finish, undefined);
  assert.ok(church.pitched && !church.balconies);
});
