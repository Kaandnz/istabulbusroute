import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plain } from "../src/engine/text.ts";
import type { LatLon } from "../src/types.ts";
import { data, KADIKOY, skip } from "./data.ts";

const first = (text: string, near: LatLon | null = null) => {
  const found = data.venues.search(text, near, 5);
  assert.ok(found.length, text);
  return found[0];
};
const district = (p: { district: string }) => p.district.split(", ").at(-1);

describe("mekân araması", { skip }, () => {
  it("AVM, aynı adlı dükkândan önce gelir", () => {
    for (const text of ["cevahir", "cevahir avm", "CEVAHİR"]) assert.equal(first(text).kind, "AVM", text);
  });

  it("yazım farkına takılmaz", () => {
    for (const [text, name] of [["istinye park", "İstinyePark"], ["mc donalds", "McDonald's"], ["lcwaikiki", "LC Waikiki"], ["bogazici universitesi", "Boğaziçi Üniversitesi"]])
      assert.equal(plain(first(text).name), plain(name));
  });

  it("eski adıyla da bulur", () => assert.equal(first("vodafone park").name, "Tüpraş Stadyumu"));

  it("zincir mağazanın yakın şubesi önce gelir", () => {
    const found = first("migros", KADIKOY);
    assert.deepEqual([found.name, district(found)], ["Migros", "Kadıköy"]);
  });

  it("büyük yeri uzaklık geriye itmez", () => assert.equal(first("koç üni", KADIKOY).name, "Koç Üniversitesi"));

  it("yalnız tür yazılınca çevredekileri verir", () => {
    for (const p of data.venues.search("eczane", KADIKOY, 5)) assert.deepEqual([p.kind, district(p)], ["eczane", "Kadıköy"]);
  });

  it("semt adıyla birlikte yazılınca o semte bakar", () => assert.equal(district(first("burger king taksim")), "Beyoğlu"));

  it("kısa veya tuhaf metinde hata vermez", () => {
    for (const text of ["", "a", "ab", '"', "a* OR b", "()", "   ", "🙂🙂🙂", "@@@"]) assert.ok(Array.isArray(data.venues.search(text, null, 5)));
  });

  it("bağlantısından aynı mekân açılır", () => {
    const found = first("cevahir");
    assert.deepEqual(data.venues.get(found.id), found);
    // Haritada biraz taşınsa da bulunur, uzaktaki adaşı açılmaz.
    assert.equal(data.venues.get(found.id.replace(/@.*/, `@${(found.lat + 0.002).toFixed(4)},${found.lon.toFixed(4)}`))?.name, found.name);
    for (const id of ["mekan:yok@41.0000,29.0000", "mekan:cevahir", "mekan:", found.id.replace(/@.*/, "@40.0000,28.0000")]) assert.equal(data.venues.get(id), null);
  });
});

describe("plain", () => {
  // tests/test_pois.py aynı örnekleri Python'daki fold ile dener; ikisi ayrışmamalı.
  for (const [text, want] of [
    ["Şişli  IĞDIR-İğne Café'si", "sisli igdir igne cafesi"],
    ["Mc Donald’s (Acil)", "mc donalds acil"],
    ["Çağlayan & Kâğıthane № 5", "caglayan kagithane no 5"],
    ["Ǆ ﬁ Ünlü", "dz fi unlu"],
  ])
    it(text, () => assert.equal(plain(text), want));
});
