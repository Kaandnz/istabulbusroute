import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plain } from "../src/engine/text.ts";
import { searchBoth } from "../src/engine/venues.ts";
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

  it("harf yanlışını hoş görür", () => {
    for (const [text, name] of [["migors", "Migros"], ["starbaks", "Starbucks"], ["dekatlon", "Decathlon"], ["mcdonlds", "McDonald's"], ["burger kng", "Burger King"]])
      assert.equal(first(text, KADIKOY).name, name, text);
  });

  it("benzemeyen adı uydurmaz", () => {
    for (const text of ["qwrtzx", "unilever", "ab"]) assert.deepEqual(data.venues.search(text, KADIKOY, 5), [], text);
  });

  it("kısa marka adı, onunla başlayan uzun addan önce gelir", () => {
    for (const [text, name] of [["flo", "FLO"], ["hm", "H&M"], ["h&m", "H&M"], ["karaca", "Karaca"]]) assert.equal(first(text, KADIKOY).name, name, text);
  });

  it("haritadaki addan uzun yazılan markayı da bulur", () => assert.equal(first("mavi jeans", KADIKOY).name, "Mavi"));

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

describe("işletme araması", { skip }, () => {
  const both = (text: string) => searchBoth(data.venues, data.businesses, text, KADIKOY, 10);

  it("OpenStreetMap'te olmayan şirketi bulur", () => {
    for (const text of ["düzey genel müdürlük", "DÜZEY GENEL MÜDÜRLÜĞÜ", "düzey pazarlama"]) assert.equal(both(text)[0]?.name, "Düzey Genel Müdürlük", text);
    assert.ok(both("düzey").slice(0, 5).some((p) => p.name === "Düzey Genel Müdürlük"));
    for (const text of ["hepsiburada", "unilever", "logo yazılım", "sabancı holding"]) assert.ok(both(text).some((p) => plain(p.name).startsWith(plain(text))), text);
  });

  it("bilinen yerlerin sırasını bozmaz", () => {
    assert.equal(both("cevahir")[0].kind, "AVM");
    for (const text of ["migros", "starbaks", "koç üni", "eczane", "flo"]) assert.equal(both(text)[0].name, data.venues.search(text, KADIKOY, 1)[0].name, text);
  });

  it("bağlantısından aynı işletme açılır", () => {
    const found = both("düzey genel müdürlük")[0];
    assert.deepEqual(data.businesses.get(found.id), found);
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
