import assert from "node:assert/strict";
import { it } from "node:test";
import { unpack } from "../src/engine/files.ts";
import { countFaults, readNotices, readWeather } from "../src/services.ts";

it("havada bugünün 24 saati kalır", () => {
  const hours = Array.from({ length: 48 }, (_, h) => h);
  const weather = readWeather({ hourly: { temperature_2m: hours, weather_code: hours.map(() => 71), wind_speed_10m: hours } });
  assert.deepEqual([weather.temp.length, weather.code.length, weather.wind.length, weather.temp[23]], [24, 24, 24, 23]);
});

it("duyurular hatla eşleşir, işaretlerden arınır", () => {
  const row = (LineName: string, Description: string | null, IsActive = true) => ({ LineName, Description, IsActive, UpdateDate: "2026-12-23T10:00:00" });
  const found = readNotices([row("M7\u200b ", "<p>Hat&nbsp;<b>işletmeye kapalı</b></p>\n"), row("M2", "eski", false), row("M4", null)], (html) => html.replaceAll("&nbsp;", " "));
  assert.deepEqual(found, [{ line: "metro:M7", text: "Hat işletmeye kapalı", updated: "2026-12-23", closed: true }]);
});

it("asansör arızaları istasyona göre sayılır", () => {
  assert.deepEqual(countFaults([{ Equipments: [{ StationId: 5 }, { StationId: "5" }] }, { Equipments: [{ StationId: 7 }] }]), { 20000005: 2, 20000007: 1 });
});

it("veri dosyası gzip'li de açılmış da gelse okunur", async () => {
  const plain = new TextEncoder().encode("istanbul").buffer as ArrayBuffer;
  const packed = await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  for (const file of [plain, packed]) assert.equal(new TextDecoder().decode(await unpack(file)), "istanbul");
});
