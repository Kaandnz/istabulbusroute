/** Yolculuğu paylaşma ve takvime ekleme. Bağlantıda ev adresi değil, binilen durak yazar. */
import { clock, DAY_SECONDS } from "./clock";
import { atTime, hhmm, pierName } from "./format";
import { getLang, t } from "./i18n";
import { labelOf, lineOf } from "./lines";
import { journeyKey } from "./guide/trip";
import { href } from "./route";
import { settings } from "./settings";
import { same } from "./me";
import type { Journey, LatLon, PlanOption } from "./types";

const page = () => location.href.split("#")[0];

/** Varış kayıtlı ev ya da işse o da gizlenir, inilen durak yazılır. */
export function linkTo(option: PlanOption, journey: Journey, to: LatLon): string {
  const { home, work } = settings.get();
  const first = option.legs[0].board;
  const last = option.legs[option.legs.length - 1].alight;
  const end = same(to, home) || same(to, work) ? last : to;
  return page() + href({ view: "plan", from: { lat: first.lat, lon: first.lon }, to: { lat: end.lat, lon: end.lon }, shared: journeyKey(option, journey) });
}
const linesOf = (option: PlanOption) => option.legs.map((l) => labelOf(lineOf(l.line))).join(", ");

export const messageFor = (option: PlanOption, home: number, target: string) => t("{time} oradayım: {place}. {lines} ile geliyorum.", { time: atTime(home % DAY_SECONDS), place: target, lines: linesOf(option) });

/** Tarife gününün gece yarısı, İstanbul saatiyle. Seçilen gün bugün değilse o günün en yakını. */
function midnight(): number {
  const now = Date.now();
  const start = Math.floor((now + 3 * 3600_000) / 864e5) * 864e5 - 3 * 3600_000;
  for (let i = 0; i < 7; i++) {
    const day = new Date(start + i * 864e5 + 12 * 3600_000).getUTCDay();
    const service = day === 6 ? 6 : day === 0 ? 7 : 0;
    if (service === clock.service) return start + i * 864e5;
  }
  return start;
}
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
const clean = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\n/g, "\\n");

/** Çıkıştan on dakika önce çalan takvim kaydı. */
export function calendarFile(option: PlanOption, journey: Journey, out: number, home: number, target: string, link: string, day = midnight()): string {
  const steps = option.legs.map((l, i) => `${hhmm(journey.times[i * 2])} ${labelOf(lineOf(l.line))}: ${l.board.name} → ${pierName(l.alight.name)}`).join("\n");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//istanbul3dmap//TR", "BEGIN:VEVENT",
    `UID:${Math.round(day / 1000)}-${journey.times[0]}@istanbul3dmap`,
    `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(day + out * 1000)}`, `DTEND:${stamp(day + home * 1000)}`,
    `SUMMARY:${clean(t("Yola çık: {place}", { place: target }))}`,
    `DESCRIPTION:${clean(`${steps}\n${t("Saatler tarifeden, canlı değil.")}\n${link}`)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT10M", `DESCRIPTION:${clean(t("10 dakika sonra çık"))}`, "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ]; // prettier-ignore
  return lines.map((l) => l.match(/.{1,70}/gu)!.join("\r\n ")).join("\r\n") + "\r\n";
}

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const addToCalendar = (...args: Parameters<typeof calendarFile>) => saveFile(new Blob([calendarFile(...args)], { type: "text/calendar;charset=utf-8" }), getLang() === "tr" ? "yolculuk.ics" : "trip.ics");
